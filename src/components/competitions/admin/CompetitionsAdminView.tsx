import React, { useCallback, useEffect, useState } from 'react';
import {
  Archive,
  BarChart3,
  BookOpen,
  Check,
  Eye,
  FileSpreadsheet,
  LayoutDashboard,
  Link2,
  MessageSquareHeart,
  Settings,
  Star,
  Users,
} from 'lucide-react';
import type { CompetitionAttempt, CompetitionUserPublic } from '../../../types/competitions';
import {
  competitionsApi,
  type AdminCompetitionItem,
  type AdminSeriesItem,
} from '../../../utils/competitionsApi';
import {
  buildIsolatedPortalUrl,
  computeAttemptSummaryStats,
  copyTextToClipboard,
  formatPercentDisplay,
} from '../../../utils/competitionsShared';
import { StarRating } from '../StarRating';
import { AdminArchiveExportTab } from './AdminArchiveExportTab';
import { AdminImportTab } from './AdminImportTab';
import { AdminQuestionsEditor } from './AdminQuestionsEditor';
import { AdminSeriesPartsTab } from './AdminSeriesPartsTab';
import { AdminUsersSupportTab } from './AdminUsersSupportTab';
import { AttemptPreviewModal } from './AttemptPreviewModal';

interface CompetitionsAdminViewProps {
  currentUser: CompetitionUserPublic;
  refreshTick?: number;
  onMetaChanged: () => void;
  onOpenPublicCompetition: (slug: string) => void;
}

type AdminTabId =
  | 'overview'
  | 'series_parts'
  | 'questions'
  | 'archive'
  | 'imports'
  | 'users'
  | 'support'
  | 'settings';

export const CompetitionsAdminView: React.FC<CompetitionsAdminViewProps> = ({
  currentUser,
  refreshTick = 0,
  onMetaChanged,
  onOpenPublicCompetition,
}) => {
  const [activeTab, setActiveTab] = useState<AdminTabId>('overview');
  const [editingCompetitionId, setEditingCompetitionId] = useState<string | null>(null);
  const [prefillResetPhone, setPrefillResetPhone] = useState<string>('');
  const [seriesList, setSeriesList] = useState<AdminSeriesItem[]>([]);
  const [competitionsList, setCompetitionsList] = useState<AdminCompetitionItem[]>([]);
  const [overview, setOverview] = useState<{
    seriesCount: number;
    competitionsCount: number;
    publishedCount: number;
    draftCount: number;
    unpublishedCount: number;
    archivedCount: number;
    participantsCount: number;
    attemptsCount: number;
    openTicketsCount: number;
    avgStars: number;
  } | null>(null);
  const [loading, setLoading] = useState(true);
  const [portalLinkCopied, setPortalLinkCopied] = useState(false);
  const [recentAttempts, setRecentAttempts] = useState<CompetitionAttempt[]>([]);
  const [previewAttempt, setPreviewAttempt] = useState<CompetitionAttempt | null>(null);

  const handleCopyPortalLink = async () => {
    const ok = await copyTextToClipboard(buildIsolatedPortalUrl());
    if (ok) {
      setPortalLinkCopied(true);
      window.setTimeout(() => setPortalLinkCopied(false), 2200);
    }
  };

  const reloadAll = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const [ov, sr, cp, att] = await Promise.all([
        competitionsApi.adminOverview(),
        competitionsApi.adminListSeries(),
        competitionsApi.adminListCompetitions(),
        competitionsApi.adminListAttempts({ sort: 'newest' }).catch(() => ({ attempts: [] as CompetitionAttempt[] })),
      ]);
      setOverview(ov.stats);
      setSeriesList(sr.series);
      setCompetitionsList(cp.competitions);
      setRecentAttempts(
        (att.attempts || [])
          .filter((a) => a.status !== 'in_progress')
          .sort(
            (a, b) =>
              new Date(b.submittedAt || b.startedAt).getTime() -
              new Date(a.submittedAt || a.startedAt).getTime()
          )
          .slice(0, 12)
      );
    } catch {
      // handled per tab
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  useEffect(() => {
    reloadAll(false);
  }, [reloadAll]);

  useEffect(() => {
    if (refreshTick === 0) return;
    reloadAll(true);
  }, [refreshTick, reloadAll]);

  const handleOpenQuestionsEditor = (competitionId: string) => {
    setEditingCompetitionId(competitionId);
    setActiveTab('questions');
  };

  const handleJumpToResetUser = (phone: string) => {
    setPrefillResetPhone(phone);
    setActiveTab('users');
  };

  const navItems: Array<{
    id: AdminTabId;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    badge?: number;
  }> = [
    { id: 'overview', label: 'ملخص اللوحة', icon: LayoutDashboard },
    { id: 'series_parts', label: 'السلاسل والأجزاء', icon: BookOpen },
    { id: 'archive', label: 'الأرشيف والتصدير', icon: Archive },
    { id: 'imports', label: 'إضافة واستيراد المسابقات', icon: FileSpreadsheet },
    { id: 'users', label: 'المشاركون والأدمن', icon: Users },
    {
      id: 'support',
      label: 'رسائل الدعم',
      icon: MessageSquareHeart,
      badge: overview?.openTicketsCount || undefined,
    },
    { id: 'settings', label: 'الإعدادات والسجل', icon: Settings },
  ];

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="rounded-2xl bg-gradient-to-l from-[#0E2A47] via-[#153963] to-[#1E3A8A] text-white p-5 sm:p-6 shadow-md flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold flex items-center gap-2">
            <BarChart3 className="w-6 h-6 text-[#F2D17B] shrink-0" aria-hidden="true" />
            <span>لوحة تحكم مسؤول المسابقات</span>
          </h1>
          <p className="text-xs text-blue-100/90 mt-1">
            إدارة السلاسل والأجزاء والأسئلة والنشر، الأرشيف، التصدير إلى Excel، استيراد Google Forms، والدعم الفني.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 self-start sm:self-center shrink-0">
          <button
            type="button"
            onClick={handleCopyPortalLink}
            data-testid="admin-copy-isolated-portal-btn"
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold cursor-pointer whitespace-nowrap transition-colors ${
              portalLinkCopied
                ? 'bg-emerald-500 text-white'
                : 'bg-[#C99B3B] hover:bg-[#D9AE4E] text-[#0E2A47]'
            }`}
          >
            {portalLinkCopied ? (
              <>
                <Check className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>تم نسخ رابط المسابقات</span>
              </>
            ) : (
              <>
                <Link2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>نسخ رابط قسم المسابقات</span>
              </>
            )}
          </button>
          <button
            type="button"
            onClick={() => reloadAll(false)}
            className="px-4 py-2 rounded-xl bg-white/15 hover:bg-white/25 text-xs font-bold cursor-pointer whitespace-nowrap"
          >
            تحديث البيانات
          </button>
        </div>
      </div>

      {/* Tabs Navigation */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar">
        {navItems.map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id || (item.id === 'series_parts' && activeTab === 'questions');
          return (
            <button
              key={item.id}
              type="button"
              data-testid={`admin-tab-${item.id}`}
              onClick={() => setActiveTab(item.id)}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl text-xs font-bold whitespace-nowrap transition-all cursor-pointer border ${
                active
                  ? 'bg-[#0E2A47] text-white border-[#0E2A47] shadow-sm'
                  : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-amber-200/80 dark:border-slate-800 hover:border-[#C99B3B]'
              }`}
            >
              <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>{item.label}</span>
              {item.badge !== undefined && item.badge > 0 && (
                <span className="px-1.5 py-0.5 rounded-md bg-rose-500 text-white text-[10px] font-mono">
                  {item.badge}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Tab Body */}
      {loading && !overview ? (
        <div className="bg-white dark:bg-slate-900 border border-amber-200/70 dark:border-slate-800 rounded-2xl p-10 text-center text-sm font-semibold text-slate-500">
          جاري تحميل بيانات لوحة التحكم...
        </div>
      ) : activeTab === 'overview' && overview ? (
        <div className="space-y-6">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3 sm:gap-4">
            <div className="bg-white dark:bg-slate-900 border border-amber-200/80 dark:border-slate-800 rounded-2xl p-4 sm:p-5 shadow-xs">
              <div className="text-xs text-slate-500 dark:text-slate-400">السلاسل</div>
              <div className="text-2xl font-mono font-bold text-[#0E2A47] dark:text-slate-100 mt-1">
                {overview.seriesCount}
              </div>
            </div>
            <div className="bg-white dark:bg-slate-900 border border-amber-200/80 dark:border-slate-800 rounded-2xl p-4 sm:p-5 shadow-xs">
              <div className="text-xs text-slate-500 dark:text-slate-400">المنشورة / المسودات</div>
              <div className="text-2xl font-mono font-bold text-emerald-700 dark:text-emerald-400 mt-1">
                {overview.publishedCount}{' '}
                <span className="text-base text-amber-600">/ {overview.draftCount}</span>
              </div>
            </div>
            <div className="bg-white dark:bg-slate-900 border border-amber-200/80 dark:border-slate-800 rounded-2xl p-4 sm:p-5 shadow-xs">
              <div className="text-xs text-slate-500 dark:text-slate-400">المشاركون المسجلون</div>
              <div className="text-2xl font-mono font-bold text-[#1E3A8A] dark:text-blue-400 mt-1">
                {overview.participantsCount}
              </div>
            </div>
            <div className="bg-white dark:bg-slate-900 border border-amber-200/80 dark:border-slate-800 rounded-2xl p-4 sm:p-5 shadow-xs">
              <div className="text-xs text-slate-500 dark:text-slate-400">إجمالي المحاولات</div>
              <div className="text-2xl font-mono font-bold text-[#0E2A47] dark:text-amber-200 mt-1">
                {overview.attemptsCount}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="bg-white dark:bg-slate-900 border border-amber-200/80 dark:border-slate-800 rounded-2xl p-5 flex items-center justify-between gap-3">
              <div>
                <div className="text-xs text-slate-500">متوسط النجوم العام</div>
                <div className="text-2xl font-mono font-bold text-[#C99B3B] mt-1">
                  {overview.avgStars > 0 ? overview.avgStars.toFixed(1) : '—'} / 5
                </div>
              </div>
              <Star className="w-8 h-8 fill-[#C99B3B] text-[#B68627]" aria-hidden="true" />
            </div>

            <div className="bg-white dark:bg-slate-900 border border-amber-200/80 dark:border-slate-800 rounded-2xl p-5 flex items-center justify-between gap-3">
              <div>
                <div className="text-xs text-slate-500">المسابقات المؤرشفة / المخفية</div>
                <div className="text-xl font-mono font-bold text-slate-700 dark:text-slate-200 mt-1">
                  {overview.archivedCount} / {overview.unpublishedCount}
                </div>
              </div>
              <Archive className="w-7 h-7 text-slate-400" aria-hidden="true" />
            </div>

            <button
              type="button"
              onClick={() => setActiveTab('support')}
              className="bg-white dark:bg-slate-900 border border-amber-200/80 dark:border-slate-800 hover:border-[#C99B3B] rounded-2xl p-5 flex items-center justify-between gap-3 text-start cursor-pointer"
            >
              <div>
                <div className="text-xs text-slate-500">طلبات الدعم المفتوحة</div>
                <div className="text-2xl font-mono font-bold text-rose-600 dark:text-rose-400 mt-1">
                  {overview.openTicketsCount}
                </div>
              </div>
              <MessageSquareHeart className="w-7 h-7 text-rose-500" aria-hidden="true" />
            </button>
          </div>

          <div className="bg-amber-50/70 dark:bg-slate-900 border border-amber-200/80 dark:border-slate-800 rounded-2xl p-5 space-y-3">
            <h2 className="text-sm font-bold text-[#0E2A47] dark:text-amber-200">
              إجراءات سريعة
            </h2>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setActiveTab('series_parts')}
                className="px-4 py-2 rounded-xl bg-gradient-to-l from-[#0E2A47] to-[#1E3A8A] text-white text-xs font-bold cursor-pointer"
              >
                إدارة السلاسل والأجزاء والأسئلة
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('archive')}
                className="px-4 py-2 rounded-xl bg-gradient-to-l from-[#C99B3B] to-[#D9AE4E] text-[#0E2A47] text-xs font-bold cursor-pointer"
              >
                الأرشيف وتصدير Excel
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('imports')}
                className="px-4 py-2 rounded-xl bg-white dark:bg-slate-800 border border-amber-300 dark:border-slate-700 text-[#0E2A47] dark:text-slate-100 text-xs font-bold cursor-pointer"
              >
                إضافة من Google Forms / PDF / الكاميرا / يدوياً
              </button>
            </div>
          </div>

          {/* Recent Results Table */}
          <section className="bg-white dark:bg-slate-900 border border-amber-200/80 dark:border-slate-800 rounded-2xl overflow-hidden shadow-sm">
            <div className="px-5 py-3.5 border-b border-amber-200/70 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-bold text-[#0E2A47] dark:text-slate-100">
                  آخر المشاركات والنتائج
                </h2>
                <p className="text-[11px] text-slate-500">
                  نتائج المتسابقين (صح / إجمالي، عدد الأخطاء، النسبة المئوية، والنجوم) مع معاينة الإجابات
                </p>
              </div>
              <button
                type="button"
                onClick={() => setActiveTab('archive')}
                className="px-3 py-1.5 rounded-lg bg-[#FCF9F2] dark:bg-slate-800 border border-amber-200 dark:border-slate-700 text-xs font-bold text-[#0E2A47] dark:text-amber-200 cursor-pointer"
              >
                عرض الأرشيف الكامل والتصدير
              </button>
            </div>

            {recentAttempts.length === 0 ? (
              <div className="p-8 text-center text-xs font-semibold text-slate-500">
                لا توجد محاولات مكتملة بعد. ستظهر هنا نتائج كل متسابق فور تسليم المسابقة.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-start border-collapse">
                  <thead className="bg-[#FCF9F2] dark:bg-slate-950 text-[#0E2A47] dark:text-amber-100">
                    <tr>
                      <th className="p-3 text-start font-bold whitespace-nowrap">المشارك</th>
                      <th className="p-3 text-start font-bold whitespace-nowrap">المسابقة</th>
                      <th className="p-3 text-start font-bold whitespace-nowrap">النتيجة (صح / إجمالي)</th>
                      <th className="p-3 text-start font-bold whitespace-nowrap">الأخطاء</th>
                      <th className="p-3 text-start font-bold whitespace-nowrap">النسبة</th>
                      <th className="p-3 text-start font-bold whitespace-nowrap">النجوم</th>
                      <th className="p-3 text-center font-bold whitespace-nowrap">معاينة</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                    {recentAttempts.map((a) => {
                      const stats = computeAttemptSummaryStats(a);
                      return (
                        <tr
                          key={a.id}
                          data-testid={`overview-attempt-row-${a.id}`}
                          className="hover:bg-amber-50/40 dark:hover:bg-slate-800/40"
                        >
                          <td className="p-3 font-bold whitespace-nowrap">
                            <div>{a.userFullName}</div>
                            {a.antiCheatLocked && (
                              <span className="inline-block mt-0.5 px-1.5 py-0.5 rounded bg-rose-100 dark:bg-rose-950/60 text-rose-800 dark:text-rose-200 text-[10px] font-bold">
                                مغلقة: منع الغش
                              </span>
                            )}
                            {!a.antiCheatLocked && (a.aiCheatRiskScore || 0) >= 25 && (
                              <span className="inline-block mt-0.5 px-1.5 py-0.5 rounded bg-purple-100 dark:bg-purple-950/60 text-purple-800 dark:text-purple-200 text-[10px] font-bold font-mono">
                                اشتباه AI {a.aiCheatRiskScore}%
                              </span>
                            )}
                          </td>
                          <td className="p-3 whitespace-nowrap">
                            <div className="font-semibold">{a.competitionTitle}</div>
                            <div className="text-[10px] text-slate-500">{a.seriesTitle}</div>
                          </td>
                          <td className="p-3 whitespace-nowrap">
                            {stats.totalQuestions > 0 ? (
                              <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 font-mono font-bold text-emerald-800 dark:text-emerald-200">
                                {stats.correctCount} / {stats.totalQuestions} صح
                              </span>
                            ) : (
                              <span className="font-mono font-bold">
                                {a.score} / {a.totalPoints}
                              </span>
                            )}
                          </td>
                          <td className="p-3 whitespace-nowrap">
                            {stats.totalQuestions > 0 ? (
                              <span
                                className={`inline-flex items-center px-2 py-0.5 rounded-md font-mono font-bold border ${
                                  stats.wrongCount > 0
                                    ? 'bg-rose-50 dark:bg-rose-950/50 border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-200'
                                    : 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-200'
                                }`}
                              >
                                {stats.wrongCount} غلط
                              </span>
                            ) : (
                              <span className="text-slate-400">—</span>
                            )}
                          </td>
                          <td className="p-3 font-mono font-bold whitespace-nowrap text-[#0E2A47] dark:text-amber-100">
                            {formatPercentDisplay(stats.exactPercentage, a.percentage)}
                          </td>
                          <td className="p-3 whitespace-nowrap">
                            <StarRating stars={stats.stars} size="xs" />
                          </td>
                          <td className="p-3 whitespace-nowrap text-center">
                            <button
                              type="button"
                              data-testid={`overview-preview-btn-${a.id}`}
                              onClick={() => setPreviewAttempt(a)}
                              aria-label={`معاينة إجابات ${a.userFullName}`}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#0E2A47] hover:bg-[#1E3A8A] text-white text-[11px] font-bold cursor-pointer transition-colors"
                            >
                              <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>معاينة</span>
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      ) : activeTab === 'series_parts' ? (
        <AdminSeriesPartsTab
          seriesList={seriesList}
          competitionsList={competitionsList}
          onRefresh={reloadAll}
          onEditQuestions={handleOpenQuestionsEditor}
          onOpenPublicCompetition={onOpenPublicCompetition}
        />
      ) : activeTab === 'questions' && editingCompetitionId ? (
        <AdminQuestionsEditor
          competitionId={editingCompetitionId}
          onBack={() => {
            setEditingCompetitionId(null);
            setActiveTab('series_parts');
            reloadAll();
          }}
        />
      ) : activeTab === 'archive' ? (
        <AdminArchiveExportTab seriesList={seriesList} competitionsList={competitionsList} />
      ) : activeTab === 'imports' ? (
        <AdminImportTab
          seriesList={seriesList}
          competitionsList={competitionsList}
          onImported={() => reloadAll(true)}
          onGoToManual={() => setActiveTab('series_parts')}
          onEditQuestions={handleOpenQuestionsEditor}
        />
      ) : activeTab === 'users' ? (
        <AdminUsersSupportTab
          section="users"
          currentUser={currentUser}
          refreshTick={refreshTick}
          prefillSearch={prefillResetPhone}
          onClearPrefill={() => setPrefillResetPhone('')}
          onMetaChanged={onMetaChanged}
          onJumpToResetUser={handleJumpToResetUser}
        />
      ) : activeTab === 'support' ? (
        <AdminUsersSupportTab
          section="support"
          currentUser={currentUser}
          refreshTick={refreshTick}
          prefillSearch=""
          onClearPrefill={() => {}}
          onMetaChanged={() => {
            reloadAll();
            onMetaChanged();
          }}
          onJumpToResetUser={handleJumpToResetUser}
        />
      ) : (
        <AdminUsersSupportTab
          section="settings"
          currentUser={currentUser}
          refreshTick={refreshTick}
          prefillSearch=""
          onClearPrefill={() => {}}
          onMetaChanged={onMetaChanged}
          onJumpToResetUser={handleJumpToResetUser}
        />
      )}

      {previewAttempt && (
        <AttemptPreviewModal
          attempt={previewAttempt}
          onClose={() => setPreviewAttempt(null)}
          onUnlockAttempt={async (id) => {
            await competitionsApi.adminUnlockAttempt(id, 'فك قفل من ملخص لوحة التحكم');
            reloadAll();
          }}
        />
      )}
    </div>
  );
};
