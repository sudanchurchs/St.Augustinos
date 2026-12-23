import React, { useState } from 'react';
import {
  AlertCircle,
  Archive,
  Check,
  Copy,
  Edit3,
  ExternalLink,
  Eye,
  EyeOff,
  Link2,
  ListChecks,
  Plus,
  RefreshCw,
  Rocket,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import type {
  PublicCompetitionQuestion,
  PublishValidationIssue,
} from '../../../types/competitions';
import {
  competitionsApi,
  CompetitionsApiError,
  type AdminCompetitionItem,
  type AdminSeriesItem,
} from '../../../utils/competitionsApi';
import {
  buildCompetitionShareUrl,
  buildCompetitionSlug,
  COMPETITION_STATUS_LABELS,
  copyTextToClipboard,
  QUESTION_TYPE_LABELS,
} from '../../../utils/competitionsShared';
import { QuestionImageBlock } from '../QuestionImageBlock';
import { CompetitionCoverPicker } from './CompetitionCoverPicker';

interface AdminSeriesPartsTabProps {
  seriesList: AdminSeriesItem[];
  competitionsList: AdminCompetitionItem[];
  onRefresh: () => void;
  onEditQuestions: (competitionId: string) => void;
  onOpenPublicCompetition: (slug: string) => void;
}

const STATUS_BADGE_CLASSES = {
  draft: 'bg-amber-100 text-[#8B6514] dark:bg-amber-950/50 dark:text-[#F2D17B]',
  published: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300',
  unpublished: 'bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300',
  archived: 'bg-blue-100 text-blue-800 dark:bg-blue-950/50 dark:text-blue-300',
};

export const AdminSeriesPartsTab: React.FC<AdminSeriesPartsTabProps> = ({
  seriesList,
  competitionsList,
  onRefresh,
  onEditQuestions,
  onOpenPublicCompetition,
}) => {
  const [feedback, setFeedback] = useState<{
    tone: 'ok' | 'err';
    text: string;
    issues?: PublishValidationIssue[];
  } | null>(null);

  // Series modal
  const [seriesModal, setSeriesModal] = useState<{
    id?: string;
    title: string;
    description: string;
    sortOrder: number;
    status: 'active' | 'archived';
  } | null>(null);

  // Competition modal
  const [compModal, setCompModal] = useState<{
    id?: string;
    seriesId: string;
    title: string;
    description: string;
    partNumber: number;
    slug: string;
    slugManuallyEdited: boolean;
    coverImageUrl: string;
    maxAttempts: number;
    showCorrectAnswersAfterSubmit: boolean;
    timerMinutes: string;
    antiCheatEnabled: boolean;
    aiAntiCheatEnabled: boolean;
    antiCheatMaxViolations: number;
  } | null>(null);

  const [copiedCompId, setCopiedCompId] = useState<string | null>(null);

  const getSeriesTitle = (id: string) =>
    seriesList.find((s) => s.id === id)?.title || '';

  const getNextPartNumberForSeries = (seriesId: string) => {
    const inSeries = competitionsList.filter((c) => c.seriesId === seriesId);
    if (inSeries.length === 0) return 1;
    return Math.max(...inSeries.map((c) => c.partNumber || 0)) + 1;
  };

  const handleCopyCompetitionLink = async (compId: string, slug: string) => {
    const url = buildCompetitionShareUrl(slug);
    const ok = await copyTextToClipboard(url);
    if (ok) {
      setCopiedCompId(compId);
      setFeedback({ tone: 'ok', text: `تم نسخ رابط المسابقة: ${decodeURI(url)}` });
      window.setTimeout(() => {
        setCopiedCompId((curr) => (curr === compId ? null : curr));
      }, 2200);
    } else {
      setFeedback({ tone: 'err', text: 'تعذر نسخ الرابط تلقائياً — يمكنك نسخه من خانة الرابط.' });
    }
  };

  // Preview modal
  const [previewData, setPreviewData] = useState<{
    title: string;
    seriesTitle: string;
    description: string;
    totalPoints: number;
    questions: PublicCompetitionQuestion[];
  } | null>(null);

  const [filterSeriesId, setFilterSeriesId] = useState('all');

  const showError = (err: unknown) => {
    if (err instanceof CompetitionsApiError) {
      setFeedback({ tone: 'err', text: err.message, issues: err.issues });
    } else {
      setFeedback({
        tone: 'err',
        text: err instanceof Error ? err.message : 'حدث خطأ غير متوقع.',
      });
    }
  };

  const handleSaveSeries = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!seriesModal) return;
    setFeedback(null);
    try {
      if (seriesModal.id) {
        await competitionsApi.adminUpdateSeries(seriesModal.id, {
          title: seriesModal.title,
          description: seriesModal.description,
          sortOrder: seriesModal.sortOrder,
          status: seriesModal.status,
        });
        setFeedback({ tone: 'ok', text: 'تم تحديث السلسلة بنجاح.' });
      } else {
        await competitionsApi.adminCreateSeries({
          title: seriesModal.title,
          description: seriesModal.description,
          sortOrder: seriesModal.sortOrder,
        });
        setFeedback({ tone: 'ok', text: 'تم إنشاء السلسلة بنجاح.' });
      }
      setSeriesModal(null);
      onRefresh();
    } catch (err) {
      showError(err);
    }
  };

  const handleSaveComp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!compModal) return;
    setFeedback(null);
    const timerVal = compModal.timerMinutes.trim() ? Number(compModal.timerMinutes) : null;
    try {
      if (compModal.id) {
        await competitionsApi.adminUpdateCompetition(compModal.id, {
          seriesId: compModal.seriesId,
          title: compModal.title,
          description: compModal.description,
          partNumber: Number(compModal.partNumber) || 1,
          slug: compModal.slug.trim(),
          coverImageUrl: compModal.coverImageUrl,
          maxAttempts: Number(compModal.maxAttempts) || 1,
          showCorrectAnswersAfterSubmit: compModal.showCorrectAnswersAfterSubmit,
          timerMinutes: timerVal && timerVal > 0 ? timerVal : null,
          antiCheatEnabled: compModal.antiCheatEnabled,
          aiAntiCheatEnabled: compModal.aiAntiCheatEnabled,
          antiCheatMaxViolations: Math.max(1, Math.min(5, Number(compModal.antiCheatMaxViolations) || 1)),
        });
        setFeedback({ tone: 'ok', text: 'تم تحديث بيانات المسابقة.' });
      } else {
        const computedSlug =
          compModal.slug.trim() ||
          buildCompetitionSlug({
            seriesTitle: getSeriesTitle(compModal.seriesId),
            title: compModal.title,
            partNumber: Number(compModal.partNumber) || 1,
          });
        await competitionsApi.adminCreateCompetition({
          seriesId: compModal.seriesId,
          title: compModal.title,
          description: compModal.description,
          partNumber: Number(compModal.partNumber) || 1,
          slug: computedSlug,
          coverImageUrl: compModal.coverImageUrl || undefined,
          maxAttempts: Number(compModal.maxAttempts) || 1,
          showCorrectAnswersAfterSubmit: compModal.showCorrectAnswersAfterSubmit,
          timerMinutes: timerVal && timerVal > 0 ? timerVal : null,
          antiCheatEnabled: compModal.antiCheatEnabled,
          aiAntiCheatEnabled: compModal.aiAntiCheatEnabled,
          antiCheatMaxViolations: Math.max(1, Math.min(5, Number(compModal.antiCheatMaxViolations) || 1)),
        });
        setFeedback({ tone: 'ok', text: 'تم إنشاء المسابقة كمسودة بنجاح.' });
      }
      setCompModal(null);
      onRefresh();
    } catch (err) {
      showError(err);
    }
  };

  const runAction = async (fn: () => Promise<unknown>, okMsg: string) => {
    setFeedback(null);
    try {
      await fn();
      setFeedback({ tone: 'ok', text: okMsg });
      onRefresh();
    } catch (err) {
      showError(err);
    }
  };

  const handlePreview = async (id: string) => {
    setFeedback(null);
    try {
      const res = await competitionsApi.adminPreviewCompetition(id);
      setPreviewData({
        title: res.competition.title,
        seriesTitle: res.competition.seriesTitle,
        description: res.competition.description,
        totalPoints: res.competition.totalPoints,
        questions: res.questions,
      });
    } catch (err) {
      showError(err);
    }
  };

  const visibleCompetitions = competitionsList.filter(
    (c) => filterSeriesId === 'all' || c.seriesId === filterSeriesId
  );

  return (
    <div className="space-y-6">
      {feedback && (
        <div
          role="alert"
          data-testid="admin-series-feedback"
          className={`p-4 rounded-2xl border text-xs font-bold space-y-2 ${
            feedback.tone === 'ok'
              ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-900 text-emerald-800 dark:text-emerald-200'
              : 'bg-red-50 dark:bg-red-950/40 border-red-200 dark:border-red-900 text-red-800 dark:text-red-200'
          }`}
        >
          <div className="flex items-start justify-between gap-2">
            <span className="flex items-center gap-2">
              {feedback.tone === 'err' && <AlertCircle className="w-4 h-4 shrink-0" />}
              {feedback.text}
            </span>
            <button
              type="button"
              onClick={() => setFeedback(null)}
              className="p-0.5 opacity-70 hover:opacity-100 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          {feedback.issues && feedback.issues.length > 0 && (
            <ul className="list-disc list-inside space-y-1 font-semibold ps-2">
              {feedback.issues.map((issue, i) => (
                <li key={i}>{issue.message}</li>
              ))}
            </ul>
          )}
        </div>
      )}

      {/* SERIES SECTION */}
      <section className="bg-white dark:bg-slate-900 border border-amber-200/80 dark:border-slate-800 rounded-2xl p-5 space-y-4 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-[#0E2A47] dark:text-slate-100">
              السلاسل (مثل: إنجيل متى)
            </h2>
            <p className="text-xs text-slate-500">نظّم المسابقات داخل سلاسل وأجزاء واضحة</p>
          </div>
          <button
            type="button"
            onClick={() =>
              setSeriesModal({
                title: '',
                description: '',
                sortOrder: seriesList.length + 1,
                status: 'active',
              })
            }
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-gradient-to-l from-[#0E2A47] to-[#1E3A8A] text-white text-xs font-bold cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>سلسلة جديدة</span>
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
          {seriesList.map((s) => (
            <div
              key={s.id}
              className="p-4 rounded-xl bg-[#FCF9F2]/70 dark:bg-slate-950 border border-amber-200/70 dark:border-slate-800 flex flex-col justify-between gap-3"
            >
              <div className="space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-bold text-[#0E2A47] dark:text-slate-100">
                    {s.title}
                  </h3>
                  <span
                    className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                      s.status === 'active'
                        ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300'
                        : 'bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                    }`}
                  >
                    {s.status === 'active' ? 'نشطة' : 'مؤرشفة'}
                  </span>
                </div>
                {s.description && (
                  <p className="text-xs text-slate-500 line-clamp-2">{s.description}</p>
                )}
                <p className="text-[11px] font-mono text-slate-500">
                  {s.competitionCount} أجزاء
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() =>
                    setSeriesModal({
                      id: s.id,
                      title: s.title,
                      description: s.description,
                      sortOrder: s.sortOrder,
                      status: s.status,
                    })
                  }
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-[11px] font-bold cursor-pointer"
                >
                  <Edit3 className="w-3 h-3" /> تعديل
                </button>
                <button
                  type="button"
                  onClick={() =>
                    runAction(
                      () =>
                        competitionsApi.adminUpdateSeries(s.id, {
                          status: s.status === 'active' ? 'archived' : 'active',
                        }),
                      s.status === 'active' ? 'تمت أرشفة السلسلة.' : 'تم تفعيل السلسلة.'
                    )
                  }
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-amber-100 dark:bg-amber-950/40 text-[#8B6514] dark:text-[#F2D17B] text-[11px] font-bold cursor-pointer"
                >
                  <Archive className="w-3 h-3" />
                  {s.status === 'active' ? 'أرشفة' : 'تفعيل'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (s.competitionCount > 0) {
                      setFeedback({
                        tone: 'err',
                        text: 'لا يمكن حذف سلسلة تحتوي على أجزاء. احذف الأجزاء أو انقلها أولاً.',
                      });
                      return;
                    }
                    runAction(
                      () => competitionsApi.adminDeleteSeries(s.id),
                      'تم حذف السلسلة.'
                    );
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 text-[11px] font-bold cursor-pointer"
                >
                  <Trash2 className="w-3 h-3" /> حذف
                </button>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* COMPETITIONS / PARTS SECTION */}
      <section className="bg-white dark:bg-slate-900 border border-amber-200/80 dark:border-slate-800 rounded-2xl p-5 space-y-4 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <h2 className="text-base font-bold text-[#0E2A47] dark:text-slate-100">
              الأجزاء والمسابقات
            </h2>
            <select
              value={filterSeriesId}
              onChange={(e) => setFilterSeriesId(e.target.value)}
              className="px-3 py-1.5 text-xs bg-[#FCF9F2] dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg font-semibold"
            >
              <option value="all">كل السلاسل</option>
              {seriesList.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.title}
                </option>
              ))}
            </select>
          </div>

          <button
            type="button"
            disabled={seriesList.length === 0}
            data-testid="admin-new-competition-btn"
            onClick={() => {
              const initialSeriesId =
                filterSeriesId !== 'all' ? filterSeriesId : seriesList[0]?.id || '';
              const nextPart = getNextPartNumberForSeries(initialSeriesId);
              const initialSlug = buildCompetitionSlug({
                seriesTitle: getSeriesTitle(initialSeriesId),
                partNumber: nextPart,
              });
              setCompModal({
                seriesId: initialSeriesId,
                title: '',
                description: '',
                partNumber: nextPart,
                slug: initialSlug,
                slugManuallyEdited: false,
                coverImageUrl: '',
                maxAttempts: 1,
                showCorrectAnswersAfterSubmit: true,
                timerMinutes: '',
                antiCheatEnabled: false,
                aiAntiCheatEnabled: false,
                antiCheatMaxViolations: 1,
              });
            }}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-gradient-to-l from-[#C99B3B] to-[#D9AE4E] text-[#0E2A47] text-xs font-bold cursor-pointer disabled:opacity-50"
          >
            <Plus className="w-4 h-4" />
            <span>إضافة مسابقة / جزء (مسودة)</span>
          </button>
        </div>

        <div className="space-y-3">
          {visibleCompetitions.map((comp) => (
            <div
              key={comp.id}
              data-testid={`admin-comp-row-${comp.slug}`}
              className="p-4 rounded-xl bg-[#FCF9F2]/70 dark:bg-slate-950 border border-amber-200/70 dark:border-slate-800 space-y-3"
            >
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                <div className="flex items-start gap-3 min-w-0">
                  {comp.coverImageUrl && (
                    <img
                      src={comp.coverImageUrl}
                      alt={comp.title}
                      className="w-20 h-14 sm:w-24 sm:h-16 rounded-xl object-cover shrink-0 border border-amber-200/80 dark:border-slate-700 bg-slate-200 dark:bg-slate-800"
                    />
                  )}
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`px-2 py-0.5 rounded-md text-[11px] font-bold ${STATUS_BADGE_CLASSES[comp.status]}`}
                      >
                        {COMPETITION_STATUS_LABELS[comp.status]}
                      </span>
                      <span className="text-xs font-semibold text-slate-500">
                        {comp.seriesTitle} · الجزء {comp.partNumber}
                      </span>
                      {comp.antiCheatEnabled && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-200">
                          <ShieldCheck className="w-3 h-3" aria-hidden="true" />
                          منع الغش
                        </span>
                      )}
                      {comp.aiAntiCheatEnabled && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold bg-purple-100 text-purple-800 dark:bg-purple-950/60 dark:text-purple-200">
                          <ShieldAlert className="w-3 h-3" aria-hidden="true" />
                          منع الغش الذكي AI
                        </span>
                      )}
                    </div>
                    <h3 className="text-base font-bold text-[#0E2A47] dark:text-slate-100">
                      {comp.title}
                    </h3>
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600 dark:text-slate-400">
                    <button
                      type="button"
                      onClick={() => handleCopyCompetitionLink(comp.id, comp.slug)}
                      data-testid={`admin-copy-link-${comp.slug}`}
                      title="نسخ الرابط الخاص بالمسابقة"
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border font-mono text-[11px] font-bold transition-colors cursor-pointer ${
                        copiedCompId === comp.id
                          ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-300 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300'
                          : 'bg-white dark:bg-slate-900 border-amber-200 dark:border-slate-700 text-[#0E2A47] dark:text-[#F2D17B] hover:border-[#C99B3B]'
                      }`}
                    >
                      {copiedCompId === comp.id ? (
                        <Check className="w-3 h-3 shrink-0" aria-hidden="true" />
                      ) : (
                        <Link2 className="w-3 h-3 shrink-0" aria-hidden="true" />
                      )}
                      <span dir="ltr">#competition/{comp.slug}</span>
                      <span className="font-sans text-[10px] opacity-80">
                        {copiedCompId === comp.id ? '· تم النسخ' : '· نسخ'}
                      </span>
                    </button>
                    <span>· {comp.questionCount} سؤال</span>
                    <span>· {comp.totalPoints} درجة</span>
                    <span>· {comp.attemptCount} محاولة</span>
                  </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => onEditQuestions(comp.id)}
                    data-testid={`admin-edit-questions-${comp.slug}`}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0E2A47] text-white text-xs font-bold cursor-pointer"
                  >
                    <ListChecks className="w-3.5 h-3.5" />
                    <span>الأسئلة ({comp.questionCount})</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handlePreview(comp.id)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-xs font-bold cursor-pointer"
                  >
                    <Eye className="w-3.5 h-3.5" /> معاينة
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-amber-200/60 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() =>
                    setCompModal({
                      id: comp.id,
                      seriesId: comp.seriesId,
                      title: comp.title,
                      description: comp.description,
                      partNumber: comp.partNumber,
                      slug: comp.slug,
                      slugManuallyEdited: true,
                      coverImageUrl: comp.coverImageUrl || '',
                      maxAttempts: comp.maxAttempts,
                      showCorrectAnswersAfterSubmit: comp.showCorrectAnswersAfterSubmit,
                      timerMinutes: comp.timerMinutes ? String(comp.timerMinutes) : '',
                      antiCheatEnabled: Boolean(comp.antiCheatEnabled),
                      aiAntiCheatEnabled: Boolean(comp.aiAntiCheatEnabled),
                      antiCheatMaxViolations: comp.antiCheatMaxViolations || 1,
                    })
                  }
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-[11px] font-bold cursor-pointer"
                >
                  <Edit3 className="w-3 h-3" /> تعديل الإعدادات
                </button>

                <button
                  type="button"
                  onClick={() =>
                    runAction(
                      () => competitionsApi.adminDuplicateCompetition(comp.id),
                      'تم نسخ المسابقة كمسودة جديدة.'
                    )
                  }
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-[11px] font-bold cursor-pointer"
                >
                  <Copy className="w-3 h-3" /> نسخ كمسودة
                </button>

                {comp.status !== 'published' && (
                  <button
                    type="button"
                    data-testid={`admin-publish-${comp.slug}`}
                    onClick={() =>
                      runAction(
                        () => competitionsApi.adminPublishCompetition(comp.id),
                        `تم نشر "${comp.title}" بنجاح.`
                      )
                    }
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-[11px] font-bold cursor-pointer"
                  >
                    <Rocket className="w-3 h-3" /> نشر
                  </button>
                )}

                {comp.status === 'published' && (
                  <>
                    <button
                      type="button"
                      onClick={() => onOpenPublicCompetition(comp.slug)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-800 text-[11px] font-bold cursor-pointer"
                    >
                      <ExternalLink className="w-3 h-3" /> فتح الرابط
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        runAction(
                          () => competitionsApi.adminUnpublishCompetition(comp.id),
                          'تم إخفاء المسابقة من الظهور العام.'
                        )
                      }
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-amber-100 text-[#8B6514] text-[11px] font-bold cursor-pointer"
                    >
                      <EyeOff className="w-3 h-3" /> إخفاء
                    </button>
                  </>
                )}

                {comp.status !== 'archived' && (
                  <button
                    type="button"
                    onClick={() =>
                      runAction(
                        () => competitionsApi.adminArchiveCompetition(comp.id),
                        'تمت أرشفة المسابقة.'
                      )
                    }
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-blue-100 dark:bg-blue-950/40 text-blue-800 dark:text-blue-300 text-[11px] font-bold cursor-pointer"
                  >
                    <Archive className="w-3 h-3" /> أرشفة
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => {
                    if (
                      comp.attemptCount > 0 &&
                      !window.confirm(
                        `هذه المسابقة تحتوي على ${comp.attemptCount} محاولة. هل تريد حذفها نهائياً؟`
                      )
                    ) {
                      return;
                    }
                    runAction(
                      () => competitionsApi.adminDeleteCompetition(comp.id),
                      'تم حذف المسابقة.'
                    );
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 text-[11px] font-bold cursor-pointer"
                >
                  <Trash2 className="w-3 h-3" /> حذف
                </button>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* SERIES MODAL */}
      {seriesModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/65" role="dialog" aria-modal="true">
          <form
            onSubmit={handleSaveSeries}
            className="w-full max-w-md bg-white dark:bg-slate-900 border border-amber-200 dark:border-slate-700 rounded-2xl p-5 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-[#0E2A47] dark:text-slate-100">
                {seriesModal.id ? 'تعديل السلسلة' : 'إنشاء سلسلة جديدة'}
              </h3>
              <button type="button" onClick={() => setSeriesModal(null)} className="p-1 cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="space-y-3">
              <div>
                <label className="block text-xs font-bold mb-1">اسم السلسلة</label>
                <input
                  type="text"
                  required
                  value={seriesModal.title}
                  onChange={(e) => setSeriesModal({ ...seriesModal, title: e.target.value })}
                  placeholder="مثال: إنجيل متى"
                  className="w-full px-3 py-2 text-sm bg-[#FCF9F2]/60 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl"
                />
              </div>
              <div>
                <label className="block text-xs font-bold mb-1">الوصف</label>
                <textarea
                  rows={2}
                  value={seriesModal.description}
                  onChange={(e) => setSeriesModal({ ...seriesModal, description: e.target.value })}
                  className="w-full px-3 py-2 text-sm bg-[#FCF9F2]/60 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl"
                />
              </div>
              <div>
                <label className="block text-xs font-bold mb-1">الترتيب</label>
                <input
                  type="number"
                  value={seriesModal.sortOrder}
                  onChange={(e) => setSeriesModal({ ...seriesModal, sortOrder: Number(e.target.value) })}
                  className="w-full px-3 py-2 text-sm font-mono bg-[#FCF9F2]/60 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setSeriesModal(null)} className="px-4 py-2 text-xs font-bold rounded-xl border border-slate-300 cursor-pointer">
                إلغاء
              </button>
              <button type="submit" className="px-5 py-2 text-xs font-bold rounded-xl bg-gradient-to-l from-[#0E2A47] to-[#1E3A8A] text-white cursor-pointer">
                حفظ
              </button>
            </div>
          </form>
        </div>
      )}

      {/* COMPETITION MODAL */}
      {compModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/65 overflow-y-auto" role="dialog" aria-modal="true">
          <form
            onSubmit={handleSaveComp}
            className="w-full max-w-xl my-auto max-h-[90dvh] overflow-y-auto bg-white dark:bg-slate-900 border border-amber-200 dark:border-slate-700 rounded-2xl p-5 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-[#0E2A47] dark:text-slate-100">
                {compModal.id ? 'تعديل إعدادات المسابقة' : 'إضافة جزء مسابقة جديد (مسودة)'}
              </h3>
              <button type="button" onClick={() => setCompModal(null)} className="p-1 cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="sm:col-span-2">
                <label className="block text-xs font-bold mb-1">السلسلة</label>
                <select
                  required
                  value={compModal.seriesId}
                  onChange={(e) => {
                    const nextSeriesId = e.target.value;
                    const nextPart = compModal.id
                      ? compModal.partNumber
                      : getNextPartNumberForSeries(nextSeriesId);
                    setCompModal({
                      ...compModal,
                      seriesId: nextSeriesId,
                      partNumber: nextPart,
                      slug: compModal.slugManuallyEdited
                        ? compModal.slug
                        : buildCompetitionSlug({
                            seriesTitle: getSeriesTitle(nextSeriesId),
                            title: compModal.title,
                            partNumber: nextPart,
                          }),
                    });
                  }}
                  className="w-full px-3 py-2 text-sm bg-[#FCF9F2]/60 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl"
                >
                  {seriesList.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.title}
                    </option>
                  ))}
                </select>
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-bold mb-1">عنوان الجزء / المسابقة</label>
                <input
                  type="text"
                  required
                  value={compModal.title}
                  onChange={(e) => {
                    const nextTitle = e.target.value;
                    setCompModal({
                      ...compModal,
                      title: nextTitle,
                      slug: compModal.slugManuallyEdited
                        ? compModal.slug
                        : buildCompetitionSlug({
                            seriesTitle: getSeriesTitle(compModal.seriesId),
                            title: nextTitle,
                            partNumber: compModal.partNumber,
                          }),
                    });
                  }}
                  placeholder="مثال: إنجيل لوقا — الجزء الأول"
                  className="w-full px-3 py-2 text-sm bg-[#FCF9F2]/60 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl"
                />
              </div>
              <div>
                <label className="block text-xs font-bold mb-1">رقم الجزء</label>
                <input
                  type="number"
                  min={1}
                  required
                  value={compModal.partNumber}
                  onChange={(e) => {
                    const nextPart = Math.max(1, Number(e.target.value) || 1);
                    setCompModal({
                      ...compModal,
                      partNumber: nextPart,
                      slug: compModal.slugManuallyEdited
                        ? compModal.slug
                        : buildCompetitionSlug({
                            seriesTitle: getSeriesTitle(compModal.seriesId),
                            title: compModal.title,
                            partNumber: nextPart,
                          }),
                    });
                  }}
                  className="w-full px-3 py-2 text-sm font-mono bg-[#FCF9F2]/60 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl"
                />
              </div>
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-xs font-bold">الرابط المختصر (Slug)</label>
                  <button
                    type="button"
                    data-testid="admin-regenerate-slug-btn"
                    onClick={() =>
                      setCompModal({
                        ...compModal,
                        slugManuallyEdited: false,
                        slug: buildCompetitionSlug({
                          seriesTitle: getSeriesTitle(compModal.seriesId),
                          title: compModal.title,
                          partNumber: compModal.partNumber,
                        }),
                      })
                    }
                    className="inline-flex items-center gap-1 text-[10px] font-bold text-[#1E3A8A] dark:text-[#F2D17B] hover:underline cursor-pointer"
                  >
                    <RefreshCw className="w-3 h-3" aria-hidden="true" />
                    توليد تلقائي
                  </button>
                </div>
                <input
                  type="text"
                  dir="ltr"
                  required
                  data-testid="admin-comp-slug-input"
                  value={compModal.slug}
                  onChange={(e) =>
                    setCompModal({
                      ...compModal,
                      slug: e.target.value,
                      slugManuallyEdited: true,
                    })
                  }
                  placeholder="matthew-1 / luke-1"
                  className="w-full px-3 py-2 text-sm text-left font-mono bg-[#FCF9F2]/60 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl"
                />
              </div>
              <div className="sm:col-span-2 rounded-xl bg-amber-50/80 dark:bg-slate-950 border border-amber-200/80 dark:border-slate-800 px-3 py-2 flex items-center justify-between gap-2 text-[11px]">
                <span className="font-bold text-[#0E2A47] dark:text-amber-100 shrink-0">معاينة الرابط:</span>
                <span
                  dir="ltr"
                  data-testid="admin-comp-url-preview"
                  className="font-mono text-[#1E3A8A] dark:text-[#F2D17B] truncate"
                >
                  {(() => {
                    const effectiveSlug =
                      compModal.slug ||
                      buildCompetitionSlug({
                        seriesTitle: getSeriesTitle(compModal.seriesId),
                        title: compModal.title,
                        partNumber: compModal.partNumber,
                      });
                    return buildCompetitionShareUrl(effectiveSlug);
                  })()}
                </span>
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-bold mb-1">الوصف والتعليمات</label>
                <textarea
                  rows={2}
                  value={compModal.description}
                  onChange={(e) => setCompModal({ ...compModal, description: e.target.value })}
                  className="w-full px-3 py-2 text-sm bg-[#FCF9F2]/60 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl"
                />
              </div>
              <div className="sm:col-span-2">
                <CompetitionCoverPicker
                  value={compModal.coverImageUrl}
                  onChange={(nextUrl) =>
                    setCompModal((prev) => (prev ? { ...prev, coverImageUrl: nextUrl } : prev))
                  }
                  previewTitle={compModal.title}
                  previewSeriesTitle={getSeriesTitle(compModal.seriesId)}
                  previewPartNumber={compModal.partNumber}
                  previewDescription={compModal.description}
                  competitionHint={compModal.slug || compModal.title}
                />
              </div>
              <div>
                <label className="block text-xs font-bold mb-1">عدد المحاولات المسموح</label>
                <input
                  type="number"
                  min={1}
                  max={20}
                  value={compModal.maxAttempts}
                  onChange={(e) => setCompModal({ ...compModal, maxAttempts: Number(e.target.value) })}
                  className="w-full px-3 py-2 text-sm font-mono bg-[#FCF9F2]/60 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl"
                />
              </div>
              <div>
                <label className="block text-xs font-bold mb-1">المؤقت بالدقائق (اختياري)</label>
                <input
                  type="number"
                  min={1}
                  value={compModal.timerMinutes}
                  onChange={(e) => setCompModal({ ...compModal, timerMinutes: e.target.value })}
                  placeholder="بدون مؤقت"
                  className="w-full px-3 py-2 text-sm font-mono bg-[#FCF9F2]/60 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl"
                />
              </div>
              <label className="sm:col-span-2 flex items-center gap-2 text-xs font-bold cursor-pointer pt-1">
                <input
                  type="checkbox"
                  checked={compModal.showCorrectAnswersAfterSubmit}
                  onChange={(e) =>
                    setCompModal({
                      ...compModal,
                      showCorrectAnswersAfterSubmit: e.target.checked,
                    })
                  }
                  className="w-4 h-4 accent-[#0E2A47]"
                />
                <span>إظهار الإجابات الصحيحة والشرح للمشارك بعد التسليم</span>
              </label>

              {/* Anti-Cheating Controls Per Competition */}
              <div className="sm:col-span-2 p-4 rounded-xl bg-rose-50/70 dark:bg-rose-950/25 border border-rose-200 dark:border-rose-900 space-y-3">
                <div className="flex items-center gap-1.5 text-xs font-bold text-rose-800 dark:text-rose-200">
                  <ShieldCheck className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>إعدادات الحماية ومنع الغش لهذه المسابقة</span>
                </div>

                <label className="flex items-start gap-2 text-xs font-bold cursor-pointer">
                  <input
                    type="checkbox"
                    data-testid="toggle-anticheat-general"
                    checked={compModal.antiCheatEnabled}
                    onChange={(e) =>
                      setCompModal({ ...compModal, antiCheatEnabled: e.target.checked })
                    }
                    className="w-4 h-4 mt-0.5 accent-rose-700 shrink-0"
                  />
                  <div>
                    <div>تفعيل وضع منع الغش العام (Anti-Cheating Mode)</div>
                    <p className="text-[11px] font-normal text-slate-600 dark:text-slate-400">
                      يغلق المسابقة تلقائياً إذا غادر المتسابق الصفحة أو بدّل التبويب أو حاول إغلاق المتصفح، ويعطّل النسخ واللصق والقائمة اليمنى ووضع ملء الشاشة.
                    </p>
                  </div>
                </label>

                <label className="flex items-start gap-2 text-xs font-bold cursor-pointer">
                  <input
                    type="checkbox"
                    data-testid="toggle-anticheat-ai"
                    checked={compModal.aiAntiCheatEnabled}
                    onChange={(e) =>
                      setCompModal({ ...compModal, aiAntiCheatEnabled: e.target.checked })
                    }
                    className="w-4 h-4 mt-0.5 accent-purple-700 shrink-0"
                  />
                  <div>
                    <div>تفعيل وضع منع الغش الذكي (AI / البحث)</div>
                    <p className="text-[11px] font-normal text-slate-600 dark:text-slate-400">
                      يحظر اختصارات البحث وفتح التبويبات الجديدة، ويكتشف تقسيم الشاشة وإضافات الذكاء الاصطناعي داخل المتصفح واللصق السريع مع حساب درجة اشتباه (0–100%).
                    </p>
                  </div>
                </label>

                {(compModal.antiCheatEnabled || compModal.aiAntiCheatEnabled) && (
                  <div className="pt-2 border-t border-rose-200/80 dark:border-rose-900/70 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <label className="text-[11px] font-bold text-rose-900 dark:text-rose-200">
                        الحد الأقصى للمخالفات قبل إغلاق المسابقة:
                      </label>
                      <select
                        data-testid="anticheat-max-violations-select"
                        value={compModal.antiCheatMaxViolations}
                        onChange={(e) =>
                          setCompModal({
                            ...compModal,
                            antiCheatMaxViolations: Number(e.target.value) || 1,
                          })
                        }
                        className="px-2.5 py-1 text-xs font-bold bg-white dark:bg-slate-900 border border-rose-300 dark:border-rose-800 rounded-lg"
                      >
                        <option value={1}>مخالفة واحدة (إغلاق فوري عند المغادرة)</option>
                        <option value={2}>تحذير واحد ثم إغلاق في المخالفة 2</option>
                        <option value={3}>تحذيران ثم إغلاق في المخالفة 3</option>
                      </select>
                    </div>
                    <p className="text-[10px] text-slate-500 dark:text-slate-400 leading-relaxed">
                      ملاحظة تقنية: يمنع المتصفح أي موقع من التحكم في التطبيقات الخارجية خارج نافذة المتصفح، لذلك يتم حظر ورصد كل سلوك قابل للاكتشاف داخل المتصفح وإغلاق المسابقة فوراً مع تقرير كامل للمسؤول.
                    </p>
                  </div>
                )}
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setCompModal(null)} className="px-4 py-2 text-xs font-bold rounded-xl border border-slate-300 cursor-pointer">
                إلغاء
              </button>
              <button type="submit" className="px-5 py-2 text-xs font-bold rounded-xl bg-gradient-to-l from-[#0E2A47] to-[#1E3A8A] text-white cursor-pointer">
                حفظ المسابقة
              </button>
            </div>
          </form>
        </div>
      )}

      {/* PREVIEW MODAL */}
      {previewData && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/65" role="dialog" aria-modal="true">
          <div className="w-full max-w-2xl bg-white dark:bg-slate-900 border border-amber-200 dark:border-slate-700 rounded-2xl max-h-[88dvh] flex flex-col overflow-hidden shadow-2xl">
            <div className="bg-[#0E2A47] text-white px-5 py-4 flex items-center justify-between shrink-0">
              <div>
                <h3 className="text-sm font-bold">معاينة المسابقة: {previewData.title}</h3>
                <p className="text-[11px] text-blue-200">
                  {previewData.seriesTitle} · {previewData.questions.length} سؤال · {previewData.totalPoints} درجة
                </p>
              </div>
              <button type="button" onClick={() => setPreviewData(null)} className="p-1 cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-5 overflow-y-auto space-y-4">
              {previewData.description && (
                <p className="text-xs text-slate-600 dark:text-slate-400">{previewData.description}</p>
              )}
              {previewData.questions.length === 0 ? (
                <p className="text-center text-xs text-slate-500 py-6">لا توجد أسئلة مضافة بعد.</p>
              ) : (
                previewData.questions.map((q, idx) => (
                  <div key={q.id} className="p-4 rounded-xl bg-[#FCF9F2]/70 dark:bg-slate-950 border border-amber-200/70 dark:border-slate-800 space-y-2">
                    <div className="flex items-center justify-between text-xs font-bold text-[#1E3A8A] dark:text-[#F2D17B]">
                      <span>سؤال {idx + 1} · {QUESTION_TYPE_LABELS[q.type]}</span>
                      <span>{q.points} درجة</span>
                    </div>
                    <p className="text-sm font-bold">{q.text}</p>
                    {q.imageUrl && (
                      <QuestionImageBlock
                        imageUrl={q.imageUrl}
                        imageWidthPercent={q.imageWidthPercent}
                        imageMaxHeightPx={q.imageMaxHeightPx}
                        imageFit={q.imageFit}
                      />
                    )}
                    {q.type === 'mcq' && (
                      <ul className="list-disc list-inside text-xs text-slate-600 dark:text-slate-400 space-y-0.5">
                        {q.options?.map((o) => <li key={o.id}>{o.text}</li>)}
                      </ul>
                    )}
                    {q.type === 'true_false' && (
                      <div className="text-xs text-slate-500">خيارات: صح / خطأ</div>
                    )}
                    {q.type === 'table_matching' && (
                      <div className="text-xs text-slate-600 dark:text-slate-400">
                        الصفوف: {q.rows?.map((r) => r.prompt).join('، ')}
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
