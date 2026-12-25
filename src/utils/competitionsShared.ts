import type {
  AttemptStatus,
  CompetitionAttempt,
  CompetitionStatus,
  SupportTicketStatus,
  SupportTicketType,
} from '../types/competitions';

/**
 * Computes the EXACT unrounded percentage (0..100).
 */
export function computeExactPercentage(score: number, totalPoints: number): number {
  const safeTotal = Number(totalPoints);
  const safeScore = Number(score);
  if (!Number.isFinite(safeTotal) || safeTotal <= 0 || !Number.isFinite(safeScore)) {
    return 0;
  }
  const pct = (safeScore / safeTotal) * 100;
  return Math.max(0, Math.min(100, pct));
}

/**
 * Computes star rating (1 to 5) strictly from the EXACT percentage BEFORE rounding:
 * - 100% exactly: 5 stars
 * - 90% to < 100%: 4 stars
 * - 85% to < 90%: 3 stars
 * - 80% to < 85%: 2 stars
 * - < 80%: 1 star
 */
export function computeStarRating(exactPercentage: number): 1 | 2 | 3 | 4 | 5 {
  const pct = Number(exactPercentage);
  if (!Number.isFinite(pct)) return 1;
  // Use tiny epsilon ONLY for IEEE-754 floating point equality (e.g. 99.99999999999999 when score === total)
  if (pct >= 100 - 1e-9) return 5;
  if (pct >= 90 - 1e-9) return 4;
  if (pct >= 85 - 1e-9) return 3;
  if (pct >= 80 - 1e-9) return 2;
  return 1;
}

export function getStarsFromScore(score: number, totalPoints: number): 1 | 2 | 3 | 4 | 5 {
  return computeStarRating(computeExactPercentage(score, totalPoints));
}

export interface AttemptSummaryStats {
  totalQuestions: number;
  correctCount: number;
  wrongCount: number; // total not-correct questions (wrongAnswered + unansweredCount)
  wrongAnsweredCount: number; // explicitly answered wrong or partial
  unansweredCount: number;
  partialCount: number;
  hasDetailedBreakdown: boolean;
  exactPercentage: number;
  stars: 1 | 2 | 3 | 4 | 5;
}

function hasSubmittedAnswerValue(val: CompetitionAttempt['answers'][number]['answer']): boolean {
  if (!val) return false;
  if (val.type === 'mcq') return val.selectedOptionIds.length > 0;
  if (val.type === 'true_false') return typeof val.selectedBoolean === 'boolean';
  if (val.type === 'table_matching') return Object.keys(val.rowSelections || {}).length > 0;
  if (val.type === 'text') return String(val.textAnswer || '').trim().length > 0;
  return false;
}

/**
 * Normalizes a written Arabic/Latin answer for tolerant auto-grading:
 * removes bidi controls, tashkeel/diacritics, tatweel, and punctuation; unifies Alef/Ta-Marbuta/Alif-Maksura;
 * converts Arabic/Persian digits to ASCII; collapses spaces and lowercases.
 */
export function normalizeWrittenAnswerForCompare(raw: string): string {
  return normalizeSlugDigits(String(raw ?? ''))
    .replace(/[\u200B-\u200F\u202A-\u202E\u2066-\u2069]/g, '')
    .replace(/\u00A0/g, ' ')
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/[.,!?؟،؛:"'()[\]{}«»\-—–_/\\|+*=]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

/**
 * Returns true if the participant's written answer matches the primary correctText
 * or any entry in acceptedAnswers after normalization.
 */
export function isWrittenAnswerCorrect(
  userText: string | null | undefined,
  correctText: string | null | undefined,
  acceptedAnswers?: string[] | null
): boolean {
  const got = normalizeWrittenAnswerForCompare(String(userText ?? ''));
  if (!got) return false;
  const candidates = [String(correctText ?? ''), ...(Array.isArray(acceptedAnswers) ? acceptedAnswers : [])]
    .map((c) => normalizeWrittenAnswerForCompare(c))
    .filter(Boolean);
  if (candidates.length === 0) return false;
  return candidates.includes(got);
}

/**
 * Single source of truth for participant attempt question counts (correct / wrong / unanswered / total),
 * exact percentage, and 1..5 star rating. Handles both live graded attempts and legacy imported rows.
 */
export function computeAttemptSummaryStats(
  attempt: Partial<CompetitionAttempt>
): AttemptSummaryStats {
  const answers = Array.isArray(attempt.answers) ? attempt.answers : [];
  const gradedAnswers = answers.filter((a) => !a.importedLabel);
  const hasDetailedBreakdown = gradedAnswers.length > 0;

  let totalQuestions = 0;
  let correctCount = 0;
  let wrongAnsweredCount = 0;
  let unansweredCount = 0;
  let partialCount = 0;

  if (hasDetailedBreakdown) {
    totalQuestions = gradedAnswers.length;
    for (const ans of gradedAnswers) {
      const answered = hasSubmittedAnswerValue(ans.answer);
      if (!answered) {
        unansweredCount += 1;
      } else if (ans.isCorrect) {
        correctCount += 1;
      } else {
        wrongAnsweredCount += 1;
        if (ans.isPartiallyCorrect || (ans.earnedPoints > 0 && ans.earnedPoints < ans.maxPoints)) {
          partialCount += 1;
        }
      }
    }
  } else {
    const rawCorrect = Math.max(0, Math.round(Number(attempt.correctCount) || 0));
    const rawWrong = Math.max(0, Math.round(Number(attempt.wrongCount) || 0));
    const rawUnanswered = Math.max(0, Math.round(Number(attempt.unansweredCount) || 0));
    correctCount = rawCorrect;
    unansweredCount = rawUnanswered;
    // Express server sets wrongCount including unanswered; local fallback sets wrongCount excluding unanswered.
    // Reconcile both cleanly:
    if (answers.length > 0 && rawCorrect + rawWrong === answers.length && rawWrong >= rawUnanswered) {
      wrongAnsweredCount = rawWrong - rawUnanswered;
      totalQuestions = answers.length;
    } else if (rawCorrect + rawWrong + rawUnanswered > 0) {
      wrongAnsweredCount = rawWrong;
      totalQuestions = rawCorrect + rawWrong + rawUnanswered;
    }
  }

  const wrongCount = Math.max(0, totalQuestions - correctCount);

  let exactPercentage: number;
  const totalPoints = Number(attempt.totalPoints);
  const score = Number(attempt.score);
  if (Number.isFinite(totalPoints) && totalPoints > 0 && Number.isFinite(score)) {
    exactPercentage = computeExactPercentage(score, totalPoints);
  } else if (typeof attempt.exactPercentage === 'number' && Number.isFinite(attempt.exactPercentage)) {
    exactPercentage = Math.max(0, Math.min(100, attempt.exactPercentage));
  } else if (totalQuestions > 0) {
    exactPercentage = computeExactPercentage(correctCount, totalQuestions);
  } else {
    exactPercentage = Math.max(0, Math.min(100, Number(attempt.percentage) || 0));
  }

  const stars = computeStarRating(exactPercentage);

  return {
    totalQuestions,
    correctCount,
    wrongCount,
    wrongAnsweredCount,
    unansweredCount,
    partialCount,
    hasDetailedBreakdown,
    exactPercentage,
    stars,
  };
}

export function getStarsArabicLabel(stars: number): string {
  if (stars === 5) return '5 نجوم (ممتاز)';
  if (stars === 4) return '4 نجوم (ممتاز جداً)';
  if (stars === 3) return '3 نجوم (جيد جداً)';
  if (stars === 2) return 'نجمتان (جيد)';
  return 'نجمة واحدة (مشاركة طيبة)';
}

export function getEncouragingMessageByStars(stars: number): { title: string; body: string } {
  if (stars >= 5) {
    return {
      title: 'مبروك! الدرجة الكاملة و5 نجوم كاملة',
      body: 'إبداع حقيقي واجتهاد مبارك في دراسة كلمة الله. ربنا يبارك خدمتك ويزيدك حكمة ونعمة.',
    };
  }
  if (stars === 4) {
    return {
      title: 'أداء استثنائي! 4 نجوم مشرّفة',
      body: 'اقتربت جداً من الدرجة الكاملة. راجع السؤال الذي فاتك لتصل إلى 5 نجوم في الجزء القادم.',
    };
  }
  if (stars === 3) {
    return {
      title: 'أحسنت جداً! 3 نجوم متميزة',
      body: 'مستوى طيب يظهر اهتمامك بدراسة الأصحاحات. خطوة بسيطة إضافية وتصل للتميز الكامل.',
    };
  }
  if (stars === 2) {
    return {
      title: 'نتيجة جميلة! نجمتان وتقدم مستمر',
      body: 'استمر في المثابرة والقراءة، ومع كل جزء جديد ستجد مستواك يرتفع أكثر فأكثر.',
    };
  }
  return {
    title: 'شكراً لمشاركتك! نجمة البداية المباركة',
    body: 'الأهم هو المحبة لكلمة الله والمواظبة على الدراسة. راجع الإجابات واستعد للجزء القادم بثقة.',
  };
}

export function formatCompetitionDuration(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined || !Number.isFinite(seconds) || seconds < 0) {
    return '—';
  }
  const total = Math.round(seconds);
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  if (mins === 0) return `${secs} ثانية`;
  if (secs === 0) return `${mins} دقيقة`;
  return `${mins} د ${secs} ث`;
}

export function formatArabicDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  try {
    return new Intl.DateTimeFormat('ar-EG', {
      dateStyle: 'medium',
      timeStyle: 'short',
      timeZone: 'Africa/Cairo',
    }).format(d);
  } catch {
    return d.toISOString().slice(0, 16).replace('T', ' ');
  }
}

export function formatPercentDisplay(exactPercentage: number | undefined, roundedPercentage: number): string {
  const val = typeof exactPercentage === 'number' && Number.isFinite(exactPercentage)
    ? exactPercentage
    : roundedPercentage;
  if (Math.abs(val - Math.round(val)) < 0.01) {
    return `${Math.round(val)}%`;
  }
  return `${val.toFixed(1)}%`;
}

export const COMPETITION_STATUS_LABELS: Record<CompetitionStatus, string> = {
  draft: 'مسودة',
  published: 'منشورة',
  unpublished: 'مخفية',
  archived: 'مؤرشفة',
};

export const ATTEMPT_STATUS_LABELS: Record<AttemptStatus, string> = {
  in_progress: 'قيد الحل',
  completed: 'مكتملة',
  imported: 'مستوردة من Google Forms',
  recalculated: 'أُعيد حسابها بعد تعديل',
};

export const SUPPORT_TYPE_LABELS: Record<SupportTicketType, string> = {
  forgot_password: 'نسيت كلمة المرور',
  login_issue: 'مشكلة في تسجيل الدخول',
  site_error: 'الموقع لا يعمل عندي',
  question_error: 'خطأ في سؤال أو إجابة',
  other: 'مشكلة أخرى',
};

export const SUPPORT_STATUS_LABELS: Record<SupportTicketStatus, string> = {
  new: 'جديد',
  in_progress: 'قيد المعالجة',
  resolved: 'تم الحل',
};

export const QUESTION_TYPE_LABELS: Record<'mcq' | 'true_false' | 'table_matching' | 'text', string> = {
  mcq: 'اختيار من متعدد',
  true_false: 'صح أو خطأ',
  table_matching: 'جدول / توصيل',
  text: 'إجابة كتابية',
};

export function formatPointsArabic(pts: number): string {
  const clean = Math.round(pts * 100) / 100;
  if (clean === 1) return 'درجة واحدة';
  if (clean === 2) return 'درجتان';
  if (clean >= 3 && clean <= 10 && Number.isInteger(clean)) return `${clean} درجات`;
  return `${clean} درجة`;
}

function normalizeSlugDigits(raw: string): string {
  return String(raw ?? '')
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0));
}

function normalizeArabicForSlugLookup(raw: string): string {
  return normalizeSlugDigits(raw)
    .replace(/[\u200B-\u200F\u202A-\u202E\u2066-\u2069]/g, '')
    .replace(/[\u064B-\u065F\u0670]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/[-—–_()[\]{}:،؛.!?'"`\/\\|]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

const KNOWN_COMPETITION_SLUG_MAP: Array<[RegExp, string]> = [
  // Multi-word / numbered biblical books first
  [/^يوحنا\s+(?:الاولي|الاول|1)$|^1\s*john$/i, '1-john'],
  [/^يوحنا\s+(?:الثانيه|الثاني|2)$|^2\s*john$/i, '2-john'],
  [/^يوحنا\s+(?:الثالثه|الثالث|3)$|^3\s*john$/i, '3-john'],
  [/^كورنثوس\s+(?:الاولي|الاول|1)$|^1\s*corinthians$/i, '1-corinthians'],
  [/^كورنثوس\s+(?:الثانيه|الثاني|2)$|^2\s*corinthians$/i, '2-corinthians'],
  [/^تسالونيكي\s+(?:الاولي|الاول|1)$|^1\s*thessalonians$/i, '1-thessalonians'],
  [/^تسالونيكي\s+(?:الثانيه|الثاني|2)$|^2\s*thessalonians$/i, '2-thessalonians'],
  [/^تيموثاوس\s+(?:الاولي|الاول|1)$|^1\s*timothy$/i, '1-timothy'],
  [/^تيموثاوس\s+(?:الثانيه|الثاني|2)$|^2\s*timothy$/i, '2-timothy'],
  [/^بطرس\s+(?:الاولي|الاول|1)$|^1\s*peter$/i, '1-peter'],
  [/^بطرس\s+(?:الثانيه|الثاني|2)$|^2\s*peter$/i, '2-peter'],
  [/^صموئيل\s+(?:الاول|1)$|^1\s*samuel$/i, '1-samuel'],
  [/^صموئيل\s+(?:الثاني|2)$|^2\s*samuel$/i, '2-samuel'],
  [/^ملوك\s+(?:الاول|1)$|^1\s*kings$/i, '1-kings'],
  [/^ملوك\s+(?:الثاني|2)$|^2\s*kings$/i, '2-kings'],
  [/^اخبار\s+الايام\s+(?:الاول|1)$|^1\s*chronicles$/i, '1-chronicles'],
  [/^اخبار\s+الايام\s+(?:الثاني|2)$|^2\s*chronicles$/i, '2-chronicles'],
  [/^(?:اعمال\s+الرسل|اعمال|acts(?:\s+of\s+the\s+apostles)?)$/i, 'acts'],
  [/^(?:نشيد\s+الانشاد|نشيد|song(?:\s+of\s+songs)?)$/i, 'song-of-songs'],
  [/^(?:مراثي\s+ارميا|مراثي|lamentations)$/i, 'lamentations'],
  [/^(?:رؤيا\s+يوحنا(?:\s+اللاهوتي)?|رؤيا|revelation)$/i, 'revelation'],
  // Gospels & single-word NT books
  [/^(?:متي|متى|matthew|matt)$/i, 'matthew'],
  [/^(?:مرقس|mark)$/i, 'mark'],
  [/^(?:لوقا|luke)$/i, 'luke'],
  [/^(?:يوحنا|john)$/i, 'john'],
  [/^(?:روميه|romans)$/i, 'romans'],
  [/^(?:كورنثوس|corinthians)$/i, 'corinthians'],
  [/^(?:غلاطيه|galatians)$/i, 'galatians'],
  [/^(?:افسس|ephesians)$/i, 'ephesians'],
  [/^(?:فيلبي|philippians)$/i, 'philippians'],
  [/^(?:كولوسي|colossians)$/i, 'colossians'],
  [/^(?:تسالونيكي|thessalonians)$/i, 'thessalonians'],
  [/^(?:تيموثاوس|timothy)$/i, 'timothy'],
  [/^(?:تيطس|titus)$/i, 'titus'],
  [/^(?:فليمون|philemon)$/i, 'philemon'],
  [/^(?:عبرانيين|hebrews)$/i, 'hebrews'],
  [/^(?:يعقوب|james)$/i, 'james'],
  [/^(?:بطرس|peter)$/i, 'peter'],
  [/^(?:يهوذا|jude)$/i, 'jude'],
  // Major OT books
  [/^(?:تكوين|genesis)$/i, 'genesis'],
  [/^(?:خروج|exodus)$/i, 'exodus'],
  [/^(?:لاويين|leviticus)$/i, 'leviticus'],
  [/^(?:عدد|numbers)$/i, 'numbers'],
  [/^(?:تثنيه|deuteronomy)$/i, 'deuteronomy'],
  [/^(?:يشوع|joshua)$/i, 'joshua'],
  [/^(?:قضاه|judges)$/i, 'judges'],
  [/^(?:راعوث|ruth)$/i, 'ruth'],
  [/^(?:صموئيل|samuel)$/i, 'samuel'],
  [/^(?:ملوك|kings)$/i, 'kings'],
  [/^(?:اخبار\s+الايام|chronicles)$/i, 'chronicles'],
  [/^(?:عزرا|ezra)$/i, 'ezra'],
  [/^(?:نحميا|nehemiah)$/i, 'nehemiah'],
  [/^(?:استير|esther)$/i, 'esther'],
  [/^(?:ايوب|job)$/i, 'job'],
  [/^(?:مزامير|مزمار|psalms?)$/i, 'psalms'],
  [/^(?:امثال|proverbs)$/i, 'proverbs'],
  [/^(?:جامعه|ecclesiastes)$/i, 'ecclesiastes'],
  [/^(?:اشعياء|اشعيا|isaiah)$/i, 'isaiah'],
  [/^(?:ارميا|jeremiah)$/i, 'jeremiah'],
  [/^(?:حزقيال|ezekiel)$/i, 'ezekiel'],
  [/^(?:دانيال|daniel)$/i, 'daniel'],
  [/^(?:هوشع|hosea)$/i, 'hosea'],
  [/^(?:يوئيل|joel)$/i, 'joel'],
  [/^(?:عاموس|amos)$/i, 'amos'],
  [/^(?:عوبديا|obadiah)$/i, 'obadiah'],
  [/^(?:يونان|jonah)$/i, 'jonah'],
  [/^(?:ميخا|micah)$/i, 'micah'],
  [/^(?:ناحوم|nahum)$/i, 'nahum'],
  [/^(?:حبقوق|habakkuk)$/i, 'habakkuk'],
  [/^(?:صفنيا|zephaniah)$/i, 'zephaniah'],
  [/^(?:حجي|haggai)$/i, 'haggai'],
  [/^(?:زكريا|zechariah)$/i, 'zechariah'],
  [/^(?:ملاخي|malachi)$/i, 'malachi'],
];

const ARABIC_ORDINALS = [
  'الاول', 'الاولي', 'الثاني', 'الثانيه', 'الثالث', 'الثالثه',
  'الرابع', 'الرابعه', 'الخامس', 'الخامسه', 'السادس', 'السادسه',
  'السابع', 'السابعه', 'الثامن', 'الثامنه', 'التاسع', 'التاسعه',
  'العاشر', 'العاشرة', 'العاشره',
];

function stripGenericPrefixes(normalized: string): string {
  return normalized
    .replace(/^(?:انجيل\s+معلمنا\s+|انجيل\s+القديس\s+|انجيل\s+)/i, '')
    .replace(/^(?:سفر\s+)/i, '')
    .replace(/^(?:رساله\s+(?:بولس\s+الرسول\s+|القديس\s+)?(?:الي\s+اهل\s+|الي\s+)?)/i, '')
    .replace(/^(?:the\s+gospel\s+(?:of|according\s+to)\s+|gospel\s+(?:of\s+)?)/i, '')
    .replace(/^(?:book\s+of\s+)/i, '')
    .replace(/\s+(?:البشير|الرسول|النبي)$/i, '')
    .trim();
}

function stripTrailingPartInfo(normalized: string): string {
  const ordinalsPattern = ARABIC_ORDINALS.join('|');
  return normalized
    .replace(new RegExp(`(?:^|\\s+)(?:ال)?جزء\\s+(?:${ordinalsPattern}|\\d+)`, 'gi'), ' ')
    .replace(/(?:^|\s+)ج\s*\d+\b/gi, ' ')
    .replace(/(?:^|\s+)part\s*-?\s*\d+\b/gi, ' ')
    .replace(/(?:^|\s+)الجزء\b/gi, ' ')
    .replace(/\s+-\s*$/g, '')
    .replace(/\s+\d+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function resolveKnownBookSlug(rawName: string): string | null {
  const norm = normalizeArabicForSlugLookup(rawName);
  if (!norm) return null;
  const withoutPrefix = stripGenericPrefixes(norm);
  const candidates = [
    norm,
    withoutPrefix,
    stripTrailingPartInfo(withoutPrefix),
    stripTrailingPartInfo(norm),
  ];
  for (const cand of candidates) {
    if (!cand) continue;
    for (const [regex, slug] of KNOWN_COMPETITION_SLUG_MAP) {
      if (regex.test(cand)) return slug;
    }
  }
  return null;
}

/**
 * Generates a clean client-side preview slug matching server logic.
 */
export function slugifyPreview(raw: string): string {
  return normalizeSlugDigits(raw)
    .toLowerCase()
    .trim()
    .replace(/['"`]/g, '')
    .replace(/[^\p{L}\p{N}\s-]/gu, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/**
 * Builds a clean shareable competition slug that always includes BOTH
 * the competition/series name and the part number (e.g., `matthew-1`, `luke-1`, `مسابقة-الصوم-2`).
 */
export function buildCompetitionSlug(input: {
  seriesTitle?: string;
  title?: string;
  partNumber?: number | string | null;
  customSlug?: string;
}): string {
  const customClean = slugifyPreview(input.customSlug ?? '');
  if (customClean) {
    const knownFromCustom = resolveKnownBookSlug(customClean);
    const trailingNumMatch = customClean.match(/-part-(\d+)$|-(\d+)$/i);
    if (knownFromCustom && trailingNumMatch) {
      const n = trailingNumMatch[1] || trailingNumMatch[2];
      return `${knownFromCustom}-${Number(n)}`;
    }
    return customClean.slice(0, 80).replace(/-+$/g, '');
  }

  const parsedPart = Number(normalizeSlugDigits(String(input.partNumber ?? '')));
  const partNum =
    Number.isFinite(parsedPart) && parsedPart > 0 ? Math.round(parsedPart) : 1;

  // Prefer seriesTitle or title stripped of part suffix so the name stays concise
  const seriesRaw = String(input.seriesTitle ?? '').trim();
  const titleRaw = String(input.title ?? '').trim();

  // First try known biblical/canonical English slug (e.g. إنجيل متى -> matthew, لوقا -> luke)
  let baseSlug =
    resolveKnownBookSlug(titleRaw) ||
    resolveKnownBookSlug(seriesRaw) ||
    '';

  if (!baseSlug) {
    // Fallback to clean sanitized Arabic/English name (series preferred if title is just "الجزء ...")
    const cleanedTitle = stripTrailingPartInfo(normalizeArabicForSlugLookup(titleRaw));
    const cleanedSeries = stripTrailingPartInfo(normalizeArabicForSlugLookup(seriesRaw));
    const chosen =
      cleanedTitle && !/^(?:ال)?جزء|^ج\d|^part\s*\d/i.test(cleanedTitle)
        ? seriesRaw &&
          !normalizeArabicForSlugLookup(titleRaw).includes(cleanedSeries) &&
          cleanedSeries
          ? `${cleanedSeries} ${cleanedTitle}`
          : titleRaw
        : seriesRaw || titleRaw;

    const cleanRaw = stripTrailingPartInfo(normalizeArabicForSlugLookup(chosen));
    baseSlug = slugifyPreview(cleanRaw || chosen || 'competition');
  }

  // Avoid repeating trailing part number (e.g. `matthew-1-1` or `matthew-part-1-1`)
  baseSlug = baseSlug
    .replace(new RegExp(`(?:-part)?-${partNum}$`, 'i'), '')
    .replace(/-+$/g, '');

  if (!baseSlug) baseSlug = 'competition';

  const maxBaseLen = Math.max(2, 78 - String(partNum).length - 1);
  if (baseSlug.length > maxBaseLen) {
    baseSlug = baseSlug.slice(0, maxBaseLen).replace(/-+$/g, '');
  }

  return `${baseSlug}-${partNum}`;
}

/**
 * Returns a legacy/modern slug alias pair so old `-part-N` URLs resolve to `-N` URLs seamlessly.
 */
export function getCompetitionSlugAliases(slug: string): string[] {
  const clean = slugifyPreview(slug);
  if (!clean) return [];
  const aliases = new Set<string>([clean]);
  const partMatch = clean.match(/^(.+)-part-(\d+)$/i);
  if (partMatch) {
    aliases.add(`${partMatch[1]}-${partMatch[2]}`);
  } else {
    const numMatch = clean.match(/^(.+)-(\d+)$/i);
    if (numMatch) {
      aliases.add(`${numMatch[1]}-part-${numMatch[2]}`);
    }
  }
  return Array.from(aliases);
}

function getAppBaseUrlForLinks(): { origin: string; basePath: string; isStaticSubpath: boolean } {
  if (typeof window === 'undefined' || !window.location?.origin) {
    return { origin: '', basePath: '/', isStaticSubpath: false };
  }
  const origin = window.location.origin;
  const pathname = window.location.pathname || '/';
  const isGithubPages = window.location.hostname.toLowerCase().endsWith('.github.io');
  if (pathname === '/competitions' || pathname.startsWith('/competitions/')) {
    return { origin, basePath: '/', isStaticSubpath: isGithubPages };
  }
  if (pathname.endsWith('/')) {
    return { origin, basePath: pathname, isStaticSubpath: isGithubPages || pathname !== '/' };
  }
  if (/\.html?$/i.test(pathname)) {
    const dir = pathname.replace(/\/[^/]*$/, '/');
    return { origin, basePath: dir, isStaticSubpath: isGithubPages || dir !== '/' };
  }
  if (isGithubPages) {
    return { origin, basePath: `${pathname}/`, isStaticSubpath: true };
  }
  const dir = pathname.replace(/\/[^/]*$/, '/');
  return { origin, basePath: dir, isStaticSubpath: dir !== '/' };
}

/**
 * Formats the isolated standalone URL for the Competitions section (`/#competition` or `/St.Augustinos/#competition`).
 */
export function buildIsolatedPortalUrl(): string {
  const { origin, basePath } = getAppBaseUrlForLinks();
  return `${origin}${basePath}#competition`;
}

/**
 * Formats the full isolated shareable competition URL for display and copying.
 */
export function buildCompetitionShareUrl(slug: string): string {
  const { origin, basePath, isStaticSubpath } = getAppBaseUrlForLinks();
  const encoded = encodeURIComponent(slug);
  if (isStaticSubpath) {
    return `${origin}${basePath}#competition/${encoded}`;
  }
  return `${origin}/competitions/${encoded}#competition/${encoded}`;
}

export const COMPETITION_PREVIEW_SITE_NAME =
  'أسرة القديس اغسطينوس للشباب الجامعي و الخريجين';

/**
 * Formats the page preview link text (HTML <title>, og:title, twitter:title) consistently:
 * e.g. "مسابقة انجيل متى الجزء (3) - أسرة القديس اغسطينوس للشباب الجامعي و الخريجين"
 */
export function formatCompetitionPreviewTitle(params: {
  title?: string;
  seriesTitle?: string;
  partNumber?: number;
}): string {
  const cleanTitle = String(params.title || '').replace(/\s+/g, ' ').trim();
  const cleanSeries = String(params.seriesTitle || '').replace(/\s+/g, ' ').trim();
  const partNum =
    typeof params.partNumber === 'number' && Number.isFinite(params.partNumber) && params.partNumber > 0
      ? Math.round(params.partNumber)
      : null;

  let base = cleanTitle || cleanSeries || 'مسابقة';

  if (cleanTitle && cleanSeries) {
    const normTitle = normalizeArabicForSlugLookup(cleanTitle);
    const normSeries = normalizeArabicForSlugLookup(cleanSeries);
    if (normSeries && !normTitle.includes(normSeries)) {
      base = `${cleanSeries} — ${cleanTitle}`;
    }
  }

  if (partNum !== null) {
    const normBase = normalizeArabicForSlugLookup(base);
    const hasPartWord =
      normBase.includes('الجزء') ||
      new RegExp(`(?:^|\\s)ج\\s*${partNum}(?:$|\\s)`).test(normBase) ||
      new RegExp(`\\(\\s*${partNum}\\s*\\)`).test(normalizeSlugDigits(base));
    if (!hasPartWord) {
      base = `${base} الجزء (${partNum})`;
    }
  }

  const trimmedBase = base.trim();
  const withPrefix = /^مسابقة(?:\s|$)/.test(trimmedBase)
    ? trimmedBase
    : `مسابقة ${trimmedBase}`;

  return `${withPrefix} - ${COMPETITION_PREVIEW_SITE_NAME}`;
}

/**
 * Copies text safely with a DOM textarea fallback when Clipboard API is blocked.
 */
export async function copyTextToClipboard(text: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fallback below
    }
  }
  if (typeof document === 'undefined') return false;
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

export interface SavedCompetitionAccount {
  fullName: string;
  savedAt: string;
}

const SAVED_ACCOUNTS_KEY = 'st_aug_comp_saved_accounts_v1';

function normalizeSavedAccountName(name: string): string {
  return String(name ?? '')
    .replace(/[\u200B-\u200F\u202A-\u202E\u2066-\u2069]/g, '')
    .replace(/[\u064B-\u065F\u0670]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

/**
 * Returns recently signed-in or registered account names saved on this device.
 * Never stores passwords or tokens.
 */
export function getSavedCompetitionAccounts(): SavedCompetitionAccount[] {
  if (typeof window === 'undefined' || !window.localStorage) return [];
  try {
    const raw = window.localStorage.getItem(SAVED_ACCOUNTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is SavedCompetitionAccount => Boolean(item?.fullName && typeof item.fullName === 'string'))
      .slice(0, 5);
  } catch {
    return [];
  }
}

export function saveCompetitionAccount(fullName: string): SavedCompetitionAccount[] {
  const clean = String(fullName ?? '').replace(/\s+/g, ' ').trim();
  if (!clean || typeof window === 'undefined' || !window.localStorage) {
    return getSavedCompetitionAccounts();
  }
  const key = normalizeSavedAccountName(clean);
  const existing = getSavedCompetitionAccounts().filter(
    (item) => normalizeSavedAccountName(item.fullName) !== key
  );
  const next: SavedCompetitionAccount[] = [
    { fullName: clean, savedAt: new Date().toISOString() },
    ...existing,
  ].slice(0, 5);
  try {
    window.localStorage.setItem(SAVED_ACCOUNTS_KEY, JSON.stringify(next));
  } catch {
    // ignore storage quota errors
  }
  return next;
}

export function removeSavedCompetitionAccount(fullName: string): SavedCompetitionAccount[] {
  const key = normalizeSavedAccountName(fullName);
  const next = getSavedCompetitionAccounts().filter(
    (item) => normalizeSavedAccountName(item.fullName) !== key
  );
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      window.localStorage.setItem(SAVED_ACCOUNTS_KEY, JSON.stringify(next));
    } catch {
      // ignore
    }
  }
  return next;
}

export type PhoneCountryCode = 'EG' | 'SD';

export interface PhoneCountrySpec {
  code: PhoneCountryCode;
  dialCode: string;
  label: string;
  flag: string;
  exactDigits: number;
  placeholder: string;
}

export const PHONE_COUNTRIES: Record<PhoneCountryCode, PhoneCountrySpec> = {
  EG: {
    code: 'EG',
    dialCode: '+20',
    label: 'مصر',
    flag: '🇪🇬',
    exactDigits: 10,
    placeholder: '1012345678',
  },
  SD: {
    code: 'SD',
    dialCode: '+249',
    label: 'السودان',
    flag: '🇸🇩',
    exactDigits: 9,
    placeholder: '912345678',
  },
};

export function normalizePhoneDigitsOnly(raw: string): string {
  return normalizeSlugDigits(raw).replace(/\D+/g, '');
}

export function validateCountryPhone(
  country: PhoneCountryCode,
  rawLocalDigits: string,
  fieldLabel = 'الرقم'
): { ok: true; fullNumber: string; digits: string } | { ok: false; error: string } {
  const spec = PHONE_COUNTRIES[country];
  const digits = normalizePhoneDigitsOnly(rawLocalDigits);
  if (!digits.length) {
    return { ok: false, error: `يرجى إدخال ${fieldLabel}.` };
  }
  if (digits.length < spec.exactDigits) {
    return {
      ok: false,
      error: `خطأ: ${fieldLabel} ناقص (يجب إدخال ${spec.exactDigits} أرقام بعد ${spec.dialCode}، أدخلت ${digits.length}).`,
    };
  }
  if (digits.length > spec.exactDigits) {
    return {
      ok: false,
      error: `خطأ: ${fieldLabel} زايد (يجب إدخال ${spec.exactDigits} أرقام فقط بعد ${spec.dialCode}، أدخلت ${digits.length}).`,
    };
  }
  return {
    ok: true,
    fullNumber: `${spec.dialCode}${digits}`,
    digits,
  };
}

export const DEFAULT_QUESTION_IMAGE_WIDTH_PERCENT = 70;
export const DEFAULT_QUESTION_IMAGE_MAX_HEIGHT_PX = 360;

export function clampQuestionImageWidth(raw: unknown): number {
  const n = Number(raw);
  if (!Number.isFinite(n)) return DEFAULT_QUESTION_IMAGE_WIDTH_PERCENT;
  return Math.max(20, Math.min(100, Math.round(n)));
}

export function clampQuestionImageMaxHeight(raw: unknown): number {
  const n = Number(raw);
  if (!Number.isFinite(n)) return DEFAULT_QUESTION_IMAGE_MAX_HEIGHT_PX;
  return Math.max(120, Math.min(900, Math.round(n)));
}

export function normalizeQuestionImageFit(raw: unknown): 'contain' | 'cover' {
  return raw === 'cover' ? 'cover' : 'contain';
}

export function isSafeQuestionImageUrl(url: string | null | undefined): boolean {
  const clean = String(url ?? '').trim();
  if (!clean) return false;
  if (/^data:image\/(?:png|jpe?g|webp|gif);base64,/i.test(clean)) return true;
  if (/^https?:\/\//i.test(clean)) return true;
  if (clean.startsWith('/') && !clean.startsWith('//')) return true;
  return false;
}

export interface CompetitionUserRbacRef {
  id: string;
  role: 'admin' | 'participant';
  isPrimaryAdmin?: boolean;
  fullName?: string;
  phone?: string;
  rawPhone?: string;
}

/**
 * Returns true if the account has an actual phone number (ignoring internal placeholders like admin-primary-gerges / nophone-*).
 */
export function hasRealCompetitionPhone(
  u: { phone?: string | null; rawPhone?: string | null } | null | undefined
): boolean {
  if (!u) return false;
  const rawDigits = normalizePhoneDigitsOnly(String(u.rawPhone || ''));
  if (rawDigits.length >= 7) return true;
  const phoneStr = String(u.phone || '').trim().toLowerCase();
  if (!phoneStr || phoneStr === 'admin-primary-gerges' || phoneStr.startsWith('nophone-') || phoneStr.startsWith('ph_')) {
    return false;
  }
  return normalizePhoneDigitsOnly(phoneStr).length >= 7;
}

/**
 * Returns true if the phone digits represent the legacy duplicate account 01000000001 (+201000000001).
 */
function isLegacyDuplicateGergesPhone(u: { phone?: string | null; rawPhone?: string | null }): boolean {
  const rawDigits = normalizePhoneDigitsOnly(String(u.rawPhone || ''));
  const phoneDigits = normalizePhoneDigitsOnly(String(u.phone || ''));
  return (
    rawDigits === '01000000001' ||
    rawDigits === '201000000001' ||
    rawDigits === '1000000001' ||
    phoneDigits === '01000000001' ||
    phoneDigits === '201000000001' ||
    phoneDigits === '1000000001'
  );
}

/**
 * Canonical SINGLE primary admin rule across client, server, Sheets sync, and Apps Script:
 * ONLY the "جرجس سمير" admin account WITHOUT a phone number (usr-adm-primary / no real phone) is primary.
 * Any duplicate account with the same name that carries a phone number (including 01000000001 / u-primary)
 * is strictly a non-primary admin and can be edited or deleted by the primary admin.
 */
export function isPrimaryAdminUserRecord(
  u: CompetitionUserRbacRef | null | undefined
): boolean {
  if (!u || u.role !== 'admin') return false;
  if (u.id === 'u-primary') return false;
  if (isLegacyDuplicateGergesPhone(u)) return false;
  if (hasRealCompetitionPhone(u)) return false;
  if (u.id === 'usr-adm-primary' || u.id === 'admin-primary') return true;
  if (Boolean(u.isPrimaryAdmin)) return true;
  return false;
}

/**
 * Resolves the single primary admin user ID from a list of users.
 */
export function resolvePrimaryAdminId(
  users: CompetitionUserRbacRef[]
): string | null {
  const canonical = users.find((u) => u.id === 'usr-adm-primary' && isPrimaryAdminUserRecord(u));
  if (canonical) return canonical.id;
  const matched = users.find((u) => isPrimaryAdminUserRecord(u));
  return matched?.id ?? null;
}

/**
 * Normalizes a user's stored phone into international digits suitable for tel: and https://wa.me/ links.
 */
export function normalizeContactPhoneDigits(
  rawPhone?: string | null,
  phone?: string | null
): { intlDigits: string; telHref: string; waHref: string } | null {
  if (!hasRealCompetitionPhone({ rawPhone, phone })) return null;
  const candidate = normalizePhoneDigitsOnly(String(rawPhone || '').trim()) || normalizePhoneDigitsOnly(String(phone || '').trim());
  if (!candidate || candidate.length < 7) return null;

  let intlDigits = candidate;
  if (intlDigits.startsWith('00')) {
    intlDigits = intlDigits.slice(2);
  } else if (intlDigits.length === 11 && intlDigits.startsWith('01')) {
    // Egypt local mobile (01XXXXXXXXX -> 201XXXXXXXXX)
    intlDigits = `20${intlDigits.slice(1)}`;
  } else if (intlDigits.length === 10 && intlDigits.startsWith('1')) {
    intlDigits = `20${intlDigits}`;
  } else if (intlDigits.length === 10 && intlDigits.startsWith('09')) {
    // Sudan local mobile (09XXXXXXXX -> 2499XXXXXXXX)
    intlDigits = `249${intlDigits.slice(1)}`;
  } else if (intlDigits.length === 9 && intlDigits.startsWith('9')) {
    intlDigits = `249${intlDigits}`;
  }

  // Strictly digits only to avoid any unsafe URL injection
  intlDigits = intlDigits.replace(/\D+/g, '');
  if (intlDigits.length < 7 || intlDigits.length > 16) return null;

  return {
    intlDigits,
    telHref: `tel:+${intlDigits}`,
    waHref: `https://wa.me/${intlDigits}`,
  };
}

export function buildCallUrl(rawPhone?: string | null, phone?: string | null): string | null {
  return normalizeContactPhoneDigits(rawPhone, phone)?.telHref ?? null;
}

export function buildWhatsAppUrl(
  rawPhone?: string | null,
  phone?: string | null,
  prefillMessage?: string
): string | null {
  const info = normalizeContactPhoneDigits(rawPhone, phone);
  if (!info) return null;
  const cleanMsg = String(prefillMessage || '').trim();
  if (!cleanMsg) return info.waHref;
  return `${info.waHref}?text=${encodeURIComponent(cleanMsg)}`;
}

/**
 * Edit RBAC matrix:
 * - Only the primary admin (جرجس سمير without phone) can edit participant & admin account details.
 */
export function canEditCompetitionUser(
  actor: CompetitionUserRbacRef | null | undefined,
  target: CompetitionUserRbacRef | null | undefined
): boolean {
  if (!actor || !target || actor.role !== 'admin') return false;
  return Boolean(actor.isPrimaryAdmin);
}

/**
 * Deletion RBAC matrix:
 * - Nobody can delete their own account.
 * - Nobody can delete the primary admin (جرجس سمير without phone).
 * - Only the primary admin can delete other admin accounts (including duplicate accounts with a phone number).
 * - Both primary admin and additional admins can delete participants.
 */
export function canDeleteCompetitionUser(
  actor: CompetitionUserRbacRef | null | undefined,
  target: CompetitionUserRbacRef | null | undefined
): boolean {
  if (!actor || !target || actor.role !== 'admin') return false;
  if (actor.id === target.id) return false;
  if (target.isPrimaryAdmin) return false;
  if (target.role === 'admin') return Boolean(actor.isPrimaryAdmin);
  return true;
}

/**
 * Password-reset RBAC matrix:
 * - Admins can reset their own password and any participant's password.
 * - Only the primary admin can reset another admin's or the primary admin's password.
 */
export function canResetCompetitionUserPassword(
  actor: CompetitionUserRbacRef | null | undefined,
  target: CompetitionUserRbacRef | null | undefined
): boolean {
  if (!actor || !target || actor.role !== 'admin') return false;
  if (actor.id === target.id) return true;
  if (target.isPrimaryAdmin || target.role === 'admin') return Boolean(actor.isPrimaryAdmin);
  return true;
}

/**
 * Toggle-active RBAC matrix:
 * - Nobody can disable their own account or the primary admin.
 * - Only the primary admin can disable/enable another admin account.
 * - Any admin can disable/enable participant accounts.
 */
export function canToggleCompetitionUserActive(
  actor: CompetitionUserRbacRef | null | undefined,
  target: CompetitionUserRbacRef | null | undefined
): boolean {
  if (!actor || !target || actor.role !== 'admin') return false;
  if (actor.id === target.id) return false;
  if (target.isPrimaryAdmin) return false;
  if (target.role === 'admin') return Boolean(actor.isPrimaryAdmin);
  return true;
}
