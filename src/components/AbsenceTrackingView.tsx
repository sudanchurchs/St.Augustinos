import React, { useDeferredValue, useMemo, useState } from 'react';
import { AlertTriangle, CalendarOff, Check, Filter, Phone, Search, UserX } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { useProgressiveSlice } from '../hooks/useProgressiveSlice';
import type { AbsenceDurationUnit, Gender } from '../types/app';
import {
  ABSENCE_UNIT_LABELS,
  type AbsencePresetFilter,
  buildAttendanceSummaryMap,
  buildWhatsAppUrl,
  computeAbsenceBucketCounts,
  filterMembersByExactAbsenceBucket,
  getExactAbsenceDayRange,
  getLatestAttendanceDate,
  getVisibleMembersForUser,
  matchesMemberSearch,
} from '../utils/augustineLogic';
import { WhatsAppIcon } from './WhatsAppIcon';

export const AbsenceTrackingView: React.FC = () => {
  const {
    currentUser,
    members,
    attendanceRecords,
    holidayDates,
    todayUTC,
    markMemberVisited,
    pushToast,
  } = useApp();

  const [presetMode, setPresetMode] = useState<AbsencePresetFilter>('2w');
  const [customAmount, setCustomAmount] = useState<string>('2');
  const [customUnit, setCustomUnit] = useState<AbsenceDurationUnit>('week');
  const [search, setSearch] = useState('');
  const deferredSearch = useDeferredValue(search);
  const [adminGenderFilter, setAdminGenderFilter] = useState<'all' | Gender>('all');
  const [onlyUnvisited, setOnlyUnvisited] = useState<boolean>(false);

  const isAdmin = currentUser?.role === 'admin';

  const visibleMembers = useMemo(
    () => (currentUser ? getVisibleMembersForUser(members, currentUser, adminGenderFilter) : []),
    [members, currentUser, adminGenderFilter]
  );

  const filteredCandidates = useMemo(
    () =>
      visibleMembers.filter(
        (m) => (!onlyUnvisited || !m.isVisited) && matchesMemberSearch(m, deferredSearch)
      ),
    [visibleMembers, onlyUnvisited, deferredSearch]
  );

  const parsedCustomAmount = Math.max(1, Number(customAmount) || 1);

  const customRange = useMemo(
    () => getExactAbsenceDayRange(parsedCustomAmount, customUnit),
    [parsedCustomAmount, customUnit]
  );

  // Anchor absence calculations to the latest meeting date recorded in "بيانات سجل الحضور"
  // so 13.10 -> missed 20.10 = exactly 1 week, missed 20.10 & 27.10 = exactly 2 weeks, etc.
  const latestRecordedDate = useMemo(
    () => getLatestAttendanceDate(attendanceRecords),
    [attendanceRecords]
  );
  const referenceDateUTC = latestRecordedDate ?? todayUTC;

  // Precompute per-member attendance summary once in O(R)
  const attendanceSummaryMap = useMemo(
    () => buildAttendanceSummaryMap(attendanceRecords),
    [attendanceRecords]
  );

  // Single O(M) pass for all 6 bucket counters instead of 6× O(M*R) scans
  const bucketCounts = useMemo(
    () =>
      computeAbsenceBucketCounts(
        filteredCandidates,
        attendanceRecords,
        referenceDateUTC,
        attendanceSummaryMap,
        holidayDates
      ),
    [filteredCandidates, attendanceRecords, referenceDateUTC, attendanceSummaryMap, holidayDates]
  );

  const absenteeRows = useMemo(() => {
    if (presetMode === 'custom') {
      return filterMembersByExactAbsenceBucket(
        filteredCandidates,
        attendanceRecords,
        { mode: 'custom', amount: parsedCustomAmount, unit: customUnit },
        referenceDateUTC,
        attendanceSummaryMap,
        holidayDates
      );
    }
    return filterMembersByExactAbsenceBucket(
      filteredCandidates,
      attendanceRecords,
      { mode: presetMode },
      referenceDateUTC,
      attendanceSummaryMap,
      holidayDates
    );
  }, [
    filteredCandidates,
    attendanceRecords,
    presetMode,
    parsedCustomAmount,
    customUnit,
    referenceDateUTC,
    attendanceSummaryMap,
    holidayDates,
  ]);

  const rowsSlice = useProgressiveSlice(absenteeRows, {
    initialCount: 50,
    step: 50,
    resetKey: `${presetMode}|${customAmount}|${customUnit}|${adminGenderFilter}|${onlyUnvisited}|${deferredSearch}`,
  });

  const activeFilterHeading = useMemo(() => {
    switch (presetMode) {
      case '1w':
        return 'الغائبون لمدة أسبوع فقط (7 – 13 يوماً)';
      case '2w':
        return 'الغائبون لمدة أسبوعين فقط (14 – 20 يوماً)';
      case '3w':
        return 'الغائبون لمدة 3 أسابيع فقط (21 – 27 يوماً)';
      case '1m':
        return 'الغائبون لمدة شهر فقط (28 – 55 يوماً)';
      case '2m':
        return 'الغائبون لمدة شهرين فقط (56 – 83 يوماً)';
      case 'never_attended':
        return 'المخدومون الذين لم يحضروا بعد (بدون أي سجل حضور)';
      case 'custom': {
        const rangeText =
          customRange.maxDaysExclusive - customRange.minDays === 1
            ? `${customRange.minDays} يوماً بالضبط`
            : `${customRange.minDays} – ${customRange.maxDaysExclusive - 1} يوماً`;
        return `الغائبون لمدة ${parsedCustomAmount} ${ABSENCE_UNIT_LABELS[customUnit]} فقط (${rangeText})`;
      }
    }
  }, [presetMode, parsedCustomAmount, customUnit, customRange]);

  if (!currentUser) return null;

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <section className="bg-gradient-to-l from-[#7F1D1D] via-[#9F1239] to-[#0E2A47] text-white rounded-2xl p-5 sm:p-6 shadow-md flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="p-2.5 rounded-xl bg-white/15 border border-white/20 shrink-0">
            <UserX className="w-6 h-6 text-[#F2D17B]" aria-hidden="true" />
          </div>
          <div>
            <h2 className="text-xl sm:text-2xl font-bold">
              لوحة متابعة الغياب والافتقاد الرعوي
            </h2>
            <p className="text-xs sm:text-sm text-rose-100/90 mt-1">
              تصنيف دقيق وغير متداخل للمنقطعين حسب مدة الغياب الفعلية من سجل الحضور، مع فصل المخدومين الذين لم يحضروا بعد في فلتر مستقل
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3 text-xs tabular-nums">
          <div className="px-3.5 py-2 rounded-xl bg-white/10 border border-white/15">
            <span className="text-rose-100">
              {latestRecordedDate ? 'آخر اجتماع بالسجل: ' : 'المرجع: '}
            </span>
            <strong className="font-mono text-white text-sm">{referenceDateUTC}</strong>
          </div>
          <div className="px-3.5 py-2 rounded-xl bg-white/10 border border-white/15">
            <span className="text-rose-100">مطابقون للفلتر: </span>
            <strong className="font-mono text-[#F2D17B] text-sm">{absenteeRows.length}</strong>
          </div>
          <div className="px-3.5 py-2 rounded-xl bg-rose-950/50 border border-rose-300/30">
            <span className="text-rose-100">لم يحضروا بعد: </span>
            <strong className="font-mono text-white text-sm">
              {bucketCounts.never_attended}
            </strong>
          </div>
        </div>
      </section>

      {/* Pastoral Alert Strip */}
      <div className="bg-amber-50 dark:bg-amber-950/30 border-s-4 border-[#C99B3B] p-4 rounded-2xl shadow-xs space-y-2.5">
        <div className="flex items-start gap-3">
          <AlertTriangle className="w-5 h-5 text-[#C99B3B] shrink-0 mt-0.5" aria-hidden="true" />
          <p className="text-xs text-slate-700 dark:text-amber-100/85 leading-relaxed">
            كل مخدوم يظهر <strong>فقط</strong> في المدة المطابقة لغيابه الفعلي (مثلاً: الغائب أسبوعين يظهر في أسبوعين فقط، وعند إتمامه 3 أسابيع ينتقل تلقائياً إلى 3 أسابيع ثم إلى شهر)، بينما يظهر من لا يوجد له أي سجل حضور في فلتر{' '}
            <strong>«لم يحضروا بعد»</strong> فقط.
          </p>
        </div>

        {holidayDates.length > 0 && (
          <div
            data-testid="absence-holidays-notice"
            className="pt-2.5 border-t border-amber-200/70 dark:border-amber-900/50 flex flex-wrap items-center gap-2 text-xs"
          >
            <span className="inline-flex items-center gap-1.5 font-bold text-violet-800 dark:text-violet-300">
              <CalendarOff className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>أيام إجازة مستثناة تلقائياً من الغياب ({holidayDates.length}):</span>
            </span>
            {holidayDates.slice(0, 8).map((h) => (
              <span
                key={h.dateUTC}
                className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md bg-violet-100 dark:bg-violet-950/60 text-violet-900 dark:text-violet-200 border border-violet-200 dark:border-violet-800 text-[11px] font-bold"
              >
                <span dir="ltr" className="font-mono">
                  {h.dateUTC}
                </span>
                {h.reason && <span className="font-sans font-semibold">· {h.reason}</span>}
              </span>
            ))}
            {holidayDates.length > 8 && (
              <span className="text-[11px] font-semibold text-violet-700 dark:text-violet-300">
                +{holidayDates.length - 8} أيام أخرى
              </span>
            )}
          </div>
        )}
      </div>

      {/* Filter & Controls Card */}
      <section className="bg-white dark:bg-slate-900 border border-amber-200/70 dark:border-slate-800 rounded-2xl p-5 shadow-sm space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-sm font-bold text-[#0E2A47] dark:text-amber-200">
            <Filter className="w-4 h-4 text-[#C99B3B]" aria-hidden="true" />
            <span>اختر فترة الغياب المطابقة:</span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-amber-50/70 dark:bg-slate-800 border border-amber-200/70 dark:border-slate-700 text-xs font-bold text-[#0E2A47] dark:text-slate-200 cursor-pointer">
              <input
                type="checkbox"
                checked={onlyUnvisited}
                onChange={(e) => setOnlyUnvisited(e.target.checked)}
                className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
              />
              <span>غير المفتقدين فقط</span>
            </label>

            {isAdmin && (
              <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-xl">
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
                    className={`px-2.5 py-1 text-xs font-bold rounded-lg cursor-pointer transition-colors ${
                      adminGenderFilter === val
                        ? 'bg-white dark:bg-slate-900 text-[#0E2A47] dark:text-white shadow-xs'
                        : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Preset Duration & Never-Attended Buttons */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-7 gap-2.5">
          {(
            [
              { id: '1w', label: 'أسبوع', count: bucketCounts['1w'] },
              { id: '2w', label: 'أسبوعين', count: bucketCounts['2w'] },
              { id: '3w', label: '3 أسابيع', count: bucketCounts['3w'] },
              { id: '1m', label: 'شهر', count: bucketCounts['1m'] },
              { id: '2m', label: 'شهرين', count: bucketCounts['2m'] },
              {
                id: 'never_attended',
                label: 'لم يحضروا بعد',
                count: bucketCounts.never_attended,
              },
              { id: 'custom', label: 'مدة مخصصة...', count: null },
            ] as const
          ).map((preset) => {
            const isActive = presetMode === preset.id;
            const isNeverTab = preset.id === 'never_attended';
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => setPresetMode(preset.id)}
                className={`px-3 py-2.5 rounded-xl text-xs font-bold transition-colors border cursor-pointer flex items-center justify-center gap-1.5 ${
                  isActive
                    ? isNeverTab
                      ? 'bg-[#0E2A47] text-white border-[#0E2A47] shadow-sm'
                      : 'bg-[#9F1239] text-white border-[#9F1239] shadow-sm'
                    : isNeverTab
                    ? 'bg-slate-100/90 dark:bg-slate-800/80 text-[#0E2A47] dark:text-amber-200 border-slate-300 dark:border-slate-700 hover:border-[#0E2A47]'
                    : 'bg-[#FCF9F2] dark:bg-slate-950 text-slate-700 dark:text-slate-300 border-amber-200/70 dark:border-slate-700 hover:border-rose-400'
                }`}
              >
                <span>{preset.label}</span>
                {preset.count !== null && (
                  <span
                    className={`px-1.5 py-0.5 rounded-md font-mono text-[10px] tabular-nums ${
                      isActive
                        ? 'bg-white/20 text-white'
                        : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700'
                    }`}
                  >
                    {preset.count}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* Custom Duration Controls with Day / Week / Month / Year Selector */}
        {presetMode === 'custom' && (
          <div className="bg-[#FCF9F2] dark:bg-slate-950 p-4 rounded-xl border border-amber-200/80 dark:border-slate-700 flex flex-wrap items-center gap-3">
            <label
              htmlFor="absence-custom-amount"
              className="text-xs font-bold text-[#0E2A47] dark:text-amber-200"
            >
              مدة الغياب المطابقة:
            </label>
            <input
              id="absence-custom-amount"
              type="number"
              min={1}
              value={customAmount}
              onChange={(e) => setCustomAmount(e.target.value)}
              className="w-24 px-3 py-1.5 text-sm font-mono font-bold text-center text-[#0E2A47] dark:text-white bg-white dark:bg-slate-900 border border-amber-300 dark:border-slate-700 rounded-lg focus:ring-2 focus:ring-[#1E3A8A]"
            />
            <select
              aria-label="وحدة مدة الغياب"
              value={customUnit}
              onChange={(e) => setCustomUnit(e.target.value as AbsenceDurationUnit)}
              className="px-3 py-1.5 text-xs font-bold text-[#0E2A47] dark:text-white bg-white dark:bg-slate-900 border border-amber-300 dark:border-slate-700 rounded-lg"
            >
              {(Object.keys(ABSENCE_UNIT_LABELS) as AbsenceDurationUnit[]).map((u) => (
                <option key={u} value={u}>
                  {ABSENCE_UNIT_LABELS[u]}
                </option>
              ))}
            </select>
            <span className="text-xs text-slate-500 dark:text-slate-400">
              (النطاق المطابق:{' '}
              <strong className="font-mono text-[#0E2A47] dark:text-amber-300">
                {customRange.maxDaysExclusive - customRange.minDays === 1
                  ? `${customRange.minDays} يوم`
                  : `${customRange.minDays} – ${customRange.maxDaysExclusive - 1} يوم`}
              </strong>
              )
            </span>
          </div>
        )}

        {/* Search Box */}
        <div className="relative max-w-md">
          <Search
            className="w-4 h-4 text-slate-400 absolute top-1/2 -translate-y-1/2 start-3 pointer-events-none"
            aria-hidden="true"
          />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="بحث فوري بالاسم أو رقم التليفون..."
            aria-label="بحث في قائمة الغائبين"
            className="w-full ps-9 pe-3 py-2 text-xs bg-[#FCF9F2]/70 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl"
          />
        </div>
      </section>

      {/* Absentees Data Table */}
      <section className="bg-white dark:bg-slate-900 border border-amber-200/70 dark:border-slate-800 rounded-2xl shadow-sm overflow-hidden">
        <div className="px-5 py-3.5 bg-rose-50/70 dark:bg-slate-950/70 border-b border-rose-200/60 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-[#0E2A47] dark:text-slate-100">
              {activeFilterHeading}
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              إجمالي المطابقين:{' '}
              <strong className="font-mono text-[#0E2A47] dark:text-amber-300">
                {absenteeRows.length}
              </strong>{' '}
              مخدوم
            </p>
          </div>
        </div>

        {absenteeRows.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500 dark:text-slate-400">
            {presetMode === 'never_attended'
              ? 'جميع المخدومين لديهم سجل حضور مسجل بالفعل.'
              : 'لا يوجد مخدومون مطابقون لهذه المدة المحددة.'}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm border-collapse">
              <thead>
                <tr className="bg-amber-50/70 dark:bg-slate-950/70 border-b border-amber-200/70 dark:border-slate-800 text-xs font-bold text-[#0E2A47] dark:text-amber-200">
                  <th className="py-3.5 px-4 text-start">#</th>
                  <th className="py-3.5 px-4 text-start">الاسم والقطاع</th>
                  <th className="py-3.5 px-4 text-start">رقم التليفون</th>
                  <th className="py-3.5 px-4 text-start">آخر حضور مسجل</th>
                  <th className="py-3.5 px-4 text-center">مدة الغياب</th>
                  <th className="py-3.5 px-4 text-end">تواصل وإجراء رعوي</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {rowsSlice.visibleItems.map(
                  ({ member: m, lastDateUTC, daysAbsent, weeksAbsent, skippedHolidaysCount }, idx) => {
                    const isNeverAttended = daysAbsent === null;
                    const isVeryLong = daysAbsent !== null && daysAbsent >= 28;
                    const isWarning = daysAbsent !== null && daysAbsent >= 14 && daysAbsent < 28;
                    const hasValidPhone = Boolean(m.phone && m.phone !== '—');
                    const pastoralMessage = `سلام ونعمة يا ${m.fullName.split(' ')[0]}، وحشتنا جداً في أسرة القديس أغسطينوس للشباب الجامعي والخريجين! بنطمن عليك ونتمنى نشوفك في الاجتماع القادم.`;

                    return (
                      <tr
                        key={m.id}
                        className="hover:bg-amber-50/30 dark:hover:bg-slate-800/40 transition-colors"
                      >
                        <td className="py-3 px-4 font-mono tabular-nums text-xs text-slate-400">
                          {idx + 1}
                        </td>

                        <td className="py-3 px-4">
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="font-bold text-[#0E2A47] dark:text-slate-100">
                              {m.fullName}
                            </p>
                            {m.isVisited && (
                              <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">
                                تم افتقاده
                              </span>
                            )}
                          </div>
                          <span
                            className={`inline-block mt-0.5 px-2 py-0.5 rounded text-[10px] font-bold ${
                              m.gender === 'male'
                                ? 'bg-indigo-100 text-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-300'
                                : 'bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300'
                            }`}
                          >
                            {m.gender === 'male' ? 'شباب' : 'شابات'}
                          </span>
                        </td>

                        <td className="py-3 px-4 font-mono tabular-nums text-xs text-slate-700 dark:text-slate-300 whitespace-nowrap">
                          {m.phone}
                        </td>

                        <td className="py-3 px-4 font-mono tabular-nums text-xs text-slate-600 dark:text-slate-300 whitespace-nowrap">
                          {lastDateUTC || 'لم يحضروا بعد'}
                        </td>

                        <td className="py-3 px-4 text-center whitespace-nowrap">
                          <div className="inline-flex flex-col items-center gap-1">
                            <span
                              className={`inline-flex items-center px-2.5 py-1 rounded-lg text-xs font-extrabold tabular-nums ${
                                isNeverAttended
                                  ? 'bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-200'
                                  : isVeryLong
                                  ? 'bg-red-100 text-red-700 dark:bg-red-950/60 dark:text-red-300'
                                  : isWarning
                                  ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                                  : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                              }`}
                            >
                              {isNeverAttended ? (
                                'لم يحضروا بعد'
                              ) : (
                                <>
                                  <span className="font-mono">{daysAbsent}</span>&nbsp;يوم
                                  {weeksAbsent !== null && weeksAbsent > 0 && (
                                    <>
                                      &nbsp;(<span className="font-mono">{weeksAbsent}</span>&nbsp;
                                      {weeksAbsent === 1 ? 'أسبوع' : 'أسابيع'})
                                    </>
                                  )}
                                </>
                              )}
                            </span>
                            {skippedHolidaysCount !== undefined && skippedHolidaysCount > 0 && (
                              <span className="text-[10px] font-bold text-violet-700 dark:text-violet-300">
                                تم تخطي {skippedHolidaysCount}{' '}
                                {skippedHolidaysCount === 1 ? 'إجازة' : 'إجازات'}
                              </span>
                            )}
                          </div>
                        </td>

                        <td className="py-3 px-4">
                          <div className="flex items-center justify-end gap-1.5 flex-wrap">
                            {hasValidPhone ? (
                              <>
                                <a
                                  href={`tel:${m.phone}`}
                                  aria-label={`اتصال بـ ${m.fullName}`}
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100 text-xs font-bold transition-colors whitespace-nowrap"
                                >
                                  <Phone className="w-3.5 h-3.5" aria-hidden="true" />
                                  <span>اتصال</span>
                                </a>
                                <a
                                  href={buildWhatsAppUrl(m.phone, pastoralMessage)}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  aria-label={`واتساب ${m.fullName}`}
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#25D366]/15 dark:bg-[#25D366]/20 text-[#128C7E] dark:text-[#4ADE80] hover:bg-[#25D366]/25 text-xs font-bold transition-colors whitespace-nowrap"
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
                                    `لا يوجد رقم هاتف مسجل للمخدوم ${m.fullName} في قاعدة البيانات`,
                                    'warning'
                                  )
                                }
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-400 text-xs font-semibold cursor-pointer whitespace-nowrap"
                              >
                                <Phone className="w-3.5 h-3.5" aria-hidden="true" />
                                <span>بدون رقم</span>
                              </button>
                            )}

                            <button
                              type="button"
                              onClick={() => markMemberVisited(m.id)}
                              disabled={m.isVisited}
                              className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-bold rounded-lg transition-colors whitespace-nowrap ${
                                m.isVisited
                                  ? 'bg-emerald-100 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 cursor-default'
                                  : 'bg-emerald-600 hover:bg-emerald-700 text-white cursor-pointer shadow-xs'
                              }`}
                            >
                              <Check className="w-3.5 h-3.5 stroke-[3]" aria-hidden="true" />
                              <span>{m.isVisited ? 'تم الافتقاد ✓' : 'تم الافتقاد'}</span>
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  }
                )}
              </tbody>
            </table>
            {rowsSlice.hasMore && (
              <div
                ref={rowsSlice.sentinelRef}
                className="px-4 py-3.5 border-t border-slate-100 dark:border-slate-800 bg-rose-50/40 dark:bg-slate-950/60 flex flex-wrap items-center justify-between gap-2 text-xs"
              >
                <span className="text-slate-600 dark:text-slate-400">
                  عرض{' '}
                  <strong className="font-mono text-[#0E2A47] dark:text-amber-300">
                    {rowsSlice.visibleCount}
                  </strong>{' '}
                  من{' '}
                  <strong className="font-mono text-[#0E2A47] dark:text-amber-300">
                    {rowsSlice.totalCount}
                  </strong>{' '}
                  مخدوم
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={rowsSlice.showMore}
                    className="px-3.5 py-1.5 font-bold rounded-lg bg-[#0E2A47] hover:bg-[#1E3A8A] text-white transition-colors cursor-pointer"
                  >
                    عرض المزيد
                  </button>
                  <button
                    type="button"
                    onClick={rowsSlice.showAll}
                    className="px-3 py-1.5 font-bold rounded-lg bg-white dark:bg-slate-800 text-[#0E2A47] dark:text-slate-200 border border-rose-200/80 dark:border-slate-700 hover:bg-rose-50 dark:hover:bg-slate-700 transition-colors cursor-pointer"
                  >
                    عرض الكل
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  );
};
