import type {
  AntiCheatRiskLevel,
  AntiCheatViolation,
  AntiCheatViolationType,
  CompetitionAttempt,
  CompetitionPart,
} from '../types/competitions';

export interface AntiCheatPolicy {
  antiCheatEnabled: boolean;
  aiAntiCheatEnabled: boolean;
  maxViolations: number;
}

export const ANTI_CHEAT_VIOLATION_LABELS: Record<AntiCheatViolationType, string> = {
  tab_hidden: 'مغادرة تبويب المسابقة أو تصغير المتصفح',
  window_blur: 'الانتقال إلى نافذة أو تطبيق آخر أو أداة جانبية',
  page_leave: 'محاولة إغلاق أو تحديث صفحة المسابقة',
  copy_attempt: 'محاولة نسخ نص من المسابقة',
  paste_attempt: 'محاولة لصق نص داخل المسابقة',
  cut_attempt: 'محاولة قص نص من المسابقة',
  context_menu: 'محاولة فتح القائمة اليمنى (كليك يمين)',
  shortcut_blocked: 'استخدام اختصار محظور (بحث / نسخ / أدوات مطورين / تصوير)',
  split_screen_resize: 'تصغير مفاجئ لعرض الشاشة (شاشة مقسمة / بحث جانبي)',
  ai_extension_detected: 'اكتشاف إضافة ذكاء اصطناعي أو مساعد جانبي داخل المتصفح',
  rapid_paste_burst: 'إدخال نص دفعة واحدة بسرعة غير طبيعية (لصق من AI أو أداة خارجية)',
  synthetic_input: 'إدخال آلي غير طبيعي داخل خانة الإجابة',
  suspicious_speed: 'سرعة إجابة غير طبيعية قد تشير إلى استخدام أداة خارجية',
  fullscreen_exit: 'الخروج من وضع ملء الشاشة أثناء الحل',
};

export const ANTI_CHEAT_RISK_LABELS: Record<AntiCheatRiskLevel, string> = {
  low: 'منخفض',
  medium: 'متوسط',
  high: 'مرتفع',
  critical: 'حرج',
};

const VIOLATION_WEIGHTS: Record<AntiCheatViolationType, number> = {
  tab_hidden: 45,
  window_blur: 35,
  page_leave: 50,
  copy_attempt: 18,
  paste_attempt: 28,
  cut_attempt: 15,
  context_menu: 10,
  shortcut_blocked: 22,
  split_screen_resize: 40,
  ai_extension_detected: 55,
  rapid_paste_burst: 40,
  synthetic_input: 35,
  suspicious_speed: 20,
  fullscreen_exit: 30,
};

export function clampMaxViolations(raw: unknown): number {
  const n = Math.round(Number(raw));
  if (!Number.isFinite(n) || n < 1) return 1;
  return Math.min(5, n);
}

export function getAntiCheatPolicy(
  comp?: Partial<Pick<CompetitionPart, 'antiCheatEnabled' | 'aiAntiCheatEnabled' | 'antiCheatMaxViolations'>> | null
): AntiCheatPolicy {
  return {
    antiCheatEnabled: Boolean(comp?.antiCheatEnabled),
    aiAntiCheatEnabled: Boolean(comp?.aiAntiCheatEnabled),
    maxViolations: clampMaxViolations(comp?.antiCheatMaxViolations),
  };
}

export function isAnyAntiCheatEnabled(policy: AntiCheatPolicy): boolean {
  return policy.antiCheatEnabled || policy.aiAntiCheatEnabled;
}

/**
 * Determines whether a violation counts toward immediately locking the competition.
 * Leaving/closing/switching away from the page, split-screen resizing, fullscreen exit,
 * or detected AI extensions always count toward the lock threshold (default: 1 = immediate lock).
 */
export function doesViolationCountTowardLock(
  type: AntiCheatViolationType,
  policy: AntiCheatPolicy
): boolean {
  if (!isAnyAntiCheatEnabled(policy)) return false;
  if (
    type === 'tab_hidden' ||
    type === 'page_leave' ||
    type === 'window_blur' ||
    type === 'fullscreen_exit' ||
    type === 'split_screen_resize' ||
    type === 'ai_extension_detected'
  ) {
    return true;
  }
  if (policy.aiAntiCheatEnabled && (type === 'rapid_paste_burst' || type === 'synthetic_input')) {
    return true;
  }
  return false;
}

export function createAntiCheatViolation(input: {
  type: AntiCheatViolationType;
  source: 'general' | 'ai';
  detail?: string;
  questionIndex?: number;
  timestamp?: string;
}): AntiCheatViolation {
  const weight = VIOLATION_WEIGHTS[input.type] ?? 15;
  const severity: AntiCheatRiskLevel =
    weight >= 45 ? 'critical' : weight >= 30 ? 'high' : weight >= 18 ? 'medium' : 'low';
  return {
    id: `acv_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    type: input.type,
    label: ANTI_CHEAT_VIOLATION_LABELS[input.type],
    detail: input.detail,
    timestamp: input.timestamp || new Date().toISOString(),
    questionIndex: input.questionIndex,
    severity,
    source: input.source,
  };
}

/**
 * Detects sudden viewport width drops consistent with opening Google Search or an AI sidebar
 * in split-screen mode alongside the competition.
 */
export function detectSplitScreenResize(
  baselineWidth: number,
  currentWidth: number,
  minDropRatio = 0.22
): boolean {
  if (!Number.isFinite(baselineWidth) || !Number.isFinite(currentWidth)) return false;
  if (baselineWidth < 400 || currentWidth <= 0) return false;
  const drop = baselineWidth - currentWidth;
  if (drop < 120) return false;
  return drop / baselineWidth >= minDropRatio;
}

/**
 * Flags unnatural bulk text insertion inside a written answer box
 * (typical of pasting from ChatGPT / Gemini / Google or automated typing extensions).
 */
export function detectBulkTextInsertion(
  prevLength: number,
  nextLength: number,
  elapsedMs: number
): boolean {
  const added = nextLength - prevLength;
  if (added < 12) return false;
  return elapsedMs <= 180;
}

/**
 * Checks whether a keydown event corresponds to a blocked copy/search/devtools/screenshot shortcut.
 */
export function getBlockedShortcutLabel(
  e: { key: string; ctrlKey?: boolean; metaKey?: boolean; shiftKey?: boolean; altKey?: boolean },
  policy: AntiCheatPolicy
): string | null {
  const key = String(e.key || '').toLowerCase();
  const mod = Boolean(e.ctrlKey || e.metaKey);

  if (key === 'printscreen') return 'تصوير الشاشة (PrintScreen)';
  if (key === 'f12') return 'فتح أدوات المطورين (F12)';

  if (mod && (key === 'c' || key === 'x' || key === 'v' || key === 'a' || key === 's' || key === 'p' || key === 'u')) {
    if (key === 'c') return 'نسخ (Ctrl+C)';
    if (key === 'x') return 'قص (Ctrl+X)';
    if (key === 'v') return 'لصق (Ctrl+V)';
    if (key === 'a') return 'تحديد الكل (Ctrl+A)';
    if (key === 's') return 'حفظ الصفحة (Ctrl+S)';
    if (key === 'p') return 'طباعة / حفظ PDF (Ctrl+P)';
    if (key === 'u') return 'عرض مصدر الصفحة (Ctrl+U)';
  }

  if (mod && e.shiftKey && (key === 'i' || key === 'j' || key === 'c' || key === 's')) {
    return 'أدوات المطورين أو لقطة شاشة';
  }

  if (policy.aiAntiCheatEnabled && mod && (key === 'f' || key === 'g' || key === 'k' || key === 'l' || key === 't' || key === 'n')) {
    if (key === 'f' || key === 'g') return 'البحث داخل الصفحة (Ctrl+F)';
    if (key === 'k' || key === 'l') return 'شريط البحث / العنوان (Ctrl+K/L)';
    if (key === 't' || key === 'n') return 'فتح تبويب أو نافذة جديدة للبحث';
  }

  return null;
}

const AI_EXTENSION_SELECTORS = [
  '[id*="chatgpt" i]',
  '[class*="chatgpt" i]',
  '[id*="copilot-sidebar" i]',
  '[id*="sider-" i]',
  '[class*="sider-sidebar" i]',
  '[id*="monica-" i]',
  '[class*="monica-widget" i]',
  '[id*="merlin-" i]',
  '[id*="perplexity" i]',
  '[id*="gemini-sidebar" i]',
  '[id*="maxai" i]',
  '[id*="harpa" i]',
  '[data-ai-sidebar]',
];

/**
 * Safely scans the DOM for known injected browser AI assistant sidebars/extensions.
 * Returns matching indicator name or null. Never modifies the DOM or throws.
 */
export function detectSuspiciousAiOverlayInDom(doc?: Document | null): string | null {
  const target = doc || (typeof document !== 'undefined' ? document : null);
  if (!target || typeof target.querySelector !== 'function') return null;
  for (const selector of AI_EXTENSION_SELECTORS) {
    try {
      const el = target.querySelector(selector);
      if (el && !el.closest('[data-testid="attempt-preview-modal"]') && !el.closest('[data-anticheat-ignore]')) {
        return selector;
      }
    } catch {
      // Ignore unsupported selector syntax
    }
  }
  return null;
}

export interface AiCheatRiskAssessment {
  score: number; // 0..100
  level: AntiCheatRiskLevel;
  flags: string[];
}

/**
 * Deterministic smart/AI anti-cheat risk scorer. Works 100% offline and on static GitHub Pages.
 */
export function computeAiCheatRiskAssessment(
  violations: AntiCheatViolation[] | null | undefined,
  meta?: {
    durationSeconds?: number | null;
    questionCount?: number;
    locked?: boolean;
  }
): AiCheatRiskAssessment {
  const list = Array.isArray(violations) ? violations : [];
  let score = 0;
  const flags = new Set<string>();

  const counts = new Map<AntiCheatViolationType, number>();
  for (const v of list) {
    counts.set(v.type, (counts.get(v.type) || 0) + 1);
  }

  for (const [type, count] of counts.entries()) {
    const base = VIOLATION_WEIGHTS[type] ?? 15;
    // Diminishing returns for repeated identical low-weight events
    score += base + Math.max(0, count - 1) * Math.round(base * 0.45);
    if (type === 'tab_hidden') flags.add(`مغادرة تبويب المسابقة (${count} مرة)`);
    if (type === 'window_blur') flags.add(`فقدان التركيز والانتقال لنافذة/تطبيق آخر (${count} مرة)`);
    if (type === 'page_leave') flags.add(`محاولة إغلاق أو تحديث الصفحة (${count} مرة)`);
    if (type === 'copy_attempt') flags.add(`محاولة نسخ نص السؤال (${count} مرة)`);
    if (type === 'paste_attempt') flags.add(`محاولة لصق إجابة جاهزة (${count} مرة)`);
    if (type === 'split_screen_resize') flags.add('اكتشاف تقسيم الشاشة أو فتح نافذة بحث جانبية');
    if (type === 'ai_extension_detected') flags.add('اكتشاف إضافة ذكاء اصطناعي داخل المتصفح');
    if (type === 'rapid_paste_burst') flags.add('إدخال نص سريع جداً يشبه اللصق من AI');
    if (type === 'synthetic_input') flags.add('رصد إدخال آلي غير بشري');
    if (type === 'shortcut_blocked') flags.add(`اختصارات بحث/نسخ/أدوات محظورة (${count} مرة)`);
    if (type === 'fullscreen_exit') flags.add('الخروج من وضع ملء الشاشة');
  }

  // Timing anomaly: solving >= 5 questions in less than 1.5s average per question
  const qCount = Math.max(0, Number(meta?.questionCount) || 0);
  const dur = meta?.durationSeconds;
  if (typeof dur === 'number' && dur > 0 && qCount >= 5 && dur / qCount < 1.5) {
    score += 20;
    flags.add('سرعة إنهاء غير طبيعية مقارنة بعدد الأسئلة');
  }

  if (meta?.locked && score < 60) {
    score = Math.max(score, 60);
  }

  const bounded = Math.max(0, Math.min(100, Math.round(score)));
  const level: AntiCheatRiskLevel =
    bounded >= 75 ? 'critical' : bounded >= 50 ? 'high' : bounded >= 25 ? 'medium' : 'low';

  return {
    score: bounded,
    level,
    flags: Array.from(flags),
  };
}

export function formatAntiCheatStatusArabic(attempt: Partial<CompetitionAttempt>): string {
  if (attempt.antiCheatLocked) {
    return 'مغلقة بسبب مخالفة منع الغش';
  }
  const violations = attempt.antiCheatViolations || [];
  const score = Number(attempt.aiCheatRiskScore) || 0;
  if (score >= 50 || violations.length > 0) {
    const riskLabel =
      attempt.aiCheatRiskLevel ? ANTI_CHEAT_RISK_LABELS[attempt.aiCheatRiskLevel] : 'متوسط';
    return `مخالفات: ${violations.length} · اشتباه ${riskLabel} (${score}%)`;
  }
  return 'سليمة';
}
