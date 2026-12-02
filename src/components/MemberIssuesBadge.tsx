import React from 'react';
import { AlertTriangle, CheckCircle2, Filter, PhoneOff, UserX } from 'lucide-react';
import type { MemberDataIssue, MembersDataIssuesSummary } from '../utils/augustineLogic';

interface MemberIssuesBadgesProps {
  issues?: MemberDataIssue[];
}

export const MemberIssuesBadges: React.FC<MemberIssuesBadgesProps> = React.memo(({ issues }) => {
  if (!issues || issues.length === 0) return null;

  return (
    <div
      data-testid="member-data-issues"
      className="mt-1.5 flex flex-col gap-1"
      role="status"
      aria-label="مشاكل بيانات المخدوم"
    >
      {issues.map((issue, idx) => (
        <span
          key={`${issue.type}-${idx}`}
          data-issue-type={issue.type}
          className="inline-flex items-start gap-1.5 w-fit max-w-full px-2 py-0.5 rounded-md bg-red-50 dark:bg-red-950/50 border border-red-300/90 dark:border-red-800/80 text-[11px] font-bold text-red-700 dark:text-red-300 leading-snug"
        >
          <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-red-600 dark:text-red-400" aria-hidden="true" />
          <span>{issue.detail}</span>
        </span>
      ))}
    </div>
  );
});
MemberIssuesBadges.displayName = 'MemberIssuesBadges';

interface DataIssuesReviewBarProps {
  summary: MembersDataIssuesSummary;
  showIssuesOnly: boolean;
  onToggleShowIssuesOnly: () => void;
  contextLabel: string;
}

export const DataIssuesReviewBar: React.FC<DataIssuesReviewBarProps> = ({
  summary,
  showIssuesOnly,
  onToggleShowIssuesOnly,
  contextLabel,
}) => {
  if (summary.totalMembersWithIssues === 0) {
    return (
      <div
        data-testid="data-issues-review-bar"
        className="bg-emerald-50/80 dark:bg-emerald-950/25 border border-emerald-200/80 dark:border-emerald-900/60 rounded-2xl px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs"
      >
        <div className="flex items-center gap-2 text-emerald-800 dark:text-emerald-300 font-bold">
          <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>مراجعة البيانات ({contextLabel}): لا توجد أسماء مكررة أو أرقام ناقصة أو مفقودة</span>
        </div>
      </div>
    );
  }

  return (
    <div
      data-testid="data-issues-review-bar"
      className="bg-red-50/90 dark:bg-red-950/30 border-2 border-red-300/90 dark:border-red-800/80 rounded-2xl p-4 shadow-xs flex flex-wrap items-center justify-between gap-3"
    >
      <div className="space-y-1.5 min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center justify-center w-7 h-7 rounded-lg bg-red-600 text-white shadow-2xs shrink-0">
            <AlertTriangle className="w-4 h-4" aria-hidden="true" />
          </span>
          <h3 className="text-sm font-bold text-red-900 dark:text-red-200">
            مراجعة الأخطاء والمشاكل ({contextLabel}):{' '}
            <span className="font-mono tabular-nums text-red-700 dark:text-red-300">
              {summary.totalMembersWithIssues}
            </span>{' '}
            مخدوم يحتاج مراجعة
          </h3>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-[11px] font-bold">
          {summary.duplicateNameCount > 0 && (
            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md bg-white/90 dark:bg-slate-900/80 border border-red-200 dark:border-red-900 text-red-800 dark:text-red-300 tabular-nums">
              <UserX className="w-3.5 h-3.5 text-red-600" aria-hidden="true" />
              <span>أسماء مكررة: {summary.duplicateNameCount}</span>
            </span>
          )}
          {summary.missingPhoneCount > 0 && (
            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md bg-white/90 dark:bg-slate-900/80 border border-red-200 dark:border-red-900 text-red-800 dark:text-red-300 tabular-nums">
              <PhoneOff className="w-3.5 h-3.5 text-red-600" aria-hidden="true" />
              <span>بدون رقم هاتف: {summary.missingPhoneCount}</span>
            </span>
          )}
          {summary.invalidPhoneCount > 0 && (
            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md bg-white/90 dark:bg-slate-900/80 border border-red-200 dark:border-red-900 text-red-800 dark:text-red-300 tabular-nums">
              <AlertTriangle className="w-3.5 h-3.5 text-red-600" aria-hidden="true" />
              <span>أرقام ناقصة أو غير مطابقة: {summary.invalidPhoneCount}</span>
            </span>
          )}
        </div>
      </div>

      <button
        type="button"
        data-testid="toggle-issues-only-btn"
        aria-pressed={showIssuesOnly}
        onClick={onToggleShowIssuesOnly}
        className={`inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold rounded-xl border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
          showIssuesOnly
            ? 'bg-red-700 hover:bg-red-800 text-white border-red-700 shadow-xs'
            : 'bg-white dark:bg-slate-900 hover:bg-red-100/70 dark:hover:bg-red-950/60 text-red-800 dark:text-red-200 border-red-300 dark:border-red-800'
        }`}
      >
        <Filter className="w-3.5 h-3.5" aria-hidden="true" />
        <span>
          {showIssuesOnly
            ? 'إلغاء التصفية (عرض جميع المخدومين)'
            : `عرض الأخطاء فقط (${summary.totalMembersWithIssues})`}
        </span>
      </button>
    </div>
  );
};
