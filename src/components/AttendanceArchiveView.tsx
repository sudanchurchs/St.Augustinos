import React, { useDeferredValue, useMemo, useRef, useState } from 'react';
import {
  Calendar,
  Download,
  FileSpreadsheet,
  Layers,
  Phone,
  Search,
  Table2,
  Trash2,
  Upload,
  UserCheck,
  UserX,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { useProgressiveSlice } from '../hooks/useProgressiveSlice';
import type { AttendanceRecord, Gender, Member } from '../types/app';
import {
  ARABIC_MONTH_LABELS,
  buildWhatsAppUrl,
  decodeSpreadsheetText,
  groupAttendanceDatesHierarchy,
  matchesMemberSearch,
  parseAttendanceHtmlDocument,
  parseAttendanceSheetMatrix,
  type ParsedAttendanceHit,
} from '../utils/augustineLogic';
import { WhatsAppIcon } from './WhatsAppIcon';

function formatShortArabicDay(dateUTC: string): string {
  const parts = dateUTC.split('-');
  if (parts.length !== 3) return dateUTC;
  const monthIdx = Number(parts[1]) - 1;
  const day = Number(parts[2]);
  const monthLabel = ARABIC_MONTH_LABELS[monthIdx] ?? parts[1];
  return `${day} ${monthLabel} ${parts[0]}`;
}

export const AttendanceArchiveView: React.FC = () => {
  const {
    currentUser,
    members,
    attendanceRecords,
    deleteAttendanceRecord,
    importAttendanceHits,
    pushToast,
  } = useApp();

  const isAdmin = currentUser?.role === 'admin';

  const [viewMode, setViewMode] = useState<'attended' | 'never_attended'>('attended');
  const [selectedYear, setSelectedYear] = useState<string>('all');
  const [selectedMonthKey, setSelectedMonthKey] = useState<string>('all');
  const [selectedDate, setSelectedDate] = useState<string>('all');
  const [search, setSearch] = useState('');
  const deferredSearch = useDeferredValue(search);
  const [genderFilter, setGenderFilter] = useState<'all' | Gender>('all');
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const scopedMembers = useMemo(
    () => (isAdmin || !currentUser ? members : members.filter((m) => m.gender === currentUser.gender)),
    [members, isAdmin, currentUser]
  );

  const scopedMemberIds = useMemo(() => new Set(scopedMembers.map((m) => m.id)), [scopedMembers]);

  const scopedAttendanceRecords = useMemo(
    () => (isAdmin ? attendanceRecords : attendanceRecords.filter((r) => scopedMemberIds.has(r.memberId))),
    [attendanceRecords, isAdmin, scopedMemberIds]
  );

  // Full Years -> Months -> Days hierarchy
  const yearGroups = useMemo(
    () => groupAttendanceDatesHierarchy(scopedAttendanceRecords),
    [scopedAttendanceRecords]
  );

  // Available months based on selected year
  const availableMonths = useMemo(() => {
    if (selectedYear === 'all') {
      return yearGroups.flatMap((y) => y.months);
    }
    return yearGroups.find((y) => y.year === selectedYear)?.months ?? [];
  }, [yearGroups, selectedYear]);

  // Visible month groups & individual days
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

  const activeDateSet = useMemo(() => {
    if (selectedDate !== 'all' && visibleDates.includes(selectedDate)) {
      return new Set<string>([selectedDate]);
    }
    return new Set<string>(visibleDates);
  }, [selectedDate, visibleDates]);

  const totalUniqueDays = useMemo(
    () => yearGroups.reduce((sum, y) => sum + y.totalDays, 0),
    [yearGroups]
  );

  // Map memberId -> all AttendanceRecords (sorted newest first)
  const recordsByMemberId = useMemo(() => {
    const map = new Map<string, AttendanceRecord[]>();
    for (const rec of scopedAttendanceRecords) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(rec.dateUTC)) continue;
      const list = map.get(rec.memberId);
      if (list) {
        list.push(rec);
      } else {
        map.set(rec.memberId, [rec]);
      }
    }
    for (const list of map.values()) {
      list.sort((a, b) => b.dateUTC.localeCompare(a.dateUTC));
    }
    return map;
  }, [scopedAttendanceRecords]);

  // Members who have NEVER attended (0 records in scopedAttendanceRecords)
  const neverAttendedMembers = useMemo(() => {
    return scopedMembers
      .filter((m) => {
        if (recordsByMemberId.has(m.id)) return false;
        if (isAdmin && genderFilter !== 'all' && m.gender !== genderFilter) return false;
        return matchesMemberSearch(m, deferredSearch);
      })
      .sort((a, b) => a.fullName.localeCompare(b.fullName, 'ar'));
  }, [scopedMembers, recordsByMemberId, isAdmin, genderFilter, deferredSearch]);

  const totalNeverAttendedCount = useMemo(
    () => scopedMembers.filter((m) => !recordsByMemberId.has(m.id)).length,
    [scopedMembers, recordsByMemberId]
  );

  // Attending rows (grouped per member with their exact recorded dates in the selected period — NO checkmarks!)
  const attendedRows = useMemo(() => {
    const list: { member: Member; records: AttendanceRecord[] }[] = [];
    for (const member of scopedMembers) {
      if (isAdmin && genderFilter !== 'all' && member.gender !== genderFilter) continue;
      if (!matchesMemberSearch(member, deferredSearch)) continue;
      const memberRecs = recordsByMemberId.get(member.id);
      if (!memberRecs || memberRecs.length === 0) continue;

      const scoped =
        activeDateSet.size > 0
          ? memberRecs.filter((r) => activeDateSet.has(r.dateUTC))
          : memberRecs;

      if (scoped.length > 0) {
        list.push({ member, records: scoped });
      }
    }
    return list.sort((a, b) => {
      const latestA = a.records[0]?.dateUTC ?? '';
      const latestB = b.records[0]?.dateUTC ?? '';
      if (latestB !== latestA) return latestB.localeCompare(latestA);
      return a.member.fullName.localeCompare(b.member.fullName, 'ar');
    });
  }, [scopedMembers, isAdmin, genderFilter, deferredSearch, recordsByMemberId, activeDateSet]);

  const neverSlice = useProgressiveSlice(neverAttendedMembers, {
    initialCount: 50,
    step: 50,
    resetKey: `${viewMode}|${genderFilter}|${deferredSearch}`,
  });

  const attendedSlice = useProgressiveSlice(attendedRows, {
    initialCount: 40,
    step: 40,
    resetKey: `${viewMode}|${selectedYear}|${selectedMonthKey}|${selectedDate}|${genderFilter}|${deferredSearch}`,
  });

  const handleSelectYear = (year: string) => {
    setSelectedYear(year);
    setSelectedMonthKey('all');
    setSelectedDate('all');
  };

  const handleSelectMonth = (monthKey: string) => {
    setSelectedMonthKey(monthKey);
    setSelectedDate('all');
  };

  const handleImportAttendanceFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    if (files.length === 0) return;

    const collectedHits: ParsedAttendanceHit[] = [];
    let detectedFramesetShell = false;
    let framesetRefs: string[] = [];
    let processedSheets = 0;

    try {
      let cachedXlsx: typeof import('xlsx') | null = null;
      const getXlsx = async () => {
        if (!cachedXlsx) cachedXlsx = await import('xlsx');
        return cachedXlsx;
      };

      for (const file of files) {
        const buffer = await file.arrayBuffer();
        const lowerName = file.name.toLowerCase();

        if (
          lowerName.endsWith('.htm') ||
          lowerName.endsWith('.html') ||
          lowerName.endsWith('.mht') ||
          lowerName.endsWith('.mhtml')
        ) {
          const text = decodeSpreadsheetText(buffer);
          const htmlParsed = parseAttendanceHtmlDocument(text, file.name);
          if (htmlParsed.isFramesetShell) {
            detectedFramesetShell = true;
            framesetRefs = htmlParsed.referencedSheets;
            continue;
          }
          processedSheets += 1;
          if (htmlParsed.hits.length > 0) {
            collectedHits.push(...htmlParsed.hits);
            continue;
          }
          // Fallback to XLSX HTML reader if table used non-standard markup
          const XLSX = await getXlsx();
          const wb = XLSX.read(text, { type: 'string', raw: true });
          for (const sheetName of wb.SheetNames) {
            const sheet = wb.Sheets[sheetName];
            if (!sheet) continue;
            const matrix = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: '' });
            const effectiveHint =
              wb.SheetNames.length === 1 && sheetName === 'Sheet1' ? file.name : sheetName;
            const parsed = parseAttendanceSheetMatrix(matrix, effectiveHint);
            if (parsed.hits.length > 0) collectedHits.push(...parsed.hits);
          }
          continue;
        }

        const XLSX = await getXlsx();
        const workbook = lowerName.endsWith('.csv')
          ? XLSX.read(decodeSpreadsheetText(buffer), { type: 'string', raw: true })
          : XLSX.read(buffer, { type: 'array' });

        for (const sheetName of workbook.SheetNames) {
          const sheet = workbook.Sheets[sheetName];
          if (!sheet) continue;
          const matrix = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
            header: 1,
            defval: '',
          });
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
        setViewMode('attended');
      } else if (detectedFramesetShell) {
        const sheetsTip =
          framesetRefs.length > 0
            ? ` (${framesetRefs.join(' ، ')})`
            : ' (مثل sheet002.htm و sheet003.htm)';
        pushToast(
          `ملف HTML هذا هو ملف فهرس الإطارات فقط بدون جدول الأسماء — يرجى رفع ملف Excel (.xlsx) الأصلي أو أوراق الشهور داخل مجلد _files${sheetsTip}.`,
          'warning'
        );
      } else if (processedSheets > 0) {
        pushToast(
          'لم يتم العثور على أسماء بجانبها علامة (✔) تحت تواريخ الأعمدة داخل الملف.',
          'warning'
        );
      }
    } catch {
      pushToast(
        'تعذر قراءة ملف سجل الحضور — يرجى رفع ملف HTML أو Excel (.xlsx / .xls) أو CSV صالح',
        'error'
      );
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleExportExcel = async () => {
    try {
      if (viewMode === 'never_attended') {
        if (neverAttendedMembers.length === 0) {
          pushToast('لا يوجد مخدومون في قائمة لم يحضروا أبداً للتصدير', 'info');
          return;
        }
        const XLSX = await import('xlsx');
        const rows = neverAttendedMembers.map((m, idx) => ({
          '#': idx + 1,
          الاسم: m.fullName,
          القطاع: m.gender === 'male' ? 'شباب' : 'شابات',
          المرحلة: m.stage || '—',
          'رقم التليفون': m.phone || '—',
          الحالة: 'لم يحضر بعد',
        }));
        const wb = XLSX.utils.book_new();
        const ws = XLSX.utils.json_to_sheet(rows);
        XLSX.utils.book_append_sheet(wb, ws, 'لم يحضروا أبداً');
        XLSX.writeFile(wb, `st-augustine-never-attended.xlsx`);
        pushToast('تم تصدير قائمة من لم يحضروا أبداً بصيغة Excel بنجاح', 'success');
        return;
      }

      if (attendedRows.length === 0) {
        pushToast('لا توجد سجلات حضور مسجلة للتصدير حالياً', 'warning');
        return;
      }

      const XLSX = await import('xlsx');
      const rows = attendedRows.flatMap(({ member, records }) =>
        records.map((rec) => ({
          الاسم: member.fullName,
          'تاريخ الحضور': rec.dateUTC,
          'رقم التليفون': member.phone || '—',
          القطاع: member.gender === 'male' ? 'شباب' : 'شابات',
          المرحلة: member.stage || '—',
        }))
      );

      const wb = XLSX.utils.book_new();
      const ws = XLSX.utils.json_to_sheet(rows);
      XLSX.utils.book_append_sheet(wb, ws, 'بيانات سجل الحضور');
      XLSX.writeFile(
        wb,
        `st-augustine-attendance-archive-${new Date().toISOString().split('T')[0]}.xlsx`
      );
      pushToast('تم تصدير بيانات سجل الحضور بصيغة Excel بنجاح', 'success');
    } catch {
      pushToast('تعذر تصدير ملف Excel حالياً', 'error');
    }
  };

  const dayCountMap = useMemo(() => {
    const map = new Map<string, number>();
    for (const r of scopedAttendanceRecords) {
      map.set(r.dateUTC, (map.get(r.dateUTC) ?? 0) + 1);
    }
    return map;
  }, [scopedAttendanceRecords]);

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
            يستورد الأسماء الحاضرة من ملفات HTML أو Excel بتواريخها الفعلية وبيانات التواصل بدون علامة
            صح، مع فلتر مستقل لمن لم يحضروا أبداً
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {isAdmin && (
            <>
              <input
                ref={fileInputRef}
                type="file"
                accept=".html,.htm,.mht,.mhtml,.xlsx,.xls,.csv"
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
                <span>استيراد سجل الحضور (HTML / Excel / CSV)</span>
              </button>
            </>
          )}
          <button
            type="button"
            onClick={handleExportExcel}
            className="inline-flex items-center gap-1.5 px-3.5 py-2.5 text-xs font-bold bg-white/15 hover:bg-white/25 text-white border border-white/20 rounded-xl cursor-pointer whitespace-nowrap"
          >
            <Download className="w-4 h-4" aria-hidden="true" />
            <span>تصدير Excel</span>
          </button>
        </div>
      </div>

      {/* Overview KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <button
          type="button"
          onClick={() => setViewMode('attended')}
          className={`text-start bg-white dark:bg-slate-900 border rounded-2xl p-4 shadow-xs flex items-center justify-between transition-all cursor-pointer ${
            viewMode === 'attended'
              ? 'border-emerald-400 ring-2 ring-emerald-500/20'
              : 'border-emerald-200/80 dark:border-slate-800 hover:border-emerald-300'
          }`}
        >
          <div>
            <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              إجمالي تسجيلات الحضور
            </p>
            <p className="text-2xl font-extrabold text-emerald-700 dark:text-emerald-400 font-mono tabular-nums mt-1">
              {scopedAttendanceRecords.length}
            </p>
          </div>
          <div className="w-11 h-11 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400 flex items-center justify-center">
            <UserCheck className="w-5 h-5" aria-hidden="true" />
          </div>
        </button>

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

        <button
          type="button"
          onClick={() => setViewMode('never_attended')}
          className={`text-start bg-white dark:bg-slate-900 border rounded-2xl p-4 shadow-xs flex items-center justify-between transition-all cursor-pointer ${
            viewMode === 'never_attended'
              ? 'border-rose-400 ring-2 ring-rose-500/20'
              : 'border-rose-200/80 dark:border-slate-800 hover:border-rose-300'
          }`}
        >
          <div>
            <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              لم يحضروا أبداً
            </p>
            <p className="text-2xl font-extrabold text-rose-700 dark:text-rose-400 font-mono tabular-nums mt-1">
              {totalNeverAttendedCount}
            </p>
          </div>
          <div className="w-11 h-11 rounded-xl bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-400 flex items-center justify-center">
            <UserX className="w-5 h-5" aria-hidden="true" />
          </div>
        </button>
      </div>

      {/* Years -> Months -> Days Hierarchy Strip */}
      {yearGroups.length > 0 && viewMode === 'attended' && (
        <div className="bg-white dark:bg-slate-900 border border-amber-200/70 dark:border-slate-800 rounded-2xl p-4 shadow-xs space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-[#0E2A47] dark:text-slate-100">
              تصفية حسب السنة والشهر واليوم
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
              onClick={() => handleSelectMonth('all')}
              className={`p-3 rounded-xl border text-start transition-all cursor-pointer ${
                selectedMonthKey === 'all'
                  ? 'bg-[#0E2A47] text-white border-[#0E2A47] shadow-xs'
                  : 'bg-[#FCF9F2] dark:bg-slate-950 border-amber-200/70 dark:border-slate-800 hover:border-[#C99B3B]'
              }`}
            >
              <p className="text-xs font-bold">كل الشهور</p>
              <p
                className={`text-[11px] mt-1 tabular-nums ${
                  selectedMonthKey === 'all' ? 'text-[#F2D17B]' : 'text-slate-500'
                }`}
              >
                <span className="font-mono font-bold">
                  {availableMonths.reduce((s, m) => s + m.dates.length, 0)}
                </span>{' '}
                أيام ·{' '}
                <span className="font-mono font-bold">
                  {availableMonths.reduce((s, m) => s + m.totalCheckins, 0)}
                </span>{' '}
                حضور
              </p>
            </button>

            {availableMonths.map((mg) => {
              const isSelected = selectedMonthKey === mg.monthKey;
              return (
                <button
                  key={mg.monthKey}
                  type="button"
                  onClick={() => handleSelectMonth(mg.monthKey)}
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
                    <span className="font-mono font-bold">{mg.totalCheckins}</span> حضور
                  </p>
                </button>
              );
            })}
          </div>

          {/* Individual Days Strip */}
          {visibleDates.length > 0 && (
            <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center gap-2">
              <span className="text-xs font-bold text-slate-500 dark:text-slate-400 flex items-center gap-1">
                <Calendar className="w-3.5 h-3.5 text-[#C99B3B]" aria-hidden="true" />
                <span>أيام الحضور:</span>
              </span>
              <button
                type="button"
                onClick={() => setSelectedDate('all')}
                className={`px-2.5 py-1 text-xs font-bold rounded-lg transition-all cursor-pointer ${
                  selectedDate === 'all'
                    ? 'bg-[#0E2A47] text-white'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-amber-50'
                }`}
              >
                كل الأيام ({visibleDates.length})
              </button>
              {visibleDates.map((dateUTC) => {
                const isDaySelected = selectedDate === dateUTC;
                return (
                  <button
                    key={dateUTC}
                    type="button"
                    onClick={() => setSelectedDate(dateUTC)}
                    className={`px-2.5 py-1 text-xs font-bold rounded-lg transition-all cursor-pointer tabular-nums ${
                      isDaySelected
                        ? 'bg-[#C99B3B] text-[#0E2A47] shadow-xs'
                        : 'bg-[#FCF9F2] dark:bg-slate-950 text-[#0E2A47] dark:text-slate-200 border border-amber-200/80 dark:border-slate-700 hover:border-[#C99B3B]'
                    }`}
                  >
                    <span className="font-mono">{dateUTC}</span> ({dayCountMap.get(dateUTC) ?? 0})
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Search, View Mode & Sector Toolbar */}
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
          {/* Primary Attendance vs Never-Attended Filter */}
          <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-xl">
            <button
              type="button"
              onClick={() => setViewMode('attended')}
              className={`px-3 py-1.5 text-xs font-bold rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                viewMode === 'attended'
                  ? 'bg-emerald-600 text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-300 hover:text-[#0E2A47]'
              }`}
            >
              الحاضرون المسجلون ({attendedRows.length})
            </button>
            <button
              type="button"
              onClick={() => setViewMode('never_attended')}
              className={`px-3 py-1.5 text-xs font-bold rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                viewMode === 'never_attended'
                  ? 'bg-rose-700 text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-300 hover:text-rose-700'
              }`}
            >
              لم يحضروا أبداً ({neverAttendedMembers.length})
            </button>
          </div>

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
          )}
        </div>
      </div>

      {/* Main Data Table */}
      <div className="bg-white dark:bg-slate-900 border border-amber-200/70 dark:border-slate-800 rounded-2xl shadow-sm overflow-hidden">
        <div className="px-4 py-2.5 bg-amber-50/50 dark:bg-slate-950/60 border-b border-amber-200/50 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 dark:text-slate-400">
          <span className="flex items-center gap-2">
            <FileSpreadsheet className="w-4 h-4 text-[#C99B3B] shrink-0" aria-hidden="true" />
            <span>
              {viewMode === 'never_attended'
                ? 'المخدومون الذين لا يوجد لهم أي سجل حضور مسجل في بيانات سجل الحضور حتى الآن.'
                : 'يظهر كل مخدوم حاضر مع تاريخ الحضور المسجل وبيانات التواصل (بدون علامة صح).'}
            </span>
          </span>
          <span className="tabular-nums font-bold text-[#0E2A47] dark:text-amber-300">
            {viewMode === 'never_attended' ? (
              <>
                <span className="font-mono">{neverAttendedMembers.length}</span> مخدوم لم يحضر بعد
              </>
            ) : (
              <>
                <span className="font-mono">{attendedRows.length}</span> مخدوم حاضر ·{' '}
                <span className="font-mono">
                  {attendedRows.reduce((sum, r) => sum + r.records.length, 0)}
                </span>{' '}
                تسجيل
              </>
            )}
          </span>
        </div>

        {viewMode === 'never_attended' ? (
          neverAttendedMembers.length === 0 ? (
            <div className="p-10 text-center text-sm font-semibold text-slate-500 dark:text-slate-400">
              جميع المخدومين المطابقين للبحث لديهم سجل حضور مسجل بالفعل.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm border-collapse">
                <thead>
                  <tr className="bg-[#0E2A47] text-white text-xs font-bold">
                    <th className="py-3.5 px-4 text-start w-12">#</th>
                    <th className="py-3.5 px-4 text-start">الاسم والقطاع</th>
                    <th className="py-3.5 px-4 text-start">الحالة</th>
                    <th className="py-3.5 px-4 text-start">رقم التليفون</th>
                    <th className="py-3.5 px-4 text-end">التواصل</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {neverSlice.visibleItems.map((member, idx) => {
                    const hasValidPhone = Boolean(member.phone && member.phone !== '—');
                    return (
                      <tr
                        key={member.id}
                        className="hover:bg-amber-50/30 dark:hover:bg-slate-800/40 transition-colors"
                      >
                        <td className="py-3 px-4 font-mono tabular-nums text-xs text-slate-400">
                          {idx + 1}
                        </td>
                        <td className="py-3 px-4">
                          <p className="font-bold text-[#0E2A47] dark:text-slate-100">
                            {member.fullName}
                          </p>
                          <div className="flex flex-wrap items-center gap-1.5 mt-0.5">
                            <span
                              className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                                member.gender === 'male'
                                  ? 'bg-indigo-100 text-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-300'
                                  : 'bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300'
                              }`}
                            >
                              {member.gender === 'male' ? 'شباب' : 'شابات'}
                            </span>
                            {member.stage && (
                              <span className="text-[11px] text-slate-500 dark:text-slate-400">
                                {member.stage}
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap">
                          <span className="inline-flex items-center px-2.5 py-1 rounded-lg text-xs font-bold bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300">
                            لم يحضر بعد
                          </span>
                        </td>
                        <td className="py-3 px-4 font-mono tabular-nums text-xs text-slate-700 dark:text-slate-300 whitespace-nowrap">
                          {member.phone || '—'}
                        </td>
                        <td className="py-3 px-4">
                          <div className="flex items-center justify-end gap-1.5 flex-wrap">
                            {hasValidPhone ? (
                              <>
                                <a
                                  href={`tel:${member.phone}`}
                                  aria-label={`اتصال بـ ${member.fullName}`}
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100 text-xs font-bold transition-colors whitespace-nowrap"
                                >
                                  <Phone className="w-3.5 h-3.5" aria-hidden="true" />
                                  <span>اتصال</span>
                                </a>
                                <a
                                  href={buildWhatsAppUrl(
                                    member.phone,
                                    `سلام ونعمة يا ${member.fullName.split(' ')[0]}، بنطمن عليك ونتمنى نشوفك معانا في أسرة القديس أغسطينوس.`
                                  )}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  aria-label={`واتساب ${member.fullName}`}
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#25D366]/15 dark:bg-[#25D366]/20 text-[#128C7E] dark:text-[#4ADE80] hover:bg-[#25D366]/25 text-xs font-bold transition-colors whitespace-nowrap"
                                >
                                  <WhatsAppIcon className="w-3.5 h-3.5 shrink-0" />
                                  <span>واتساب</span>
                                </a>
                              </>
                            ) : (
                              <span className="text-xs text-slate-400">بدون رقم</span>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              {neverSlice.hasMore && (
                <div
                  ref={neverSlice.sentinelRef}
                  className="px-4 py-3.5 border-t border-slate-100 dark:border-slate-800 bg-rose-50/40 dark:bg-slate-950/60 flex flex-wrap items-center justify-between gap-2 text-xs"
                >
                  <span className="text-slate-600 dark:text-slate-400">
                    عرض{' '}
                    <strong className="font-mono text-[#0E2A47] dark:text-amber-300">
                      {neverSlice.visibleCount}
                    </strong>{' '}
                    من{' '}
                    <strong className="font-mono text-[#0E2A47] dark:text-amber-300">
                      {neverSlice.totalCount}
                    </strong>{' '}
                    مخدوم
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={neverSlice.showMore}
                      className="px-3.5 py-1.5 font-bold rounded-lg bg-[#0E2A47] hover:bg-[#1E3A8A] text-white transition-colors cursor-pointer"
                    >
                      عرض المزيد
                    </button>
                    <button
                      type="button"
                      onClick={neverSlice.showAll}
                      className="px-3 py-1.5 font-bold rounded-lg bg-white dark:bg-slate-800 text-[#0E2A47] dark:text-slate-200 border border-rose-200/80 dark:border-slate-700 hover:bg-rose-50 dark:hover:bg-slate-700 transition-colors cursor-pointer"
                    >
                      عرض الكل
                    </button>
                  </div>
                </div>
              )}
            </div>
          )
        ) : scopedAttendanceRecords.length === 0 ? (
          <div className="p-10 text-center space-y-4">
            <div className="mx-auto w-14 h-14 rounded-2xl bg-amber-50 dark:bg-slate-800 text-[#C99B3B] flex items-center justify-center">
              <FileSpreadsheet className="w-7 h-7" aria-hidden="true" />
            </div>
            <div className="space-y-1.5 max-w-lg mx-auto">
              <h3 className="text-base font-bold text-[#0E2A47] dark:text-slate-100">
                لا توجد سجلات حضور مسجلة حتى الآن
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                {isAdmin
                  ? 'قم برفع ملف سجل الحضور بصيغة .html / .htm أو ملف Excel الأصلي (.xlsx) لاستيراد الأسماء الحاضرة تلقائياً بتواريخها وأرقام التواصل.'
                  : 'لم يتم تسجيل أي حضور في قطاعك حتى الآن.'}
              </p>
            </div>
            {isAdmin && (
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-bold bg-[#C99B3B] hover:bg-[#D9AE4E] text-[#0E2A47] rounded-xl shadow-xs cursor-pointer"
              >
                <Upload className="w-4 h-4" aria-hidden="true" />
                <span>استيراد سجل الحضور (HTML / Excel / CSV)</span>
              </button>
            )}
          </div>
        ) : attendedRows.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <p className="text-sm font-bold text-[#0E2A47] dark:text-slate-100">
              لا توجد سجلات حضور مطابقة للبحث أو الفلتر الحالي
            </p>
            <button
              type="button"
              onClick={() => {
                setSearch('');
                setGenderFilter('all');
                setSelectedYear('all');
                setSelectedMonthKey('all');
                setSelectedDate('all');
              }}
              className="text-xs font-semibold text-indigo-700 dark:text-amber-300 hover:underline cursor-pointer"
            >
              إعادة عرض جميع الحاضرين
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm border-collapse">
              <thead>
                <tr className="bg-[#0E2A47] text-white text-xs font-bold">
                  <th className="py-3.5 px-4 text-start w-12">#</th>
                  <th className="py-3.5 px-4 text-start">اسم المخدوم والبيانات</th>
                  <th className="py-3.5 px-4 text-start">تاريخ الحضور المسجل</th>
                  <th className="py-3.5 px-4 text-start">رقم التليفون</th>
                  <th className="py-3.5 px-4 text-end">التواصل</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {attendedSlice.visibleItems.map(({ member, records }, idx) => {
                  const hasValidPhone = Boolean(member.phone && member.phone !== '—');
                  return (
                    <tr
                      key={member.id}
                      className="hover:bg-amber-50/35 dark:hover:bg-slate-800/40 transition-colors"
                    >
                      <td className="py-3 px-4 font-mono tabular-nums text-xs text-slate-400 align-top">
                        {idx + 1}
                      </td>
                      <td className="py-3 px-4 align-top">
                        <p className="font-bold text-[#0E2A47] dark:text-slate-100">
                          {member.fullName}
                        </p>
                        <div className="flex flex-wrap items-center gap-1.5 mt-1">
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                              member.gender === 'male'
                                ? 'bg-indigo-100 text-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-300'
                                : 'bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300'
                            }`}
                          >
                            {member.gender === 'male' ? 'شباب' : 'شابات'}
                          </span>
                          {member.stage && (
                            <span className="text-[11px] text-slate-500 dark:text-slate-400">
                              {member.stage}
                            </span>
                          )}
                          <span className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                            ({records.length} {records.length === 1 ? 'مرة' : 'مرات'})
                          </span>
                        </div>
                      </td>

                      <td className="py-3 px-4 align-top">
                        <div className="flex flex-wrap items-center gap-1.5">
                          {records.map((rec) => (
                            <span
                              key={rec.id}
                              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#FCF9F2] dark:bg-slate-800 border border-amber-200/90 dark:border-slate-700 text-xs font-bold text-[#0E2A47] dark:text-amber-200 tabular-nums"
                            >
                              <Calendar
                                className="w-3 h-3 text-[#C99B3B] shrink-0"
                                aria-hidden="true"
                              />
                              <span className="font-mono">{rec.dateUTC}</span>
                              <span className="text-[10px] font-medium text-slate-500 dark:text-slate-400">
                                ({formatShortArabicDay(rec.dateUTC)})
                              </span>
                              {isAdmin && (
                                <button
                                  type="button"
                                  onClick={() => deleteAttendanceRecord(rec.id)}
                                  aria-label={`حذف حضور ${member.fullName} بتاريخ ${rec.dateUTC}`}
                                  title="حذف هذا التاريخ"
                                  className="text-slate-400 hover:text-red-600 transition-colors cursor-pointer"
                                >
                                  <Trash2 className="w-3 h-3" aria-hidden="true" />
                                </button>
                              )}
                            </span>
                          ))}
                        </div>
                      </td>

                      <td className="py-3 px-4 font-mono tabular-nums text-xs text-slate-700 dark:text-slate-300 whitespace-nowrap align-top">
                        {member.phone || '—'}
                      </td>

                      <td className="py-3 px-4 align-top">
                        <div className="flex items-center justify-end gap-1.5 flex-wrap">
                          {hasValidPhone ? (
                            <>
                              <a
                                href={`tel:${member.phone}`}
                                aria-label={`اتصال بـ ${member.fullName}`}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100 text-xs font-bold transition-colors whitespace-nowrap"
                              >
                                <Phone className="w-3.5 h-3.5" aria-hidden="true" />
                                <span>اتصال</span>
                              </a>
                              <a
                                href={buildWhatsAppUrl(
                                  member.phone,
                                  `سلام ونعمة يا ${member.fullName.split(' ')[0]}، يسعدنا دايماً وجودك معانا في أسرة القديس أغسطينوس.`
                                )}
                                target="_blank"
                                rel="noopener noreferrer"
                                aria-label={`واتساب ${member.fullName}`}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#25D366]/15 dark:bg-[#25D366]/20 text-[#128C7E] dark:text-[#4ADE80] hover:bg-[#25D366]/25 text-xs font-bold transition-colors whitespace-nowrap"
                              >
                                <WhatsAppIcon className="w-3.5 h-3.5 shrink-0" />
                                <span>واتساب</span>
                              </a>
                            </>
                          ) : (
                            <span className="text-xs text-slate-400">بدون رقم</span>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {attendedSlice.hasMore && (
              <div
                ref={attendedSlice.sentinelRef}
                className="px-4 py-3.5 border-t border-slate-100 dark:border-slate-800 bg-amber-50/40 dark:bg-slate-950/60 flex flex-wrap items-center justify-between gap-2 text-xs"
              >
                <span className="text-slate-600 dark:text-slate-400">
                  عرض{' '}
                  <strong className="font-mono text-[#0E2A47] dark:text-amber-300">
                    {attendedSlice.visibleCount}
                  </strong>{' '}
                  من{' '}
                  <strong className="font-mono text-[#0E2A47] dark:text-amber-300">
                    {attendedSlice.totalCount}
                  </strong>{' '}
                  مخدوم
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={attendedSlice.showMore}
                    className="px-3.5 py-1.5 font-bold rounded-lg bg-[#0E2A47] hover:bg-[#1E3A8A] text-white transition-colors cursor-pointer"
                  >
                    عرض المزيد
                  </button>
                  <button
                    type="button"
                    onClick={attendedSlice.showAll}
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
