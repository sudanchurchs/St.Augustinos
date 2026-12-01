import React, { useDeferredValue, useMemo, useRef, useState } from 'react';
import {
  Download,
  FileSpreadsheet,
  Pencil,
  Plus,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { useProgressiveSlice } from '../hooks/useProgressiveSlice';
import type { Gender, Member } from '../types/app';
import {
  decodeSpreadsheetText,
  findDatabaseSheetName,
  formatTimeWithSecondsFromUTC,
  matchesArabicSearch,
  matchesMemberSearch,
  parseSheetMatrixToMembers,
} from '../utils/augustineLogic';
import { MemberFormModal, type MemberFormSubmission } from './MemberFormModal';
import { PhoneCell } from './PhoneCell';

export const MasterDatabaseView: React.FC = () => {
  const {
    currentUser,
    members,
    attendanceRecords,
    addMember,
    updateMember,
    deleteMember,
    deleteAttendanceRecord,
    importMembersBulk,
    pushToast,
  } = useApp();

  const isAdmin = currentUser?.role === 'admin';
  const canAdd = isAdmin || Boolean(currentUser?.canAddMembers);
  const canEdit = isAdmin;

  const [subTab, setSubTab] = useState<'members' | 'logs'>('members');
  const [search, setSearch] = useState('');
  const deferredSearch = useDeferredValue(search);
  const [genderFilter, setGenderFilter] = useState<'all' | Gender>('all');
  const [importMode, setImportMode] = useState<'merge' | 'replace'>('replace');
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Add/Edit Member Modal
  const [memberModalOpen, setMemberModalOpen] = useState(false);
  const [editingMember, setEditingMember] = useState<Member | null>(null);

  // Safe delete confirmation modals
  const [deleteTarget, setDeleteTarget] = useState<
    { type: 'member'; id: string; label: string } | { type: 'log'; id: string; label: string } | null
  >(null);

  const scopedMembers = useMemo(
    () => (isAdmin || !currentUser ? members : members.filter((m) => m.gender === currentUser.gender)),
    [members, isAdmin, currentUser]
  );

  const memberMap = useMemo(() => new Map(scopedMembers.map((m) => [m.id, m])), [scopedMembers]);

  const scopedAttendanceRecords = useMemo(
    () => (isAdmin ? attendanceRecords : attendanceRecords.filter((r) => memberMap.has(r.memberId))),
    [attendanceRecords, isAdmin, memberMap]
  );

  // `members` is already sorted alphabetically in AppContext
  const filteredMembers = useMemo(() => {
    return scopedMembers.filter((m) => {
      if (isAdmin && genderFilter !== 'all' && m.gender !== genderFilter) return false;
      return matchesMemberSearch(m, deferredSearch);
    });
  }, [scopedMembers, isAdmin, genderFilter, deferredSearch]);

  const filteredLogs = useMemo(() => {
    return scopedAttendanceRecords.filter((r) => {
      const m = memberMap.get(r.memberId);
      if (!m) return false;
      if (isAdmin && genderFilter !== 'all' && m.gender !== genderFilter) return false;
      return (
        matchesArabicSearch(m.fullName, deferredSearch) ||
        matchesArabicSearch(r.recordedByName, deferredSearch) ||
        r.dateUTC.includes(deferredSearch.trim())
      );
    });
  }, [scopedAttendanceRecords, memberMap, isAdmin, genderFilter, deferredSearch]);

  const membersSlice = useProgressiveSlice(filteredMembers, {
    initialCount: 50,
    step: 50,
    resetKey: `${subTab}|${genderFilter}|${deferredSearch}`,
  });

  const logsSlice = useProgressiveSlice(filteredLogs, {
    initialCount: 50,
    step: 50,
    resetKey: `${subTab}|${genderFilter}|${deferredSearch}`,
  });

  const openAddModal = () => {
    setEditingMember(null);
    setMemberModalOpen(true);
  };

  const openEditModal = (m: Member) => {
    setEditingMember(m);
    setMemberModalOpen(true);
  };

  const handleSaveMember = (
    payload: MemberFormSubmission
  ): { ok: true } | { ok: false; error: string } => {
    if (editingMember) {
      return updateMember({
        ...editingMember,
        fullName: payload.fullName,
        phone: payload.phone,
        birthDate: payload.birthDate,
        gender: payload.gender,
        stage: payload.stage,
      });
    }
    return addMember(
      {
        fullName: payload.fullName,
        phone: payload.phone,
        birthDate: payload.birthDate,
        gender: payload.gender,
        stage: payload.stage,
      },
      'database'
    );
  };

  const handleFileImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const [XLSX, buffer] = await Promise.all([import('xlsx'), file.arrayBuffer()]);
      const lowerName = file.name.toLowerCase();
      let workbook: ReturnType<typeof XLSX.read>;

      if (lowerName.endsWith('.csv') || lowerName.endsWith('.htm') || lowerName.endsWith('.html')) {
        const text = decodeSpreadsheetText(buffer);
        if (
          (lowerName.endsWith('.htm') || lowerName.endsWith('.html')) &&
          /<frameset[\s>]/i.test(text) &&
          !/<table[\s>]/i.test(text)
        ) {
          pushToast(
            'ملف HTML هذا هو فهرس إكسل فقط بدون جدول الأسماء — يرجى رفع ملف CSV أو Excel (.xlsx) بدلاً منه.',
            'warning'
          );
          return;
        }
        workbook = XLSX.read(text, { type: 'string', raw: true });
      } else {
        workbook = XLSX.read(buffer, { type: 'array' });
      }

      const sheetName = findDatabaseSheetName(workbook.SheetNames);
      if (!sheetName) {
        pushToast('لم يتم العثور على أي ورقة بيانات صالحة داخل الملف', 'warning');
        return;
      }
      const targetSheet = workbook.Sheets[sheetName];
      const matrix = XLSX.utils.sheet_to_json<unknown[]>(targetSheet, {
        header: 1,
        defval: '',
      });
      const parsed = parseSheetMatrixToMembers(matrix);
      if (parsed.length === 0) {
        pushToast(
          'لم يتم العثور على صفوف صالحة. تأكد من وجود عمود «الاسم» داخل الملف.',
          'warning'
        );
      } else {
        importMembersBulk(parsed, importMode);
      }
    } catch {
      pushToast('تعذر قراءة الملف — يرجى اختيار ملف Excel (.xlsx / .xls) أو CSV صالح', 'error');
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleExportBackup = async () => {
    try {
      const XLSX = await import('xlsx');
      const memberRows = scopedMembers.map((m) => ({
        الاسم: m.fullName,
        'رقم التليفون': m.phone,
        'تاريخ الميلاد': m.birthDate,
        النوع: m.gender === 'male' ? 'ذكر' : 'أنثى',
        'المرحلة / الكلية': m.stage || '',
        'حالة الافتقاد': m.isVisited ? 'تم الافتقاد' : 'لم يتم الافتقاد',
      }));
      const logRows = scopedAttendanceRecords.map((r) => ({
        المخدوم: memberMap.get(r.memberId)?.fullName ?? '',
        'التاريخ (مصر)': r.dateUTC,
        'وقت التسجيل': formatTimeWithSecondsFromUTC(r.timestampUTC),
        'بواسطة الخادم': r.recordedByName,
      }));

      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(memberRows), 'قاعدة البيانات');
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(logRows), 'سجل الحضور');
      XLSX.writeFile(
        wb,
        `st-augustine-backup-${new Date().toISOString().split('T')[0]}.xlsx`
      );
      pushToast('تم تصدير النسخة الاحتياطية الكاملة بصيغة Excel بنجاح', 'success');
    } catch {
      pushToast('تعذر تصدير النسخة الاحتياطية حالياً', 'error');
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="bg-gradient-to-l from-[#0E2A47] via-[#163B6B] to-[#1E3A8A] text-white rounded-2xl p-5 sm:p-6 shadow-md flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl sm:text-2xl font-bold">قاعدة البيانات وسجل الحضور</h2>
          <p className="text-xs sm:text-sm text-blue-100/90 mt-1">
            استيراد ورقة «قاعدة البيانات» من Excel أو CSV، والبحث الفوري، وإدارة كافة المخدومين
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {isAdmin && (
            <>
              <input
                ref={fileInputRef}
                type="file"
                accept=".xlsx,.xls,.csv,.htm,.html"
                onChange={handleFileImport}
                className="hidden"
              />
              <select
                aria-label="وضع الاستيراد"
                value={importMode}
                onChange={(e) => setImportMode(e.target.value as 'merge' | 'replace')}
                className="px-2.5 py-2 text-xs font-semibold bg-white/10 border border-white/20 text-white rounded-xl"
              >
                <option value="replace" className="text-slate-900">
                  استبدال الكل
                </option>
                <option value="merge" className="text-slate-900">
                  دمج مع الحالي
                </option>
              </select>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold bg-[#C99B3B] hover:bg-[#D9AE4E] text-[#0E2A47] rounded-xl shadow-xs cursor-pointer whitespace-nowrap"
              >
                <Upload className="w-4 h-4" aria-hidden="true" />
                <span>استيراد من ملف Excel / CSV</span>
              </button>
            </>
          )}
          <button
            type="button"
            onClick={handleExportBackup}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold bg-white/15 hover:bg-white/25 text-white border border-white/20 rounded-xl cursor-pointer whitespace-nowrap"
          >
            <Download className="w-4 h-4" aria-hidden="true" />
            <span>تصدير نسخة احتياطية</span>
          </button>
        </div>
      </div>

      {/* Sub-tabs & Real-Time Search Bar */}
      <div className="bg-white dark:bg-slate-900 border border-amber-200/70 dark:border-slate-800 rounded-2xl p-4 shadow-xs space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1 p-1 bg-amber-50 dark:bg-slate-800 border border-amber-200/70 dark:border-slate-700 rounded-xl">
            <button
              type="button"
              onClick={() => setSubTab('members')}
              className={`px-3.5 py-1.5 text-xs font-bold rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                subTab === 'members'
                  ? 'bg-[#0E2A47] text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              قاعدة البيانات ({scopedMembers.length})
            </button>
            <button
              type="button"
              onClick={() => setSubTab('logs')}
              className={`px-3.5 py-1.5 text-xs font-bold rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                subTab === 'logs'
                  ? 'bg-[#0E2A47] text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              سجل الحركات الكامل ({scopedAttendanceRecords.length})
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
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

            {subTab === 'members' && canAdd && (
              <button
                type="button"
                onClick={openAddModal}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-xl shadow-xs cursor-pointer whitespace-nowrap"
              >
                <Plus className="w-4 h-4" aria-hidden="true" />
                <span>إضافة مخدوم</span>
              </button>
            )}
          </div>
        </div>

        {/* Dedicated Real-Time Search Bar (Name or Phone Number) */}
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative flex-1 min-w-[240px]">
            <Search
              className="w-4 h-4 text-[#1E3A8A] dark:text-amber-300 absolute top-1/2 -translate-y-1/2 start-3.5 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="بحث فوري بالاسم أو رقم التليفون..."
              aria-label="بحث فوري بالاسم أو رقم التليفون"
              className="w-full ps-10 pe-10 py-2.5 text-sm bg-[#FCF9F2] dark:bg-slate-950 border border-amber-300/80 dark:border-slate-700 rounded-xl text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#1E3A8A] focus:border-[#1E3A8A]"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                aria-label="مسح البحث"
                className="absolute top-1/2 -translate-y-1/2 end-3 p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            )}
          </div>

          {subTab === 'members' && (search.trim() !== '' || (isAdmin && genderFilter !== 'all')) && (
            <p className="text-xs font-semibold text-slate-600 dark:text-slate-300 tabular-nums whitespace-nowrap">
              النتائج: <span className="font-mono font-bold text-[#0E2A47] dark:text-amber-300">{filteredMembers.length}</span>{' '}
              من <span className="font-mono">{scopedMembers.length}</span>
            </p>
          )}
        </div>
      </div>

      {/* Data Tables */}
      {subTab === 'members' ? (
        <div className="bg-white dark:bg-slate-900 border border-amber-200/70 dark:border-slate-800 rounded-2xl shadow-sm overflow-hidden">
          <div className="px-4 py-2.5 bg-amber-50/50 dark:bg-slate-950/60 border-b border-amber-200/50 dark:border-slate-800 flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400">
            <FileSpreadsheet className="w-4 h-4 text-[#C99B3B] shrink-0" aria-hidden="true" />
            <span>
              يقرأ الاستيراد ورقة «قاعدة البيانات» تلقائياً (الاسم، رقم التليفون، النوع، تاريخ
              الميلاد) مع تجاهل عمود الخادم المسؤول بالكامل.
            </span>
          </div>

          {scopedMembers.length === 0 ? (
            <div className="p-10 text-center space-y-4">
              <div className="mx-auto w-12 h-12 rounded-2xl bg-amber-50 dark:bg-slate-800 text-[#C99B3B] flex items-center justify-center">
                <FileSpreadsheet className="w-6 h-6" aria-hidden="true" />
              </div>
              <div className="space-y-1 max-w-md mx-auto">
                <p className="text-base font-bold text-[#0E2A47] dark:text-slate-100">
                  قاعدة البيانات فارغة حالياً
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                  {isAdmin
                    ? 'قم باستيراد ملف Excel (.xlsx / .xls) أو CSV الخاص بالأسرة من ورقة «قاعدة البيانات» لإضافة جميع المخدومين فوراً، أو أضف مخدوماً يدوياً.'
                    : 'لا يوجد مخدومون مسجلون في قطاعك حالياً.'}
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-2">
                {isAdmin && (
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-bold bg-[#C99B3B] hover:bg-[#D9AE4E] text-[#0E2A47] rounded-xl shadow-xs cursor-pointer"
                  >
                    <Upload className="w-4 h-4" aria-hidden="true" />
                    <span>استيراد من ملف Excel / CSV</span>
                  </button>
                )}
                {canAdd && (
                  <button
                    type="button"
                    onClick={openAddModal}
                    className="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-bold bg-[#0E2A47] hover:bg-[#1E3A8A] text-white rounded-xl cursor-pointer"
                  >
                    <Plus className="w-4 h-4" aria-hidden="true" />
                    <span>إضافة مخدوم يدوياً</span>
                  </button>
                )}
              </div>
            </div>
          ) : filteredMembers.length === 0 ? (
            <div className="p-10 text-center space-y-2">
              <p className="text-sm font-bold text-[#0E2A47] dark:text-slate-100">
                لا توجد نتائج مطابقة للبحث «{search}»
              </p>
              <button
                type="button"
                onClick={() => {
                  setSearch('');
                  setGenderFilter('all');
                }}
                className="text-xs font-semibold text-indigo-700 dark:text-amber-300 hover:underline cursor-pointer"
              >
                عرض جميع المخدومين
              </button>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm border-collapse">
                <thead>
                  <tr className="bg-amber-50/70 dark:bg-slate-950/70 border-b border-amber-200/60 dark:border-slate-800 text-xs font-bold text-[#0E2A47] dark:text-amber-200">
                    <th className="py-3 px-4 text-start">الاسم</th>
                    <th className="py-3 px-4 text-start">النوع / القطاع</th>
                    <th className="py-3 px-4 text-start w-[224px] whitespace-nowrap">رقم التليفون</th>
                    <th className="py-3 px-4 text-start hidden md:table-cell">تاريخ الميلاد</th>
                    <th className="py-3 px-4 text-start hidden lg:table-cell">المرحلة / الكلية</th>
                    {(canEdit || isAdmin) && <th className="py-3 px-4 text-end">إدارة</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {membersSlice.visibleItems.map((m) => (
                    <tr key={m.id} className="hover:bg-amber-50/30 dark:hover:bg-slate-800/40">
                      <td className="py-3 px-4 font-bold text-[#0E2A47] dark:text-slate-100">
                        {m.fullName}
                      </td>
                      <td className="py-3 px-4 text-xs font-semibold">
                        <span
                          className={
                            m.gender === 'male'
                              ? 'text-indigo-700 dark:text-indigo-300'
                              : 'text-rose-700 dark:text-rose-300'
                          }
                        >
                          {m.gender === 'male' ? 'ذكر (شباب)' : 'أنثى (شابات)'}
                        </span>
                      </td>
                      <td className="py-3 px-4 w-[224px] whitespace-nowrap">
                        <PhoneCell phone={m.phone} memberName={m.fullName} />
                      </td>
                      <td className="py-3 px-4 font-mono tabular-nums text-xs hidden md:table-cell">
                        {m.birthDate || '—'}
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-600 dark:text-slate-400 hidden lg:table-cell">
                        {m.stage || '—'}
                      </td>
                      {(canEdit || isAdmin) && (
                        <td className="py-3 px-4">
                          <div className="flex items-center justify-end gap-1.5">
                            {canEdit && (
                              <button
                                type="button"
                                onClick={() => openEditModal(m)}
                                aria-label={`تعديل ${m.fullName}`}
                                className="p-1.5 text-slate-500 hover:text-[#0E2A47] dark:hover:text-white rounded-lg hover:bg-amber-50 dark:hover:bg-slate-800 cursor-pointer"
                              >
                                <Pencil className="w-4 h-4" aria-hidden="true" />
                              </button>
                            )}
                            {isAdmin && (
                              <button
                                type="button"
                                onClick={() =>
                                  setDeleteTarget({ type: 'member', id: m.id, label: m.fullName })
                                }
                                aria-label={`حذف ${m.fullName}`}
                                className="p-1.5 text-slate-400 hover:text-red-700 rounded-lg hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer"
                              >
                                <Trash2 className="w-4 h-4" aria-hidden="true" />
                              </button>
                            )}
                          </div>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
              {membersSlice.hasMore && (
                <div
                  ref={membersSlice.sentinelRef}
                  className="px-4 py-3.5 border-t border-slate-100 dark:border-slate-800 bg-amber-50/40 dark:bg-slate-950/60 flex flex-wrap items-center justify-between gap-2 text-xs"
                >
                  <span className="text-slate-600 dark:text-slate-400">
                    عرض{' '}
                    <strong className="font-mono text-[#0E2A47] dark:text-amber-300">
                      {membersSlice.visibleCount}
                    </strong>{' '}
                    من{' '}
                    <strong className="font-mono text-[#0E2A47] dark:text-amber-300">
                      {membersSlice.totalCount}
                    </strong>{' '}
                    مخدوم
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={membersSlice.showMore}
                      className="px-3.5 py-1.5 font-bold rounded-lg bg-[#0E2A47] hover:bg-[#1E3A8A] text-white transition-colors cursor-pointer"
                    >
                      عرض المزيد
                    </button>
                    <button
                      type="button"
                      onClick={membersSlice.showAll}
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
        <div className="bg-white dark:bg-slate-900 border border-amber-200/70 dark:border-slate-800 rounded-2xl shadow-sm overflow-hidden">
          {filteredLogs.length === 0 ? (
            <div className="p-10 text-center text-sm text-slate-500">
              لا توجد سجلات حضور مطابقة للبحث.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm border-collapse">
                <thead>
                  <tr className="bg-amber-50/70 dark:bg-slate-950/70 border-b border-amber-200/60 dark:border-slate-800 text-xs font-bold text-[#0E2A47] dark:text-amber-200">
                    <th className="py-3 px-4 text-start">المخدوم</th>
                    <th className="py-3 px-4 text-start">التاريخ (مصر)</th>
                    <th className="py-3 px-4 text-start">وقت التسجيل</th>
                    <th className="py-3 px-4 text-start">بواسطة</th>
                    {isAdmin && <th className="py-3 px-4 text-end">حذف</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {logsSlice.visibleItems.map((rec) => {
                    const m = memberMap.get(rec.memberId);
                    return (
                      <tr key={rec.id} className="hover:bg-amber-50/30 dark:hover:bg-slate-800/40">
                        <td className="py-3 px-4 font-bold text-[#0E2A47] dark:text-slate-100">
                          {m?.fullName}
                        </td>
                        <td className="py-3 px-4 font-mono tabular-nums text-xs">{rec.dateUTC}</td>
                        <td className="py-3 px-4 font-mono tabular-nums text-xs text-emerald-700 dark:text-emerald-400">
                          {formatTimeWithSecondsFromUTC(rec.timestampUTC)}
                        </td>
                        <td className="py-3 px-4 text-xs text-slate-600 dark:text-slate-400">
                          {rec.recordedByName}
                        </td>
                        {isAdmin && (
                          <td className="py-3 px-4 text-end">
                            <button
                              type="button"
                              onClick={() =>
                                setDeleteTarget({
                                  type: 'log',
                                  id: rec.id,
                                  label: `${m?.fullName ?? ''} (${rec.dateUTC})`,
                                })
                              }
                              aria-label={`حذف سجل حضور ${m?.fullName ?? ''}`}
                              className="p-1.5 text-slate-400 hover:text-red-700 rounded-lg hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer"
                            >
                              <Trash2 className="w-4 h-4" aria-hidden="true" />
                            </button>
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              {logsSlice.hasMore && (
                <div
                  ref={logsSlice.sentinelRef}
                  className="px-4 py-3.5 border-t border-slate-100 dark:border-slate-800 bg-amber-50/40 dark:bg-slate-950/60 flex flex-wrap items-center justify-between gap-2 text-xs"
                >
                  <span className="text-slate-600 dark:text-slate-400">
                    عرض{' '}
                    <strong className="font-mono text-[#0E2A47] dark:text-amber-300">
                      {logsSlice.visibleCount}
                    </strong>{' '}
                    من{' '}
                    <strong className="font-mono text-[#0E2A47] dark:text-amber-300">
                      {logsSlice.totalCount}
                    </strong>{' '}
                    حركة
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={logsSlice.showMore}
                      className="px-3.5 py-1.5 font-bold rounded-lg bg-[#0E2A47] hover:bg-[#1E3A8A] text-white transition-colors cursor-pointer"
                    >
                      عرض المزيد
                    </button>
                    <button
                      type="button"
                      onClick={logsSlice.showAll}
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
      )}

      {/* Add/Edit Member Modal (shared validation & zero-duplicate enforcement) */}
      <MemberFormModal
        open={memberModalOpen}
        editingMember={editingMember}
        lockGender={isAdmin ? undefined : currentUser?.gender}
        showStage={true}
        onClose={() => setMemberModalOpen(false)}
        onSubmit={handleSaveMember}
      />

      {/* Safe Delete Confirmation Modal */}
      {deleteTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/65"
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-confirm-title"
        >
          <div className="w-full max-w-sm bg-white dark:bg-slate-900 border border-red-200 dark:border-slate-700 rounded-2xl shadow-2xl p-6 space-y-4">
            <h3
              id="delete-confirm-title"
              className="text-base font-bold text-red-800 dark:text-red-300"
            >
              تأكيد الحذف الآمن
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              هل أنت متأكد من حذف <strong>{deleteTarget.label}</strong>؟ سيتم إعادة احتساب جميع
              الإحصائيات فوراً.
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
                  if (deleteTarget.type === 'member') deleteMember(deleteTarget.id);
                  else deleteAttendanceRecord(deleteTarget.id);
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
