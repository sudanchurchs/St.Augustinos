import React, { useDeferredValue, useEffect, useMemo, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Clock,
  Lock,
  MessageCircle,
  Phone,
  Search,
  Send,
  ShieldAlert,
  UserCheck,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import type { Gender, Member } from '../types/app';
import {
  buildWhatsAppUrl,
  computeTodayAttendanceStats,
  formatTimeFromUTC,
  getMemberAttendanceSummary,
  getVisibleMembersForUser,
  isMemberPresentOnDate,
  matchesMemberSearch,
  sortMembersAlphabetically,
} from '../utils/augustineLogic';
import { InteractiveCalendarPopover } from './InteractiveCalendarPopover';

interface AttendanceViewProps {
  mode: 'register' | 'today';
}

export const AttendanceView: React.FC<AttendanceViewProps> = ({ mode }) => {
  const {
    currentUser,
    members,
    attendanceRecords,
    todayUTC,
    toggleAttendance,
    quickManualCheckIn,
    submitConfidentialNote,
  } = useApp();

  const [selectedDate, setSelectedDate] = useState<string>(todayUTC);
  const [search, setSearch] = useState('');
  const deferredSearch = useDeferredValue(search);
  const [manualMemberName, setManualMemberName] = useState('');
  const [adminGenderFilter, setAdminGenderFilter] = useState<'all' | Gender>('all');

  // Confidential Note Modal state (disappears strictly after sending)
  const [noteMember, setNoteMember] = useState<Member | null>(null);
  const [noteText, setNoteText] = useState('');
  const [recentlySentIds, setRecentlySentIds] = useState<Record<string, boolean>>({});

  // Reset date automatically to today's UTC date when switching mode or mounting
  useEffect(() => {
    setSelectedDate(todayUTC);
  }, [mode, todayUTC]);

  if (!currentUser) return null;

  const activeDate = mode === 'today' ? todayUTC : selectedDate;
  const isAdmin = currentUser.role === 'admin';

  const highlightedDates = useMemo(() => {
    const s = new Set<string>();
    for (const r of attendanceRecords) s.add(r.dateUTC);
    return s;
  }, [attendanceRecords]);

  const visibleMembers = useMemo(
    () => getVisibleMembersForUser(members, currentUser, adminGenderFilter),
    [members, currentUser, adminGenderFilter]
  );

  // Full gender-isolated scope for KPI breakdown (ignores adminGenderFilter so Youth + Young Women cards stay accurate)
  const kpiScopedMembers = useMemo(
    () => getVisibleMembersForUser(members, currentUser, 'all'),
    [members, currentUser]
  );

  const liveStats = useMemo(
    () => computeTodayAttendanceStats(kpiScopedMembers, attendanceRecords, activeDate),
    [kpiScopedMembers, attendanceRecords, activeDate]
  );

  const filteredMembers = useMemo(() => {
    const filtered = visibleMembers.filter((m) => matchesMemberSearch(m, deferredSearch));
    return sortMembersAlphabetically(filtered);
  }, [visibleMembers, deferredSearch]);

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

  const presentMembers = useMemo(
    () => filteredMembers.filter((m) => todayRecordsByMember.has(m.id)),
    [filteredMembers, todayRecordsByMember]
  );

  const totalPresentInScope = useMemo(
    () => visibleMembers.filter((m) => todayRecordsByMember.has(m.id)).length,
    [visibleMembers, todayRecordsByMember]
  );

  const attendancePct =
    visibleMembers.length > 0
      ? Math.round((totalPresentInScope / visibleMembers.length) * 100)
      : 0;

  const handleManualCheckInSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const res = quickManualCheckIn(manualMemberName, activeDate);
    if (res.status !== 'invalid') {
      setManualMemberName('');
    }
  };

  const handleSendNote = (e: React.FormEvent) => {
    e.preventDefault();
    if (!noteMember || !noteText.trim()) return;
    const ok = submitConfidentialNote(noteMember.id, 'attendance', noteText);
    if (ok) {
      // Strictly clear and hide note text immediately from servant screen
      setNoteText('');
      setRecentlySentIds((prev) => ({ ...prev, [noteMember.id]: true }));
      setNoteMember(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Vibrant Header Banner */}
      <div className="bg-gradient-to-l from-[#0E2A47] via-[#163B6B] to-[#1E3A8A] text-white rounded-2xl p-5 sm:p-6 shadow-md">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-xl sm:text-2xl font-bold">
              {mode === 'register' ? 'تسجيل الحضور اليومي' : 'حضور اليوم المباشر'}
            </h2>
            <p className="text-xs sm:text-sm text-blue-100/90 mt-1">
              {isAdmin
                ? 'عرض شامل لجميع القطاعات مع إمكانية اختيار التاريخ من التقويم'
                : currentUser.gender === 'male'
                ? 'قطاع الشباب فقط (عزل تام حسب الصلاحية)'
                : 'قطاع الشابات فقط (عزل تام حسب الصلاحية)'}
            </p>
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
                className="h-full bg-gradient-to-l from-[#F2D17B] to-emerald-400 rounded-full transition-all duration-300"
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
                isAdmin ? 'lg:grid-cols-4' : 'lg:grid-cols-3'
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
                    className="bg-gradient-to-l from-[#C99B3B] to-[#1E3A8A] h-1.5 rounded-full transition-all duration-300"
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

              {(isAdmin || currentUser.gender === 'male') && (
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

              {(isAdmin || currentUser.gender === 'female') && (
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
                className="px-5 py-2.5 bg-gradient-to-l from-[#0E2A47] to-[#1E3A8A] hover:brightness-110 text-white rounded-xl font-bold text-xs shadow-sm transition-all cursor-pointer whitespace-nowrap"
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

        {isAdmin && (
          <div className="flex items-center gap-1 p-1 bg-amber-50 dark:bg-slate-800 rounded-xl border border-amber-200/70 dark:border-slate-700">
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
                className={`px-3.5 py-1.5 text-xs font-bold rounded-lg transition-all whitespace-nowrap cursor-pointer ${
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

      {/* Attendance List / Table */}
      {mode === 'register' ? (
        <div className="bg-white dark:bg-slate-900 border border-amber-200/70 dark:border-slate-800 rounded-2xl shadow-sm overflow-hidden">
          {filteredMembers.length === 0 ? (
            <div className="py-12 px-6 text-center text-sm text-slate-500 dark:text-slate-400">
              لا يوجد مخدومون مطابقون لعبارة البحث الحالية.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm border-collapse">
                <thead>
                  <tr className="bg-amber-50/70 dark:bg-slate-950/70 border-b border-amber-200/60 dark:border-slate-800 text-xs font-bold text-[#0E2A47] dark:text-amber-200">
                    <th className="py-3.5 px-4 text-center w-20">حضور</th>
                    <th className="py-3.5 px-4 text-start">الاسم</th>
                    <th className="py-3.5 px-4 text-start">رقم التليفون</th>
                    <th className="py-3.5 px-4 text-start hidden lg:table-cell">تاريخ الميلاد</th>
                    <th className="py-3.5 px-4 text-start hidden md:table-cell">آخر تاريخ حضور</th>
                    <th className="py-3.5 px-4 text-center">إجمالي الحضور</th>
                    <th className="py-3.5 px-4 text-end">ملاحظة للمسؤولين</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {filteredMembers.map((m) => {
                    const isPresent = isMemberPresentOnDate(attendanceRecords, m.id, activeDate);
                    const summary = getMemberAttendanceSummary(m.id, attendanceRecords);
                    const sentBadge = recentlySentIds[m.id];

                    return (
                      <tr
                        key={m.id}
                        className={`transition-colors ${
                          isPresent
                            ? 'bg-emerald-50/50 dark:bg-emerald-950/20'
                            : 'hover:bg-amber-50/30 dark:hover:bg-slate-800/40'
                        }`}
                      >
                        <td className="py-3 px-4 text-center">
                          <button
                            type="button"
                            role="checkbox"
                            aria-checked={isPresent}
                            aria-label={`تسجيل حضور ${m.fullName}`}
                            onClick={() => toggleAttendance(m.id, activeDate)}
                            className={`inline-flex items-center justify-center w-9 h-9 rounded-xl border-2 transition-all cursor-pointer ${
                              isPresent
                                ? 'bg-emerald-600 border-emerald-600 text-white shadow-sm scale-105'
                                : 'bg-white dark:bg-slate-950 border-slate-300 dark:border-slate-600 text-transparent hover:border-emerald-500'
                            }`}
                          >
                            <Check className="w-5 h-5 stroke-[3]" aria-hidden="true" />
                          </button>
                        </td>

                        <td className="py-3 px-4">
                          <p className="font-bold text-[#0E2A47] dark:text-slate-100">
                            {m.fullName}
                          </p>
                          <p className="text-xs text-slate-500 dark:text-slate-400">
                            {m.gender === 'male' ? 'شباب' : 'شابات'}
                            {m.stage ? ` · ${m.stage}` : ''}
                          </p>
                        </td>

                        <td className="py-3 px-4">
                          <div className="flex items-center gap-2">
                            <span className="font-mono tabular-nums text-xs text-slate-700 dark:text-slate-300">
                              {m.phone}
                            </span>
                            {m.phone && m.phone !== '—' && (
                              <div className="flex items-center gap-1">
                                <a
                                  href={`tel:${m.phone}`}
                                  aria-label={`اتصال بـ ${m.fullName}`}
                                  className="p-1.5 rounded-lg bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100 transition-colors"
                                >
                                  <Phone className="w-3.5 h-3.5" aria-hidden="true" />
                                </a>
                                <a
                                  href={buildWhatsAppUrl(m.phone)}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  aria-label={`واتساب ${m.fullName}`}
                                  className="p-1.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 transition-colors"
                                >
                                  <MessageCircle className="w-3.5 h-3.5" aria-hidden="true" />
                                </a>
                              </div>
                            )}
                          </div>
                        </td>

                        <td className="py-3 px-4 font-mono tabular-nums text-xs text-slate-600 dark:text-slate-400 hidden lg:table-cell whitespace-nowrap">
                          {m.birthDate || '—'}
                        </td>

                        <td className="py-3 px-4 font-mono tabular-nums text-xs text-slate-600 dark:text-slate-400 hidden md:table-cell whitespace-nowrap">
                          {summary.lastDateUTC || '—'}
                        </td>

                        <td className="py-3 px-4 text-center">
                          <span className="font-mono tabular-nums font-bold text-sm text-[#1E3A8A] dark:text-amber-300">
                            {summary.totalCount}
                          </span>
                        </td>

                        <td className="py-3 px-4 text-end">
                          <div className="flex flex-col items-end gap-1">
                            <button
                              type="button"
                              onClick={() => {
                                setNoteMember(m);
                                setNoteText('');
                              }}
                              aria-label={`إرسال ملاحظة عن ${m.fullName}`}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#0E2A47] dark:text-amber-200 bg-amber-50 dark:bg-slate-800 border border-amber-300/80 dark:border-slate-700 rounded-lg hover:bg-amber-100 dark:hover:bg-slate-700 transition-colors whitespace-nowrap cursor-pointer"
                            >
                              <Lock className="w-3.5 h-3.5 text-[#C99B3B]" aria-hidden="true" />
                              <span>ملاحظات</span>
                            </button>
                            {sentBadge && (
                              <span className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                                تم إرسال الملاحظة للمسؤولين بنجاح ✓
                              </span>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : (
        /* TODAY'S ATTENDANCE TAB */
        <div className="bg-white dark:bg-slate-900 border border-amber-200/70 dark:border-slate-800 rounded-2xl shadow-sm overflow-hidden">
          <div className="px-5 py-3.5 border-b border-amber-200/60 dark:border-slate-800 bg-amber-50/40 dark:bg-slate-950/60 flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-bold text-[#0E2A47] dark:text-slate-100 text-sm">
              كشف حضور اليوم المباشر ({presentMembers.length} حاضر)
            </h3>
            <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
              {activeDate}
            </span>
          </div>

          {presentMembers.length === 0 ? (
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
                    <th className="py-3.5 px-4 text-start">#</th>
                    <th className="py-3.5 px-4 text-start">الاسم</th>
                    <th className="py-3.5 px-4 text-start">القطاع</th>
                    <th className="py-3.5 px-4 text-start">رقم التليفون</th>
                    <th className="py-3.5 px-4 text-start">وقت تسجيل الحضور</th>
                    <th className="py-3.5 px-4 text-start hidden sm:table-cell">مسجل الحضور</th>
                    <th className="py-3.5 px-4 text-end">إجراء</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {presentMembers.map((m, idx) => {
                    const rec = todayRecordsByMember.get(m.id);
                    return (
                      <tr
                        key={m.id}
                        className="hover:bg-emerald-50/30 dark:hover:bg-slate-800/40 transition-colors"
                      >
                        <td className="py-3 px-4 font-mono tabular-nums text-xs text-slate-500">
                          {idx + 1}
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
                        <td className="py-3 px-4">
                          <div className="flex items-center gap-2">
                            <span className="font-mono tabular-nums text-xs text-slate-700 dark:text-slate-300">
                              {m.phone}
                            </span>
                            {m.phone && m.phone !== '—' && (
                              <a
                                href={buildWhatsAppUrl(m.phone)}
                                target="_blank"
                                rel="noopener noreferrer"
                                aria-label={`واتساب ${m.fullName}`}
                                className="p-1.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100"
                              >
                                <MessageCircle className="w-3.5 h-3.5" aria-hidden="true" />
                              </a>
                            )}
                          </div>
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap">
                          <span className="inline-flex items-center gap-1 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 px-2.5 py-0.5 rounded-lg text-xs font-mono tabular-nums font-semibold border border-emerald-200/70 dark:border-emerald-900">
                            <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>{rec ? formatTimeFromUTC(rec.timestampUTC) : '—'}</span>
                          </span>
                        </td>
                        <td className="py-3 px-4 text-xs text-slate-600 dark:text-slate-400 hidden sm:table-cell">
                          {rec?.recordedByName || '—'}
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
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Confidential Note Modal */}
      {noteMember && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby="confidential-note-title"
        >
          <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-amber-200 dark:border-slate-700 rounded-2xl shadow-2xl p-6">
            <div className="flex items-center justify-between mb-4">
              <div className="flex items-center gap-2">
                <Lock className="w-5 h-5 text-[#C99B3B]" aria-hidden="true" />
                <h3
                  id="confidential-note-title"
                  className="text-base font-bold text-[#0E2A47] dark:text-slate-100"
                >
                  إرسال ملاحظة للمسؤولين
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setNoteMember(null)}
                aria-label="إغلاق"
                className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              >
                <X className="w-5 h-5" aria-hidden="true" />
              </button>
            </div>

            <div className="mb-4 p-3 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200/80 dark:border-amber-900/50 text-xs text-[#0E2A47] dark:text-amber-200 flex items-start gap-2">
              <ShieldAlert className="w-4 h-4 text-[#C99B3B] shrink-0 mt-0.5" aria-hidden="true" />
              <span>
                الملاحظة الخاصة بالمخدوم <strong>{noteMember.fullName}</strong> ستختفي فوراً من
                شاشتك بعد الإرسال وستظهر لمسؤولي الأسرة فقط.
              </span>
            </div>

            <form onSubmit={handleSendNote} className="space-y-4">
              <div>
                <label
                  htmlFor="attendance-secret-note"
                  className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5"
                >
                  نص الملاحظة
                </label>
                <textarea
                  id="attendance-secret-note"
                  rows={4}
                  required
                  value={noteText}
                  onChange={(e) => setNoteText(e.target.value)}
                  placeholder="اكتب الملاحظة هنا..."
                  className="w-full px-3.5 py-2.5 text-sm bg-[#FCF9F2]/60 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#1E3A8A]"
                />
              </div>

              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setNoteMember(null)}
                  className="px-4 py-2 text-xs font-semibold text-slate-600 dark:text-slate-300 border border-slate-300 dark:border-slate-700 rounded-xl hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold bg-gradient-to-l from-[#0E2A47] to-[#1E3A8A] text-white rounded-xl hover:brightness-110 cursor-pointer"
                >
                  <Send className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>حفظ وإرسال الملاحظة</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
