import { GoogleGenAI } from '@google/genai';
import type {
  SmartImportExtractionResult,
} from '../src/types/competitions.ts';
import {
  isAllowedGoogleFormUrl,
  normalizeExtractedQuestions,
  parseGoogleFormHtml,
  parsePlainTextQuestions,
} from '../src/utils/smartImportShared.ts';
import { extractQuestionsFromWordBytes } from '../src/utils/wordDocxExtractor.ts';

export {
  isAllowedGoogleFormUrl,
  normalizeExtractedQuestions,
  parseGoogleFormHtml,
  parsePlainTextQuestions,
};

const MAX_GOOGLE_FORM_BYTES = 3 * 1024 * 1024; // 3 MB HTML safety cap
const MAX_PDF_BYTES = 12 * 1024 * 1024; // 12 MB PDF cap
const MAX_IMAGE_BYTES = 8 * 1024 * 1024; // 8 MB per image cap
const MAX_IMAGE_COUNT = 10;
const ALLOWED_IMAGE_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp']);

let geminiClient: GoogleGenAI | null = null;

function getGeminiClient(): GoogleGenAI {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) {
    throw new Error(
      'خدمة الذكاء الاصطناعي لاستخراج الأسئلة من PDF والصور غير مفعلة حالياً على الخادم. يرجى التأكد من إعداد مفتاح Gemini في الإعدادات (Settings > Secrets).'
    );
  }
  if (!geminiClient) {
    geminiClient = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
  }
  return geminiClient;
}

/**
 * Safely fetches a public Google Forms URL (with strict SSRF allowlist & redirect checking)
 * and parses its embedded form definition.
 */
export async function fetchAndParseGoogleForm(rawUrl: string): Promise<SmartImportExtractionResult> {
  let currentUrl = isAllowedGoogleFormUrl(rawUrl);
  if (!currentUrl) {
    throw new Error(
      'يرجى إدخال رابط صحيح لنموذج Google Forms يبدأ بـ https://docs.google.com/forms/ أو https://forms.gle/'
    );
  }

  // Handle up to 3 redirects, strictly re-checking every hop against the allowlist
  let response: Response | null = null;
  for (let hop = 0; hop < 4; hop += 1) {
    const res = await fetch(currentUrl.toString(), {
      method: 'GET',
      redirect: 'manual',
      signal: AbortSignal.timeout(15000),
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; StAugustinosCompetitions/1.0)',
        Accept: 'text/html,application/xhtml+xml',
      },
    });

    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get('location');
      if (!location) {
        throw new Error('تعذر متابعة رابط Google Forms المختصر.');
      }
      const nextUrl = isAllowedGoogleFormUrl(new URL(location, currentUrl).toString());
      if (!nextUrl) {
        throw new Error(
          'رابط التحويل من Google Forms لا يؤدي إلى نموذج عام متاح (ربما يتطلب تسجيل دخول بحساب جوجل).'
        );
      }
      currentUrl = nextUrl;
      continue;
    }

    response = res;
    break;
  }

  if (!response) {
    throw new Error('تعددت التحويلات أثناء فتح رابط Google Forms.');
  }

  if (!response.ok) {
    if (response.status === 401 || response.status === 403) {
      throw new Error(
        'هذا النموذج خاص أو مغلق ويتطلب صلاحية دخول. افتح إعدادات Google Forms واجعله متاحاً للمشاركة أو ارفع PDF/صور للأسئلة.'
      );
    }
    throw new Error(`تعذر فتح رابط Google Forms (رمز الاستجابة ${response.status}).`);
  }

  const contentLength = Number(response.headers.get('content-length') || 0);
  if (contentLength > MAX_GOOGLE_FORM_BYTES) {
    throw new Error('حجم صفحة النموذج أكبر من الحد المسموح.');
  }

  const html = await response.text();
  if (html.length > MAX_GOOGLE_FORM_BYTES) {
    throw new Error('حجم صفحة النموذج أكبر من الحد المسموح.');
  }

  return parseGoogleFormHtml(html, currentUrl.toString());
}

/**
 * Strips optional data-URL prefix (`data:image/jpeg;base64,...`) and validates base64 payload size.
 */
function stripBase64DataUrl(raw: string): { base64: string; detectedMime?: string } {
  const s = String(raw || '').trim();
  const match = s.match(/^data:([^;]+);base64,(.+)$/s);
  if (match) {
    return {
      detectedMime: match[1].toLowerCase().trim(),
      base64: match[2].replace(/\s+/g, ''),
    };
  }
  return { base64: s.replace(/\s+/g, '') };
}

function estimateBase64Bytes(b64: string): number {
  return Math.floor((b64.length * 3) / 4);
}

const GEMINI_QUIZ_SCHEMA = {
  type: 'object',
  properties: {
    suggestedTitle: {
      type: 'string',
      description: 'Competition title if visible in the document/images, otherwise short Arabic title describing the quiz.',
    },
    suggestedDescription: {
      type: 'string',
      description: 'Short Arabic description or chapters covered if visible, otherwise empty string.',
    },
    warnings: {
      type: 'array',
      items: { type: 'string' },
      description: 'Brief Arabic notes about blurry text, missing answer keys, or adapted essay questions.',
    },
    questions: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          type: {
            type: 'string',
            enum: ['mcq', 'true_false', 'table_matching'],
          },
          text: {
            type: 'string',
            description: 'The exact question text in its original language (Arabic or English).',
          },
          points: {
            type: 'number',
            description: 'Question points if explicitly shown, otherwise 1 (or row count for table_matching).',
          },
          explanation: {
            type: 'string',
            description: 'Bible verse reference or explanation if explicitly shown, otherwise empty string.',
          },
          allowMultiple: {
            type: 'boolean',
            description: 'True only when MCQ clearly allows picking more than one correct answer.',
          },
          options: {
            type: 'array',
            items: { type: 'string' },
            description: 'For mcq only: list of option texts in order (without bullet letters like أ/ب/ج).',
          },
          correctOptionIndices: {
            type: 'array',
            items: { type: 'integer' },
            description: 'For mcq only: 0-based indices of options clearly marked as correct in the source. Empty array if answer key is not visible!',
          },
          hasCorrectBoolean: {
            type: 'boolean',
            description: 'For true_false only: true if the correct answer (صح/خطأ) is explicitly shown/marked in the source.',
          },
          correctBoolean: {
            type: 'boolean',
            description: 'For true_false only: true = صح, false = خطأ (only meaningful when hasCorrectBoolean is true).',
          },
          choices: {
            type: 'array',
            items: { type: 'string' },
            description: 'For table_matching only: column/column-B answer choices.',
          },
          rows: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                prompt: { type: 'string' },
                correctChoiceIndex: {
                  type: 'integer',
                  description: '0-based index into choices if marked in source, otherwise -1.',
                },
              },
              required: ['prompt', 'correctChoiceIndex'],
            },
          },
          needsAnswerReview: {
            type: 'boolean',
            description: 'True if the correct answer was not explicitly marked/visible in the source.',
          },
          warning: {
            type: 'string',
            description: 'Optional short Arabic review note for this question.',
          },
        },
        required: ['type', 'text', 'points', 'needsAnswerReview'],
      },
    },
  },
  required: ['suggestedTitle', 'suggestedDescription', 'questions', 'warnings'],
};

const GEMINI_SYSTEM_INSTRUCTION = `أنت خبير دقيق في استخراج أسئلة المسابقات الدينية والدراسية من ملفات PDF والصور (المطبوعة أو المكتوبة بخط اليد) باللغتين العربية والإنجليزية.

قواعد الاستخراج الإلزامية:
1. استخرج كل سؤال في جميع الصفحات/الصور بالترتيب الدقيق دون اختصار أو حذف أي سؤال.
2. حدد نوع السؤال بدقة:
   - "true_false": أي سؤال صح أو خطأ / صواب أو خطأ / (✓ أو ×) / True or False.
   - "mcq": أي سؤال اختيار من متعدد (اختيار واحد أو متعدد مع allowMultiple: true إذا طُلِب أكثر من إجابة). احذف حروف الترقيم (أ - ، ب - ، A. ، 1.) من بداية نص الاختيارات.
   - "table_matching": أي سؤال توصيل بين عمودين أو جدول مطابقة. ضع عناصر العمود الثاني في choices وعناصر العمود الأول في rows.
   - إذا كان هناك سؤال من نوع آخر (مثل "أكمل" أو "من قائل" أو "اذكر")، حوّله إلى "mcq" بأقرب صياغة دقيقة وضع تحذيراً عربياً واضحاً في warning مع needsAnswerReview: true حتى يراجعه المسؤول.
3. مهم جداً بشأن الإجابات الصحيحة:
   - إذا كانت الإجابة الصحيحة موضحة بوضوح في الملف/الصورة (دائرة، خط تحتها، لون مختلف، علامة ✓، أو جدول نموذج إجابة في نهاية PDF)، سجّلها بدقة واجعل needsAnswerReview: false.
   - إذا لم تكن الإجابة الصحيحة محددة في المصدر، اترك correctOptionIndices فارغة [] أو hasCorrectBoolean: false أو correctChoiceIndex: -1، واجعل needsAnswerReview: true. لا تخمّن الإجابة أبداً بدون دليل!
4. إذا وُجد شاهد كتابي أو شرح إجابة (مثل متى 5: 3)، ضعه في explanation.
5. لا تُضِف حقول بيانات المشارك (مثل الاسم، رقم التليفون، البريد الإلكتروني، التاريخ) كأسئلة.
6. ارجع JSON صالح مطابق للمخطط المطلوب فقط.`;

function translateGeminiError(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err || '');
  if (/API_KEY_INVALID|401|403|PERMISSION_DENIED/i.test(msg)) {
    return 'تعذر الاتصال بخدمة الذكاء الاصطناعي. يرجى التحقق من مفتاح Gemini في Settings > Secrets.';
  }
  if (/RESOURCE_EXHAUSTED|429/i.test(msg)) {
    return 'تم الوصول إلى الحد المؤقت لطلبات الذكاء الاصطناعي. يرجى الانتظار قليلاً ثم المحاولة مرة أخرى.';
  }
  if (/NOT_FOUND|404/i.test(msg)) {
    return 'نموذج الاستخراج غير متوفر حالياً. يرجى المحاولة لاحقاً.';
  }
  if (/غير مفعلة حالياً/.test(msg)) {
    return msg;
  }
  return 'تعذر تحليل الملف أو الصور حالياً. يرجى التأكد من وضوح الصورة/الملف والمحاولة مرة أخرى.';
}


/**
 * Extracts structured questions from a PDF document using Gemini Interactions API.
 */
export async function extractQuestionsFromPdf(params: {
  fileName: string;
  dataBase64: string;
  hint?: string;
}): Promise<SmartImportExtractionResult> {
  const { base64, detectedMime } = stripBase64DataUrl(params.dataBase64);
  if (!base64) {
    throw new Error('ملف PDF فارغ أو غير صالح.');
  }
  if (detectedMime && detectedMime !== 'application/pdf') {
    throw new Error('يرجى رفع ملف بصيغة PDF فقط.');
  }
  if (estimateBase64Bytes(base64) > MAX_PDF_BYTES) {
    throw new Error('حجم ملف PDF يتجاوز الحد المسموح (12 ميجابايت). يرجى ضغط الملف أو تقسيمه.');
  }

  const ai = getGeminiClient();
  const userPrompt = params.hint?.trim()
    ? `استخرج جميع الأسئلة من ملف PDF التالي بكل دقة (صح وغلط، اختيار من متعدد، توصيل/جدول). ملاحظة إضافية من المسؤول: ${params.hint.trim()}`
    : 'استخرج جميع الأسئلة من ملف PDF التالي بكل دقة وبجميع أنواعها (صح وغلط، اختيار من متعدد، توصيل/جدول).';

  try {
    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      system_instruction: GEMINI_SYSTEM_INSTRUCTION,
      input: [
        {
          type: 'document',
          mime_type: 'application/pdf',
          data: base64,
        },
        {
          type: 'text',
          text: userPrompt,
        },
      ],
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: GEMINI_QUIZ_SCHEMA,
      },
      store: false,
    });

    const rawText = interaction.output_text?.trim() || '{}';
    const parsed = JSON.parse(rawText) as Record<string, unknown>;
    const questions = normalizeExtractedQuestions(
      Array.isArray(parsed.questions) ? parsed.questions : []
    );
    if (questions.length === 0) {
      throw new Error(
        'لم يتم العثور على أسئلة واضحة داخل ملف PDF. تأكد أن الملف يحتوي على أسئلة مقروءة وحاول مرة أخرى.'
      );
    }

    const rawWarnings = Array.isArray(parsed.warnings)
      ? parsed.warnings.map((w) => String(w).trim()).filter(Boolean)
      : [];

    return {
      sourceType: 'pdf_ai',
      sourceLabel: params.fileName || 'ملف PDF',
      suggestedTitle: String(parsed.suggestedTitle || '').trim() || params.fileName.replace(/\.pdf$/i, ''),
      suggestedDescription: String(parsed.suggestedDescription || '').trim(),
      questions,
      warnings: rawWarnings,
    };
  } catch (err) {
    if (err instanceof Error && /لم يتم العثور على أسئلة/.test(err.message)) {
      throw err;
    }
    throw new Error(translateGeminiError(err));
  }
}

/**
 * Extracts structured questions from 1..10 camera snapshots or uploaded images using Gemini.
 */
export async function extractQuestionsFromImages(params: {
  images: Array<{ dataBase64: string; mimeType?: string; name?: string }>;
  hint?: string;
}): Promise<SmartImportExtractionResult> {
  if (!Array.isArray(params.images) || params.images.length === 0) {
    throw new Error('يرجى التقاط صورة واحدة على الأقل أو اختيار صور الأسئلة.');
  }
  if (params.images.length > MAX_IMAGE_COUNT) {
    throw new Error(`الحد الأقصى للصور في المرة الواحدة هو ${MAX_IMAGE_COUNT} صور.`);
  }

  const contentBlocks: Array<
    | { type: 'image'; mime_type: string; data: string }
    | { type: 'text'; text: string }
  > = [];

  params.images.forEach((img, idx) => {
    const { base64, detectedMime } = stripBase64DataUrl(img.dataBase64);
    const mime = (detectedMime || img.mimeType || 'image/jpeg').toLowerCase().trim();
    if (!base64) {
      throw new Error(`الصورة رقم ${idx + 1} فارغة أو غير صالحة.`);
    }
    if (!ALLOWED_IMAGE_MIMES.has(mime)) {
      throw new Error(`صيغة الصورة رقم ${idx + 1} غير مدعومة. استخدم JPG أو PNG أو WebP.`);
    }
    if (estimateBase64Bytes(base64) > MAX_IMAGE_BYTES) {
      throw new Error(`حجم الصورة رقم ${idx + 1} كبير جداً (الحد الأقصى 8 ميجابايت لكل صورة).`);
    }
    contentBlocks.push({
      type: 'image',
      mime_type: mime,
      data: base64,
    });
  });

  const userPrompt = params.hint?.trim()
    ? `اقرأ جميع الصور المرفقة (${params.images.length} صفحة/صورة) بالترتيب واستخرج كل الأسئلة الموجودة فيها بجميع أنواعها (صح وغلط، اختيار من متعدد، توصيل/جدول، أو أي نوع سؤال). ملاحظة من المسؤول: ${params.hint.trim()}`
    : `اقرأ جميع الصور المرفقة (${params.images.length} صفحة/صورة) بالترتيب واستخرج كل الأسئلة الموجودة فيها بجميع أنواعها (صح وغلط، اختيار من متعدد، توصيل/جدول، أو أي نوع سؤال).`;

  contentBlocks.push({ type: 'text', text: userPrompt });

  const ai = getGeminiClient();

  try {
    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      system_instruction: GEMINI_SYSTEM_INSTRUCTION,
      input: contentBlocks,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: GEMINI_QUIZ_SCHEMA,
      },
      store: false,
    });

    const rawText = interaction.output_text?.trim() || '{}';
    const parsed = JSON.parse(rawText) as Record<string, unknown>;
    const questions = normalizeExtractedQuestions(
      Array.isArray(parsed.questions) ? parsed.questions : []
    );
    if (questions.length === 0) {
      throw new Error(
        'لم يتم التعرف على أسئلة واضحة في الصور. حاول التصوير بإضاءة جيدة وزاوية مستقيمة وأعد المحاولة.'
      );
    }

    const rawWarnings = Array.isArray(parsed.warnings)
      ? parsed.warnings.map((w) => String(w).trim()).filter(Boolean)
      : [];

    return {
      sourceType: 'camera_ai',
      sourceLabel: `${params.images.length} صورة من الكاميرا/المعرض`,
      suggestedTitle: String(parsed.suggestedTitle || '').trim() || 'مسابقة مستخرجة من الصور',
      suggestedDescription: String(parsed.suggestedDescription || '').trim(),
      questions,
      warnings: rawWarnings,
    };
  } catch (err) {
    if (err instanceof Error && /لم يتم التعرف على أسئلة/.test(err.message)) {
      throw err;
    }
    throw new Error(translateGeminiError(err));
  }
}

const MAX_WORD_BYTES = 12 * 1024 * 1024; // 12 MB Word .docx cap

/**
 * Extracts structured questions from a Word (.docx) file using the exact same
 * deterministic XML parser as the browser (zero divergence between server & GitHub Pages).
 */
export async function extractQuestionsFromWord(params: {
  fileName: string;
  dataBase64: string;
}): Promise<SmartImportExtractionResult> {
  const { base64 } = stripBase64DataUrl(params.dataBase64);
  if (!base64) {
    throw new Error('ملف Word فارغ أو غير صالح.');
  }
  if (estimateBase64Bytes(base64) > MAX_WORD_BYTES) {
    throw new Error('حجم ملف Word يتجاوز 12 ميجابايت. يرجى ضغط الملف أو تقسيمه.');
  }
  const bytes = new Uint8Array(Buffer.from(base64, 'base64'));
  return extractQuestionsFromWordBytes(bytes, params.fileName || 'competition.docx');
}

/**
 * Extracts structured questions from plain text (pasted or uploaded .txt/.md)
 * strictly filtering out titles, headings, instructions, and metadata.
 */
export function extractQuestionsFromPlainText(params: {
  text: string;
  sourceLabel?: string;
}): SmartImportExtractionResult {
  const text = String(params.text || '');
  if (text.length > 1024 * 1024) {
    throw new Error('النص طويل جداً. الحد الأقصى 1 ميجابايت.');
  }
  return parsePlainTextQuestions(
    text,
    'plain_text',
    String(params.sourceLabel || '').trim() || 'نص مباشر (Plain Text)'
  );
}
