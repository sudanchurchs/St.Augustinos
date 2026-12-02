import React, { useDeferredValue, useMemo, useState } from 'react';
import {
  Calendar as CalendarIcon,
  CalendarOff,
  CheckCircle2,
  Download,
  Printer,
  Search,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { useProgressiveSlice } from '../hooks/useProgressiveSlice';
import type { Gender } from '../types/app';
import {
  buildOrderedAttendanceForDate,
  formatTimeWithSecondsFromUTC,
} from '../utils/augustineLogic';
import { InteractiveCalendarPopover } from './InteractiveCalendarPopover';
import { PhoneCell } from './PhoneCell';

export const AttendanceByDateView: React.FC = () => {
  const {
    attendanceRecords,
    members,
    currentUser,
    todayUTC,
    holidayDates,
    toggleHolidayDate,
    removeHolidayDate,
    pushToast,
  } = useApp();
  const [selectedDate, setSelectedDate] = useState<string>(todayUTC);
  const [holidayReason, setHolidayReason] = useState<string>('');
  const [genderFilter, setGenderFilter] = useState<'all' | Gender>('all');
  const [search, setSearch] = useState('');
  const deferredSearch = useDeferredValue(search);

  const isAdmin = currentUser?.role === 'admin';

  const highlightedDates = useMemo(() => {
    const s = new Set<string>();
    for (const r of attendanceRecords) s.add(r.dateUTC);
    return s;
  }, [attendanceRecords]);

  const holidayDateSet = useMemo(() => {
    const s = new Set<string>();
    for (const h of holidayDates) s.add(h.dateUTC);
    return s;
  }, [holidayDates]);

  const selectedHolidayEntry = useMemo(
    () => holidayDates.find((h) => h.dateUTC === selectedDate) ?? null,
    [holidayDates, selectedDate]
  );

  // Latest recorded meeting dates for 1-click quick jump across years/months
  const recentRecordedDates = useMemo(() => {
    return Array.from(highlightedDates)
      .sort((a, b) => b.localeCompare(a))
      .slice(0, 8);
  }, [highlightedDates]);

  const dayRows = useMemo(() => {
    if (!currentUser) return [];
    return buildOrderedAttendanceForDate({
      records: attendanceRecords,
      members,
      dateUTC: selectedDate,
      user: currentUser,
      adminGenderFilter: genderFilter,
      searchQuery: deferredSearch,
    });
  }, [attendanceRecords, members, selectedDate, currentUser, genderFilter, deferredSearch]);

  const rowsSlice = useProgressiveSlice(dayRows, {
    initialCount: 50,
    step: 50,
    resetKey: `${selectedDate}|${genderFilter}|${deferredSearch}`,
  });

  const handleExportExcel = async () => {
    try {
      const XLSX = await import('xlsx');
      const data = dayRows.map(({ arrivalNumber, record, member }) => ({
        الترتيب: arrivalNumber,
        الاسم: member.fullName,
        القطاع: member.gender === 'male' ? 'شباب' : 'شابات',
        'رقم التليفون': member.phone,
        'التاريخ (مصر)': record.dateUTC,
        'وقت التسجيل': formatTimeWithSecondsFromUTC(record.timestampUTC),
        'بواسطة الخادم': record.recordedByName,
      }));
      const ws = XLSX.utils.json_to_sheet(data);
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, `حضور ${selectedDate}`);
      XLSX.writeFile(wb, `st-augustine-attendance-${selectedDate}.xlsx`);
      pushToast(`تم تصدير سجل حضور ${selectedDate} بنجاح`, 'success');
    } catch {
      pushToast('تعذر تصدير ملف Excel حالياً', 'error');
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="bg-gradient-to-l from-[#0E2A47] via-[#163B6B] to-[#1E3A8A] text-white rounded-2xl p-5 sm:p-6 shadow-md flex flex-wrap items-center justify-between gap-4 no-print">
        <div>
          <h2 className="text-xl sm:text-2xl font-bold flex items-center gap-2">
            <CalendarIcon className="w-5 h-5 text-[#F2D17B] shrink-0" aria-hidden="true" />
            <span>سجل الحضور بالتاريخ · التقويم التفاعلي عبر السنين</span>
          </h2>
          <p className="text-xs sm:text-sm text-blue-100/90 mt-1">
            اختر أي تاريخ من أي سنة أو شهر لاستعراض كشف الحضور التفصيلي وطباعته وتصديره بصيغة Excel
          </p>
        </div>

        <InteractiveCalendarPopover
          selectedDate={selectedDate}
          todayUTC={todayUTC}
          highlightedDates={highlightedDates}
          holidayDates={holidayDateSet}
          onSelectDate={setSelectedDate}
        />
      </div>

      {/* Multi-Year Date Picker & Recent Recorded Dates Card */}
      <div className="bg-white dark:bg-slate-900 border border-amber-200/70 dark:border-slate-800 rounded-2xl p-5 shadow-xs space-y-4 no-print">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div className="space-y-1.5">
            <label
              htmlFor="calendar-direct-date"
              className="block text-xs font-bold text-[#0E2A47] dark:text-amber-200"
            >
              حدد تاريخ الاجتماع المطلوب (عبر جميع السنين):
            </label>
            <div className="flex flex-wrap items-center gap-2.5">
              <input
                id="calendar-direct-date"
                type="date"
                value={selectedDate}
                onChange={(e) => {
                  if (e.target.value) setSelectedDate(e.target.value);
                }}
                className="px-4 py-2 bg-[#FCF9F2] dark:bg-slate-950 border border-amber-300/80 dark:border-slate-700 rounded-xl text-sm font-mono font-bold text-[#0E2A47] dark:text-slate-100 focus:ring-2 focus:ring-[#1E3A8A] focus:outline-none"
              />
              <div className="bg-amber-50 dark:bg-slate-800 text-[#0E2A47] dark:text-amber-200 px-3.5 py-2 rounded-xl text-xs font-semibold border border-amber-200/80 dark:border-slate-700">
                التاريخ المختار: <span className="font-mono font-bold">{selectedDate}</span>
              </div>
              {selectedDate !== todayUTC && (
                <button
                  type="button"
                  onClick={() => setSelectedDate(todayUTC)}
                  className="px-3 py-2 text-xs font-bold text-indigo-700 dark:text-amber-300 hover:underline cursor-pointer"
                >
                  العودة لليوم
                </button>
              )}
            </div>
          </div>

          <span className="bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 border border-emerald-200/80 dark:border-emerald-800 font-bold px-3.5 py-2 rounded-xl text-xs tabular-nums self-start sm:self-end">
            <span className="font-mono">{dayRows.length}</span> مخدوم حاضر في هذا اليوم
          </span>
        </div>

        {/* Holiday Date Control & Banner (Excluded from Absence Calculations) */}
        <div
          className={`pt-4 border-t border-slate-100 dark:border-slate-800 space-y-3`}
          data-testid="holiday-control-section"
        >
          {selectedHolidayEntry ? (
            <div
              data-testid="selected-holiday-banner"
              className="rounded-xl bg-violet-50 dark:bg-violet-950/40 border border-violet-300/80 dark:border-violet-800 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
            >
              <div className="flex items-start gap-2.5">
                <div className="p-2 rounded-lg bg-violet-600 text-white shrink-0">
                  <CalendarOff className="w-4 h-4" aria-hidden="true" />
                </div>
                <div className="space-y-0.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-bold text-violet-950 dark:text-violet-100">
                      يوم{' '}
                      <span dir="ltr" className="font-mono inline-block">
                        {selectedDate}
                      </span>{' '}
                      محدد كإجازة
                    </span>
                    {selectedHolidayEntry.reason && (
                      <span className="px-2 py-0.5 rounded-md text-xs font-bold bg-violet-200/80 dark:bg-violet-900/70 text-violet-900 dark:text-violet-200">
                        {selectedHolidayEntry.reason}
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-violet-800/90 dark:text-violet-200/85">
                    لن يُحتسب هذا اليوم غياباً على أي مخدوم، ويتم تخطيه تلقائياً في جميع حسابات لوحة متابعة الغياب.
                  </p>
                </div>
              </div>

              {isAdmin && (
                <button
                  type="button"
                  data-testid="toggle-holiday-btn"
                  onClick={() => toggleHolidayDate(selectedDate)}
                  className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-bold rounded-xl bg-white dark:bg-slate-900 text-rose-700 dark:text-rose-300 border border-rose-300 dark:border-rose-800 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors cursor-pointer shrink-0"
                >
                  <X className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>إلغاء الإجازة عن هذا اليوم</span>
                </button>
              )}
            </div>
          ) : (
            isAdmin && (
              <div className="rounded-xl bg-[#FCF9F2] dark:bg-slate-950/60 border border-amber-200/70 dark:border-slate-800 p-3.5 flex flex-col md:flex-row md:items-center justify-between gap-3">
                <div className="flex items-start gap-2.5">
                  <CalendarOff
                    className="w-4 h-4 text-violet-700 dark:text-violet-400 shrink-0 mt-0.5"
                    aria-hidden="true"
                  />
                  <div>
                    <p className="text-xs font-bold text-[#0E2A47] dark:text-slate-100">
                      تحديد يوم{' '}
                      <span dir="ltr" className="font-mono inline-block">
                        {selectedDate}
                      </span>{' '}
                      كإجازة رسمية للاجتماع
                    </p>
                    <p className="text-[11px] text-slate-600 dark:text-slate-400 mt-0.5">
                      عند تحديد هذا اليوم كإجازة لن يُحسب للمخدومين غياب فيه وسيتم تخطيه تلقائياً في متابعة الغياب.
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <input
                    type="text"
                    value={holidayReason}
                    onChange={(e) => setHolidayReason(e.target.value)}
                    placeholder="سبب الإجازة (اختياري: عيد / رحلة...)"
                    aria-label="سبب الإجازة"
                    className="w-52 sm:w-56 px-3 py-2 text-xs bg-white dark:bg-slate-900 border border-amber-200/80 dark:border-slate-700 rounded-xl text-[#0E2A47] dark:text-slate-100 focus:ring-2 focus:ring-violet-600 focus:outline-none"
                  />
                  <button
                    type="button"
                    data-testid="toggle-holiday-btn"
                    onClick={() => {
                      const added = toggleHolidayDate(selectedDate, holidayReason);
                      if (added) setHolidayReason('');
                    }}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold rounded-xl bg-violet-700 hover:bg-violet-800 text-white shadow-xs transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <CalendarOff className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>تحديد هذا اليوم كإجازة</span>
                  </button>
                </div>
              </div>
            )
          )}

          {holidayDates.length > 0 && (
            <div className="flex flex-wrap items-center gap-2" data-testid="holiday-dates-list">
              <span className="text-xs font-bold text-violet-800 dark:text-violet-300">
                أيام الإجازات المستثناة من الغياب ({holidayDates.length}):
              </span>
              {holidayDates.map((h) => (
                <div
                  key={h.dateUTC}
                  className={`inline-flex items-center gap-1 rounded-lg border text-xs transition-colors ${
                    selectedDate === h.dateUTC
                      ? 'bg-violet-700 text-white border-violet-700'
                      : 'bg-violet-50 dark:bg-violet-950/50 text-violet-900 dark:text-violet-200 border-violet-200 dark:border-violet-800'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => setSelectedDate(h.dateUTC)}
                    className="px-2.5 py-1 font-bold cursor-pointer inline-flex items-center gap-1.5"
                  >
                    <span dir="ltr" className="font-mono">
                      {h.dateUTC}
                    </span>
                    {h.reason && (
                      <span className="font-sans font-semibold text-[11px] opacity-90">
                        · {h.reason}
                      </span>
                    )}
                  </button>
                  {isAdmin && (
                    <button
                      type="button"
                      onClick={() => removeHolidayDate(h.dateUTC)}
                      aria-label={`إلغاء إجازة ${h.dateUTC}`}
                      className={`pe-2 py-1 cursor-pointer transition-opacity hover:opacity-100 opacity-75 ${
                        selectedDate === h.dateUTC
                          ? 'text-white'
                          : 'text-violet-700 dark:text-violet-300 hover:text-rose-600'
                      }`}
                    >
                      <X className="w-3 h-3" aria-hidden="true" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        {recentRecordedDates.length > 0 && (
          <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center gap-2">
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              أحدث التواريخ المسجلة:
            </span>
            {recentRecordedDates.map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => setSelectedDate(d)}
                className={`px-2.5 py-1 text-xs font-mono font-bold rounded-lg border transition-colors cursor-pointer ${
                  selectedDate === d
                    ? 'bg-[#0E2A47] text-[#F2D17B] border-[#0E2A47]'
                    : 'bg-[#FCF9F2] dark:bg-slate-950 text-slate-700 dark:text-slate-300 border-amber-200/70 dark:border-slate-700 hover:border-[#C99B3B]'
                }`}
              >
                {d}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Controls */}
      <div className="bg-white dark:bg-slate-900 border border-amber-200/70 dark:border-slate-800 rounded-2xl p-4 shadow-xs flex flex-wrap items-center justify-between gap-3 no-print">
        <div className="flex flex-wrap items-center gap-2.5 flex-1">
          <div className="flex items-center gap-1 p-1 bg-amber-50 dark:bg-slate-800 border border-amber-200/70 dark:border-slate-700 rounded-xl">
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
                onClick={() => setGenderFilter(val)}
                className={`px-3.5 py-1.5 text-xs font-bold rounded-lg transition-colors cursor-pointer ${
                  genderFilter === val
                    ? 'bg-[#0E2A47] text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="relative flex-1 min-w-[200px] max-w-xs">
            <Search
              className="w-4 h-4 text-slate-400 absolute top-1/2 -translate-y-1/2 start-3 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="بحث بالاسم أو التليفون في هذا اليوم..."
              aria-label="بحث في كشف اليوم المختار"
              className="w-full ps-9 pe-8 py-2 text-xs bg-[#FCF9F2]/70 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                aria-label="مسح البحث"
                className="absolute top-1/2 -translate-y-1/2 end-2.5 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleExportExcel}
            disabled={dayRows.length === 0}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold text-emerald-800 dark:text-emerald-200 bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 rounded-xl hover:bg-emerald-100 disabled:opacity-40 cursor-pointer"
          >
            <Download className="w-4 h-4" aria-hidden="true" />
            <span>تصدير Excel</span>
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold text-white bg-[#0E2A47] hover:bg-[#1E3A8A] rounded-xl cursor-pointer"
          >
            <Printer className="w-4 h-4 text-[#F2D17B]" aria-hidden="true" />
            <span>طباعة الكشف</span>
          </button>
        </div>
      </div>

      {/* Results Table */}
      <div className="bg-white dark:bg-slate-900 border border-amber-200/70 dark:border-slate-800 rounded-2xl shadow-sm overflow-hidden">
        <div className="px-5 py-3.5 border-b border-amber-200/60 dark:border-slate-800 flex items-center justify-between">
          <h3 className="text-sm font-bold text-[#0E2A47] dark:text-slate-100">
            كشف حضور يوم <span className="font-mono">{selectedDate}</span>
          </h3>
          <span className="text-xs font-bold text-emerald-700 dark:text-emerald-400">
            إجمالي الحضور: <span className="font-mono">{dayRows.length}</span>
          </span>
        </div>

        {dayRows.length === 0 ? (
          <div className="p-12 text-center text-sm text-slate-500 dark:text-slate-400">
            {selectedHolidayEntry ? (
              <div className="space-y-1.5">
                <p className="font-bold text-violet-800 dark:text-violet-300">
                  هذا اليوم (
                  <span dir="ltr" className="font-mono inline-block">
                    {selectedDate}
                  </span>
                  ) محدد كإجازة
                  {selectedHolidayEntry.reason ? ` — ${selectedHolidayEntry.reason}` : ''}
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  تم استثناء هذا اليوم تلقائياً ولن يُحتسب غياباً على المخدومين في لوحة متابعة الغياب.
                </p>
              </div>
            ) : (
              <>
                لا توجد تسجيلات حضور مسجلة لهذا التاريخ (
                <span className="font-mono">{selectedDate}</span>).
              </>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm border-collapse">
              <thead>
                <tr className="bg-amber-50/70 dark:bg-slate-950/70 border-b border-amber-200/60 dark:border-slate-800 text-xs font-bold text-[#0E2A47] dark:text-amber-200">
                  <th className="py-3 px-4 text-start">#</th>
                  <th className="py-3 px-4 text-start">الاسم</th>
                  <th className="py-3 px-4 text-start">القطاع</th>
                  <th className="py-3 px-4 text-start w-[224px] whitespace-nowrap">رقم التليفون</th>
                  <th className="py-3 px-4 text-start">حالة الحضور</th>
                  <th className="py-3 px-4 text-start">وقت التسجيل</th>
                  <th className="py-3 px-4 text-start">مسجل الحضور</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {rowsSlice.visibleItems.map(({ arrivalNumber, record, member }) => (
                  <tr key={record.id} className="hover:bg-amber-50/30 dark:hover:bg-slate-800/40">
                    <td className="py-3 px-4 font-mono tabular-nums text-xs font-extrabold text-[#0E2A47] dark:text-[#F2D17B]">
                      {arrivalNumber}
                    </td>
                    <td className="py-3 px-4 font-bold text-[#0E2A47] dark:text-slate-100">
                      {member.fullName}
                    </td>
                    <td className="py-3 px-4 text-xs">
                      <span
                        className={`px-2 py-0.5 rounded-md font-bold ${
                          member.gender === 'male'
                            ? 'bg-indigo-100 text-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-300'
                            : 'bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300'
                        }`}
                      >
                        {member.gender === 'male' ? 'شباب' : 'شابات'}
                      </span>
                    </td>
                    <td className="py-3 px-4 w-[224px] whitespace-nowrap">
                      <PhoneCell phone={member.phone} memberName={member.fullName} />
                    </td>
                    <td className="py-3 px-4">
                      <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/50 px-2.5 py-0.5 rounded-lg text-xs font-semibold">
                        <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>حاضر الاجتماع</span>
                      </span>
                    </td>
                    <td className="py-3 px-4 font-mono tabular-nums text-xs text-emerald-700 dark:text-emerald-400 font-semibold">
                      {formatTimeWithSecondsFromUTC(record.timestampUTC)}
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-600 dark:text-slate-400">
                      {record.recordedByName}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {rowsSlice.hasMore && (
              <div
                ref={rowsSlice.sentinelRef}
                className="px-4 py-3.5 border-t border-slate-100 dark:border-slate-800 bg-amber-50/40 dark:bg-slate-950/60 flex flex-wrap items-center justify-between gap-2 text-xs no-print"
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
                  حاضر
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
    </div>
  );
};
