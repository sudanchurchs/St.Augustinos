import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  HelpCircle,
  Lock,
  ShieldAlert,
  Unlock,
  X,
  XCircle,
} from 'lucide-react';
import type { AttemptAnswerRecord, CompetitionAttempt } from '../../../types/competitions';
import {
  ATTEMPT_STATUS_LABELS,
  computeAttemptSummaryStats,
  formatArabicDateTime,
  formatCompetitionDuration,
  formatPercentDisplay,
  QUESTION_TYPE_LABELS,
} from '../../../utils/competitionsShared';
import { ANTI_CHEAT_RISK_LABELS } from '../../../utils/antiCheat';
import { QuestionImageBlock } from '../QuestionImageBlock';
import { StarRating } from '../StarRating';

interface AttemptPreviewModalProps {
  attempt: CompetitionAttempt;
  onClose: () => void;
  onUnlockAttempt?: (attemptId: string) => Promise<void> | void;
}

type AnswerFilter = 'all' | 'wrong' | 'correct';

function isAnswerUnanswered(ans: AttemptAnswerRecord): boolean {
  const val = ans.answer;
  if (!val) return true;
  if (val.type === 'mcq') return val.selectedOptionIds.length === 0;
  if (val.type === 'true_false') return typeof val.selectedBoolean !== 'boolean';
  if (val.type === 'table_matching') return Object.keys(val.rowSelections || {}).length === 0;
  if (val.type === 'text') return String(val.textAnswer || '').trim().length === 0;
  return true;
}

export const AttemptPreviewModal: React.FC<AttemptPreviewModalProps> = ({
  attempt,
  onClose,
  onUnlockAttempt,
}) => {
  const [filter, setFilter] = useState<AnswerFilter>('all');
  const [unlocking, setUnlocking] = useState(false);
  const stats = useMemo(() => computeAttemptSummaryStats(attempt), [attempt]);
  const violations = attempt.antiCheatViolations || [];
  const hasAntiCheatReport = Boolean(
    attempt.antiCheatLocked || violations.length > 0 || (attempt.aiCheatRiskScore || 0) > 0
  );

  const filteredAnswers = useMemo(() => {
    const rows = attempt.answers || [];
    if (filter === 'all') return rows.map((ans, index) => ({ ans, index }));
    if (filter === 'correct') {
      return rows
        .map((ans, index) => ({ ans, index }))
        .filter(({ ans }) => !ans.importedLabel && ans.isCorrect);
    }
    return rows
      .map((ans, index) => ({ ans, index }))
      .filter(({ ans }) => !ans.importedLabel && !ans.isCorrect);
  }, [attempt.answers, filter]);

  const percentLabel = formatPercentDisplay(stats.exactPercentage, attempt.percentage);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-950/70"
      role="dialog"
      aria-modal="true"
      aria-label={`معاينة إجابات ${attempt.userFullName}`}
      data-testid="attempt-preview-modal"
      onClick={onClose}
    >
      <div
        className="w-full max-w-3xl bg-white dark:bg-slate-900 border border-amber-200 dark:border-slate-700 rounded-2xl max-h-[90dvh] flex flex-col overflow-hidden shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="bg-gradient-to-l from-[#0E2A47] to-[#1E3A8A] text-white px-5 py-4 flex items-start justify-between gap-3">
          <div className="min-w-0 space-y-1">
            <h3 className="text-base font-bold break-words">
              معاينة إجابات: {attempt.userFullName}
            </h3>
            <p className="text-xs text-blue-100/90 flex flex-wrap items-center gap-x-3 gap-y-1">
              <span>{attempt.competitionTitle}</span>
              <span dir="ltr" className="font-mono">{attempt.userPhone}</span>
              <span className="inline-flex items-center gap-1">
                <Clock className="w-3.5 h-3.5" aria-hidden="true" />
                {formatCompetitionDuration(attempt.durationSeconds)}
              </span>
              <span>{formatArabicDateTime(attempt.submittedAt || attempt.startedAt)}</span>
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق المعاينة"
            className="p-1.5 rounded-lg hover:bg-white/15 cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        {/* Summary Stats Bar */}
        <div className="p-4 sm:p-5 bg-[#FCF9F2] dark:bg-slate-950 border-b border-amber-200/70 dark:border-slate-800 space-y-3">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900">
              <div className="text-[11px] font-bold text-emerald-700 dark:text-emerald-300">
                الإجابات الصحيحة
              </div>
              <div
                data-testid="preview-correct-count"
                className="text-lg font-mono font-bold text-emerald-800 dark:text-emerald-200 mt-0.5"
              >
                {stats.totalQuestions > 0
                  ? `${stats.correctCount} / ${stats.totalQuestions}`
                  : stats.correctCount}
              </div>
            </div>

            <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900">
              <div className="text-[11px] font-bold text-rose-700 dark:text-rose-300">
                الأخطاء
              </div>
              <div
                data-testid="preview-wrong-count"
                className="text-lg font-mono font-bold text-rose-800 dark:text-rose-200 mt-0.5"
              >
                {stats.wrongCount}
                {stats.unansweredCount > 0 && (
                  <span className="text-[10px] font-sans font-semibold text-rose-600 dark:text-rose-300 ms-1.5">
                    (منها {stats.unansweredCount} لم يجب)
                  </span>
                )}
              </div>
            </div>

            <div className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-amber-200/80 dark:border-slate-800">
              <div className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
                النسبة المئوية
              </div>
              <div
                data-testid="preview-percentage"
                className="text-lg font-mono font-bold text-[#0E2A47] dark:text-amber-100 mt-0.5"
              >
                {percentLabel}
              </div>
              {stats.totalQuestions !== attempt.totalPoints && attempt.totalPoints > 0 && (
                <div className="text-[10px] font-mono text-slate-500">
                  الدرجة: {attempt.score} / {attempt.totalPoints}
                </div>
              )}
            </div>

            <div className="p-3 rounded-xl bg-amber-50/80 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 flex flex-col justify-center min-w-0 overflow-hidden">
              <div className="text-[11px] font-bold text-[#8B6514] dark:text-amber-300 mb-1">
                التقييم بالنجوم
              </div>
              <StarRating stars={stats.stars} size="xs" showLabel className="flex-col items-start gap-1" />
            </div>
          </div>

          {stats.hasDetailedBreakdown && (
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                type="button"
                data-testid="preview-filter-all"
                onClick={() => setFilter('all')}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold border cursor-pointer transition-colors ${
                  filter === 'all'
                    ? 'bg-[#0E2A47] text-white border-[#0E2A47]'
                    : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-300 dark:border-slate-700'
                }`}
              >
                كل الأسئلة ({stats.totalQuestions})
              </button>
              <button
                type="button"
                data-testid="preview-filter-wrong"
                onClick={() => setFilter('wrong')}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold border cursor-pointer transition-colors ${
                  filter === 'wrong'
                    ? 'bg-rose-700 text-white border-rose-700'
                    : 'bg-white dark:bg-slate-900 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-900'
                }`}
              >
                الأخطاء فقط ({stats.wrongCount})
              </button>
              <button
                type="button"
                data-testid="preview-filter-correct"
                onClick={() => setFilter('correct')}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold border cursor-pointer transition-colors ${
                  filter === 'correct'
                    ? 'bg-emerald-700 text-white border-emerald-700'
                    : 'bg-white dark:bg-slate-900 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-900'
                }`}
              >
                الصحيحة فقط ({stats.correctCount})
              </button>
              <span className="ms-auto text-[11px] font-semibold text-slate-500">
                الحالة: {ATTEMPT_STATUS_LABELS[attempt.status]}
              </span>
            </div>
          )}
        </div>

        {/* Questions Detail Body */}
        <div className="p-4 sm:p-5 overflow-y-auto space-y-3 flex-1">
          {hasAntiCheatReport && (
            <div
              data-testid="preview-anticheat-report"
              className={`rounded-xl border p-4 space-y-2.5 text-xs ${
                attempt.antiCheatLocked
                  ? 'bg-rose-50 dark:bg-rose-950/40 border-rose-300 dark:border-rose-800'
                  : 'bg-purple-50/70 dark:bg-purple-950/30 border-purple-200 dark:border-purple-800'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 font-bold text-rose-800 dark:text-rose-200">
                  {attempt.antiCheatLocked ? (
                    <Lock className="w-4 h-4 shrink-0" aria-hidden="true" />
                  ) : (
                    <ShieldAlert className="w-4 h-4 shrink-0 text-purple-700 dark:text-purple-300" aria-hidden="true" />
                  )}
                  <span>
                    {attempt.antiCheatLocked
                      ? 'تم إغلاق المحاولة بسبب مخالفة نظام منع الغش'
                      : 'تقرير نظام منع الغش والتحليل الذكي'}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="px-2 py-0.5 rounded-md bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 font-mono font-bold text-[11px]">
                    اشتباه AI: {attempt.aiCheatRiskScore || 0}% (
                    {ANTI_CHEAT_RISK_LABELS[attempt.aiCheatRiskLevel || 'low']})
                  </span>
                  {attempt.antiCheatLocked && onUnlockAttempt && (
                    <button
                      type="button"
                      disabled={unlocking}
                      data-testid="preview-unlock-attempt-btn"
                      onClick={async () => {
                        setUnlocking(true);
                        try {
                          await onUnlockAttempt(attempt.id);
                          onClose();
                        } finally {
                          setUnlocking(false);
                        }
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-[11px] font-bold cursor-pointer disabled:opacity-60"
                    >
                      <Unlock className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>{unlocking ? 'جاري فك القفل...' : 'فك القفل وإعادة الفتح'}</span>
                    </button>
                  )}
                </div>
              </div>

              {attempt.antiCheatLockReason && (
                <p className="text-[11px] font-semibold text-rose-700 dark:text-rose-300">
                  {attempt.antiCheatLockReason}
                </p>
              )}

              {attempt.aiCheatFlags && attempt.aiCheatFlags.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {attempt.aiCheatFlags.map((flag, i) => (
                    <span
                      key={i}
                      className="px-2 py-0.5 rounded-md bg-white/90 dark:bg-slate-900 border border-rose-200 dark:border-rose-800 text-[10px] font-bold text-rose-800 dark:text-rose-200"
                    >
                      {flag}
                    </span>
                  ))}
                </div>
              )}

              {violations.length > 0 && (
                <div className="space-y-1 pt-1 border-t border-rose-200/70 dark:border-rose-900/70">
                  <div className="text-[10px] font-bold text-slate-600 dark:text-slate-300">
                    سجل المخالفات المرصودة ({violations.length}):
                  </div>
                  <div className="max-h-36 overflow-y-auto space-y-1">
                    {violations.map((v, i) => (
                      <div
                        key={v.id || i}
                        className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-white/80 dark:bg-slate-900 text-[10px]"
                      >
                        <span className="font-bold text-slate-800 dark:text-slate-200">
                          {i + 1}. {v.label}
                          {v.detail ? ` — ${v.detail}` : ''}
                          {v.questionIndex ? ` (س${v.questionIndex})` : ''}
                        </span>
                        <span className="text-slate-500 font-mono">
                          {formatArabicDateTime(v.timestamp)}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {!attempt.answers || attempt.answers.length === 0 ? (
            <div className="p-8 text-center text-xs font-semibold text-slate-500 bg-slate-50 dark:bg-slate-950 rounded-xl border border-dashed border-slate-300 dark:border-slate-700">
              {attempt.status === 'in_progress'
                ? 'المتسابق لم يسلّم المحاولة بعد — لا توجد تفاصيل إجابات مكتملة.'
                : 'لا توجد تفاصيل إجابات مسجّلة لهذه المحاولة (قد تكون مستوردة بدون تفصيل الأسئلة).'}
            </div>
          ) : filteredAnswers.length === 0 ? (
            <div className="p-8 text-center text-xs font-bold text-emerald-700 dark:text-emerald-300 bg-emerald-50/70 dark:bg-emerald-950/30 rounded-xl border border-emerald-200 dark:border-emerald-900">
              {filter === 'wrong'
                ? 'ممتاز! لا توجد أي أخطاء — جميع الإجابات صحيحة 🎉'
                : 'لا توجد إجابات مطابقة لهذا الفلتر.'}
            </div>
          ) : (
            filteredAnswers.map(({ ans, index }) => {
              const snap = ans.snapshot;
              const unanswered = !ans.importedLabel && isAnswerUnanswered(ans);
              const isPartial =
                !ans.isCorrect &&
                !unanswered &&
                (ans.isPartiallyCorrect || (ans.earnedPoints > 0 && ans.earnedPoints < ans.maxPoints));

              return (
                <div
                  key={`${ans.questionId}-${index}`}
                  data-testid={`preview-question-${index + 1}`}
                  className={`rounded-xl border p-4 space-y-2.5 text-xs ${
                    ans.importedLabel
                      ? 'bg-slate-50/70 dark:bg-slate-950 border-slate-200 dark:border-slate-800'
                      : ans.isCorrect
                      ? 'bg-emerald-50/40 dark:bg-emerald-950/20 border-emerald-300 dark:border-emerald-800'
                      : isPartial
                      ? 'bg-amber-50/50 dark:bg-amber-950/20 border-amber-300 dark:border-amber-800'
                      : 'bg-rose-50/50 dark:bg-rose-950/20 border-rose-300 dark:border-rose-800'
                  }`}
                >
                  {/* Question Header */}
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="space-y-1 min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-bold">
                        <span className="px-2 py-0.5 rounded bg-[#0E2A47] text-[#F2D17B] font-mono">
                          س{index + 1}
                        </span>
                        {!ans.importedLabel && (
                          <span className="text-slate-500 dark:text-slate-400">
                            {QUESTION_TYPE_LABELS[snap.type]}
                          </span>
                        )}
                        {!ans.importedLabel && (
                          <span
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md ${
                              ans.isCorrect
                                ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-200'
                                : isPartial
                                ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-200'
                                : unanswered
                                ? 'bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                                : 'bg-rose-100 text-rose-800 dark:bg-rose-950/70 dark:text-rose-200'
                            }`}
                          >
                            {ans.isCorrect ? (
                              <>
                                <CheckCircle2 className="w-3 h-3" aria-hidden="true" />
                                <span>إجابة صحيحة</span>
                              </>
                            ) : isPartial ? (
                              <>
                                <AlertCircle className="w-3 h-3" aria-hidden="true" />
                                <span>صحيحة جزئياً</span>
                              </>
                            ) : unanswered ? (
                              <>
                                <HelpCircle className="w-3 h-3" aria-hidden="true" />
                                <span>لم يُجب</span>
                              </>
                            ) : (
                              <>
                                <XCircle className="w-3 h-3" aria-hidden="true" />
                                <span>إجابة خاطئة</span>
                              </>
                            )}
                          </span>
                        )}
                      </div>
                      <p className="text-sm font-bold text-[#0E2A47] dark:text-slate-100 leading-relaxed">
                        {ans.importedLabel || snap.text}
                      </p>
                    </div>
                    {!ans.importedLabel && (
                      <span className="shrink-0 px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono font-bold">
                        {ans.earnedPoints} / {ans.maxPoints}
                      </span>
                    )}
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
                    <div className="p-2.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                      إجابة المتسابق: <strong>{ans.importedResponse || '—'}</strong>
                    </div>
                  )}

                  {/* MCQ Details */}
                  {!ans.importedLabel && snap.type === 'mcq' && (
                    <div className="space-y-1.5 pt-1">
                      {(snap.options || []).map((opt) => {
                        const selected =
                          ans.answer?.type === 'mcq' &&
                          ans.answer.selectedOptionIds.includes(opt.id);
                        const correct = (snap.correctOptionIds || []).includes(opt.id);
                        return (
                          <div
                            key={opt.id}
                            className={`px-3 py-2 rounded-lg border flex items-center justify-between gap-2 ${
                              correct && selected
                                ? 'bg-emerald-100/80 dark:bg-emerald-950/60 border-emerald-400 text-emerald-950 dark:text-emerald-100 font-bold'
                                : correct
                                ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-300 dark:border-emerald-800 text-emerald-900 dark:text-emerald-200 font-bold'
                                : selected
                                ? 'bg-rose-100/80 dark:bg-rose-950/60 border-rose-400 text-rose-950 dark:text-rose-100 font-bold'
                                : 'bg-white/70 dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400'
                            }`}
                          >
                            <span>{opt.text}</span>
                            <span className="text-[11px] shrink-0 font-bold">
                              {correct && selected
                                ? '✓ اختيار المتسابق (صحيح)'
                                : correct
                                ? '✓ الإجابة الصحيحة'
                                : selected
                                ? '✗ اختيار المتسابق (خطأ)'
                                : ''}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {/* True/False Details */}
                  {!ans.importedLabel && snap.type === 'true_false' && (
                    <div className="flex flex-wrap gap-2 pt-1">
                      <span
                        className={`px-3 py-1.5 rounded-lg border font-bold ${
                          ans.isCorrect
                            ? 'bg-emerald-100 dark:bg-emerald-950/60 border-emerald-300 text-emerald-900 dark:text-emerald-200'
                            : unanswered
                            ? 'bg-slate-100 dark:bg-slate-800 border-slate-300 text-slate-700 dark:text-slate-300'
                            : 'bg-rose-100 dark:bg-rose-950/60 border-rose-300 text-rose-900 dark:text-rose-200'
                        }`}
                      >
                        إجابة المتسابق:{' '}
                        {ans.answer?.type === 'true_false' &&
                        typeof ans.answer.selectedBoolean === 'boolean'
                          ? ans.answer.selectedBoolean
                            ? 'صح'
                            : 'خطأ'
                          : 'لم يُجب'}
                      </span>
                      <span className="px-3 py-1.5 rounded-lg border border-emerald-300 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-900 dark:text-emerald-200 font-bold">
                        الإجابة الصحيحة: {snap.correctBoolean ? 'صح' : 'خطأ'}
                      </span>
                    </div>
                  )}

                  {/* Table/Matching Details */}
                  {!ans.importedLabel && snap.type === 'table_matching' && (
                    <div className="overflow-x-auto pt-1">
                      <table className="w-full text-xs border-collapse bg-white dark:bg-slate-900 rounded-lg overflow-hidden border border-slate-200 dark:border-slate-800">
                        <thead className="bg-slate-100 dark:bg-slate-800">
                          <tr>
                            <th className="p-2 text-start font-bold">العبارة</th>
                            <th className="p-2 text-start font-bold">إجابة المتسابق</th>
                            <th className="p-2 text-start font-bold">الإجابة الصحيحة</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                          {(snap.rows || []).map((row) => {
                            const pickedId =
                              ans.answer?.type === 'table_matching'
                                ? ans.answer.rowSelections?.[row.id]
                                : undefined;
                            const pickedText =
                              (snap.choices || []).find((c) => c.id === pickedId)?.text || 'لم يُجب';
                            const correctText =
                              (snap.choices || []).find((c) => c.id === row.correctChoiceId)?.text || '—';
                            const rowOk = Boolean(pickedId && pickedId === row.correctChoiceId);
                            return (
                              <tr key={row.id}>
                                <td className="p-2 font-semibold">{row.prompt}</td>
                                <td
                                  className={`p-2 font-bold ${
                                    rowOk
                                      ? 'text-emerald-700 dark:text-emerald-300'
                                      : 'text-rose-700 dark:text-rose-300'
                                  }`}
                                >
                                  {rowOk ? '✓ ' : '✗ '}
                                  {pickedText}
                                </td>
                                <td className="p-2 font-bold text-emerald-700 dark:text-emerald-300">
                                  {correctText}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}

                  {/* Written / Text Answer Details */}
                  {!ans.importedLabel && snap.type === 'text' && (
                    <div className="space-y-1.5 pt-1">
                      <div
                        className={`px-3 py-2 rounded-lg border font-bold ${
                          ans.isCorrect
                            ? 'bg-emerald-100/80 dark:bg-emerald-950/60 border-emerald-400 text-emerald-950 dark:text-emerald-100'
                            : unanswered
                            ? 'bg-slate-100 dark:bg-slate-800 border-slate-300 text-slate-700 dark:text-slate-300'
                            : 'bg-rose-100/80 dark:bg-rose-950/60 border-rose-400 text-rose-950 dark:text-rose-100'
                        }`}
                      >
                        إجابة المتسابق:{' '}
                        <span>
                          {ans.answer?.type === 'text' && ans.answer.textAnswer.trim()
                            ? ans.answer.textAnswer
                            : 'لم يُجب'}
                        </span>
                      </div>
                      <div className="px-3 py-2 rounded-lg border border-emerald-300 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-900 dark:text-emerald-200 font-bold">
                        الإجابة الصحيحة: {snap.correctText || '—'}
                        {snap.acceptedAnswers && snap.acceptedAnswers.length > 0 && (
                          <div className="text-[11px] font-normal mt-0.5 text-emerald-800 dark:text-emerald-300">
                            إجابات بديلة مقبولة: {snap.acceptedAnswers.join(' · ')}
                          </div>
                        )}
                      </div>
                    </div>
                  )}

                  {/* Optional Explanation / Bible Verse */}
                  {!ans.importedLabel && snap.explanation && (
                    <div className="p-2.5 rounded-lg bg-amber-50/80 dark:bg-slate-900 border border-amber-200/70 dark:border-slate-700 text-[11px] text-[#7A5509] dark:text-amber-200">
                      <strong>الشرح / الشاهد:</strong> {snap.explanation}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3 border-t border-amber-200/70 dark:border-slate-800 bg-[#FCF9F2]/60 dark:bg-slate-950 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="px-5 py-2 rounded-xl bg-[#0E2A47] text-white text-xs font-bold cursor-pointer"
          >
            إغلاق
          </button>
        </div>
      </div>
    </div>
  );
};
