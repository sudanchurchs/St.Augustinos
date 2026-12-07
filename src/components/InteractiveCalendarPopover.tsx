import React, { useMemo, useState } from 'react';
import { Calendar as CalendarIcon, ChevronLeft, ChevronRight, X } from 'lucide-react';

interface InteractiveCalendarPopoverProps {
  selectedDate: string; // YYYY-MM-DD
  todayUTC: string;
  highlightedDates?: Set<string>;
  holidayDates?: Set<string>;
  onSelectDate: (dateUTC: string) => void;
  disabled?: boolean;
}

const ARABIC_MONTHS = [
  'يناير',
  'فبراير',
  'مارس',
  'أبريل',
  'مايو',
  'يونيو',
  'يوليو',
  'أغسطس',
  'سبتمبر',
  'أكتوبر',
  'نوفمبر',
  'ديسمبر',
];

const ARABIC_WEEKDAYS = ['أحد', 'اثن', 'ثلا', 'أرب', 'خمي', 'جمع', 'سبت'];

export const InteractiveCalendarPopover: React.FC<InteractiveCalendarPopoverProps> = ({
  selectedDate,
  todayUTC,
  highlightedDates,
  holidayDates,
  onSelectDate,
  disabled = false,
}) => {
  const [open, setOpen] = useState(false);

  const initialYear = Number(selectedDate.slice(0, 4)) || new Date().getUTCFullYear();
  const initialMonth = (Number(selectedDate.slice(5, 7)) || new Date().getUTCMonth() + 1) - 1;

  const [viewYear, setViewYear] = useState(initialYear);
  const [viewMonth, setViewMonth] = useState(initialMonth);

  const daysGrid = useMemo(() => {
    const firstDay = new Date(Date.UTC(viewYear, viewMonth, 1));
    const startWeekday = firstDay.getUTCDay();
    const totalDays = new Date(Date.UTC(viewYear, viewMonth + 1, 0)).getUTCDate();

    const cells: (string | null)[] = [];
    for (let i = 0; i < startWeekday; i++) cells.push(null);
    for (let day = 1; day <= totalDays; day++) {
      const mm = String(viewMonth + 1).padStart(2, '0');
      const dd = String(day).padStart(2, '0');
      cells.push(`${viewYear}-${mm}-${dd}`);
    }
    return cells;
  }, [viewYear, viewMonth]);

  const prevMonth = () => {
    if (viewMonth === 0) {
      setViewMonth(11);
      setViewYear((y) => y - 1);
    } else {
      setViewMonth((m) => m - 1);
    }
  };

  const nextMonth = () => {
    if (viewMonth === 11) {
      setViewMonth(0);
      setViewYear((y) => y + 1);
    } else {
      setViewMonth((m) => m + 1);
    }
  };

  const availableYears = useMemo(() => {
    const years = new Set<number>();
    const currentY = Number(todayUTC.slice(0, 4)) || new Date().getUTCFullYear();
    for (let y = currentY - 6; y <= currentY + 4; y++) years.add(y);
    years.add(viewYear);
    if (highlightedDates) {
      highlightedDates.forEach((d) => {
        const y = Number(d.slice(0, 4));
        if (!Number.isNaN(y) && y >= 2000 && y <= 2100) years.add(y);
      });
    }
    if (holidayDates) {
      holidayDates.forEach((d) => {
        const y = Number(d.slice(0, 4));
        if (!Number.isNaN(y) && y >= 2000 && y <= 2100) years.add(y);
      });
    }
    return Array.from(years).sort((a, b) => b - a);
  }, [todayUTC, viewYear, highlightedDates, holidayDates]);

  const isToday = selectedDate === todayUTC;
  const hasHolidays = Boolean(holidayDates && holidayDates.size > 0);

  return (
    <div className="relative inline-block">
      <button
        type="button"
        disabled={disabled}
        onClick={() => {
          if (!disabled) {
            const y = Number(selectedDate.slice(0, 4));
            const m = Number(selectedDate.slice(5, 7)) - 1;
            if (!Number.isNaN(y) && !Number.isNaN(m)) {
              setViewYear(y);
              setViewMonth(m);
            }
            setOpen((prev) => !prev);
          }
        }}
        className={`inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold rounded-lg border transition-all whitespace-nowrap ${
          disabled
            ? 'bg-amber-50/70 dark:bg-slate-800/70 border-amber-200 dark:border-slate-700 text-[#0E2A47] dark:text-amber-300 cursor-default'
            : 'bg-gradient-to-l from-[#0E2A47] to-[#1E3A8A] text-white border-[#0E2A47] hover:brightness-110 shadow-sm cursor-pointer'
        }`}
      >
        <CalendarIcon className="w-4 h-4 text-[#E6B84C] shrink-0" aria-hidden="true" />
        <span>التاريخ (مصر):</span>
        <span className="font-mono tabular-nums">{selectedDate}</span>
        {isToday && (
          <span className="text-[11px] text-[#F5D37D] font-bold">· اليوم</span>
        )}
      </button>

      {open && !disabled && (
        <>
          <div
            className="fixed inset-0 z-40 bg-slate-950/35 sm:hidden"
            onClick={() => setOpen(false)}
            aria-hidden="true"
          />
          <div
            role="dialog"
            aria-label="اختيار التاريخ"
            className="fixed inset-x-4 top-20 z-50 max-h-[calc(100dvh-6rem)] overflow-y-auto sm:inset-auto sm:absolute sm:z-40 sm:mt-2 sm:start-0 sm:w-80 sm:max-h-none bg-white dark:bg-slate-900 border border-amber-200/80 dark:border-slate-700 rounded-xl shadow-xl p-4"
          >
          <div className="flex items-center justify-between gap-1 mb-3">
            <div className="flex items-center gap-1 flex-1">
              <button
                type="button"
                onClick={prevMonth}
                aria-label="الشهر السابق"
                className="p-1.5 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-amber-50 dark:hover:bg-slate-800 cursor-pointer"
              >
                <ChevronRight className="w-4 h-4" aria-hidden="true" />
              </button>

              <select
                aria-label="اختر الشهر"
                value={viewMonth}
                onChange={(e) => setViewMonth(Number(e.target.value))}
                className="px-2 py-1 text-xs font-bold bg-[#FCF9F2] dark:bg-slate-800 border border-amber-200/80 dark:border-slate-700 rounded-lg text-[#0E2A47] dark:text-slate-100 cursor-pointer"
              >
                {ARABIC_MONTHS.map((label, idx) => (
                  <option key={label} value={idx}>
                    {label}
                  </option>
                ))}
              </select>

              <select
                aria-label="اختر السنة"
                value={viewYear}
                onChange={(e) => setViewYear(Number(e.target.value))}
                className="px-2 py-1 text-xs font-mono font-bold bg-[#FCF9F2] dark:bg-slate-800 border border-amber-200/80 dark:border-slate-700 rounded-lg text-[#0E2A47] dark:text-amber-300 cursor-pointer"
              >
                {availableYears.map((y) => (
                  <option key={y} value={y}>
                    {y}
                  </option>
                ))}
              </select>

              <button
                type="button"
                onClick={nextMonth}
                aria-label="الشهر التالي"
                className="p-1.5 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-amber-50 dark:hover:bg-slate-800 cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label="إغلاق التقويم"
              className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 rounded cursor-pointer"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>

          <div className="grid grid-cols-7 gap-1 text-center text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-1.5">
            {ARABIC_WEEKDAYS.map((d) => (
              <div key={d} className="py-1">
                {d}
              </div>
            ))}
          </div>

          <div className="grid grid-cols-7 gap-1">
            {daysGrid.map((iso, idx) => {
              if (!iso) return <div key={`empty-${idx}`} />;
              const dayNum = Number(iso.slice(8, 10));
              const isSelected = iso === selectedDate;
              const isUtcToday = iso === todayUTC;
              const hasRecords = highlightedDates?.has(iso);
              const isHoliday = holidayDates?.has(iso);

              return (
                <button
                  key={iso}
                  type="button"
                  title={isHoliday ? `${iso} · يوم إجازة مستثنى من الغياب` : iso}
                  onClick={() => {
                    onSelectDate(iso);
                    setOpen(false);
                  }}
                  className={`relative h-8 w-full rounded-lg text-xs font-mono tabular-nums font-medium transition-all flex flex-col items-center justify-center cursor-pointer ${
                    isSelected
                      ? 'bg-[#1E3A8A] text-white shadow-sm font-bold'
                      : isHoliday
                      ? 'bg-violet-100 dark:bg-violet-950/60 text-violet-900 dark:text-violet-200 font-bold border border-violet-300 dark:border-violet-700'
                      : isUtcToday
                      ? 'bg-amber-100 dark:bg-amber-900/40 text-amber-900 dark:text-amber-300 font-bold border border-amber-300 dark:border-amber-700'
                      : 'text-slate-700 dark:text-slate-200 hover:bg-indigo-50 dark:hover:bg-slate-800'
                  }`}
                >
                  <span>{dayNum}</span>
                  {(hasRecords || isHoliday) && (
                    <span className="flex items-center gap-0.5 absolute bottom-1">
                      {hasRecords && !isSelected && (
                        <span className="w-1 h-1 rounded-full bg-emerald-600" />
                      )}
                      {isHoliday && (
                        <span
                          className={`w-1.5 h-1.5 rounded-full ${
                            isSelected ? 'bg-[#F2D17B]' : 'bg-violet-600 dark:bg-violet-400'
                          }`}
                        />
                      )}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          <div className="mt-3 pt-2.5 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs">
            <button
              type="button"
              onClick={() => {
                onSelectDate(todayUTC);
                setOpen(false);
              }}
              className="text-indigo-700 dark:text-amber-400 font-semibold hover:underline cursor-pointer"
            >
              العودة لتاريخ اليوم (مصر)
            </button>
            <div className="flex items-center gap-2.5 text-[11px]">
              <span className="text-emerald-700 dark:text-emerald-400">● يوجد حضور</span>
              {hasHolidays && (
                <span className="text-violet-700 dark:text-violet-300 font-semibold">
                  ● يوم إجازة
                </span>
              )}
            </div>
          </div>
          </div>
        </>
      )}
    </div>
  );
};
