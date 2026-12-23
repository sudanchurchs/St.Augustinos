import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Award,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  FileQuestion,
  Link2,
  Lock,
  Play,
  Save,
  Send,
  ShieldAlert,
  ShieldCheck,
  Trophy,
  XCircle,
} from 'lucide-react';
import type {
  AntiCheatViolation,
  AntiCheatViolationType,
  CompetitionAttempt,
  CompetitionUserPublic,
  PublicCompetitionQuestion,
  PublicCompetitionSummary,
  SubmittedAnswerValue,
} from '../../types/competitions';
import { competitionsApi } from '../../utils/competitionsApi';
import {
  ATTEMPT_STATUS_LABELS,
  buildCompetitionShareUrl,
  COMPETITION_PREVIEW_SITE_NAME,
  computeAttemptSummaryStats,
  copyTextToClipboard,
  formatArabicDateTime,
  formatCompetitionDuration,
  formatCompetitionPreviewTitle,
  formatPercentDisplay,
  formatPointsArabic,
  getEncouragingMessageByStars,
  QUESTION_TYPE_LABELS,
} from '../../utils/competitionsShared';
import {
  createAntiCheatViolation,
  detectBulkTextInsertion,
  detectSplitScreenResize,
  detectSuspiciousAiOverlayInDom,
  doesViolationCountTowardLock,
  getAntiCheatPolicy,
  getBlockedShortcutLabel,
  isAnyAntiCheatEnabled,
  type AntiCheatPolicy,
} from '../../utils/antiCheat';
import { CompetitionsAuthCard } from './CompetitionsAuthCard';
import { QuestionImageBlock } from './QuestionImageBlock';
import { StarRating } from './StarRating';

interface CompetitionPlayViewProps {
  slug: string;
  user: CompetitionUserPublic | null;
  refreshTick?: number;
  adminConfigured: boolean;
  onBackToHub: () => void;
  onGoToAccount: () => void;
  onAuthenticated: (user: CompetitionUserPublic) => void;
}

type Stage = 'loading' | 'intro' | 'playing' | 'result' | 'locked' | 'error';

function isQuestionAnswered(
  q: PublicCompetitionQuestion,
  val: SubmittedAnswerValue | undefined
): boolean {
  if (!val) return false;
  if (q.type === 'mcq' && val.type === 'mcq') {
    return val.selectedOptionIds.length > 0;
  }
  if (q.type === 'true_false' && val.type === 'true_false') {
    return typeof val.selectedBoolean === 'boolean';
  }
  if (q.type === 'table_matching' && val.type === 'table_matching') {
    const rows = q.rows || [];
    if (rows.length === 0) return false;
    return rows.every((r) => Boolean(val.rowSelections[r.id]));
  }
  if (q.type === 'text' && val.type === 'text') {
    return String(val.textAnswer || '').trim().length > 0;
  }
  return false;
}

function generateSubmissionToken(): string {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return crypto.randomUUID();
  }
  return `sub_${Date.now()}_${Math.random().toString(36).slice(2, 12)}`;
}

export const CompetitionPlayView: React.FC<CompetitionPlayViewProps> = ({
  slug,
  user,
  refreshTick = 0,
  adminConfigured,
  onBackToHub,
  onGoToAccount,
  onAuthenticated,
}) => {
  const [stage, setStage] = useState<Stage>('loading');
  const [error, setError] = useState('');
  const [competition, setCompetition] = useState<PublicCompetitionSummary | null>(null);
  const [pastAttempts, setPastAttempts] = useState<
    Array<{
      id: string;
      status: string;
      score: number;
      totalPoints: number;
      percentage: number;
      exactPercentage: number;
      stars: number;
      submittedAt: string | null;
      startedAt: string;
      antiCheatLocked?: boolean;
      antiCheatLockReason?: string;
    }>
  >([]);

  // Active quiz state
  const [attemptId, setAttemptId] = useState<string | null>(null);
  const [questions, setQuestions] = useState<PublicCompetitionQuestion[]>([]);
  const [answers, setAnswers] = useState<Record<string, SubmittedAnswerValue>>({});
  const [currentIdx, setCurrentIdx] = useState(0);
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const [remainingSeconds, setRemainingSeconds] = useState<number | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const submissionTokenRef = useRef<string>(generateSubmissionToken());
  const autoSubmittedRef = useRef(false);

  // Result state
  const [resultAttempt, setResultAttempt] = useState<CompetitionAttempt | null>(null);
  const [showAnswersAfterSubmit, setShowAnswersAfterSubmit] = useState(true);
  const [linkCopied, setLinkCopied] = useState(false);

  // Anti-cheat live state
  const [activePolicy, setActivePolicy] = useState<AntiCheatPolicy>({
    antiCheatEnabled: false,
    aiAntiCheatEnabled: false,
    maxViolations: 1,
  });
  const [violations, setViolations] = useState<AntiCheatViolation[]>([]);
  const [antiCheatBanner, setAntiCheatBanner] = useState<string>('');
  const [lockedReason, setLockedReason] = useState<string>('');
  const violationsRef = useRef<AntiCheatViolation[]>([]);
  violationsRef.current = violations;
  const lockingRef = useRef(false);
  const currentIdxRef = useRef(0);
  currentIdxRef.current = currentIdx;
  const quizStartGraceUntilRef = useRef(0);
  const baselineWidthRef = useRef(0);
  const lastWrittenInputRef = useRef<Record<string, { len: number; ts: number }>>({});
  const lastViolationTsRef = useRef<Record<string, number>>({});

  const isAdmin = user?.role === 'admin';

  const handleCopyCurrentLink = async () => {
    if (!isAdmin || !competition) return;
    const ok = await copyTextToClipboard(buildCompetitionShareUrl(competition.slug));
    if (ok) {
      setLinkCopied(true);
      window.setTimeout(() => setLinkCopied(false), 2000);
    }
  };

  useEffect(() => {
    if (!competition || typeof document === 'undefined') return;
    const prevTitle = document.title;
    const title = formatCompetitionPreviewTitle({
      title: competition.title,
      seriesTitle: competition.seriesTitle,
      partNumber: competition.partNumber,
    });
    const desc =
      competition.description?.trim() ||
      `${competition.seriesTitle} · الجزء (${competition.partNumber}) (${competition.questionCount} سؤال) - ${COMPETITION_PREVIEW_SITE_NAME}`;
    const absImg = competition.coverImageUrl
      ? new URL(competition.coverImageUrl, window.location.origin).href
      : null;

    document.title = title;
    const savedMetas: Array<{ el: HTMLMetaElement; prev: string | null }> = [];
    const setMeta = (selector: string, content: string) => {
      const el = document.querySelector<HTMLMetaElement>(selector);
      if (el) {
        savedMetas.push({ el, prev: el.getAttribute('content') });
        el.setAttribute('content', content);
      }
    };
    setMeta('meta[name="description"]', desc);
    setMeta('meta[property="og:title"]', title);
    setMeta('meta[property="og:description"]', desc);
    setMeta('meta[name="twitter:title"]', title);
    setMeta('meta[name="twitter:description"]', desc);
    if (absImg) {
      setMeta('meta[property="og:image"]', absImg);
      setMeta('meta[property="og:image:secure_url"]', absImg);
      setMeta('meta[property="og:image:alt"]', title);
      setMeta('meta[name="twitter:card"]', 'summary_large_image');
      setMeta('meta[name="twitter:image"]', absImg);
    }
    return () => {
      document.title = prevTitle;
      for (const item of savedMetas) {
        if (item.prev !== null) item.el.setAttribute('content', item.prev);
      }
    };
  }, [competition]);

  const loadBySlug = useCallback(async () => {
    setStage('loading');
    setError('');
    try {
      const res = await competitionsApi.getBySlug(slug);
      setCompetition(res.competition);
      setPastAttempts(res.attempts);
      setStage('intro');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'هذه المسابقة غير متاحة حالياً.');
      setStage('error');
    }
  }, [slug]);

  useEffect(() => {
    loadBySlug();
  }, [loadBySlug, user?.id]);

  // Silently sync competition details when live updates arrive — only on the intro screen
  // so active quiz answers are never disrupted.
  useEffect(() => {
    if (refreshTick === 0 || stage !== 'intro') return;
    let active = true;
    competitionsApi
      .getBySlug(slug)
      .then((res) => {
        if (!active) return;
        setCompetition(res.competition);
        setPastAttempts(res.attempts);
      })
      .catch(() => {
        // Ignore transient sync failures during live refresh
      });
    return () => {
      active = false;
    };
  }, [refreshTick, slug, stage]);

  // Auto-save draft to server (debounced)
  const saveTimerRef = useRef<number | null>(null);
  const latestAnswersRef = useRef(answers);
  latestAnswersRef.current = answers;

  const scheduleDraftSave = useCallback(
    (nextAnswers: Record<string, SubmittedAnswerValue>) => {
      if (!attemptId) return;
      if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
      setSaveState('saving');
      saveTimerRef.current = window.setTimeout(async () => {
        try {
          await competitionsApi.saveDraft(attemptId, nextAnswers);
          setSaveState('saved');
        } catch {
          setSaveState('error');
        }
      }, 650);
    },
    [attemptId]
  );

  useEffect(() => {
    return () => {
      if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    };
  }, []);

  const handleSubmitConfirmed = useCallback(async () => {
    if (!attemptId || submitting || lockingRef.current) return;
    setSubmitting(true);
    setConfirmOpen(false);
    if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    try {
      const res = await competitionsApi.submitAttempt(
        attemptId,
        latestAnswersRef.current,
        submissionTokenRef.current,
        violationsRef.current.length > 0
          ? { violations: violationsRef.current, locked: false }
          : undefined
      );
      if (typeof document !== 'undefined' && document.fullscreenElement) {
        document.exitFullscreen?.().catch(() => {});
      }
      setResultAttempt(res.attempt);
      setShowAnswersAfterSubmit(res.showCorrectAnswersAfterSubmit);
      setStage('result');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تسليم الإجابات.');
      setSubmitting(false);
    } finally {
      setSubmitting(false);
    }
  }, [attemptId, submitting]);

  const recordViolation = useCallback(
    (type: AntiCheatViolationType, source: 'general' | 'ai', detail?: string) => {
      if (!attemptId || lockingRef.current) return;
      if (!isAnyAntiCheatEnabled(activePolicy)) return;

      // Short cooldown per violation type to prevent duplicate blur+visibility storm
      const now = Date.now();
      const last = lastViolationTsRef.current[type] || 0;
      if (now - last < 900) return;
      lastViolationTsRef.current[type] = now;

      const violation = createAntiCheatViolation({
        type,
        source,
        detail,
        questionIndex: currentIdxRef.current + 1,
      });
      const nextList = [...violationsRef.current, violation];
      violationsRef.current = nextList;
      setViolations(nextList);

      const lockEligibleCount = nextList.filter((v) =>
        doesViolationCountTowardLock(v.type, activePolicy)
      ).length;
      const shouldLock =
        doesViolationCountTowardLock(type, activePolicy) &&
        lockEligibleCount >= activePolicy.maxViolations;

      if (shouldLock) {
        lockingRef.current = true;
        const reason = `تم إغلاق المسابقة تلقائياً بسبب مخالفة نظام منع الغش: ${violation.label}${detail ? ` (${detail})` : ''}.`;
        setLockedReason(reason);
        setAntiCheatBanner(reason);
        if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
        if (typeof document !== 'undefined' && document.fullscreenElement) {
          document.exitFullscreen?.().catch(() => {});
        }
        setStage('locked');
        competitionsApi
          .reportAntiCheatViolation(attemptId, {
            violation,
            draftAnswers: latestAnswersRef.current,
            lockAttempt: true,
            lockReason: reason,
          })
          .then((res) => {
            if (res.attempt) setResultAttempt(res.attempt);
            if (typeof res.showCorrectAnswersAfterSubmit === 'boolean') {
              setShowAnswersAfterSubmit(res.showCorrectAnswersAfterSubmit);
            }
          })
          .catch(() => {
            // Fallback best-effort submit with lock flag
            competitionsApi
              .submitAttempt(attemptId, latestAnswersRef.current, submissionTokenRef.current, {
                violations: nextList,
                locked: true,
                lockReason: reason,
              })
              .catch(() => {});
          });
      } else {
        const remainingWarnings = Math.max(0, activePolicy.maxViolations - lockEligibleCount);
        const warningText = doesViolationCountTowardLock(type, activePolicy)
          ? `تحذير منع الغش: ${violation.label}. تبقى لك (${remainingWarnings}) تحذير قبل إغلاق المسابقة نهائياً!`
          : `تنبيه الحماية: تم منع ${violation.label}. يُرجى الالتزام بحل المسابقة داخل الصفحة فقط.`;
        setAntiCheatBanner(warningText);
        competitionsApi
          .reportAntiCheatViolation(attemptId, {
            violation,
            draftAnswers: latestAnswersRef.current,
            lockAttempt: false,
          })
          .catch(() => {});
      }
    },
    [attemptId, activePolicy]
  );

  // Live Anti-Cheating & AI/Search Blocking Listeners while playing
  useEffect(() => {
    if (stage !== 'playing' || !attemptId || !isAnyAntiCheatEnabled(activePolicy)) return;
    if (typeof window === 'undefined' || typeof document === 'undefined') return;

    baselineWidthRef.current = window.innerWidth || 0;

    const onVisibilityChange = () => {
      if (Date.now() < quizStartGraceUntilRef.current) return;
      if (document.hidden || document.visibilityState === 'hidden') {
        recordViolation('tab_hidden', 'general', 'تم إخفاء أو تغيير تبويب المتصفح');
      }
    };

    const onWindowBlur = () => {
      if (Date.now() < quizStartGraceUntilRef.current) return;
      // Ignore brief focus shifts while still inside same document
      window.setTimeout(() => {
        if (lockingRef.current || stage !== 'playing') return;
        if (!document.hasFocus()) {
          recordViolation('window_blur', activePolicy.aiAntiCheatEnabled ? 'ai' : 'general', 'فقدان التركيز أو فتح نافذة/بحث خارجي');
        }
      }, 220);
    };

    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (lockingRef.current) return;
      recordViolation('page_leave', 'general', 'محاولة إغلاق أو إعادة تحميل الصفحة');
      e.preventDefault();
      e.returnValue = '';
    };

    const onPageHide = () => {
      if (lockingRef.current || Date.now() < quizStartGraceUntilRef.current) return;
      recordViolation('page_leave', 'general', 'مغادرة أو إغلاق صفحة المسابقة');
    };

    const onCopy = (e: ClipboardEvent) => {
      e.preventDefault();
      recordViolation('copy_attempt', 'general', 'محاولة نسخ نص السؤال');
    };
    const onCut = (e: ClipboardEvent) => {
      e.preventDefault();
      recordViolation('cut_attempt', 'general', 'محاولة قص نص');
    };
    const onPaste = (e: ClipboardEvent) => {
      e.preventDefault();
      recordViolation('paste_attempt', activePolicy.aiAntiCheatEnabled ? 'ai' : 'general', 'تم حظر اللصق داخل المسابقة');
    };
    const onContextMenu = (e: MouseEvent) => {
      e.preventDefault();
      recordViolation('context_menu', 'general', 'تم حظر القائمة اليمنى');
    };
    const onDragStart = (e: DragEvent) => {
      e.preventDefault();
    };
    const onKeyDown = (e: KeyboardEvent) => {
      const blocked = getBlockedShortcutLabel(e, activePolicy);
      if (blocked) {
        e.preventDefault();
        e.stopPropagation();
        recordViolation('shortcut_blocked', activePolicy.aiAntiCheatEnabled ? 'ai' : 'general', blocked);
      }
    };
    const onResize = () => {
      if (!activePolicy.aiAntiCheatEnabled || Date.now() < quizStartGraceUntilRef.current) return;
      if (detectSplitScreenResize(baselineWidthRef.current, window.innerWidth)) {
        recordViolation(
          'split_screen_resize',
          'ai',
          `عرض الشاشة انخفض من ${baselineWidthRef.current}px إلى ${window.innerWidth}px`
        );
      }
    };
    const onFullscreenChange = () => {
      if (Date.now() < quizStartGraceUntilRef.current) return;
      if (!document.fullscreenElement && activePolicy.antiCheatEnabled && baselineWidthRef.current >= 900) {
        recordViolation('fullscreen_exit', 'general', 'الخروج من ملء الشاشة');
      }
    };

    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('blur', onWindowBlur);
    window.addEventListener('beforeunload', onBeforeUnload);
    window.addEventListener('pagehide', onPageHide);
    document.addEventListener('copy', onCopy, true);
    document.addEventListener('cut', onCut, true);
    document.addEventListener('paste', onPaste, true);
    document.addEventListener('contextmenu', onContextMenu, true);
    document.addEventListener('dragstart', onDragStart, true);
    document.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('resize', onResize);
    document.addEventListener('fullscreenchange', onFullscreenChange);

    // Periodic DOM scan for injected AI sidebar browser extensions when AI mode is enabled
    let aiScanTimer: number | null = null;
    if (activePolicy.aiAntiCheatEnabled) {
      const scanNow = () => {
        if (lockingRef.current) return;
        const found = detectSuspiciousAiOverlayInDom(document);
        if (found) {
          recordViolation('ai_extension_detected', 'ai', `تم رصد عنصر مساعد ذكي داخل الصفحة`);
        }
      };
      aiScanTimer = window.setInterval(scanNow, 2500);
    }

    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('blur', onWindowBlur);
      window.removeEventListener('beforeunload', onBeforeUnload);
      window.removeEventListener('pagehide', onPageHide);
      document.removeEventListener('copy', onCopy, true);
      document.removeEventListener('cut', onCut, true);
      document.removeEventListener('paste', onPaste, true);
      document.removeEventListener('contextmenu', onContextMenu, true);
      document.removeEventListener('dragstart', onDragStart, true);
      document.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('resize', onResize);
      document.removeEventListener('fullscreenchange', onFullscreenChange);
      if (aiScanTimer) window.clearInterval(aiScanTimer);
    };
  }, [stage, attemptId, activePolicy, recordViolation]);

  // Countdown timer if configured
  useEffect(() => {
    if (stage !== 'playing' || remainingSeconds === null) return;
    if (remainingSeconds <= 0) {
      if (!autoSubmittedRef.current) {
        autoSubmittedRef.current = true;
        handleSubmitConfirmed();
      }
      return;
    }
    const id = window.setTimeout(() => {
      setRemainingSeconds((prev) => (prev === null ? null : Math.max(0, prev - 1)));
    }, 1000);
    return () => window.clearTimeout(id);
  }, [stage, remainingSeconds, handleSubmitConfirmed]);

  const handleStartQuiz = async () => {
    if (!competition || !user) return;
    setError('');
    try {
      const res = await competitionsApi.startAttempt(competition.id);
      const policy = getAntiCheatPolicy({
        antiCheatEnabled: res.competition.antiCheatEnabled ?? competition.antiCheatEnabled,
        aiAntiCheatEnabled: res.competition.aiAntiCheatEnabled ?? competition.aiAntiCheatEnabled,
        antiCheatMaxViolations:
          res.competition.antiCheatMaxViolations ?? competition.antiCheatMaxViolations,
      });
      setActivePolicy(policy);
      setViolations([]);
      violationsRef.current = [];
      setAntiCheatBanner('');
      setLockedReason('');
      lockingRef.current = false;
      lastViolationTsRef.current = {};
      lastWrittenInputRef.current = {};
      quizStartGraceUntilRef.current = Date.now() + 1800;

      setAttemptId(res.attempt.id);
      setQuestions(res.questions);
      setAnswers(res.attempt.draftAnswers || {});
      setCurrentIdx(0);
      setSaveState('idle');
      submissionTokenRef.current = generateSubmissionToken();
      autoSubmittedRef.current = false;

      if (res.attempt.timerMinutes && res.attempt.timerMinutes > 0) {
        const startedMs = new Date(res.attempt.startedAt).getTime();
        const deadlineMs = startedMs + res.attempt.timerMinutes * 60_000;
        setRemainingSeconds(Math.max(0, Math.floor((deadlineMs - Date.now()) / 1000)));
      } else {
        setRemainingSeconds(null);
      }

      if (isAnyAntiCheatEnabled(policy) && typeof document !== 'undefined') {
        const el = document.documentElement;
        if (el.requestFullscreen && !document.fullscreenElement) {
          el.requestFullscreen().catch(() => {
            // Gracefully continue if browser blocks fullscreen without user gesture
          });
        }
      }

      setStage('playing');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر بدء المسابقة.');
    }
  };

  const handleViewPastAttempt = async (id: string) => {
    setError('');
    try {
      const res = await competitionsApi.getAttemptDetail(id);
      setResultAttempt(res.attempt);
      setShowAnswersAfterSubmit(res.showCorrectAnswersAfterSubmit);
      setStage('result');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحميل تفاصيل المحاولة.');
    }
  };

  const updateAnswer = (questionId: string, value: SubmittedAnswerValue) => {
    setAnswers((prev) => {
      const next = { ...prev, [questionId]: value };
      scheduleDraftSave(next);
      return next;
    });
  };

  const answeredCount = useMemo(
    () => questions.filter((q) => isQuestionAnswered(q, answers[q.id])).length,
    [questions, answers]
  );

  const unansweredCount = questions.length - answeredCount;
  const currentQuestion = questions[currentIdx];

  const formatTimer = (secs: number) => {
    const m = Math.floor(secs / 60);
    const s = secs % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };

  if (stage === 'loading') {
    return (
      <div className="bg-white dark:bg-slate-900 border border-amber-200/70 dark:border-slate-800 rounded-2xl p-10 text-center text-sm font-semibold text-slate-500">
        جاري تحميل تفاصيل المسابقة...
      </div>
    );
  }

  if (stage === 'error' || !competition) {
    return (
      <div className="max-w-lg mx-auto bg-white dark:bg-slate-900 border border-amber-200 dark:border-slate-800 rounded-2xl p-8 text-center space-y-4 shadow-sm">
        <XCircle className="w-12 h-12 text-red-500 mx-auto" aria-hidden="true" />
        <h2 className="text-lg font-bold text-[#0E2A47] dark:text-slate-100">
          {error || 'المسابقة غير متاحة'}
        </h2>
        <button
          type="button"
          onClick={onBackToHub}
          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-gradient-to-l from-[#0E2A47] to-[#1E3A8A] text-white text-xs font-bold cursor-pointer"
        >
          <ArrowRight className="w-4 h-4" aria-hidden="true" />
          <span>العودة إلى قائمة المسابقات</span>
        </button>
      </div>
    );
  }

  // ---- STAGE: LOCKED BY ANTI-CHEAT ----
  if (stage === 'locked') {
    return (
      <div
        data-testid="anticheat-locked-screen"
        className="max-w-lg mx-auto bg-white dark:bg-slate-900 border-2 border-rose-400 dark:border-rose-800 rounded-2xl p-8 text-center space-y-4 shadow-xl"
      >
        <div className="w-16 h-16 rounded-full bg-rose-100 dark:bg-rose-950/60 flex items-center justify-center mx-auto">
          <Lock className="w-8 h-8 text-rose-600 dark:text-rose-400" aria-hidden="true" />
        </div>
        <h2 className="text-xl font-bold text-rose-800 dark:text-rose-200">
          تم إغلاق المسابقة بسبب مخالفة نظام منع الغش
        </h2>
        <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
          {lockedReason ||
            'تم رصد مغادرة الصفحة أو محاولة استخدام أداة خارجية أثناء المسابقة، وتم قفل المحاولة وتسجيلها لدى المسؤول.'}
        </p>
        <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 text-xs font-semibold text-rose-700 dark:text-rose-300">
          لا يمكنك إعادة فتح المسابقة إلا بعد مراجعة مسؤول المسابقات وفك القفل عن حسابك.
        </div>
        <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
          <button
            type="button"
            onClick={onBackToHub}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#0E2A47] text-white text-xs font-bold cursor-pointer"
          >
            <ArrowRight className="w-4 h-4" aria-hidden="true" />
            <span>العودة إلى المسابقات</span>
          </button>
          <button
            type="button"
            onClick={onGoToAccount}
            className="px-5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-bold cursor-pointer"
          >
            سجل نتائجي
          </button>
        </div>
      </div>
    );
  }

  // ---- STAGE: RESULT ----
  if (stage === 'result' && resultAttempt) {
    const summaryStats = computeAttemptSummaryStats(resultAttempt);
    const stars = summaryStats.stars;
    const msg = getEncouragingMessageByStars(stars);
    const exactPct = summaryStats.exactPercentage;
    return (
      <div className="max-w-3xl mx-auto space-y-6">
        <div
          data-testid="competition-result-card"
          className="rounded-2xl bg-gradient-to-l from-[#0E2A47] via-[#153963] to-[#1E3A8A] text-white p-6 sm:p-8 text-center space-y-4 shadow-xl"
        >
          <Trophy className="w-12 h-12 text-[#F2D17B] mx-auto" aria-hidden="true" />
          <div className="space-y-1">
            <p className="text-xs font-semibold text-blue-200">{resultAttempt.competitionTitle}</p>
            <h1 className="text-2xl sm:text-3xl font-bold">{msg.title}</h1>
            <p className="text-xs sm:text-sm text-blue-100/90 max-w-xl mx-auto leading-relaxed">
              {msg.body}
            </p>
          </div>

          <div className="flex flex-col items-center gap-2 py-2">
            <StarRating stars={stars} size="lg" />
            <span className="text-xs font-bold text-[#F2D17B]">
              {stars} من 5 نجوم
            </span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2">
            <div className="rounded-xl bg-white/10 p-3">
              <div className="text-xs text-blue-100">الدرجة</div>
              <div className="text-xl font-mono font-bold text-[#F2D17B]">
                {resultAttempt.score} / {resultAttempt.totalPoints}
              </div>
            </div>
            <div className="rounded-xl bg-white/10 p-3">
              <div className="text-xs text-blue-100">النسبة المئوية</div>
              <div className="text-xl font-mono font-bold">
                {formatPercentDisplay(exactPct, resultAttempt.percentage)}
              </div>
            </div>
            <div className="rounded-xl bg-white/10 p-3">
              <div className="text-xs text-blue-100">إجابات صحيحة</div>
              <div className="text-xl font-mono font-bold text-emerald-300">
                {summaryStats.totalQuestions > 0
                  ? `${summaryStats.correctCount} / ${summaryStats.totalQuestions}`
                  : summaryStats.correctCount}
              </div>
            </div>
            <div className="rounded-xl bg-white/10 p-3">
              <div className="text-xs text-blue-100">خاطئة / غير مجابة</div>
              <div className="text-xl font-mono font-bold text-rose-300">
                {summaryStats.wrongCount}
              </div>
            </div>
          </div>

          <div className="text-xs text-blue-200/85 pt-1 flex flex-wrap items-center justify-center gap-4">
            <span>الحالة: {ATTEMPT_STATUS_LABELS[resultAttempt.status]}</span>
            <span>المدة: {formatCompetitionDuration(resultAttempt.durationSeconds)}</span>
            <span>تاريخ التسليم: {formatArabicDateTime(resultAttempt.submittedAt)}</span>
          </div>
        </div>

        {/* Review answers if allowed */}
        {showAnswersAfterSubmit && resultAttempt.answers.length > 0 ? (
          <section className="space-y-3">
            <h2 className="text-lg font-bold text-[#0E2A47] dark:text-amber-100">
              مراجعة الأسئلة والإجابات
            </h2>
            {resultAttempt.answers.map((ans, idx) => {
              const snap = ans.snapshot;
              return (
                <div
                  key={ans.questionId + idx}
                  className={`bg-white dark:bg-slate-900 border rounded-2xl p-5 space-y-3 shadow-xs ${
                    ans.isCorrect
                      ? 'border-emerald-300 dark:border-emerald-800'
                      : ans.isPartiallyCorrect
                      ? 'border-amber-300 dark:border-amber-800'
                      : 'border-red-200 dark:border-red-900'
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="space-y-1">
                      <span className="text-[11px] font-bold text-slate-500">
                        السؤال {idx + 1} · {QUESTION_TYPE_LABELS[snap.type]}
                      </span>
                      <p className="text-sm font-bold text-[#0E2A47] dark:text-slate-100">
                        {snap.text}
                      </p>
                    </div>
                    <span
                      className={`shrink-0 px-2.5 py-1 rounded-lg text-xs font-mono font-bold ${
                        ans.isCorrect
                          ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                          : ans.isPartiallyCorrect
                          ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                          : 'bg-red-100 text-red-800 dark:bg-red-950/60 dark:text-red-300'
                      }`}
                    >
                      {ans.earnedPoints} / {ans.maxPoints}
                    </span>
                  </div>

                  {!ans.importedLabel && snap.imageUrl && (
                    <QuestionImageBlock
                      imageUrl={snap.imageUrl}
                      imageWidthPercent={snap.imageWidthPercent}
                      imageMaxHeightPx={snap.imageMaxHeightPx}
                      imageFit={snap.imageFit}
                    />
                  )}

                  {/* Imported Google Forms row */}
                  {ans.importedLabel && (
                    <p className="text-xs text-slate-700 dark:text-slate-300 bg-slate-50 dark:bg-slate-950 p-3 rounded-xl">
                      إجابتك: <strong>{ans.importedResponse || '—'}</strong>
                    </p>
                  )}

                  {/* MCQ review */}
                  {!ans.importedLabel && snap.type === 'mcq' && (
                    <div className="space-y-1.5">
                      {(snap.options || []).map((opt) => {
                        const selected =
                          ans.answer?.type === 'mcq' &&
                          ans.answer.selectedOptionIds.includes(opt.id);
                        const correct = (snap.correctOptionIds || []).includes(opt.id);
                        return (
                          <div
                            key={opt.id}
                            className={`px-3 py-2 rounded-xl text-xs flex items-center justify-between gap-2 border ${
                              correct
                                ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-300 dark:border-emerald-800 text-emerald-900 dark:text-emerald-200 font-bold'
                                : selected
                                ? 'bg-red-50 dark:bg-red-950/30 border-red-300 dark:border-red-800 text-red-900 dark:text-red-200'
                                : 'bg-slate-50/70 dark:bg-slate-950 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400'
                            }`}
                          >
                            <span>{opt.text}</span>
                            <span className="text-[11px] shrink-0">
                              {correct ? 'إجابة صحيحة' : selected ? 'اختيارك' : ''}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {/* True/False review */}
                  {!ans.importedLabel && snap.type === 'true_false' && (
                    <div className="flex flex-wrap gap-3 text-xs">
                      <span className="px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800">
                        إجابتك:{' '}
                        <strong>
                          {ans.answer?.type === 'true_false' &&
                          typeof ans.answer.selectedBoolean === 'boolean'
                            ? ans.answer.selectedBoolean
                              ? 'صح'
                              : 'خطأ'
                            : 'لم تُجب'}
                        </strong>
                      </span>
                      <span className="px-3 py-1.5 rounded-lg bg-emerald-100 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-300 font-bold">
                        الإجابة الصحيحة: {snap.correctBoolean ? 'صح' : 'خطأ'}
                      </span>
                    </div>
                  )}

                  {/* Table/Matching review */}
                  {!ans.importedLabel && snap.type === 'table_matching' && (
                    <div className="overflow-x-auto">
                      <table className="w-full text-xs border-collapse">
                        <thead>
                          <tr className="bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200">
                            <th className="p-2 text-start font-bold">العبارة</th>
                            <th className="p-2 text-start font-bold">اختيارك</th>
                            <th className="p-2 text-start font-bold">الإجابة الصحيحة</th>
                          </tr>
                        </thead>
                        <tbody>
                          {(snap.rows || []).map((row) => {
                            const userChoiceId =
                              ans.answer?.type === 'table_matching'
                                ? ans.answer.rowSelections[row.id]
                                : '';
                            const userChoiceText =
                              snap.choices?.find((c) => c.id === userChoiceId)?.text || '—';
                            const correctChoiceText =
                              snap.choices?.find((c) => c.id === row.correctChoiceId)?.text || '—';
                            const rowOk = userChoiceId === row.correctChoiceId;
                            return (
                              <tr key={row.id} className="border-t border-slate-200 dark:border-slate-800">
                                <td className="p-2 font-semibold">{row.prompt}</td>
                                <td
                                  className={`p-2 font-bold ${
                                    rowOk ? 'text-emerald-700 dark:text-emerald-300' : 'text-red-700 dark:text-red-300'
                                  }`}
                                >
                                  {userChoiceText}
                                </td>
                                <td className="p-2 text-emerald-700 dark:text-emerald-300 font-bold">
                                  {correctChoiceText}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}

                  {/* Written / Text Answer review */}
                  {!ans.importedLabel && snap.type === 'text' && (
                    <div className="space-y-2 text-xs">
                      <div
                        className={`p-3 rounded-xl border font-bold ${
                          ans.isCorrect
                            ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-300 dark:border-emerald-800 text-emerald-900 dark:text-emerald-200'
                            : 'bg-red-50 dark:bg-red-950/30 border-red-300 dark:border-red-800 text-red-900 dark:text-red-200'
                        }`}
                      >
                        إجابتك:{' '}
                        <span>
                          {ans.answer?.type === 'text' && ans.answer.textAnswer.trim()
                            ? ans.answer.textAnswer
                            : 'لم تُجب'}
                        </span>
                      </div>
                      <div className="p-3 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 text-emerald-900 dark:text-emerald-200 font-bold">
                        الإجابة الصحيحة: {snap.correctText || '—'}
                        {snap.acceptedAnswers && snap.acceptedAnswers.length > 0 && (
                          <div className="text-[11px] font-normal mt-1 text-emerald-800 dark:text-emerald-300">
                            إجابات أخرى مقبولة: {snap.acceptedAnswers.join(' · ')}
                          </div>
                        )}
                      </div>
                    </div>
                  )}

                  {snap.explanation && (
                    <p className="text-xs text-slate-600 dark:text-slate-300 bg-amber-50/70 dark:bg-slate-950 border border-amber-200/70 dark:border-slate-800 rounded-xl p-3">
                      <strong className="text-[#8B6514] dark:text-[#F2D17B]">توضيح: </strong>
                      {snap.explanation}
                    </p>
                  )}
                </div>
              );
            })}
          </section>
        ) : (
          <div className="bg-white dark:bg-slate-900 border border-amber-200/80 dark:border-slate-800 rounded-2xl p-5 text-center text-xs font-semibold text-slate-600 dark:text-slate-400">
            إظهار الإجابات الصحيحة مغلق لهذه المسابقة من إعدادات المسؤول.
          </div>
        )}

        <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
          <button
            type="button"
            onClick={onBackToHub}
            className="px-5 py-2.5 rounded-xl bg-gradient-to-l from-[#0E2A47] to-[#1E3A8A] text-white text-xs font-bold cursor-pointer"
          >
            العودة إلى المسابقات
          </button>
          <button
            type="button"
            onClick={onGoToAccount}
            className="px-5 py-2.5 rounded-xl bg-white dark:bg-slate-900 border border-amber-300 dark:border-slate-700 text-[#0E2A47] dark:text-slate-100 text-xs font-bold cursor-pointer"
          >
            سجل نتائجي الكامل
          </button>
        </div>
      </div>
    );
  }

  // ---- STAGE: PLAYING ----
  if (stage === 'playing' && currentQuestion) {
    const val = answers[currentQuestion.id];
    const progressPct =
      questions.length > 0 ? Math.round((answeredCount / questions.length) * 100) : 0;

    const antiCheatActive = isAnyAntiCheatEnabled(activePolicy);
    return (
      <div className="max-w-3xl mx-auto space-y-5">
        {antiCheatActive && (
          <div
            data-testid="anticheat-active-badge"
            className="rounded-xl bg-rose-950/90 text-rose-50 border border-rose-500/60 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-[11px] font-bold"
          >
            <span className="inline-flex items-center gap-1.5">
              <ShieldAlert className="w-4 h-4 text-amber-300 shrink-0" aria-hidden="true" />
              <span>
                {activePolicy.antiCheatEnabled && activePolicy.aiAntiCheatEnabled
                  ? 'وضع منع الغش العام + الذكي (AI / البحث) مفعّل'
                  : activePolicy.aiAntiCheatEnabled
                  ? 'وضع منع الغش الذكي (AI / البحث) مفعّل'
                  : 'وضع منع الغش العام مفعّل'}
              </span>
            </span>
            <span className="text-rose-200">
              مغادرة الصفحة أو النسخ أو استخدام أدوات مساعدة سيُغلق المسابقة تلقائياً
            </span>
          </div>
        )}

        {antiCheatBanner && (
          <div
            role="alert"
            data-testid="anticheat-warning-toast"
            className="rounded-xl bg-rose-100 dark:bg-rose-950/70 border-2 border-rose-400 dark:border-rose-700 px-4 py-3 text-xs font-bold text-rose-800 dark:text-rose-200 flex items-center gap-2"
          >
            <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>{antiCheatBanner}</span>
          </div>
        )}
        {/* Progress & Timer Header */}
        <div className="bg-white dark:bg-slate-900 border border-amber-200/80 dark:border-slate-800 rounded-2xl p-4 space-y-3 shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-bold text-[#0E2A47] dark:text-slate-100 truncate">
                {competition.title}
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                تمت الإجابة على {answeredCount} من {questions.length} سؤال
                {saveState === 'saving' && ' · جاري الحفظ...'}
                {saveState === 'saved' && ' · تم الحفظ تلقائياً'}
              </p>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {remainingSeconds !== null && (
                <span
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl font-mono text-xs font-bold ${
                    remainingSeconds < 60
                      ? 'bg-red-100 text-red-700 dark:bg-red-950/50 dark:text-red-300'
                      : 'bg-amber-100 text-[#0E2A47] dark:bg-amber-950/40 dark:text-[#F2D17B]'
                  }`}
                >
                  <Clock className="w-3.5 h-3.5" aria-hidden="true" />
                  {formatTimer(remainingSeconds)}
                </span>
              )}
              <button
                type="button"
                onClick={() => setConfirmOpen(true)}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-gradient-to-l from-[#C99B3B] to-[#D9AE4E] text-[#0E2A47] text-xs font-bold cursor-pointer"
              >
                <Send className="w-3.5 h-3.5" aria-hidden="true" />
                <span>تسليم</span>
              </button>
            </div>
          </div>

          <div className="h-2 w-full rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
            <div
              className="h-full bg-gradient-to-l from-[#C99B3B] to-[#1E3A8A] transition-all duration-300"
              style={{ width: `${progressPct}%` }}
            />
          </div>

          {/* Question Navigator Pills */}
          <div className="flex flex-wrap gap-1.5 pt-1">
            {questions.map((q, idx) => {
              const done = isQuestionAnswered(q, answers[q.id]);
              const active = idx === currentIdx;
              return (
                <button
                  key={q.id}
                  type="button"
                  onClick={() => setCurrentIdx(idx)}
                  aria-label={`الانتقال إلى السؤال ${idx + 1}`}
                  className={`w-8 h-8 rounded-lg font-mono text-xs font-bold transition-all cursor-pointer ${
                    active
                      ? 'bg-[#0E2A47] text-white ring-2 ring-[#C99B3B]'
                      : done
                      ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-800'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-amber-100/70'
                  }`}
                >
                  {idx + 1}
                </button>
              );
            })}
          </div>
        </div>

        {/* Active Question Card */}
        <article
          className={`bg-white dark:bg-slate-900 border border-amber-200/80 dark:border-slate-800 rounded-2xl p-5 sm:p-7 space-y-5 shadow-sm ${
            isAnyAntiCheatEnabled(activePolicy) ? 'select-none' : ''
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#1E3A8A] dark:text-[#F2D17B]">
              <span>السؤال {currentIdx + 1} من {questions.length}</span>
              <span className="text-slate-400">·</span>
              <span>{QUESTION_TYPE_LABELS[currentQuestion.type]}</span>
            </span>
            <span className="px-2.5 py-1 rounded-lg bg-amber-50 dark:bg-amber-950/40 text-[#8B6514] dark:text-[#F2D17B] text-xs font-bold border border-amber-200 dark:border-amber-800">
              {formatPointsArabic(currentQuestion.points)}
            </span>
          </div>

          <h3 className="text-base sm:text-lg font-bold text-[#0E2A47] dark:text-slate-100 leading-relaxed">
            {currentQuestion.text}
          </h3>

          {currentQuestion.imageUrl && (
            <QuestionImageBlock
              imageUrl={currentQuestion.imageUrl}
              imageWidthPercent={currentQuestion.imageWidthPercent}
              imageMaxHeightPx={currentQuestion.imageMaxHeightPx}
              imageFit={currentQuestion.imageFit}
              allowZoom={!isAnyAntiCheatEnabled(activePolicy)}
            />
          )}

          {/* MCQ */}
          {currentQuestion.type === 'mcq' && (
            <div className="space-y-2.5">
              {currentQuestion.allowMultiple && (
                <p className="text-xs font-semibold text-[#1E3A8A] dark:text-blue-300">
                  يمكنك اختيار أكثر من إجابة واحدة لهذا السؤال.
                </p>
              )}
              {(currentQuestion.options || []).map((opt) => {
                const selectedIds = val?.type === 'mcq' ? val.selectedOptionIds : [];
                const checked = selectedIds.includes(opt.id);
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => {
                      if (currentQuestion.allowMultiple) {
                        const nextIds = checked
                          ? selectedIds.filter((id) => id !== opt.id)
                          : [...selectedIds, opt.id];
                        updateAnswer(currentQuestion.id, { type: 'mcq', selectedOptionIds: nextIds });
                      } else {
                        updateAnswer(currentQuestion.id, { type: 'mcq', selectedOptionIds: [opt.id] });
                      }
                    }}
                    className={`w-full text-start px-4 py-3.5 rounded-xl border text-sm font-semibold flex items-center gap-3 transition-all cursor-pointer ${
                      checked
                        ? 'bg-[#0E2A47] text-white border-[#0E2A47] shadow-sm'
                        : 'bg-[#FCF9F2]/60 dark:bg-slate-950 text-slate-800 dark:text-slate-200 border-slate-300 dark:border-slate-700 hover:border-[#C99B3B]'
                    }`}
                  >
                    <span
                      className={`w-5 h-5 shrink-0 flex items-center justify-center border text-xs ${
                        currentQuestion.allowMultiple ? 'rounded-md' : 'rounded-full'
                      } ${
                        checked
                          ? 'bg-[#C99B3B] border-[#C99B3B] text-[#0E2A47] font-bold'
                          : 'border-slate-400'
                      }`}
                    >
                      {checked ? '✓' : ''}
                    </span>
                    <span>{opt.text}</span>
                  </button>
                );
              })}
            </div>
          )}

          {/* True / False */}
          {currentQuestion.type === 'true_false' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {[
                { label: 'صح', value: true },
                { label: 'خطأ', value: false },
              ].map((opt) => {
                const selected = val?.type === 'true_false' && val.selectedBoolean === opt.value;
                return (
                  <button
                    key={String(opt.value)}
                    type="button"
                    onClick={() =>
                      updateAnswer(currentQuestion.id, {
                        type: 'true_false',
                        selectedBoolean: opt.value,
                      })
                    }
                    className={`py-4 px-5 rounded-xl border text-base font-bold transition-all cursor-pointer ${
                      selected
                        ? opt.value
                          ? 'bg-emerald-700 text-white border-emerald-700 shadow-sm'
                          : 'bg-rose-700 text-white border-rose-700 shadow-sm'
                        : 'bg-[#FCF9F2]/60 dark:bg-slate-950 text-slate-800 dark:text-slate-200 border-slate-300 dark:border-slate-700 hover:border-[#C99B3B]'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          )}

          {/* Table / Matching */}
          {currentQuestion.type === 'table_matching' && (
            <div className="space-y-3">
              <p className="text-xs text-slate-500 dark:text-slate-400">
                اختر الإجابة المناسبة أمام كل عبارة من الجدول:
                {currentQuestion.partialCredit ? ' (يتم منح درجات جزئية لكل صف صحيح)' : ''}
              </p>
              <div className="space-y-2.5">
                {(currentQuestion.rows || []).map((row) => {
                  const rowSelections = val?.type === 'table_matching' ? val.rowSelections : {};
                  const currentChoice = rowSelections[row.id] || '';
                  return (
                    <div
                      key={row.id}
                      className="p-3.5 rounded-xl bg-[#FCF9F2]/70 dark:bg-slate-950 border border-amber-200/70 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                    >
                      <span className="text-sm font-bold text-[#0E2A47] dark:text-slate-100">
                        {row.prompt}
                      </span>
                      <select
                        value={currentChoice}
                        onChange={(e) =>
                          updateAnswer(currentQuestion.id, {
                            type: 'table_matching',
                            rowSelections: {
                              ...rowSelections,
                              [row.id]: e.target.value,
                            },
                          })
                        }
                        className="px-3 py-2 text-sm bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#1E3A8A] sm:min-w-[200px]"
                      >
                        <option value="">— اختر الإجابة —</option>
                        {(currentQuestion.choices || []).map((choice) => (
                          <option key={choice.id} value={choice.id}>
                            {choice.text}
                          </option>
                        ))}
                      </select>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Written / Text Answer */}
          {currentQuestion.type === 'text' && (
            <div className="space-y-2">
              <label
                htmlFor={`written-answer-${currentQuestion.id}`}
                className="block text-xs font-bold text-[#0E2A47] dark:text-slate-200"
              >
                اكتب إجابتك هنا:
              </label>
              <textarea
                id={`written-answer-${currentQuestion.id}`}
                data-testid="play-written-answer-input"
                rows={3}
                value={val?.type === 'text' ? val.textAnswer : ''}
                onChange={(e) => {
                  const nextText = e.target.value;
                  if (activePolicy.aiAntiCheatEnabled) {
                    const now = Date.now();
                    const prev = lastWrittenInputRef.current[currentQuestion.id] || {
                      len: 0,
                      ts: now,
                    };
                    const nativeEvent = e.nativeEvent as Event | undefined;
                    if (nativeEvent && nativeEvent.isTrusted === false) {
                      recordViolation('synthetic_input', 'ai', 'إدخال آلي غير موثوق داخل خانة الإجابة');
                    } else if (detectBulkTextInsertion(prev.len, nextText.length, now - prev.ts)) {
                      recordViolation(
                        'rapid_paste_burst',
                        'ai',
                        `تم إدخال ${nextText.length - prev.len} حرف دفعة واحدة`
                      );
                    }
                    lastWrittenInputRef.current[currentQuestion.id] = { len: nextText.length, ts: now };
                  }
                  updateAnswer(currentQuestion.id, {
                    type: 'text',
                    textAnswer: nextText,
                  });
                }}
                onPaste={(e) => {
                  if (isAnyAntiCheatEnabled(activePolicy)) {
                    e.preventDefault();
                    recordViolation('paste_attempt', activePolicy.aiAntiCheatEnabled ? 'ai' : 'general', 'تم حظر اللصق في خانة الإجابة الكتابية');
                  }
                }}
                placeholder={currentQuestion.textPlaceholder || 'اكتب الإجابة بوضوح...'}
                className="w-full px-4 py-3 text-sm sm:text-base bg-[#FCF9F2]/70 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#1E3A8A] select-text"
              />
            </div>
          )}

          {/* Navigation Controls */}
          <div className="flex items-center justify-between gap-3 pt-4 border-t border-slate-200 dark:border-slate-800">
            <button
              type="button"
              disabled={currentIdx === 0}
              onClick={() => setCurrentIdx((i) => Math.max(0, i - 1))}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
            >
              <ChevronRight className="w-4 h-4" aria-hidden="true" />
              <span>السابق</span>
            </button>

            <span className="hidden sm:inline-flex items-center gap-1 text-[11px] text-slate-400">
              <Save className="w-3.5 h-3.5" aria-hidden="true" />
              حفظ تلقائي فعّال
            </span>

            {currentIdx < questions.length - 1 ? (
              <button
                type="button"
                onClick={() => setCurrentIdx((i) => Math.min(questions.length - 1, i + 1))}
                className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-gradient-to-l from-[#0E2A47] to-[#1E3A8A] text-white text-xs font-bold cursor-pointer"
              >
                <span>التالي</span>
                <ChevronLeft className="w-4 h-4" aria-hidden="true" />
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmOpen(true)}
                className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-gradient-to-l from-[#C99B3B] to-[#D9AE4E] text-[#0E2A47] text-xs font-bold shadow-sm cursor-pointer"
              >
                <Send className="w-4 h-4" aria-hidden="true" />
                <span>مراجعة وتسليم</span>
              </button>
            )}
          </div>
        </article>

        {/* Confirm Submission Modal */}
        {confirmOpen && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/65"
            role="dialog"
            aria-modal="true"
          >
            <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-amber-200 dark:border-slate-700 rounded-2xl p-6 space-y-4 shadow-2xl">
              <div className="flex items-start gap-3">
                {unansweredCount > 0 ? (
                  <AlertTriangle className="w-6 h-6 text-amber-500 shrink-0 mt-0.5" aria-hidden="true" />
                ) : (
                  <CheckCircle2 className="w-6 h-6 text-emerald-600 shrink-0 mt-0.5" aria-hidden="true" />
                )}
                <div className="space-y-1">
                  <h3 className="text-base font-bold text-[#0E2A47] dark:text-slate-100">
                    تأكيد تسليم المسابقة
                  </h3>
                  <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                    {unansweredCount > 0
                      ? `تنبيه: يوجد ${unansweredCount} سؤال لم تُجب عليه بعد من أصل ${questions.length}. هل أنت متأكد من رغبتك في التسليم الآن؟`
                      : `رائع! أجبت على جميع الأسئلة (${questions.length} سؤال). بعد التسليم لن يمكنك تعديل هذه المحاولة.`}
                  </p>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setConfirmOpen(false)}
                  className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
                >
                  العودة للأسئلة
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={handleSubmitConfirmed}
                  className="px-5 py-2 rounded-xl bg-gradient-to-l from-[#0E2A47] to-[#1E3A8A] text-white text-xs font-bold cursor-pointer disabled:opacity-60"
                >
                  {submitting ? 'جاري التصحيح...' : 'تأكيد التسليم'}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  // ---- STAGE: INTRO ----
  const isArchived = competition.status === 'archived';
  const latestCompleted = pastAttempts.find((a) => a.status !== 'in_progress');
  return (
    <div className="max-w-3xl mx-auto space-y-6">
      <button
        type="button"
        onClick={onBackToHub}
        className="inline-flex items-center gap-1.5 text-xs font-bold text-[#0E2A47] dark:text-amber-200 hover:underline cursor-pointer"
      >
        <ArrowRight className="w-4 h-4" aria-hidden="true" />
        <span>العودة إلى المسابقات</span>
      </button>

      <div className="bg-white dark:bg-slate-900 border border-amber-200/80 dark:border-slate-800 rounded-2xl overflow-hidden shadow-sm">
        {competition.coverImageUrl && (
          <div className="aspect-[16/9] w-full bg-slate-200 dark:bg-slate-800 overflow-hidden border-b border-amber-200/70 dark:border-slate-800">
            <img
              src={competition.coverImageUrl}
              alt={competition.title}
              data-testid="competition-play-cover-img"
              className="w-full h-full object-cover"
            />
          </div>
        )}
        <div className="p-6 sm:p-8 space-y-6">
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2 text-xs font-bold">
              <span className="px-2.5 py-1 rounded-lg bg-[#0E2A47] text-[#F2D17B]">
                {competition.seriesTitle}
              </span>
              <span className="px-2.5 py-1 rounded-lg bg-amber-100 dark:bg-amber-950/40 text-[#8B6514] dark:text-[#F2D17B]">
                الجزء {competition.partNumber}
              </span>
              {isArchived && (
                <span className="px-2.5 py-1 rounded-lg bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                  مسابقة مؤرشفة
                </span>
              )}
            </div>
            {isAdmin && (
              <button
                type="button"
                onClick={handleCopyCurrentLink}
                data-testid="play-copy-link-btn"
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-bold transition-colors cursor-pointer ${
                  linkCopied
                    ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-300 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300'
                    : 'bg-[#FCF9F2] dark:bg-slate-950 border-amber-200 dark:border-slate-700 text-[#0E2A47] dark:text-[#F2D17B] hover:border-[#C99B3B]'
                }`}
              >
                {linkCopied ? (
                  <>
                    <Check className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>تم نسخ الرابط</span>
                  </>
                ) : (
                  <>
                    <Link2 className="w-3.5 h-3.5" aria-hidden="true" />
                    <span dir="ltr" className="font-mono text-[11px]">
                      #competition/{competition.slug}
                    </span>
                  </>
                )}
              </button>
            )}
          </div>
          <h1 className="text-2xl font-bold text-[#0E2A47] dark:text-slate-100">
            {competition.title}
          </h1>
          {competition.description && (
            <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
              {competition.description}
            </p>
          )}
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div className="rounded-xl bg-[#FCF9F2] dark:bg-slate-950 border border-amber-200/70 dark:border-slate-800 p-3.5">
            <FileQuestion className="w-4 h-4 text-[#C99B3B] mb-1" aria-hidden="true" />
            <div className="text-xs text-slate-500">عدد الأسئلة</div>
            <div className="text-lg font-mono font-bold text-[#0E2A47] dark:text-slate-100">
              {competition.questionCount}
            </div>
          </div>
          <div className="rounded-xl bg-[#FCF9F2] dark:bg-slate-950 border border-amber-200/70 dark:border-slate-800 p-3.5">
            <Award className="w-4 h-4 text-[#C99B3B] mb-1" aria-hidden="true" />
            <div className="text-xs text-slate-500">إجمالي الدرجات</div>
            <div className="text-lg font-mono font-bold text-[#0E2A47] dark:text-slate-100">
              {competition.totalPoints}
            </div>
          </div>
          <div className="rounded-xl bg-[#FCF9F2] dark:bg-slate-950 border border-amber-200/70 dark:border-slate-800 p-3.5">
            <Clock className="w-4 h-4 text-[#1E3A8A] dark:text-blue-400 mb-1" aria-hidden="true" />
            <div className="text-xs text-slate-500">الوقت المحدد</div>
            <div className="text-sm font-bold text-[#0E2A47] dark:text-slate-100 mt-0.5">
              {competition.timerMinutes ? `${competition.timerMinutes} دقيقة` : 'مفتوح'}
            </div>
          </div>
          <div className="rounded-xl bg-[#FCF9F2] dark:bg-slate-950 border border-amber-200/70 dark:border-slate-800 p-3.5">
            <Trophy className="w-4 h-4 text-[#C99B3B] mb-1" aria-hidden="true" />
            <div className="text-xs text-slate-500">المحاولات المتاحة</div>
            <div className="text-lg font-mono font-bold text-[#0E2A47] dark:text-slate-100">
              {competition.maxAttempts}
            </div>
          </div>
        </div>

        <div className="rounded-xl bg-amber-50/70 dark:bg-slate-950 border border-amber-200/70 dark:border-slate-800 p-4 space-y-1.5 text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
          <div className="font-bold text-[#0E2A47] dark:text-amber-200">تعليمات المسابقة:</div>
          <ul className="list-disc list-inside space-y-1">
            <li>تُحفظ إجاباتك تلقائياً أثناء الحل، ويمكنك التنقل بين الأسئلة بحرية قبل التسليم.</li>
            <li>يظهر تقييمك بالنجوم من 5 بعد التسليم بناءً على نسبتك الدقيقة بدون تقريب.</li>
            <li>تأكد من مراجعة جميع الأسئلة قبل الضغط على «تأكيد التسليم».</li>
          </ul>
        </div>

        {(competition.antiCheatEnabled || competition.aiAntiCheatEnabled) && (
          <div
            data-testid="intro-anticheat-notice"
            className="rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-300 dark:border-rose-800 p-4 space-y-1.5 text-xs text-rose-900 dark:text-rose-200 leading-relaxed"
          >
            <div className="font-bold flex items-center gap-1.5 text-rose-800 dark:text-rose-300">
              <ShieldCheck className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>نظام حماية ومنع الغش مفعّل لهذه المسابقة:</span>
            </div>
            <ul className="list-disc list-inside space-y-1">
              {competition.antiCheatEnabled && (
                <li>
                  <strong>منع الغش العام:</strong> مغادرة الصفحة أو تبديل التبويب أو إغلاق المتصفح سيؤدي إلى إغلاق المسابقة تلقائياً (الحد الأقصى للمخالفات: {competition.antiCheatMaxViolations || 1}). كما تم تعطيل النسخ واللصق والقائمة اليمنى.
                </li>
              )}
              {competition.aiAntiCheatEnabled && (
                <li>
                  <strong>منع الغش الذكي (AI / البحث):</strong> يتم رصد وحظر محاولات البحث أو فتح نافذة مقسمة أو اللصق السريع أو إضافات الذكاء الاصطناعي داخل المتصفح وتسجيل درجة الاشتباه لدى المسؤول.
                </li>
              )}
            </ul>
          </div>
        )}

        {pastAttempts.some((a) => a.antiCheatLocked) && (
          <div
            data-testid="intro-locked-warning"
            className="rounded-xl bg-rose-100 dark:bg-rose-950/70 border-2 border-rose-400 dark:border-rose-700 p-4 text-xs font-bold text-rose-800 dark:text-rose-200 flex items-start gap-2"
          >
            <Lock className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
            <span>
              {pastAttempts.find((a) => a.antiCheatLocked)?.antiCheatLockReason ||
                'تم إغلاق محاولتك في هذه المسابقة بسبب مخالفة نظام منع الغش. يرجى التواصل مع مسؤول المسابقات لفك القفل.'}
            </span>
          </div>
        )}

        {error && (
          <div role="alert" className="p-3 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs font-bold text-red-700 dark:text-red-300">
            {error}
          </div>
        )}

        {user ? (
          <div className="space-y-4">
            {!isArchived && competition.userCanStart && (
              <button
                type="button"
                onClick={handleStartQuiz}
                data-testid="start-competition-btn"
                className="w-full inline-flex items-center justify-center gap-2 py-3.5 px-5 rounded-xl bg-gradient-to-l from-[#0E2A47] to-[#1E3A8A] hover:brightness-110 text-white text-sm font-bold shadow-md cursor-pointer"
              >
                <Play className="w-4 h-4 fill-current" aria-hidden="true" />
                <span>
                  {competition.userHasInProgress ? 'استكمال المحاولة الجارية' : 'ابدأ المسابقة الآن'}
                </span>
              </button>
            )}

            {latestCompleted && (
              <div className="p-4 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="space-y-1">
                  <div className="text-xs font-bold text-emerald-800 dark:text-emerald-300">
                    نتيجتك السابقة: {latestCompleted.score} / {latestCompleted.totalPoints} (
                    {formatPercentDisplay(latestCompleted.exactPercentage, latestCompleted.percentage)})
                  </div>
                  <StarRating stars={latestCompleted.stars} size="sm" showLabel />
                </div>
                <button
                  type="button"
                  onClick={() => handleViewPastAttempt(latestCompleted.id)}
                  className="px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold cursor-pointer whitespace-nowrap"
                >
                  عرض النتيجة والتفاصيل
                </button>
              </div>
            )}
          </div>
        ) : (
          <div className="pt-2 space-y-3">
            <div className="rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 p-3.5 text-center text-xs font-bold text-[#8B6514] dark:text-[#F2D17B] leading-relaxed">
              لا يمكنك الإجابة على المسابقة بدون حساب — سجّل دخولك أو أنشئ حساب مشارك جديد أولاً لحفظ نتيجتك وتقييمك
            </div>
            <CompetitionsAuthCard
              adminConfigured={adminConfigured}
              onAuthenticated={onAuthenticated}
            />
          </div>
        )}
        </div>
      </div>
    </div>
  );
};
