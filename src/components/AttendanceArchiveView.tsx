import React, { useMemo, useRef, useState } from 'react';
import {
  Check,
  Download,
  FileSpreadsheet,
  Layers,
  Search,
  Table2,
  Upload,
  Users,
  X,
} from 'lucide-react';
import * as XLSX from 'xlsx';
import { useApp } from '../context/AppContext';
import type { Gender } from '../types/app';
import {
  ARABIC_MONTH_LABELS,
  decodeSpreadsheetText,
  groupAttendanceDatesHierarchy,
  matchesMemberSearch,
  parseAttendanceSheetMatrix,
  type ParsedAttendanceHit,
} from '../utils/augustineLogic';

function formatShortArabicDay(dateUTC: string): string {
  const parts = dateUTC.split('-');
  if (parts.length !== 3) return dateUTC;
  const monthIdx = Number(parts[1]) - 1;
  const day = Number(parts[2]);
  const monthLabel = ARABIC_MONTH_LABELS[monthIdx] ?? parts[1];
  return `${day} ${monthLabel}`;
}

export const AttendanceArchiveView: React.FC = () => {
  const {
    members,
    attendanceRecords,
    toggleAttendance,
    importAttendanceHits,
    pushToast,
  } = useApp();

  const [selectedYear, setSelectedYear] = useState<string>('all');
  const [selectedMonthKey, setSelectedMonthKey] = useState<string>('all');
  const [search, setSearch] = useState('');
  const [genderFilter, setGenderFilter] = useState<'all' | Gender>('all');
  const [onlyAttendees, setOnlyAttendees] = useState<boolean>(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Full Years -> Months -> Days hierarchy (NO calendar date picker!)
  const yearGroups = useMemo(
    () => groupAttendanceDatesHierarchy(attendanceRecords),
    [attendanceRecords]
  );

  // Lookup Set of `${memberId}::${dateUTC}` for O(1) ✔ matrix rendering
  const attendanceSet = useMemo(() => {
    const set = new Set<string>();
    for (const r of attendanceRecords) {
      set.add(`${r.memberId}::${r.dateUTC}`);
    }
    return set;
  }, [attendanceRecords]);

  // Available months based on selected year
  const availableMonths = useMemo(() => {
    if (selectedYear === 'all') {
      return yearGroups.flatMap((y) => y.months);
    }
    return yearGroups.find((y) => y.year === selectedYear)?.months ?? [];
  }, [yearGroups, selectedYear]);

  // Visible month groups & flattened ordered date columns (all years/months/days by default)
  const visibleMonthGroups = useMemo(() => {
    if (selectedMonthKey !== 'all') {
      const exact = availableMonths.find((m) => m.monthKey === selectedMonthKey);
      return exact ? [exact] : availableMonths;
    }
    return availableMonths;
  }, [availableMonths, selectedMonthKey]);

  const visibleDates = useMemo(
    () => visibleMonthGroups.flatMap((m) => m.dates),
    [visibleMonthGroups]
  );

  const totalUniqueDays = useMemo(
    () => yearGroups.reduce((sum, y) => sum + y.totalDays, 0),
    [yearGroups]
  );
  const totalMonthsCount = useMemo(
    () => yearGroups.reduce((sum, y) => sum + y.months.length, 0),
    [yearGroups]
  );

  // Filtered members sorted so members with ✔ attendance appear at top
  const displayedMembers = useMemo(() => {
    const withCounts = members
      .filter((m) => {
        if (genderFilter !== 'all' && m.gender !== genderFilter) return false;
        return matchesMemberSearch(m, search);
      })
      .map((member) => {
        let count = 0;
        for (const d of visibleDates) {
          if (attendanceSet.has(`${member.id}::${d}`)) {
            count += 1;
          }
        }
        return { member, count };
      })
      .filter((row) => (onlyAttendees ? row.count > 0 : true));

    return withCounts.sort((a, b) => {
      if (b.count !== a.count) return b.count - a.count;
      return a.member.fullName.localeCompare(b.member.fullName, 'ar');
    });
  }, [members, genderFilter, search, visibleDates, attendanceSet, onlyAttendees]);

  // Column totals (how many ✔ in each date column among displayed members)
  const dailyTotals = useMemo(() => {
    const map = new Map<string, number>();
    for (const d of visibleDates) {
      let count = 0;
      for (const { member } of displayedMembers) {
        if (attendanceSet.has(`${member.id}::${d}`)) count += 1;
      }
      map.set(d, count);
    }
    return map;
  }, [visibleDates, displayedMembers, attendanceSet]);

  const handleSelectYear = (year: string) => {
    setSelectedYear(year);
    setSelectedMonthKey('all');
  };

  const handleImportAttendanceFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    if (files.length === 0) return;

    const collectedHits: ParsedAttendanceHit[] = [];
    let detectedFramesetShell = false;
    let processedSheets = 0;

    try {
      for (const file of files) {
        const buffer = await file.arrayBuffer();
        const lowerName = file.name.toLowerCase();
        let workbook: XLSX.WorkBook;

        if (lowerName.endsWith('.csv') || lowerName.endsWith('.htm') || lowerName.endsWith('.html')) {
          const text = decodeSpreadsheetText(buffer);
          if (
            (lowerName.endsWith('.htm') || lowerName.endsWith('.html')) &&
            /<frameset[\s>]/i.test(text) &&
            !/<table[\s>]/i.test(text)
          ) {
            detectedFramesetShell = true;
            continue;
          }
          workbook = XLSX.read(text, { type: 'string', raw: true });
        } else {
          workbook = XLSX.read(buffer, { type: 'array' });
        }

        for (const sheetName of workbook.SheetNames) {
          const sheet = workbook.Sheets[sheetName];
          if (!sheet) continue;
          const matrix = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
            header: 1,
            defval: '',
          });
          // Pass sheet name or filename as hint (useful for CSV/sheet002.htm named by month)
          const effectiveHint =
            workbook.SheetNames.length === 1 && sheetName === 'Sheet1' ? file.name : sheetName;
          const parsed = parseAttendanceSheetMatrix(matrix, effectiveHint);
          processedSheets += 1;
          if (parsed.hits.length > 0) {
            collectedHits.push(...parsed.hits);
          }
        }
      }

      if (collectedHits.length > 0) {
        importAttendanceHits(collectedHits);
      } else if (detectedFramesetShell) {
        pushToast(
          'ملف HTML هذا هو فهرس إكسل فقط بدون أوراق الشهور — يرجى رفع ملف Excel (.xlsx) الأصلي أو ملفات CSV أو أوراق الشهور (sheet002.htm / sheet003.htm).',
          'warning'
        );
      } else if (processedSheets > 0) {
        pushToast(
          'لم يتم العثور على علامات حضور (✔) مع تواريخ في رأس الأعمدة داخل الملف.',
          'warning'
        );
      }
    } catch {
      pushToast(
        'تعذر قراءة ملف سجل الحضور — يرجى رفع ملف Excel (.xlsx / .xls) أو CSV صالح',
        'error'
      );
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleExportMatrixExcel = () => {
    if (visibleDates.length === 0) {
      pushToast('لا توجد تواريخ حضور مسجلة للتصدير حالياً', 'warning');
      return;
    }

    const rows = displayedMembers.map(({ member, count }) => {
      const rowObj: Record<string, string | number> = {
        الاسم: member.fullName,
        القطاع: member.gender === 'male' ? 'شباب' : 'شابات',
        'إجمالي الحضور': count,
      };
      for (const d of visibleDates) {
        rowObj[d] = attendanceSet.has(`${member.id}::${d}`) ? '✔' : '';
      }
      return rowObj;
    });

    const footerObj: Record<string, string | number> = {
      الاسم: 'إجمالي الحضور اليومي',
      القطاع: '—',
      'إجمالي الحضور': displayedMembers.reduce((sum, r) => sum + r.count, 0),
    };
    for (const d of visibleDates) {
      footerObj[d] = dailyTotals.get(d) ?? 0;
    }
    rows.push(footerObj);

    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.json_to_sheet(rows);
    XLSX.utils.book_append_sheet(wb, ws, 'بيانات سجل الحضور');
    XLSX.writeFile(
      wb,
      `st-augustine-attendance-archive-${new Date().toISOString().split('T')[0]}.xlsx`
    );
    pushToast('تم تصدير جدول بيانات سجل الحضور بصيغة Excel بنجاح', 'success');
  };

  return (
    <div className="space-y-6">
      {/* Hero Banner */}
      <div className="bg-gradient-to-l from-[#0E2A47] via-[#163B6B] to-[#1E3A8A] text-white rounded-2xl p-5 sm:p-6 shadow-md flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Table2 className="w-5 h-5 text-[#F2D17B] shrink-0" aria-hidden="true" />
            <h2 className="text-xl sm:text-2xl font-bold">
              بيانات سجل الحضور (السنين والشهور والأيام)
            </h2>
          </div>
          <p className="text-xs sm:text-sm text-blue-100/90">
            جدول شامل لكل حضور الأسرة عبر السنين والشهور والأيام بعلامة (✔) متزامن مباشرة مع سجل
            الحضور بالتاريخ
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={fileInputRef}
            type="file"
            accept=".xlsx,.xls,.csv,.htm,.html"
            multiple
            onChange={handleImportAttendanceFiles}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-bold bg-[#C99B3B] hover:bg-[#D9AE4E] text-[#0E2A47] rounded-xl shadow-xs cursor-pointer whitespace-nowrap"
          >
            <Upload className="w-4 h-4" aria-hidden="true" />
            <span>استيراد سجل الحضور (✔) من Excel / CSV</span>
          </button>
          <button
            type="button"
            onClick={handleExportMatrixExcel}
            className="inline-flex items-center gap-1.5 px-3.5 py-2.5 text-xs font-bold bg-white/15 hover:bg-white/25 text-white border border-white/20 rounded-xl cursor-pointer whitespace-nowrap"
          >
            <Download className="w-4 h-4" aria-hidden="true" />
            <span>تصدير Excel</span>
          </button>
        </div>
      </div>

      {/* Overview KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white dark:bg-slate-900 border border-emerald-200/80 dark:border-slate-800 rounded-2xl p-4 shadow-xs flex items-center justify-between">
          <div>
            <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              إجمالي علامات الحضور (✔)
            </p>
            <p className="text-2xl font-extrabold text-emerald-700 dark:text-emerald-400 font-mono tabular-nums mt-1">
              {attendanceRecords.length}
            </p>
          </div>
          <div className="w-11 h-11 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400 flex items-center justify-center">
            <Check className="w-5 h-5" aria-hidden="true" />
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-amber-200/80 dark:border-slate-800 rounded-2xl p-4 shadow-xs flex items-center justify-between">
          <div>
            <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              الأيام والاجتماعات المسجلة
            </p>
            <p className="text-2xl font-extrabold text-[#0E2A47] dark:text-amber-300 font-mono tabular-nums mt-1">
              {totalUniqueDays}
            </p>
          </div>
          <div className="w-11 h-11 rounded-xl bg-amber-50 dark:bg-amber-950/40 text-[#C99B3B] flex items-center justify-center">
            <Layers className="w-5 h-5" aria-hidden="true" />
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-indigo-200/80 dark:border-slate-800 rounded-2xl p-4 shadow-xs flex items-center justify-between">
          <div>
            <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              السنين والشهور المسجلة
            </p>
            <p className="text-2xl font-extrabold text-[#1E3A8A] dark:text-indigo-300 tabular-nums mt-1">
              <span className="font-mono">{yearGroups.length}</span>{' '}
              <span className="text-xs font-semibold text-slate-500">سنة</span> ·{' '}
              <span className="font-mono">{totalMonthsCount}</span>{' '}
              <span className="text-xs font-semibold text-slate-500">شهر</span>
            </p>
          </div>
          <div className="w-11 h-11 rounded-xl bg-indigo-50 dark:bg-indigo-950/40 text-[#1E3A8A] dark:text-indigo-300 flex items-center justify-center">
            <Users className="w-5 h-5" aria-hidden="true" />
          </div>
        </div>
      </div>

      {/* Years & Months Hierarchy Strip (NO Calendar Picker) */}
      {yearGroups.length > 0 && (
        <div className="bg-white dark:bg-slate-900 border border-amber-200/70 dark:border-slate-800 rounded-2xl p-4 shadow-xs space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-[#0E2A47] dark:text-slate-100">
              ملخص السنين والشهور
            </h3>
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => handleSelectYear('all')}
                className={`px-3 py-1.5 text-xs font-bold rounded-xl transition-all cursor-pointer ${
                  selectedYear === 'all'
                    ? 'bg-[#0E2A47] text-white shadow-xs'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-amber-50'
                }`}
              >
                كل السنين ({yearGroups.length})
              </button>
              {yearGroups.map((yg) => (
                <button
                  key={yg.year}
                  type="button"
                  onClick={() => handleSelectYear(yg.year)}
                  className={`px-3 py-1.5 text-xs font-bold rounded-xl transition-all cursor-pointer tabular-nums ${
                    selectedYear === yg.year
                      ? 'bg-[#C99B3B] text-[#0E2A47] shadow-xs'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-amber-50'
                  }`}
                >
                  <span className="font-mono">{yg.year}</span> · {yg.totalCheckins} حضور
                </button>
              ))}
            </div>
          </div>

          {/* Months Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-2.5">
            <button
              type="button"
              onClick={() => setSelectedMonthKey('all')}
              className={`p-3 rounded-xl border text-start transition-all cursor-pointer ${
                selectedMonthKey === 'all'
                  ? 'bg-[#0E2A47] text-white border-[#0E2A47] shadow-xs'
                  : 'bg-[#FCF9F2] dark:bg-slate-950 border-amber-200/70 dark:border-slate-800 hover:border-[#C99B3B]'
              }`}
            >
              <p className="text-xs font-bold">كل الشهور والأيام</p>
              <p
                className={`text-[11px] mt-1 tabular-nums ${
                  selectedMonthKey === 'all' ? 'text-[#F2D17B]' : 'text-slate-500'
                }`}
              >
                <span className="font-mono font-bold">
                  {availableMonths.reduce((s, m) => s + m.dates.length, 0)}
                </span>{' '}
                يوم ·{' '}
                <span className="font-mono font-bold">
                  {availableMonths.reduce((s, m) => s + m.totalCheckins, 0)}
                </span>{' '}
                ✔
              </p>
            </button>

            {availableMonths.map((mg) => {
              const isSelected = selectedMonthKey === mg.monthKey;
              return (
                <button
                  key={mg.monthKey}
                  type="button"
                  onClick={() => setSelectedMonthKey(mg.monthKey)}
                  className={`p-3 rounded-xl border text-start transition-all cursor-pointer ${
                    isSelected
                      ? 'bg-emerald-700 text-white border-emerald-700 shadow-xs'
                      : 'bg-[#FCF9F2] dark:bg-slate-950 border-amber-200/70 dark:border-slate-800 hover:border-emerald-400'
                  }`}
                >
                  <p className="text-xs font-bold truncate">{mg.monthLabel}</p>
                  <p
                    className={`text-[11px] mt-1 tabular-nums ${
                      isSelected ? 'text-emerald-100' : 'text-slate-500'
                    }`}
                  >
                    <span className="font-mono font-bold">{mg.dates.length}</span> أيام ·{' '}
                    <span className="font-mono font-bold">{mg.totalCheckins}</span> ✔
                  </p>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Search & Sector Toolbar (NO Calendar Filter) */}
      <div className="bg-white dark:bg-slate-900 border border-amber-200/70 dark:border-slate-800 rounded-2xl p-4 shadow-xs flex flex-wrap items-center justify-between gap-3">
        <div className="relative flex-1 min-w-[230px]">
          <Search
            className="w-4 h-4 text-[#1E3A8A] dark:text-amber-300 absolute top-1/2 -translate-y-1/2 start-3.5 pointer-events-none"
            aria-hidden="true"
          />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="بحث فوري بالاسم أو رقم التليفون داخل سجل الحضور..."
            aria-label="بحث فوري بالاسم أو رقم التليفون داخل سجل الحضور"
            className="w-full ps-10 pe-10 py-2.5 text-sm bg-[#FCF9F2] dark:bg-slate-950 border border-amber-300/80 dark:border-slate-700 rounded-xl text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#1E3A8A]"
          />
          {search && (
            <button
              type="button"
              onClick={() => setSearch('')}
              aria-label="مسح البحث"
              className="absolute top-1/2 -translate-y-1/2 end-3 p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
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
                onClick={() => setGenderFilter(val)}
                className={`px-2.5 py-1 text-xs font-bold rounded-lg cursor-pointer ${
                  genderFilter === val
                    ? 'bg-white dark:bg-slate-900 text-[#0E2A47] dark:text-white shadow-xs'
                    : 'text-slate-500'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => setOnlyAttendees((prev) => !prev)}
            className={`px-3 py-1.5 text-xs font-bold rounded-xl border transition-colors cursor-pointer whitespace-nowrap ${
              onlyAttendees
                ? 'bg-emerald-600 text-white border-emerald-600'
                : 'bg-white dark:bg-slate-950 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700 hover:bg-emerald-50'
            }`}
          >
            {onlyAttendees ? 'عرض الحاضرين فقط (✔)' : 'إظهار الحاضرين فقط'}
          </button>
        </div>
      </div>

      {/* Full Attendance Matrix Table */}
      <div className="bg-white dark:bg-slate-900 border border-amber-200/70 dark:border-slate-800 rounded-2xl shadow-sm overflow-hidden">
        <div className="px-4 py-2.5 bg-amber-50/50 dark:bg-slate-950/60 border-b border-amber-200/50 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 dark:text-slate-400">
          <span className="flex items-center gap-2">
            <FileSpreadsheet className="w-4 h-4 text-[#C99B3B] shrink-0" aria-hidden="true" />
            <span>
              يقرأ الاستيراد جميع أوراق الشهور (مثل أكتوبر ونوفمبر) ويضع علامة (✔) في نفس التاريخ
              الموجود بأول كل عمود — ويمكنك الضغط على أي خلية لتعديل الحضور فوراً.
            </span>
          </span>
          <span className="tabular-nums font-bold text-[#0E2A47] dark:text-amber-300">
            <span className="font-mono">{displayedMembers.length}</span> مخدوم ·{' '}
            <span className="font-mono">{visibleDates.length}</span> تاريخ
          </span>
        </div>

        {visibleDates.length === 0 ? (
          <div className="p-10 text-center space-y-4">
            <div className="mx-auto w-14 h-14 rounded-2xl bg-amber-50 dark:bg-slate-800 text-[#C99B3B] flex items-center justify-center">
              <FileSpreadsheet className="w-7 h-7" aria-hidden="true" />
            </div>
            <div className="space-y-1.5 max-w-lg mx-auto">
              <h3 className="text-base font-bold text-[#0E2A47] dark:text-slate-100">
                لا توجد تواريخ حضور مسجلة في السجل حتى الآن
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                قم برفع ملف سجل الحضور (ملف Excel بصيغة <span className="font-mono">.xlsx</span> أو
                ملفات الشهور بصيغة <span className="font-mono">.csv</span> أو{' '}
                <span className="font-mono">sheet002.htm / sheet003.htm</span>) لاستيراد جميع
                المخدومين الذين عليهم علامة (✔) تلقائياً في نفس التاريخ بأول العمود.
              </p>
            </div>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-bold bg-[#C99B3B] hover:bg-[#D9AE4E] text-[#0E2A47] rounded-xl shadow-xs cursor-pointer"
            >
              <Upload className="w-4 h-4" aria-hidden="true" />
              <span>استيراد سجل الحضور (✔) من Excel / CSV</span>
            </button>
          </div>
        ) : displayedMembers.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <p className="text-sm font-bold text-[#0E2A47] dark:text-slate-100">
              لا توجد نتائج مطابقة للبحث أو الفلتر الحالي
            </p>
            <button
              type="button"
              onClick={() => {
                setSearch('');
                setGenderFilter('all');
                setOnlyAttendees(false);
              }}
              className="text-xs font-semibold text-indigo-700 dark:text-amber-300 hover:underline cursor-pointer"
            >
              إعادة عرض جميع المخدومين
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs border-collapse">
              <thead>
                {/* Tier 1: Month & Year Group Headers */}
                <tr className="bg-[#0E2A47] text-white border-b border-white/15">
                  <th
                    rowSpan={2}
                    className="sticky start-0 z-20 bg-[#0E2A47] py-3 px-4 text-start font-bold min-w-[195px] border-e border-white/15"
                  >
                    اسم المخدوم
                  </th>
                  <th
                    rowSpan={2}
                    className="py-3 px-3 text-center font-bold whitespace-nowrap border-e border-white/15"
                  >
                    إجمالي (✔)
                  </th>
                  {visibleMonthGroups.map((mg) => (
                    <th
                      key={mg.monthKey}
                      colSpan={mg.dates.length}
                      className="py-2 px-3 text-center font-bold text-[#F2D17B] border-e border-white/15 whitespace-nowrap"
                    >
                      {mg.monthLabel}
                    </th>
                  ))}
                </tr>

                {/* Tier 2: Individual Date Columns */}
                <tr className="bg-[#163B6B] text-blue-50 border-b border-amber-200/60">
                  {visibleDates.map((dateUTC) => (
                    <th
                      key={dateUTC}
                      className="py-2 px-2.5 text-center font-semibold border-e border-white/10 min-w-[96px] whitespace-nowrap"
                    >
                      <div className="font-mono tabular-nums text-[11px] font-bold text-white">
                        {dateUTC}
                      </div>
                      <div className="text-[10px] text-blue-200 mt-0.5">
                        {formatShortArabicDay(dateUTC)}
                      </div>
                    </th>
                  ))}
                </tr>
              </thead>

              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {displayedMembers.map(({ member, count }) => (
                  <tr
                    key={member.id}
                    className="hover:bg-amber-50/35 dark:hover:bg-slate-800/40 transition-colors"
                  >
                    <td className="sticky start-0 z-10 bg-white dark:bg-slate-900 py-2.5 px-4 border-e border-slate-200/70 dark:border-slate-800">
                      <p className="font-bold text-[#0E2A47] dark:text-slate-100 text-xs sm:text-sm truncate max-w-[200px]">
                        {member.fullName}
                      </p>
                      <span
                        className={`text-[10px] font-semibold ${
                          member.gender === 'male'
                            ? 'text-indigo-700 dark:text-indigo-300'
                            : 'text-rose-700 dark:text-rose-300'
                        }`}
                      >
                        {member.gender === 'male' ? 'شباب' : 'شابات'}
                      </span>
                    </td>

                    <td className="py-2.5 px-3 text-center border-e border-slate-100 dark:border-slate-800">
                      <span
                        className={`inline-flex items-center justify-center min-w-[28px] px-2 py-0.5 rounded-lg font-mono tabular-nums font-bold ${
                          count > 0
                            ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                            : 'bg-slate-100 text-slate-400 dark:bg-slate-800'
                        }`}
                      >
                        {count}
                      </span>
                    </td>

                    {visibleDates.map((dateUTC) => {
                      const isPresent = attendanceSet.has(`${member.id}::${dateUTC}`);
                      return (
                        <td
                          key={dateUTC}
                          className="py-2 px-2 text-center border-e border-slate-100 dark:border-slate-800"
                        >
                          <button
                            type="button"
                            onClick={() => toggleAttendance(member.id, dateUTC)}
                            aria-label={`${isPresent ? 'إلغاء حضور' : 'تسجيل حضور'} ${
                              member.fullName
                            } بتاريخ ${dateUTC}`}
                            aria-pressed={isPresent}
                            title={
                              isPresent
                                ? `حاضر بتاريخ ${dateUTC} — اضغط للإلغاء`
                                : `تسجيل حضور بتاريخ ${dateUTC}`
                            }
                            className={`w-8 h-8 mx-auto rounded-lg flex items-center justify-center font-bold transition-all cursor-pointer ${
                              isPresent
                                ? 'bg-emerald-600 hover:bg-emerald-700 text-white shadow-xs text-sm'
                                : 'bg-slate-50 hover:bg-amber-50 dark:bg-slate-800/60 dark:hover:bg-slate-700 text-slate-300 dark:text-slate-600'
                            }`}
                          >
                            {isPresent ? '✔' : '—'}
                          </button>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>

              <tfoot>
                <tr className="bg-amber-50/90 dark:bg-slate-950 border-t-2 border-amber-300/80 dark:border-slate-700 font-bold">
                  <td className="sticky start-0 z-10 bg-amber-50 dark:bg-slate-950 py-3 px-4 text-[#0E2A47] dark:text-amber-200 border-e border-amber-200/70 dark:border-slate-800">
                    إجمالي الحضور اليومي (✔)
                  </td>
                  <td className="py-3 px-3 text-center font-mono tabular-nums text-emerald-700 dark:text-emerald-400 border-e border-amber-200/70 dark:border-slate-800">
                    {displayedMembers.reduce((sum, r) => sum + r.count, 0)}
                  </td>
                  {visibleDates.map((dateUTC) => (
                    <td
                      key={dateUTC}
                      className="py-3 px-2 text-center font-mono tabular-nums text-[#0E2A47] dark:text-amber-300 border-e border-amber-200/50 dark:border-slate-800"
                    >
                      {dailyTotals.get(dateUTC) ?? 0}
                    </td>
                  ))}
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
