import React, { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  Calendar,
  CheckCircle2,
  ChevronDown,
  ChevronsDownUp,
  ChevronsUpDown,
  CircleDashed,
  Clock,
  Eye,
  EyeOff,
  Infinity as InfinityIcon,
  MessageSquareText,
  Phone,
  Pin,
  PinOff,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  ShieldCheck,
  Trash2,
  UserCheck,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { useProgressiveSlice } from '../hooks/useProgressiveSlice';
import type {
  Gender,
  SpecialAssignmentSector,
  SpecialDurationUnit,
  UserAccount,
} from '../types/app';
import {
  buildAttendanceSummaryMap,
  buildPinnedServantByMemberMap,
  buildWhatsAppUrl,
  convertSpecialDurationToDays,
  doesMemberMatchSector,
  doesSpecialAssignmentBelongToUser,
  filterManualSelectableMembers,
  filterServantsForCombobox,
  formatSpecialDurationLabel,
  formatSpecialSectorLabel,
  formatTimeFromUTC,
  getApprovedUsers,
  getLatestAttendanceDate,
  getMemberAttendanceStatusBadge,
  getRandomEligiblePoolStats,
  getVisibleMembersForUser,
  isSpecialMemberPinned,
  matchesArabicSearch,
  matchesMemberSearch,
  normalizeArabic,
  normalizeHolidayDateSet,
  prioritizeUserSpecialAssignments,
  sortMembersUnvisitedFirst,
  SPECIAL_DURATION_UNIT_LABELS,
} from '../utils/augustineLogic';
import { WhatsAppIcon } from './WhatsAppIcon';

const getAttendanceStatusBadgeClasses = (
  status: 'present_recent' | 'absent' | 'never_attended',
  effectiveDays: number | null
): string => {
  if (status === 'present_recent') {
    return 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800';
  }
  if (status === 'never_attended') {
    return 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300 border-slate-200 dark:border-slate-700';
  }
  if ((effectiveDays ?? 0) >= 28) {
    return 'bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300 border-rose-200 dark:border-rose-800';
  }
  if ((effectiveDays ?? 0) >= 14) {
    return 'bg-orange-100 text-orange-900 dark:bg-orange-950/60 dark:text-orange-300 border-orange-200 dark:border-orange-800';
  }
  return 'bg-amber-100 text-amber-900 dark:bg-amber-950/60 dark:text-amber-300 border-amber-200 dark:border-amber-800';
};

type SpecialCardProgressStatus = 'not_started' | 'in_progress' | 'completed';
type SpecialCardStatusFilter = 'all' | SpecialCardProgressStatus;

const SPECIAL_STATUS_META: Record<
  SpecialCardProgressStatus,
  {
    label: string;
    textClass: string;
    barClass: string;
    cardBorderClass: string;
    headerHoverClass: string;
  }
> = {
  completed: {
    label: 'مكتمل',
    textClass: 'text-emerald-700 dark:text-emerald-400',
    barClass: 'bg-emerald-500 dark:bg-emerald-400',
    cardBorderClass: 'border-emerald-200/80 dark:border-emerald-900/70',
    headerHoverClass: 'hover:bg-emerald-50/40 dark:hover:bg-emerald-950/20',
  },
  in_progress: {
    label: 'جاري التنفيذ',
    textClass: 'text-amber-700 dark:text-amber-400',
    barClass: 'bg-amber-500 dark:bg-amber-400',
    cardBorderClass: 'border-amber-200/80 dark:border-amber-900/60',
    headerHoverClass: 'hover:bg-amber-50/40 dark:hover:bg-amber-950/20',
  },
  not_started: {
    label: 'لم يبدأ',
    textClass: 'text-slate-500 dark:text-slate-400',
    barClass: 'bg-slate-400 dark:bg-slate-600',
    cardBorderClass: 'border-slate-200/90 dark:border-slate-800',
    headerHoverClass: 'hover:bg-slate-50/70 dark:hover:bg-slate-800/40',
  },
};

function computeSpecialCardStatus(visited: number, total: number): SpecialCardProgressStatus {
  if (total > 0 && visited >= total) return 'completed';
  if (visited > 0) return 'in_progress';
  return 'not_started';
}

export const VisitationView: React.FC = () => {
  const {
    todayUTC,
    currentUser,
    users,
    members,
    attendanceRecords,
    holidayDates,
    visitationMode,
    setVisitationMode,
    specialAssignments,
    toggleGeneralVisit,
    createSpecialAssignment,
    appendMembersToSpecialAssignment,
    removeMemberFromSpecialAssignmentById,
    toggleSpecialAssignmentPinned,
    toggleSpecialMemberPinned,
    transferSpecialAssignmentMember,
    updateSpecialAssignmentDuration,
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
  const [specialGender, setSpecialGender] = useState<SpecialAssignmentSector>('male');
  const [countInput, setCountInput] = useState('5');
  const [durationInput, setDurationInput] = useState<'open' | '7' | '14' | '30' | 'custom'>('7');
  const [customDurationAmount, setCustomDurationAmount] = useState('2');
  const [customDurationUnit, setCustomDurationUnit] = useState<SpecialDurationUnit>('week');
  const [pinAssignment, setPinAssignment] = useState(false);
  const [useManualPick, setUseManualPick] = useState(false);
  const [showPinnedInManual, setShowPinnedInManual] = useState(false);
  const [manualSelectedIds, setManualSelectedIds] = useState<string[]>([]);
  const [manualSearch, setManualSearch] = useState('');
  const deferredManualSearch = useDeferredValue(manualSearch);

  // Inline "Add more members" panel per assignment card (Admin only)
  const [addingAssignmentId, setAddingAssignmentId] = useState<string | null>(null);
  const [addMode, setAddMode] = useState<'manual' | 'random'>('manual');
  const [showPinnedInAddDrawer, setShowPinnedInAddDrawer] = useState(false);
  const [addSearch, setAddSearch] = useState('');
  const deferredAddSearch = useDeferredValue(addSearch);
  const [addSelectedIds, setAddSelectedIds] = useState<string[]>([]);
  const [addRandomCount, setAddRandomCount] = useState('3');

  // Inline "Edit duration" panel per assignment card (Admin only)
  const [editingDurationId, setEditingDurationId] = useState<string | null>(null);
  const [editDurationMode, setEditDurationMode] = useState<'open' | 'custom'>('open');
  const [editDurationAmount, setEditDurationAmount] = useState('1');
  const [editDurationUnit, setEditDurationUnit] = useState<SpecialDurationUnit>('week');

  // Inline "Transfer member to another servant" panel (Admin only)
  const [transferKey, setTransferKey] = useState<string | null>(null);
  const [transferTargetServantId, setTransferTargetServantId] = useState('');
  const [transferKeepPinned, setTransferKeepPinned] = useState(true);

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

  const memberByIdMap = useMemo(() => new Map(members.map((m) => [m.id, m])), [members]);

  const holidayDateSet = useMemo(() => normalizeHolidayDateSet(holidayDates), [holidayDates]);

  const latestAttendanceDate = useMemo(
    () => getLatestAttendanceDate(attendanceRecords) ?? todayUTC,
    [attendanceRecords, todayUTC]
  );

  const selectedFormAssignee = useMemo(() => {
    if (selectedServantId) {
      const byId = approvedRegisteredServants.find((s) => s.id === selectedServantId);
      if (byId) return byId;
    }
    const clean = servantNameInput.trim();
    if (!clean) return undefined;
    const norm = normalizeArabic(clean);
    return approvedRegisteredServants.find((s) => normalizeArabic(s.fullName) === norm);
  }, [approvedRegisteredServants, selectedServantId, servantNameInput]);

  const assigneeCanVisitAllSectors = selectedFormAssignee?.role === 'admin';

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

  // Special assignments accordion + search & status filter state
  const [expandedSpecialIds, setExpandedSpecialIds] = useState<Set<string>>(() => new Set());
  const [specialListSearch, setSpecialListSearch] = useState('');
  const deferredSpecialListSearch = useDeferredValue(specialListSearch);
  const [specialStatusFilter, setSpecialStatusFilter] = useState<SpecialCardStatusFilter>('all');

  // Special assignments visible to current user (Admins see all with their own FIRST; Servants ONLY see their own)
  const visibleSpecialAssignments = useMemo(() => {
    if (!currentUser) return [];
    if (isAdmin) {
      return prioritizeUserSpecialAssignments(specialAssignments, currentUser).ordered;
    }
    return specialAssignments.filter((a) => doesSpecialAssignmentBelongToUser(a, currentUser));
  }, [specialAssignments, isAdmin, currentUser]);

  const computedSpecialAssignments = useMemo(() => {
    const query = deferredSpecialListSearch.trim();
    return visibleSpecialAssignments.map((assignment) => {
      const doneCount = assignment.members.reduce((acc, m) => (m.isVisited ? acc + 1 : acc), 0);
      const totalCount =
        assignment.members.length > 0 ? assignment.members.length : assignment.assignedCount;
      const progressPercent =
        totalCount > 0 ? Math.round((doneCount / totalCount) * 100) : 0;
      const status = computeSpecialCardStatus(doneCount, totalCount);
      const isOwn = doesSpecialAssignmentBelongToUser(assignment, currentUser);
      const matchedMemberIds = new Set<string>();
      if (query) {
        for (const item of assignment.members) {
          if (matchesArabicSearch(item.memberName, query)) {
            matchedMemberIds.add(item.memberId);
          }
        }
      }
      return {
        assignment,
        doneCount,
        totalCount,
        progressPercent,
        status,
        isOwn,
        matchedMemberIds,
      };
    });
  }, [visibleSpecialAssignments, currentUser, deferredSpecialListSearch]);

  const specialStatusCounts = useMemo(() => {
    const counts = {
      all: computedSpecialAssignments.length,
      not_started: 0,
      in_progress: 0,
      completed: 0,
    };
    for (const item of computedSpecialAssignments) {
      counts[item.status] += 1;
    }
    return counts;
  }, [computedSpecialAssignments]);

  const filteredSpecialAssignments = useMemo(() => {
    const query = deferredSpecialListSearch.trim();
    return computedSpecialAssignments.filter((item) => {
      if (specialStatusFilter !== 'all' && item.status !== specialStatusFilter) {
        return false;
      }
      if (query) {
        const hitServant = matchesArabicSearch(item.assignment.servantName, query);
        const hitMember = item.matchedMemberIds.size > 0;
        if (!hitServant && !hitMember) return false;
      }
      return true;
    });
  }, [computedSpecialAssignments, specialStatusFilter, deferredSpecialListSearch]);

  const ownFilteredSpecialAssignments = useMemo(
    () => filteredSpecialAssignments.filter((item) => item.isOwn),
    [filteredSpecialAssignments]
  );

  const otherFilteredSpecialAssignments = useMemo(
    () => filteredSpecialAssignments.filter((item) => !item.isOwn),
    [filteredSpecialAssignments]
  );

  const allFilteredSpecialExpanded =
    filteredSpecialAssignments.length > 0 &&
    filteredSpecialAssignments.every((item) => expandedSpecialIds.has(item.assignment.id));

  const toggleSpecialCardExpanded = (assignmentId: string) => {
    setExpandedSpecialIds((prev) => {
      const next = new Set(prev);
      if (next.has(assignmentId)) {
        next.delete(assignmentId);
      } else {
        next.add(assignmentId);
      }
      return next;
    });
  };

  const handleToggleAllSpecialCards = () => {
    setExpandedSpecialIds((prev) => {
      const next = new Set(prev);
      if (allFilteredSpecialExpanded) {
        for (const item of filteredSpecialAssignments) {
          next.delete(item.assignment.id);
        }
      } else {
        for (const item of filteredSpecialAssignments) {
          next.add(item.assignment.id);
        }
      }
      return next;
    });
  };

  const pinnedServantByMemberMap = useMemo(
    () => buildPinnedServantByMemberMap(specialAssignments),
    [specialAssignments]
  );

  // Check if the currently typed/selected servant in the top form already has a pinned assignment
  const existingPinnedForFormServant = useMemo(() => {
    const clean = servantNameInput.trim();
    if (!clean) return null;
    const norm = normalizeArabic(clean);
    return (
      specialAssignments.find(
        (a) =>
          a.isPinned &&
          a.gender === specialGender &&
          ((selectedServantId && a.servantId === selectedServantId) ||
            normalizeArabic(a.servantName) === norm)
      ) ?? null
    );
  }, [specialAssignments, servantNameInput, selectedServantId, specialGender]);

  const randomPoolStats = useMemo(
    () =>
      getRandomEligiblePoolStats({
        members,
        existingSpecialAssignments: specialAssignments,
        gender: specialGender,
      }),
    [members, specialAssignments, specialGender]
  );

  // Manual pick pool for Special Assignment:
  // By default hides members pinned to any servant (still safely preserved with their servant),
  // with an explicit Show/Hide toggle button so the admin decides whether to view them.
  const manualPoolResult = useMemo(() => {
    const alreadyInTargetPinned =
      pinAssignment && existingPinnedForFormServant
        ? existingPinnedForFormServant.members.map((m) => m.memberId)
        : [];
    return filterManualSelectableMembers({
      members,
      existingSpecialAssignments: specialAssignments,
      gender: specialGender,
      includeVisited: pinAssignment,
      excludeMemberIds: alreadyInTargetPinned,
      searchQuery: deferredManualSearch,
      showPinned: showPinnedInManual,
    });
  }, [
    members,
    specialAssignments,
    specialGender,
    pinAssignment,
    existingPinnedForFormServant,
    deferredManualSearch,
    showPinnedInManual,
  ]);

  const manualEligibleMembers = manualPoolResult.eligibleMembers;

  // When pinned members are hidden, drop any pinned IDs from manual selection automatically
  useEffect(() => {
    if (showPinnedInManual) return;
    setManualSelectedIds((prev) => {
      const filtered = prev.filter((id) => !pinnedServantByMemberMap.has(id));
      return filtered.length === prev.length ? prev : filtered;
    });
  }, [showPinnedInManual, pinnedServantByMemberMap]);

  useEffect(() => {
    if (showPinnedInAddDrawer) return;
    setAddSelectedIds((prev) => {
      const filtered = prev.filter((id) => !pinnedServantByMemberMap.has(id));
      return filtered.length === prev.length ? prev : filtered;
    });
  }, [showPinnedInAddDrawer, pinnedServantByMemberMap]);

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
      setSpecialGender(matched.role === 'admin' ? 'all' : matched.gender);
      setManualSelectedIds([]);
    } else {
      setSelectedServantId(undefined);
      if (specialGender === 'all') setSpecialGender('male');
    }
  };

  const handleSelectServantOption = (srv: UserAccount) => {
    setServantNameInput(srv.fullName);
    setSelectedServantId(srv.id);
    setSpecialGender(srv.role === 'admin' ? 'all' : srv.gender);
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

    let isOpenEnded = false;
    let effectiveDuration = 7;
    let durationAmount: number | undefined;
    let durationUnit: SpecialDurationUnit | undefined;

    if (durationInput === 'open') {
      isOpenEnded = true;
      effectiveDuration = 0;
    } else if (durationInput === 'custom') {
      const parsedAmount = Math.max(1, Math.floor(Number(customDurationAmount) || 1));
      durationAmount = parsedAmount;
      durationUnit = customDurationUnit;
      effectiveDuration = convertSpecialDurationToDays(parsedAmount, customDurationUnit);
    } else if (durationInput === '7') {
      durationAmount = 1;
      durationUnit = 'week';
      effectiveDuration = 7;
    } else if (durationInput === '14') {
      durationAmount = 2;
      durationUnit = 'week';
      effectiveDuration = 14;
    } else if (durationInput === '30') {
      durationAmount = 1;
      durationUnit = 'month';
      effectiveDuration = 30;
    }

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
      isOpenEnded,
      durationAmount,
      durationUnit,
      isPinned: pinAssignment,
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
      setPinAssignment(false);
    }
  };

  const openEditDurationForCard = (assignment: (typeof specialAssignments)[number]) => {
    if (editingDurationId === assignment.id) {
      setEditingDurationId(null);
      return;
    }
    setAddingAssignmentId(null);
    setEditingDurationId(assignment.id);
    if (assignment.isOpenEnded || !assignment.durationDays || assignment.durationDays <= 0) {
      setEditDurationMode('open');
      setEditDurationAmount('1');
      setEditDurationUnit('week');
    } else {
      setEditDurationMode('custom');
      setEditDurationAmount(String(assignment.durationAmount ?? assignment.durationDays));
      setEditDurationUnit(assignment.durationUnit ?? 'day');
    }
  };

  const handleSaveCardDuration = (assignmentId: string) => {
    if (editDurationMode === 'open') {
      updateSpecialAssignmentDuration(assignmentId, {
        isOpenEnded: true,
        durationDays: 0,
      });
    } else {
      const amt = Math.max(1, Math.floor(Number(editDurationAmount) || 1));
      updateSpecialAssignmentDuration(assignmentId, {
        isOpenEnded: false,
        durationDays: convertSpecialDurationToDays(amt, editDurationUnit),
        durationAmount: amt,
        durationUnit: editDurationUnit,
      });
    }
    setEditingDurationId(null);
  };

  const openAddMembersForCard = (assignmentId: string) => {
    if (addingAssignmentId === assignmentId) {
      setAddingAssignmentId(null);
      return;
    }
    setEditingDurationId(null);
    setAddingAssignmentId(assignmentId);
    setAddMode('manual');
    setShowPinnedInAddDrawer(false);
    setAddSearch('');
    setAddSelectedIds([]);
    setAddRandomCount('3');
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
                          {pinnedServantByMemberMap.has(member.id) && (
                            <span
                              data-testid={`general-pinned-badge-${member.id}`}
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold bg-violet-100 text-violet-900 dark:bg-violet-950/70 dark:text-violet-200 border border-violet-200 dark:border-violet-800"
                            >
                              <Pin className="w-2.5 h-2.5 shrink-0" aria-hidden="true" />
                              <span>
                                مثبّت مع: {pinnedServantByMemberMap.get(member.id)?.servantName}
                              </span>
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                          هاتف:{' '}
                          <span dir="ltr" className="inline-block font-mono tabular-nums font-semibold text-slate-700 dark:text-slate-300">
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

                      {/* Actions Row strictly beneath member name: Call, Official WhatsApp, Notes, Visit Checkbox */}
                      <div
                        data-testid={`general-member-actions-${member.id}`}
                        className="flex flex-wrap items-center gap-1.5 sm:gap-2 pt-2.5 border-t border-slate-100 dark:border-slate-800"
                      >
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

                        <button
                          type="button"
                          onClick={() => setOpenNoteMemberId(noteOpen ? null : member.id)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-bold rounded-lg bg-amber-50 dark:bg-slate-800 text-[#0E2A47] dark:text-amber-300 border border-amber-200/80 dark:border-slate-700 hover:bg-amber-100 cursor-pointer"
                        >
                          <MessageSquareText className="w-3.5 h-3.5 text-[#C99B3B]" aria-hidden="true" />
                          <span>ملاحظات</span>
                        </button>

                        <label
                          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer transition-colors whitespace-nowrap border ${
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
                            className="w-3.5 h-3.5 rounded accent-emerald-600 cursor-pointer"
                          />
                          <span>{member.isVisited ? 'تم الافتقاد ✓' : 'مربع التصحيح'}</span>
                        </label>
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
                      setSpecialGender(e.target.value as SpecialAssignmentSector);
                      setManualSelectedIds([]);
                    }}
                    className="w-full px-3 py-2 rounded-xl border border-indigo-200 dark:border-slate-700 text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 shadow-2xs"
                  >
                    {assigneeCanVisitAllSectors && (
                      <option value="all">الكل (شباب وشابات معاً)</option>
                    )}
                    <option value="male">شباب (ذكور)</option>
                    <option value="female">شابات (إناث)</option>
                  </select>
                  {assigneeCanVisitAllSectors && (
                    <p
                      data-testid="admin-all-sector-hint"
                      className="text-[10px] font-bold text-amber-800 dark:text-amber-300 mt-1"
                    >
                      مسؤول: متاح افتقاد الشباب أو الشابات أو الاثنين معاً
                    </p>
                  )}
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
                  <select
                    id="special-duration"
                    value={durationInput}
                    onChange={(e) =>
                      setDurationInput(
                        e.target.value as 'open' | '7' | '14' | '30' | 'custom'
                      )
                    }
                    className="w-full px-3 py-2 rounded-xl border border-indigo-200 dark:border-slate-700 text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 font-medium shadow-2xs"
                  >
                    <option value="open">مدة مفتوحة (لا نهائية)</option>
                    <option value="7">أسبوع واحد (7 أيام)</option>
                    <option value="14">أسبوعان (14 يوم)</option>
                    <option value="30">شهر واحد (30 يوم)</option>
                    <option value="custom">مدة مخصصة (يوم / أسبوع / شهر)...</option>
                  </select>
                </div>
              </div>

              {/* Custom Duration Row: Amount + Day/Week/Month Unit */}
              {durationInput === 'custom' && (
                <div
                  data-testid="custom-duration-controls"
                  className="bg-white dark:bg-slate-950 p-3.5 rounded-xl border border-indigo-200/80 dark:border-slate-800 flex flex-wrap items-center gap-3"
                >
                  <label
                    htmlFor="special-custom-amount"
                    className="text-xs font-bold text-indigo-950 dark:text-indigo-200"
                  >
                    حدد المدة المخصصة:
                  </label>
                  <input
                    id="special-custom-amount"
                    type="number"
                    min={1}
                    aria-label="قيمة المدة المخصصة"
                    value={customDurationAmount}
                    onChange={(e) => setCustomDurationAmount(e.target.value)}
                    className="w-24 px-3 py-1.5 rounded-xl border border-indigo-200 dark:border-slate-700 text-sm font-mono font-bold text-center bg-[#FCF9F2] dark:bg-slate-900 text-[#0E2A47] dark:text-white"
                  />
                  <select
                    id="special-custom-unit"
                    aria-label="وحدة المدة المخصصة"
                    value={customDurationUnit}
                    onChange={(e) => setCustomDurationUnit(e.target.value as SpecialDurationUnit)}
                    className="px-3 py-1.5 rounded-xl border border-indigo-200 dark:border-slate-700 text-xs font-bold bg-[#FCF9F2] dark:bg-slate-900 text-[#0E2A47] dark:text-white"
                  >
                    {(Object.keys(SPECIAL_DURATION_UNIT_LABELS) as SpecialDurationUnit[]).map(
                      (unit) => (
                        <option key={unit} value={unit}>
                          {SPECIAL_DURATION_UNIT_LABELS[unit]}
                        </option>
                      )
                    )}
                  </select>
                  <span className="text-xs font-semibold text-indigo-700 dark:text-indigo-300">
                    (المعادل:{' '}
                    <strong className="font-mono">
                      {convertSpecialDurationToDays(
                        Number(customDurationAmount) || 1,
                        customDurationUnit
                      )}
                    </strong>{' '}
                    يوم)
                  </span>
                </div>
              )}

              {/* Pin Members to Servant Option */}
              <div className="bg-white/90 dark:bg-slate-950/80 p-3.5 rounded-xl border border-violet-200/90 dark:border-violet-900/60 space-y-2">
                <label className="flex items-start gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    data-testid="pin-assignment-checkbox"
                    checked={pinAssignment}
                    onChange={(e) => {
                      setPinAssignment(e.target.checked);
                      setManualSelectedIds([]);
                    }}
                    className="mt-0.5 w-4 h-4 rounded border-violet-300 accent-violet-700 cursor-pointer"
                  />
                  <div className="space-y-0.5">
                    <span className="text-xs font-bold text-violet-950 dark:text-violet-200 flex items-center gap-1.5">
                      <Pin className="w-3.5 h-3.5 text-violet-600 dark:text-violet-400 shrink-0" aria-hidden="true" />
                      <span>تثبيت هؤلاء المخدومين مع هذا الخادم بشكل دائم</span>
                    </span>
                    <p className="text-[11px] text-slate-600 dark:text-slate-400">
                      عند التثبيت يبقى المخدومون ثابتين مع هذا الخادم حتى عند بدء دورة افتقاد جديدة، ويمكنك لاحقاً إضافة مخدومين زيادة عليهم أو إزالة أي مخدوم من قائمته في أي وقت.
                    </p>
                  </div>
                </label>

                {pinAssignment && existingPinnedForFormServant && (
                  <p className="text-[11px] font-bold text-violet-800 dark:text-violet-300 bg-violet-50 dark:bg-violet-950/50 border border-violet-200 dark:border-violet-800 rounded-lg px-3 py-1.5">
                    يوجد بالفعل قائمة مثبتة للخادم «{existingPinnedForFormServant.servantName}» (
                    <span className="font-mono">{existingPinnedForFormServant.members.length}</span>{' '}
                    مخدوم) — سيتم إضافة المخدومين الجدد إليها مباشرة مع الحفاظ على المخدومين الحاليين.
                  </p>
                )}
              </div>

              {/* Live Auto-Generation Pool Status (Pinned & Assigned Exclusion Notice) */}
              {!useManualPick && (
                <div
                  data-testid="random-pool-stats-banner"
                  className="bg-white/90 dark:bg-slate-950/80 px-3.5 py-2.5 rounded-xl border border-indigo-200/80 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs"
                >
                  <span className="font-bold text-indigo-950 dark:text-indigo-200">
                    متاح للتوليد العشوائي (غير موزّعين وغير مثبتين):{' '}
                    <strong className="font-mono text-indigo-700 dark:text-indigo-300">
                      {randomPoolStats.eligibleCount}
                    </strong>{' '}
                    مخدوم
                  </span>
                  <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                    {randomPoolStats.pinnedExcludedCount > 0 && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-violet-100 dark:bg-violet-950/60 text-violet-900 dark:text-violet-200 font-bold">
                        <Pin className="w-3 h-3 shrink-0" aria-hidden="true" />
                        <span>
                          مستثنى تلقائياً: {randomPoolStats.pinnedExcludedCount} مثبّت مع خدام آخرين
                        </span>
                      </span>
                    )}
                    {randomPoolStats.assignedExcludedCount > 0 && (
                      <span className="inline-flex items-center px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-bold">
                        مستثنى: {randomPoolStats.assignedExcludedCount} موزّع حالياً
                      </span>
                    )}
                  </div>
                </div>
              )}

              {/* Optional Manual Picker */}
              {useManualPick && (
                <div
                  data-testid="manual-picker-panel"
                  className="bg-white dark:bg-slate-950 p-3.5 rounded-xl border border-indigo-200/80 dark:border-slate-800 space-y-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-bold text-indigo-950 dark:text-indigo-200 flex items-center gap-1.5">
                      <Users className="w-3.5 h-3.5" aria-hidden="true" />
                      اختر المخدومين ({manualSelectedIds.length} محدد من {manualEligibleMembers.length}):
                    </span>
                    <div className="flex flex-wrap items-center gap-2">
                      {manualPoolResult.totalPinnedInPoolCount > 0 && (
                        <button
                          type="button"
                          data-testid="toggle-show-pinned-manual"
                          aria-pressed={showPinnedInManual}
                          onClick={() => setShowPinnedInManual((prev) => !prev)}
                          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-bold border transition-colors cursor-pointer ${
                            showPinnedInManual
                              ? 'bg-violet-700 text-white border-violet-700 hover:bg-violet-800'
                              : 'bg-violet-50 dark:bg-violet-950/60 text-violet-900 dark:text-violet-200 border-violet-300 dark:border-violet-700 hover:bg-violet-100'
                          }`}
                        >
                          {showPinnedInManual ? (
                            <>
                              <EyeOff className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                              <span>
                                إخفاء المثبّتين ({manualPoolResult.totalPinnedInPoolCount})
                              </span>
                            </>
                          ) : (
                            <>
                              <Eye className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                              <span>
                                إظهار المثبّتين ({manualPoolResult.hiddenPinnedCount} مخفي)
                              </span>
                            </>
                          )}
                        </button>
                      )}
                      <input
                        type="search"
                        value={manualSearch}
                        onChange={(e) => setManualSearch(e.target.value)}
                        placeholder="تصفية الأسماء..."
                        className="px-3 py-1 text-xs bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg"
                      />
                    </div>
                  </div>
                  {!showPinnedInManual && manualPoolResult.hiddenPinnedCount > 0 && (
                    <p
                      data-testid="manual-hidden-pinned-notice"
                      className="text-[11px] font-semibold text-violet-800 dark:text-violet-300 bg-violet-50/80 dark:bg-violet-950/40 border border-violet-200/80 dark:border-violet-800 rounded-lg px-2.5 py-1.5 flex items-center gap-1.5"
                    >
                      <Pin className="w-3 h-3 shrink-0" aria-hidden="true" />
                      <span>
                        تم إخفاء{' '}
                        <strong className="font-mono">{manualPoolResult.hiddenPinnedCount}</strong>{' '}
                        مخدوم مثبّت مع خدام آخرين (محفوظون مع خدامهم ويظهرون هنا تلقائياً عند إلغاء التثبيت، أو اضغط «إظهار المثبّتين» لعرضهم).
                      </span>
                    </p>
                  )}
                  {manualEligibleMembers.length === 0 ? (
                    <p className="text-xs text-slate-500 dark:text-slate-400 text-center py-4">
                      {manualPoolResult.hiddenPinnedCount > 0
                        ? 'جميع المخدومين المتاحين في هذا القطاع مثبّتون حالياً مع خدام آخرين (اضغط «إظهار المثبّتين» أو ألغِ التثبيت من بطاقة الخادم ليظهروا هنا).'
                        : 'لا يوجد مخدومون مطابقون لخيارات البحث في هذا القطاع.'}
                    </p>
                  ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 max-h-52 overflow-y-auto p-1">
                    {manualEligibleMembers.map((m) => {
                      const checked = manualSelectedIds.includes(m.id);
                      const pinnedElsewhere = pinnedServantByMemberMap.get(m.id);
                      const attStatus = getMemberAttendanceStatusBadge(
                        m.id,
                        attendanceRecords,
                        latestAttendanceDate,
                        attendanceSummaryMap,
                        holidayDateSet
                      );
                      return (
                        <label
                          key={m.id}
                          className={`flex flex-col gap-1 px-3 py-2 rounded-xl border text-xs font-semibold cursor-pointer transition-colors ${
                            checked
                              ? 'bg-indigo-50 dark:bg-indigo-950/60 border-indigo-600 text-indigo-950 dark:text-indigo-200'
                              : 'bg-[#FCF9F2]/50 dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300'
                          }`}
                        >
                          <span className="flex items-center justify-between gap-2 min-w-0">
                            <span className="flex items-center gap-2 min-w-0">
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
                            </span>
                            {specialGender === 'all' && (
                              <span
                                className={`shrink-0 px-1.5 py-0.5 rounded text-[10px] font-bold ${
                                  m.gender === 'male'
                                    ? 'bg-indigo-100 text-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-300'
                                    : 'bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300'
                                }`}
                              >
                                {m.gender === 'male' ? 'شباب' : 'شابات'}
                              </span>
                            )}
                          </span>
                          <span className="flex flex-wrap items-center gap-1 ps-5">
                            <span
                              title={
                                attStatus.lastDateUTC
                                  ? `آخر حضور: ${attStatus.lastDateUTC}`
                                  : 'لم يسجل له حضور بعد'
                              }
                              className={`inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-bold border ${getAttendanceStatusBadgeClasses(
                                attStatus.status,
                                attStatus.effectiveDays
                              )}`}
                            >
                              {attStatus.label}
                            </span>
                            {pinnedElsewhere && (
                              <span className="shrink-0 px-1.5 py-0.5 rounded bg-violet-100 dark:bg-violet-950/60 text-violet-800 dark:text-violet-300 text-[10px] font-bold">
                                مثبّت: {pinnedElsewhere.servantName.split(' ')[0]} · سيُنقل
                              </span>
                            )}
                          </span>
                        </label>
                      );
                    })}
                  </div>
                  )}
                </div>
              )}

              <button
                type="submit"
                className={`w-full py-2.5 text-white rounded-xl font-bold text-sm transition-colors shadow cursor-pointer ${
                  pinAssignment
                    ? 'bg-violet-700 hover:bg-violet-800'
                    : 'bg-indigo-700 hover:bg-indigo-800'
                }`}
              >
                {pinAssignment
                  ? existingPinnedForFormServant
                    ? 'إضافة المخدومين إلى القائمة المثبتة للخادم'
                    : 'تثبيت المخدومين مع هذا الخادم بالسيستم'
                  : 'توليد التكليف بالسيستم'}
              </button>
            </form>
          )}

          {/* Special Assignments Toolbar (Search + Status Filter + Expand/Collapse All) */}
          {visibleSpecialAssignments.length > 0 && (
            <div className="bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 rounded-2xl p-5 shadow-sm space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="font-bold text-[#0E2A47] dark:text-slate-100 text-base">
                    {isAdmin ? 'متابعة تكليفات الخدام الخاصة' : 'تكليف الافتقاد الخاص بك'}
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 tabular-nums">
                    إجمالي التكليفات:{' '}
                    <strong className="font-mono text-[#0E2A47] dark:text-slate-200">
                      {specialStatusCounts.all}
                    </strong>{' '}
                    · مكتمل:{' '}
                    <strong className="font-mono text-emerald-700 dark:text-emerald-400">
                      {specialStatusCounts.completed}
                    </strong>{' '}
                    · جاري التنفيذ:{' '}
                    <strong className="font-mono text-amber-700 dark:text-amber-400">
                      {specialStatusCounts.in_progress}
                    </strong>{' '}
                    · لم يبدأ:{' '}
                    <strong className="font-mono text-slate-600 dark:text-slate-300">
                      {specialStatusCounts.not_started}
                    </strong>
                  </p>
                </div>

                {filteredSpecialAssignments.length > 0 && (
                  <button
                    type="button"
                    data-testid="visitation-toggle-all-assignments"
                    onClick={handleToggleAllSpecialCards}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold bg-slate-100 hover:bg-slate-200/80 dark:bg-slate-800 dark:hover:bg-slate-700 text-[#0E2A47] dark:text-slate-100 border border-slate-200 dark:border-slate-700 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                  >
                    {allFilteredSpecialExpanded ? (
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

              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pt-3 border-t border-slate-100 dark:border-slate-800">
                <div className="relative flex-1 max-w-md">
                  <Search
                    className="w-4 h-4 text-slate-400 absolute top-1/2 -translate-y-1/2 start-3 pointer-events-none"
                    aria-hidden="true"
                  />
                  <input
                    type="search"
                    value={specialListSearch}
                    onChange={(e) => setSpecialListSearch(e.target.value)}
                    placeholder="بحث باسم الخادم أو المخدوم..."
                    aria-label="بحث في التكليفات باسم الخادم أو المخدوم"
                    data-testid="visitation-assignments-search"
                    className="w-full ps-9 pe-3 py-2 text-xs sm:text-sm bg-[#FCF9F2]/70 dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 border border-slate-200 dark:border-slate-700 rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1E3A8A]"
                  />
                </div>

                <div
                  role="group"
                  aria-label="تصفية التكليفات حسب حالة الإنجاز"
                  className="flex flex-wrap items-center gap-1 p-1 bg-slate-100/90 dark:bg-slate-950 border border-slate-200/80 dark:border-slate-800 rounded-xl"
                >
                  {(
                    [
                      { id: 'all', label: 'الكل', count: specialStatusCounts.all },
                      {
                        id: 'not_started',
                        label: 'لم يبدأ',
                        count: specialStatusCounts.not_started,
                      },
                      {
                        id: 'in_progress',
                        label: 'جاري التنفيذ',
                        count: specialStatusCounts.in_progress,
                      },
                      {
                        id: 'completed',
                        label: 'مكتمل',
                        count: specialStatusCounts.completed,
                      },
                    ] as const
                  ).map((opt) => {
                    const isActive = specialStatusFilter === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        data-testid={`visitation-status-filter-${opt.id}`}
                        onClick={() => setSpecialStatusFilter(opt.id)}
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
            </div>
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
          ) : filteredSpecialAssignments.length === 0 ? (
            <div className="bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 rounded-2xl p-10 text-center space-y-3 shadow-sm">
              <p className="text-sm font-semibold text-slate-600 dark:text-slate-300">
                لا توجد تكليفات مطابقة لخيارات البحث أو الفلترة الحالية.
              </p>
              <button
                type="button"
                onClick={() => {
                  setSpecialListSearch('');
                  setSpecialStatusFilter('all');
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold bg-[#0E2A47] hover:bg-[#1E3A8A] text-white transition-colors cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                <span>إعادة ضبط الفلاتر</span>
              </button>
            </div>
          ) : (
            <div className="space-y-5" data-testid="visitation-accordion-list">
              {(() => {
                const renderSpecialAccordionCard = (
                  entry: (typeof filteredSpecialAssignments)[number]
                ) => {
                  const {
                    assignment,
                    doneCount,
                    totalCount,
                    progressPercent,
                    status,
                    isOwn,
                    matchedMemberIds,
                  } = entry;
                  const statusMeta = SPECIAL_STATUS_META[status];
                  const isOpenDuration =
                    Boolean(assignment.isOpenEnded) ||
                    !assignment.durationDays ||
                    assignment.durationDays <= 0;
                  const durationLabel = formatSpecialDurationLabel(assignment);
                  const isAddingHere = addingAssignmentId === assignment.id;
                  const isEditingDurationHere = editingDurationId === assignment.id;
                  const isExpanded =
                    expandedSpecialIds.has(assignment.id) || isAddingHere || isEditingDurationHere;
                  const hasListSearch = Boolean(deferredSpecialListSearch.trim());

                  const pinnedMembersCount = assignment.members.filter((m) =>
                    isSpecialMemberPinned(assignment, m)
                  ).length;
                  const allMembersPinned =
                    assignment.members.length > 0 &&
                    pinnedMembersCount === assignment.members.length;
                  const hasAnyPinned = pinnedMembersCount > 0;

                  const existingIdsInCard = new Set(assignment.members.map((m) => m.memberId));
                  const addPoolResult = isAddingHere
                    ? filterManualSelectableMembers({
                        members,
                        existingSpecialAssignments: specialAssignments,
                        gender: assignment.gender,
                        includeVisited: true,
                        excludeMemberIds: existingIdsInCard,
                        searchQuery: deferredAddSearch,
                        showPinned: showPinnedInAddDrawer,
                      })
                    : { eligibleMembers: [], hiddenPinnedCount: 0, totalPinnedInPoolCount: 0 };
                  const addableMembers = addPoolResult.eligibleMembers;

                  return (
                    <article
                      key={assignment.id}
                      data-testid={`special-assignment-card-${assignment.id}`}
                      data-pinned={hasAnyPinned ? 'true' : 'false'}
                      data-sector={assignment.gender}
                      data-own-assignment={isOwn ? 'true' : 'false'}
                      className={`bg-white dark:bg-slate-900 rounded-2xl shadow-xs border overflow-hidden transition-colors ${
                        isOwn
                          ? 'border-indigo-300/90 dark:border-indigo-700/80 ring-1 ring-indigo-200/60 dark:ring-indigo-900/50'
                          : hasAnyPinned
                          ? 'border-violet-300/90 dark:border-violet-800'
                          : statusMeta.cardBorderClass
                      }`}
                    >
                      {/* Compact Collapsible Accordion Header */}
                      <button
                        type="button"
                        aria-expanded={isExpanded}
                        aria-controls={`visitation-card-body-${assignment.id}`}
                        data-testid={`visitation-accordion-trigger-${assignment.id}`}
                        onClick={() => toggleSpecialCardExpanded(assignment.id)}
                        className={`w-full text-start px-5 py-4 flex flex-col md:flex-row md:items-center justify-between gap-4 transition-colors duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#1E3A8A] ${statusMeta.headerHoverClass}`}
                      >
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                            <h4 className="font-bold text-[#0E2A47] dark:text-slate-100 text-sm sm:text-base truncate">
                              {assignment.servantName}
                            </h4>
                            {isOwn && isAdmin && (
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
                            {hasAnyPinned && (
                              <span
                                data-testid="pinned-assignment-badge"
                                className="inline-flex items-center gap-1 text-xs font-semibold text-violet-700 dark:text-violet-300"
                              >
                                <span
                                  className="text-slate-300 dark:text-slate-700"
                                  aria-hidden="true"
                                >
                                  ·
                                </span>
                                <Pin className="w-3 h-3 shrink-0" aria-hidden="true" />
                                <span>
                                  {allMembersPinned
                                    ? 'مثبّت مع الخادم'
                                    : `مثبّت جزئياً (${pinnedMembersCount} من ${assignment.members.length})`}
                                </span>
                              </span>
                            )}
                          </div>

                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500 dark:text-slate-400">
                            <span>{formatSpecialSectorLabel(assignment.gender)}</span>
                            <span aria-hidden="true">·</span>
                            <span className="tabular-nums">
                              المكلف بهم:{' '}
                              <strong className="font-mono text-slate-700 dark:text-slate-200">
                                {totalCount}
                              </strong>{' '}
                              مخدوم
                            </span>
                            <span aria-hidden="true">·</span>
                            <span className="inline-flex items-center gap-1">
                              {isOpenDuration && (
                                <InfinityIcon
                                  className="w-3.5 h-3.5 text-violet-600 dark:text-violet-400 shrink-0"
                                  aria-hidden="true"
                                />
                              )}
                              <span>{durationLabel}</span>
                            </span>
                            <span aria-hidden="true">·</span>
                            <span dir="ltr" className="font-mono tabular-nums">
                              {assignment.startDate}
                            </span>
                            {hasListSearch && matchedMemberIds.size > 0 && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="font-bold text-indigo-700 dark:text-indigo-300 tabular-nums">
                                  مطابق في المخدومين ({matchedMemberIds.size})
                                </span>
                              </>
                            )}
                          </div>
                        </div>

                        <div className="flex items-center gap-4 shrink-0 md:w-72">
                          <div className="flex-1 space-y-1.5">
                            <div className="flex items-center justify-between text-xs tabular-nums">
                              <span className="font-mono font-bold text-[#0E2A47] dark:text-slate-100">
                                {doneCount}/{totalCount}
                              </span>
                              <span className={`font-mono font-bold ${statusMeta.textClass}`}>
                                {progressPercent}%
                              </span>
                            </div>
                            <div
                              className="w-full h-2 bg-slate-200/90 dark:bg-slate-800 rounded-full overflow-hidden"
                              role="progressbar"
                              aria-valuenow={progressPercent}
                              aria-valuemin={0}
                              aria-valuemax={100}
                              aria-label={`نسبة إنجاز ${assignment.servantName}`}
                            >
                              <div
                                className={`h-full rounded-full transition-[width] duration-200 ${statusMeta.barClass}`}
                                style={{ width: `${progressPercent}%` }}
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

                      {/* Expanded Body: Preserves ALL existing admin buttons, drawers, and member actions */}
                      {isExpanded && (
                        <div
                          id={`visitation-card-body-${assignment.id}`}
                          data-testid={`visitation-accordion-content-${assignment.id}`}
                          className="border-t border-slate-100 dark:border-slate-800 p-5 space-y-4 bg-[#FCF9F2]/35 dark:bg-slate-950/35"
                        >
                          {isAdmin && (
                            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100 dark:border-slate-800">
                              <div className="flex flex-wrap items-center gap-2">
                                <button
                                  type="button"
                                  data-testid={`add-members-btn-${assignment.id}`}
                                  onClick={() => openAddMembersForCard(assignment.id)}
                                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold border transition-colors cursor-pointer whitespace-nowrap ${
                                    isAddingHere
                                      ? 'bg-indigo-700 text-white border-indigo-700'
                                      : 'bg-indigo-50 dark:bg-indigo-950/50 text-indigo-800 dark:text-indigo-200 border-indigo-200 dark:border-indigo-800 hover:bg-indigo-100'
                                  }`}
                                >
                                  <UserPlus className="w-3.5 h-3.5" aria-hidden="true" />
                                  <span>إضافة مخدومين</span>
                                </button>

                                <button
                                  type="button"
                                  data-testid={`edit-duration-btn-${assignment.id}`}
                                  onClick={() => openEditDurationForCard(assignment)}
                                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold border transition-colors cursor-pointer whitespace-nowrap ${
                                    isEditingDurationHere
                                      ? 'bg-[#0E2A47] text-white border-[#0E2A47]'
                                      : 'bg-amber-50 dark:bg-slate-800 text-[#0E2A47] dark:text-amber-200 border-amber-200/80 dark:border-slate-700 hover:bg-amber-100'
                                  }`}
                                >
                                  <Clock className="w-3.5 h-3.5" aria-hidden="true" />
                                  <span>تعديل المدة</span>
                                </button>

                                <button
                                  type="button"
                                  data-testid={`toggle-pin-btn-${assignment.id}`}
                                  onClick={() => toggleSpecialAssignmentPinned(assignment.id)}
                                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold border transition-colors cursor-pointer whitespace-nowrap ${
                                    assignment.isPinned
                                      ? 'bg-violet-50 dark:bg-violet-950/50 text-violet-800 dark:text-violet-200 border-violet-300 dark:border-violet-700 hover:bg-violet-100'
                                      : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-violet-400'
                                  }`}
                                >
                                  {assignment.isPinned ? (
                                    <>
                                      <PinOff className="w-3.5 h-3.5" aria-hidden="true" />
                                      <span>إلغاء التثبيت</span>
                                    </>
                                  ) : (
                                    <>
                                      <Pin className="w-3.5 h-3.5" aria-hidden="true" />
                                      <span>تثبيت للخادم</span>
                                    </>
                                  )}
                                </button>
                              </div>

                              <button
                                type="button"
                                onClick={() => deleteSpecialAssignment(assignment.id)}
                                aria-label={`حذف تكليف ${assignment.servantName}`}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-xs font-bold text-slate-500 dark:text-slate-400 hover:text-red-600 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors cursor-pointer whitespace-nowrap"
                              >
                                <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                                <span>حذف التكليف</span>
                              </button>
                            </div>
                          )}

                    {/* Inline Edit Duration Drawer (Admin only) */}
                    {isAdmin && isEditingDurationHere && (
                      <div
                        data-testid="card-duration-editor"
                        className="rounded-xl bg-[#FCF9F2] dark:bg-slate-950 border border-amber-200/80 dark:border-slate-700 p-3.5 flex flex-wrap items-center justify-between gap-3"
                      >
                        <div className="flex flex-wrap items-center gap-2.5">
                          <span className="text-xs font-bold text-[#0E2A47] dark:text-amber-200">
                            تغيير مدة التكليف:
                          </span>
                          <select
                            aria-label="نوع مدة التكليف"
                            value={editDurationMode}
                            onChange={(e) =>
                              setEditDurationMode(e.target.value as 'open' | 'custom')
                            }
                            className="px-2.5 py-1.5 text-xs font-bold rounded-lg bg-white dark:bg-slate-900 border border-amber-300 dark:border-slate-700"
                          >
                            <option value="open">مدة مفتوحة (لا نهائية)</option>
                            <option value="custom">مدة محددة (يوم / أسبوع / شهر)</option>
                          </select>

                          {editDurationMode === 'custom' && (
                            <>
                              <input
                                type="number"
                                min={1}
                                aria-label="قيمة المدة الجديدة"
                                value={editDurationAmount}
                                onChange={(e) => setEditDurationAmount(e.target.value)}
                                className="w-20 px-2.5 py-1.5 text-xs font-mono font-bold text-center rounded-lg bg-white dark:bg-slate-900 border border-amber-300 dark:border-slate-700"
                              />
                              <select
                                aria-label="وحدة المدة الجديدة"
                                value={editDurationUnit}
                                onChange={(e) =>
                                  setEditDurationUnit(e.target.value as SpecialDurationUnit)
                                }
                                className="px-2.5 py-1.5 text-xs font-bold rounded-lg bg-white dark:bg-slate-900 border border-amber-300 dark:border-slate-700"
                              >
                                {(
                                  Object.keys(
                                    SPECIAL_DURATION_UNIT_LABELS
                                  ) as SpecialDurationUnit[]
                                ).map((u) => (
                                  <option key={u} value={u}>
                                    {SPECIAL_DURATION_UNIT_LABELS[u]}
                                  </option>
                                ))}
                              </select>
                            </>
                          )}
                        </div>

                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => handleSaveCardDuration(assignment.id)}
                            className="px-3 py-1.5 rounded-lg bg-[#0E2A47] hover:bg-[#1E3A8A] text-white text-xs font-bold cursor-pointer"
                          >
                            حفظ المدة
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingDurationId(null)}
                            className="px-2.5 py-1.5 rounded-lg bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300 text-xs font-bold cursor-pointer"
                          >
                            إلغاء
                          </button>
                        </div>
                      </div>
                    )}

                    {/* Inline Add More Members Drawer (Admin only) */}
                    {isAdmin && isAddingHere && (
                      <div
                        data-testid="card-add-members-panel"
                        className="rounded-xl bg-indigo-50/70 dark:bg-slate-950 border border-indigo-200 dark:border-indigo-900/70 p-4 space-y-3"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-xs font-bold text-indigo-950 dark:text-indigo-200 flex items-center gap-1.5">
                            <UserPlus className="w-4 h-4 text-indigo-600 dark:text-indigo-400" aria-hidden="true" />
                            <span>إضافة مخدومين زيادة إلى قائمة {assignment.servantName}</span>
                          </span>
                          <div className="flex items-center gap-1 p-0.5 bg-white dark:bg-slate-900 rounded-lg border border-indigo-200 dark:border-slate-700">
                            <button
                              type="button"
                              onClick={() => setAddMode('manual')}
                              className={`px-2.5 py-1 rounded-md text-[11px] font-bold cursor-pointer ${
                                addMode === 'manual'
                                  ? 'bg-indigo-700 text-white'
                                  : 'text-slate-600 dark:text-slate-300'
                              }`}
                            >
                              اختيار يدوي
                            </button>
                            <button
                              type="button"
                              onClick={() => setAddMode('random')}
                              className={`px-2.5 py-1 rounded-md text-[11px] font-bold cursor-pointer ${
                                addMode === 'random'
                                  ? 'bg-indigo-700 text-white'
                                  : 'text-slate-600 dark:text-slate-300'
                              }`}
                            >
                              إضافة عشوائية
                            </button>
                          </div>
                        </div>

                        {addMode === 'manual' ? (
                          <>
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <input
                                type="search"
                                value={addSearch}
                                onChange={(e) => setAddSearch(e.target.value)}
                                placeholder="بحث بالاسم أو التليفون لإضافته..."
                                aria-label="بحث عن مخدوم لإضافته للخادم"
                                className="flex-1 min-w-[200px] px-3 py-1.5 text-xs bg-white dark:bg-slate-900 border border-indigo-200 dark:border-slate-700 rounded-lg"
                              />
                              <div className="flex flex-wrap items-center gap-2">
                                {addPoolResult.totalPinnedInPoolCount > 0 && (
                                  <button
                                    type="button"
                                    data-testid="toggle-show-pinned-add"
                                    aria-pressed={showPinnedInAddDrawer}
                                    onClick={() => setShowPinnedInAddDrawer((prev) => !prev)}
                                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold border transition-colors cursor-pointer ${
                                      showPinnedInAddDrawer
                                        ? 'bg-violet-700 text-white border-violet-700 hover:bg-violet-800'
                                        : 'bg-violet-50 dark:bg-violet-950/60 text-violet-900 dark:text-violet-200 border-violet-300 dark:border-violet-700 hover:bg-violet-100'
                                    }`}
                                  >
                                    {showPinnedInAddDrawer ? (
                                      <>
                                        <EyeOff className="w-3 h-3 shrink-0" aria-hidden="true" />
                                        <span>
                                          إخفاء المثبّتين ({addPoolResult.totalPinnedInPoolCount})
                                        </span>
                                      </>
                                    ) : (
                                      <>
                                        <Eye className="w-3 h-3 shrink-0" aria-hidden="true" />
                                        <span>
                                          إظهار المثبّتين ({addPoolResult.hiddenPinnedCount} مخفي)
                                        </span>
                                      </>
                                    )}
                                  </button>
                                )}
                                <span className="text-[11px] font-bold text-indigo-800 dark:text-indigo-300">
                                  محدد: <span className="font-mono">{addSelectedIds.length}</span>
                                </span>
                              </div>
                            </div>

                            {addableMembers.length === 0 ? (
                              <p className="text-xs text-slate-500 dark:text-slate-400 text-center py-3">
                                {addPoolResult.hiddenPinnedCount > 0
                                  ? `تم إخفاء ${addPoolResult.hiddenPinnedCount} مخدوم مثبّت مع خدام آخرين (اضغط «إظهار المثبّتين» أو ألغِ تثبيتهم ليظهروا هنا).`
                                  : 'لا يوجد مخدومون إضافيون متاحون في هذا القطاع.'}
                              </p>
                            ) : (
                              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 max-h-52 overflow-y-auto p-0.5">
                                {addableMembers.map((m) => {
                                  const checked = addSelectedIds.includes(m.id);
                                  const pinnedElsewhere = pinnedServantByMemberMap.get(m.id);
                                  const attStatus = getMemberAttendanceStatusBadge(
                                    m.id,
                                    attendanceRecords,
                                    latestAttendanceDate,
                                    attendanceSummaryMap,
                                    holidayDateSet
                                  );
                                  return (
                                    <label
                                      key={m.id}
                                      className={`flex flex-col gap-1 px-2.5 py-2 rounded-lg border text-xs font-semibold cursor-pointer transition-colors ${
                                        checked
                                          ? 'bg-indigo-100 dark:bg-indigo-950/70 border-indigo-600 text-indigo-950 dark:text-indigo-100'
                                          : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300'
                                      }`}
                                    >
                                      <span className="flex items-center justify-between gap-2 min-w-0">
                                        <span className="flex items-center gap-2 min-w-0">
                                          <input
                                            type="checkbox"
                                            checked={checked}
                                            onChange={() =>
                                              setAddSelectedIds((prev) =>
                                                prev.includes(m.id)
                                                  ? prev.filter((id) => id !== m.id)
                                                  : [...prev, m.id]
                                              )
                                            }
                                          />
                                          <span className="truncate">{m.fullName}</span>
                                        </span>
                                        {assignment.gender === 'all' && (
                                          <span
                                            className={`shrink-0 px-1.5 py-0.5 rounded text-[10px] font-bold ${
                                              m.gender === 'male'
                                                ? 'bg-indigo-100 text-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-300'
                                                : 'bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300'
                                            }`}
                                          >
                                            {m.gender === 'male' ? 'شباب' : 'شابات'}
                                          </span>
                                        )}
                                      </span>
                                      <span className="flex flex-wrap items-center gap-1 ps-5">
                                        <span
                                          title={
                                            attStatus.lastDateUTC
                                              ? `آخر حضور: ${attStatus.lastDateUTC}`
                                              : 'لم يسجل له حضور بعد'
                                          }
                                          className={`inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-bold border ${getAttendanceStatusBadgeClasses(
                                            attStatus.status,
                                            attStatus.effectiveDays
                                          )}`}
                                        >
                                          {attStatus.label}
                                        </span>
                                        {pinnedElsewhere && (
                                          <span className="shrink-0 px-1.5 py-0.5 rounded bg-violet-100 dark:bg-violet-950/60 text-violet-800 dark:text-violet-300 text-[10px] font-bold">
                                            مثبّت: {pinnedElsewhere.servantName.split(' ')[0]} · سيُنقل
                                          </span>
                                        )}
                                      </span>
                                    </label>
                                  );
                                })}
                              </div>
                            )}

                            <div className="flex items-center justify-end gap-2">
                              <button
                                type="button"
                                onClick={() => setAddingAssignmentId(null)}
                                className="px-3 py-1.5 rounded-lg bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700 text-xs font-bold cursor-pointer"
                              >
                                إغلاق
                              </button>
                              <button
                                type="button"
                                disabled={addSelectedIds.length === 0}
                                onClick={() => {
                                  const added = appendMembersToSpecialAssignment(assignment.id, {
                                    manualMemberIds: addSelectedIds,
                                  });
                                  if (added > 0) {
                                    setAddSelectedIds([]);
                                    setAddingAssignmentId(null);
                                  }
                                }}
                                className="px-3.5 py-1.5 rounded-lg bg-indigo-700 hover:bg-indigo-800 text-white text-xs font-bold disabled:opacity-40 cursor-pointer"
                              >
                                إضافة المحددين للخادم ({addSelectedIds.length})
                              </button>
                            </div>
                          </>
                        ) : (
                          <div className="flex flex-wrap items-center justify-between gap-3">
                            <div className="flex items-center gap-2">
                              <label
                                htmlFor={`add-random-${assignment.id}`}
                                className="text-xs font-bold text-indigo-950 dark:text-indigo-200"
                              >
                                عدد المخدومين الإضافيين:
                              </label>
                              <input
                                id={`add-random-${assignment.id}`}
                                type="number"
                                min={1}
                                max={50}
                                value={addRandomCount}
                                onChange={(e) => setAddRandomCount(e.target.value)}
                                className="w-20 px-2.5 py-1.5 text-xs font-mono font-bold text-center bg-white dark:bg-slate-900 border border-indigo-200 dark:border-slate-700 rounded-lg"
                              />
                            </div>
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => setAddingAssignmentId(null)}
                                className="px-3 py-1.5 rounded-lg bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700 text-xs font-bold cursor-pointer"
                              >
                                إغلاق
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  const added = appendMembersToSpecialAssignment(assignment.id, {
                                    randomCount: Math.max(1, Number(addRandomCount) || 1),
                                  });
                                  if (added > 0) setAddingAssignmentId(null);
                                }}
                                className="px-3.5 py-1.5 rounded-lg bg-indigo-700 hover:bg-indigo-800 text-white text-xs font-bold cursor-pointer"
                              >
                                إضافة عشوائية للخادم
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    )}

                    {/* Assigned Members */}
                    <div className="space-y-2.5">
                      <p className="text-xs font-bold text-slate-600 dark:text-slate-400">
                        {assignment.isPinned
                          ? 'المخدومون المثبتون مع هذا الخادم:'
                          : 'المخدومون المخصصون في هذا التكليف:'}
                      </p>
                      {assignment.members.map((item, idx) => {
                        const hasValidPhone = Boolean(item.phone && item.phone !== '—');
                        const msg = `سلام ونعمة يا ${item.memberName.split(' ')[0]}، وحشتنا في أسرة القديس أغسطينوس! بنطمن عليك ونتمنى نشوفك قريب.`;
                        const noteKey = `${assignment.id}::${item.memberId}`;
                        const noteOpen = openNoteMemberId === noteKey;
                        const transferOpen = transferKey === noteKey;
                        const draft = noteDrafts[item.memberId] || '';
                        const wasSent = sentConfirmations[item.memberId];
                        const memberObj = memberByIdMap.get(item.memberId);
                        const isItemPinned = isSpecialMemberPinned(assignment, item);
                        const attStatus = getMemberAttendanceStatusBadge(
                          item.memberId,
                          attendanceRecords,
                          latestAttendanceDate,
                          attendanceSummaryMap,
                          holidayDateSet
                        );

                        const transferableServants =
                          isAdmin && transferOpen
                            ? approvedRegisteredServants.filter((srv) => {
                                const sameServant =
                                  (assignment.servantId && srv.id === assignment.servantId) ||
                                  normalizeArabic(srv.fullName) ===
                                    normalizeArabic(assignment.servantName);
                                if (sameServant) return false;
                                if (srv.role === 'admin') return true;
                                return memberObj ? srv.gender === memberObj.gender : true;
                              })
                            : [];

                        const isSearchMatch =
                          hasListSearch && matchedMemberIds.has(item.memberId);

                        return (
                          <div
                            key={item.memberId}
                            data-member-pinned={isItemPinned ? 'true' : 'false'}
                            className={`p-3 rounded-xl border transition-all space-y-2 ${
                              isSearchMatch
                                ? 'bg-indigo-50/75 dark:bg-indigo-950/40 border-indigo-300 dark:border-indigo-700'
                                : item.isVisited
                                ? 'bg-emerald-50/80 dark:bg-emerald-950/30 border-emerald-300 dark:border-emerald-800'
                                : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800'
                            }`}
                          >
                            <div className="flex flex-col gap-2.5">
                              <div className="min-w-0">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span
                                    data-testid={`special-member-name-${item.memberId}`}
                                    className="text-sm font-bold text-[#0E2A47] dark:text-slate-100"
                                  >
                                    <span className="font-mono text-slate-400">{idx + 1}.</span>{' '}
                                    {item.memberName}
                                  </span>
                                  {isItemPinned && (
                                    <span
                                      data-testid={`member-pinned-badge-${item.memberId}`}
                                      className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[10px] font-bold bg-violet-100 text-violet-900 dark:bg-violet-950/70 dark:text-violet-200 border border-violet-300/80 dark:border-violet-700"
                                    >
                                      <Pin className="w-2.5 h-2.5 shrink-0" aria-hidden="true" />
                                      <span>مثبّت</span>
                                    </span>
                                  )}
                                  {assignment.gender === 'all' && memberObj && (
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
                                    data-testid={`member-attendance-status-${item.memberId}`}
                                    title={
                                      attStatus.lastDateUTC
                                        ? `آخر حضور: ${attStatus.lastDateUTC}`
                                        : 'لم يسجل له حضور بعد'
                                    }
                                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-bold border ${getAttendanceStatusBadgeClasses(
                                      attStatus.status,
                                      attStatus.effectiveDays
                                    )}`}
                                  >
                                    {attStatus.status === 'present_recent' ? (
                                      <CheckCircle2 className="w-3 h-3 shrink-0" aria-hidden="true" />
                                    ) : (
                                      <Clock className="w-3 h-3 shrink-0" aria-hidden="true" />
                                    )}
                                    <span>{attStatus.label}</span>
                                  </span>
                                </div>
                                <span className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums block mt-0.5">
                                  <span dir="ltr" className="inline-block">{item.phone}</span>
                                  {attStatus.lastDateUTC && (
                                    <span className="font-sans text-slate-400 dark:text-slate-500">
                                      {' · '}آخر حضور:{' '}
                                      <span className="font-mono">{attStatus.lastDateUTC}</span>
                                    </span>
                                  )}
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

                              <div
                                data-testid={`special-member-actions-${item.memberId}`}
                                className="flex items-center gap-1.5 sm:gap-2 flex-wrap pt-2 border-t border-slate-100/90 dark:border-slate-800/80"
                              >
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

                                {isAdmin && (
                                  <>
                                    <button
                                      type="button"
                                      data-testid={`toggle-member-pin-${assignment.id}-${item.memberId}`}
                                      onClick={() =>
                                        toggleSpecialMemberPinned(assignment.id, item.memberId)
                                      }
                                      aria-label={
                                        isItemPinned
                                          ? `إلغاء تثبيت ${item.memberName}`
                                          : `تثبيت ${item.memberName}`
                                      }
                                      title={
                                        isItemPinned
                                          ? 'إلغاء تثبيت هذا المخدوم فقط'
                                          : 'تثبيت هذا المخدوم مع الخادم'
                                      }
                                      className={`inline-flex items-center gap-1 px-2 py-1.5 rounded-lg text-[11px] font-bold border transition-colors cursor-pointer ${
                                        isItemPinned
                                          ? 'bg-violet-50 dark:bg-violet-950/60 text-violet-800 dark:text-violet-200 border-violet-300 dark:border-violet-700 hover:bg-violet-100'
                                          : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-violet-400'
                                      }`}
                                    >
                                      {isItemPinned ? (
                                        <>
                                          <PinOff className="w-3 h-3" aria-hidden="true" />
                                          <span>إلغاء تثبيت</span>
                                        </>
                                      ) : (
                                        <>
                                          <Pin className="w-3 h-3" aria-hidden="true" />
                                          <span>تثبيت</span>
                                        </>
                                      )}
                                    </button>

                                    <button
                                      type="button"
                                      data-testid={`transfer-member-btn-${assignment.id}-${item.memberId}`}
                                      onClick={() => {
                                        if (transferOpen) {
                                          setTransferKey(null);
                                        } else {
                                          setTransferKey(noteKey);
                                          setTransferTargetServantId('');
                                          setTransferKeepPinned(isItemPinned);
                                        }
                                      }}
                                      aria-label={`نقل ${item.memberName} لخادم آخر`}
                                      title="نقل هذا المخدوم لخادم آخر (حتى لو كان مثبتاً)"
                                      className={`inline-flex items-center gap-1 px-2 py-1.5 rounded-lg text-[11px] font-bold border transition-colors cursor-pointer ${
                                        transferOpen
                                          ? 'bg-sky-700 text-white border-sky-700'
                                          : 'bg-sky-50 dark:bg-sky-950/50 text-sky-800 dark:text-sky-200 border-sky-200 dark:border-sky-800 hover:bg-sky-100'
                                      }`}
                                    >
                                      <ArrowLeftRight className="w-3 h-3" aria-hidden="true" />
                                      <span>نقل</span>
                                    </button>

                                    <button
                                      type="button"
                                      onClick={() =>
                                        removeMemberFromSpecialAssignmentById(
                                          assignment.id,
                                          item.memberId
                                        )
                                      }
                                      aria-label={`إزالة ${item.memberName} من قائمة ${assignment.servantName}`}
                                      title="حذف هذا المخدوم من قائمة الخادم"
                                      className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors cursor-pointer"
                                    >
                                      <X className="w-3.5 h-3.5" aria-hidden="true" />
                                    </button>
                                  </>
                                )}
                              </div>
                            </div>

                            {isAdmin && transferOpen && (
                              <div
                                data-testid={`transfer-member-panel-${item.memberId}`}
                                className="pt-2.5 border-t border-sky-200/80 dark:border-sky-900/60 flex flex-wrap items-center justify-between gap-2.5 bg-sky-50/70 dark:bg-sky-950/30 rounded-xl p-2.5"
                              >
                                <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[220px]">
                                  <span className="text-[11px] font-bold text-sky-950 dark:text-sky-200">
                                    نقل «{item.memberName}» إلى:
                                  </span>
                                  <select
                                    aria-label={`اختيار الخادم الجديد لنقل ${item.memberName}`}
                                    value={transferTargetServantId}
                                    onChange={(e) => setTransferTargetServantId(e.target.value)}
                                    className="px-2.5 py-1.5 text-xs font-semibold rounded-lg bg-white dark:bg-slate-900 border border-sky-300 dark:border-sky-800 text-slate-900 dark:text-slate-100"
                                  >
                                    <option value="">-- اختر الخادم الجديد --</option>
                                    {transferableServants.map((srv) => (
                                      <option key={srv.id} value={srv.id}>
                                        {srv.fullName} (
                                        {srv.role === 'admin'
                                          ? 'مسؤول'
                                          : srv.gender === 'male'
                                          ? 'خادم'
                                          : 'خادمة'}
                                        )
                                      </option>
                                    ))}
                                  </select>
                                  <label className="inline-flex items-center gap-1.5 text-[11px] font-bold text-violet-900 dark:text-violet-300 cursor-pointer">
                                    <input
                                      type="checkbox"
                                      checked={transferKeepPinned}
                                      onChange={(e) => setTransferKeepPinned(e.target.checked)}
                                      className="rounded accent-violet-700 cursor-pointer"
                                    />
                                    <span>تثبيت مع الخادم الجديد</span>
                                  </label>
                                </div>
                                <div className="flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    disabled={!transferTargetServantId}
                                    onClick={() => {
                                      const moved = transferSpecialAssignmentMember({
                                        sourceAssignmentId: assignment.id,
                                        memberId: item.memberId,
                                        targetServantId: transferTargetServantId,
                                        keepPinned: transferKeepPinned,
                                      });
                                      if (moved) {
                                        setTransferKey(null);
                                        setTransferTargetServantId('');
                                      }
                                    }}
                                    className="px-3 py-1.5 rounded-lg bg-sky-700 hover:bg-sky-800 text-white text-xs font-bold disabled:opacity-40 cursor-pointer"
                                  >
                                    تأكيد النقل
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setTransferKey(null)}
                                    className="px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700 text-xs font-bold cursor-pointer"
                                  >
                                    إلغاء
                                  </button>
                                </div>
                              </div>
                            )}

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
                        </div>
                      )}
                    </article>
                  );
                };

                return (
                  <>
                    {isAdmin && ownFilteredSpecialAssignments.length > 0 && (
                      <div className="space-y-3" data-testid="visitation-own-assignments-section">
                        <div className="flex items-center justify-between gap-2 px-1">
                          <h4 className="text-xs sm:text-sm font-bold text-indigo-800 dark:text-indigo-300 flex items-center gap-1.5">
                            <UserCheck className="w-4 h-4 shrink-0" aria-hidden="true" />
                            <span>تكليفي وافتقادي الشخصي</span>
                          </h4>
                          <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                            {ownFilteredSpecialAssignments.length}
                          </span>
                        </div>
                        <div className="space-y-3">
                          {ownFilteredSpecialAssignments.map(renderSpecialAccordionCard)}
                        </div>
                      </div>
                    )}

                    {(!isAdmin
                      ? filteredSpecialAssignments
                      : otherFilteredSpecialAssignments
                    ).length > 0 && (
                      <div
                        className="space-y-3"
                        data-testid="visitation-other-assignments-section"
                      >
                        {isAdmin && ownFilteredSpecialAssignments.length > 0 && (
                          <div className="flex items-center justify-between gap-2 px-1 pt-2 border-t border-slate-200/80 dark:border-slate-800">
                            <h4 className="text-xs sm:text-sm font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                              <Users
                                className="w-4 h-4 shrink-0 text-slate-500 dark:text-slate-400"
                                aria-hidden="true"
                              />
                              <span>متابعة تكليفات باقي الخدام</span>
                            </h4>
                            <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                              {otherFilteredSpecialAssignments.length}
                            </span>
                          </div>
                        )}
                        <div className="space-y-3">
                          {(isAdmin
                            ? otherFilteredSpecialAssignments
                            : filteredSpecialAssignments
                          ).map(renderSpecialAccordionCard)}
                        </div>
                      </div>
                    )}
                  </>
                );
              })()}
            </div>
          )}
        </div>
      )}

      {/* Confirm Reset Cycle Modal */}
      {confirmResetCycle && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] bg-slate-950/65"
          role="dialog"
          aria-modal="true"
          aria-label="تأكيد بدء دورة افتقاد جديدة"
        >
          <div className="bg-white dark:bg-slate-900 border border-amber-200 dark:border-slate-700 rounded-2xl max-w-md w-full p-6 shadow-2xl space-y-4 max-h-[90dvh] overflow-y-auto">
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
              سيؤدي هذا الإجراء إلى إعادة تعيين حالة الافتقاد لجميع المخدومين إلى «لم يتم الافتقاد» ومسح التكليفات المؤقتة لبدء دورة جديدة، بينما ستبقى{' '}
              <strong>القوائم المثبتة مع الخدام ثابتة كما هي</strong> مع تصفير مربعات التصحيح فقط للدورة الجديدة. سجل الحضور والملاحظات وسجل حركة الافتقاد ستبقى محفوظة بالكامل.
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
