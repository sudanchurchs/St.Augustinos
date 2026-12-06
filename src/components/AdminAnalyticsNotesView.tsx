import React, { useDeferredValue, useMemo, useState } from 'react';
import {
  BarChart3,
  BellRing,
  CheckCircle2,
  Clock,
  FileText,
  HeartHandshake,
  MessageSquareText,
  Phone,
  Pin,
  Search,
  UserCheck,
  Users,
  UserX,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { FAMILY_BRAND_NAME, FAMILY_LOGO_PATH } from '../data/seedData';
import { useProgressiveSlice } from '../hooks/useProgressiveSlice';
import type { AbsenceDurationUnit, Gender } from '../types/app';
import {
  ABSENCE_UNIT_LABELS,
  buildAttendanceSummaryMap,
  buildWhatsAppUrl,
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
} from '../utils/augustineLogic';
import { WhatsAppIcon } from './WhatsAppIcon';

export const AdminAnalyticsNotesView: React.FC = () => {
  const {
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

  const { totalMales, totalFemales, totalVisited } = useMemo(() => {
    let males = 0;
    let females = 0;
    let visited = 0;
    for (const m of members) {
      if (m.gender === 'male') males += 1;
      else females += 1;
      if (m.isVisited) visited += 1;
    }
    return { totalMales: males, totalFemales: females, totalVisited: visited };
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

  // General mode live visit logs
  const generalVisitLogs = useMemo(
    () => visitHistory.filter((log) => log.mode === 'general'),
    [visitHistory]
  );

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

  return (
    <div className="space-y-6">
      {/* Welcoming Hero Banner */}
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
              <h2 className="text-xl sm:text-2xl font-bold mt-0.5">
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
              <strong className="font-mono text-[#F2D17B] text-sm">{unreviewedNotesCount}</strong>
            </div>
          </div>
        </div>
      </section>

      {/* Pending Servant Registration Notification (disappears immediately once approved or rejected) */}
      {pendingRegistrations.length > 0 && (
        <section
          aria-label="إشعار تسجيل خادم جديد"
          data-testid="analytics-pending-panel"
          className="bg-amber-50/90 dark:bg-amber-950/30 border-2 border-amber-400/90 dark:border-amber-700 rounded-2xl p-5 shadow-sm space-y-3.5"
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

          <div className="space-y-2.5">
            {pendingRegistrations.map((req) => (
              <div
                key={req.id}
                className="bg-white dark:bg-slate-900 border border-amber-200 dark:border-slate-700 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3 shadow-2xs"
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

      {/* Vibrant 4-Card KPI Strip */}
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
            <p className="text-xs font-bold text-slate-500 dark:text-slate-400">حضور اليوم (توقيت مصر)</p>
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
            تم افتقادهم: <span className="font-mono font-bold text-emerald-700">{totalVisited}</span>{' '}
            · متبقي:{' '}
            <span className="font-mono font-bold text-amber-700">
              {members.length - totalVisited}
            </span>
          </p>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-amber-200/70 dark:border-slate-800 rounded-2xl p-5 shadow-sm">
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
        </div>
      </section>

      {/* MODE-SPECIFIC VISITATION TRACKING PANEL */}
      {visitationMode === 'special' ? (
        /* SHOWN ONLY WHEN SPECIAL VISITATION MODE IS ACTIVE */
        <section className="space-y-4">
          <div className="bg-white dark:bg-slate-900 border border-indigo-200/80 dark:border-slate-800 rounded-2xl p-5 shadow-sm flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="font-bold text-[#0E2A47] dark:text-slate-100 text-base flex items-center gap-2">
                <BarChart3 className="w-5 h-5 text-indigo-600 dark:text-indigo-400" aria-hidden="true" />
                <span>مستوى تقدم الخدام في التكليفات الخاصة</span>
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                بطاقة مستقلة لكل خادم ومخدوميه المكلف بهم مع مربعات التصحيح وأزرار التواصل المباشر
              </p>
            </div>
            <span className="text-xs font-bold bg-indigo-50 dark:bg-indigo-950/60 text-indigo-800 dark:text-indigo-200 px-3 py-1.5 rounded-xl border border-indigo-200 dark:border-indigo-800">
              إجمالي التكليفات: <span className="font-mono">{specialAssignments.length}</span>
            </span>
          </div>

          {specialAssignments.length === 0 ? (
            <div className="bg-white dark:bg-slate-900 border border-amber-200/70 dark:border-slate-800 rounded-2xl p-10 text-center text-sm text-slate-500 dark:text-slate-400 shadow-sm">
              لا توجد تكليفات خاصة نشطة حالياً للمتابعة. يمكنك إنشاء تكليف جديد من تبويب الافتقاد والمتابعة.
            </div>
          ) : (
            <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
              {specialAssignments.map((assign) => {
                const visited = assign.members.filter((m) => m.isVisited).length;
                const pct =
                  assign.assignedCount > 0
                    ? Math.round((visited / assign.assignedCount) * 100)
                    : 0;

                return (
                  <article
                    key={assign.id}
                    className="bg-white dark:bg-slate-900 border border-indigo-200/80 dark:border-slate-800 rounded-2xl p-5 shadow-sm space-y-4 flex flex-col"
                  >
                    {/* Servant Card Header */}
                    <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-3">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <h4 className="font-bold text-[#0E2A47] dark:text-slate-100 text-base">
                            الخادم: {assign.servantName}
                          </h4>
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                              assign.gender === 'all'
                                ? 'bg-amber-100 text-amber-900 dark:bg-amber-950/60 dark:text-amber-300'
                                : assign.gender === 'male'
                                ? 'bg-indigo-100 text-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-300'
                                : 'bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300'
                            }`}
                          >
                            {formatSpecialSectorLabel(assign.gender)}
                          </span>
                          {assign.isPinned && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold bg-violet-100 text-violet-900 dark:bg-violet-950/70 dark:text-violet-200 border border-violet-300/80 dark:border-violet-700">
                              <Pin className="w-2.5 h-2.5 shrink-0" aria-hidden="true" />
                              <span>مثبّت</span>
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                          مدة التكليف:{' '}
                          <strong className="text-[#0E2A47] dark:text-slate-200">
                            {formatSpecialDurationLabel(assign)}
                          </strong>{' '}
                          · بدأ في:{' '}
                          <span dir="ltr" className="font-mono inline-block">
                            {assign.startDate}
                          </span>
                        </p>
                      </div>

                      <div className="text-center bg-amber-50 dark:bg-amber-950/50 text-amber-900 dark:text-amber-200 px-3 py-1.5 rounded-xl border border-amber-200 dark:border-amber-800 tabular-nums">
                        <span className="text-[11px] font-bold block">
                          <span className="font-mono">{visited}</span> من{' '}
                          <span className="font-mono">{assign.assignedCount}</span>
                        </span>
                        <span className="text-base font-extrabold font-mono">{pct}%</span>
                      </div>
                    </div>

                    {/* Progress Bar */}
                    <div className="w-full bg-slate-200 dark:bg-slate-800 rounded-full h-2 overflow-hidden">
                      <div
                        className="bg-gradient-to-l from-emerald-500 to-indigo-600 h-2 rounded-full transition-[width] duration-200"
                        style={{ width: `${pct}%` }}
                      />
                    </div>

                    {/* Assigned Members with Checkboxes & Contact Buttons */}
                    <div className="space-y-2.5 flex-1">
                      {assign.members.map((item, idx) => {
                        const hasValidPhone = Boolean(item.phone && item.phone !== '—');
                        const whatsappMsg = `سلام ونعمة يا ${item.memberName.split(' ')[0]}، وحشتنا في أسرة القديس أغسطينوس! بنطمن عليك ونتمنى نشوفك قريب.`;
                        const memberObj = memberMap.get(item.memberId);
                        const attStatus = getMemberAttendanceStatusBadge(
                          item.memberId,
                          attendanceRecords,
                          analyticsLatestAttendanceDate,
                          analyticsAttendanceSummaryMap,
                          analyticsHolidaySet
                        );
                        const attBadgeClass =
                          attStatus.status === 'present_recent'
                            ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                            : attStatus.status === 'never_attended'
                            ? 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                            : (attStatus.effectiveDays ?? 0) >= 28
                            ? 'bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300 border-rose-200 dark:border-rose-800'
                            : (attStatus.effectiveDays ?? 0) >= 14
                            ? 'bg-orange-100 text-orange-900 dark:bg-orange-950/60 dark:text-orange-300 border-orange-200 dark:border-orange-800'
                            : 'bg-amber-100 text-amber-900 dark:bg-amber-950/60 dark:text-amber-300 border-amber-200 dark:border-amber-800';

                        return (
                          <div
                            key={item.memberId}
                            className={`p-3 rounded-xl border flex flex-wrap items-center justify-between gap-2.5 transition-colors ${
                              item.isVisited
                                ? 'bg-emerald-50/80 dark:bg-emerald-950/30 border-emerald-300 dark:border-emerald-800'
                                : 'bg-[#FCF9F2]/70 dark:bg-slate-950 border-slate-200 dark:border-slate-800'
                            }`}
                          >
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <p className="text-xs sm:text-sm font-bold text-[#0E2A47] dark:text-slate-100">
                                  <span className="font-mono text-slate-400">{idx + 1}.</span>{' '}
                                  {item.memberName}
                                </p>
                                {assign.gender === 'all' && memberObj && (
                                  <span
                                    className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                                      memberObj.gender === 'male'
                                        ? 'bg-indigo-100 text-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-300'
                                        : 'bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300'
                                    }`}
                                  >
                                    {memberObj.gender === 'male' ? 'شباب' : 'شابات'}
                                  </span>
                                )}
                                <span
                                  title={
                                    attStatus.lastDateUTC
                                      ? `آخر حضور: ${attStatus.lastDateUTC}`
                                      : 'لم يسجل له حضور بعد'
                                  }
                                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold border ${attBadgeClass}`}
                                >
                                  {attStatus.label}
                                </span>
                              </div>
                              <p className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 mt-0.5">
                                {item.phone}
                              </p>
                              {item.isVisited && item.visitTimestampUTC && (
                                <p className="text-[11px] font-bold text-emerald-700 dark:text-emerald-400 mt-0.5">
                                  تم الافتقاد (
                                  <span className="font-mono">
                                    {item.visitTimestampUTC.split('T')[0]}{' '}
                                    {formatTimeFromUTC(item.visitTimestampUTC)}
                                  </span>
                                  )
                                </p>
                              )}
                            </div>

                            <div className="flex items-center gap-1.5 flex-wrap">
                              {hasValidPhone && (
                                <>
                                  <a
                                    href={`tel:${item.phone}`}
                                    aria-label={`اتصال بـ ${item.memberName}`}
                                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100 text-xs font-bold transition-colors"
                                  >
                                    <Phone className="w-3.5 h-3.5" aria-hidden="true" />
                                    <span>اتصال</span>
                                  </a>
                                  <a
                                    href={buildWhatsAppUrl(item.phone, whatsappMsg)}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    aria-label={`واتساب ${item.memberName}`}
                                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#25D366]/15 dark:bg-[#25D366]/20 text-[#128C7E] dark:text-[#4ADE80] hover:bg-[#25D366]/25 text-xs font-bold transition-colors"
                                  >
                                    <WhatsAppIcon className="w-3.5 h-3.5 shrink-0" />
                                    <span>واتساب</span>
                                  </a>
                                </>
                              )}

                              <label
                                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-bold cursor-pointer border transition-colors whitespace-nowrap ${
                                  item.isVisited
                                    ? 'bg-emerald-600 text-white border-emerald-600 shadow-xs'
                                    : 'bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-300 dark:border-slate-700 hover:bg-slate-300'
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
                                <span>{item.isVisited ? 'تم الافتقاد ✓' : 'مربع التصحيح'}</span>
                              </label>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      ) : (
        /* SHOWN ONLY WHEN GENERAL VISITATION MODE IS ACTIVE */
        <section className="bg-white dark:bg-slate-900 border border-amber-200/80 dark:border-slate-800 rounded-2xl shadow-sm overflow-hidden">
          <div className="px-5 py-4 bg-teal-50/70 dark:bg-slate-950/70 font-bold text-[#0E2A47] dark:text-slate-100 text-sm sm:text-base flex flex-wrap items-center justify-between gap-2 border-b border-teal-200/60 dark:border-slate-800">
            <span className="flex items-center gap-2">
              <FileText className="w-4 h-4 text-teal-700 dark:text-teal-400" aria-hidden="true" />
              <span>سجل حركة الافتقاد اللحظي (من افتقد من وكم الساعة؟)</span>
            </span>
            <span className="text-xs font-semibold text-slate-600 dark:text-slate-400 whitespace-nowrap">
              الإجمالي: <span className="font-mono font-bold">{generalVisitLogs.length}</span> حركة
            </span>
          </div>

          <div className="max-h-96 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800 text-xs">
            {generalVisitLogs.length > 0 ? (
              generalVisitLogs.map((log) => (
                <div
                  key={log.id}
                  className="p-4 hover:bg-amber-50/30 dark:hover:bg-slate-800/40 transition-colors flex flex-wrap justify-between items-center gap-3"
                >
                  <div>
                    <p className="font-bold text-[#0E2A47] dark:text-slate-100 text-sm">
                      الخادم: <span className="text-teal-800 dark:text-teal-300">{log.servantName}</span>{' '}
                      <span className="text-slate-400 font-normal">← افتقد المخدوم:</span>{' '}
                      <span>{log.memberName}</span>
                    </p>
                    <span className="text-slate-500 dark:text-slate-400 text-[11px] block mt-0.5">
                      تاريخ الزيارة: <span className="font-mono">{log.visitDate}</span>
                    </span>
                  </div>
                  <span className="bg-emerald-50 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-300 font-bold px-3 py-1.5 rounded-lg border border-emerald-200 dark:border-emerald-800 text-xs">
                    الساعة <span className="font-mono">{formatTimeFromUTC(log.timestampUTC)}</span> ·{' '}
                    <span className="font-mono">{log.visitDate}</span>
                  </span>
                </div>
              ))
            ) : (
              <div className="p-8 text-center text-slate-400">
                لم يتم تسجيل أي زيارات افتقاد في النظام العام بعد.
              </div>
            )}
          </div>
        </section>
      )}

      {/* NOTES INBOX (ADMIN ONLY) */}
      <section className="bg-white dark:bg-slate-900 border border-amber-200/80 dark:border-slate-800 rounded-2xl p-5 shadow-sm space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <div className="p-2 rounded-xl bg-amber-100/80 dark:bg-amber-950/50 text-[#0E2A47] dark:text-amber-300">
              <MessageSquareText className="w-4 h-4" aria-hidden="true" />
            </div>
            <div>
              <h3 className="text-base font-bold text-[#0E2A47] dark:text-slate-100">
                صندوق الملاحظات (للمسؤولين فقط)
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                جميع الملاحظات التي أرسلها الخدام خلال الحضور أو الافتقاد
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1 p-1 bg-amber-50 dark:bg-slate-800 border border-amber-200/70 dark:border-slate-700 rounded-xl">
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
                className={`px-3 py-1 text-xs font-bold rounded-lg cursor-pointer ${
                  noteReviewFilter === val
                    ? 'bg-[#0E2A47] text-white'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {/* Notes Filters */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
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
              className="w-full ps-9 pe-3 py-2 text-xs bg-[#FCF9F2]/70 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl"
            />
          </div>

          <select
            aria-label="تصفية حسب الخادم"
            value={noteServantId}
            onChange={(e) => setNoteServantId(e.target.value)}
            className="px-3 py-2 text-xs font-semibold bg-[#FCF9F2]/70 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl"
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
            className="px-3 py-2 text-xs font-semibold bg-[#FCF9F2]/70 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl"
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
            className="px-3 py-2 text-xs font-mono bg-[#FCF9F2]/70 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl"
          />
        </div>

        {filteredNotes.length === 0 ? (
          <div className="py-10 text-center text-sm text-slate-500 dark:text-slate-400">
            لا توجد ملاحظات مطابقة للفلاتر المحددة.
          </div>
        ) : (
          <div className="space-y-2">
            <ul className="divide-y divide-slate-100 dark:divide-slate-800">
              {notesSlice.visibleItems.map((note) => {
                const member = memberMap.get(note.memberId);
                return (
                  <li
                    key={note.id}
                    className={`py-4 flex flex-wrap items-start justify-between gap-4 ${
                      note.reviewedByAdmin ? 'opacity-80' : ''
                    }`}
                  >
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="font-bold text-sm text-[#0E2A47] dark:text-slate-100">
                          {member?.fullName || 'مخدوم'}
                        </span>
                        <span className="text-slate-300">·</span>
                        <span className="font-semibold text-indigo-700 dark:text-indigo-300">
                          {note.category === 'visitation' ? 'ملاحظة افتقاد' : 'ملاحظة حضور'}
                        </span>
                        <span className="text-slate-300">·</span>
                        <span className="text-slate-500 dark:text-slate-400">
                          بواسطة: {note.servantName}
                        </span>
                        <span className="text-slate-300">·</span>
                        <span className="font-mono text-slate-500">
                          {note.timestampUTC.split('T')[0]} ({formatTimeFromUTC(note.timestampUTC)})
                        </span>
                      </div>
                      <p className="text-sm text-slate-800 dark:text-slate-200 leading-relaxed bg-[#FCF9F2] dark:bg-slate-950 p-3 rounded-xl border border-amber-100 dark:border-slate-800">
                        {note.text}
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={() => toggleNoteReviewed(note.id)}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold rounded-xl border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                        note.reviewedByAdmin
                          ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                          : 'bg-amber-50 dark:bg-slate-800 text-[#0E2A47] dark:text-amber-200 border-amber-300 dark:border-slate-700 hover:bg-amber-100'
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
                className="pt-2 flex flex-wrap items-center justify-between gap-2 text-xs"
              >
                <span className="text-slate-500 dark:text-slate-400">
                  عرض <strong className="font-mono">{notesSlice.visibleCount}</strong> من{' '}
                  <strong className="font-mono">{notesSlice.totalCount}</strong> ملاحظة
                </span>
                <button
                  type="button"
                  onClick={notesSlice.showMore}
                  className="px-3 py-1.5 font-bold rounded-lg bg-[#0E2A47] hover:bg-[#1E3A8A] text-white transition-colors cursor-pointer"
                >
                  عرض المزيد
                </button>
              </div>
            )}
          </div>
        )}
      </section>

      {/* Quick Report: Absentees */}
      <div className="grid grid-cols-1 gap-6">
        {/* Absentees Report */}
        <section className="bg-white dark:bg-slate-900 border border-amber-200/70 dark:border-slate-800 rounded-2xl p-5 shadow-sm space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Clock className="w-4 h-4 text-amber-600" aria-hidden="true" />
              <h3 className="text-sm font-bold text-[#0E2A47] dark:text-slate-100">
                تقرير الغائبين السريع ({absenteesReport.length})
              </h3>
            </div>

            <div className="flex flex-wrap items-center gap-1.5 text-xs">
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
                className="w-16 px-2 py-1 text-xs font-mono font-bold text-center bg-[#FCF9F2] dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
              />
              <select
                aria-label="وحدة مدة الغياب في التقرير السريع"
                value={absenceDurationUnit}
                onChange={(e) =>
                  setAbsenceDurationUnit(e.target.value as AbsenceDurationUnit)
                }
                className="px-2.5 py-1 text-xs font-bold text-[#0E2A47] dark:text-slate-100 bg-[#FCF9F2] dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg cursor-pointer"
              >
                {(Object.keys(ABSENCE_UNIT_LABELS) as AbsenceDurationUnit[]).map((unitKey) => (
                  <option key={unitKey} value={unitKey}>
                    {ABSENCE_UNIT_LABELS[unitKey]}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            يتم جلب المخدومين المطابقين فقط من <strong>بيانات سجل الحضور</strong> ضمن النطاق{' '}
            <strong className="font-mono text-[#0E2A47] dark:text-amber-300">
              {absenceDayRange.maxDaysExclusive - absenceDayRange.minDays === 1
                ? `${absenceDayRange.minDays} يوم`
                : `${absenceDayRange.minDays} – ${absenceDayRange.maxDaysExclusive - 1} يوم`}
            </strong>{' '}
            (بدون المخدومين الذين لم يحضروا بعد).
          </p>

          {absenteesReport.length === 0 ? (
            <p className="py-8 text-center text-xs text-slate-500">
              لا يوجد مخدومون مطابقون لمدة غياب {absenceDurationAmount}{' '}
              {ABSENCE_UNIT_LABELS[absenceDurationUnit]}.
            </p>
          ) : (
            <div className="space-y-2">
              <ul className="divide-y divide-slate-100 dark:divide-slate-800 max-h-80 overflow-y-auto">
                {absenteesSlice.visibleItems.map(({ member, lastDateUTC, daysAbsent }) => {
                  const hasValidPhone = Boolean(member.phone && member.phone !== '—');
                  const whatsappMsg = `سلام ونعمة يا ${member.fullName.split(' ')[0]}، مفتقدينك جداً في اجتماع أسرة القديس أغسطينوس!`;
                  return (
                    <li
                      key={member.id}
                      className="py-2.5 flex items-center justify-between gap-2 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="font-bold text-[#0E2A47] dark:text-slate-100 truncate">
                          {member.fullName}
                        </p>
                        <p className="text-amber-700 dark:text-amber-400 mt-0.5">
                          {daysAbsent === null ? (
                            'لم يحضروا بعد'
                          ) : (
                            <>
                              غائب منذ <span className="font-mono font-bold">{daysAbsent}</span> يوم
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

                      <div className="flex items-center gap-1.5 shrink-0">
                        {hasValidPhone ? (
                          <>
                            <a
                              href={`tel:${member.phone}`}
                              aria-label={`اتصال بـ ${member.fullName}`}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 font-bold hover:bg-indigo-100 transition-colors"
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
                  className="pt-2 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs"
                >
                  <span className="text-slate-500 dark:text-slate-400">
                    عرض <strong className="font-mono">{absenteesSlice.visibleCount}</strong> من{' '}
                    <strong className="font-mono">{absenteesSlice.totalCount}</strong> غائب
                  </span>
                  <button
                    type="button"
                    onClick={absenteesSlice.showMore}
                    className="px-3 py-1.5 font-bold rounded-lg bg-[#0E2A47] hover:bg-[#1E3A8A] text-white transition-colors cursor-pointer"
                  >
                    عرض المزيد
                  </button>
                </div>
              )}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
