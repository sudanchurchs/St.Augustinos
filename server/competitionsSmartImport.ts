import { GoogleGenAI } from '@google/genai';
import type {
  CompetitionQuestionType,
  ExtractedQuestionDraft,
  SmartImportExtractionResult,
} from '../src/types/competitions.ts';
import { createEntityId } from './competitionsLogic.ts';

const ALLOWED_GOOGLE_FORM_HOSTS = new Set(['docs.google.com', 'forms.gle']);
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
 * Validates that a user-provided Google Forms URL uses HTTPS and points ONLY
 * to trusted Google Forms hosts (prevents SSRF against internal/arbitrary hosts).
 */
export function isAllowedGoogleFormUrl(rawUrl: string): URL | null {
  try {
    const parsed = new URL(String(rawUrl || '').trim());
    if (parsed.protocol !== 'https:') return null;
    const host = parsed.hostname.toLowerCase();
    if (!ALLOWED_GOOGLE_FORM_HOSTS.has(host)) return null;
    if (host === 'docs.google.com' && !parsed.pathname.startsWith('/forms/')) {
      return null;
    }
    if (parsed.username || parsed.password) return null;
    return parsed;
  } catch {
    return null;
  }
}

function isMetadataFieldLabel(label: string): boolean {
  const clean = String(label || '')
    .replace(/[\u064B-\u065F\u0670]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .toLowerCase()
    .trim();
  if (!clean) return true;
  const patterns = [
    /^(?:ال)?اسم(?:\s+(?:الثلاثي|الرباعي|الكامل|بالكامل|ثلاثي))?$/,
    /^(?:full\s*)?name$/,
    /^رقم\s*(?:ال)?(?:تليفون|هاتف|موبايل|واتس(?:اب)?|الهاتف)$/,
    /^(?:phone|mobile|whatsapp)(?:\s*number)?$/,
    /^(?:ال)?(?:بريد|ايميل|إيميل)(?:\s*الالكتروني)?$/,
    /^e-?mail(?:\s*address)?$/,
    /^(?:ال)?(?:سنه|مرحله|كليه|دفعه|فرقه)(?:\s+الدراسيه)?$/,
    /^ملاحظات(?:\s+اضافيه)?$/,
  ];
  return patterns.some((re) => re.test(clean));
}

function isTrueFalsePair(labels: string[]): { trueIdx: number; falseIdx: number } | null {
  if (labels.length !== 2) return null;
  const norm = (s: string) =>
    s
      .replace(/[\u064B-\u065F\u0670]/g, '')
      .replace(/[أإآٱ]/g, 'ا')
      .replace(/ة/g, 'ه')
      .replace(/[✓✔✗✘×()[\].،,:;\-_/]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .toLowerCase();
  const a = norm(labels[0]);
  const b = norm(labels[1]);
  const trueWords = new Set(['صح', 'صحيح', 'صواب', 'true', 'yes', 'نعم']);
  const falseWords = new Set(['خطا', 'غلط', 'خاطئ', 'false', 'no', 'لا']);
  if (trueWords.has(a) && falseWords.has(b)) return { trueIdx: 0, falseIdx: 1 };
  if (falseWords.has(a) && trueWords.has(b)) return { trueIdx: 1, falseIdx: 0 };
  return null;
}

/**
 * Extracts `FB_PUBLIC_LOAD_DATA_` JSON payload from a public Google Forms HTML page
 * using balanced bracket scanning (safe against embedded semicolons/strings).
 */
function extractGoogleFormLoadData(html: string): unknown[] | null {
  const marker = 'FB_PUBLIC_LOAD_DATA_';
  const markerIdx = html.indexOf(marker);
  if (markerIdx === -1) return null;

  const eqIdx = html.indexOf('=', markerIdx);
  if (eqIdx === -1) return null;

  const startIdx = html.indexOf('[', eqIdx);
  if (startIdx === -1) return null;

  let depth = 0;
  let inString = false;
  let escapeNext = false;

  for (let i = startIdx; i < html.length; i += 1) {
    const ch = html[i];
    if (inString) {
      if (escapeNext) {
        escapeNext = false;
      } else if (ch === '\\') {
        escapeNext = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }
    if (ch === '"') {
      inString = true;
      continue;
    }
    if (ch === '[') {
      depth += 1;
    } else if (ch === ']') {
      depth -= 1;
      if (depth === 0) {
        const rawJson = html.slice(startIdx, i + 1);
        try {
          const parsed = JSON.parse(rawJson);
          return Array.isArray(parsed) ? parsed : null;
        } catch {
          return null;
        }
      }
    }
  }
  return null;
}

/**
 * Pure parser converting public Google Form HTML into structured quiz question drafts.
 */
export function parseGoogleFormHtml(
  html: string,
  sourceUrl: string
): SmartImportExtractionResult {
  const loadData = extractGoogleFormLoadData(html);
  if (!loadData) {
    throw new Error(
      'تعذر قراءة أسئلة نموذج Google Forms. تأكد أن الرابط لنموذج عام متاح للعرض (وليس صفحة تسجيل دخول أو نموذجاً مغلقاً) أو قم برفع ملف PDF أو صور الأسئلة بدلاً من ذلك.'
    );
  }

  const formInfo = Array.isArray(loadData[1]) ? (loadData[1] as unknown[]) : [];
  const rawTitle = String(formInfo[8] ?? loadData[3] ?? '').trim();
  const rawDesc = String(formInfo[0] ?? '').trim();
  const items = Array.isArray(formInfo[1]) ? (formInfo[1] as unknown[]) : [];

  const questions: ExtractedQuestionDraft[] = [];
  const warnings: string[] = [];

  for (const rawItem of items) {
    if (!Array.isArray(rawItem)) continue;
    const itemTitle = String(rawItem[1] ?? '').trim();
    const itemDesc = String(rawItem[2] ?? '').trim();
    const itemType = Number(rawItem[3]);
    const itemPayload = Array.isArray(rawItem[4]) ? (rawItem[4] as unknown[]) : [];

    // Section headers (8), images (6), videos (11), page breaks (9)
    if (itemType === 6 || itemType === 8 || itemType === 9 || itemType === 11) {
      continue;
    }
    if (!itemTitle) continue;

    // Skip obvious participant metadata fields (Name, Phone, Email, etc.)
    if ((itemType === 0 || itemType === 1) && isMetadataFieldLabel(itemTitle)) {
      continue;
    }

    // Multiple Choice (2), Dropdown (3), Checkboxes (4)
    if (itemType === 2 || itemType === 3 || itemType === 4) {
      const subEntry = Array.isArray(itemPayload[0]) ? (itemPayload[0] as unknown[]) : [];
      const rawOptions = Array.isArray(subEntry[1]) ? (subEntry[1] as unknown[]) : [];
      const optionLabels = rawOptions
        .map((opt) => (Array.isArray(opt) ? String(opt[0] ?? '').trim() : ''))
        .filter((txt) => txt.length > 0);

      if (optionLabels.length < 2) {
        warnings.push(`تم تخطي سؤال "${itemTitle}" لعدم وجود خيارات كافية.`);
        continue;
      }

      const tfPair = itemType !== 4 ? isTrueFalsePair(optionLabels) : null;
      if (tfPair) {
        questions.push({
          tempId: createEntityId('imp-q'),
          type: 'true_false',
          text: itemTitle,
          points: 1,
          explanation: itemDesc || undefined,
          correctBoolean: undefined,
          needsAnswerReview: true,
          warning: 'حدّد الإجابة الصحيحة (صح أو خطأ) لأن Google Forms لا يعرض مفتاح الإجابة للعامة.',
        });
      } else {
        const opts = optionLabels.map((txt, idx) => ({
          id: `opt-${idx + 1}`,
          text: txt,
        }));
        questions.push({
          tempId: createEntityId('imp-q'),
          type: 'mcq',
          text: itemTitle,
          points: 1,
          explanation: itemDesc || undefined,
          allowMultiple: itemType === 4,
          options: opts,
          correctOptionIds: [],
          needsAnswerReview: true,
          warning: 'حدّد الإجابة الصحيحة قبل الحفظ أو النشر (Google Forms يخفي مفتاح الإجابات عن العرض العام).',
        });
      }
      continue;
    }

    // Multiple-Choice Grid / Table Matching (7)
    if (itemType === 7 && itemPayload.length > 0) {
      const firstRow = Array.isArray(itemPayload[0]) ? (itemPayload[0] as unknown[]) : [];
      const rawCols = Array.isArray(firstRow[1]) ? (firstRow[1] as unknown[]) : [];
      const colLabels = rawCols
        .map((c) => (Array.isArray(c) ? String(c[0] ?? '').trim() : ''))
        .filter((txt) => txt.length > 0);
      const choices = colLabels.map((txt, i) => ({
        id: `ch-${i + 1}`,
        text: txt,
      }));
      const rows = itemPayload
        .map((entry, rIdx) => {
          if (!Array.isArray(entry)) return null;
          const rowLabelArr = Array.isArray(entry[3]) ? (entry[3] as unknown[]) : [];
          const prompt = String(rowLabelArr[0] ?? '').trim();
          if (!prompt) return null;
          return {
            id: `rw-${rIdx + 1}`,
            prompt,
            correctChoiceId: choices[0]?.id || '',
          };
        })
        .filter((r): r is { id: string; prompt: string; correctChoiceId: string } => r !== null);

      if (rows.length > 0 && choices.length >= 2) {
        questions.push({
          tempId: createEntityId('imp-q'),
          type: 'table_matching',
          text: itemTitle,
          points: Math.max(1, rows.length),
          explanation: itemDesc || undefined,
          choices,
          rows,
          partialCredit: true,
          needsAnswerReview: true,
          warning: 'راجع وعيّن الاختيار الصحيح لكل صف في سؤال التوصيل/الجدول.',
        });
        continue;
      }
    }

    // Short text / paragraph non-metadata questions — convert as placeholder MCQ flagged for review
    if (itemType === 0 || itemType === 1) {
      warnings.push(
        `السؤال النصي "${itemTitle}" نوعه إجابة قصيرة/مقالية في Google Forms — يمكنك إضافته كاختيار من متعدد أو صح/خطأ من المراجعة.`
      );
      questions.push({
        tempId: createEntityId('imp-q'),
        type: 'mcq',
        text: itemTitle,
        points: 1,
        explanation: itemDesc || undefined,
        allowMultiple: false,
        options: [
          { id: 'opt-1', text: 'خيار 1 (عدّل النص)' },
          { id: 'opt-2', text: 'خيار 2 (عدّل النص)' },
        ],
        correctOptionIds: [],
        needsAnswerReview: true,
        warning: 'هذا السؤال كان إجابة نصية في Google Forms — عدّل الاختيارات وحدد الإجابة الصحيحة أو احذفه.',
      });
    }
  }

  if (questions.length === 0) {
    throw new Error(
      'لم يتم العثور على أسئلة مسابقة داخل نموذج Google Forms هذا. تأكد أن النموذج يحتوي على أسئلة اختياري أو صح/خطأ أو جدول توصيل.'
    );
  }

  if (questions.some((q) => q.needsAnswerReview)) {
    warnings.unshift(
      'تم استخراج جميع الأسئلة والخيارات بنجاح. ولأن Google Forms يخفي الإجابات الصحيحة عن العرض العام، يرجى تحديد الإجابة الصحيحة لكل سؤال في شاشة المراجعة أدناه قبل النشر.'
    );
  }

  return {
    sourceType: 'google_forms_url',
    sourceLabel: sourceUrl,
    suggestedTitle: rawTitle || 'مسابقة مستوردة من Google Forms',
    suggestedDescription: rawDesc,
    questions,
    warnings,
  };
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
 * Normalizes any raw question list (from Gemini, Google Forms, or client review submission)
 * into clean `ExtractedQuestionDraft[]` guaranteed safe for UI editing & saving.
 */
export function normalizeExtractedQuestions(rawList: unknown[]): ExtractedQuestionDraft[] {
  const out: ExtractedQuestionDraft[] = [];
  if (!Array.isArray(rawList)) return out;

  for (const item of rawList) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const text = String(obj.text ?? '').trim();
    if (!text) continue;

    const rawType = String(obj.type ?? 'mcq').trim();
    const type: CompetitionQuestionType =
      rawType === 'true_false' || rawType === 'table_matching' ? rawType : 'mcq';

    const pointsRaw = Number(obj.points);
    const points = Number.isFinite(pointsRaw) && pointsRaw > 0 ? Math.min(100, Math.round(pointsRaw * 100) / 100) : 1;
    const explanation = String(obj.explanation ?? '').trim() || undefined;
    const warning = String(obj.warning ?? '').trim() || undefined;

    if (type === 'true_false') {
      let correctBoolean: boolean | undefined;
      if (typeof obj.correctBoolean === 'boolean') {
        if (obj.hasCorrectBoolean === false) {
          correctBoolean = undefined;
        } else {
          correctBoolean = obj.correctBoolean;
        }
      }
      const needsAnswerReview =
        typeof obj.needsAnswerReview === 'boolean'
          ? obj.needsAnswerReview || correctBoolean === undefined
          : correctBoolean === undefined;

      out.push({
        tempId: String(obj.tempId || createEntityId('imp-q')),
        type: 'true_false',
        text,
        points,
        explanation,
        correctBoolean,
        needsAnswerReview,
        warning:
          warning ||
          (correctBoolean === undefined ? 'حدّد الإجابة الصحيحة (صح أو خطأ).' : undefined),
      });
      continue;
    }

    if (type === 'table_matching') {
      const rawChoices = Array.isArray(obj.choices) ? obj.choices : [];
      const choices = rawChoices
        .map((c, idx) => {
          if (typeof c === 'string') {
            return { id: `ch-${idx + 1}`, text: c.trim() };
          }
          if (c && typeof c === 'object') {
            const co = c as Record<string, unknown>;
            return {
              id: String(co.id || `ch-${idx + 1}`),
              text: String(co.text ?? '').trim(),
            };
          }
          return { id: `ch-${idx + 1}`, text: '' };
        })
        .filter((c) => c.text.length > 0);

      const rawRows = Array.isArray(obj.rows) ? obj.rows : [];
      let anyMissingMatch = false;
      const rows = rawRows
        .map((r, rIdx) => {
          if (!r || typeof r !== 'object') return null;
          const ro = r as Record<string, unknown>;
          const prompt = String(ro.prompt ?? '').trim();
          if (!prompt) return null;
          let correctChoiceId = '';
          if (typeof ro.correctChoiceId === 'string' && choices.some((c) => c.id === ro.correctChoiceId)) {
            correctChoiceId = ro.correctChoiceId;
          } else if (typeof ro.correctChoiceIndex === 'number' && ro.correctChoiceIndex >= 0 && ro.correctChoiceIndex < choices.length) {
            correctChoiceId = choices[ro.correctChoiceIndex].id;
          } else {
            anyMissingMatch = true;
            correctChoiceId = choices[0]?.id || '';
          }
          return {
            id: String(ro.id || `rw-${rIdx + 1}`),
            prompt,
            correctChoiceId,
          };
        })
        .filter((r): r is { id: string; prompt: string; correctChoiceId: string } => r !== null);

      out.push({
        tempId: String(obj.tempId || createEntityId('imp-q')),
        type: 'table_matching',
        text,
        points: Math.max(points, rows.length || 1),
        explanation,
        choices,
        rows,
        partialCredit: obj.partialCredit !== false,
        needsAnswerReview: Boolean(obj.needsAnswerReview) || anyMissingMatch || choices.length < 2 || rows.length < 1,
        warning:
          warning ||
          (anyMissingMatch ? 'راجع التوصيل الصحيح لكل صف في الجدول.' : undefined),
      });
      continue;
    }

    // MCQ
    const rawOptions = Array.isArray(obj.options) ? obj.options : [];
    const options = rawOptions
      .map((o, idx) => {
        if (typeof o === 'string') {
          return { id: `opt-${idx + 1}`, text: o.trim() };
        }
        if (o && typeof o === 'object') {
          const oo = o as Record<string, unknown>;
          return {
            id: String(oo.id || `opt-${idx + 1}`),
            text: String(oo.text ?? '').trim(),
          };
        }
        return { id: `opt-${idx + 1}`, text: '' };
      })
      .filter((o) => o.text.length > 0);

    let correctOptionIds: string[] = [];
    if (Array.isArray(obj.correctOptionIds)) {
      const validIds = new Set(options.map((o) => o.id));
      correctOptionIds = obj.correctOptionIds
        .map((id) => String(id))
        .filter((id) => validIds.has(id));
    } else if (Array.isArray(obj.correctOptionIndices)) {
      correctOptionIds = obj.correctOptionIndices
        .map((idx) => Number(idx))
        .filter((idx) => Number.isInteger(idx) && idx >= 0 && idx < options.length)
        .map((idx) => options[idx].id);
    }
    correctOptionIds = Array.from(new Set(correctOptionIds));

    const allowMultiple = Boolean(obj.allowMultiple) || correctOptionIds.length > 1;
    const needsAnswerReview =
      Boolean(obj.needsAnswerReview) || correctOptionIds.length === 0 || options.length < 2;

    out.push({
      tempId: String(obj.tempId || createEntityId('imp-q')),
      type: 'mcq',
      text,
      points,
      explanation,
      allowMultiple,
      options,
      correctOptionIds,
      needsAnswerReview,
      warning:
        warning ||
        (correctOptionIds.length === 0
          ? 'حدّد الإجابة الصحيحة قبل الحفظ أو النشر.'
          : options.length < 2
          ? 'أضف خيارين على الأقل.'
          : undefined),
    });
  }

  return out;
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
