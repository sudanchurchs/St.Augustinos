import type { SmartImportExtractionResult } from '../types/competitions';
import {
  isAllowedGoogleFormUrl,
  parseGoogleFormHtml,
  parsePlainTextQuestions,
} from './smartImportShared';
import { extractQuestionsFromWordBytes } from './wordDocxExtractor';

function decodeBase64ToUint8Array(dataOrBase64: string): Uint8Array {
  const s = String(dataOrBase64 || '').trim();
  const commaIdx = s.indexOf(',');
  const b64 = (s.startsWith('data:') && commaIdx !== -1 ? s.slice(commaIdx + 1) : s).replace(/\s+/g, '');
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

async function fetchWithTimeout(url: string, timeoutMs = 14000): Promise<Response> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      method: 'GET',
      signal: controller.signal,
      headers: { Accept: 'text/html,application/xhtml+xml,text/plain,*/*' },
    });
  } finally {
    window.clearTimeout(timer);
  }
}

/**
 * Fetches and parses a public Google Forms URL directly in the browser on static hosts
 * (like GitHub Pages) by trying read-only CORS gateways in order.
 * Strictly validates that the URL belongs to docs.google.com/forms/ or forms.gle/.
 */
export async function extractGoogleFormInBrowser(
  rawUrl: string
): Promise<SmartImportExtractionResult> {
  const trimmed = String(rawUrl || '').trim();

  // Bonus: allow pasting raw Google Form page HTML directly if network proxies are blocked
  if (trimmed.includes('FB_PUBLIC_LOAD_DATA_')) {
    return parseGoogleFormHtml(trimmed, 'Google Forms (HTML)');
  }

  const parsedUrl = isAllowedGoogleFormUrl(trimmed);
  if (!parsedUrl) {
    throw new Error(
      'يرجى إدخال رابط صحيح لنموذج Google Forms يبدأ بـ https://docs.google.com/forms/ أو https://forms.gle/'
    );
  }

  const target = parsedUrl.toString();
  const candidates = [
    `https://corsproxy.io/?url=${encodeURIComponent(target)}`,
    `https://api.allorigins.win/raw?url=${encodeURIComponent(target)}`,
    `https://api.codetabs.com/v1/proxy?quest=${encodeURIComponent(target)}`,
    target, // direct attempt in case browser extension/proxy allows CORS
  ];

  let lastError: Error | null = null;
  for (const proxyUrl of candidates) {
    try {
      const res = await fetchWithTimeout(proxyUrl, 14000);
      if (!res.ok) continue;
      const html = await res.text();
      if (!html || !html.includes('FB_PUBLIC_LOAD_DATA_')) {
        continue;
      }
      return parseGoogleFormHtml(html, target);
    } catch (err) {
      lastError = err instanceof Error ? err : new Error(String(err));
    }
  }

  throw new Error(
    lastError?.message && /تعذر قراءة أسئلة نموذج Google Forms|لم يتم العثور على أسئلة/.test(lastError.message)
      ? lastError.message
      : 'تعذر جلب صفحة Google Forms مباشرةً الآن (تأكد أن النموذج عام ومفتوح للمشاركة بدون تسجيل دخول، أو جرّب رفع ملف PDF أو صور الأسئلة).'
  );
}

async function recognizeCanvasOrImageList(
  inputs: Array<string | HTMLCanvasElement>
): Promise<string> {
  const { createWorker } = await import('tesseract.js');
  const worker = await createWorker('ara+eng');
  try {
    const parts: string[] = [];
    for (const item of inputs) {
      const result = await worker.recognize(item);
      if (result?.data?.text) {
        parts.push(result.data.text);
      }
    }
    return parts.join('\n\n');
  } finally {
    await worker.terminate().catch(() => {});
  }
}

/**
 * Extracts quiz text from a PDF file right in the browser using pdfjs-dist.
 * If the PDF is scanned (image-only pages with little embedded text), automatically
 * renders up to 6 pages to canvas and runs Arabic+English OCR via tesseract.js.
 */
export async function extractPdfInBrowser(params: {
  fileName: string;
  dataBase64: string;
}): Promise<SmartImportExtractionResult> {
  const bytes = decodeBase64ToUint8Array(params.dataBase64);
  if (bytes.length === 0) {
    throw new Error('ملف PDF فارغ أو غير صالح.');
  }

  const pdfjs = await import('pdfjs-dist');
  pdfjs.GlobalWorkerOptions.workerSrc = new URL(
    'pdfjs-dist/build/pdf.worker.min.mjs',
    import.meta.url
  ).toString();

  const loadingTask = pdfjs.getDocument({ data: bytes });
  const pdfDoc = await loadingTask.promise;

  const pageTexts: string[] = [];
  for (let p = 1; p <= pdfDoc.numPages; p += 1) {
    const page = await pdfDoc.getPage(p);
    const tc = await page.getTextContent();
    // Reconstruct lines by Y coordinate
    const lineBuckets = new Map<number, Array<{ x: number; str: string }>>();
    for (const rawItem of tc.items) {
      const item = rawItem as { str?: string; transform?: number[] };
      const str = (item.str || '').trim();
      if (!str) continue;
      const y = Math.round((item.transform?.[5] ?? 0) / 4) * 4;
      const x = item.transform?.[4] ?? 0;
      const bucket = lineBuckets.get(y) || [];
      bucket.push({ x, str });
      lineBuckets.set(y, bucket);
    }
    const sortedYs = Array.from(lineBuckets.keys()).sort((a, b) => b - a);
    const lines = sortedYs.map((y) => {
      const tokens = lineBuckets.get(y) || [];
      const hasArabic = tokens.some((t) => /[\u0600-\u06FF]/.test(t.str));
      tokens.sort((a, b) => (hasArabic ? b.x - a.x : a.x - b.x));
      return tokens.map((t) => t.str).join(' ');
    });
    pageTexts.push(lines.join('\n'));
  }

  let combinedText = pageTexts.join('\n\n').trim();

  // If embedded text is empty/tiny (scanned PDF), fall back to rendering pages & running OCR
  if (combinedText.length < 30 && typeof document !== 'undefined') {
    const maxOcrPages = Math.min(pdfDoc.numPages, 6);
    const canvases: HTMLCanvasElement[] = [];
    for (let p = 1; p <= maxOcrPages; p += 1) {
      const page = await pdfDoc.getPage(p);
      const viewport = page.getViewport({ scale: 1.8 });
      const canvas = document.createElement('canvas');
      canvas.width = Math.ceil(viewport.width);
      canvas.height = Math.ceil(viewport.height);
      const ctx = canvas.getContext('2d');
      if (!ctx) continue;
      await page.render({ canvasContext: ctx, viewport, canvas }).promise;
      canvases.push(canvas);
    }
    if (canvases.length > 0) {
      combinedText = await recognizeCanvasOrImageList(canvases);
    }
  }

  return parsePlainTextQuestions(
    combinedText,
    'pdf_ai',
    params.fileName || 'ملف PDF'
  );
}

/**
 * Extracts quiz text from 1..10 camera snapshots or uploaded images in the browser
 * using Arabic+English OCR (tesseract.js).
 */
export async function extractImagesInBrowser(params: {
  images: Array<{ dataBase64: string; mimeType?: string; name?: string }>;
}): Promise<SmartImportExtractionResult> {
  if (!Array.isArray(params.images) || params.images.length === 0) {
    throw new Error('يرجى التقاط صورة واحدة على الأقل أو اختيار صور الأسئلة.');
  }

  const sources = params.images.map((img) => {
    const raw = String(img.dataBase64 || '').trim();
    if (raw.startsWith('data:')) return raw;
    const mime = img.mimeType || 'image/jpeg';
    return `data:${mime};base64,${raw}`;
  });

  const recognizedText = await recognizeCanvasOrImageList(sources);
  return parsePlainTextQuestions(
    recognizedText,
    'camera_ai',
    `${params.images.length} صورة من الكاميرا/المعرض`
  );
}

/**
 * Extracts structured quiz questions directly from a Word (.docx) file in the browser.
 */
export async function extractWordInBrowser(params: {
  fileName: string;
  dataBase64: string;
}): Promise<SmartImportExtractionResult> {
  const bytes = decodeBase64ToUint8Array(params.dataBase64);
  return extractQuestionsFromWordBytes(bytes, params.fileName || 'competition.docx');
}

/**
 * Extracts structured quiz questions directly from plain text (pasted or uploaded .txt/.md)
 * strictly focusing on questions & answers while filtering out titles and headings.
 */
export async function extractPlainTextInBrowser(params: {
  text: string;
  sourceLabel?: string;
}): Promise<SmartImportExtractionResult> {
  return parsePlainTextQuestions(
    String(params.text || ''),
    'plain_text',
    String(params.sourceLabel || '').trim() || 'نص مباشر (Plain Text)'
  );
}
