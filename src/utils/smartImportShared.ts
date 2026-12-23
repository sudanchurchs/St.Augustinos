import type {
  CompetitionQuestionType,
  ExtractedQuestionDraft,
  SmartImportExtractionResult,
} from '../types/competitions';

const ALLOWED_GOOGLE_FORM_HOSTS = new Set(['docs.google.com', 'forms.gle']);

export type SmartImportSourceType =
  | 'google_forms_url'
  | 'pdf_ai'
  | 'camera_ai'
  | 'word_doc'
  | 'plain_text';

export interface StructuredQuizLine {
  text: string;
  isHeading?: boolean;
  isBold?: boolean;
  isHighlight?: boolean;
  isUnderline?: boolean;
  isCenter?: boolean;
  hasDistinctColor?: boolean;
  markedCorrect?: boolean;
  inlineCorrectTexts?: string[];
  tableIndex?: number;
  tableCells?: string[];
}

export function makeImportTempId(prefix = 'imp-q'): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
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

export function normalizeArabicDigits(s: string): string {
  return s
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0));
}

function normalizeArabicText(s: string): string {
  return normalizeArabicDigits(String(s || ''))
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '') // remove tashkeel & tatweel
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

export function isMetadataFieldLabel(label: string): boolean {
  const clean = normalizeArabicText(label);
  if (!clean) return true;
  const patterns = [
    /^(?:ال)?اسم(?:\s+(?:الثلاثي|الرباعي|الكامل|بالكامل|ثلاثي|المتسابق|المشارك|الطالب))?$/,
    /^(?:full\s*)?name$/,
    /^(?:student|participant|your)\s*name$/,
    /^رقم\s*(?:ال)?(?:تليفون|تلفون|هاتف|موبايل|واتس(?:اب)?|الهاتف|الجلوس|القومي)$/,
    /^(?:phone|mobile|whatsapp|tel)(?:\s*number)?$/,
    /^(?:ال)?(?:بريد|ايميل)(?:\s*الالكتروني)?$/,
    /^e-?mail(?:\s*address)?$/,
    /^(?:ال)?(?:سنه|مرحله|كليه|دفعه|فرقه|فصل|صف|شعبه|جامعه|مدرسه|تخصص)(?:\s+(?:الدراسيه|الدراسي))?$/,
    /^(?:ال)?(?:تاريخ|اليوم|الوقت|الموعد|الدرجه|النتيجه|الدرجه الكليه|مجموع الدرجات|الزمن|المده|مده المسابقه|مده الاختبار)$/,
    /^(?:date|time|duration|score|total\s*(?:score|points|marks)|class|grade)$/,
    /^ملاحظات(?:\s+اضافيه)?$/,
    /^(?:اعداد|مراجعه|تصميم|اشراف|تقديم|تحت رعايه|براعي|باشراف|مسؤول)(?:\s|$)/,
    /^(?:prepared\s*by|reviewed\s*by|submitted\s*by)\b/,
  ];
  return patterns.some((re) => re.test(clean));
}

function isTrueFalsePair(labels: string[]): { trueIdx: number; falseIdx: number } | null {
  if (labels.length !== 2) return null;
  const norm = (s: string) =>
    normalizeArabicText(s)
      .replace(/[✓✔✅✗✘×✕()[\].،,:;\-_/\\]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  const a = norm(labels[0]);
  const b = norm(labels[1]);
  const trueWords = new Set(['صح', 'صحيح', 'صواب', 'true', 'yes', 'نعم', 't']);
  const falseWords = new Set(['خطا', 'غلط', 'خاطئ', 'خاطئه', 'false', 'no', 'لا', 'f']);
  if (trueWords.has(a) && falseWords.has(b)) return { trueIdx: 0, falseIdx: 1 };
  if (falseWords.has(a) && trueWords.has(b)) return { trueIdx: 1, falseIdx: 0 };
  return null;
}

/**
 * Extracts `FB_PUBLIC_LOAD_DATA_` JSON payload from a public Google Forms HTML page
 * using balanced bracket scanning (safe against embedded semicolons/strings).
 */
export function extractGoogleFormLoadData(html: string): unknown[] | null {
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
      'تعذر قراءة أسئلة نموذج Google Forms. تأكد أن الرابط لنموذج عام متاح للعرض (وليس صفحة تسجيل دخول أو نموذجاً مغلقاً) أو قم برفع ملف Word أو PDF أو نص مباشر بدلاً من ذلك.'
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

    if (itemType === 6 || itemType === 8 || itemType === 9 || itemType === 11) {
      continue;
    }
    if (!itemTitle) continue;

    if ((itemType === 0 || itemType === 1) && isMetadataFieldLabel(itemTitle)) {
      continue;
    }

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
          tempId: makeImportTempId(),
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
          tempId: makeImportTempId(),
          type: 'mcq',
          text: itemTitle,
          points: 1,
          explanation: itemDesc || undefined,
          allowMultiple: itemType === 4,
          options: opts,
          correctOptionIds: [],
          needsAnswerReview: true,
          warning:
            'حدّد الإجابة الصحيحة قبل الحفظ أو النشر (Google Forms يخفي مفتاح الإجابات عن العرض العام).',
        });
      }
      continue;
    }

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
          tempId: makeImportTempId(),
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

    if (itemType === 0 || itemType === 1) {
      warnings.push(
        `السؤال النصي "${itemTitle}" نوعه إجابة قصيرة/مقالية في Google Forms — يمكنك إضافته كاختيار من متعدد أو صح/خطأ من المراجعة.`
      );
      questions.push({
        tempId: makeImportTempId(),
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
 * Normalizes any raw question list into clean `ExtractedQuestionDraft[]`.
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
      rawType === 'true_false' || rawType === 'table_matching' || rawType === 'text' ? rawType : 'mcq';

    const pointsRaw = Number(obj.points);
    const points =
      Number.isFinite(pointsRaw) && pointsRaw > 0
        ? Math.min(100, Math.round(pointsRaw * 100) / 100)
        : 1;
    const explanation = String(obj.explanation ?? '').trim() || undefined;
    const warning = String(obj.warning ?? '').trim() || undefined;

    if (type === 'text') {
      const correctText = String(obj.correctText ?? '').trim() || undefined;
      const acceptedAnswers = Array.isArray(obj.acceptedAnswers)
        ? obj.acceptedAnswers.map((a) => String(a ?? '').trim()).filter(Boolean)
        : undefined;
      const textPlaceholder = String(obj.textPlaceholder ?? '').trim() || undefined;
      const needsAnswerReview =
        typeof obj.needsAnswerReview === 'boolean'
          ? obj.needsAnswerReview || !correctText
          : !correctText;
      out.push({
        tempId: String(obj.tempId || makeImportTempId()),
        type: 'text',
        text,
        points,
        explanation,
        correctText,
        acceptedAnswers: acceptedAnswers && acceptedAnswers.length > 0 ? acceptedAnswers : undefined,
        textPlaceholder,
        needsAnswerReview,
        warning:
          warning || (!correctText ? 'اكتب الإجابة الصحيحة النموذجية لهذا السؤال الكتابي.' : undefined),
      });
      continue;
    }

    if (type === 'true_false') {
      let correctBoolean: boolean | undefined;
      if (typeof obj.correctBoolean === 'boolean') {
        correctBoolean = obj.hasCorrectBoolean === false ? undefined : obj.correctBoolean;
      }
      const needsAnswerReview =
        typeof obj.needsAnswerReview === 'boolean'
          ? obj.needsAnswerReview || correctBoolean === undefined
          : correctBoolean === undefined;

      out.push({
        tempId: String(obj.tempId || makeImportTempId()),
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
          if (typeof c === 'string') return { id: `ch-${idx + 1}`, text: c.trim() };
          if (c && typeof c === 'object') {
            const co = c as Record<string, unknown>;
            return { id: String(co.id || `ch-${idx + 1}`), text: String(co.text ?? '').trim() };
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
          if (
            typeof ro.correctChoiceId === 'string' &&
            choices.some((c) => c.id === ro.correctChoiceId)
          ) {
            correctChoiceId = ro.correctChoiceId;
          } else if (
            typeof ro.correctChoiceIndex === 'number' &&
            ro.correctChoiceIndex >= 0 &&
            ro.correctChoiceIndex < choices.length
          ) {
            correctChoiceId = choices[ro.correctChoiceIndex].id;
          } else {
            anyMissingMatch = true;
            correctChoiceId = choices[0]?.id || '';
          }
          return { id: String(ro.id || `rw-${rIdx + 1}`), prompt, correctChoiceId };
        })
        .filter((r): r is { id: string; prompt: string; correctChoiceId: string } => r !== null);

      out.push({
        tempId: String(obj.tempId || makeImportTempId()),
        type: 'table_matching',
        text,
        points: Math.max(points, rows.length || 1),
        explanation,
        choices,
        rows,
        partialCredit: obj.partialCredit !== false,
        needsAnswerReview:
          Boolean(obj.needsAnswerReview) ||
          anyMissingMatch ||
          choices.length < 2 ||
          rows.length < 1,
        warning:
          warning || (anyMissingMatch ? 'راجع التوصيل الصحيح لكل صف في الجدول.' : undefined),
      });
      continue;
    }

    const rawOptions = Array.isArray(obj.options) ? obj.options : [];
    const options = rawOptions
      .map((o, idx) => {
        if (typeof o === 'string') return { id: `opt-${idx + 1}`, text: o.trim() };
        if (o && typeof o === 'object') {
          const oo = o as Record<string, unknown>;
          return { id: String(oo.id || `opt-${idx + 1}`), text: String(oo.text ?? '').trim() };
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
      tempId: String(obj.tempId || makeImportTempId()),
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

/* ============================================================================
 * HIGH-ACCURACY QUESTION-FOCUSED PARSER (Word .docx, Plain Text, PDF, OCR)
 * Strictly filters out titles, headings, banners, instructions, and metadata.
 * ============================================================================ */

const LETTER_INDEX_MAP: Record<string, number> = {
  أ: 0,
  ا: 0,
  إ: 0,
  آ: 0,
  a: 0,
  ب: 1,
  b: 1,
  ج: 2,
  c: 2,
  د: 3,
  d: 3,
  ه: 4,
  هـ: 4,
  e: 4,
  و: 5,
  f: 5,
};

const TRUE_ANSWER_RE = /^(?:صح|صحيح|صواب|true|t|yes|نعم|✓|✔|✅|\[\s*✓\s*\])(?:\s*[).!])?$/i;
const FALSE_ANSWER_RE = /^(?:خطا|خطأ|غلط|خاطئ|خاطئه|خاطئة|false|f|no|لا|×|✗|✘|✕|\[\s*×\s*\])(?:\s*[).!])?$/i;

const QUESTION_START_RE =
  /^\s*(?:[\(\[]?\s*(?:س|سؤال|السؤال|Q|q|Question)\s*[0-9]{1,3}\s*[\)\]]?|[0-9]{1,3}\s*(?=[\).:\-–—\/]))\s*[\).:\-–—\/]?\s*(.+)$/;

const PURE_NUMBERED_RE = /^\s*(?:\(\s*([0-9]{1,3})\s*\)|\[?\s*([0-9]{1,3})\s*[\).:\-–—\/])\s*(.+)$/;
const PREFIXED_QUESTION_RE = /^\s*(?:س|سؤال|السؤال|Q|q|Question)\s*([0-9]{1,3})\s*[\).:\-–—\/]?\s*(.+)$/i;

const ANSWER_KEY_SECTION_RE =
  /^(?:نموذج\s+ال(?:ا|إ)جاب(?:ه|ة|ات)|ال(?:ا|إ)جابات(?:\s+الصحيحه|\s+الصحيحة|\s+النموذجيه|\s+النموذجية)?|مفتاح\s+ال(?:ا|إ)جاب(?:ه|ة|ات)|حل(?:ول)?\s+(?:الاسئله|الأسئلة|المسابقه|المسابقة)|answer\s*key|answers?|correct\s*answers?|solutions?)\s*[:：\-–—.]*$/i;

const ANSWER_LINE_RE =
  /^(?:ال(?:ا|إ)جاب(?:ه|ة)(?:\s+الصحيحه|\s+الصحيحة|\s+النموذجيه|\s+النموذجية)?|اجاب(?:ه|ة)|الجواب|جواب|الحل(?:\s+الصحيح)?|answer|ans|correct\s*(?:answer|option)?|key)\s*[:：\-–—=]\s*(.+)$/i;

const EXPLANATION_LINE_RE =
  /^(?:الشرح|شرح|التفسير|تفسير|الشاهد(?:\s+الكتابي)?|شاهد|المرجع|مرجع|الايه|الآية|الدليل|ملاحظه\s+الاجابه|explanation|note|ref(?:erence)?|verse)\s*[:：\-–—]\s*(.+)$/i;

const TF_MARKER_IN_TEXT_RE =
  /[\(\[]\s*(?:صح|صواب|صحيح|✓|✔|true|t)\s*(?:[\/\\|،,]|ام|أم|او|أو|و|or)\s*(?:خطا|خطأ|غلط|خاطئ|×|✗|✘|✕|false|f)\s*[\)\]]/gi;

const INLINE_ANSWER_TAG_RE =
  /[\(\[]\s*(?:ال(?:ا|إ)جاب(?:ه|ة)(?:\s+الصحيحه|\s+الصحيحة)?|الجواب|answer|ans)\s*[:：\-–—]\s*([^\)\]]+)\s*[\)\]]/i;

const POINTS_TAG_RE =
  /[\(\[]\s*([0-9]+(?:\.[0-9]+)?)\s*(?:درجه|درجة|درجات|نقطه|نقطة|نقاط|pt|pts|points?|marks?)\s*[\)\]]|[\(\[]\s*(درجتان|نقطتان|درجة\s+واحدة|درجه\s+واحده|نقطة\s+واحدة|نقطه\s+واحده)\s*[\)\]]/i;

const OPTION_PREFIX_STR = '(?:[✓✔✅*⭐]\\s*)?(?:[\\(\\[]\\s*(?:[أاإآابجدهو]|هـ|[a-fA-F])\\s*[\\)\\]]|(?:[أاإآابجدهو]|هـ|[a-fA-F])\\s*[\\)\\].:\\-–—\\/])';
const BULLET_OPTION_RE = /^\s*(?:([✓✔✅*⭐])\s*)?[-•●○▪▸–—]\s*(.+)$/;
const LETTER_OPTION_RE = /^\s*(?:([✓✔✅*⭐])\s*)?(?:[\(\[]\s*([أاإآابجدهو]|هـ|[a-fA-F])\s*[\)\]]|([أاإآابجدهو]|هـ|[a-fA-F])\s*[\)\].:\-–—\/])\s*(.+)$/;

function stripOptionCorrectMarkers(rawText: string): { text: string; markedCorrect: boolean } {
  let text = rawText.trim();
  let markedCorrect = false;

  if (/^[✓✔✅*⭐]+\s*/.test(text)) {
    markedCorrect = true;
    text = text.replace(/^[✓✔✅*⭐]+\s*/, '').trim();
  }
  if (/[\(\[]\s*(?:صح|صحيحه|صحيحة|الاجابه الصحيحه|الإجابة الصحيحة|اجابه صحيحه|إجابة صحيحة|correct|true|ans|✓|✔|✅)\s*[\)\]]\s*$/i.test(text)) {
    markedCorrect = true;
    text = text
      .replace(/[\(\[]\s*(?:صح|صحيحه|صحيحة|الاجابه الصحيحه|الإجابة الصحيحة|اجابه صحيحه|إجابة صحيحة|correct|true|ans|✓|✔|✅)\s*[\)\]]\s*$/i, '')
      .trim();
  }
  if (/\s*[✓✔✅*⭐]+\s*$/.test(text)) {
    markedCorrect = true;
    text = text.replace(/\s*[✓✔✅*⭐]+\s*$/g, '').trim();
  }
  // Remove trailing punctuation separators like "|" or "/" left over from inline splitting
  text = text.replace(/\s*[|│┃]+\s*$/g, '').trim();
  return { text, markedCorrect };
}

function stripQuestionNumberAndPoints(raw: string): {
  number?: number;
  text: string;
  points?: number;
  inlineHintAns?: string;
} {
  let working = raw.trim();
  let number: number | undefined;
  let points: number | undefined;
  let inlineHintAns: string | undefined;

  const prefMatch = working.match(PREFIXED_QUESTION_RE);
  if (prefMatch) {
    number = Number(prefMatch[1]);
    working = prefMatch[2].trim();
  } else {
    const numMatch = working.match(PURE_NUMBERED_RE);
    if (numMatch) {
      number = Number(numMatch[1] || numMatch[2]);
      working = numMatch[3].trim();
    }
  }

  const ptsMatch = working.match(POINTS_TAG_RE);
  if (ptsMatch) {
    if (ptsMatch[1]) {
      const n = Number(ptsMatch[1]);
      if (Number.isFinite(n) && n > 0 && n <= 100) points = n;
    } else if (/درجتان|نقطتان/.test(ptsMatch[2] || '')) {
      points = 2;
    } else {
      points = 1;
    }
    working = working.replace(POINTS_TAG_RE, ' ').replace(/\s+/g, ' ').trim();
  }

  const ansTagMatch = working.match(INLINE_ANSWER_TAG_RE);
  if (ansTagMatch) {
    inlineHintAns = ansTagMatch[1].trim();
    working = working.replace(INLINE_ANSWER_TAG_RE, ' ').replace(/\s+/g, ' ').trim();
  }

  return { number, text: working, points, inlineHintAns };
}

/**
 * Extracts multiple inline options from a single line like:
 * `أ) الناصرة  ب) بيت لحم  ج) أورشليم  د) أريحا`
 * Also handles a question followed immediately by inline options on the same line:
 * `أين وُلد يسوع؟ أ) الناصرة ب) بيت لحم ج) أورشليم`
 */
function splitInlineOptions(
  line: string,
  inlineCorrectTexts?: string[]
): {
  stemPrefix?: string;
  options: Array<{ letter?: string; text: string; markedCorrect: boolean }>;
} | null {
  const tokenRe = new RegExp(
    `(?:^|[\\s|│┃؛;،,]+)(${OPTION_PREFIX_STR})\\s*`,
    'g'
  );
  const matches: Array<{ index: number; markerStart: number; end: number; marker: string }> = [];
  let m: RegExpExecArray | null;
  while ((m = tokenRe.exec(line)) !== null) {
    const marker = m[1];
    const markerStart = m.index + m[0].indexOf(marker);
    // Avoid matching standalone English single letters inside regular words
    if (/[a-fA-F]/.test(marker) && markerStart > 0) {
      const before = line[markerStart - 1];
      if (/[a-zA-Z0-9]/.test(before)) continue;
    }
    matches.push({ index: m.index, markerStart, end: tokenRe.lastIndex, marker });
  }

  if (matches.length < 2) return null;

  // Verify the sequence looks like real option markers (no duplicate same letters unless bullets)
  const extractLetter = (mk: string) => {
    const clean = mk.replace(/[✓✔✅*⭐()[\].:\-–—\/\s]/g, '').toLowerCase();
    return clean;
  };
  const letters = matches.map((x) => extractLetter(x.marker));
  const uniqueLetters = new Set(letters);
  if (uniqueLetters.size < 2) return null;

  // Ensure the first letter is a valid starting choice (أ/ا/ب/a/b) or all are known option letters
  const allKnown = letters.every((l) => l in LETTER_INDEX_MAP);
  if (!allKnown) return null;

  // Ensure the indices are non-decreasing (prevents accidental matches in Arabic sentences)
  const indices = letters.map((l) => LETTER_INDEX_MAP[l]);
  if (indices[0] > 1) return null;
  for (let i = 1; i < indices.length; i++) {
    if (indices[i] <= indices[i - 1]) return null;
  }

  const stemPrefix = line.slice(0, matches[0].markerStart).replace(/[\s|│┃:：\-–—]+$/g, '').trim();
  const normCorrectSpans = (inlineCorrectTexts || [])
    .map((s) => normalizeArabicText(s))
    .filter((s) => s.length >= 1);

  const options = matches.map((cur, idx) => {
    const nextStart = idx + 1 < matches.length ? matches[idx + 1].markerStart : line.length;
    const rawOpt = line.slice(cur.end, nextStart).trim();
    const starInMarker = /[✓✔✅*⭐]/.test(cur.marker);
    const cleaned = stripOptionCorrectMarkers(rawOpt);
    const normOpt = normalizeArabicText(cleaned.text);
    const spanHit =
      normOpt.length > 0 &&
      normCorrectSpans.some((span) => normOpt === span || span.includes(normOpt) || (normOpt.includes(span) && span.length >= Math.max(2, normOpt.length * 0.6)));
    return {
      letter: letters[idx],
      text: cleaned.text,
      markedCorrect: starInMarker || cleaned.markedCorrect || spanHit,
    };
  }).filter((o) => o.text.length > 0);

  if (options.length < 2) return null;
  return { stemPrefix: stemPrefix || undefined, options };
}

function matchSingleOptionLine(
  line: string,
  allowBullet: boolean,
  inlineCorrectTexts?: string[]
): { letter?: string; text: string; markedCorrect: boolean } | null {
  const m = line.match(LETTER_OPTION_RE);
  if (m) {
    const starPrefix = Boolean(m[1]);
    const letter = (m[2] || m[3] || '').toLowerCase();
    const rawText = m[4].trim();
    // Avoid misreading numbered question "أ..." where line is clearly a sentence ending in ؟ with no other options
    if (!rawText) return null;
    const cleaned = stripOptionCorrectMarkers(rawText);
    const normOpt = normalizeArabicText(cleaned.text);
    const spanHit =
      normOpt.length > 0 &&
      (inlineCorrectTexts || []).some((s) => {
        const ns = normalizeArabicText(s);
        return ns && (normOpt === ns || (normOpt.includes(ns) && ns.length >= Math.max(2, normOpt.length * 0.6)));
      });
    return { letter, text: cleaned.text, markedCorrect: starPrefix || cleaned.markedCorrect || spanHit };
  }
  if (allowBullet) {
    const bm = line.match(BULLET_OPTION_RE);
    if (bm) {
      const starPrefix = Boolean(bm[1]);
      const cleaned = stripOptionCorrectMarkers(bm[2]);
      if (!cleaned.text) return null;
      return { text: cleaned.text, markedCorrect: starPrefix || cleaned.markedCorrect };
    }
  }
  return null;
}

/**
 * Checks whether a line is a divider, page number, church header, title, instruction, or section banner
 * that MUST NOT be turned into a question.
 */
function detectSectionTypeHint(line: string): 'mcq' | 'true_false' | 'table_matching' | null {
  const norm = normalizeArabicText(line);
  if (/صح\s*(?:او|ام|و|\/|\|)\s*(?:خطا|غلط)|صواب\s*(?:او|ام|و|\/|\|)\s*خطا|ضع\s+علامه\s+صح|true\s*(?:or|\/)\s*false/.test(norm)) {
    return 'true_false';
  }
  if (/اختر\s+الاجابه|اختار\s+الاجابه|الاختيار\s+من\s+متعدد|اختر\s+ما\s+بين|multiple\s*choice|choose\s+the\s+correct|select\s+the\s+correct/.test(norm)) {
    return 'mcq';
  }
  if (/صل\s+(?:من|بين)|طابق\s+بين|التوصيل|match\s+(?:the|column)/.test(norm)) {
    return 'table_matching';
  }
  return null;
}

function isPureDividerOrPageNumber(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed) return true;
  if (/^[\s\-_=*~•·.،,/+\\|─━═]+$/.test(trimmed)) return true;
  if (/^(?:صفحه|صفحة|ص|page|p\.?)\s*[0-9]+(?:\s*(?:من|\/|of)\s*[0-9]+)?$/i.test(trimmed)) return true;
  if (/^[\-\[\(]?\s*[0-9]{1,3}\s*[\-\]\)]?$/.test(trimmed)) return true;
  return false;
}

function isInstructionOrSectionBanner(line: string): boolean {
  const norm = normalizeArabicText(line);
  if (!norm) return true;

  // Contains a real question mark -> probably an actual question, NOT a heading
  if (line.includes('؟') || line.includes('?')) return false;

  // Clear closing/greeting/church headers
  const bannerPatterns = [
    /^بسم\s+(?:الاب|الرب|الله)/,
    /^(?:اسره|اجتماع|كنيسه|ايبارشيه|ابرشيه|خدمه|لجنه|فريق|مدرسه\s+احد|مدارس\s+الاحد)\s+/,
    /^(?:سلام\s+ونعمه|تحيه\s+طيبه|اخوتي|احبائي|ابنائي|اعزائي|مع\s+تحيات|مع\s+تمنيات|بالتوفيق|انتهت\s+الاسئله|تم\s+بحمد|بنعمه\s+(?:الرب|الله)|صلوا\s+من\s+اجلنا|شكرا\s+لمشاركتكم|نشكركم|good\s+luck|end\s+of\s+(?:quiz|exam|test))/,
    // Titles & document headers
    /^(?:مسابقه|اختبار|امتحان|تقييم|مراجعه|كويز|quiz|exam|test|competition|contest|worksheet|assignment)\b/,
    /^(?:اسئله|مجموعه\s+الاسئله|بنك\s+الاسئله|ورقه\s+الاسئله|الاسئله|questions?)\s*(?:عن|في|حول|علي|من|:|$)/,
    /^(?:الجزء|القسم|الوحده|الفصل|الباب|الاصحاح|سفر|انجيل|رساله|الدرس|الموضوع|العنوان|المقدمه|مقدمه|تمهيد|ملخص|نبذه|ارشادات|تعليمات|قواعد|شروط|تنبيهات|ملاحظات|هام|مهم|تابع|يتبع|ملحق|section|part|chapter|unit|topic|instructions?|notes?|introduction|overview)\b/,
    // Arabic ordinal section headings like "أولاً: اختر الإجابة الصحيحة" or "ثانياً: ضع علامة صح أو خطأ"
    /^(?:اولا|ثانيا|ثالثا|رابعا|خامسا|سادسا|سابعا|ثامنا|تاسعا|عاشرا|المجموعه\s+(?:الاولي|الثانيه|الثالثه|الرابعه)|السؤال\s+(?:الاول|الثاني|الثالث|الرابع|الخامس|السادس))\s*[:：\-–—.]/,
    // Instruction sentences
    /^(?:اختر|اختار|ضع\s+علامه|اجب\s+عن|اقرا|تخير|ظلل|اكتب\s+كلمه|حدد\s+الاجابه|صل\s+(?:من|بين)|طابق\s+بين|choose\s+the|select\s+the|mark\s+true|answer\s+the\s+following|read\s+the|circle\s+the|match\s+)/,
  ];
  if (bannerPatterns.some((re) => re.test(norm))) return true;

  // Ends with ":" and has no digits/options -> section header (e.g., "أسئلة الإصحاح الخامس:")
  if (/[:：]\s*$/.test(line.trim()) && line.trim().length <= 80) return true;

  return false;
}

function isLikelyTitleLine(line: string, lineIndex: number): boolean {
  if (lineIndex > 6) return false;
  const trimmed = line.trim();
  if (trimmed.length < 4 || trimmed.length > 100) return false;
  if (trimmed.includes('؟') || trimmed.includes('?')) return false;
  if (QUESTION_START_RE.test(trimmed)) return false;
  if (LETTER_OPTION_RE.test(trimmed)) return false;
  if (ANSWER_LINE_RE.test(trimmed) || ANSWER_KEY_SECTION_RE.test(trimmed)) return false;
  const norm = normalizeArabicText(trimmed);
  if (/^(?:مسابقه|اختبار|امتحان|تقييم|انجيل|رساله|سفر|الاصحاح|اسئله\s+(?:عن|في|حول)|quiz|exam|test|competition)/.test(norm)) {
    return true;
  }
  return false;
}

function parseAnswerKeyLine(rawLine: string): Array<{ number: number; answer: string }> {
  const results: Array<{ number: number; answer: string }> = [];
  const line = normalizeArabicDigits(rawLine).trim();
  if (!line) return results;

  // Match multiple compact pairs on one line: "1-ب | 2-ج | 3-صح | 4-خطأ" or "1. A, 2. B"
  const pairRe =
    /(?:^|[\s|│┃؛;،,]+)(?:س|سؤال|Q|q)?\s*([0-9]{1,3})\s*[\).:\-–—=]\s*([^\s|│┃؛;،,]+(?:\s+(?!(?:س|سؤال|Q|q)?\s*[0-9]{1,3}\s*[\).:\-–—=])[^\s|│┃؛;،,]+){0,6})/g;
  let m: RegExpExecArray | null;
  while ((m = pairRe.exec(line)) !== null) {
    const num = Number(m[1]);
    const ans = m[2].trim();
    if (num >= 1 && num <= 500 && ans) {
      results.push({ number: num, answer: ans });
    }
  }
  return results;
}

function resolveBooleanAnswer(ansRaw: string): boolean | undefined {
  const clean = normalizeArabicText(ansRaw)
    .replace(/[().:\-–—\[\]✓✔✅×✗✘✕!]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const origTrim = ansRaw.trim();
  if (TRUE_ANSWER_RE.test(origTrim) || /^(?:صح|صحيح|صواب|true|t|yes|نعم)$/.test(clean)) {
    return true;
  }
  if (FALSE_ANSWER_RE.test(origTrim) || /^(?:خطا|غلط|خاطئ|خاطئه|false|f|no|لا)$/.test(clean)) {
    return false;
  }
  return undefined;
}

function resolveMcqAnswerIds(
  ansRaw: string,
  options: Array<{ id: string; text: string; letter?: string }>
): string[] {
  const trimmed = normalizeArabicDigits(ansRaw).trim();
  if (!trimmed || options.length === 0) return [];

  // Split potential multi-answers like "أ و ج" or "أ، ب" or "A, C"
  const parts = trimmed
    .split(/\s*(?:[،,;&+\/\\]|\s+و\s+|\s+and\s+)\s*/i)
    .map((p) => p.replace(/[().:\-\[\]✓✔✅*⭐]/g, '').trim())
    .filter(Boolean);

  const ids = new Set<string>();

  for (const part of parts) {
    const lower = part.toLowerCase();
    // 1) Exact match with parsed option letter (e.g., أ / ب / a / b)
    const letterHit = options.find((o) => o.letter && o.letter.toLowerCase() === lower);
    if (letterHit) {
      ids.add(letterHit.id);
      continue;
    }
    // 2) Position by letter map (أ=0, ب=1, ج=2, د=3)
    if (lower in LETTER_INDEX_MAP && options[LETTER_INDEX_MAP[lower]]) {
      ids.add(options[LETTER_INDEX_MAP[lower]].id);
      continue;
    }
    // 3) Numeric option index (1-based)
    if (/^[1-9]$/.test(lower)) {
      const idx = Number(lower) - 1;
      if (options[idx]) {
        ids.add(options[idx].id);
        continue;
      }
    }
    // 4) Exact or strong text match against option text
    const normPart = normalizeArabicText(part);
    if (normPart.length >= 1) {
      const exactHit = options.find((o) => normalizeArabicText(o.text) === normPart);
      if (exactHit) {
        ids.add(exactHit.id);
        continue;
      }
      if (normPart.length >= 2) {
        const subHit = options.find((o) => {
          const no = normalizeArabicText(o.text);
          return no.includes(normPart) || (normPart.includes(no) && no.length >= 2);
        });
        if (subHit) ids.add(subHit.id);
      }
    }
  }

  return Array.from(ids);
}

interface RawOption {
  letter?: string;
  text: string;
  markedCorrect: boolean;
  isBold?: boolean;
  isHighlight?: boolean;
  isUnderline?: boolean;
  hasDistinctColor?: boolean;
}

interface RawQuestionBlock {
  sectionIndex: number;
  sectionTypeHint: 'mcq' | 'true_false' | 'table_matching' | null;
  number?: number;
  questionText: string;
  points?: number;
  explanation?: string;
  options: RawOption[];
  hintAns?: string;
  fromTable?: boolean;
}

/**
 * Parses Word tables into either question blocks, answer-key mappings, or matching questions.
 */
function parseTableRows(
  rows: string[][],
  sectionIndex: number,
  sectionTypeHint: 'mcq' | 'true_false' | 'table_matching' | null
): {
  questions: ExtractedQuestionDraft[];
  answerKeyMap: Map<number, string>;
} {
  const questions: ExtractedQuestionDraft[] = [];
  const answerKeyMap = new Map<number, string>();
  if (rows.length < 2) return { questions, answerKeyMap };

  const headerNorm = rows[0].map((c) => normalizeArabicText(c));
  const fullHeader = headerNorm.join(' ');

  // Case 1: Answer Key Table (e.g., "رقم السؤال | الإجابة الصحيحة")
  if (
    headerNorm.length >= 2 &&
    /(?:الاجابه|الجواب|answer|key)/.test(fullHeader) &&
    !/(?:السؤال|نص السؤال|question)/.test(fullHeader)
  ) {
    for (let r = 1; r < rows.length; r++) {
      const cells = rows[r];
      // Support multi-column answer key tables like [1, ب, 2, صح, 3, ج]
      for (let c = 0; c + 1 < cells.length; c += 2) {
        const num = Number(normalizeArabicDigits(cells[c]).replace(/[^0-9]/g, ''));
        const ans = cells[c + 1].trim();
        if (num >= 1 && num <= 500 && ans) {
          answerKeyMap.set(num, ans);
        }
      }
    }
    return { questions, answerKeyMap };
  }

  // Case 2: Structured Question Bank Table (columns include Question + Answer/Options)
  const qCol = headerNorm.findIndex((h) => /(?:السؤال|نص السؤال|question)/.test(h));
  const ansCol = headerNorm.findIndex((h) => /(?:الاجابه|الجواب|correct|answer)/.test(h));
  if (qCol !== -1 && (ansCol !== -1 || headerNorm.length >= 3)) {
    const optCols = headerNorm
      .map((h, i) => ({ h, i }))
      .filter(({ h, i }) => i !== qCol && i !== ansCol && /(?:خيار|اختيار|ا|أ|ب|ج|د|option|choice)/.test(h))
      .map(({ i }) => i);

    for (let r = 1; r < rows.length; r++) {
      const cells = rows[r];
      const qText = (cells[qCol] || '').trim();
      if (!qText || isMetadataFieldLabel(qText)) continue;
      const ansText = ansCol !== -1 ? (cells[ansCol] || '').trim() : '';

      if (optCols.length >= 2) {
        const opts = optCols
          .map((ci, idx) => ({
            id: `opt-${idx + 1}`,
            text: (cells[ci] || '').trim(),
          }))
          .filter((o) => o.text.length > 0);
        if (opts.length >= 2) {
          const correctIds = resolveMcqAnswerIds(ansText, opts);
          questions.push({
            tempId: makeImportTempId(),
            type: 'mcq',
            text: qText,
            points: 1,
            allowMultiple: correctIds.length > 1,
            options: opts,
            correctOptionIds: correctIds,
            needsAnswerReview: correctIds.length === 0,
            warning: correctIds.length === 0 ? 'راجع الاختيارات وحدد الإجابة الصحيحة.' : undefined,
          });
          continue;
        }
      }

      const tfBool = ansText ? resolveBooleanAnswer(ansText) : undefined;
      if (tfBool !== undefined || sectionTypeHint === 'true_false') {
        questions.push({
          tempId: makeImportTempId(),
          type: 'true_false',
          text: qText,
          points: 1,
          correctBoolean: tfBool,
          needsAnswerReview: tfBool === undefined,
          warning: tfBool === undefined ? 'حدّد الإجابة الصحيحة (صح أو خطأ).' : undefined,
        });
      }
    }
    if (questions.length > 0) return { questions, answerKeyMap };
  }

  // Case 3: 2-Column Matching Table (e.g., "الشخصية | العمل" or "العمود الأول | العمود الثاني")
  const hasHeader =
    /(?:العمود|الشخصي|العباره|المفهوم|المكان|الاسم|القائمه|column|item|term|match)/.test(fullHeader) ||
    rows[0].every((c) => c.trim().length > 0 && c.trim().length <= 35 && !/[؟?]/.test(c));
  const dataRows = hasHeader ? rows.slice(1) : rows;
  if (rows[0].length === 2 && dataRows.length >= 2) {
    const pairs = dataRows
      .map((r) => ({ prompt: (r[0] || '').trim(), choice: (r[1] || '').trim() }))
      .filter((p) => p.prompt && p.choice && !isMetadataFieldLabel(p.prompt));

    if (pairs.length >= 2) {
      const choices = pairs.map((p, idx) => ({ id: `ch-${idx + 1}`, text: p.choice }));
      const matchRows = pairs.map((p, idx) => ({
        id: `rw-${idx + 1}`,
        prompt: p.prompt,
        correctChoiceId: choices[idx].id,
      }));
      questions.push({
        tempId: makeImportTempId(),
        type: 'table_matching',
        text: hasHeader
          ? `طابق بين (${rows[0][0].trim()}) و(${rows[0][1].trim()})`
          : 'طابق كل عبارة في العمود الأول بما يناسبها في العمود الثاني',
        points: matchRows.length,
        choices,
        rows: matchRows,
        partialCredit: true,
        needsAnswerReview: true,
        warning: 'تحقّق من الترتيب الصحيح للتوصيل بين العمودين (تم ربط كل صف بما يقابله في الجدول).',
      });
    }
  }

  void sectionIndex;
  return { questions, answerKeyMap };
}

/**
 * Core high-accuracy structured quiz extractor shared across:
 * Word (.docx), Plain Text (.txt / pasted text), PDF, and Camera/OCR.
 */
export function extractStructuredQuestionsFromLines(
  rawLines: StructuredQuizLine[],
  sourceType: SmartImportSourceType,
  sourceLabel: string
): SmartImportExtractionResult {
  if (!Array.isArray(rawLines) || rawLines.length === 0) {
    throw new Error(
      sourceType === 'word_doc'
        ? 'ملف Word لا يحتوي على نص واضح أو أسئلة مقروءة.'
        : sourceType === 'plain_text'
        ? 'يرجى لصق النص أو رفع ملف نصي يحتوي على أسئلة المسابقة أولاً.'
        : sourceType === 'pdf_ai'
        ? 'لم يتم العثور على نص مقروء داخل ملف PDF. تأكد أن الملف واضح أو يحتوي على أسئلة.'
        : 'لم يتم التعرف على نص واضح في الصور. حاول التصوير بإضاءة جيدة وزاوية مستقيمة.'
    );
  }

  let suggestedTitle = '';
  let sectionIndex = 0;
  let activeSectionType: 'mcq' | 'true_false' | 'table_matching' | null = null;
  let inAnswerKeyMode = false;

  const blocks: RawQuestionBlock[] = [];
  let current: RawQuestionBlock | null = null;
  const globalAnswerKey = new Map<number, string>();
  const sectionAnswerKeys = new Map<string, string>(); // `${sectionIdx}:${num}` -> answer
  const tableBuckets = new Map<number, { rows: string[][]; sectionIndex: number; sectionTypeHint: 'mcq' | 'true_false' | 'table_matching' | null }>();

  const flushCurrent = () => {
    if (current) {
      blocks.push(current);
      current = null;
    }
  };

  for (let i = 0; i < rawLines.length; i++) {
    const entry = rawLines[i];

    // Collect table rows separately so they can be analyzed as a complete table
    if (entry.tableIndex !== undefined && Array.isArray(entry.tableCells)) {
      flushCurrent();
      const bucket = tableBuckets.get(entry.tableIndex) || {
        rows: [],
        sectionIndex,
        sectionTypeHint: activeSectionType,
      };
      bucket.rows.push(entry.tableCells.map((c) => normalizeArabicDigits(c).replace(/\s+/g, ' ').trim()));
      tableBuckets.set(entry.tableIndex, bucket);
      continue;
    }

    const line = normalizeArabicDigits(String(entry.text || ''))
      .replace(/[\u200E\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g, '') // strip bidi controls
      .replace(/\s+/g, ' ')
      .trim();

    if (!line || isPureDividerOrPageNumber(line)) continue;

    // 1) Detect Answer Key Section Header (e.g., "نموذج الإجابة:")
    if (ANSWER_KEY_SECTION_RE.test(line)) {
      flushCurrent();
      inAnswerKeyMode = true;
      continue;
    }

    // 2) Inside Answer Key Section: map answers back to questions instead of creating fake questions!
    if (inAnswerKeyMode) {
      const pairs = parseAnswerKeyLine(line);
      for (const pair of pairs) {
        if (!globalAnswerKey.has(pair.number)) {
          globalAnswerKey.set(pair.number, pair.answer);
        }
        sectionAnswerKeys.set(`${sectionIndex}:${pair.number}`, pair.answer);
      }
      // If a brand new section banner appears after answer key, leave answer key mode
      if (pairs.length === 0 && (entry.isHeading || isInstructionOrSectionBanner(line))) {
        const hint = detectSectionTypeHint(line);
        if (hint) {
          inAnswerKeyMode = false;
          sectionIndex += 1;
          activeSectionType = hint;
        }
      }
      continue;
    }

    // 3) Word explicit headings (Title / Subtitle / Heading 1..6) -> NEVER turn into questions!
    if (entry.isHeading) {
      flushCurrent();
      if (!suggestedTitle && line.length >= 3 && line.length <= 120 && !isMetadataFieldLabel(line) && !isPureDividerOrPageNumber(line)) {
        suggestedTitle = line;
      }
      const hint = detectSectionTypeHint(line);
      if (hint) {
        sectionIndex += 1;
        activeSectionType = hint;
      }
      continue;
    }

    // 4) Inline Explanation / Bible Verse line attached to current question
    const expMatch = line.match(EXPLANATION_LINE_RE);
    if (expMatch && current) {
      const expText = expMatch[1].trim();
      current.explanation = current.explanation ? `${current.explanation} — ${expText}` : expText;
      continue;
    }

    // 5) Inline Answer line attached to current question (e.g., "الإجابة: ب" or "الجواب: صح")
    const ansMatch = line.match(ANSWER_LINE_RE);
    if (ansMatch && current) {
      current.hintAns = ansMatch[1].trim();
      continue;
    }

    // 6) Skip participant metadata lines (Name, Phone, Email, Year, Date, Duration)
    const labelPart = line.replace(/[:：].*$/, '').trim();
    if (isMetadataFieldLabel(labelPart) && !line.includes('؟') && !line.includes('?')) {
      continue;
    }

    // 7) Detect section headers / titles / instructions / greetings
    if (isInstructionOrSectionBanner(line)) {
      if (!suggestedTitle && isLikelyTitleLine(line, i)) {
        suggestedTitle = line;
      }
      const hint = detectSectionTypeHint(line);
      if (hint) {
        flushCurrent();
        sectionIndex += 1;
        activeSectionType = hint;
      } else if (!current || current.options.length > 0) {
        flushCurrent();
      }
      continue;
    }

    // 8) Check if the line contains MULTIPLE inline options (e.g. "أ) ... ب) ... ج) ... د) ...")
    const inlineSplit = splitInlineOptions(line, entry.inlineCorrectTexts);
    if (inlineSplit) {
      if (inlineSplit.stemPrefix) {
        // Check if stemPrefix itself is a numbered or standalone question
        const parsedStem = stripQuestionNumberAndPoints(inlineSplit.stemPrefix);
        if (
          parsedStem.text.length >= 3 &&
          (parsedStem.number !== undefined ||
            inlineSplit.stemPrefix.includes('؟') ||
            inlineSplit.stemPrefix.includes('?') ||
            !current ||
            current.options.length > 0)
        ) {
          flushCurrent();
          current = {
            sectionIndex,
            sectionTypeHint: activeSectionType,
            number: parsedStem.number,
            questionText: parsedStem.text,
            points: parsedStem.points,
            hintAns: parsedStem.inlineHintAns,
            options: inlineSplit.options.map((o) => ({ ...o })),
          };
          continue;
        }
      }
      if (current) {
        current.options.push(...inlineSplit.options.map((o) => ({ ...o })));
        continue;
      }
    }

    // 9) Check single option line (أ) / ب) / a) / b) / bullet)
    const optMatch = matchSingleOptionLine(line, Boolean(current && !QUESTION_START_RE.test(line)), entry.inlineCorrectTexts);
    if (optMatch && current) {
      current.options.push({
        ...optMatch,
        markedCorrect: Boolean(optMatch.markedCorrect || entry.markedCorrect),
        isBold: entry.isBold,
        isHighlight: entry.isHighlight,
        isUnderline: entry.isUnderline,
        hasDistinctColor: entry.hasDistinctColor,
      });
      continue;
    }

    // 10) Check explicit numbered question line ("1.", "1-", "س1:", "Q1:")
    if (QUESTION_START_RE.test(line)) {
      const parsed = stripQuestionNumberAndPoints(line);
      // Guard against numbered instruction lines like "1. اختر الإجابة الصحيحة"
      if (isInstructionOrSectionBanner(parsed.text) && !parsed.text.includes('؟') && !parsed.text.includes('?')) {
        const hint = detectSectionTypeHint(parsed.text);
        if (hint) {
          flushCurrent();
          sectionIndex += 1;
          activeSectionType = hint;
        }
        continue;
      }
      // If current block has options and the new number is 1 while previous was >= 2, bump sectionIndex for clean answer keys
      if (current && current.number !== undefined && parsed.number === 1 && current.number >= 2) {
        sectionIndex += 1;
      }
      flushCurrent();
      current = {
        sectionIndex,
        sectionTypeHint: activeSectionType,
        number: parsed.number,
        questionText: parsed.text,
        points: parsed.points,
        hintAns: parsed.inlineHintAns,
        options: [],
      };
      continue;
    }

    // 11) Unnumbered standalone question line (contains ؟/? or explicit T/F marker)
    const hasQuestionSignal =
      line.includes('؟') ||
      line.includes('?') ||
      TF_MARKER_IN_TEXT_RE.test(line);
    TF_MARKER_IN_TEXT_RE.lastIndex = 0;

    if (hasQuestionSignal) {
      const parsed = stripQuestionNumberAndPoints(line);
      flushCurrent();
      current = {
        sectionIndex,
        sectionTypeHint: activeSectionType,
        number: parsed.number,
        questionText: parsed.text,
        points: parsed.points,
        hintAns: parsed.inlineHintAns,
        options: [],
      };
      continue;
    }

    // 12) Check if we're starting a new title line right at the top (before any question)
    if (!current) {
      if (!suggestedTitle && isLikelyTitleLine(line, i)) {
        suggestedTitle = line;
      }
      // In plain text/Word mode, do NOT turn random non-question lines (titles, headers, intros) into questions!
      continue;
    }

    // 13) Continuation line of a multi-line question (ONLY if no options yet and it's not centered/bold title-like)
    if (current.options.length === 0 && !entry.isCenter && line.length <= 220) {
      const parsedCont = stripQuestionNumberAndPoints(line);
      if (parsedCont.points && !current.points) current.points = parsedCont.points;
      if (parsedCont.inlineHintAns && !current.hintAns) current.hintAns = parsedCont.inlineHintAns;
      current.questionText = `${current.questionText} ${parsedCont.text}`.trim();
    }
  }
  flushCurrent();

  // Process any extracted Word tables
  const tableQuestions: ExtractedQuestionDraft[] = [];
  for (const [, bucket] of tableBuckets.entries()) {
    const tRes = parseTableRows(bucket.rows, bucket.sectionIndex, bucket.sectionTypeHint);
    tableQuestions.push(...tRes.questions);
    for (const [num, ans] of tRes.answerKeyMap.entries()) {
      if (!globalAnswerKey.has(num)) globalAnswerKey.set(num, ans);
    }
  }

  // Build final clean questions
  const questions: ExtractedQuestionDraft[] = [];
  const seenNormalizedTexts = new Set<string>();
  const warnings: string[] = [];
  let formattingDetectedCount = 0;

  for (let bIdx = 0; bIdx < blocks.length; bIdx++) {
    const b = blocks[bIdx];
    let qText = b.questionText.replace(/\s+/g, ' ').trim();
    if (qText.length < 4) continue;

    // Resolve any answer hint from inline answer OR end-of-document answer key
    const fallbackNum = b.number ?? bIdx + 1;
    const effectiveHint =
      b.hintAns ||
      (b.number !== undefined ? sectionAnswerKeys.get(`${b.sectionIndex}:${b.number}`) : undefined) ||
      (b.number !== undefined ? globalAnswerKey.get(b.number) : undefined) ||
      (blocks.every((x) => x.number === undefined) ? globalAnswerKey.get(fallbackNum) : undefined);

    const hasInlineTfMarker = TF_MARKER_IN_TEXT_RE.test(qText);
    TF_MARKER_IN_TEXT_RE.lastIndex = 0;
    const isTfByOptions =
      b.options.length === 2 && isTrueFalsePair(b.options.map((o) => o.text)) !== null;
    const isTfBySection =
      b.sectionTypeHint === 'true_false' && b.options.length === 0;

    const isTrueFalse = hasInlineTfMarker || isTfByOptions || isTfBySection;

    // Strip redundant (صح / خطأ) tag from clean question text
    if (hasInlineTfMarker) {
      qText = qText.replace(TF_MARKER_IN_TEXT_RE, ' ').replace(/\s+/g, ' ').trim();
      qText = qText.replace(/[:：\-–—]\s*$/, '').trim();
    }
    if (qText.length < 4) continue;

    const dedupeKey = normalizeArabicText(qText);
    if (seenNormalizedTexts.has(dedupeKey)) continue;
    seenNormalizedTexts.add(dedupeKey);

    if (isTrueFalse) {
      let correctBoolean: boolean | undefined;
      if (effectiveHint) {
        correctBoolean = resolveBooleanAnswer(effectiveHint);
      }
      if (correctBoolean === undefined && b.options.length === 2) {
        const tfMarked = b.options.find((o) => o.markedCorrect);
        if (tfMarked) {
          correctBoolean = resolveBooleanAnswer(tfMarked.text);
        }
      }
      questions.push({
        tempId: makeImportTempId(),
        type: 'true_false',
        text: qText,
        points: b.points || 1,
        explanation: b.explanation,
        correctBoolean,
        needsAnswerReview: correctBoolean === undefined,
        warning:
          correctBoolean === undefined
            ? 'حدّد الإجابة الصحيحة (صح أو خطأ) ثم احفظ المسابقة.'
            : undefined,
      });
      continue;
    }

    if (b.options.length >= 2) {
      // Smart Word formatting differential check: if 1..(N-1) options share highlight/bold/underline/color
      // that the rest do NOT have, mark them automatically as correct!
      const formattedOptions = b.options.map((o) => ({ ...o }));
      const hasAnyExplicitMark = formattedOptions.some((o) => o.markedCorrect);
      if (!hasAnyExplicitMark && formattedOptions.length >= 2) {
        const checks: Array<(o: RawOption) => boolean> = [
          (o) => Boolean(o.isHighlight),
          (o) => Boolean(o.hasDistinctColor),
          (o) => Boolean(o.isUnderline),
          (o) => Boolean(o.isBold),
        ];
        for (const fn of checks) {
          const hitCount = formattedOptions.filter(fn).length;
          if (hitCount >= 1 && hitCount < formattedOptions.length) {
            formattedOptions.forEach((o) => {
              if (fn(o)) o.markedCorrect = true;
            });
            formattingDetectedCount += 1;
            break;
          }
        }
      }

      const options = formattedOptions.map((o, idx) => ({
        id: `opt-${idx + 1}`,
        text: o.text,
        letter: o.letter,
      }));
      let correctOptionIds = formattedOptions
        .map((o, idx) => (o.markedCorrect ? `opt-${idx + 1}` : ''))
        .filter(Boolean);

      if (correctOptionIds.length === 0 && effectiveHint) {
        correctOptionIds = resolveMcqAnswerIds(effectiveHint, options);
      }

      const cleanOptions = options.map(({ id, text }) => ({ id, text }));
      const allowMultiple =
        correctOptionIds.length > 1 ||
        /اختر\s+اكثر\s+من|اختار\s+اكثر\s+من|اختر\s+كل\s+ما\s+ينطبق|select\s+all|more\s+than\s+one/i.test(
          normalizeArabicText(qText)
        );

      questions.push({
        tempId: makeImportTempId(),
        type: 'mcq',
        text: qText,
        points: b.points || 1,
        explanation: b.explanation,
        allowMultiple,
        options: cleanOptions,
        correctOptionIds,
        needsAnswerReview: correctOptionIds.length === 0,
        warning:
          correctOptionIds.length === 0
            ? 'راجع الاختيارات وحدد الإجابة الصحيحة.'
            : undefined,
      });
      continue;
    }

    // Only keep an option-less question if it genuinely looks like a question (explicitly numbered or contains ؟/?)
    if (b.number !== undefined || qText.includes('؟') || qText.includes('?')) {
      questions.push({
        tempId: makeImportTempId(),
        type: 'mcq',
        text: qText,
        points: b.points || 1,
        explanation: b.explanation,
        allowMultiple: false,
        options: [
          { id: 'opt-1', text: 'خيار 1 (عدّل النص)' },
          { id: 'opt-2', text: 'خيار 2 (عدّل النص)' },
        ],
        correctOptionIds: [],
        needsAnswerReview: true,
        warning: 'تم استخراج نص السؤال بدون خيارات — عدّل الاختيارات أو حوّله لصح/خطأ من المراجعة.',
      });
    }
  }

  for (const tq of tableQuestions) {
    const dk = normalizeArabicText(tq.text);
    if (!seenNormalizedTexts.has(dk)) {
      seenNormalizedTexts.add(dk);
      questions.push(tq);
    }
  }

  if (questions.length === 0) {
    throw new Error(
      sourceType === 'word_doc'
        ? 'لم يتم العثور على أسئلة واضحة داخل ملف Word. تأكد أن الأسئلة مرقّمة (مثل: 1. ما هو...؟) أو تنتهي بعلامة استفهام (؟) مع اختياراتها.'
        : sourceType === 'plain_text'
        ? 'لم يتم العثور على أسئلة واضحة في النص المُدخل. اكتب كل سؤال مرقّماً (مثل: 1. نص السؤال؟) وأسفله الاختيارات (أ) ... ب) ...).'
        : 'لم يتم العثور على أسئلة واضحة. حاول رفع ملف أو صورة أوضح أو استخدام النص المباشر.'
    );
  }

  const withAnswersCount = questions.filter((q) => !q.needsAnswerReview).length;
  const needReviewCount = questions.length - withAnswersCount;

  if (withAnswersCount > 0) {
    warnings.push(
      `تم اكتشاف الإجابة الصحيحة تلقائياً لـ ${withAnswersCount} من أصل ${questions.length} سؤال بدقة.`
    );
  }
  if (formattingDetectedCount > 0) {
    warnings.push(
      `تم رصد تنسيق التمييز/التلوين/الخط العريض في Word لـ ${formattingDetectedCount} سؤال وتحديد إجاباتها تلقائياً.`
    );
  }
  if (needReviewCount > 0) {
    warnings.push(
      `يوجد ${needReviewCount} سؤال بدون إجابة محددة — راجعها وحدد الإجابة الصحيحة قبل النشر.`
    );
  }

  const cleanFileTitle = sourceLabel
    .replace(/\.(docx|doc|txt|md|pdf)$/i, '')
    .replace(/[_-]+/g, ' ')
    .trim();

  return {
    sourceType,
    sourceLabel,
    suggestedTitle:
      suggestedTitle ||
      cleanFileTitle ||
      (sourceType === 'word_doc'
        ? 'مسابقة من ملف Word'
        : sourceType === 'plain_text'
        ? 'مسابقة من نص مباشر'
        : sourceType === 'pdf_ai'
        ? 'مسابقة من PDF'
        : 'مسابقة من الصور'),
    suggestedDescription: '',
    questions,
    warnings,
  };
}

/**
 * Pure parser converting extracted Arabic/English quiz text (Plain Text, PDF.js, Tesseract OCR)
 * into structured `ExtractedQuestionDraft[]` strictly focused on questions & answers (no titles/headings).
 */
export function parsePlainTextQuestions(
  rawText: string,
  sourceType: 'pdf_ai' | 'camera_ai' | 'plain_text',
  sourceLabel: string
): SmartImportExtractionResult {
  const lines = String(rawText || '')
    .split(/\r?\n/)
    .map((text): StructuredQuizLine => ({ text }));
  return extractStructuredQuestionsFromLines(lines, sourceType, sourceLabel);
}
