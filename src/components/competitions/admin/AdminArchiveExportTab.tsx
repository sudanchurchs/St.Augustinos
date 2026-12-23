import React, { useCallback, useEffect, useState } from 'react';
import {
  Download,
  Eye,
  FileSpreadsheet,
  Lock,
  Search,
  ShieldAlert,
  Trash2,
  Unlock,
  X,
} from 'lucide-react';
import type { CompetitionAttempt } from '../../../types/competitions';
import {
  competitionsApi,
  type AdminCompetitionItem,
  type AdminSeriesItem,
} from '../../../utils/competitionsApi';
import {
  ATTEMPT_STATUS_LABELS,
  computeAttemptSummaryStats,
  formatArabicDateTime,
  formatPercentDisplay,
} from '../../../utils/competitionsShared';
import { StarRating } from '../StarRating';
import { AttemptPreviewModal } from './AttemptPreviewModal';

interface AdminArchiveExportTabProps {
  seriesList: AdminSeriesItem[];
  competitionsList: AdminCompetitionItem[];
}

export const AdminArchiveExportTab: React.FC<AdminArchiveExportTabProps> = ({
  seriesList,
  competitionsList,
}) => {
  const [attempts, setAttempts] = useState<CompetitionAttempt[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [seriesId, setSeriesId] = useState('');
  const [competitionId, setCompetitionId] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [minStars, setMinStars] = useState('');
  const [sort, setSort] = useState('newest');
  const [exporting, setExporting] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ tone: 'ok' | 'err'; text: string } | null>(null);
  const [detailAttempt, setDetailAttempt] = useState<CompetitionAttempt | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<CompetitionAttempt | null>(null);
  const [deleteReason, setDeleteReason] = useState('');

  const loadAttempts = useCallback(async () => {
    setLoading(true);
    try {
      const res = await competitionsApi.adminListAttempts({
        search,
        seriesId,
        competitionId,
        dateFrom,
        dateTo,
        minStars,
        sort,
      });
      setAttempts(res.attempts);
    } catch (err) {
      setFeedback({
        tone: 'err',
        text: err instanceof Error ? err.message : 'تعذر تحميل سجل النتائج.',
      });
    } finally {
      setLoading(false);
    }
  }, [search, seriesId, competitionId, dateFrom, dateTo, minStars, sort]);

  useEffect(() => {
    const t = window.setTimeout(loadAttempts, 180);
    return () => window.clearTimeout(t);
  }, [loadAttempts]);

  const handleExport = async (format: 'xlsx' | 'csv') => {
    setExporting(format);
    setFeedback(null);
    try {
      const qs = new URLSearchParams({ format });
      if (seriesId) qs.set('seriesId', seriesId);
      if (competitionId) qs.set('competitionId', competitionId);
      if (dateFrom) qs.set('dateFrom', dateFrom);
      if (dateTo) qs.set('dateTo', dateTo);
      await competitionsApi.downloadAdminFile(
        `/admin/export/attempts?${qs.toString()}`,
        `competitions-results.${format}`
      );
      setFeedback({
        tone: 'ok',
        text: format === 'xlsx' ? 'تم تحميل ملف Excel بنجاح (مع عمود النجوم وتنسيق عربي).' : 'تم تحميل ملف CSV بنجاح.',
      });
    } catch (err) {
      setFeedback({
        tone: 'err',
        text: err instanceof Error ? err.message : 'تعذر تصدير النتائج.',
      });
    } finally {
      setExporting(null);
    }
  };

  const handleDeleteConfirm = async () => {
    if (!deleteTarget) return;
    try {
      await competitionsApi.adminDeleteAttempt(
        deleteTarget.id,
        deleteReason.trim() || 'حذف يدوي لإتاحة إعادة المحاولة'
      );
      setDeleteTarget(null);
      setDeleteReason('');
      setFeedback({ tone: 'ok', text: 'تم حذف المحاولة وإتاحة إعادة الحل للمشارك.' });
      loadAttempts();
    } catch (err) {
      setFeedback({
        tone: 'err',
        text: err instanceof Error ? err.message : 'تعذر حذف المحاولة.',
      });
    }
  };

  const filteredCompetitions = competitionsList.filter(
    (c) => !seriesId || c.seriesId === seriesId
  );

  return (
    <div className="space-y-5">
      {feedback && (
        <div
          role="alert"
          className={`p-3 rounded-xl text-xs font-bold flex items-center justify-between ${
            feedback.tone === 'ok'
              ? 'bg-emerald-50 text-emerald-800 border border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-200'
              : 'bg-red-50 text-red-800 border border-red-200 dark:bg-red-950/40 dark:text-red-200'
          }`}
        >
          <span>{feedback.text}</span>
          <button type="button" onClick={() => setFeedback(null)} className="cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Filters & Export Bar */}
      <section className="bg-white dark:bg-slate-900 border border-amber-200/80 dark:border-slate-800 rounded-2xl p-5 space-y-4 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-[#0E2A47] dark:text-slate-100">
              أرشيف المحاولات والنتائج وتصدير Excel
            </h2>
            <p className="text-xs text-slate-500">
              ابحث وفلتر النتائج ثم صدّرها مباشرة إلى Excel (.xlsx) بعمود النجوم وتنسيق RTL
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={exporting !== null}
              data-testid="admin-export-xlsx-btn"
              onClick={() => handleExport('xlsx')}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold cursor-pointer disabled:opacity-60"
            >
              <FileSpreadsheet className="w-4 h-4" />
              <span>{exporting === 'xlsx' ? 'جاري التصدير...' : 'تصدير Excel (.xlsx)'}</span>
            </button>
            <button
              type="button"
              disabled={exporting !== null}
              onClick={() => handleExport('csv')}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-xs font-bold cursor-pointer disabled:opacity-60"
            >
              <Download className="w-4 h-4" />
              <span>تصدير CSV</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute top-1/2 -translate-y-1/2 start-3 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="بحث بالاسم أو التليفون..."
              className="w-full ps-9 pe-3 py-2 text-xs bg-[#FCF9F2]/70 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl"
            />
          </div>

          <select
            value={seriesId}
            onChange={(e) => {
              setSeriesId(e.target.value);
              setCompetitionId('');
            }}
            className="px-3 py-2 text-xs bg-[#FCF9F2]/70 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl"
          >
            <option value="">كل السلاسل</option>
            {seriesList.map((s) => (
              <option key={s.id} value={s.id}>
                {s.title}
              </option>
            ))}
          </select>

          <select
            value={competitionId}
            onChange={(e) => setCompetitionId(e.target.value)}
            className="px-3 py-2 text-xs bg-[#FCF9F2]/70 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl"
          >
            <option value="">كل الأجزاء / المسابقات</option>
            {filteredCompetitions.map((c) => (
              <option key={c.id} value={c.id}>
                {c.title}
              </option>
            ))}
          </select>

          <select
            value={minStars}
            onChange={(e) => setMinStars(e.target.value)}
            className="px-3 py-2 text-xs bg-[#FCF9F2]/70 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl"
          >
            <option value="">كل النجوم</option>
            <option value="5">5 نجوم فقط</option>
            <option value="4">4 نجوم فأكثر</option>
            <option value="3">3 نجوم فأكثر</option>
            <option value="2">نجمتان فأكثر</option>
          </select>

          <input
            type="date"
            value={dateFrom}
            onChange={(e) => setDateFrom(e.target.value)}
            aria-label="من تاريخ"
            className="px-3 py-2 text-xs font-mono bg-[#FCF9F2]/70 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl"
          />

          <input
            type="date"
            value={dateTo}
            onChange={(e) => setDateTo(e.target.value)}
            aria-label="إلى تاريخ"
            className="px-3 py-2 text-xs font-mono bg-[#FCF9F2]/70 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl"
          />

          <select
            value={sort}
            onChange={(e) => setSort(e.target.value)}
            className="px-3 py-2 text-xs bg-[#FCF9F2]/70 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl"
          >
            <option value="newest">الترتيب: الأحدث أولاً</option>
            <option value="highest">الترتيب: الأعلى نسبة أولاً</option>
          </select>

          <button
            type="button"
            onClick={() => {
              setSearch('');
              setSeriesId('');
              setCompetitionId('');
              setDateFrom('');
              setDateTo('');
              setMinStars('');
              setSort('newest');
            }}
            className="px-3 py-2 text-xs font-bold rounded-xl border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            مسح الفلاتر
          </button>
        </div>
      </section>

      {/* Results Table */}
      <section className="bg-white dark:bg-slate-900 border border-amber-200/80 dark:border-slate-800 rounded-2xl overflow-hidden shadow-sm">
        <div className="px-5 py-3 border-b border-amber-200/70 dark:border-slate-800 flex items-center justify-between text-xs font-bold">
          <span>عدد النتائج المعروضة: {attempts.length}</span>
        </div>

        {loading ? (
          <div className="p-8 text-center text-xs text-slate-500">جاري تحميل النتائج...</div>
        ) : attempts.length === 0 ? (
          <div className="p-10 text-center text-xs font-semibold text-slate-500">
            لا توجد محاولات مطابقة للفلاتر الحالية.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-start border-collapse">
              <thead className="bg-[#FCF9F2] dark:bg-slate-950 text-[#0E2A47] dark:text-amber-100">
                <tr>
                  <th className="p-3 text-start font-bold whitespace-nowrap">المشارك</th>
                  <th className="p-3 text-start font-bold whitespace-nowrap">التليفون</th>
                  <th className="p-3 text-start font-bold whitespace-nowrap">المسابقة</th>
                  <th className="p-3 text-start font-bold whitespace-nowrap">النتيجة (صح / إجمالي)</th>
                  <th className="p-3 text-start font-bold whitespace-nowrap">الأخطاء</th>
                  <th className="p-3 text-start font-bold whitespace-nowrap">النسبة</th>
                  <th className="p-3 text-start font-bold whitespace-nowrap">النجوم</th>
                  <th className="p-3 text-start font-bold whitespace-nowrap">الحالة / المصدر</th>
                  <th className="p-3 text-start font-bold whitespace-nowrap">التاريخ</th>
                  <th className="p-3 text-center font-bold whitespace-nowrap">معاينة / إجراءات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {attempts.map((a) => {
                  const stats = computeAttemptSummaryStats(a);
                  return (
                    <tr
                      key={a.id}
                      data-testid={`archive-attempt-row-${a.id}`}
                      className="hover:bg-amber-50/40 dark:hover:bg-slate-800/40"
                    >
                      <td className="p-3 font-bold whitespace-nowrap">{a.userFullName}</td>
                      <td className="p-3 font-mono whitespace-nowrap" dir="ltr">
                        {a.userPhone}
                      </td>
                      <td className="p-3 whitespace-nowrap">
                        <div className="font-semibold">{a.competitionTitle}</div>
                        <div className="text-[10px] text-slate-500">{a.seriesTitle}</div>
                      </td>
                      <td className="p-3 whitespace-nowrap">
                        {stats.totalQuestions > 0 ? (
                          <div className="space-y-0.5">
                            <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 font-mono font-bold text-emerald-800 dark:text-emerald-200">
                              {stats.correctCount} / {stats.totalQuestions} صح
                            </span>
                            {stats.totalQuestions !== a.totalPoints && a.totalPoints > 0 && (
                              <div className="text-[10px] font-mono text-slate-500">
                                الدرجة: {a.score} / {a.totalPoints}
                              </div>
                            )}
                          </div>
                        ) : (
                          <span className="font-mono font-bold">
                            {a.score} / {a.totalPoints}
                          </span>
                        )}
                      </td>
                      <td className="p-3 whitespace-nowrap">
                        {stats.totalQuestions > 0 ? (
                          <div className="space-y-0.5">
                            <span
                              className={`inline-flex items-center px-2 py-0.5 rounded-md font-mono font-bold border ${
                                stats.wrongCount > 0
                                  ? 'bg-rose-50 dark:bg-rose-950/50 border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-200'
                                  : 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-200'
                              }`}
                            >
                              {stats.wrongCount} غلط
                            </span>
                            {stats.unansweredCount > 0 && (
                              <div className="text-[10px] text-slate-500">
                                (منها {stats.unansweredCount} لم يجب)
                              </div>
                            )}
                          </div>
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
                      <td className="p-3 whitespace-nowrap">
                        <div className="space-y-1">
                          <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[10px] font-bold inline-block">
                            {ATTEMPT_STATUS_LABELS[a.status]}
                          </span>
                          {a.antiCheatLocked && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-rose-100 dark:bg-rose-950/60 text-rose-800 dark:text-rose-200 text-[10px] font-bold">
                              <Lock className="w-3 h-3" aria-hidden="true" />
                              مغلقة: منع الغش
                            </span>
                          )}
                          {!a.antiCheatLocked && (a.aiCheatRiskScore || 0) >= 25 && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-purple-100 dark:bg-purple-950/60 text-purple-800 dark:text-purple-200 text-[10px] font-bold font-mono">
                              <ShieldAlert className="w-3 h-3" aria-hidden="true" />
                              اشتباه {a.aiCheatRiskScore}%
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="p-3 whitespace-nowrap text-slate-500">
                        {formatArabicDateTime(a.submittedAt || a.startedAt)}
                      </td>
                      <td className="p-3 whitespace-nowrap">
                        <div className="flex items-center justify-center gap-1.5">
                          <button
                            type="button"
                            data-testid={`attempt-preview-btn-${a.id}`}
                            onClick={() => setDetailAttempt(a)}
                            aria-label={`معاينة إجابات ${a.userFullName}`}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#0E2A47] hover:bg-[#1E3A8A] text-white text-[11px] font-bold cursor-pointer transition-colors"
                          >
                            <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>معاينة</span>
                          </button>
                          {a.antiCheatLocked && (
                            <button
                              type="button"
                              data-testid={`archive-unlock-btn-${a.id}`}
                              onClick={async () => {
                                try {
                                  await competitionsApi.adminUnlockAttempt(a.id, 'فك قفل من الأرشيف');
                                  setFeedback({ tone: 'ok', text: `تم فك القفل عن محاولة ${a.userFullName} وإعادة فتح المسابقة له.` });
                                  loadAttempts();
                                } catch (err) {
                                  setFeedback({
                                    tone: 'err',
                                    text: err instanceof Error ? err.message : 'تعذر فك القفل.',
                                  });
                                }
                              }}
                              title="فك قفل منع الغش وإعادة فتح المسابقة"
                              aria-label={`فك القفل عن محاولة ${a.userFullName}`}
                              className="p-1.5 rounded-lg text-emerald-700 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 cursor-pointer"
                            >
                              <Unlock className="w-4 h-4" aria-hidden="true" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              setDeleteTarget(a);
                              setDeleteReason('');
                            }}
                            aria-label={`حذف محاولة ${a.userFullName} وإتاحة إعادة الحل`}
                            className="p-1.5 rounded-lg text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" aria-hidden="true" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Attempt Detail Preview Modal */}
      {detailAttempt && (
        <AttemptPreviewModal
          attempt={detailAttempt}
          onClose={() => setDetailAttempt(null)}
          onUnlockAttempt={async (id) => {
            await competitionsApi.adminUnlockAttempt(id, 'فك قفل من معاينة المحاولة');
            setFeedback({ tone: 'ok', text: 'تم فك القفل وإعادة فتح المسابقة للمشارك.' });
            loadAttempts();
          }}
        />
      )}

      {/* Delete / Allow Retake Modal */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/65" role="dialog" aria-modal="true">
          <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-red-200 dark:border-red-900 rounded-2xl p-5 space-y-4 shadow-2xl">
            <h3 className="text-base font-bold text-red-700 dark:text-red-300">
              حذف محاولة لإتاحة إعادة الحل
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-400">
              سيتم حذف محاولة <strong>{deleteTarget.userFullName}</strong> في مسابقة{' '}
              <strong>{deleteTarget.competitionTitle}</strong> وتوثيق الحذف في سجل التدقيق.
            </p>
            <div>
              <label className="block text-xs font-bold mb-1">سبب الحذف (يُحفظ في سجل التدقيق)</label>
              <input
                type="text"
                value={deleteReason}
                onChange={(e) => setDeleteReason(e.target.value)}
                placeholder="مثال: انقطاع الإنترنت أثناء الحل"
                className="w-full px-3 py-2 text-xs bg-[#FCF9F2]/60 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setDeleteTarget(null)} className="px-4 py-2 text-xs font-bold rounded-xl border border-slate-300 cursor-pointer">
                إلغاء
              </button>
              <button type="button" onClick={handleDeleteConfirm} className="px-4 py-2 text-xs font-bold rounded-xl bg-red-600 text-white cursor-pointer">
                تأكيد الحذف
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
