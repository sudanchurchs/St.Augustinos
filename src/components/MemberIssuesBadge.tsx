import React from 'react';
import {
  AlertTriangle,
  CalendarOff,
  CheckCircle2,
  Filter,
  PhoneOff,
  UserMinus,
  UserX,
} from 'lucide-react';
import type {
  MemberDataIssue,
  MemberIssueFilterCategory,
  MembersDataIssuesSummary,
} from '../utils/augustineLogic';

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
  activeIssueFilter?: MemberIssueFilterCategory;
  onSelectIssueFilter?: (category: MemberIssueFilterCategory) => void;
  contextLabel: string;
}

export const DataIssuesReviewBar: React.FC<DataIssuesReviewBarProps> = ({
  summary,
  showIssuesOnly,
  onToggleShowIssuesOnly,
  activeIssueFilter = 'all',
  onSelectIssueFilter,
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
          <span>
            مراجعة البيانات ({contextLabel}): لا توجد أسماء مكررة أو بيانات ناقصة أو أخطاء
          </span>
        </div>
      </div>
    );
  }

  const allCategoryItems: Array<{
    key: MemberIssueFilterCategory;
    count: number;
    label: string;
    icon: React.ReactNode;
  }> = [
    {
      key: 'duplicate_name',
      count: summary.duplicateNameCount,
      label: 'أسماء مكررة',
      icon: <UserX className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />,
    },
    {
      key: 'incomplete_name',
      count: summary.incompleteNameCount,
      label: 'أسماء غير ثلاثية',
      icon: <UserMinus className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />,
    },
    {
      key: 'missing_phone',
      count: summary.missingPhoneCount,
      label: 'بدون رقم هاتف',
      icon: <PhoneOff className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />,
    },
    {
      key: 'invalid_phone',
      count: summary.invalidPhoneCount,
      label: 'أرقام ناقصة أو غير مطابقة',
      icon: <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />,
    },
    {
      key: 'missing_birth_date',
      count: summary.missingBirthDateCount,
      label: 'بدون تاريخ ميلاد',
      icon: <CalendarOff className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />,
    },
    {
      key: 'invalid_birth_date',
      count: summary.invalidBirthDateCount,
      label: 'تاريخ ميلاد غير صحيح',
      icon: <CalendarOff className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />,
    },
  ];
  const categoryItems = allCategoryItems.filter((item) => item.count > 0);

  return (
    <div
      data-testid="data-issues-review-bar"
      className="bg-red-50/90 dark:bg-red-950/30 border-2 border-red-300/90 dark:border-red-800/80 rounded-2xl p-4 shadow-xs flex flex-wrap items-center justify-between gap-3"
    >
      <div className="space-y-2 min-w-0">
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

        <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-bold">
          {categoryItems.map((item) => {
            const isActive = showIssuesOnly && activeIssueFilter === item.key;
            if (onSelectIssueFilter) {
              return (
                <button
                  key={item.key}
                  type="button"
                  data-testid={`issue-filter-${item.key}`}
                  aria-pressed={isActive}
                  onClick={() => onSelectIssueFilter(item.key)}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md border tabular-nums transition-colors cursor-pointer ${
                    isActive
                      ? 'bg-red-700 text-white border-red-700 shadow-2xs'
                      : 'bg-white/90 dark:bg-slate-900/80 border-red-200 dark:border-red-900 text-red-800 dark:text-red-300 hover:bg-red-100/80 dark:hover:bg-red-950/60'
                  }`}
                >
                  <span className={isActive ? 'text-white' : 'text-red-600 dark:text-red-400'}>
                    {item.icon}
                  </span>
                  <span>
                    {item.label}: {item.count}
                  </span>
                </button>
              );
            }
            return (
              <span
                key={item.key}
                className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md bg-white/90 dark:bg-slate-900/80 border border-red-200 dark:border-red-900 text-red-800 dark:text-red-300 tabular-nums"
              >
                <span className="text-red-600 dark:text-red-400">{item.icon}</span>
                <span>
                  {item.label}: {item.count}
                </span>
              </span>
            );
          })}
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
