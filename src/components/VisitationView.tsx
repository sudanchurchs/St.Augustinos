import React, { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import {
  Calendar,
  CheckCircle2,
  ChevronDown,
  Clock,
  MessageSquareText,
  Phone,
  RefreshCw,
  Search,
  Send,
  ShieldCheck,
  Trash2,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { useProgressiveSlice } from '../hooks/useProgressiveSlice';
import type { Gender, UserAccount } from '../types/app';
import {
  buildAttendanceSummaryMap,
  buildWhatsAppUrl,
  filterServantsForCombobox,
  formatTimeFromUTC,
  getApprovedUsers,
  getVisibleMembersForUser,
  matchesMemberSearch,
  normalizeArabic,
  sortMembersUnvisitedFirst,
} from '../utils/augustineLogic';
import { WhatsAppIcon } from './WhatsAppIcon';

export const VisitationView: React.FC = () => {
  const {
    currentUser,
    users,
    members,
    attendanceRecords,
    visitationMode,
    setVisitationMode,
    specialAssignments,
    toggleGeneralVisit,
    createSpecialAssignment,
    toggleSpecialMemberVisit,
    deleteSpecialAssignment,
    startNewVisitationCycle,
    submitConfidentialNote,
    pushToast,
  } = useApp();

  // General mode filters
  const [search, setSearch] = useState('');
  const deferredSearch = useDeferredValue(search);
  const [statusFilter, setStatusFilter] = useState<'all' | 'unvisited' | 'visited'>('all');
  const [adminGenderFilter, setAdminGenderFilter] = useState<'all' | Gender>('all');

  // Special assignment creation state (Admin only)
  const [servantNameInput, setServantNameInput] = useState('');
  const [selectedServantId, setSelectedServantId] = useState<string | undefined>(undefined);
  const [servantDropdownOpen, setServantDropdownOpen] = useState(false);
  const [showAllServantsInDropdown, setShowAllServantsInDropdown] = useState(false);
  const servantComboboxRef = useRef<HTMLDivElement | null>(null);
  const [specialGender, setSpecialGender] = useState<Gender>('male');
  const [countInput, setCountInput] = useState('5');
  const [durationInput, setDurationInput] = useState('7');
  const [customDurationDays, setCustomDurationDays] = useState('10');
  const [useManualPick, setUseManualPick] = useState(false);
  const [manualSelectedIds, setManualSelectedIds] = useState<string[]>([]);
  const [manualSearch, setManualSearch] = useState('');
  const deferredManualSearch = useDeferredValue(manualSearch);

  // Reset cycle modal
  const [confirmResetCycle, setConfirmResetCycle] = useState(false);

  // Notes (collapsible per member, cleared on submit)
  const [openNoteMemberId, setOpenNoteMemberId] = useState<string | null>(null);
  const [noteDrafts, setNoteDrafts] = useState<Record<string, string>>({});
  const [sentConfirmations, setSentConfirmations] = useState<Record<string, boolean>>({});

  // Close servant combobox dropdown on outside click or Escape
  useEffect(() => {
    if (!servantDropdownOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (
        servantComboboxRef.current &&
        !servantComboboxRef.current.contains(e.target as Node)
      ) {
        setServantDropdownOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setServantDropdownOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [servantDropdownOpen]);

  const approvedRegisteredServants = useMemo(() => getApprovedUsers(users), [users]);

  const comboboxServantOptions = useMemo(
    () =>
      filterServantsForCombobox(
        users,
        showAllServantsInDropdown ? '' : servantNameInput
      ),
    [users, servantNameInput, showAllServantsInDropdown]
  );

  const isAdmin = currentUser?.role === 'admin';

  // Single O(R) pass for last-attendance lookup across all cards
  const attendanceSummaryMap = useMemo(
    () => buildAttendanceSummaryMap(attendanceRecords),
    [attendanceRecords]
  );

  const visibleMembers = useMemo(
    () => (currentUser ? getVisibleMembersForUser(members, currentUser, adminGenderFilter) : []),
    [members, currentUser, adminGenderFilter]
  );

  // Always keep unvisited members at the top and drop visited members automatically to the bottom
  const generalFilteredMembers = useMemo(() => {
    const filtered = visibleMembers.filter((m) => {
      if (statusFilter === 'unvisited' && m.isVisited) return false;
      if (statusFilter === 'visited' && !m.isVisited) return false;
      return matchesMemberSearch(m, deferredSearch);
    });
    return sortMembersUnvisitedFirst(filtered);
  }, [visibleMembers, statusFilter, deferredSearch]);

  const generalSlice = useProgressiveSlice(generalFilteredMembers, {
    initialCount: 40,
    step: 40,
    resetKey: `${statusFilter}|${adminGenderFilter}|${deferredSearch}`,
  });

  const unvisitedCount = useMemo(
    () => visibleMembers.filter((m) => !m.isVisited).length,
    [visibleMembers]
  );
  const visitedCount = visibleMembers.length - unvisitedCount;

  // Special assignments visible to current user (Admins see all; Servants ONLY see their own)
  const visibleSpecialAssignments = useMemo(() => {
    if (!currentUser) return [];
    if (isAdmin) return specialAssignments;
    const normCurrent = normalizeArabic(currentUser.fullName);
    return specialAssignments.filter(
      (a) =>
        a.servantId === currentUser.id ||
        normalizeArabic(a.servantName) === normCurrent
    );
  }, [specialAssignments, isAdmin, currentUser]);

  // Manual pick pool for Special Assignment
  const manualEligibleMembers = useMemo(() => {
    return members.filter(
      (m) =>
        m.gender === specialGender &&
        !m.isVisited &&
        matchesMemberSearch(m, deferredManualSearch)
    );
  }, [members, specialGender, deferredManualSearch]);

  if (!currentUser) return null;

  const handleServantNameChange = (val: string) => {
    setServantNameInput(val);
    setShowAllServantsInDropdown(false);
    setServantDropdownOpen(true);
    const matched = approvedRegisteredServants.find(
      (s) => normalizeArabic(s.fullName) === normalizeArabic(val)
    );
    if (matched) {
      setSelectedServantId(matched.id);
      setSpecialGender(matched.gender);
      setManualSelectedIds([]);
    } else {
      setSelectedServantId(undefined);
    }
  };

  const handleSelectServantOption = (srv: UserAccount) => {
    setServantNameInput(srv.fullName);
    setSelectedServantId(srv.id);
    setSpecialGender(srv.gender);
    setManualSelectedIds([]);
    setServantDropdownOpen(false);
    setShowAllServantsInDropdown(false);
  };

  const handleToggleServantDropdownArrow = () => {
    if (servantDropdownOpen) {
      setServantDropdownOpen(false);
      setShowAllServantsInDropdown(false);
    } else {
      setShowAllServantsInDropdown(true);
      setServantDropdownOpen(true);
    }
  };

  const handleCreateSpecialSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = servantNameInput.trim();
    if (!cleanName) {
      pushToast('يرجى إدخال اسم الخادم المكلف أولاً', 'warning');
      return;
    }

    const effectiveDuration =
      durationInput === 'custom'
        ? Math.max(1, Number(customDurationDays) || 7)
        : Math.max(1, Number(durationInput) || 7);

    const matchedServant =
      approvedRegisteredServants.find((s) => s.id === selectedServantId) ||
      approvedRegisteredServants.find(
        (s) => normalizeArabic(s.fullName) === normalizeArabic(cleanName)
      );

    const effectiveCount = useManualPick
      ? manualSelectedIds.length
      : Math.max(1, Number(countInput) || 1);

    if (useManualPick && manualSelectedIds.length === 0) {
      pushToast('يرجى تحديد مخدوم واحد على الأقل للتكليف اليدوي', 'warning');
      return;
    }

    const createdCount = createSpecialAssignment({
      servantName: cleanName,
      servantId: matchedServant?.id,
      gender: specialGender,
      count: effectiveCount,
      durationDays: effectiveDuration,
      manualMemberIds: useManualPick ? manualSelectedIds : undefined,
    });

    if (createdCount > 0) {
      setServantNameInput('');
      setSelectedServantId(undefined);
      setServantDropdownOpen(false);
      setShowAllServantsInDropdown(false);
      setCountInput('5');
      setManualSelectedIds([]);
      setUseManualPick(false);
    }
  };

  const handleSubmitVisitationNote = (memberId: string) => {
    const text = (noteDrafts[memberId] || '').trim();
    if (!text) return;
    const ok = submitConfidentialNote(memberId, 'visitation', text);
    if (ok) {
      setNoteDrafts((prev) => ({ ...prev, [memberId]: '' }));
      setSentConfirmations((prev) => ({ ...prev, [memberId]: true }));
      setOpenNoteMemberId(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <section className="bg-gradient-to-l from-[#0E2A47] via-[#173D6E] to-[#1E3A8A] text-white rounded-2xl p-5 sm:p-6 shadow-md flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="p-2.5 rounded-xl bg-white/10 border border-white/15 shrink-0">
            <ShieldCheck className="w-6 h-6 text-[#F2D17B]" aria-hidden="true" />
          </div>
          <div>
            <h2 className="text-xl sm:text-2xl font-bold">
              {visitationMode === 'general'
                ? 'الافتقاد والمتابعة — النظام العام'
                : 'الافتقاد والمتابعة — الافتقاد الخاص'}
            </h2>
            <p className="text-xs sm:text-sm text-blue-100/90 mt-1">
              {visitationMode === 'general'
                ? 'قائمة المخدومين مرتبة تلقائياً: غير المفتقدين في الأعلى، وعند إتمام الافتقاد ينتقل الاسم للأسفل'
                : 'متابعة التكليفات الخاصة المحددة بفترة زمنية مع التحديث اللحظي لمربعات التصحيح'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3 text-xs tabular-nums">
          {visitationMode === 'general' && (
            <>
              <div className="px-3.5 py-2 rounded-xl bg-white/10 border border-white/15">
                <span className="text-blue-200">لم يتم افتقادهم: </span>
                <strong className="font-mono text-[#F2D17B] text-sm">{unvisitedCount}</strong>
              </div>
              <div className="px-3.5 py-2 rounded-xl bg-emerald-500/20 border border-emerald-300/30">
                <span className="text-emerald-100">تم افتقادهم: </span>
                <strong className="font-mono text-white text-sm">{visitedCount}</strong>
              </div>
            </>
          )}
          {isAdmin && (
            <button
              type="button"
              onClick={() => setConfirmResetCycle(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold text-[#0E2A47] bg-[#F2D17B] hover:bg-[#F5D37D] rounded-xl transition-colors cursor-pointer whitespace-nowrap shadow-xs"
            >
              <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
              <span>بدء دورة جديدة</span>
            </button>
          )}
        </div>
      </section>

      {/* ADMIN-ONLY Mode Switcher (Hidden completely from Servants) */}
      {isAdmin && (
        <div className="bg-white dark:bg-slate-900 border border-amber-200/70 dark:border-slate-800 rounded-2xl p-4 shadow-sm space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-bold text-[#0E2A47] dark:text-amber-200">
              تحديد نظام الافتقاد المفعل للموقع والخدام (للمسؤولين فقط):
            </span>
            <span className="text-slate-500 dark:text-slate-400">
              سيظهر للخدام النظام الذي تختاره هنا فقط
            </span>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => setVisitationMode('general')}
              className={`py-3 px-4 rounded-xl font-bold text-sm transition-colors flex items-center justify-center gap-2 cursor-pointer ${
                visitationMode === 'general'
                  ? 'bg-teal-700 text-white shadow-md'
                  : 'bg-[#FCF9F2] dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-amber-200/60 dark:border-slate-700 hover:bg-teal-50 dark:hover:bg-slate-700'
              }`}
            >
              <UserCheck className="w-5 h-5 shrink-0" aria-hidden="true" />
              <span>النظام العام</span>
            </button>

            <button
              type="button"
              onClick={() => setVisitationMode('special')}
              className={`py-3 px-4 rounded-xl font-bold text-sm transition-colors flex items-center justify-center gap-2 cursor-pointer ${
                visitationMode === 'special'
                  ? 'bg-indigo-700 text-white shadow-md'
                  : 'bg-[#FCF9F2] dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-amber-200/60 dark:border-slate-700 hover:bg-indigo-50 dark:hover:bg-slate-700'
              }`}
            >
              <Calendar className="w-5 h-5 shrink-0" aria-hidden="true" />
              <span>الافتقاد الخاص ({specialAssignments.length})</span>
            </button>
          </div>
        </div>
      )}

      {/* ==================== MODE 1: GENERAL VISITATION ==================== */}
      {visitationMode === 'general' && (
        <div className="space-y-4">
          <div className="bg-teal-50 dark:bg-teal-950/40 border-s-4 border-teal-600 p-4 rounded-2xl shadow-xs">
            <p className="font-bold text-teal-900 dark:text-teal-200 text-sm">
              النظام العام للافتقاد مفعل
            </p>
            <p className="text-xs text-teal-700 dark:text-teal-300/90 mt-1">
              يظهر في الأعلى المخدومون الذين لم يتم افتقادهم بعد، وعند تفعيل مربع التصحيح ينتقل اسم المخدوم تلقائياً إلى أسفل القائمة ويُسجل فوراً في سجل حركة الافتقاد اللحظي.
            </p>
          </div>

          {/* Search & Filter Bar */}
          <div className="bg-white dark:bg-slate-900 border border-amber-200/70 dark:border-slate-800 rounded-2xl p-4 shadow-xs flex flex-wrap items-center justify-between gap-3">
            <div className="relative min-w-[220px] flex-1 max-w-md">
              <Search
                className="w-4 h-4 text-slate-400 absolute top-1/2 -translate-y-1/2 start-3 pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="بحث فوري بالاسم أو رقم الهاتف..."
                aria-label="بحث في النظام العام للافتقاد"
                className="w-full ps-9 pe-3 py-2 text-xs bg-[#FCF9F2]/70 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-1 p-1 bg-amber-50 dark:bg-slate-800 border border-amber-200/70 dark:border-slate-700 rounded-xl">
                {(
                  [
                    ['all', `الكل (${visibleMembers.length})`],
                    ['unvisited', `لم يتم افتقادهم (${unvisitedCount})`],
                    ['visited', `تم افتقادهم (${visitedCount})`],
                  ] as const
                ).map(([val, label]) => (
                  <button
                    key={val}
                    type="button"
                    onClick={() => setStatusFilter(val)}
                    className={`px-3 py-1 text-xs font-bold rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                      statusFilter === val
                        ? 'bg-[#0E2A47] text-white shadow-xs'
                        : 'text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {label}
                  </button>
                ))}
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
                      onClick={() => setAdminGenderFilter(val)}
                      className={`px-2.5 py-1 text-xs font-bold rounded-lg cursor-pointer ${
                        adminGenderFilter === val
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

          {/* General Members Cards Grid (Unvisited at top, Visited at bottom) */}
          {generalFilteredMembers.length === 0 ? (
            <div className="bg-white dark:bg-slate-900 border border-amber-200/70 dark:border-slate-800 rounded-2xl p-10 text-center text-sm text-slate-500 dark:text-slate-400">
              لا يوجد مخدومون مطابقون لخيارات البحث والفلترة الحالية.
            </div>
          ) : (
            <div className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {generalSlice.visibleItems.map((member) => {
                  const lastDateUTC = attendanceSummaryMap.get(member.id)?.lastDateUTC ?? null;
                  const hasValidPhone = Boolean(member.phone && member.phone !== '—');
                  const noteOpen = openNoteMemberId === member.id;
                  const draft = noteDrafts[member.id] || '';
                  const wasSent = sentConfirmations[member.id];
                  const pastoralMsg = `سلام ونعمة يا ${member.fullName.split(' ')[0]}، وحشتنا جداً في أسرة القديس أغسطينوس! بنطمن عليك ونتمنى نشوفك في الاجتماع القادم.`;

                  return (
                    <article
                      key={member.id}
                      data-member-visited={member.isVisited ? 'true' : 'false'}
                      className={`bg-white dark:bg-slate-900 p-4 sm:p-5 rounded-2xl shadow-sm border transition-colors flex flex-col justify-between gap-3 ${
                        member.isVisited
                          ? 'border-emerald-400/90 dark:border-emerald-700 bg-emerald-50/25 dark:bg-emerald-950/15 opacity-90'
                          : 'border-amber-200/70 dark:border-slate-800'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <h3 className="font-bold text-base text-[#0E2A47] dark:text-slate-100">
                              {member.fullName}
                            </h3>
                            <span
                              className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                                member.gender === 'male'
                                  ? 'bg-indigo-100 text-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-300'
                                  : 'bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300'
                              }`}
                            >
                              {member.gender === 'male' ? 'شباب' : 'شابات'}
                            </span>
                          </div>
                          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                            هاتف:{' '}
                            <span className="font-mono tabular-nums font-semibold text-slate-700 dark:text-slate-300">
                              {member.phone}
                            </span>
                            {' · '}
                            آخر حضور:{' '}
                            <span className="font-mono tabular-nums">
                              {lastDateUTC || 'لم يسجل بعد'}
                            </span>
                          </p>
                        {(member.stage || member.birthDate) && (
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                            {member.stage && <span>{member.stage}</span>}
                            {member.stage && member.birthDate && <span> · </span>}
                            {member.birthDate && (
                              <span>
                                الميلاد: <span className="font-mono">{member.birthDate}</span>
                              </span>
                            )}
                          </p>
                        )}
                      </div>

                      <label
                        className={`flex items-center gap-2 px-3 py-2 rounded-xl cursor-pointer transition-colors shrink-0 border ${
                          member.isVisited
                            ? 'bg-emerald-600 text-white border-emerald-600 shadow-xs'
                            : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:bg-slate-200 dark:hover:bg-slate-700'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={member.isVisited}
                          onChange={() => toggleGeneralVisit(member.id)}
                          aria-label={`حالة افتقاد ${member.fullName}`}
                          className="w-4 h-4 rounded accent-emerald-600 cursor-pointer"
                        />
                        <span className="text-xs font-bold whitespace-nowrap">
                          {member.isVisited ? 'تم الافتقاد' : 'مربع التصحيح'}
                        </span>
                      </label>
                    </div>

                    {/* Confirmation Bar when visited */}
                    {member.isVisited && (
                      <div className="bg-emerald-100/90 dark:bg-emerald-950/60 text-emerald-900 dark:text-emerald-200 px-3 py-2 rounded-xl text-xs flex items-center gap-2 border border-emerald-200 dark:border-emerald-800">
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" aria-hidden="true" />
                        <span>
                          تم الافتقاد بواسطة الخادم:{' '}
                          <strong>{member.visitedByServantName || 'خادم الأسرة'}</strong>
                          {member.visitedAtUTC && (
                            <>
                              {' '}
                              (
                              <span className="font-mono tabular-nums">
                                {member.visitedAtUTC.split('T')[0]}{' '}
                                {formatTimeFromUTC(member.visitedAtUTC)}
                              </span>
                              )
                            </>
                          )}
                        </span>
                      </div>
                    )}

                    {/* Actions Row: Call, Official WhatsApp, Notes Button */}
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                      <div className="flex items-center gap-1.5">
                        {hasValidPhone ? (
                          <>
                            <a
                              href={`tel:${member.phone}`}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-bold rounded-lg bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100 transition-colors"
                            >
                              <Phone className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>اتصال</span>
                            </a>
                            <a
                              href={buildWhatsAppUrl(member.phone, pastoralMsg)}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-bold rounded-lg bg-[#25D366]/15 dark:bg-[#25D366]/20 text-[#128C7E] dark:text-[#4ADE80] hover:bg-[#25D366]/25 transition-colors"
                            >
                              <WhatsAppIcon className="w-3.5 h-3.5 shrink-0" />
                              <span>واتساب</span>
                            </a>
                          </>
                        ) : (
                          <span className="text-[11px] text-slate-400">لا يوجد رقم هاتف</span>
                        )}
                      </div>

                      <button
                        type="button"
                        onClick={() => setOpenNoteMemberId(noteOpen ? null : member.id)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-bold rounded-lg bg-amber-50 dark:bg-slate-800 text-[#0E2A47] dark:text-amber-300 border border-amber-200/80 dark:border-slate-700 hover:bg-amber-100 cursor-pointer"
                      >
                        <MessageSquareText className="w-3.5 h-3.5 text-[#C99B3B]" aria-hidden="true" />
                        <span>ملاحظات</span>
                      </button>
                    </div>

                    {wasSent && !noteOpen && (
                      <p role="status" className="text-[11px] font-bold text-emerald-700 dark:text-emerald-400">
                        تم إرسال الملاحظة للمسؤولين بنجاح ✓
                      </p>
                    )}

                    {noteOpen && (
                      <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-2">
                        <div className="flex items-center gap-2">
                          <input
                            type="text"
                            value={draft}
                            onChange={(e) =>
                              setNoteDrafts((prev) => ({ ...prev, [member.id]: e.target.value }))
                            }
                            placeholder="اكتب الملاحظة للمسؤولين..."
                            aria-label={`ملاحظة لـ ${member.fullName}`}
                            className="flex-1 px-3 py-2 text-xs bg-[#FCF9F2]/70 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl"
                          />
                          <button
                            type="button"
                            disabled={!draft.trim()}
                            onClick={() => handleSubmitVisitationNote(member.id)}
                            className="inline-flex items-center gap-1 px-3 py-2 bg-[#0E2A47] hover:bg-[#1E3A8A] text-white text-xs font-bold rounded-xl disabled:opacity-40 cursor-pointer whitespace-nowrap"
                          >
                            <Send className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>إرسال</span>
                          </button>
                        </div>
                      </div>
                    )}
                  </article>
                );
              })}
              </div>
              {generalSlice.hasMore && (
                <div
                  ref={generalSlice.sentinelRef}
                  className="bg-white dark:bg-slate-900 border border-amber-200/70 dark:border-slate-800 rounded-2xl px-4 py-3.5 flex flex-wrap items-center justify-between gap-2 text-xs shadow-xs"
                >
                  <span className="text-slate-600 dark:text-slate-400">
                    عرض{' '}
                    <strong className="font-mono text-[#0E2A47] dark:text-amber-300">
                      {generalSlice.visibleCount}
                    </strong>{' '}
                    من{' '}
                    <strong className="font-mono text-[#0E2A47] dark:text-amber-300">
                      {generalSlice.totalCount}
                    </strong>{' '}
                    مخدوم
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={generalSlice.showMore}
                      className="px-3.5 py-1.5 font-bold rounded-lg bg-[#0E2A47] hover:bg-[#1E3A8A] text-white transition-colors cursor-pointer"
                    >
                      عرض المزيد
                    </button>
                    <button
                      type="button"
                      onClick={generalSlice.showAll}
                      className="px-3 py-1.5 font-bold rounded-lg bg-amber-50 dark:bg-slate-800 text-[#0E2A47] dark:text-slate-200 border border-amber-200/80 dark:border-slate-700 hover:bg-amber-100 dark:hover:bg-slate-700 transition-colors cursor-pointer"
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

      {/* ==================== MODE 2: SPECIAL VISITATION ==================== */}
      {visitationMode === 'special' && (
        <div className="space-y-6">
          {/* Admin Special Assignment Generator Form */}
          {isAdmin && (
            <form
              onSubmit={handleCreateSpecialSubmit}
              className="bg-indigo-50/80 dark:bg-slate-900 p-5 rounded-2xl border border-indigo-200 dark:border-indigo-900/70 space-y-4 shadow-sm"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-bold text-indigo-950 dark:text-indigo-200 text-sm flex items-center gap-2">
                  <Calendar className="w-4 h-4 text-indigo-600 dark:text-indigo-400" aria-hidden="true" />
                  <span>إنشاء تكليف افتقاد خاص جديد</span>
                </h3>
                <label className="inline-flex items-center gap-2 text-xs font-bold text-indigo-900 dark:text-indigo-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={useManualPick}
                    onChange={(e) => {
                      setUseManualPick(e.target.checked);
                      setManualSelectedIds([]);
                    }}
                    className="rounded border-indigo-300 text-indigo-600"
                  />
                  <span>اختيار المخدومين يدوياً</span>
                </label>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <div ref={servantComboboxRef} className="relative">
                  <label
                    htmlFor="special-servant-name"
                    className="block text-xs font-bold text-indigo-950 dark:text-slate-300 mb-1"
                  >
                    اسم الخادم المكلف
                  </label>
                  <div className="relative">
                    <input
                      id="special-servant-name"
                      type="text"
                      role="combobox"
                      aria-expanded={servantDropdownOpen}
                      aria-controls="special-servant-listbox"
                      aria-autocomplete="list"
                      autoComplete="off"
                      placeholder="اكتب اسم الخادم أو اضغط السهم..."
                      value={servantNameInput}
                      onFocus={() => {
                        setShowAllServantsInDropdown(false);
                        setServantDropdownOpen(true);
                      }}
                      onChange={(e) => handleServantNameChange(e.target.value)}
                      required
                      className="w-full ps-3 pe-10 py-2 rounded-xl border border-indigo-200 dark:border-slate-700 text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 shadow-2xs focus:outline-none focus:ring-2 focus:ring-indigo-600"
                    />
                    <button
                      type="button"
                      onClick={handleToggleServantDropdownArrow}
                      aria-label="عرض قائمة الخدام المسجلين"
                      aria-expanded={servantDropdownOpen}
                      className="absolute top-1/2 -translate-y-1/2 end-1.5 p-1.5 rounded-lg text-indigo-700 dark:text-indigo-300 hover:bg-indigo-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                    >
                      <ChevronDown
                        className={`w-4 h-4 transition-transform ${
                          servantDropdownOpen ? 'rotate-180' : ''
                        }`}
                        aria-hidden="true"
                      />
                    </button>
                  </div>

                  {servantDropdownOpen && (
                    <div
                      id="special-servant-listbox"
                      role="listbox"
                      aria-label="قائمة الخدام المسجلين"
                      className="absolute z-40 mt-1.5 w-full max-h-60 overflow-y-auto rounded-xl bg-white dark:bg-slate-900 border border-indigo-200 dark:border-slate-700 shadow-xl py-1"
                    >
                      {comboboxServantOptions.length === 0 ? (
                        <p className="px-3 py-2.5 text-xs text-slate-500 dark:text-slate-400 text-center">
                          لا يوجد خادم مطابق في قائمة الخدام المسجلين
                        </p>
                      ) : (
                        comboboxServantOptions.map((srv) => {
                          const isSelected = selectedServantId === srv.id;
                          return (
                            <button
                              key={srv.id}
                              type="button"
                              role="option"
                              aria-selected={isSelected}
                              onClick={() => handleSelectServantOption(srv)}
                              className={`w-full text-start px-3 py-2 text-xs flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                                isSelected
                                  ? 'bg-indigo-100 dark:bg-indigo-950/70 text-indigo-950 dark:text-indigo-100 font-bold'
                                  : 'text-slate-800 dark:text-slate-200 hover:bg-indigo-50 dark:hover:bg-slate-800'
                              }`}
                            >
                              <span className="truncate font-semibold">{srv.fullName}</span>
                              <span
                                className={`shrink-0 px-1.5 py-0.5 rounded text-[10px] font-bold ${
                                  srv.role === 'admin'
                                    ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                                    : srv.gender === 'male'
                                    ? 'bg-indigo-100 text-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-300'
                                    : 'bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300'
                                }`}
                              >
                                {srv.role === 'admin'
                                  ? 'مسؤول'
                                  : srv.gender === 'male'
                                  ? 'خادم'
                                  : 'خادمة'}
                              </span>
                            </button>
                          );
                        })
                      )}
                    </div>
                  )}
                </div>

                <div>
                  <label
                    htmlFor="special-gender"
                    className="block text-xs font-bold text-indigo-950 dark:text-slate-300 mb-1"
                  >
                    القطاع المستهدف
                  </label>
                  <select
                    id="special-gender"
                    value={specialGender}
                    onChange={(e) => {
                      setSpecialGender(e.target.value as Gender);
                      setManualSelectedIds([]);
                    }}
                    className="w-full px-3 py-2 rounded-xl border border-indigo-200 dark:border-slate-700 text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 shadow-2xs"
                  >
                    <option value="male">شباب (ذكور)</option>
                    <option value="female">شابات (إناث)</option>
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="special-count"
                    className="block text-xs font-bold text-indigo-950 dark:text-slate-300 mb-1"
                  >
                    عدد المخدومين
                  </label>
                  <input
                    id="special-count"
                    type="number"
                    placeholder="عدد المخدومين..."
                    value={useManualPick ? String(manualSelectedIds.length) : countInput}
                    disabled={useManualPick}
                    onChange={(e) => setCountInput(e.target.value)}
                    required={!useManualPick}
                    min={1}
                    max={50}
                    className="w-full px-3 py-2 rounded-xl border border-indigo-200 dark:border-slate-700 text-sm font-mono bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 shadow-2xs disabled:opacity-60"
                  />
                </div>

                <div>
                  <label
                    htmlFor="special-duration"
                    className="block text-xs font-bold text-indigo-950 dark:text-slate-300 mb-1"
                  >
                    مدة التكليف
                  </label>
                  <div className="flex items-center gap-2">
                    <select
                      id="special-duration"
                      value={durationInput}
                      onChange={(e) => setDurationInput(e.target.value)}
                      className="flex-1 px-3 py-2 rounded-xl border border-indigo-200 dark:border-slate-700 text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 font-medium shadow-2xs"
                    >
                      <option value="7">مدة 7 أيام</option>
                      <option value="14">مدة 14 يوم</option>
                      <option value="30">مدة 30 يوم</option>
                      <option value="custom">مدة مخصصة...</option>
                    </select>
                    {durationInput === 'custom' && (
                      <input
                        type="number"
                        min={1}
                        aria-label="عدد أيام التكليف المخصصة"
                        value={customDurationDays}
                        onChange={(e) => setCustomDurationDays(e.target.value)}
                        className="w-20 px-2.5 py-2 rounded-xl border border-indigo-200 dark:border-slate-700 text-sm font-mono text-center bg-white dark:bg-slate-950"
                      />
                    )}
                  </div>
                </div>
              </div>

              {/* Optional Manual Picker */}
              {useManualPick && (
                <div className="bg-white dark:bg-slate-950 p-3.5 rounded-xl border border-indigo-200/80 dark:border-slate-800 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-bold text-indigo-950 dark:text-indigo-200 flex items-center gap-1.5">
                      <Users className="w-3.5 h-3.5" aria-hidden="true" />
                      اختر المخدومين ({manualSelectedIds.length} محدد من {manualEligibleMembers.length}):
                    </span>
                    <input
                      type="search"
                      value={manualSearch}
                      onChange={(e) => setManualSearch(e.target.value)}
                      placeholder="تصفية الأسماء..."
                      className="px-3 py-1 text-xs bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg"
                    />
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 max-h-44 overflow-y-auto p-1">
                    {manualEligibleMembers.map((m) => {
                      const checked = manualSelectedIds.includes(m.id);
                      return (
                        <label
                          key={m.id}
                          className={`flex items-center gap-2 px-3 py-2 rounded-xl border text-xs font-semibold cursor-pointer transition-colors ${
                            checked
                              ? 'bg-indigo-50 dark:bg-indigo-950/60 border-indigo-600 text-indigo-950 dark:text-indigo-200'
                              : 'bg-[#FCF9F2]/50 dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() =>
                              setManualSelectedIds((prev) =>
                                prev.includes(m.id)
                                  ? prev.filter((id) => id !== m.id)
                                  : [...prev, m.id]
                              )
                            }
                          />
                          <span className="truncate">{m.fullName}</span>
                        </label>
                      );
                    })}
                  </div>
                </div>
              )}

              <button
                type="submit"
                className="w-full py-2.5 bg-indigo-700 hover:bg-indigo-800 text-white rounded-xl font-bold text-sm transition-colors shadow cursor-pointer"
              >
                توليد التكليف بالسيستم
              </button>
            </form>
          )}

          {/* Special Assignments List */}
          {visibleSpecialAssignments.length === 0 ? (
            <div className="bg-white dark:bg-slate-900 border border-indigo-100 dark:border-slate-800 rounded-2xl p-10 text-center space-y-2 shadow-sm">
              <p className="text-base font-bold text-[#0E2A47] dark:text-slate-100">
                {isAdmin
                  ? 'لا توجد تكليفات افتقاد خاص نشطة حالياً'
                  : 'لا يوجد لديك أي تكليف افتقاد خاص حالياً'}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {isAdmin
                  ? 'استخدم النموذج أعلاه لتوليد تكليف افتقاد خاص لأي خادم مع متابعة لحظية لنسبة الإنجاز.'
                  : 'عندما يقوم مسؤول الأسرة بتكليفك بمجموعة من المخدومين ستظهر تفاصيل التكليف والفترة هنا مباشرة.'}
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              {visibleSpecialAssignments.map((assignment) => {
                const doneCount = assignment.members.filter((m) => m.isVisited).length;
                const progressPercent =
                  assignment.assignedCount > 0
                    ? Math.round((doneCount / assignment.assignedCount) * 100)
                    : 0;

                return (
                  <article
                    key={assignment.id}
                    className="bg-white dark:bg-slate-900 p-5 rounded-2xl shadow-sm border border-indigo-200/80 dark:border-slate-800 space-y-4"
                  >
                    <div className="border-b border-slate-100 dark:border-slate-800 pb-3 flex justify-between items-start flex-wrap gap-3">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <h4 className="font-bold text-indigo-950 dark:text-indigo-200 text-base">
                            الخادم المكلف: {assignment.servantName}
                          </h4>
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                              assignment.gender === 'male'
                                ? 'bg-indigo-100 text-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-300'
                                : 'bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300'
                            }`}
                          >
                            {assignment.gender === 'male' ? 'شباب' : 'شابات'}
                          </span>
                        </div>
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 flex items-center gap-1.5">
                          <Clock className="w-3.5 h-3.5 text-indigo-500 shrink-0" aria-hidden="true" />
                          <span>
                            مكلف بافتقادهم لمدة{' '}
                            <strong className="font-mono">{assignment.durationDays}</strong> أيام (بدءاً من{' '}
                            <span className="font-mono">{assignment.startDate}</span>)
                          </span>
                        </p>
                      </div>

                      <div className="flex items-center gap-2">
                        <div className="text-center bg-indigo-50 dark:bg-indigo-950/60 px-3.5 py-1.5 rounded-xl border border-indigo-200 dark:border-indigo-800">
                          <span className="text-[11px] text-indigo-900 dark:text-indigo-200 block font-bold">
                            اكتمل <span className="font-mono">{doneCount}</span> من{' '}
                            <span className="font-mono">{assignment.assignedCount}</span>
                          </span>
                          <span className="text-lg font-extrabold font-mono tabular-nums text-indigo-700 dark:text-indigo-300">
                            {progressPercent}%
                          </span>
                        </div>

                        {isAdmin && (
                          <button
                            type="button"
                            onClick={() => deleteSpecialAssignment(assignment.id)}
                            aria-label={`حذف تكليف ${assignment.servantName}`}
                            className="p-2 rounded-xl text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" aria-hidden="true" />
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Progress Bar */}
                    <div className="w-full bg-slate-200 dark:bg-slate-800 rounded-full h-2 overflow-hidden">
                      <div
                        className="bg-gradient-to-l from-emerald-500 to-indigo-600 h-2 rounded-full transition-all duration-300"
                        style={{ width: `${progressPercent}%` }}
                      />
                    </div>

                    {/* Assigned Members */}
                    <div className="space-y-2.5">
                      <p className="text-xs font-bold text-slate-600 dark:text-slate-400">
                        المخدومون المخصصون في هذا التكليف:
                      </p>
                      {assignment.members.map((item, idx) => {
                        const hasValidPhone = Boolean(item.phone && item.phone !== '—');
                        const msg = `سلام ونعمة يا ${item.memberName.split(' ')[0]}، وحشتنا في أسرة القديس أغسطينوس! بنطمن عليك ونتمنى نشوفك قريب.`;
                        const noteKey = `${assignment.id}::${item.memberId}`;
                        const noteOpen = openNoteMemberId === noteKey;
                        const draft = noteDrafts[item.memberId] || '';
                        const wasSent = sentConfirmations[item.memberId];

                        return (
                          <div
                            key={item.memberId}
                            className={`p-3 rounded-xl border transition-all space-y-2 ${
                              item.isVisited
                                ? 'bg-emerald-50/80 dark:bg-emerald-950/30 border-emerald-300 dark:border-emerald-800'
                                : 'bg-slate-50/80 dark:bg-slate-950 border-slate-200 dark:border-slate-800'
                            }`}
                          >
                            <div className="flex justify-between items-center flex-wrap gap-3">
                              <div className="min-w-0">
                                <span className="text-sm font-bold text-[#0E2A47] dark:text-slate-100 block">
                                  <span className="font-mono text-slate-400">{idx + 1}.</span>{' '}
                                  {item.memberName}
                                </span>
                                <span className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                                  {item.phone}
                                </span>
                                {item.isVisited && (
                                  <span className="text-[11px] text-emerald-700 dark:text-emerald-400 font-bold block mt-0.5">
                                    تم الافتقاد بواسطة: {item.visitedBy || assignment.servantName}
                                    {item.visitTimestampUTC && (
                                      <>
                                        {' '}
                                        (
                                        <span className="font-mono tabular-nums">
                                          {item.visitTimestampUTC.split('T')[0]}{' '}
                                          {formatTimeFromUTC(item.visitTimestampUTC)}
                                        </span>
                                        )
                                      </>
                                    )}
                                  </span>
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
                                      href={buildWhatsAppUrl(item.phone, msg)}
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

                                <button
                                  type="button"
                                  onClick={() => setOpenNoteMemberId(noteOpen ? null : noteKey)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-bold rounded-lg bg-amber-50 dark:bg-slate-800 text-[#0E2A47] dark:text-amber-300 border border-amber-200/80 dark:border-slate-700 hover:bg-amber-100 cursor-pointer"
                                >
                                  <MessageSquareText className="w-3.5 h-3.5 text-[#C99B3B]" aria-hidden="true" />
                                  <span>ملاحظات</span>
                                </button>

                                <label
                                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer whitespace-nowrap border ${
                                    item.isVisited
                                      ? 'bg-emerald-600 text-white border-emerald-600 shadow-xs'
                                      : 'bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-300 dark:border-slate-700 hover:bg-slate-300 dark:hover:bg-slate-700'
                                  }`}
                                >
                                  <input
                                    type="checkbox"
                                    checked={item.isVisited}
                                    onChange={() =>
                                      toggleSpecialMemberVisit(assignment.id, item.memberId)
                                    }
                                    aria-label={`مربع التصحيح ${item.memberName}`}
                                    className="w-3.5 h-3.5 rounded accent-emerald-600 cursor-pointer"
                                  />
                                  <span>{item.isVisited ? 'تم الافتقاد ✓' : 'مربع التصحيح'}</span>
                                </label>
                              </div>
                            </div>

                            {wasSent && !noteOpen && (
                              <p role="status" className="text-[11px] font-bold text-emerald-700 dark:text-emerald-400">
                                تم إرسال الملاحظة للمسؤولين بنجاح ✓
                              </p>
                            )}

                            {noteOpen && (
                              <div className="pt-2 border-t border-slate-200/70 dark:border-slate-800 flex items-center gap-2">
                                <input
                                  type="text"
                                  value={draft}
                                  onChange={(e) =>
                                    setNoteDrafts((prev) => ({
                                      ...prev,
                                      [item.memberId]: e.target.value,
                                    }))
                                  }
                                  placeholder="اكتب الملاحظة للمسؤولين..."
                                  aria-label={`ملاحظة لـ ${item.memberName}`}
                                  className="flex-1 px-3 py-1.5 text-xs bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl"
                                />
                                <button
                                  type="button"
                                  disabled={!draft.trim()}
                                  onClick={() => handleSubmitVisitationNote(item.memberId)}
                                  className="inline-flex items-center gap-1 px-3 py-1.5 bg-[#0E2A47] hover:bg-[#1E3A8A] text-white text-xs font-bold rounded-xl disabled:opacity-40 cursor-pointer whitespace-nowrap"
                                >
                                  <Send className="w-3.5 h-3.5" aria-hidden="true" />
                                  <span>إرسال</span>
                                </button>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Confirm Reset Cycle Modal */}
      {confirmResetCycle && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/65"
          role="dialog"
          aria-modal="true"
          aria-label="تأكيد بدء دورة افتقاد جديدة"
        >
          <div className="bg-white dark:bg-slate-900 border border-amber-200 dark:border-slate-700 rounded-2xl max-w-md w-full p-6 shadow-2xl space-y-4">
            <div className="flex items-start justify-between gap-3">
              <h3 className="text-base font-bold text-[#0E2A47] dark:text-slate-100">
                بدء دورة افتقاد جديدة؟
              </h3>
              <button
                type="button"
                onClick={() => setConfirmResetCycle(false)}
                aria-label="إغلاق"
                className="p-1 text-slate-400 hover:text-slate-600 rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              سيؤدي هذا الإجراء إلى إعادة تعيين حالة الافتقاد لجميع المخدومين إلى «لم يتم الافتقاد» ومسح التكليفات الخاصة الحالية لبدء دورة افتقاد جديدة. سجل الحضور والملاحظات وسجل حركة الافتقاد ستبقى محفوظة بالكامل.
            </p>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setConfirmResetCycle(false)}
                className="px-4 py-2 text-xs font-bold rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 cursor-pointer"
              >
                إلغاء
              </button>
              <button
                type="button"
                onClick={() => {
                  startNewVisitationCycle();
                  setConfirmResetCycle(false);
                }}
                className="px-4 py-2 text-xs font-bold rounded-xl bg-[#0E2A47] hover:bg-[#1E3A8A] text-white cursor-pointer"
              >
                نعم، ابدأ دورة جديدة
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
