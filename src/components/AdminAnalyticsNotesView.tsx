import React, { useDeferredValue, useMemo, useState } from 'react';
import {
  BarChart3,
  BellRing,
  CheckCircle2,
  ChevronDown,
  ChevronsDownUp,
  ChevronsUpDown,
  CircleDashed,
  ClipboardCheck,
  Clock,
  FileText,
  HeartHandshake,
  MessageSquareText,
  Phone,
  Pin,
  RotateCcw,
  Search,
  UserCheck,
  Users,
  UserX,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useApp } from '../context/AppContext';
import { FAMILY_BRAND_NAME, FAMILY_LOGO_PATH } from '../data/seedData';
import { useProgressiveSlice } from '../hooks/useProgressiveSlice';
import type { AbsenceDurationUnit, Gender, SpecialVisitationAssignment } from '../types/app';
import {
  ABSENCE_UNIT_LABELS,
  buildAttendanceSummaryMap,
  buildWhatsAppUrl,
  doesSpecialAssignmentBelongToUser,
  filterMembersByExactAbsenceBucket,
  formatSpecialDurationLabel,
  formatSpecialSectorLabel,
  formatTimeFromUTC,
  getApprovedUsers,
  getExactAbsenceDayRange,
  getLatestAttendanceDate,
  getMemberAttendanceStatusBadge,
  getPendingServantRegistrations,
  matchesArabicSearch,
  normalizeHolidayDateSet,
  prioritizeUserSpecialAssignments,
} from '../utils/augustineLogic';
import { WhatsAppIcon } from './WhatsAppIcon';

type DashboardTab = 'assignments' | 'notes' | 'reports';
type AssignmentProgressStatus = 'not_started' | 'in_progress' | 'completed';
type AssignmentStatusFilter = 'all' | AssignmentProgressStatus;

interface ComputedAssignmentItem {
  assign: SpecialVisitationAssignment;
  visited: number;
  total: number;
  pct: number;
  status: AssignmentProgressStatus;
  matchedMemberIds: Set<string>;
  isOwn: boolean;
}

const STATUS_META: Record<
  AssignmentProgressStatus,
  {
    label: string;
    textClass: string;
    barClass: string;
    cardBorderClass: string;
    headerHoverClass: string;
    chartColor: string;
  }
> = {
  completed: {
    label: 'مكتمل',
    textClass: 'text-emerald-700 dark:text-emerald-400',
    barClass: 'bg-emerald-500 dark:bg-emerald-400',
    cardBorderClass: 'border-emerald-200/80 dark:border-emerald-900/70',
    headerHoverClass: 'hover:bg-emerald-50/40 dark:hover:bg-emerald-950/20',
    chartColor: '#10b981',
  },
  in_progress: {
    label: 'جاري التنفيذ',
    textClass: 'text-amber-700 dark:text-amber-400',
    barClass: 'bg-amber-500 dark:bg-amber-400',
    cardBorderClass: 'border-amber-200/80 dark:border-amber-900/60',
    headerHoverClass: 'hover:bg-amber-50/40 dark:hover:bg-amber-950/20',
    chartColor: '#f59e0b',
  },
  not_started: {
    label: 'لم يبدأ',
    textClass: 'text-slate-500 dark:text-slate-400',
    barClass: 'bg-slate-400 dark:bg-slate-600',
    cardBorderClass: 'border-slate-200/90 dark:border-slate-800',
    headerHoverClass: 'hover:bg-slate-50/70 dark:hover:bg-slate-800/40',
    chartColor: '#94a3b8',
  },
};

function computeAssignmentStatus(visited: number, total: number): AssignmentProgressStatus {
  if (total > 0 && visited >= total) return 'completed';
  if (visited > 0) return 'in_progress';
  return 'not_started';
}

export const AdminAnalyticsNotesView: React.FC = () => {
  const {
    currentUser,
    members,
    users,
    attendanceRecords,
    holidayDates,
    visitationMode,
    specialAssignments,
    toggleSpecialMemberVisit,
    visitHistory,
    confidentialNotes,
    toggleNoteReviewed,
    approveServantRegistration,
    rejectServantRegistration,
    pushToast,
    todayUTC,
  } = useApp();

  // Main dashboard section tabs
  const [activeTab, setActiveTab] = useState<DashboardTab>('assignments');

  // Servant assignments accordion + search & status filters
  const [expandedAssignmentIds, setExpandedAssignmentIds] = useState<Set<string>>(
    () => new Set()
  );
  const [assignmentSearch, setAssignmentSearch] = useState('');
  const deferredAssignmentSearch = useDeferredValue(assignmentSearch);
  const [assignmentStatusFilter, setAssignmentStatusFilter] =
    useState<AssignmentStatusFilter>('all');

  // General mode live logs search
  const [generalLogSearch, setGeneralLogSearch] = useState('');
  const deferredGeneralLogSearch = useDeferredValue(generalLogSearch);

  // Notes filters
  const [noteSearch, setNoteSearch] = useState('');
  const deferredNoteSearch = useDeferredValue(noteSearch);
  const [noteGender, setNoteGender] = useState<'all' | Gender>('all');
  const [noteServantId, setNoteServantId] = useState<string>('all');
  const [noteDate, setNoteDate] = useState<string>('');
  const [noteReviewFilter, setNoteReviewFilter] = useState<'all' | 'pending' | 'reviewed'>('all');

  // Absence quick report duration + unit (day / week / month / year)
  const [absenceDurationAmount, setAbsenceDurationAmount] = useState<number>(2);
  const [absenceDurationUnit, setAbsenceDurationUnit] = useState<AbsenceDurationUnit>('week');

  const memberMap = useMemo(() => new Map(members.map((m) => [m.id, m])), [members]);
  const analyticsAttendanceSummaryMap = useMemo(
    () => buildAttendanceSummaryMap(attendanceRecords),
    [attendanceRecords]
  );
  const analyticsHolidaySet = useMemo(
    () => normalizeHolidayDateSet(holidayDates),
    [holidayDates]
  );
  const analyticsLatestAttendanceDate = useMemo(
    () => getLatestAttendanceDate(attendanceRecords) ?? todayUTC,
    [attendanceRecords, todayUTC]
  );
  const pendingRegistrations = useMemo(
    () => getPendingServantRegistrations(users),
    [users]
  );
  const approvedUsers = useMemo(() => getApprovedUsers(users), [users]);

  const { totalMales, totalFemales, totalVisited, visitedMales, visitedFemales } = useMemo(() => {
    let males = 0;
    let females = 0;
    let visited = 0;
    let vMales = 0;
    let vFemales = 0;
    for (const m of members) {
      if (m.gender === 'male') {
        males += 1;
        if (m.isVisited) vMales += 1;
      } else {
        females += 1;
        if (m.isVisited) vFemales += 1;
      }
      if (m.isVisited) visited += 1;
    }
    return {
      totalMales: males,
      totalFemales: females,
      totalVisited: visited,
      visitedMales: vMales,
      visitedFemales: vFemales,
    };
  }, [members]);

  const visitationPct = members.length > 0 ? Math.round((totalVisited / members.length) * 100) : 0;

  const todayPresentCount = useMemo(() => {
    const set = new Set<string>();
    for (const r of attendanceRecords) {
      if (r.dateUTC === todayUTC) set.add(r.memberId);
    }
    return set.size;
  }, [attendanceRecords, todayUTC]);

  const todayRatePct =
    members.length > 0 ? Math.round((todayPresentCount / members.length) * 100) : 0;

  const unreviewedNotesCount = useMemo(
    () => confidentialNotes.reduce((acc, n) => (n.reviewedByAdmin ? acc : acc + 1), 0),
    [confidentialNotes]
  );

  // Precompute special assignments metrics, prioritizing logged-in admin's own assignments FIRST
  const computedAssignments = useMemo<ComputedAssignmentItem[]>(() => {
    const query = deferredAssignmentSearch.trim();
    const { ordered } = prioritizeUserSpecialAssignments(specialAssignments, currentUser);
    return ordered.map((assign) => {
      const visited = assign.members.reduce((acc, m) => (m.isVisited ? acc + 1 : acc), 0);
      const total = assign.members.length > 0 ? assign.members.length : assign.assignedCount;
      const pct = total > 0 ? Math.round((visited / total) * 100) : 0;
      const status = computeAssignmentStatus(visited, total);
      const isOwn = doesSpecialAssignmentBelongToUser(assign, currentUser);
      const matchedMemberIds = new Set<string>();
      if (query) {
        for (const item of assign.members) {
          if (matchesArabicSearch(item.memberName, query)) {
            matchedMemberIds.add(item.memberId);
          }
        }
      }
      return { assign, visited, total, pct, status, matchedMemberIds, isOwn };
    });
  }, [specialAssignments, currentUser, deferredAssignmentSearch]);

  const assignmentStatusCounts = useMemo(() => {
    const counts = {
      all: computedAssignments.length,
      not_started: 0,
      in_progress: 0,
      completed: 0,
    };
    for (const item of computedAssignments) {
      counts[item.status] += 1;
    }
    return counts;
  }, [computedAssignments]);

  const filteredAssignments = useMemo(() => {
    const query = deferredAssignmentSearch.trim();
    return computedAssignments.filter((item) => {
      if (assignmentStatusFilter !== 'all' && item.status !== assignmentStatusFilter) {
        return false;
      }
      if (query) {
        const hitServant = matchesArabicSearch(item.assign.servantName, query);
        const hitMember = item.matchedMemberIds.size > 0;
        if (!hitServant && !hitMember) return false;
      }
      return true;
    });
  }, [computedAssignments, assignmentStatusFilter, deferredAssignmentSearch]);

  const ownFilteredAssignments = useMemo(
    () => filteredAssignments.filter((item) => item.isOwn),
    [filteredAssignments]
  );

  const otherFilteredAssignments = useMemo(
    () => filteredAssignments.filter((item) => !item.isOwn),
    [filteredAssignments]
  );

  const allFilteredExpanded =
    filteredAssignments.length > 0 &&
    filteredAssignments.every((item) => expandedAssignmentIds.has(item.assign.id));

  const toggleAssignmentExpanded = (assignmentId: string) => {
    setExpandedAssignmentIds((prev) => {
      const next = new Set(prev);
      if (next.has(assignmentId)) {
        next.delete(assignmentId);
      } else {
        next.add(assignmentId);
      }
      return next;
    });
  };

  const handleToggleAllAssignments = () => {
    setExpandedAssignmentIds((prev) => {
      const next = new Set(prev);
      if (allFilteredExpanded) {
        for (const item of filteredAssignments) {
          next.delete(item.assign.id);
        }
      } else {
        for (const item of filteredAssignments) {
          next.add(item.assign.id);
        }
      }
      return next;
    });
  };

  // General mode live visit logs
  const generalVisitLogs = useMemo(
    () => visitHistory.filter((log) => log.mode === 'general'),
    [visitHistory]
  );

  const filteredGeneralVisitLogs = useMemo(() => {
    const q = deferredGeneralLogSearch.trim();
    if (!q) return generalVisitLogs;
    return generalVisitLogs.filter(
      (log) =>
        matchesArabicSearch(log.servantName, q) ||
        matchesArabicSearch(log.memberName, q) ||
        log.visitDate.includes(q)
    );
  }, [generalVisitLogs, deferredGeneralLogSearch]);

  // Notes filtering
  const filteredNotes = useMemo(() => {
    return confidentialNotes.filter((note) => {
      const m = memberMap.get(note.memberId);
      if (noteGender !== 'all' && m?.gender !== noteGender) return false;
      if (noteServantId !== 'all' && note.servantId !== noteServantId) return false;
      if (noteDate && !note.timestampUTC.startsWith(noteDate)) return false;
      if (noteReviewFilter === 'pending' && note.reviewedByAdmin) return false;
      if (noteReviewFilter === 'reviewed' && !note.reviewedByAdmin) return false;
      if (deferredNoteSearch.trim()) {
        const hitMember = m ? matchesArabicSearch(m.fullName, deferredNoteSearch) : false;
        const hitServant = matchesArabicSearch(note.servantName, deferredNoteSearch);
        const hitText = matchesArabicSearch(note.text, deferredNoteSearch);
        if (!hitMember && !hitServant && !hitText) return false;
      }
      return true;
    });
  }, [
    confidentialNotes,
    memberMap,
    noteGender,
    noteServantId,
    noteDate,
    noteReviewFilter,
    deferredNoteSearch,
  ]);

  const notesSlice = useProgressiveSlice(filteredNotes, {
    initialCount: 30,
    step: 30,
    resetKey: `${noteGender}|${noteServantId}|${noteDate}|${noteReviewFilter}|${deferredNoteSearch}`,
  });

  // Reports & Charts datasets
  const attendanceTrendData = useMemo(() => {
    const byDate = new Map<string, { males: Set<string>; females: Set<string>; all: Set<string> }>();
    for (const r of attendanceRecords) {
      let bucket = byDate.get(r.dateUTC);
      if (!bucket) {
        bucket = { males: new Set(), females: new Set(), all: new Set() };
        byDate.set(r.dateUTC, bucket);
      }
      bucket.all.add(r.memberId);
      const member = memberMap.get(r.memberId);
      if (member?.gender === 'female') {
        bucket.females.add(r.memberId);
      } else {
        bucket.males.add(r.memberId);
      }
    }

    return Array.from(byDate.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .slice(-10)
      .map(([dateUTC, bucket]) => ({
        dateUTC,
        shortDate: dateUTC.slice(5),
        شباب: bucket.males.size,
        شابات: bucket.females.size,
        total: bucket.all.size,
      }));
  }, [attendanceRecords, memberMap]);

  const assignmentsPieData = useMemo(() => {
    if (computedAssignments.length > 0) {
      return [
        {
          key: 'completed',
          name: 'مكتمل',
          value: assignmentStatusCounts.completed,
          color: STATUS_META.completed.chartColor,
        },
        {
          key: 'in_progress',
          name: 'جاري التنفيذ',
          value: assignmentStatusCounts.in_progress,
          color: STATUS_META.in_progress.chartColor,
        },
        {
          key: 'not_started',
          name: 'لم يبدأ',
          value: assignmentStatusCounts.not_started,
          color: STATUS_META.not_started.chartColor,
        },
      ].filter((d) => d.value > 0);
    }

    const remaining = Math.max(0, members.length - totalVisited);
    return [
      {
        key: 'visited',
        name: 'تم افتقادهم',
        value: totalVisited,
        color: '#10b981',
      },
      {
        key: 'remaining',
        name: 'متبقي للافتقاد',
        value: remaining,
        color: '#f59e0b',
      },
    ].filter((d) => d.value > 0);
  }, [computedAssignments.length, assignmentStatusCounts, members.length, totalVisited]);

  // Quick absentees report
  const absenceDayRange = useMemo(
    () => getExactAbsenceDayRange(absenceDurationAmount, absenceDurationUnit),
    [absenceDurationAmount, absenceDurationUnit]
  );

  const absenceReferenceDate = useMemo(
    () => getLatestAttendanceDate(attendanceRecords) ?? todayUTC,
    [attendanceRecords, todayUTC]
  );

  const attendanceSummaryMap = useMemo(
    () => buildAttendanceSummaryMap(attendanceRecords),
    [attendanceRecords]
  );

  const absenteesReport = useMemo(() => {
    return filterMembersByExactAbsenceBucket(
      members,
      attendanceRecords,
      { mode: 'custom', amount: absenceDurationAmount, unit: absenceDurationUnit },
      absenceReferenceDate,
      attendanceSummaryMap,
      holidayDates
    );
  }, [
    members,
    attendanceRecords,
    absenceReferenceDate,
    absenceDurationAmount,
    absenceDurationUnit,
    attendanceSummaryMap,
    holidayDates,
  ]);

  const absenteesSlice = useProgressiveSlice(absenteesReport, {
    initialCount: 40,
    step: 40,
    resetKey: `${absenceDurationAmount}|${absenceDurationUnit}|${absenceReferenceDate}`,
  });

  const maleVisitationPct = totalMales > 0 ? Math.round((visitedMales / totalMales) * 100) : 0;
  const femaleVisitationPct =
    totalFemales > 0 ? Math.round((visitedFemales / totalFemales) * 100) : 0;

  return (
    <div className="space-y-6">
      {/* Welcoming Hero Banner (Preserved Visual Identity) */}
      <section className="relative overflow-hidden bg-gradient-to-l from-[#0E2A47] via-[#173D6E] to-[#1E3A8A] text-white rounded-2xl p-6 shadow-md">
        <div className="relative z-10 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <div className="p-1 rounded-full bg-gradient-to-tr from-[#C99B3B] to-[#F5D37D] shadow-md shrink-0">
              <img
                src={FAMILY_LOGO_PATH}
                alt={FAMILY_BRAND_NAME}
                referrerPolicy="no-referrer"
                className="w-14 h-14 rounded-full object-cover bg-white"
              />
            </div>
            <div>
              <p className="text-xs font-semibold text-[#F2D17B]">لوحة قيادة مسؤولي الأسرة</p>
              <h2 className="text-xl sm:text-2xl font-bold mt-0.5 text-balance">
                الإحصائيات والتقارير وصندوق الملاحظات
              </h2>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 text-xs">
            <div className="px-3.5 py-2 rounded-xl bg-white/10 border border-white/15">
              <span className="text-blue-200">نظام الافتقاد المفعل: </span>
              <strong className="text-[#F2D17B]">
                {visitationMode === 'general' ? 'النظام العام' : 'الافتقاد الخاص'}
              </strong>
            </div>
            <div className="px-3.5 py-2 rounded-xl bg-white/10 border border-white/15">
              <span className="text-blue-200">ملاحظات غير مراجعة: </span>
              <strong className="font-mono tabular-nums text-[#F2D17B] text-sm">
                {unreviewedNotesCount}
              </strong>
            </div>
          </div>
        </div>
      </section>

      {/* Pending Servant Registration Notification */}
      {pendingRegistrations.length > 0 && (
        <section
          aria-label="إشعار تسجيل خادم جديد"
          data-testid="analytics-pending-panel"
          className="bg-amber-50/90 dark:bg-amber-950/30 border border-amber-400/90 dark:border-amber-700 rounded-2xl p-5 shadow-sm space-y-3.5"
        >
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-amber-500 text-white shadow-xs">
              <BellRing className="w-5 h-5" aria-hidden="true" />
            </div>
            <div>
              <h3 className="text-base font-bold text-[#0E2A47] dark:text-amber-200">
                إشعار تسجيل خادم جديد ({pendingRegistrations.length})
              </h3>
              <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">
                بمجرد قبول أو رفض الطلب ستختفي هذه الرسالة تلقائياً من لوحة الإحصائيات والملاحظات.
              </p>
            </div>
          </div>

          <div className="divide-y divide-amber-200/80 dark:divide-slate-800 bg-white dark:bg-slate-900 border border-amber-200 dark:border-slate-700 rounded-xl overflow-hidden">
            {pendingRegistrations.map((req) => (
              <div
                key={req.id}
                className="p-4 flex flex-wrap items-center justify-between gap-3"
              >
                <div className="min-w-0 space-y-0.5">
                  <p className="text-sm font-bold text-[#0E2A47] dark:text-slate-100">
                    {req.fullName}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    هاتف: <span className="font-mono tabular-nums">{req.phone || '—'}</span> · النوع:{' '}
                    <span className="font-semibold">
                      {req.gender === 'male' ? 'ذكر (شباب)' : 'أنثى (شابات)'}
                    </span>
                  </p>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => approveServantRegistration(req.id)}
                    aria-label={`قبول تسجيل ${req.fullName}`}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl shadow-xs transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                    <span>قبول التسجيل</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => rejectServantRegistration(req.id)}
                    aria-label={`رفض تسجيل ${req.fullName}`}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold bg-red-600 hover:bg-red-700 text-white rounded-xl shadow-xs transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <UserX className="w-4 h-4" aria-hidden="true" />
                    <span>رفض التسجيل</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* 4-Card KPI Strip (Preserved Colors & Visual Identity) */}
      <section
        aria-label="ملخص المؤشرات"
        className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4"
      >
        <div className="bg-white dark:bg-slate-900 border border-amber-200/70 dark:border-slate-800 rounded-2xl p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <p className="text-xs font-bold text-slate-500 dark:text-slate-400">إجمالي المخدومين</p>
            <div className="p-2 rounded-xl bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300">
              <Users className="w-4 h-4" aria-hidden="true" />
            </div>
          </div>
          <p className="mt-3 text-3xl font-bold font-mono tabular-nums text-[#0E2A47] dark:text-white">
            {members.length}
          </p>
          <p className="mt-2 text-xs text-slate-600 dark:text-slate-400 tabular-nums">
            شباب:{' '}
            <span className="font-mono font-bold text-indigo-700 dark:text-indigo-300">
              {totalMales}
            </span>{' '}
            · شابات:{' '}
            <span className="font-mono font-bold text-rose-700 dark:text-rose-300">
              {totalFemales}
            </span>
          </p>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-amber-200/70 dark:border-slate-800 rounded-2xl p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <p className="text-xs font-bold text-slate-500 dark:text-slate-400">
              حضور اليوم (توقيت مصر)
            </p>
            <div className="p-2 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300">
              <UserCheck className="w-4 h-4" aria-hidden="true" />
            </div>
          </div>
          <p className="mt-3 text-3xl font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
            {todayPresentCount}
          </p>
          <p className="mt-2 text-xs text-slate-600 dark:text-slate-400 tabular-nums">
            نسبة الحضور اليومي:{' '}
            <span className="font-mono font-bold text-emerald-700 dark:text-emerald-400">
              {todayRatePct}%
            </span>
          </p>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-amber-200/70 dark:border-slate-800 rounded-2xl p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <p className="text-xs font-bold text-slate-500 dark:text-slate-400">
              إنجاز دورة الافتقاد
            </p>
            <div className="p-2 rounded-xl bg-amber-50 dark:bg-amber-950/60 text-[#C99B3B]">
              <HeartHandshake className="w-4 h-4" aria-hidden="true" />
            </div>
          </div>
          <p className="mt-3 text-3xl font-bold font-mono tabular-nums text-[#C99B3B]">
            {visitationPct}%
          </p>
          <p className="mt-2 text-xs text-slate-600 dark:text-slate-400 tabular-nums">
            تم افتقادهم:{' '}
            <span className="font-mono font-bold text-emerald-700 dark:text-emerald-400">
              {totalVisited}
            </span>{' '}
            · متبقي:{' '}
            <span className="font-mono font-bold text-amber-700 dark:text-amber-400">
              {Math.max(0, members.length - totalVisited)}
            </span>
          </p>
        </div>

        <button
          type="button"
          onClick={() => setActiveTab('notes')}
          className="text-start bg-white dark:bg-slate-900 border border-amber-200/70 dark:border-slate-800 hover:border-amber-300 dark:hover:border-slate-700 rounded-2xl p-5 shadow-sm transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1E3A8A]"
        >
          <div className="flex items-center justify-between">
            <p className="text-xs font-bold text-slate-500 dark:text-slate-400">صندوق الملاحظات</p>
            <div className="p-2 rounded-xl bg-amber-100/80 dark:bg-slate-800 text-[#0E2A47] dark:text-amber-300">
              <MessageSquareText className="w-4 h-4" aria-hidden="true" />
            </div>
          </div>
          <p className="mt-3 text-3xl font-bold font-mono tabular-nums text-[#0E2A47] dark:text-white">
            {confidentialNotes.length}
          </p>
          <p className="mt-2 text-xs text-slate-600 dark:text-slate-400 tabular-nums">
            بانتظار المراجعة:{' '}
            <span className="font-mono font-bold text-amber-700 dark:text-amber-400">
              {unreviewedNotesCount}
            </span>
          </p>
        </button>
      </section>

      {/* Dashboard Main Section Tabs */}
      <nav
        role="tablist"
        aria-label="أقسام لوحة الإحصائيات والملاحظات"
        data-testid="dashboard-tabs"
        className="bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 rounded-2xl p-1.5 shadow-sm flex items-center gap-1.5 overflow-x-auto"
      >
        <button
          type="button"
          role="tab"
          id="tab-assignments"
          aria-selected={activeTab === 'assignments'}
          aria-controls="panel-assignments"
          data-testid="dashboard-tab-assignments"
          onClick={() => setActiveTab('assignments')}
          className={`flex-1 min-w-fit inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-xs sm:text-sm font-bold transition-colors duration-150 cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1E3A8A] ${
            activeTab === 'assignments'
              ? 'bg-[#0E2A47] dark:bg-[#1E3A8A] text-white shadow-xs'
              : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/70 hover:text-[#0E2A47] dark:hover:text-white'
          }`}
        >
          <ClipboardCheck className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>متابعة تكليفات الخدام</span>
          <span
            className={`font-mono tabular-nums text-xs px-1.5 py-0.5 rounded-md ${
              activeTab === 'assignments'
                ? 'bg-white/15 text-white'
                : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
            }`}
          >
            {visitationMode === 'special' ? specialAssignments.length : generalVisitLogs.length}
          </span>
        </button>

        <button
          type="button"
          role="tab"
          id="tab-notes"
          aria-selected={activeTab === 'notes'}
          aria-controls="panel-notes"
          data-testid="dashboard-tab-notes"
          onClick={() => setActiveTab('notes')}
          className={`flex-1 min-w-fit inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-xs sm:text-sm font-bold transition-colors duration-150 cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1E3A8A] ${
            activeTab === 'notes'
              ? 'bg-[#0E2A47] dark:bg-[#1E3A8A] text-white shadow-xs'
              : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/70 hover:text-[#0E2A47] dark:hover:text-white'
          }`}
        >
          <MessageSquareText className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>صندوق الملاحظات</span>
          <span
            data-testid="notes-tab-unreviewed-count"
            title="الملاحظات غير المراجعة"
            className={`font-mono tabular-nums text-xs px-2 py-0.5 rounded-md ${
              unreviewedNotesCount > 0
                ? activeTab === 'notes'
                  ? 'bg-amber-400 text-[#0E2A47]'
                  : 'bg-amber-100 dark:bg-amber-950/80 text-amber-900 dark:text-amber-300'
                : activeTab === 'notes'
                ? 'bg-white/15 text-white'
                : 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400'
            }`}
          >
            {unreviewedNotesCount}
          </span>
        </button>

        <button
          type="button"
          role="tab"
          id="tab-reports"
          aria-selected={activeTab === 'reports'}
          aria-controls="panel-reports"
          data-testid="dashboard-tab-reports"
          onClick={() => setActiveTab('reports')}
          className={`flex-1 min-w-fit inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-xs sm:text-sm font-bold transition-colors duration-150 cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1E3A8A] ${
            activeTab === 'reports'
              ? 'bg-[#0E2A47] dark:bg-[#1E3A8A] text-white shadow-xs'
              : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/70 hover:text-[#0E2A47] dark:hover:text-white'
          }`}
        >
          <BarChart3 className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>التقارير والرسوم البيانية</span>
        </button>
      </nav>

      {/* ===================================================================== */}
      {/* TAB 1: SERVANT ASSIGNMENTS TRACKING (COMPACT ACCORDION + FILTERS)      */}
      {/* ===================================================================== */}
      {activeTab === 'assignments' && (
        <section
          role="tabpanel"
          id="panel-assignments"
          aria-labelledby="tab-assignments"
          className="space-y-4"
        >
          {visitationMode === 'special' ? (
            <>
              {/* Toolbar: Heading + Search + Quick Status Filters + Expand/Collapse All */}
              <div className="bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 rounded-2xl p-5 shadow-sm space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="font-bold text-[#0E2A47] dark:text-slate-100 text-base">
                      مستوى تقدم الخدام في التكليفات الخاصة
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 tabular-nums">
                      إجمالي التكليفات:{' '}
                      <strong className="font-mono text-[#0E2A47] dark:text-slate-200">
                        {assignmentStatusCounts.all}
                      </strong>{' '}
                      · مكتمل:{' '}
                      <strong className="font-mono text-emerald-700 dark:text-emerald-400">
                        {assignmentStatusCounts.completed}
                      </strong>{' '}
                      · جاري التنفيذ:{' '}
                      <strong className="font-mono text-amber-700 dark:text-amber-400">
                        {assignmentStatusCounts.in_progress}
                      </strong>{' '}
                      · لم يبدأ:{' '}
                      <strong className="font-mono text-slate-600 dark:text-slate-300">
                        {assignmentStatusCounts.not_started}
                      </strong>
                    </p>
                  </div>

                  {filteredAssignments.length > 0 && (
                    <button
                      type="button"
                      data-testid="toggle-all-assignments"
                      onClick={handleToggleAllAssignments}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold bg-slate-100 hover:bg-slate-200/80 dark:bg-slate-800 dark:hover:bg-slate-700 text-[#0E2A47] dark:text-slate-100 border border-slate-200 dark:border-slate-700 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                    >
                      {allFilteredExpanded ? (
                        <>
                          <ChevronsDownUp className="w-4 h-4" aria-hidden="true" />
                          <span>طي الكل</span>
                        </>
                      ) : (
                        <>
                          <ChevronsUpDown className="w-4 h-4" aria-hidden="true" />
                          <span>توسيع الكل</span>
                        </>
                      )}
                    </button>
                  )}
                </div>

                {/* Search + Segmented Status Filter Bar */}
                {specialAssignments.length > 0 && (
                  <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pt-3 border-t border-slate-100 dark:border-slate-800">
                    <div className="relative flex-1 max-w-md">
                      <Search
                        className="w-4 h-4 text-slate-400 absolute top-1/2 -translate-y-1/2 start-3 pointer-events-none"
                        aria-hidden="true"
                      />
                      <input
                        type="search"
                        value={assignmentSearch}
                        onChange={(e) => setAssignmentSearch(e.target.value)}
                        placeholder="بحث باسم الخادم أو المخدوم..."
                        aria-label="بحث باسم الخادم أو المخدوم"
                        data-testid="assignments-search-input"
                        className="w-full ps-9 pe-3 py-2 text-xs sm:text-sm bg-[#FCF9F2]/70 dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 border border-slate-200 dark:border-slate-700 rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1E3A8A]"
                      />
                    </div>

                    <div
                      role="group"
                      aria-label="تصفية حسب حالة الإنجاز"
                      className="flex flex-wrap items-center gap-1 p-1 bg-slate-100/90 dark:bg-slate-950 border border-slate-200/80 dark:border-slate-800 rounded-xl"
                    >
                      {(
                        [
                          { id: 'all', label: 'الكل', count: assignmentStatusCounts.all },
                          {
                            id: 'not_started',
                            label: 'لم يبدأ',
                            count: assignmentStatusCounts.not_started,
                          },
                          {
                            id: 'in_progress',
                            label: 'جاري التنفيذ',
                            count: assignmentStatusCounts.in_progress,
                          },
                          {
                            id: 'completed',
                            label: 'مكتمل',
                            count: assignmentStatusCounts.completed,
                          },
                        ] as const
                      ).map((opt) => {
                        const isActive = assignmentStatusFilter === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            data-testid={`status-filter-${opt.id}`}
                            onClick={() => setAssignmentStatusFilter(opt.id)}
                            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                              isActive
                                ? 'bg-[#0E2A47] dark:bg-[#1E3A8A] text-white shadow-2xs'
                                : 'text-slate-600 dark:text-slate-300 hover:text-[#0E2A47] dark:hover:text-white'
                            }`}
                          >
                            <span>{opt.label}</span>
                            <span
                              className={`font-mono tabular-nums text-[11px] ${
                                isActive ? 'text-blue-100' : 'text-slate-400 dark:text-slate-500'
                              }`}
                            >
                              ({opt.count})
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>

              {/* Compact Accordion Cards List */}
              {specialAssignments.length === 0 ? (
                <div className="bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 rounded-2xl p-10 text-center text-sm text-slate-500 dark:text-slate-400 shadow-sm">
                  لا توجد تكليفات خاصة نشطة حالياً للمتابعة. يمكنك إنشاء تكليف جديد من تبويب الافتقاد
                  والمتابعة.
                </div>
              ) : filteredAssignments.length === 0 ? (
                <div className="bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 rounded-2xl p-10 text-center space-y-3 shadow-sm">
                  <p className="text-sm font-semibold text-slate-600 dark:text-slate-300">
                    لا توجد تكليفات مطابقة لخيارات البحث أو الفلترة الحالية.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setAssignmentSearch('');
                      setAssignmentStatusFilter('all');
                    }}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold bg-[#0E2A47] hover:bg-[#1E3A8A] text-white transition-colors cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>إعادة ضبط الفلاتر</span>
                  </button>
                </div>
              ) : (
                <div className="space-y-5" data-testid="servant-accordion-list">
                  {(() => {
                    const renderAssignmentCard = ({
                      assign,
                      visited,
                      total,
                      pct,
                      status,
                      matchedMemberIds,
                      isOwn,
                    }: ComputedAssignmentItem) => {
                      const isExpanded = expandedAssignmentIds.has(assign.id);
                      const statusMeta = STATUS_META[status];
                      const hasSearchQuery = Boolean(deferredAssignmentSearch.trim());

                      return (
                        <article
                          key={assign.id}
                          data-testid={`servant-accordion-card-${assign.id}`}
                          data-own-assignment={isOwn ? 'true' : 'false'}
                          className={`bg-white dark:bg-slate-900 border ${
                            isOwn
                              ? 'border-indigo-300/90 dark:border-indigo-700/80 ring-1 ring-indigo-200/60 dark:ring-indigo-900/50'
                              : statusMeta.cardBorderClass
                          } rounded-2xl shadow-xs overflow-hidden transition-colors`}
                        >
                          {/* Compact Collapsible Header Row */}
                          <button
                            type="button"
                            aria-expanded={isExpanded}
                            aria-controls={`servant-members-${assign.id}`}
                            data-testid={`servant-accordion-trigger-${assign.id}`}
                            onClick={() => toggleAssignmentExpanded(assign.id)}
                            className={`w-full text-start px-5 py-4 flex flex-col md:flex-row md:items-center justify-between gap-4 transition-colors duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#1E3A8A] ${statusMeta.headerHoverClass}`}
                          >
                            {/* Right/Start: Servant Name + Quiet Inline Metadata */}
                            <div className="min-w-0 flex-1 space-y-1">
                              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                                <h4 className="font-bold text-[#0E2A47] dark:text-slate-100 text-sm sm:text-base truncate">
                                  {assign.servantName}
                                </h4>
                                {isOwn && (
                                  <span className="inline-flex items-center gap-1 text-xs font-bold text-indigo-700 dark:text-indigo-300">
                                    <UserCheck className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                                    <span>تكليفي الخاص</span>
                                  </span>
                                )}
                                <span
                                  className={`inline-flex items-center gap-1 text-xs font-bold ${statusMeta.textClass}`}
                                >
                                  {status === 'completed' ? (
                                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                                  ) : status === 'in_progress' ? (
                                    <Clock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                                  ) : (
                                    <CircleDashed className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                                  )}
                                  <span>{statusMeta.label}</span>
                                </span>
                                {assign.isPinned && (
                                  <span className="inline-flex items-center gap-1 text-xs font-semibold text-violet-700 dark:text-violet-300">
                                    <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">
                                      ·
                                    </span>
                                    <Pin className="w-3 h-3 shrink-0" aria-hidden="true" />
                                    <span>مثبّت</span>
                                  </span>
                                )}
                              </div>

                              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500 dark:text-slate-400">
                                <span>{formatSpecialSectorLabel(assign.gender)}</span>
                                <span aria-hidden="true">·</span>
                                <span className="tabular-nums">
                                  المكلف بهم:{' '}
                                  <strong className="font-mono text-slate-700 dark:text-slate-200">
                                    {total}
                                  </strong>{' '}
                                  مخدوم
                                </span>
                                <span aria-hidden="true">·</span>
                                <span>{formatSpecialDurationLabel(assign)}</span>
                                <span aria-hidden="true">·</span>
                                <span dir="ltr" className="font-mono tabular-nums">
                                  {assign.startDate}
                                </span>
                                {hasSearchQuery && matchedMemberIds.size > 0 && (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <span className="font-bold text-indigo-700 dark:text-indigo-300 tabular-nums">
                                      مطابق في المخدومين ({matchedMemberIds.size})
                                    </span>
                                  </>
                                )}
                              </div>
                            </div>

                            {/* Left/End: Progress Bar + Numeric Ratio + Chevron */}
                            <div className="flex items-center gap-4 shrink-0 md:w-72">
                              <div className="flex-1 space-y-1.5">
                                <div className="flex items-center justify-between text-xs tabular-nums">
                                  <span className="font-mono font-bold text-[#0E2A47] dark:text-slate-100">
                                    {visited}/{total}
                                  </span>
                                  <span className={`font-mono font-bold ${statusMeta.textClass}`}>
                                    {pct}%
                                  </span>
                                </div>
                                <div
                                  className="w-full h-2 bg-slate-200/90 dark:bg-slate-800 rounded-full overflow-hidden"
                                  role="progressbar"
                                  aria-valuenow={pct}
                                  aria-valuemin={0}
                                  aria-valuemax={100}
                                  aria-label={`نسبة إنجاز ${assign.servantName}`}
                                >
                                  <div
                                    className={`h-full rounded-full transition-[width] duration-200 ${statusMeta.barClass}`}
                                    style={{ width: `${pct}%` }}
                                  />
                                </div>
                              </div>

                              <ChevronDown
                                className={`w-5 h-5 text-slate-400 dark:text-slate-500 shrink-0 transition-transform duration-200 ${
                                  isExpanded ? 'rotate-180 text-[#0E2A47] dark:text-slate-200' : ''
                                }`}
                                aria-hidden="true"
                              />
                            </div>
                          </button>

                          {/* Expanded Assigned Members List */}
                          {isExpanded && (
                            <div
                              id={`servant-members-${assign.id}`}
                              data-testid={`servant-accordion-content-${assign.id}`}
                              className="border-t border-slate-100 dark:border-slate-800 bg-[#FCF9F2]/40 dark:bg-slate-950/40"
                            >
                              {assign.members.length === 0 ? (
                                <p className="px-5 py-6 text-center text-xs text-slate-500 dark:text-slate-400">
                                  لا يوجد مخدومون مضافون في هذا التكليف حالياً.
                                </p>
                              ) : (
                                <ul className="divide-y divide-slate-100 dark:divide-slate-800/90">
                                  {assign.members.map((item, idx) => {
                                    const hasValidPhone = Boolean(item.phone && item.phone !== '—');
                                    const whatsappMsg = `سلام ونعمة يا ${item.memberName.split(' ')[0]}، وحشتنا في أسرة القديس أغسطينوس! بنطمن عليك ونتمنى نشوفك قريب.`;
                                    const memberObj = memberMap.get(item.memberId);
                                    const isSearchMatch =
                                      hasSearchQuery && matchedMemberIds.has(item.memberId);
                                    const attStatus = getMemberAttendanceStatusBadge(
                                      item.memberId,
                                      attendanceRecords,
                                      analyticsLatestAttendanceDate,
                                      analyticsAttendanceSummaryMap,
                                      analyticsHolidaySet
                                    );
                                    const attTextClass =
                                      attStatus.status === 'present_recent'
                                        ? 'text-emerald-700 dark:text-emerald-400'
                                        : attStatus.status === 'never_attended'
                                        ? 'text-slate-500 dark:text-slate-400'
                                        : (attStatus.effectiveDays ?? 0) >= 28
                                        ? 'text-rose-700 dark:text-rose-400'
                                        : (attStatus.effectiveDays ?? 0) >= 14
                                        ? 'text-orange-700 dark:text-orange-400'
                                        : 'text-amber-700 dark:text-amber-400';

                                    return (
                                      <li
                                        key={item.memberId}
                                        className={`px-4 sm:px-5 py-3.5 flex flex-col gap-2.5 transition-colors ${
                                          isSearchMatch
                                            ? 'bg-indigo-50/70 dark:bg-indigo-950/35'
                                            : item.isVisited
                                            ? 'bg-emerald-50/40 dark:bg-emerald-950/15'
                                            : ''
                                        }`}
                                      >
                                        <div className="min-w-0 space-y-1">
                                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                                            <p
                                              data-testid={`analytics-member-name-${item.memberId}`}
                                              className="text-xs sm:text-sm font-bold text-[#0E2A47] dark:text-slate-100"
                                            >
                                              <span className="font-mono tabular-nums text-slate-400 me-1.5">
                                                {idx + 1}.
                                              </span>
                                              {item.memberName}
                                            </p>
                                            {assign.gender === 'all' && memberObj && (
                                              <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                                                · {memberObj.gender === 'male' ? 'شباب' : 'شابات'}
                                              </span>
                                            )}
                                            <span
                                              title={
                                                attStatus.lastDateUTC
                                                  ? `آخر حضور: ${attStatus.lastDateUTC}`
                                                  : 'لم يسجل له حضور بعد'
                                              }
                                              className={`text-xs font-semibold ${attTextClass}`}
                                            >
                                              · {attStatus.label}
                                            </span>
                                          </div>

                                          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-xs text-slate-500 dark:text-slate-400">
                                            <span dir="ltr" className="font-mono tabular-nums">
                                              {item.phone}
                                            </span>
                                            {item.isVisited && item.visitTimestampUTC && (
                                              <>
                                                <span aria-hidden="true">·</span>
                                                <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                                                  تم الافتقاد{' '}
                                                  <span className="font-mono tabular-nums">
                                                    {item.visitTimestampUTC.split('T')[0]}{' '}
                                                    {formatTimeFromUTC(item.visitTimestampUTC)}
                                                  </span>
                                                </span>
                                              </>
                                            )}
                                          </div>
                                        </div>

                                        <div
                                          data-testid={`analytics-member-actions-${item.memberId}`}
                                          className="flex items-center gap-1.5 sm:gap-2 flex-wrap pt-2 border-t border-slate-100/90 dark:border-slate-800/80"
                                        >
                                          {hasValidPhone && (
                                            <>
                                              <a
                                                href={`tel:${item.phone}`}
                                                aria-label={`اتصال بـ ${item.memberName}`}
                                                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100 dark:hover:bg-indigo-950 text-xs font-bold transition-colors whitespace-nowrap"
                                              >
                                                <Phone className="w-3.5 h-3.5" aria-hidden="true" />
                                                <span>اتصال</span>
                                              </a>
                                              <a
                                                href={buildWhatsAppUrl(item.phone, whatsappMsg)}
                                                target="_blank"
                                                rel="noopener noreferrer"
                                                aria-label={`واتساب ${item.memberName}`}
                                                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#25D366]/15 dark:bg-[#25D366]/20 text-[#128C7E] dark:text-[#4ADE80] hover:bg-[#25D366]/25 text-xs font-bold transition-colors whitespace-nowrap"
                                              >
                                                <WhatsAppIcon className="w-3.5 h-3.5 shrink-0" />
                                                <span>واتساب</span>
                                              </a>
                                            </>
                                          )}

                                          <label
                                            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer border transition-colors whitespace-nowrap ${
                                              item.isVisited
                                                ? 'bg-emerald-600 text-white border-emerald-600 shadow-2xs'
                                                : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700'
                                            }`}
                                          >
                                            <input
                                              type="checkbox"
                                              checked={item.isVisited}
                                              onChange={() =>
                                                toggleSpecialMemberVisit(assign.id, item.memberId)
                                              }
                                              aria-label={`حالة افتقاد ${item.memberName}`}
                                              className="w-3.5 h-3.5 rounded accent-emerald-600 cursor-pointer"
                                            />
                                            <span>
                                              {item.isVisited ? 'تم الافتقاد ✓' : 'مربع التصحيح'}
                                            </span>
                                          </label>
                                        </div>
                                      </li>
                                    );
                                  })}
                                </ul>
                              )}
                            </div>
                          )}
                        </article>
                      );
                    };

                    return (
                      <>
                        {ownFilteredAssignments.length > 0 && (
                          <div className="space-y-3" data-testid="own-assignments-section">
                            <div className="flex items-center justify-between gap-2 px-1">
                              <h4 className="text-xs sm:text-sm font-bold text-indigo-800 dark:text-indigo-300 flex items-center gap-1.5">
                                <UserCheck className="w-4 h-4 shrink-0" aria-hidden="true" />
                                <span>تكليفي وافتقادي الشخصي</span>
                              </h4>
                              <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                                {ownFilteredAssignments.length}
                              </span>
                            </div>
                            <div className="space-y-3">
                              {ownFilteredAssignments.map(renderAssignmentCard)}
                            </div>
                          </div>
                        )}

                        {otherFilteredAssignments.length > 0 && (
                          <div className="space-y-3" data-testid="other-assignments-section">
                            {ownFilteredAssignments.length > 0 && (
                              <div className="flex items-center justify-between gap-2 px-1 pt-2 border-t border-slate-200/80 dark:border-slate-800">
                                <h4 className="text-xs sm:text-sm font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                                  <Users className="w-4 h-4 shrink-0 text-slate-500 dark:text-slate-400" aria-hidden="true" />
                                  <span>متابعة تكليفات باقي الخدام</span>
                                </h4>
                                <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                                  {otherFilteredAssignments.length}
                                </span>
                              </div>
                            )}
                            <div className="space-y-3">
                              {otherFilteredAssignments.map(renderAssignmentCard)}
                            </div>
                          </div>
                        )}
                      </>
                    );
                  })()}
                </div>
              )}
            </>
          ) : (
            /* GENERAL VISITATION MODE LIVE LOG */
            <div className="bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 rounded-2xl shadow-sm overflow-hidden">
              <div className="p-5 flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-800">
                <div>
                  <h3 className="font-bold text-[#0E2A47] dark:text-slate-100 text-base flex items-center gap-2">
                    <FileText className="w-4 h-4 text-teal-700 dark:text-teal-400" aria-hidden="true" />
                    <span>سجل حركة الافتقاد اللحظي (النظام العام)</span>
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                    الإجمالي: <strong className="font-mono">{generalVisitLogs.length}</strong> حركة
                    افتقاد مسجلة
                  </p>
                </div>

                {generalVisitLogs.length > 0 && (
                  <div className="relative w-full sm:w-64">
                    <Search
                      className="w-4 h-4 text-slate-400 absolute top-1/2 -translate-y-1/2 start-3 pointer-events-none"
                      aria-hidden="true"
                    />
                    <input
                      type="search"
                      value={generalLogSearch}
                      onChange={(e) => setGeneralLogSearch(e.target.value)}
                      placeholder="بحث بالخادم أو المخدوم..."
                      aria-label="بحث في سجل الافتقاد العام"
                      className="w-full ps-9 pe-3 py-2 text-xs bg-[#FCF9F2]/70 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl"
                    />
                  </div>
                )}
              </div>

              <div className="max-h-[460px] overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                {filteredGeneralVisitLogs.length > 0 ? (
                  filteredGeneralVisitLogs.map((log) => (
                    <div
                      key={log.id}
                      className="px-5 py-3.5 hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors flex flex-wrap justify-between items-center gap-3"
                    >
                      <div>
                        <p className="font-bold text-[#0E2A47] dark:text-slate-100 text-sm">
                          الخادم:{' '}
                          <span className="text-teal-800 dark:text-teal-300">{log.servantName}</span>{' '}
                          <span className="text-slate-400 font-normal">← افتقد المخدوم:</span>{' '}
                          <span>{log.memberName}</span>
                        </p>
                        <span className="text-slate-500 dark:text-slate-400 text-xs block mt-0.5">
                          تاريخ الزيارة:{' '}
                          <span className="font-mono tabular-nums">{log.visitDate}</span>
                        </span>
                      </div>
                      <span className="text-emerald-700 dark:text-emerald-400 font-semibold text-xs tabular-nums">
                        الساعة <span className="font-mono">{formatTimeFromUTC(log.timestampUTC)}</span>{' '}
                        · <span className="font-mono">{log.visitDate}</span>
                      </span>
                    </div>
                  ))
                ) : (
                  <div className="p-10 text-center text-slate-500 dark:text-slate-400">
                    {generalVisitLogs.length === 0
                      ? 'لم يتم تسجيل أي زيارات افتقاد في النظام العام بعد.'
                      : 'لا توجد نتائج مطابقة للبحث.'}
                  </div>
                )}
              </div>
            </div>
          )}
        </section>
      )}

      {/* ===================================================================== */}
      {/* TAB 2: NOTES INBOX (ADMIN ONLY)                                       */}
      {/* ===================================================================== */}
      {activeTab === 'notes' && (
        <section
          role="tabpanel"
          id="panel-notes"
          aria-labelledby="tab-notes"
          className="bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 rounded-2xl p-5 shadow-sm space-y-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-bold text-[#0E2A47] dark:text-slate-100">
                صندوق الملاحظات (للمسؤولين فقط)
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                جميع الملاحظات التي أرسلها الخدام خلال الحضور أو الافتقاد · غير مراجعة:{' '}
                <strong className="font-mono text-amber-700 dark:text-amber-400">
                  {unreviewedNotesCount}
                </strong>
              </p>
            </div>

            <div className="flex items-center gap-1 p-1 bg-slate-100/90 dark:bg-slate-950 border border-slate-200/80 dark:border-slate-800 rounded-xl">
              {(
                [
                  ['all', 'الكل'],
                  ['pending', 'جديدة'],
                  ['reviewed', 'تمت المراجعة'],
                ] as const
              ).map(([val, label]) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => setNoteReviewFilter(val)}
                  className={`px-3 py-1.5 text-xs font-bold rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                    noteReviewFilter === val
                      ? 'bg-[#0E2A47] dark:bg-[#1E3A8A] text-white shadow-2xs'
                      : 'text-slate-600 dark:text-slate-300 hover:text-[#0E2A47] dark:hover:text-white'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {/* Notes Filters */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-1">
            <div className="relative">
              <Search
                className="w-4 h-4 text-slate-400 absolute top-1/2 -translate-y-1/2 start-3 pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="search"
                value={noteSearch}
                onChange={(e) => setNoteSearch(e.target.value)}
                placeholder="بحث بالمخدوم أو نص الملاحظة..."
                aria-label="بحث في الملاحظات"
                className="w-full ps-9 pe-3 py-2 text-xs bg-[#FCF9F2]/70 dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700 rounded-xl"
              />
            </div>

            <select
              aria-label="تصفية حسب الخادم"
              value={noteServantId}
              onChange={(e) => setNoteServantId(e.target.value)}
              className="px-3 py-2 text-xs font-semibold bg-[#FCF9F2]/70 dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700 rounded-xl"
            >
              <option value="all">جميع الخدام</option>
              {approvedUsers.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.fullName}
                </option>
              ))}
            </select>

            <select
              aria-label="تصفية حسب القطاع"
              value={noteGender}
              onChange={(e) => setNoteGender(e.target.value as 'all' | Gender)}
              className="px-3 py-2 text-xs font-semibold bg-[#FCF9F2]/70 dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700 rounded-xl"
            >
              <option value="all">جميع القطاعات</option>
              <option value="male">شباب</option>
              <option value="female">شابات</option>
            </select>

            <input
              type="date"
              aria-label="تصفية حسب التاريخ"
              value={noteDate}
              onChange={(e) => setNoteDate(e.target.value)}
              className="px-3 py-2 text-xs font-mono bg-[#FCF9F2]/70 dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700 rounded-xl"
            />
          </div>

          {filteredNotes.length === 0 ? (
            <div className="py-12 text-center text-sm text-slate-500 dark:text-slate-400">
              لا توجد ملاحظات مطابقة للفلاتر المحددة.
            </div>
          ) : (
            <div className="space-y-3">
              <ul className="divide-y divide-slate-100 dark:divide-slate-800">
                {notesSlice.visibleItems.map((note) => {
                  const member = memberMap.get(note.memberId);
                  return (
                    <li
                      key={note.id}
                      className={`py-4 flex flex-wrap items-start justify-between gap-4 ${
                        note.reviewedByAdmin ? 'opacity-75' : ''
                      }`}
                    >
                      <div className="min-w-0 flex-1 space-y-2">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
                          <span className="font-bold text-sm text-[#0E2A47] dark:text-slate-100">
                            {member?.fullName || 'مخدوم'}
                          </span>
                          <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">
                            ·
                          </span>
                          <span className="font-semibold text-indigo-700 dark:text-indigo-300">
                            {note.category === 'visitation' ? 'ملاحظة افتقاد' : 'ملاحظة حضور'}
                          </span>
                          <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">
                            ·
                          </span>
                          <span className="text-slate-500 dark:text-slate-400">
                            بواسطة: {note.servantName}
                          </span>
                          <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">
                            ·
                          </span>
                          <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                            {note.timestampUTC.split('T')[0]} ({formatTimeFromUTC(note.timestampUTC)})
                          </span>
                        </div>
                        <p className="text-sm text-slate-800 dark:text-slate-200 leading-relaxed bg-[#FCF9F2]/80 dark:bg-slate-950/80 px-3.5 py-2.5 rounded-xl border border-slate-200/70 dark:border-slate-800">
                          {note.text}
                        </p>
                      </div>

                      <button
                        type="button"
                        onClick={() => toggleNoteReviewed(note.id)}
                        className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-bold rounded-xl border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                          note.reviewedByAdmin
                            ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                            : 'bg-amber-50 dark:bg-slate-800 text-[#0E2A47] dark:text-amber-200 border-amber-300 dark:border-slate-700 hover:bg-amber-100 dark:hover:bg-slate-700'
                        }`}
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>{note.reviewedByAdmin ? 'تمت المراجعة ✓' : 'تحديد كمراجعة'}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
              {notesSlice.hasMore && (
                <div
                  ref={notesSlice.sentinelRef}
                  className="pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs"
                >
                  <span className="text-slate-500 dark:text-slate-400 tabular-nums">
                    عرض <strong className="font-mono">{notesSlice.visibleCount}</strong> من{' '}
                    <strong className="font-mono">{notesSlice.totalCount}</strong> ملاحظة
                  </span>
                  <button
                    type="button"
                    onClick={notesSlice.showMore}
                    className="px-3.5 py-1.5 font-bold rounded-lg bg-[#0E2A47] hover:bg-[#1E3A8A] text-white transition-colors cursor-pointer"
                  >
                    عرض المزيد
                  </button>
                </div>
              )}
            </div>
          )}
        </section>
      )}

      {/* ===================================================================== */}
      {/* TAB 3: REPORTS & CHARTS                                               */}
      {/* ===================================================================== */}
      {activeTab === 'reports' && (
        <section
          role="tabpanel"
          id="panel-reports"
          aria-labelledby="tab-reports"
          className="space-y-6"
        >
          {/* Charts Row */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Chart 1: Attendance Trend */}
            <div className="bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 rounded-2xl p-5 shadow-sm flex flex-col gap-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm sm:text-base font-bold text-[#0E2A47] dark:text-slate-100">
                    اتجاه الحضور لآخر الأيام المسجلة
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    مقارنة حضور قطاعي الشباب والشابات عبر آخر {attendanceTrendData.length || 0} اجتماعات
                  </p>
                </div>
                <div className="flex items-center gap-3 text-xs font-semibold">
                  <span className="inline-flex items-center gap-1.5 text-indigo-700 dark:text-indigo-300">
                    <span className="w-2.5 h-2.5 rounded-xs bg-indigo-600" aria-hidden="true" />
                    شباب
                  </span>
                  <span className="inline-flex items-center gap-1.5 text-rose-700 dark:text-rose-300">
                    <span className="w-2.5 h-2.5 rounded-xs bg-rose-500" aria-hidden="true" />
                    شابات
                  </span>
                </div>
              </div>

              {attendanceTrendData.length === 0 ? (
                <div className="h-64 flex items-center justify-center text-xs text-slate-500 dark:text-slate-400">
                  لا توجد سجلات حضور كافية لعرض الرسم البياني بعد.
                </div>
              ) : (
                <div className="h-64 w-full" dir="ltr">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={attendanceTrendData}
                      margin={{ top: 8, right: 12, left: -12, bottom: 4 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" stroke="#94a3b8" strokeOpacity={0.22} />
                      <XAxis
                        dataKey="shortDate"
                        tick={{ fontSize: 11, fill: '#64748b' }}
                        axisLine={{ stroke: '#cbd5e1', strokeOpacity: 0.5 }}
                        tickLine={false}
                      />
                      <YAxis
                        allowDecimals={false}
                        tick={{ fontSize: 11, fill: '#64748b' }}
                        axisLine={false}
                        tickLine={false}
                      />
                      <Tooltip
                        contentStyle={{
                          borderRadius: '12px',
                          border: '1px solid rgba(148,163,184,0.35)',
                          backgroundColor: '#0f172a',
                          color: '#f8fafc',
                          fontSize: '12px',
                          direction: 'rtl',
                        }}
                        labelFormatter={(label) => `التاريخ: ${label}`}
                      />
                      <Bar
                        dataKey="شباب"
                        stackId="a"
                        fill="#4f46e5"
                        maxBarSize={48}
                        isAnimationActive={false}
                        radius={[0, 0, 4, 4]}
                      />
                      <Bar
                        dataKey="شابات"
                        stackId="a"
                        fill="#e11d48"
                        maxBarSize={48}
                        isAnimationActive={false}
                        radius={[4, 4, 0, 0]}
                      />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>

            {/* Chart 2: Assignments / Visitation Completion Breakdown */}
            <div className="bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 rounded-2xl p-5 shadow-sm flex flex-col justify-between gap-4">
              <div>
                <h3 className="text-sm sm:text-base font-bold text-[#0E2A47] dark:text-slate-100">
                  {computedAssignments.length > 0
                    ? 'توزيع حالة تكليفات الخدام'
                    : 'توزيع إنجاز دورة الافتقاد'}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  {computedAssignments.length > 0
                    ? 'نظرة سريعة على التكليفات المكتملة والجارية والتي لم تبدأ بعد'
                    : 'نسبة المخدومين الذين تم افتقادهم مقارنة بالمتبقي'}
                </p>
              </div>

              {assignmentsPieData.length === 0 ? (
                <div className="h-48 flex items-center justify-center text-xs text-slate-500 dark:text-slate-400">
                  لا توجد بيانات افتقاد متاحة للعرض حالياً.
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 items-center gap-4">
                  <div className="h-52 w-full" dir="ltr">
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie
                          data={assignmentsPieData}
                          dataKey="value"
                          nameKey="name"
                          cx="50%"
                          cy="50%"
                          innerRadius={52}
                          outerRadius={80}
                          paddingAngle={3}
                          isAnimationActive={false}
                        >
                          {assignmentsPieData.map((entry) => (
                            <Cell key={entry.key} fill={entry.color} />
                          ))}
                        </Pie>
                        <Tooltip
                          contentStyle={{
                            borderRadius: '12px',
                            border: '1px solid rgba(148,163,184,0.35)',
                            backgroundColor: '#0f172a',
                            color: '#f8fafc',
                            fontSize: '12px',
                            direction: 'rtl',
                          }}
                        />
                      </PieChart>
                    </ResponsiveContainer>
                  </div>

                  <div className="space-y-3">
                    {assignmentsPieData.map((item) => (
                      <div
                        key={item.key}
                        className="flex items-center justify-between text-xs sm:text-sm pb-2 border-b border-slate-100 dark:border-slate-800 last:border-0 last:pb-0"
                      >
                        <span className="inline-flex items-center gap-2 font-semibold text-slate-700 dark:text-slate-200">
                          <span
                            className="w-2.5 h-2.5 rounded-full shrink-0"
                            style={{ backgroundColor: item.color }}
                            aria-hidden="true"
                          />
                          <span>{item.name}</span>
                        </span>
                        <span className="font-mono font-bold tabular-nums text-[#0E2A47] dark:text-white">
                          {item.value}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Sector Visitation Breakdown */}
              <div className="pt-3 border-t border-slate-100 dark:border-slate-800 grid grid-cols-2 gap-4 text-xs">
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between tabular-nums">
                    <span className="font-bold text-indigo-700 dark:text-indigo-300">افتقاد الشباب</span>
                    <span className="font-mono font-bold text-slate-700 dark:text-slate-200">
                      {visitedMales}/{totalMales} ({maleVisitationPct}%)
                    </span>
                  </div>
                  <div className="h-1.5 w-full rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-indigo-600 dark:bg-indigo-400"
                      style={{ width: `${maleVisitationPct}%` }}
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between tabular-nums">
                    <span className="font-bold text-rose-700 dark:text-rose-300">افتقاد الشابات</span>
                    <span className="font-mono font-bold text-slate-700 dark:text-slate-200">
                      {visitedFemales}/{totalFemales} ({femaleVisitationPct}%)
                    </span>
                  </div>
                  <div className="h-1.5 w-full rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-rose-500 dark:bg-rose-400"
                      style={{ width: `${femaleVisitationPct}%` }}
                    />
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Quick Absentees Report */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 rounded-2xl p-5 shadow-sm space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Clock className="w-4 h-4 text-amber-600 dark:text-amber-400" aria-hidden="true" />
                <h3 className="text-sm sm:text-base font-bold text-[#0E2A47] dark:text-slate-100 tabular-nums">
                  تقرير الغائبين السريع ({absenteesReport.length})
                </h3>
              </div>

              <div className="flex flex-wrap items-center gap-2 text-xs">
                <label htmlFor="abs-days-input" className="text-slate-500 dark:text-slate-400">
                  مدة الغياب:
                </label>
                <input
                  id="abs-days-input"
                  type="number"
                  min={1}
                  value={absenceDurationAmount}
                  onChange={(e) =>
                    setAbsenceDurationAmount(Math.max(1, Number(e.target.value) || 1))
                  }
                  className="w-16 px-2 py-1.5 text-xs font-mono font-bold text-center bg-[#FCF9F2] dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
                <select
                  aria-label="وحدة مدة الغياب في التقرير السريع"
                  value={absenceDurationUnit}
                  onChange={(e) =>
                    setAbsenceDurationUnit(e.target.value as AbsenceDurationUnit)
                  }
                  className="px-2.5 py-1.5 text-xs font-bold text-[#0E2A47] dark:text-slate-100 bg-[#FCF9F2] dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg cursor-pointer"
                >
                  {(Object.keys(ABSENCE_UNIT_LABELS) as AbsenceDurationUnit[]).map((unitKey) => (
                    <option key={unitKey} value={unitKey}>
                      {ABSENCE_UNIT_LABELS[unitKey]}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <p className="text-xs text-slate-500 dark:text-slate-400">
              يتم جلب المخدومين المطابقين فقط من <strong>بيانات سجل الحضور</strong> ضمن النطاق{' '}
              <strong className="font-mono tabular-nums text-[#0E2A47] dark:text-amber-300">
                {absenceDayRange.maxDaysExclusive - absenceDayRange.minDays === 1
                  ? `${absenceDayRange.minDays} يوم`
                  : `${absenceDayRange.minDays} – ${absenceDayRange.maxDaysExclusive - 1} يوم`}
              </strong>{' '}
              (بدون المخدومين الذين لم يحضروا بعد).
            </p>

            {absenteesReport.length === 0 ? (
              <p className="py-8 text-center text-xs text-slate-500 dark:text-slate-400">
                لا يوجد مخدومون مطابقون لمدة غياب {absenceDurationAmount}{' '}
                {ABSENCE_UNIT_LABELS[absenceDurationUnit]}.
              </p>
            ) : (
              <div className="space-y-2">
                <ul className="divide-y divide-slate-100 dark:divide-slate-800 max-h-96 overflow-y-auto">
                  {absenteesSlice.visibleItems.map(({ member, lastDateUTC, daysAbsent }) => {
                    const hasValidPhone = Boolean(member.phone && member.phone !== '—');
                    const whatsappMsg = `سلام ونعمة يا ${member.fullName.split(' ')[0]}، مفتقدينك جداً في اجتماع أسرة القديس أغسطينوس!`;
                    return (
                      <li
                        key={member.id}
                        className="py-3 flex flex-col gap-2 text-xs"
                      >
                        <div className="min-w-0">
                          <p
                            data-testid={`absentees-report-name-${member.id}`}
                            className="font-bold text-[#0E2A47] dark:text-slate-100"
                          >
                            {member.fullName}
                          </p>
                          <p className="text-amber-700 dark:text-amber-400 mt-0.5 tabular-nums">
                            {daysAbsent === null ? (
                              'لم يحضروا بعد'
                            ) : (
                              <>
                                غائب منذ <span className="font-mono font-bold">{daysAbsent}</span>{' '}
                                يوم
                                {lastDateUTC && (
                                  <span className="text-slate-400">
                                    {' '}
                                    · آخر حضور: <span className="font-mono">{lastDateUTC}</span>
                                  </span>
                                )}
                              </>
                            )}
                          </p>
                        </div>

                        <div
                          data-testid={`absentees-report-actions-${member.id}`}
                          className="flex flex-wrap items-center gap-1.5 pt-1.5 border-t border-slate-100/80 dark:border-slate-800/80"
                        >
                          {hasValidPhone ? (
                            <>
                              <a
                                href={`tel:${member.phone}`}
                                aria-label={`اتصال بـ ${member.fullName}`}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 font-bold hover:bg-indigo-100 dark:hover:bg-indigo-950 transition-colors"
                              >
                                <Phone className="w-3.5 h-3.5" aria-hidden="true" />
                                <span>اتصال</span>
                              </a>
                              <a
                                href={buildWhatsAppUrl(member.phone, whatsappMsg)}
                                target="_blank"
                                rel="noopener noreferrer"
                                aria-label={`واتساب ${member.fullName}`}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#25D366]/15 dark:bg-[#25D366]/20 text-[#128C7E] dark:text-[#4ADE80] font-bold hover:bg-[#25D366]/25 transition-colors"
                              >
                                <WhatsAppIcon className="w-3.5 h-3.5 shrink-0" />
                                <span>واتساب</span>
                              </a>
                            </>
                          ) : (
                            <button
                              type="button"
                              onClick={() =>
                                pushToast(
                                  `لا يوجد رقم تليفون مسجل للمخدوم ${member.fullName}`,
                                  'warning'
                                )
                              }
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-400 font-semibold cursor-pointer"
                            >
                              <Phone className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>بدون رقم</span>
                            </button>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ul>
                {absenteesSlice.hasMore && (
                  <div
                    ref={absenteesSlice.sentinelRef}
                    className="pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs"
                  >
                    <span className="text-slate-500 dark:text-slate-400 tabular-nums">
                      عرض <strong className="font-mono">{absenteesSlice.visibleCount}</strong> من{' '}
                      <strong className="font-mono">{absenteesSlice.totalCount}</strong> غائب
                    </span>
                    <button
                      type="button"
                      onClick={absenteesSlice.showMore}
                      className="px-3.5 py-1.5 font-bold rounded-lg bg-[#0E2A47] hover:bg-[#1E3A8A] text-white transition-colors cursor-pointer"
                    >
                      عرض المزيد
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        </section>
      )}
    </div>
  );
};
