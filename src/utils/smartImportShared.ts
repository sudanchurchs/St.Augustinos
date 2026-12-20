import type {
  CompetitionQuestionType,
  ExtractedQuestionDraft,
  SmartImportExtractionResult,
} from '../types/competitions';

const ALLOWED_GOOGLE_FORM_HOSTS = new Set(['docs.google.com', 'forms.gle']);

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

export function isMetadataFieldLabel(label: string): boolean {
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

    // Short text / paragraph non-metadata questions — convert as placeholder MCQ flagged for review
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
 * Normalizes any raw question list (from Gemini, Google Forms, browser OCR, or client review submission)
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
    const points =
      Number.isFinite(pointsRaw) && pointsRaw > 0
        ? Math.min(100, Math.round(pointsRaw * 100) / 100)
        : 1;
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
          return {
            id: String(ro.id || `rw-${rIdx + 1}`),
            prompt,
            correctChoiceId,
          };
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

function normalizeArabicDigits(s: string): string {
  return s
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0));
}

function stripQuestionNumberPrefix(line: string): string {
  return line
    .replace(/^\s*(?:س|سؤال|Q|q)?\s*[0-9٠-٩]{1,3}\s*[\).:\-–—\/]\s*/, '')
    .trim();
}

function matchOptionLine(line: string): { text: string; markedCorrect: boolean } | null {
  const m = line.match(
    /^\s*(?:([✓✔*])\s*)?(?:[\(\[]?\s*(?:[أابجدهو]|[a-dA-D])\s*[\)\].:\-–—]|[-•●○])\s*(.+)$/
  );
  if (!m) return null;
  let text = m[2].trim();
  let markedCorrect = Boolean(m[1]);
  if (/[✓✔\*]$/.test(text) || /\(\s*صح\s*\)|\*\s*$/i.test(text)) {
    markedCorrect = true;
    text = text.replace(/[✓✔\*]+$/g, '').trim();
  }
  return text ? { text, markedCorrect } : null;
}

/**
 * Pure client-side parser converting extracted Arabic/English quiz text (from PDF.js or Tesseract OCR)
 * into structured `ExtractedQuestionDraft[]` ready for admin review and saving.
 */
export function parsePlainTextQuestions(
  rawText: string,
  sourceType: 'pdf_ai' | 'camera_ai',
  sourceLabel: string
): SmartImportExtractionResult {
  const lines = normalizeArabicDigits(String(rawText || ''))
    .split(/\r?\n/)
    .map((l) => l.replace(/\s+/g, ' ').trim())
    .filter((l) => l.length > 1);

  if (lines.length === 0) {
    throw new Error(
      sourceType === 'pdf_ai'
        ? 'لم يتم العثور على نص مقروء داخل ملف PDF. تأكد أن الملف واضح أو يحتوي على أسئلة.'
        : 'لم يتم التعرف على نص واضح في الصور. حاول التصوير بإضاءة جيدة وزاوية مستقيمة.'
    );
  }

  const questionStartRe = /^\s*(?:س|سؤال|Q|q)?\s*[0-9]{1,3}\s*[\).:\-–—\/]\s*\S+/;
  const answerKeyLineRe = /^(?:الإجابة(?:\s+الصحيحة)?|الاجابة|الجواب|answer|ans)\s*[:\-–—]\s*(.+)$/i;

  const blocks: Array<{ questionText: string; options: Array<{ text: string; markedCorrect: boolean }>; hintAns?: string }> = [];
  let current: { questionText: string; options: Array<{ text: string; markedCorrect: boolean }>; hintAns?: string } | null = null;

  for (const line of lines) {
    if (isMetadataFieldLabel(line.replace(/[:：].*$/, ''))) continue;

    const ansMatch = line.match(answerKeyLineRe);
    if (ansMatch && current) {
      current.hintAns = ansMatch[1].trim();
      continue;
    }

    const optMatch = matchOptionLine(line);
    if (optMatch && current) {
      current.options.push(optMatch);
      continue;
    }

    if (questionStartRe.test(line)) {
      if (current) blocks.push(current);
      current = { questionText: stripQuestionNumberPrefix(line), options: [] };
      continue;
    }

    if (!current) {
      // Check if line looks like a question (contains ؟ or ? or صح/خطأ hint)
      if (line.includes('؟') || line.includes('?') || /صح\s*(?:أو|و|\/)\s*(?:خطأ|غلط)/.test(line)) {
        current = { questionText: line, options: [] };
      }
      continue;
    }

    if (current.options.length === 0) {
      current.questionText = `${current.questionText} ${line}`.trim();
    } else if (line.includes('؟') || line.includes('?')) {
      blocks.push(current);
      current = { questionText: line, options: [] };
    }
  }
  if (current) blocks.push(current);

  const questions: ExtractedQuestionDraft[] = [];

  for (const b of blocks) {
    const qText = b.questionText.trim();
    if (qText.length < 3) continue;

    const isTfText =
      /\(\s*(?:صح|صواب)\s*[\/\\|وأ]\s*(?:خطأ|غلط|خاطئ)\s*\)|\(\s*[✓✔]\s*[\/\\|و]\s*[×✗✘]\s*\)|true\s*[\/|]\s*false/i.test(
        qText
      ) ||
      (b.options.length === 2 && isTrueFalsePair(b.options.map((o) => o.text)) !== null);

    if (isTfText) {
      let correctBoolean: boolean | undefined;
      if (b.hintAns) {
        if (/^(?:صح|صحيح|صواب|true|✓|✔)$/i.test(b.hintAns)) correctBoolean = true;
        else if (/^(?:خطأ|خطا|غلط|خاطئ|false|×|✗|✘)$/i.test(b.hintAns)) correctBoolean = false;
      } else {
        const tfOpt = b.options.find((o) => o.markedCorrect);
        if (tfOpt) {
          correctBoolean = /صح|صحيح|صواب|true/i.test(tfOpt.text);
        }
      }
      questions.push({
        tempId: makeImportTempId(),
        type: 'true_false',
        text: qText.replace(/\(\s*(?:صح|صواب)\s*[\/\\|وأ]\s*(?:خطأ|غلط|خاطئ)\s*\)/g, '').trim() || qText,
        points: 1,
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
      const options = b.options.map((o, idx) => ({ id: `opt-${idx + 1}`, text: o.text }));
      let correctOptionIds = b.options
        .map((o, idx) => (o.markedCorrect ? `opt-${idx + 1}` : ''))
        .filter(Boolean);
      if (correctOptionIds.length === 0 && b.hintAns) {
        const letterMap: Record<string, number> = { أ: 0, ا: 0, a: 0, ب: 1, b: 1, ج: 2, c: 2, د: 3, d: 3 };
        const key = b.hintAns.replace(/[().:\-\s]/g, '').toLowerCase();
        if (key in letterMap && options[letterMap[key]]) {
          correctOptionIds = [options[letterMap[key]].id];
        } else {
          const hit = options.find((o) => o.text.includes(b.hintAns!) || b.hintAns!.includes(o.text));
          if (hit) correctOptionIds = [hit.id];
        }
      }
      questions.push({
        tempId: makeImportTempId(),
        type: 'mcq',
        text: qText,
        points: 1,
        allowMultiple: correctOptionIds.length > 1,
        options,
        correctOptionIds,
        needsAnswerReview: correctOptionIds.length === 0,
        warning:
          correctOptionIds.length === 0
            ? 'راجع الاختيارات وحدد الإجابة الصحيحة.'
            : undefined,
      });
      continue;
    }

    questions.push({
      tempId: makeImportTempId(),
      type: 'mcq',
      text: qText,
      points: 1,
      allowMultiple: false,
      options: [
        { id: 'opt-1', text: 'خيار 1 (عدّل النص)' },
        { id: 'opt-2', text: 'خيار 2 (عدّل النص)' },
      ],
      correctOptionIds: [],
      needsAnswerReview: true,
      warning: 'تم استخراج نص السؤال — حدّد النوع والاختيارات والإجابة الصحيحة من المراجعة.',
    });
  }

  if (questions.length === 0) {
    // Final fallback: keep top readable lines as editable drafts so nothing is ever lost
    lines.slice(0, 25).forEach((ln) => {
      if (ln.length >= 6) {
        questions.push({
          tempId: makeImportTempId(),
          type: 'mcq',
          text: ln,
          points: 1,
          allowMultiple: false,
          options: [
            { id: 'opt-1', text: 'خيار 1 (عدّل النص)' },
            { id: 'opt-2', text: 'خيار 2 (عدّل النص)' },
          ],
          correctOptionIds: [],
          needsAnswerReview: true,
          warning: 'راجع هذا السطر وحوّله إلى سؤال اختياري أو صح/خطأ أو احذفه.',
        });
      }
    });
  }

  if (questions.length === 0) {
    throw new Error('لم يتم العثور على أسئلة واضحة. حاول رفع ملف أو صورة أوضح أو استخدام الإضافة اليدوية.');
  }

  return {
    sourceType,
    sourceLabel,
    suggestedTitle: sourceLabel.replace(/\.pdf$/i, '') || (sourceType === 'pdf_ai' ? 'مسابقة من PDF' : 'مسابقة من الصور'),
    suggestedDescription: '',
    questions,
    warnings: [
      'تم الاستخراج مباشرةً داخل المتصفح. راجع الأسئلة وحدد الإجابات الصحيحة قبل الحفظ أو النشر.',
    ],
  };
}
