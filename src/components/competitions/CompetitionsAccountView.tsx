import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Award,
  Check,
  CheckCircle2,
  Clock,
  Eye,
  FileQuestion,
  History,
  KeyRound,
  Link2,
  Phone,
  PlayCircle,
  RefreshCw,
  Sparkles,
  Trophy,
  User,
  X,
} from 'lucide-react';
import type {
  CompetitionAttempt,
  CompetitionUserPublic,
  PublicCompetitionSummary,
} from '../../types/competitions';
import { competitionsApi, type MyAttemptSummary } from '../../utils/competitionsApi';
import {
  ATTEMPT_STATUS_LABELS,
  buildCompetitionShareUrl,
  copyTextToClipboard,
  formatArabicDateTime,
  formatCompetitionDuration,
  formatPercentDisplay,
  formatPointsArabic,
} from '../../utils/competitionsShared';
import { CompetitionsAuthCard } from './CompetitionsAuthCard';
import { StarRating } from './StarRating';

interface CompetitionsAccountViewProps {
  user: CompetitionUserPublic | null;
  refreshTick?: number;
  adminConfigured: boolean;
  onAuthenticated: (user: CompetitionUserPublic) => void;
  onOpenCompetition: (slug: string) => void;
  onBackToHub: () => void;
}

export const CompetitionsAccountView: React.FC<CompetitionsAccountViewProps> = ({
  user,
  refreshTick = 0,
  adminConfigured,
  onAuthenticated,
  onOpenCompetition,
  onBackToHub,
}) => {
  const [attempts, setAttempts] = useState<MyAttemptSummary[]>([]);
  const [publishedCompetitions, setPublishedCompetitions] = useState<PublicCompetitionSummary[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [selectedDetail, setSelectedDetail] = useState<{
    attempt: CompetitionAttempt;
    showCorrectAnswersAfterSubmit: boolean;
  } | null>(null);

  // Change password form
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [pwStatus, setPwStatus] = useState<{ tone: 'ok' | 'err'; text: string } | null>(null);
  const [pwSubmitting, setPwSubmitting] = useState(false);

  const loadAccountData = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    setLoadError('');
    try {
      const [attemptsRes, publicRes] = await Promise.all([
        competitionsApi.getMyAttempts(),
        competitionsApi.getPublicList(),
      ]);
      setAttempts(attemptsRes.attempts);
      const flatPublished = publicRes.series.flatMap((s) =>
        s.competitions.filter((c) => c.status === 'published')
      );
      setPublishedCompetitions(flatPublished);
    } catch (err) {
      setLoadError(
        err instanceof Error ? err.message : 'تعذر تحميل بيانات الحساب والمسابقات حالياً.'
      );
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    loadAccountData();
  }, [loadAccountData, refreshTick]);

  // Strictly published competitions that this participant has NOT started or completed yet.
  // Backend /public already hides draft & unpublished competitions from participants.
  const attemptedCompetitionIds = useMemo(
    () => new Set(attempts.map((a) => a.competitionId)),
    [attempts]
  );

  const availableUnattempted = useMemo(
    () =>
      publishedCompetitions.filter(
        (c) =>
          c.status === 'published' &&
          !attemptedCompetitionIds.has(c.id) &&
          c.userStatus === 'not_started'
      ),
    [publishedCompetitions, attemptedCompetitionIds]
  );

  const completedAttempts = useMemo(
    () => attempts.filter((a) => a.status !== 'in_progress'),
    [attempts]
  );

  const averagePct = useMemo(() => {
    if (completedAttempts.length === 0) return null;
    const sum = completedAttempts.reduce(
      (acc, a) => acc + (typeof a.exactPercentage === 'number' ? a.exactPercentage : a.percentage),
      0
    );
    return sum / completedAttempts.length;
  }, [completedAttempts]);

  const publishedSlugMap = useMemo(() => {
    const map = new Map<string, PublicCompetitionSummary>();
    for (const c of publishedCompetitions) {
      map.set(c.id, c);
    }
    return map;
  }, [publishedCompetitions]);

  const handleCopyLink = async (key: string, slug: string) => {
    const ok = await copyTextToClipboard(buildCompetitionShareUrl(slug));
    if (ok) {
      setCopiedKey(key);
      window.setTimeout(() => {
        setCopiedKey((curr) => (curr === key ? null : curr));
      }, 2000);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (pwSubmitting) return;
    setPwStatus(null);
    setPwSubmitting(true);
    try {
      await competitionsApi.changePassword({
        currentPassword,
        newPassword,
        confirmPassword,
      });
      setPwStatus({ tone: 'ok', text: 'تم تحديث كلمة المرور بنجاح.' });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
    } catch (err) {
      setPwStatus({
        tone: 'err',
        text: err instanceof Error ? err.message : 'تعذر تغيير كلمة المرور.',
      });
    } finally {
      setPwSubmitting(false);
    }
  };

  const openDetail = async (id: string) => {
    try {
      const res = await competitionsApi.getAttemptDetail(id);
      setSelectedDetail({
        attempt: res.attempt,
        showCorrectAnswersAfterSubmit: res.showCorrectAnswersAfterSubmit,
      });
    } catch {
      // ignore
    }
  };

  if (!user) {
    return (
      <div className="space-y-4">
        <div className="text-center space-y-1">
          <h1 className="text-xl font-bold text-[#0E2A47] dark:text-slate-100">
            حسابي وسجل المسابقات
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            سجّل دخولك أو أنشئ حساباً جديداً لعرض اسمك والمسابقات التي شاركت فيها ونتائجك والمسابقات المتاحة
          </p>
        </div>
        <CompetitionsAuthCard
          adminConfigured={adminConfigured}
          onAuthenticated={onAuthenticated}
        />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Profile Card */}
      <section className="bg-white dark:bg-slate-900 border border-amber-200/80 dark:border-slate-800 rounded-2xl p-6 shadow-sm space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-4 min-w-0">
            <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-[#0E2A47] to-[#1E3A8A] text-[#F2D17B] flex items-center justify-center shrink-0">
              <User className="w-7 h-7" aria-hidden="true" />
            </div>
            <div className="min-w-0 space-y-1">
              <div className="text-[11px] font-bold text-[#8B6514] dark:text-[#F2D17B]">
                أهلاً بك في حسابك
              </div>
              <h1
                data-testid="account-user-fullname"
                className="text-xl font-bold text-[#0E2A47] dark:text-slate-100 truncate"
              >
                {user.fullName}
              </h1>
              <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600 dark:text-slate-400">
                {user.rawPhone && (
                  <span className="inline-flex items-center gap-1 font-mono" dir="ltr">
                    <Phone className="w-3.5 h-3.5 text-[#C99B3B]" aria-hidden="true" />
                    {user.rawPhone}
                  </span>
                )}
                <span className="px-2 py-0.5 rounded-md bg-amber-100 dark:bg-amber-950/50 text-[#8B6514] dark:text-[#F2D17B] font-bold">
                  {user.role === 'admin'
                    ? user.isPrimaryAdmin
                      ? 'الأدمن الرئيسي'
                      : 'مسؤول مسابقات'
                    : 'مشارك'}
                </span>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={loadAccountData}
              disabled={loading}
              className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-amber-200 dark:border-slate-700 bg-[#FCF9F2] dark:bg-slate-950 text-[#0E2A47] dark:text-slate-100 text-xs font-bold cursor-pointer hover:border-[#C99B3B] disabled:opacity-60 whitespace-nowrap"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
              <span>تحديث</span>
            </button>
            <button
              type="button"
              onClick={onBackToHub}
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-gradient-to-l from-[#C99B3B] to-[#D9AE4E] text-[#0E2A47] text-xs font-bold cursor-pointer whitespace-nowrap"
            >
              <Trophy className="w-4 h-4" aria-hidden="true" />
              <span>تصفّح المسابقات</span>
            </button>
          </div>
        </div>

        {/* Account Summary KPIs */}
        <div className="grid grid-cols-3 gap-3 pt-1">
          <div className="rounded-xl bg-[#FCF9F2] dark:bg-slate-950 border border-amber-200/70 dark:border-slate-800 p-3 text-center">
            <div
              data-testid="account-participated-count"
              className="text-xl font-mono font-bold text-[#0E2A47] dark:text-amber-100"
            >
              {attemptedCompetitionIds.size}
            </div>
            <div className="text-[11px] font-semibold text-slate-600 dark:text-slate-400">
              مسابقة شاركت فيها
            </div>
          </div>
          <div className="rounded-xl bg-[#FCF9F2] dark:bg-slate-950 border border-amber-200/70 dark:border-slate-800 p-3 text-center">
            <div
              data-testid="account-available-count"
              className="text-xl font-mono font-bold text-[#1E3A8A] dark:text-[#F2D17B]"
            >
              {availableUnattempted.length}
            </div>
            <div className="text-[11px] font-semibold text-slate-600 dark:text-slate-400">
              متاحة ولم تشارك فيها
            </div>
          </div>
          <div className="rounded-xl bg-[#FCF9F2] dark:bg-slate-950 border border-amber-200/70 dark:border-slate-800 p-3 text-center">
            <div className="text-xl font-mono font-bold text-emerald-700 dark:text-emerald-400">
              {averagePct === null ? '—' : formatPercentDisplay(averagePct, Math.round(averagePct))}
            </div>
            <div className="text-[11px] font-semibold text-slate-600 dark:text-slate-400">
              متوسط نتائجك
            </div>
          </div>
        </div>
      </section>

      {loadError && (
        <div
          role="alert"
          className="p-3.5 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs font-bold text-red-700 dark:text-red-300"
        >
          {loadError}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 space-y-6">
          {/* Available Published Competitions Not Yet Participated In */}
          <section
            data-testid="account-available-section"
            className="bg-white dark:bg-slate-900 border border-amber-200/80 dark:border-slate-800 rounded-2xl p-5 sm:p-6 space-y-4 shadow-sm"
          >
            <div className="flex items-center justify-between gap-2">
              <h2 className="flex items-center gap-2 text-base font-bold text-[#0E2A47] dark:text-slate-100">
                <Sparkles className="w-5 h-5 text-[#C99B3B]" aria-hidden="true" />
                <span>المسابقات المتاحة الآن (لم تشارك فيها بعد)</span>
              </h2>
              <span className="text-xs font-mono font-bold text-[#1E3A8A] dark:text-[#F2D17B] shrink-0">
                {availableUnattempted.length} متاحة
              </span>
            </div>

            {loading ? (
              <p className="py-6 text-center text-xs text-slate-500">
                جاري تحميل المسابقات المتاحة...
              </p>
            ) : availableUnattempted.length === 0 ? (
              <div className="py-8 text-center space-y-1.5 border border-dashed border-amber-200 dark:border-slate-800 rounded-xl px-4">
                <CheckCircle2 className="w-7 h-7 text-emerald-500 mx-auto" aria-hidden="true" />
                <p className="text-xs font-bold text-[#0E2A47] dark:text-slate-200">
                  {publishedCompetitions.length === 0
                    ? 'لا توجد مسابقات منشورة حالياً'
                    : 'أحسنت! شاركت في جميع المسابقات المنشورة حالياً'}
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  تظهر هنا تلقائياً أي مسابقة جديدة يقوم المسؤول بنشرها.
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {availableUnattempted.map((comp) => {
                  const key = `avail-${comp.id}`;
                  const copied = copiedKey === key;
                  return (
                    <div
                      key={comp.id}
                      data-testid={`account-available-comp-${comp.slug}`}
                      className="p-4 rounded-xl bg-[#FCF9F2]/75 dark:bg-slate-950 border border-amber-200/80 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    >
                      <div className="space-y-1.5 min-w-0">
                        <div className="flex flex-wrap items-center gap-2 text-[11px] font-bold">
                          <span className="text-[#1E3A8A] dark:text-[#F2D17B]">
                            {comp.seriesTitle} · الجزء {comp.partNumber}
                          </span>
                          <span className="px-2 py-0.5 rounded bg-emerald-100 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-300">
                            منشورة الآن
                          </span>
                        </div>
                        <h3 className="text-sm font-bold text-[#0E2A47] dark:text-slate-100 truncate">
                          {comp.title}
                        </h3>
                        <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-600 dark:text-slate-400">
                          <span className="inline-flex items-center gap-1">
                            <FileQuestion className="w-3.5 h-3.5 text-[#C99B3B]" aria-hidden="true" />
                            <span className="font-mono font-bold">{comp.questionCount}</span> سؤال
                          </span>
                          <span className="inline-flex items-center gap-1">
                            <Award className="w-3.5 h-3.5 text-[#C99B3B]" aria-hidden="true" />
                            {formatPointsArabic(comp.totalPoints)}
                          </span>
                          {comp.timerMinutes && (
                            <span className="inline-flex items-center gap-1">
                              <Clock className="w-3.5 h-3.5 text-[#1E3A8A] dark:text-blue-400" aria-hidden="true" />
                              {comp.timerMinutes} دقيقة
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleCopyLink(key, comp.slug)}
                          title={`نسخ رابط المسابقة (#competition/${comp.slug})`}
                          aria-label={`نسخ رابط ${comp.title}`}
                          data-testid={`account-copy-link-${comp.slug}`}
                          className={`inline-flex items-center justify-center gap-1 px-2.5 py-2 rounded-lg border text-xs font-bold transition-colors cursor-pointer ${
                            copied
                              ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-300 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300'
                              : 'bg-white dark:bg-slate-900 border-amber-200 dark:border-slate-700 text-[#0E2A47] dark:text-[#F2D17B] hover:border-[#C99B3B]'
                          }`}
                        >
                          {copied ? (
                            <Check className="w-3.5 h-3.5" aria-hidden="true" />
                          ) : (
                            <Link2 className="w-3.5 h-3.5" aria-hidden="true" />
                          )}
                          <span className="hidden sm:inline">{copied ? 'تم النسخ' : 'نسخ'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => onOpenCompetition(comp.slug)}
                          data-testid={`account-start-comp-${comp.slug}`}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-gradient-to-l from-[#0E2A47] to-[#1E3A8A] text-white text-xs font-bold cursor-pointer hover:brightness-110 whitespace-nowrap"
                        >
                          <PlayCircle className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>ابدأ الآن</span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Participated Competitions & Results */}
          <section
            data-testid="account-attempts-section"
            className="bg-white dark:bg-slate-900 border border-amber-200/80 dark:border-slate-800 rounded-2xl p-5 sm:p-6 space-y-4 shadow-sm"
          >
            <div className="flex items-center justify-between gap-2">
              <h2 className="flex items-center gap-2 text-base font-bold text-[#0E2A47] dark:text-slate-100">
                <History className="w-5 h-5 text-[#C99B3B]" aria-hidden="true" />
                <span>المسابقات التي شاركت فيها ونتائجي</span>
              </h2>
              <span className="text-xs font-mono font-bold text-slate-500 shrink-0">
                {attempts.length} محاولة
              </span>
            </div>

            {loading ? (
              <p className="py-8 text-center text-xs text-slate-500">جاري تحميل السجل...</p>
            ) : attempts.length === 0 ? (
              <div className="py-10 text-center space-y-2 border border-dashed border-amber-200 dark:border-slate-800 rounded-xl">
                <Trophy className="w-8 h-8 text-slate-300 dark:text-slate-700 mx-auto" aria-hidden="true" />
                <p className="text-xs font-semibold text-slate-500">
                  لم تقم بحل أي مسابقة بعد. اختر مسابقة من القائمة أعلاه لتظهر نتائجك وتقييماتك هنا.
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {attempts.map((a) => {
                  const key = `att-${a.id}`;
                  const copied = copiedKey === key;
                  const pubInfo = publishedSlugMap.get(a.competitionId);
                  const canRetake =
                    a.status !== 'in_progress' && Boolean(pubInfo?.userCanStart);
                  return (
                    <div
                      key={a.id}
                      data-testid={`my-attempt-${a.id}`}
                      className="p-4 rounded-xl bg-[#FCF9F2]/70 dark:bg-slate-950 border border-amber-200/70 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    >
                      <div className="space-y-1.5 min-w-0">
                        <div className="text-[11px] font-semibold text-slate-500">
                          {a.seriesTitle} · {ATTEMPT_STATUS_LABELS[a.status]}
                          {a.source === 'google_forms' ? ' (مستوردة)' : ''}
                        </div>
                        <h3 className="text-sm font-bold text-[#0E2A47] dark:text-slate-100 truncate">
                          {a.competitionTitle}
                        </h3>
                        <div className="flex flex-wrap items-center gap-3 text-xs">
                          <span className="font-mono font-bold text-[#0E2A47] dark:text-amber-200">
                            {a.score} / {a.totalPoints} ({formatPercentDisplay(a.exactPercentage, a.percentage)})
                          </span>
                          {a.status !== 'in_progress' && (
                            <StarRating stars={a.stars ?? 1} size="xs" />
                          )}
                          <span className="text-[11px] text-slate-500">
                            {formatArabicDateTime(a.submittedAt || a.startedAt)}
                          </span>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        {a.competitionSlug && (
                          <button
                            type="button"
                            onClick={() => handleCopyLink(key, a.competitionSlug)}
                            title={`نسخ رابط المسابقة (#competition/${a.competitionSlug})`}
                            aria-label={`نسخ رابط ${a.competitionTitle}`}
                            className={`inline-flex items-center justify-center p-2 rounded-lg border text-xs font-bold transition-colors cursor-pointer ${
                              copied
                                ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-300 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300'
                                : 'bg-white dark:bg-slate-900 border-amber-200 dark:border-slate-700 text-[#0E2A47] dark:text-[#F2D17B] hover:border-[#C99B3B]'
                            }`}
                          >
                            {copied ? (
                              <Check className="w-3.5 h-3.5" aria-hidden="true" />
                            ) : (
                              <Link2 className="w-3.5 h-3.5" aria-hidden="true" />
                            )}
                          </button>
                        )}
                        {a.status === 'in_progress' && a.competitionSlug ? (
                          <button
                            type="button"
                            onClick={() => onOpenCompetition(a.competitionSlug)}
                            className="px-3.5 py-2 rounded-lg bg-[#C99B3B] text-[#0E2A47] text-xs font-bold cursor-pointer"
                          >
                            استكمال
                          </button>
                        ) : (
                          <>
                            <button
                              type="button"
                              onClick={() => openDetail(a.id)}
                              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#0E2A47] text-white text-xs font-bold cursor-pointer"
                            >
                              <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>التفاصيل</span>
                            </button>
                            {canRetake && a.competitionSlug && (
                              <button
                                type="button"
                                onClick={() => onOpenCompetition(a.competitionSlug)}
                                className="px-3 py-2 rounded-lg bg-amber-100 dark:bg-amber-950/50 text-[#8B6514] dark:text-[#F2D17B] text-xs font-bold cursor-pointer"
                              >
                                محاولة أخرى
                              </button>
                            )}
                          </>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>

        {/* Change Password */}
        <section className="bg-white dark:bg-slate-900 border border-amber-200/80 dark:border-slate-800 rounded-2xl p-5 sm:p-6 space-y-4 shadow-sm h-fit">
          <h2 className="flex items-center gap-2 text-base font-bold text-[#0E2A47] dark:text-slate-100">
            <KeyRound className="w-5 h-5 text-[#C99B3B]" aria-hidden="true" />
            <span>تغيير كلمة المرور</span>
          </h2>

          <form onSubmit={handleChangePassword} className="space-y-3">
            <div>
              <label htmlFor="acc-cur-pw" className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                كلمة المرور الحالية
              </label>
              <input
                id="acc-cur-pw"
                type="password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                required
                className="w-full px-3 py-2 text-sm bg-[#FCF9F2]/60 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#1E3A8A]"
              />
            </div>
            <div>
              <label htmlFor="acc-new-pw" className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                كلمة المرور الجديدة
              </label>
              <input
                id="acc-new-pw"
                type="password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                required
                className="w-full px-3 py-2 text-sm bg-[#FCF9F2]/60 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#1E3A8A]"
              />
            </div>
            <div>
              <label htmlFor="acc-confirm-pw" className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                تأكيد كلمة المرور الجديدة
              </label>
              <input
                id="acc-confirm-pw"
                type="password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                required
                className="w-full px-3 py-2 text-sm bg-[#FCF9F2]/60 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#1E3A8A]"
              />
            </div>

            {pwStatus && (
              <p
                role="alert"
                className={`p-2.5 rounded-xl text-xs font-bold flex items-center gap-1.5 ${
                  pwStatus.tone === 'ok'
                    ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300'
                    : 'bg-red-50 text-red-700 dark:bg-red-950/40 dark:text-red-300'
                }`}
              >
                {pwStatus.tone === 'ok' && <CheckCircle2 className="w-4 h-4 shrink-0" />}
                {pwStatus.text}
              </p>
            )}

            <button
              type="submit"
              disabled={pwSubmitting}
              className="w-full py-2.5 rounded-xl bg-gradient-to-l from-[#0E2A47] to-[#1E3A8A] text-white text-xs font-bold cursor-pointer disabled:opacity-60"
            >
              {pwSubmitting ? 'جاري التحديث...' : 'حفظ كلمة المرور الجديدة'}
            </button>
          </form>
        </section>
      </div>

      {/* Attempt Detail Modal */}
      {selectedDetail && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/65"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-2xl bg-white dark:bg-slate-900 border border-amber-200 dark:border-slate-700 rounded-2xl shadow-2xl max-h-[88dvh] flex flex-col overflow-hidden">
            <div className="bg-gradient-to-l from-[#0E2A47] to-[#1E3A8A] text-white px-5 py-4 flex items-center justify-between gap-3 shrink-0">
              <div>
                <h3 className="text-sm font-bold">{selectedDetail.attempt.competitionTitle}</h3>
                <p className="text-[11px] text-blue-100">
                  {formatArabicDateTime(selectedDetail.attempt.submittedAt)} · المدة:{' '}
                  {formatCompetitionDuration(selectedDetail.attempt.durationSeconds)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedDetail(null)}
                aria-label="إغلاق"
                className="p-1.5 rounded-lg hover:bg-white/15 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-5 overflow-y-auto space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 p-4 rounded-xl bg-amber-50/70 dark:bg-slate-950 border border-amber-200/70 dark:border-slate-800">
                <div>
                  <div className="text-xs text-slate-500">الدرجة والنسبة</div>
                  <div className="text-lg font-mono font-bold text-[#0E2A47] dark:text-amber-100">
                    {selectedDetail.attempt.score} / {selectedDetail.attempt.totalPoints} (
                    {formatPercentDisplay(
                      selectedDetail.attempt.exactPercentage,
                      selectedDetail.attempt.percentage
                    )}
                    )
                  </div>
                </div>
                <StarRating stars={selectedDetail.attempt.stars ?? 1} size="md" showLabel />
              </div>

              {selectedDetail.attempt.answers.length > 0 && (
                <div className="space-y-2.5">
                  {selectedDetail.attempt.answers.map((ans, idx) => (
                    <div
                      key={ans.questionId + idx}
                      className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 space-y-1 text-xs"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <span className="font-bold text-[#0E2A47] dark:text-slate-100">
                          {idx + 1}. {ans.importedLabel || ans.snapshot.text}
                        </span>
                        {!ans.importedLabel && (
                          <span className="font-mono font-bold shrink-0">
                            {ans.earnedPoints}/{ans.maxPoints}
                          </span>
                        )}
                      </div>
                      {ans.importedLabel && (
                        <div className="text-slate-600 dark:text-slate-400">
                          الإجابة: {ans.importedResponse || '—'}
                        </div>
                      )}
                      {selectedDetail.showCorrectAnswersAfterSubmit && ans.snapshot.explanation && (
                        <div className="text-amber-800 dark:text-amber-300">
                          توضيح: {ans.snapshot.explanation}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
