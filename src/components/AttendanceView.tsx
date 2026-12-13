import React, { useCallback, useDeferredValue, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  CalendarOff,
  Check,
  CheckCircle2,
  Clock,
  Pencil,
  PhoneOff,
  Search,
  Trash2,
  UserCheck,
  UserPlus,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { useProgressiveSlice } from '../hooks/useProgressiveSlice';
import type { Gender, Member } from '../types/app';
import {
  buildAttendanceSummaryMap,
  buildMembersDataIssuesMap,
  buildOrderedAttendanceForDate,
  computeTodayAttendanceStats,
  formatTimeWithSecondsFromUTC,
  getAttendanceVisibleMembersForUser,
  matchesMemberIssueFilter,
  matchesMemberSearch,
  summarizeMembersDataIssues,
  type MemberDataIssue,
  type MemberIssueFilterCategory,
} from '../utils/augustineLogic';
import { InteractiveCalendarPopover } from './InteractiveCalendarPopover';
import { MemberFormModal } from './MemberFormModal';
import { DataIssuesReviewBar, MemberIssuesBadges } from './MemberIssuesBadge';
import { PhoneCell } from './PhoneCell';

interface AttendanceViewProps {
  mode: 'register' | 'today';
}

interface AttendanceRegisterRowProps {
  member: Member;
  isPresent: boolean;
  lastDateUTC: string | null;
  totalCount: number;
  canTakeAttendanceNow: boolean;
  canEditMemberData: boolean;
  canEditThisRow: boolean;
  issues?: MemberDataIssue[];
  isEditingBirth: boolean;
  draftBirthDate: string;
  activeDate: string;
  onToggleAttendance: (memberId: string, dateUTC: string) => void;
  onStartEditBirthDate: (member: Member) => void;
  onDraftBirthDateChange: (value: string) => void;
  onSaveBirthDate: (member: Member) => void;
  onCancelEditBirthDate: () => void;
  onOpenEditMember: (member: Member) => void;
  onRequestDeleteMember: (member: Member) => void;
}

const AttendanceRegisterRow: React.FC<AttendanceRegisterRowProps> = React.memo(
  ({
    member: m,
    isPresent,
    lastDateUTC,
    totalCount,
    canTakeAttendanceNow,
    canEditMemberData,
    canEditThisRow,
    issues,
    isEditingBirth,
    draftBirthDate,
    activeDate,
    onToggleAttendance,
    onStartEditBirthDate,
    onDraftBirthDateChange,
    onSaveBirthDate,
    onCancelEditBirthDate,
    onOpenEditMember,
    onRequestDeleteMember,
  }) => {
    const hasIssues = Boolean(issues && issues.length > 0);
    const hasMissingPhone = Boolean(issues?.some((i) => i.type === 'missing_phone'));
    const hasInvalidPhone = Boolean(
      issues?.some(
        (i) =>
          i.type === 'phone_short' ||
          i.type === 'phone_long' ||
          i.type === 'phone_invalid_format'
      )
    );
    const hasMissingBirthDate = Boolean(issues?.some((i) => i.type === 'missing_birth_date'));
    const hasInvalidBirthDate = Boolean(issues?.some((i) => i.type === 'invalid_birth_date'));

    return (
      <tr
        data-testid={`attendance-row-${m.id}`}
        data-has-issues={hasIssues ? 'true' : 'false'}
        className={`transition-colors ${
          hasIssues
            ? isPresent
              ? 'bg-emerald-50/45 dark:bg-emerald-950/20 border-s-4 border-s-red-500'
              : 'bg-red-50/45 dark:bg-red-950/15 hover:bg-red-50/75 dark:hover:bg-red-950/25 border-s-4 border-s-red-500'
            : isPresent
            ? 'bg-emerald-50/50 dark:bg-emerald-950/20'
            : 'hover:bg-amber-50/30 dark:hover:bg-slate-800/40'
        }`}
      >
        {canTakeAttendanceNow && (
          <td className="py-3 px-4 text-center">
            <button
              type="button"
              role="checkbox"
              aria-checked={isPresent}
              aria-label={`تسجيل حضور ${m.fullName}`}
              onClick={() => onToggleAttendance(m.id, activeDate)}
              className={`inline-flex items-center justify-center w-9 h-9 rounded-xl border-2 transition-colors cursor-pointer ${
                isPresent
                  ? 'bg-emerald-600 border-emerald-600 text-white shadow-xs'
                  : 'bg-white dark:bg-slate-950 border-slate-300 dark:border-slate-600 text-transparent hover:border-emerald-500'
              }`}
            >
              <Check className="w-5 h-5 stroke-[3]" aria-hidden="true" />
            </button>
          </td>
        )}

        <td className="py-3 px-4">
          <div className="flex items-center gap-1.5">
            {hasIssues && (
              <AlertTriangle
                className="w-4 h-4 text-red-600 dark:text-red-400 shrink-0"
                aria-hidden="true"
              />
            )}
            <p className="font-bold text-[#0E2A47] dark:text-slate-100">{m.fullName}</p>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {m.gender === 'male' ? 'شباب' : 'شابات'}
            {m.stage ? ` · ${m.stage}` : ''}
          </p>
          <MemberIssuesBadges issues={issues} />
        </td>

        <td className="py-3 px-4 w-[224px] whitespace-nowrap">
          {hasMissingPhone ? (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-red-100/80 dark:bg-red-950/50 border border-red-300/90 dark:border-red-800 text-xs font-bold text-red-700 dark:text-red-300">
              <PhoneOff className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>بدون رقم هاتف</span>
            </span>
          ) : (
            <div
              className={
                hasInvalidPhone
                  ? 'inline-flex items-center gap-1.5 px-2 py-1 rounded-lg bg-red-100/70 dark:bg-red-950/50 border border-red-300/90 dark:border-red-800'
                  : ''
              }
            >
              <PhoneCell phone={m.phone} memberName={m.fullName} />
            </div>
          )}
        </td>

        <td className="py-3 px-4 whitespace-nowrap">
          {isEditingBirth && canEditThisRow ? (
            <div className="flex items-center gap-1.5">
              <input
                type="date"
                value={draftBirthDate}
                onChange={(e) => onDraftBirthDateChange(e.target.value)}
                aria-label={`تعديل تاريخ ميلاد ${m.fullName}`}
                className="px-2 py-1 text-xs font-mono bg-[#FCF9F2] dark:bg-slate-950 border border-amber-300 dark:border-slate-600 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#1E3A8A]"
              />
              <button
                type="button"
                onClick={() => onSaveBirthDate(m)}
                aria-label={`حفظ تاريخ ميلاد ${m.fullName}`}
                className="px-2.5 py-1 text-[11px] font-bold bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg cursor-pointer"
              >
                حفظ
              </button>
              <button
                type="button"
                onClick={onCancelEditBirthDate}
                aria-label="إلغاء تعديل تاريخ الميلاد"
                className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 rounded-lg cursor-pointer"
              >
                <X className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>
          ) : m.birthDate ? (
            <div
              className={`inline-flex items-center gap-1.5 ${
                hasInvalidBirthDate
                  ? 'px-2 py-0.5 rounded-lg bg-red-100/80 dark:bg-red-950/50 border border-red-300/90 dark:border-red-800'
                  : ''
              }`}
            >
              <span
                className={`font-mono tabular-nums text-xs ${
                  hasInvalidBirthDate
                    ? 'font-bold text-red-700 dark:text-red-300'
                    : 'text-slate-700 dark:text-slate-300'
                }`}
              >
                {m.birthDate}
              </span>
              {canEditThisRow && (
                <button
                  type="button"
                  onClick={() => onStartEditBirthDate(m)}
                  aria-label={`تعديل تاريخ ميلاد ${m.fullName}`}
                  className="p-1 rounded-md text-slate-400 hover:text-[#1E3A8A] dark:hover:text-[#F2D17B] hover:bg-amber-50 dark:hover:bg-slate-800 cursor-pointer"
                >
                  <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              )}
            </div>
          ) : canEditThisRow ? (
            <button
              type="button"
              onClick={() => onStartEditBirthDate(m)}
              aria-label={`إضافة تاريخ ميلاد ${m.fullName}`}
              className={`inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-bold rounded-lg transition-colors cursor-pointer border ${
                hasMissingBirthDate
                  ? 'text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/40 border-red-300/90 dark:border-red-800 hover:bg-red-100 dark:hover:bg-red-900/40'
                  : 'text-amber-800 dark:text-amber-200 bg-amber-50 dark:bg-amber-950/40 border-amber-300/80 dark:border-amber-800/70 hover:bg-amber-100 dark:hover:bg-amber-900/40'
              }`}
            >
              {hasMissingBirthDate ? (
                <CalendarOff className="w-3 h-3" aria-hidden="true" />
              ) : (
                <Calendar className="w-3 h-3" aria-hidden="true" />
              )}
              <span>إضافة تاريخ ميلاد</span>
            </button>
          ) : hasMissingBirthDate ? (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-red-100/80 dark:bg-red-950/50 border border-red-300/90 dark:border-red-800 text-[11px] font-bold text-red-700 dark:text-red-300">
              <CalendarOff className="w-3 h-3 shrink-0" aria-hidden="true" />
              <span>بدون تاريخ ميلاد</span>
            </span>
          ) : (
            <span className="text-xs text-slate-400">—</span>
          )}
        </td>

        <td className="py-3 px-4 font-mono tabular-nums text-xs text-slate-600 dark:text-slate-400 hidden md:table-cell whitespace-nowrap">
          {lastDateUTC || '—'}
        </td>

        <td className="py-3 px-4 text-center">
          <span className="font-mono tabular-nums font-bold text-sm text-[#1E3A8A] dark:text-amber-300">
            {totalCount}
          </span>
        </td>

        {canEditMemberData && (
          <td className="py-3 px-4 text-center whitespace-nowrap">
            {canEditThisRow ? (
              <div className="inline-flex items-center justify-center gap-1.5">
                <button
                  type="button"
                  onClick={() => onOpenEditMember(m)}
                  aria-label={`تعديل بيانات ${m.fullName}`}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-bold text-[#0E2A47] dark:text-amber-200 bg-amber-50 dark:bg-slate-800 hover:bg-amber-100 dark:hover:bg-slate-700 border border-amber-200/80 dark:border-slate-700 rounded-lg transition-colors cursor-pointer"
                >
                  <Pencil className="w-3.5 h-3.5 text-[#C99B3B]" aria-hidden="true" />
                  <span>تعديل</span>
                </button>
                <button
                  type="button"
                  onClick={() => onRequestDeleteMember(m)}
                  aria-label={`حذف بيانات ${m.fullName}`}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-bold text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/40 hover:bg-red-100 dark:hover:bg-red-950/70 border border-red-200/80 dark:border-red-900/70 rounded-lg transition-colors cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>حذف</span>
                </button>
              </div>
            ) : (
              <span className="text-xs text-slate-400">—</span>
            )}
          </td>
        )}
      </tr>
    );
  }
);
AttendanceRegisterRow.displayName = 'AttendanceRegisterRow';

export const AttendanceView: React.FC<AttendanceViewProps> = ({ mode }) => {
  const {
    currentUser,
    members,
    attendanceRecords,
    todayUTC,
    addMember,
    updateMember,
    deleteMember,
    toggleAttendance,
    quickManualCheckIn,
  } = useApp();

  const [selectedDate, setSelectedDate] = useState<string>(todayUTC);
  const [search, setSearch] = useState('');
  const deferredSearch = useDeferredValue(search);
  const [manualMemberName, setManualMemberName] = useState('');
  const [adminGenderFilter, setAdminGenderFilter] = useState<'all' | Gender>('all');
  const [showIssuesOnly, setShowIssuesOnly] = useState(false);
  const [activeIssueFilter, setActiveIssueFilter] = useState<MemberIssueFilterCategory>('all');

  // Add / Edit / Delete Member Modal state (inside تسجيل الحضور, permission-gated)
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [editingMember, setEditingMember] = useState<Member | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Member | null>(null);

  // Inline Birth Date editing state inside تسجيل الحضور
  const [editingBirthMemberId, setEditingBirthMemberId] = useState<string | null>(null);
  const [draftBirthDate, setDraftBirthDate] = useState('');

  // Reset date automatically to today's UTC date when switching mode or mounting
  useEffect(() => {
    setSelectedDate(todayUTC);
  }, [mode, todayUTC]);

  const isAdmin = currentUser?.role === 'admin';
  const canTakeCrossGenderAttendance = Boolean(
    isAdmin || currentUser?.canTakeAttendanceAllGenders
  );
  const canTakeAttendanceNow = Boolean(
    isAdmin || currentUser?.canTakeAttendance || currentUser?.canTakeAttendanceAllGenders
  );
  const canAddNewMember = Boolean(isAdmin || currentUser?.canAddMembers);
  const canEditMemberData = Boolean(isAdmin || currentUser?.canEditMembers);
  const canReviewIssues = Boolean(isAdmin || currentUser?.canReviewIssuesInAttendance);

  // Realtime permission revocation safety: immediately close open Add/Edit/Delete modals and reset filters if Admin revokes permission
  useEffect(() => {
    if (!canAddNewMember && addModalOpen && !editingMember) {
      setAddModalOpen(false);
    }
    if (!canEditMemberData && editingMember) {
      setEditingMember(null);
      setAddModalOpen(false);
    }
    if (!canEditMemberData && deleteTarget) {
      setDeleteTarget(null);
    }
    if (!canReviewIssues && showIssuesOnly) {
      setShowIssuesOnly(false);
      setActiveIssueFilter('all');
    }
    if (!canTakeCrossGenderAttendance && adminGenderFilter !== 'all') {
      setAdminGenderFilter('all');
    }
  }, [
    canAddNewMember,
    canEditMemberData,
    canReviewIssues,
    canTakeCrossGenderAttendance,
    addModalOpen,
    editingMember,
    deleteTarget,
    showIssuesOnly,
    adminGenderFilter,
  ]);

  const activeDate = mode === 'today' ? todayUTC : selectedDate;

  const highlightedDates = useMemo(() => {
    const s = new Set<string>();
    for (const r of attendanceRecords) s.add(r.dateUTC);
    return s;
  }, [attendanceRecords]);

  // Single O(R) pass instead of scanning attendanceRecords for every member row
  const attendanceSummaryMap = useMemo(
    () => buildAttendanceSummaryMap(attendanceRecords),
    [attendanceRecords]
  );

  const visibleMembers = useMemo(
    () =>
      currentUser
        ? getAttendanceVisibleMembersForUser(
            members,
            currentUser,
            canTakeCrossGenderAttendance ? adminGenderFilter : 'all'
          )
        : [],
    [members, currentUser, canTakeCrossGenderAttendance, adminGenderFilter]
  );

  // Full attendance-permitted scope for KPI breakdown (ignores adminGenderFilter so Youth + Young Women cards stay accurate)
  const kpiScopedMembers = useMemo(
    () => (currentUser ? getAttendanceVisibleMembersForUser(members, currentUser, 'all') : []),
    [members, currentUser]
  );

  const liveStats = useMemo(
    () => computeTodayAttendanceStats(kpiScopedMembers, attendanceRecords, activeDate),
    [kpiScopedMembers, attendanceRecords, activeDate]
  );

  // Audit against full database (when permission enabled) so cross-list duplicate names are caught accurately
  const dataIssuesMap = useMemo(
    () => (canReviewIssues ? buildMembersDataIssuesMap(members) : new Map<string, MemberDataIssue[]>()),
    [canReviewIssues, members]
  );

  const issuesSummary = useMemo(
    () => (canReviewIssues ? summarizeMembersDataIssues(visibleMembers, dataIssuesMap) : null),
    [canReviewIssues, visibleMembers, dataIssuesMap]
  );

  // `members` is already maintained in alphabetical order by AppContext, so avoid O(N log N) re-sort
  const filteredMembers = useMemo(() => {
    const base =
      canReviewIssues && showIssuesOnly
        ? visibleMembers.filter((m) =>
            matchesMemberIssueFilter(dataIssuesMap.get(m.id), activeIssueFilter)
          )
        : visibleMembers;
    if (!deferredSearch.trim()) return base;
    return base.filter((m) => matchesMemberSearch(m, deferredSearch));
  }, [
    visibleMembers,
    deferredSearch,
    canReviewIssues,
    showIssuesOnly,
    activeIssueFilter,
    dataIssuesMap,
  ]);

  const todayRecordsByMember = useMemo(() => {
    const map = new Map<string, { timestampUTC: string; recordedByName: string }>();
    for (const r of attendanceRecords) {
      if (r.dateUTC === activeDate) {
        map.set(r.memberId, {
          timestampUTC: r.timestampUTC,
          recordedByName: r.recordedByName,
        });
      }
    }
    return map;
  }, [attendanceRecords, activeDate]);

  const orderedPresentEntries = useMemo(
    () =>
      currentUser
        ? buildOrderedAttendanceForDate({
            records: attendanceRecords,
            members,
            dateUTC: activeDate,
            user: currentUser,
            adminGenderFilter: canTakeCrossGenderAttendance ? adminGenderFilter : 'all',
            searchQuery: deferredSearch,
            allowCrossGender: canTakeCrossGenderAttendance,
          })
        : [],
    [
      attendanceRecords,
      members,
      activeDate,
      currentUser,
      canTakeCrossGenderAttendance,
      adminGenderFilter,
      deferredSearch,
    ]
  );

  const totalPresentInScope = useMemo(() => {
    let count = 0;
    for (const m of visibleMembers) {
      if (todayRecordsByMember.has(m.id)) count += 1;
    }
    return count;
  }, [visibleMembers, todayRecordsByMember]);

  const registerSlice = useProgressiveSlice(filteredMembers, {
    initialCount: 50,
    step: 50,
    resetKey: `${mode}|${adminGenderFilter}|${deferredSearch}|${showIssuesOnly}|${activeIssueFilter}`,
  });

  const todaySlice = useProgressiveSlice(orderedPresentEntries, {
    initialCount: 50,
    step: 50,
    resetKey: `${mode}|${activeDate}|${adminGenderFilter}|${deferredSearch}`,
  });

  const handleManualCheckInSubmit = useCallback(
    (e: React.FormEvent) => {
      e.preventDefault();
      const res = quickManualCheckIn(manualMemberName, activeDate);
      if (res.status !== 'invalid') {
        setManualMemberName('');
      }
    },
    [quickManualCheckIn, manualMemberName, activeDate]
  );

  const handleStartEditBirthDate = useCallback((m: Member) => {
    setEditingBirthMemberId(m.id);
    setDraftBirthDate(m.birthDate || '');
  }, []);

  const handleCancelEditBirthDate = useCallback(() => {
    setEditingBirthMemberId(null);
    setDraftBirthDate('');
  }, []);

  const handleSaveBirthDate = useCallback(
    (m: Member) => {
      const res = updateMember({
        ...m,
        birthDate: draftBirthDate.trim(),
      });
      if (res.ok) {
        setEditingBirthMemberId(null);
        setDraftBirthDate('');
      }
    },
    [updateMember, draftBirthDate]
  );

  const handleOpenEditMember = useCallback((m: Member) => {
    setEditingMember(m);
    setAddModalOpen(true);
  }, []);

  const handleRequestDeleteMember = useCallback((m: Member) => {
    setDeleteTarget(m);
  }, []);

  if (!currentUser) return null;

  const attendancePct =
    visibleMembers.length > 0
      ? Math.round((totalPresentInScope / visibleMembers.length) * 100)
      : 0;

  return (
    <div className="space-y-6">
      {/* Vibrant Header Banner */}
      <div className="bg-gradient-to-l from-[#0E2A47] via-[#163B6B] to-[#1E3A8A] text-white rounded-2xl p-5 sm:p-6 shadow-md">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-xl sm:text-2xl font-bold">
              {mode === 'register' ? 'تسجيل الحضور اليومي' : 'حضور اليوم المباشر'}
            </h2>
            {isAdmin ? (
              <p className="text-xs sm:text-sm text-blue-100/90 mt-1">
                عرض شامل لجميع القطاعات مع إمكانية اختيار التاريخ من التقويم
              </p>
            ) : canTakeCrossGenderAttendance ? (
              <p className="text-xs sm:text-sm text-blue-100/90 mt-1">
                صلاحية تسجيل الحضور للجنسين (شباب وشابات) مفعّلة لحسابك
              </p>
            ) : null}
          </div>

          <InteractiveCalendarPopover
            selectedDate={activeDate}
            todayUTC={todayUTC}
            highlightedDates={highlightedDates}
            onSelectDate={setSelectedDate}
            disabled={!isAdmin || mode === 'today'}
          />
        </div>

        {/* Live Progress Strip */}
        <div className="mt-5 pt-4 border-t border-white/15 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3 text-sm">
            <UserCheck className="w-5 h-5 text-[#F2D17B]" aria-hidden="true" />
            <span>
              الحضور المسجل:{' '}
              <strong className="font-mono tabular-nums text-[#F2D17B] text-base">
                {totalPresentInScope}
              </strong>{' '}
              من إجمالي{' '}
              <strong className="font-mono tabular-nums text-white">{visibleMembers.length}</strong>
            </span>
          </div>

          <div className="flex items-center gap-3 flex-1 max-w-xs min-w-[180px]">
            <div className="flex-1 h-2.5 bg-white/15 rounded-full overflow-hidden">
              <div
                className="h-full bg-gradient-to-l from-[#F2D17B] to-emerald-400 rounded-full transition-[width] duration-200"
                style={{ width: `${attendancePct}%` }}
              />
            </div>
            <span className="font-mono tabular-nums text-xs font-bold text-[#F2D17B]">
              {attendancePct}%
            </span>
          </div>
        </div>
      </div>

      {/* Live 4-Card KPI Summary & Manual Text Check-In (Today Mode) */}
      {mode === 'today' && (
        <div className="space-y-4">
          <div className="bg-white dark:bg-slate-900 p-4 sm:p-5 rounded-2xl shadow-xs border border-amber-200/70 dark:border-slate-800">
            <h3 className="text-sm font-bold text-[#0E2A47] dark:text-slate-100 mb-3.5 flex items-center gap-2">
              <Clock className="w-4 h-4 text-[#C99B3B]" aria-hidden="true" />
              <span>ملخص حضور اليوم المباشر</span>
            </h3>
            <div
              className={`grid grid-cols-2 ${
                canTakeCrossGenderAttendance ? 'lg:grid-cols-4' : 'lg:grid-cols-3'
              } gap-3.5 text-center`}
            >
              <div className="bg-[#FCF9F2] dark:bg-slate-950 p-3.5 rounded-xl border border-amber-200/70 dark:border-slate-800">
                <p className="text-xs font-semibold text-slate-500 dark:text-slate-400 mb-1">
                  إجمالي الحضور
                </p>
                <p className="text-xl font-extrabold text-[#0E2A47] dark:text-white tabular-nums">
                  <span className="font-mono">{liveStats.totalPresent}</span>{' '}
                  <span className="text-sm font-normal text-slate-400 font-mono">
                    / {liveStats.total}
                  </span>
                </p>
                <div className="w-full bg-slate-200 dark:bg-slate-800 rounded-full h-1.5 mt-2.5 overflow-hidden">
                  <div
                    className="bg-gradient-to-l from-[#C99B3B] to-[#1E3A8A] h-1.5 rounded-full transition-[width] duration-200"
                    style={{ width: `${liveStats.attendanceRate}%` }}
                  />
                </div>
              </div>

              <div className="bg-emerald-50/60 dark:bg-emerald-950/25 p-3.5 rounded-xl border border-emerald-200/70 dark:border-emerald-900/40">
                <p className="text-xs font-semibold text-emerald-800 dark:text-emerald-300 mb-1">
                  نسبة الحضور العامة
                </p>
                <p className="text-xl font-extrabold text-emerald-700 dark:text-emerald-400 font-mono tabular-nums">
                  {liveStats.attendanceRate}%
                </p>
                <span className="text-[11px] text-emerald-700 dark:text-emerald-400 font-semibold">
                  {liveStats.attendanceRate >= 50
                    ? 'معدل ممتاز'
                    : liveStats.totalPresent > 0
                    ? 'جاري تسجيل الحضور'
                    : 'بانتظار بدء الاجتماع'}
                </span>
              </div>

              {(canTakeCrossGenderAttendance || currentUser.gender === 'male') && (
                <div className="bg-indigo-50/70 dark:bg-indigo-950/30 p-3.5 rounded-xl border border-indigo-200/70 dark:border-indigo-900/40">
                  <p className="text-xs font-semibold text-indigo-700 dark:text-indigo-300 mb-1">
                    حضور الشباب
                  </p>
                  <p className="text-lg font-extrabold text-[#0E2A47] dark:text-indigo-200 tabular-nums">
                    <span className="font-mono">{liveStats.presentMaleCount}</span>{' '}
                    <span className="text-xs font-semibold text-indigo-600/80 dark:text-indigo-400">
                      من <span className="font-mono">{liveStats.maleCount}</span>
                    </span>
                  </p>
                  <p className="text-[11px] text-indigo-700 dark:text-indigo-300 mt-1 font-semibold tabular-nums">
                    <span className="font-mono">{liveStats.maleRate}%</span> نسبة الحضور
                  </p>
                </div>
              )}

              {(canTakeCrossGenderAttendance || currentUser.gender === 'female') && (
                <div className="bg-rose-50/70 dark:bg-rose-950/30 p-3.5 rounded-xl border border-rose-200/70 dark:border-rose-900/40">
                  <p className="text-xs font-semibold text-rose-700 dark:text-rose-300 mb-1">
                    حضور الشابات
                  </p>
                  <p className="text-lg font-extrabold text-rose-900 dark:text-rose-200 tabular-nums">
                    <span className="font-mono">{liveStats.presentFemaleCount}</span>{' '}
                    <span className="text-xs font-semibold text-rose-600/80 dark:text-rose-400">
                      من <span className="font-mono">{liveStats.femaleCount}</span>
                    </span>
                  </p>
                  <p className="text-[11px] text-rose-700 dark:text-rose-300 mt-1 font-semibold tabular-nums">
                    <span className="font-mono">{liveStats.femaleRate}%</span> نسبة الحضور
                  </p>
                </div>
              )}
            </div>
          </div>

          {/* Manual / Text Check-In Card */}
          <div className="bg-gradient-to-l from-amber-50/90 to-indigo-50/70 dark:from-slate-900 dark:to-slate-900 p-4 rounded-2xl border border-amber-300/70 dark:border-slate-700 shadow-xs">
            <h3 className="text-sm font-bold text-[#0E2A47] dark:text-amber-200 mb-2 flex items-center gap-2">
              <UserCheck className="w-4 h-4 text-[#C99B3B]" aria-hidden="true" />
              <span>تسجيل حضور كتابي / يدوي سريع</span>
            </h3>
            <form onSubmit={handleManualCheckInSubmit} className="flex flex-col sm:flex-row gap-2.5">
              <div className="relative flex-1">
                <input
                  type="text"
                  list="manual-checkin-members"
                  placeholder="اكتب اسم المخدوم (أو اختر من القائمة) واضغط تأكيد الحضور..."
                  aria-label="تسجيل حضور كتابي باسم المخدوم"
                  value={manualMemberName}
                  onChange={(e) => setManualMemberName(e.target.value)}
                  className="w-full ps-4 pe-10 py-2.5 bg-white dark:bg-slate-950 border border-amber-300/80 dark:border-slate-700 rounded-xl text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#1E3A8A]"
                />
                <UserCheck
                  className="w-4 h-4 text-[#C99B3B] absolute end-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                />
                <datalist id="manual-checkin-members">
                  {kpiScopedMembers.map((m) => (
                    <option key={m.id} value={m.fullName} />
                  ))}
                </datalist>
              </div>
              <button
                type="submit"
                className="px-5 py-2.5 bg-gradient-to-l from-[#0E2A47] to-[#1E3A8A] hover:brightness-110 text-white rounded-xl font-bold text-xs shadow-sm transition-colors cursor-pointer whitespace-nowrap"
              >
                تأكيد الحضور
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Search & Filter Bar */}
      <div className="bg-white dark:bg-slate-900 border border-amber-200/70 dark:border-slate-800 rounded-2xl p-3.5 shadow-xs flex flex-wrap items-center justify-between gap-3">
        <div className="relative flex-1 min-w-[240px]">
          <Search
            className="w-4 h-4 text-slate-400 absolute top-1/2 -translate-y-1/2 start-3.5 pointer-events-none"
            aria-hidden="true"
          />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="بحث فوري بالاسم (يدعم أ/إ/آ، ة/ه، ى/ي) أو رقم التليفون..."
            aria-label="بحث بالاسم أو رقم التليفون"
            className="w-full ps-10 pe-3.5 py-2.5 text-sm bg-[#FCF9F2]/70 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#1E3A8A]"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {mode === 'register' && canAddNewMember && (
            <button
              type="button"
              onClick={() => {
                setEditingMember(null);
                setAddModalOpen(true);
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-bold bg-gradient-to-l from-[#0E2A47] to-[#1E3A8A] hover:brightness-110 text-white rounded-xl shadow-xs transition-colors cursor-pointer whitespace-nowrap"
            >
              <UserPlus className="w-4 h-4 text-[#F2D17B]" aria-hidden="true" />
              <span>إضافة مخدوم جديد</span>
            </button>
          )}

          {canTakeCrossGenderAttendance && (
            <div
              data-testid="attendance-gender-filter"
              className="flex items-center gap-1 p-1 bg-amber-50 dark:bg-slate-800 rounded-xl border border-amber-200/70 dark:border-slate-700"
            >
              {(
                [
                  ['all', 'الكل'],
                  ['male', 'شباب'],
                  ['female', 'شابات'],
                ] as const
              ).map(([val, label]) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => setAdminGenderFilter(val)}
                  className={`px-3.5 py-1.5 text-xs font-bold rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                    adminGenderFilter === val
                      ? 'bg-[#0E2A47] text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-300 hover:text-[#0E2A47] dark:hover:text-white'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Permission-gated Data Quality Issues Review Bar (Attendance Dashboard) */}
      {mode === 'register' && canReviewIssues && issuesSummary && (
        <DataIssuesReviewBar
          summary={issuesSummary}
          showIssuesOnly={showIssuesOnly}
          activeIssueFilter={activeIssueFilter}
          onToggleShowIssuesOnly={() => {
            if (showIssuesOnly) {
              setShowIssuesOnly(false);
              setActiveIssueFilter('all');
            } else {
              setShowIssuesOnly(true);
              setActiveIssueFilter('all');
            }
          }}
          onSelectIssueFilter={(category) => {
            if (showIssuesOnly && activeIssueFilter === category) {
              setShowIssuesOnly(false);
              setActiveIssueFilter('all');
            } else {
              setShowIssuesOnly(true);
              setActiveIssueFilter(category);
            }
          }}
          contextLabel="تسجيل الحضور"
        />
      )}

      {/* Attendance List / Table */}
      {mode === 'register' ? (
        <div className="bg-white dark:bg-slate-900 border border-amber-200/70 dark:border-slate-800 rounded-2xl shadow-sm overflow-hidden">
          {filteredMembers.length === 0 ? (
            <div className="py-12 px-6 text-center text-sm text-slate-500 dark:text-slate-400 space-y-2">
              <p>
                {showIssuesOnly
                  ? 'لا يوجد مخدومون لديهم مشاكل أو أخطاء مطابقة لعبارة البحث الحالية.'
                  : 'لا يوجد مخدومون مطابقون لعبارة البحث الحالية.'}
              </p>
              {showIssuesOnly && (
                <button
                  type="button"
                  onClick={() => {
                    setShowIssuesOnly(false);
                    setActiveIssueFilter('all');
                  }}
                  className="text-xs font-bold text-[#1E3A8A] dark:text-amber-300 hover:underline cursor-pointer"
                >
                  عرض جميع المخدومين
                </button>
              )}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm border-collapse">
                <thead>
                  <tr className="bg-amber-50/70 dark:bg-slate-950/70 border-b border-amber-200/60 dark:border-slate-800 text-xs font-bold text-[#0E2A47] dark:text-amber-200">
                    {canTakeAttendanceNow && (
                      <th className="py-3.5 px-4 text-center w-20">حضور</th>
                    )}
                    <th className="py-3.5 px-4 text-start">الاسم</th>
                    <th className="py-3.5 px-4 text-start w-[224px] whitespace-nowrap">رقم التليفون</th>
                    <th className="py-3.5 px-4 text-start">تاريخ الميلاد</th>
                    <th className="py-3.5 px-4 text-start hidden md:table-cell">آخر تاريخ حضور</th>
                    <th className="py-3.5 px-4 text-center">إجمالي الحضور</th>
                    {canEditMemberData && (
                      <th className="py-3.5 px-4 text-center w-40 whitespace-nowrap">تعديل / حذف</th>
                    )}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {registerSlice.visibleItems.map((m) => {
                    const isPresent = todayRecordsByMember.has(m.id);
                    const summary = attendanceSummaryMap.get(m.id);
                    const isEditingBirth = editingBirthMemberId === m.id;
                    const rowIssues = canReviewIssues ? dataIssuesMap.get(m.id) : undefined;

                    return (
                      <AttendanceRegisterRow
                        key={m.id}
                        member={m}
                        isPresent={isPresent}
                        lastDateUTC={summary?.lastDateUTC ?? null}
                        totalCount={summary?.totalCount ?? 0}
                        canTakeAttendanceNow={canTakeAttendanceNow}
                        canEditMemberData={canEditMemberData}
                        canEditThisRow={isAdmin || m.gender === currentUser.gender}
                        issues={rowIssues}
                        isEditingBirth={isEditingBirth}
                        draftBirthDate={isEditingBirth ? draftBirthDate : ''}
                        activeDate={activeDate}
                        onToggleAttendance={toggleAttendance}
                        onStartEditBirthDate={handleStartEditBirthDate}
                        onDraftBirthDateChange={setDraftBirthDate}
                        onSaveBirthDate={handleSaveBirthDate}
                        onCancelEditBirthDate={handleCancelEditBirthDate}
                        onOpenEditMember={handleOpenEditMember}
                        onRequestDeleteMember={handleRequestDeleteMember}
                      />
                    );
                  })}
                </tbody>
              </table>
              {registerSlice.hasMore && (
                <div
                  ref={registerSlice.sentinelRef}
                  className="px-4 py-3.5 border-t border-slate-100 dark:border-slate-800 bg-amber-50/40 dark:bg-slate-950/60 flex flex-wrap items-center justify-between gap-2 text-xs"
                >
                  <span className="text-slate-600 dark:text-slate-400">
                    عرض{' '}
                    <strong className="font-mono text-[#0E2A47] dark:text-amber-300">
                      {registerSlice.visibleCount}
                    </strong>{' '}
                    من{' '}
                    <strong className="font-mono text-[#0E2A47] dark:text-amber-300">
                      {registerSlice.totalCount}
                    </strong>{' '}
                    مخدوم (متبقي <span className="font-mono">{registerSlice.remainingCount}</span>)
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={registerSlice.showMore}
                      className="px-3.5 py-1.5 font-bold rounded-lg bg-[#0E2A47] hover:bg-[#1E3A8A] text-white transition-colors cursor-pointer"
                    >
                      عرض المزيد
                    </button>
                    <button
                      type="button"
                      onClick={registerSlice.showAll}
                      className="px-3 py-1.5 font-bold rounded-lg bg-white dark:bg-slate-800 text-[#0E2A47] dark:text-slate-200 border border-amber-200/80 dark:border-slate-700 hover:bg-amber-50 dark:hover:bg-slate-700 transition-colors cursor-pointer"
                    >
                      عرض الكل
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      ) : (
        /* TODAY'S ATTENDANCE TAB — strictly ordered by exact arrival timestamp with preserved global rank */
        <div className="bg-white dark:bg-slate-900 border border-amber-200/70 dark:border-slate-800 rounded-2xl shadow-sm overflow-hidden">
          <div className="px-5 py-3.5 border-b border-amber-200/60 dark:border-slate-800 bg-amber-50/40 dark:bg-slate-950/60 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-bold text-[#0E2A47] dark:text-slate-100 text-sm">
                كشف حضور اليوم المباشر ({orderedPresentEntries.length} حاضر)
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                مرتب حسب وقت تسجيل الحضور الفعلي بالثانية مع الحفاظ على رقم الترتيب العام للحضور
              </p>
            </div>
            <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
              {activeDate}
            </span>
          </div>

          {orderedPresentEntries.length === 0 ? (
            <div className="py-14 px-6 text-center space-y-2">
              <p className="text-base font-bold text-[#0E2A47] dark:text-slate-100">
                لم يتم تسجيل حضور اليوم بعد
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                اكتب اسم المخدوم في خانة «تسجيل حضور كتابي / يدوي سريع» بالأعلى أو انتقل لتبويب
                «تسجيل الحضور».
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm border-collapse">
                <thead>
                  <tr className="bg-emerald-50/70 dark:bg-slate-950/70 border-b border-emerald-200/70 dark:border-slate-800 text-xs font-bold text-emerald-900 dark:text-emerald-300">
                    <th className="py-3.5 px-4 text-start">الترتيب</th>
                    <th className="py-3.5 px-4 text-start">الاسم</th>
                    <th className="py-3.5 px-4 text-start">القطاع</th>
                    <th className="py-3.5 px-4 text-start">رقم التليفون</th>
                    <th className="py-3.5 px-4 text-start">وقت تسجيل الحضور</th>
                    <th className="py-3.5 px-4 text-start hidden sm:table-cell">مسجل الحضور</th>
                    <th className="py-3.5 px-4 text-end">إجراء</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {todaySlice.visibleItems.map(({ arrivalNumber, member: m, record: rec }) => (
                    <tr
                      key={rec.id}
                      data-testid={`today-attendance-row-${m.id}`}
                      data-arrival-number={arrivalNumber}
                      className="hover:bg-emerald-50/30 dark:hover:bg-slate-800/40 transition-colors"
                    >
                      <td className="py-3 px-4">
                        <span className="inline-flex items-center justify-center min-w-8 px-2 py-0.5 rounded-lg bg-[#0E2A47] text-[#F2D17B] font-mono tabular-nums text-xs font-extrabold shadow-xs">
                          #{arrivalNumber}
                        </span>
                      </td>
                      <td className="py-3 px-4">
                        <p className="font-bold text-[#0E2A47] dark:text-slate-100">
                          {m.fullName}
                        </p>
                        {m.stage && (
                          <p className="text-xs text-slate-500 dark:text-slate-400">{m.stage}</p>
                        )}
                      </td>
                      <td className="py-3 px-4">
                        <span
                          className={`px-2 py-0.5 rounded-md text-[11px] font-bold ${
                            m.gender === 'male'
                              ? 'bg-indigo-100 text-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-300'
                              : 'bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300'
                          }`}
                        >
                          {m.gender === 'male' ? 'شباب' : 'شابات'}
                        </span>
                      </td>
                      <td className="py-3 px-4 w-[224px] whitespace-nowrap">
                        <PhoneCell phone={m.phone} memberName={m.fullName} />
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <span className="inline-flex items-center gap-1 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 px-2.5 py-0.5 rounded-lg text-xs font-mono tabular-nums font-semibold border border-emerald-200/70 dark:border-emerald-900">
                          <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>{formatTimeWithSecondsFromUTC(rec.timestampUTC)}</span>
                        </span>
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-600 dark:text-slate-400 hidden sm:table-cell">
                        {rec.recordedByName || '—'}
                      </td>
                      <td className="py-3 px-4 text-end">
                        <button
                          type="button"
                          onClick={() => toggleAttendance(m.id, activeDate)}
                          aria-label={`إلغاء حضور ${m.fullName}`}
                          className="px-2.5 py-1 text-xs font-semibold text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 rounded-lg transition-colors cursor-pointer"
                        >
                          إلغاء
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {todaySlice.hasMore && (
                <div
                  ref={todaySlice.sentinelRef}
                  className="px-4 py-3.5 border-t border-slate-100 dark:border-slate-800 bg-emerald-50/40 dark:bg-slate-950/60 flex flex-wrap items-center justify-between gap-2 text-xs"
                >
                  <span className="text-slate-600 dark:text-slate-400">
                    عرض{' '}
                    <strong className="font-mono text-[#0E2A47] dark:text-emerald-300">
                      {todaySlice.visibleCount}
                    </strong>{' '}
                    من{' '}
                    <strong className="font-mono text-[#0E2A47] dark:text-emerald-300">
                      {todaySlice.totalCount}
                    </strong>{' '}
                    حاضر
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={todaySlice.showMore}
                      className="px-3.5 py-1.5 font-bold rounded-lg bg-[#0E2A47] hover:bg-[#1E3A8A] text-white transition-colors cursor-pointer"
                    >
                      عرض المزيد
                    </button>
                    <button
                      type="button"
                      onClick={todaySlice.showAll}
                      className="px-3 py-1.5 font-bold rounded-lg bg-white dark:bg-slate-800 text-[#0E2A47] dark:text-slate-200 border border-emerald-200/80 dark:border-slate-700 hover:bg-emerald-50 dark:hover:bg-slate-700 transition-colors cursor-pointer"
                    >
                      عرض الكل
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Add / Edit Member Modal inside تسجيل الحضور (permission-gated & gender-isolated) */}
      <MemberFormModal
        open={addModalOpen}
        editingMember={editingMember}
        lockGender={isAdmin ? undefined : currentUser.gender}
        showStage={false}
        onClose={() => {
          setAddModalOpen(false);
          setEditingMember(null);
        }}
        onSubmit={(payload) => {
          if (editingMember) {
            return updateMember({
              ...editingMember,
              fullName: payload.fullName,
              phone: payload.phone,
              birthDate: payload.birthDate,
              gender: isAdmin ? payload.gender : editingMember.gender,
            });
          }
          return addMember(payload, 'attendance');
        }}
      />

      {/* Safe Delete Confirmation Modal inside تسجيل الحضور */}
      {deleteTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] bg-slate-950/65"
          role="dialog"
          aria-modal="true"
          aria-labelledby="attendance-delete-confirm-title"
        >
          <div className="w-full max-w-sm bg-white dark:bg-slate-900 border border-red-200 dark:border-slate-700 rounded-2xl shadow-2xl p-6 space-y-4 max-h-[90dvh] overflow-y-auto">
            <h3
              id="attendance-delete-confirm-title"
              className="text-base font-bold text-red-800 dark:text-red-300"
            >
              تأكيد حذف المخدوم
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              هل أنت متأكد من حذف <strong>{deleteTarget.fullName}</strong>؟ سيتم حذفه فوراً من
              قاعدة البيانات ومزامنة الحذف لحظياً عند جميع الخدام.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="px-4 py-2 text-xs font-semibold border border-slate-300 dark:border-slate-700 rounded-xl cursor-pointer"
              >
                إلغاء
              </button>
              <button
                type="button"
                onClick={() => {
                  deleteMember(deleteTarget.id);
                  setDeleteTarget(null);
                }}
                className="px-4 py-2 text-xs font-bold bg-red-600 hover:bg-red-700 text-white rounded-xl cursor-pointer"
              >
                تأكيد الحذف
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
