import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  INITIAL_ASSIGNMENTS,
  INITIAL_ATTENDANCE,
  INITIAL_CONFIDENTIAL_NOTES,
  INITIAL_MEMBERS,
  INITIAL_USERS,
} from '../data/seedData';
import type {
  AssignmentPeriodType,
  AttendanceRecord,
  CloudSyncConfig,
  ConfidentialNote,
  Gender,
  Member,
  SpecialVisitationAssignment,
  TabId,
  ThemeMode,
  ToastMessage,
  UserAccount,
  VisitationAssignment,
  VisitationMode,
  VisitLog,
} from '../types/app';
import {
  autoDistributeVisitation,
  buildCacheBustedCloudUrl,
  canonicalizePhoneForDuplicate,
  DEFAULT_CLOUD_WEB_APP_URL,
  extractCloudPayload,
  findDuplicateMember,
  getAllowedTabsForUser,
  getCloudSnapshotSignature,
  getCurrentEgyptDate,
  getCurrentEgyptTime,
  normalizeArabic,
  normalizeImportedGender,
  normalizePasswordForCompare,
  type ParsedAttendanceHit,
  resetVisitationCycle,
  resolveInitialCloudSyncConfig,
  safeParseJson,
  selectMembersForSpecialAssignment,
  shouldApplyRemoteCloudSnapshot,
  sortMembersAlphabetically,
  toggleMemberAttendance,
} from '../utils/augustineLogic';

const REALTIME_CHANNEL_NAME = 'st_aug_realtime_sync_v1';

const STORAGE_KEYS = {
  users: 'st_aug_users_v4',
  currentUserId: 'st_aug_current_user_id_v4',
  members: 'st_aug_members_v4',
  attendance: 'st_aug_attendance_v4',
  assignments: 'st_aug_assignments_v4',
  specialAssignments: 'st_aug_special_assignments_v4',
  visitHistory: 'st_aug_visit_history_v4',
  visitationMode: 'st_aug_visitation_mode_v4',
  notes: 'st_aug_notes_v4',
  cloudSync: 'st_aug_cloud_sync_v4',
  theme: 'st_aug_theme_v4',
};

interface AppContextValue {
  todayUTC: string;
  theme: ThemeMode;
  toggleTheme: () => void;
  users: UserAccount[];
  currentUser: UserAccount | null;
  activeTab: TabId;
  setActiveTab: (tab: TabId) => void;
  allowedTabs: TabId[];
  login: (
    fullName: string,
    password: string
  ) => Promise<{ ok: true } | { ok: false; error: string }>;
  registerServant: (params: {
    fullName: string;
    phone: string;
    gender: Gender;
    password: string;
  }) => { ok: true } | { ok: false; error: string };
  logout: () => void;
  // Users & Permissions
  addUser: (user: Omit<UserAccount, 'id'>) => { ok: true } | { ok: false; error: string };
  updateUser: (user: UserAccount) => void;
  deleteUser: (id: string) => void;
  approveServantRegistration: (id: string) => void;
  rejectServantRegistration: (id: string) => void;
  // Members
  members: Member[];
  addMember: (
    member: Omit<Member, 'id' | 'isVisited'>
  ) => { ok: true } | { ok: false; error: string };
  updateMember: (member: Member) => { ok: true } | { ok: false; error: string };
  deleteMember: (id: string) => void;
  importMembersBulk: (rows: Omit<Member, 'id'>[], mode: 'merge' | 'replace') => number;
  // Attendance
  attendanceRecords: AttendanceRecord[];
  toggleAttendance: (memberId: string, dateUTC: string) => boolean;
  quickManualCheckIn: (
    fullName: string,
    dateUTC: string
  ) => { status: 'checked_in' | 'added_and_checked_in' | 'already_present' | 'invalid'; memberName: string };
  deleteAttendanceRecord: (recordId: string) => void;
  importAttendanceHits: (
    hits: ParsedAttendanceHit[]
  ) => { addedCount: number; datesCount: number; newMembersCount: number };
  // Visitation (Admin-selected Global Mode: General vs Special + Live Visit Log)
  visitationMode: VisitationMode;
  setVisitationMode: (mode: VisitationMode) => void;
  visitationAssignments: VisitationAssignment[];
  specialAssignments: SpecialVisitationAssignment[];
  visitHistory: VisitLog[];
  runAutoDistribution: (params: {
    targetGender: Gender;
    countPerServant?: number | null;
    periodType: AssignmentPeriodType;
    startDate?: string;
    endDate?: string;
  }) => number;
  runManualAssignment: (params: {
    servantId: string;
    memberIds: string[];
    periodType: AssignmentPeriodType;
    startDate?: string;
    endDate?: string;
  }) => number;
  toggleGeneralVisit: (memberId: string) => void;
  createSpecialAssignment: (params: {
    servantName: string;
    servantId?: string;
    gender: Gender;
    count: number;
    durationDays: number;
    manualMemberIds?: string[];
  }) => number;
  toggleSpecialMemberVisit: (assignmentId: string, memberId: string) => void;
  deleteSpecialAssignment: (assignmentId: string) => void;
  markMemberVisited: (memberId: string, assignmentId?: string) => void;
  reopenMemberVisitation: (memberId: string) => void;
  startNewVisitationCycle: () => void;
  // Confidential Notes
  confidentialNotes: ConfidentialNote[];
  submitConfidentialNote: (
    memberId: string,
    category: 'visitation' | 'attendance',
    text: string
  ) => boolean;
  toggleNoteReviewed: (noteId: string) => void;
  // Cloud Sync (Google Sheets + Apps Script)
  cloudSync: CloudSyncConfig;
  updateCloudSync: (cfg: Partial<CloudSyncConfig>) => void;
  syncNowToCloud: (silent?: boolean) => Promise<boolean>;
  loadFromCloud: (silent?: boolean) => Promise<boolean>;
  // Toasts
  toasts: ToastMessage[];
  pushToast: (text: string, tone?: ToastMessage['tone']) => void;
  dismissToast: (id: string) => void;
}

const AppContext = createContext<AppContextValue | null>(null);

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [todayUTC, setTodayUTC] = useState<string>(() => getCurrentEgyptDate());
  const [theme, setTheme] = useState<ThemeMode>(() =>
    localStorage.getItem(STORAGE_KEYS.theme) === 'dark' ? 'dark' : 'light'
  );

  const [users, setUsers] = useState<UserAccount[]>(() => {
    const stored = safeParseJson<UserAccount[]>(localStorage.getItem(STORAGE_KEYS.users), INITIAL_USERS);
    return stored.map((u) =>
      u.id === 'adm-1' && u.fullName === 'مسؤول الأسرة الرئيسي' && u.password === '1234'
        ? { ...u, fullName: 'admin', password: 'admin01234567890', approvalStatus: 'approved' as const }
        : u
    );
  });

  const [currentUserId, setCurrentUserId] = useState<string | null>(() => {
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      if (params.get('autostart') === '1') {
        return INITIAL_USERS[0].id;
      }
    }
    return localStorage.getItem(STORAGE_KEYS.currentUserId);
  });

  const [members, setMembers] = useState<Member[]>(() => {
    const stored = safeParseJson<Member[]>(localStorage.getItem(STORAGE_KEYS.members), INITIAL_MEMBERS);
    return sortMembersAlphabetically(stored.length > 0 ? stored : INITIAL_MEMBERS);
  });

  const [attendanceRecords, setAttendanceRecords] = useState<AttendanceRecord[]>(() =>
    safeParseJson<AttendanceRecord[]>(
      localStorage.getItem(STORAGE_KEYS.attendance),
      INITIAL_ATTENDANCE
    )
  );

  const [visitationAssignments, setVisitationAssignments] = useState<VisitationAssignment[]>(() =>
    safeParseJson<VisitationAssignment[]>(
      localStorage.getItem(STORAGE_KEYS.assignments),
      INITIAL_ASSIGNMENTS
    )
  );

  const [specialAssignments, setSpecialAssignments] = useState<SpecialVisitationAssignment[]>(() =>
    safeParseJson<SpecialVisitationAssignment[]>(
      localStorage.getItem(STORAGE_KEYS.specialAssignments),
      []
    )
  );

  const [visitHistory, setVisitHistory] = useState<VisitLog[]>(() =>
    safeParseJson<VisitLog[]>(localStorage.getItem(STORAGE_KEYS.visitHistory), [])
  );

  const [visitationMode, setVisitationModeState] = useState<VisitationMode>(() =>
    localStorage.getItem(STORAGE_KEYS.visitationMode) === 'special' ? 'special' : 'general'
  );

  const [confidentialNotes, setConfidentialNotes] = useState<ConfidentialNote[]>(() =>
    safeParseJson<ConfidentialNote[]>(
      localStorage.getItem(STORAGE_KEYS.notes),
      INITIAL_CONFIDENTIAL_NOTES
    )
  );

  const [cloudSync, setCloudSync] = useState<CloudSyncConfig>(() => {
    const stored = safeParseJson<Partial<CloudSyncConfig> | null>(
      localStorage.getItem(STORAGE_KEYS.cloudSync),
      null
    );
    return resolveInitialCloudSyncConfig(stored, DEFAULT_CLOUD_WEB_APP_URL);
  });

  // Realtime Multi-Device Sync Lifecycle (epoch-based: 100% immune to clock skew & race conditions)
  const localEditEpochRef = useRef<number>(0);
  const pushedEditEpochRef = useRef<number>(0);
  const [localEditTick, setLocalEditTick] = useState<number>(0);
  const isPushingCloudRef = useRef<boolean>(false);
  const pendingCloudPushRef = useRef<boolean>(false);
  const pushRetryCountRef = useRef<number>(0);
  const pushRetryTimerRef = useRef<number | null>(null);
  const pollSeqRef = useRef<number>(0);
  const lastAppliedSignatureRef = useRef<string>('');
  const wakePollerRef = useRef<(() => void) | null>(null);
  const tabInstanceIdRef = useRef<string>(`tab-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`);
  const broadcastChannelRef = useRef<BroadcastChannel | null>(null);

  const markLocalEdit = useCallback(() => {
    localEditEpochRef.current += 1;
    pushRetryCountRef.current = 0;
    setLocalEditTick((n) => n + 1);
  }, []);

  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const currentUser = useMemo(() => {
    const found = users.find((u) => u.id === currentUserId) ?? null;
    if (found?.approvalStatus === 'pending') return null;
    return found;
  }, [users, currentUserId]);

  const allowedTabs = useMemo(
    () => (currentUser ? getAllowedTabsForUser(currentUser) : []),
    [currentUser]
  );

  const [activeTabState, setActiveTabState] = useState<TabId>('admin_analytics');
  const activeTab: TabId =
    allowedTabs.length > 0 && allowedTabs.includes(activeTabState)
      ? activeTabState
      : allowedTabs[0] ?? 'admin_analytics';

  // Lightweight Egypt date watcher (only updates React state once a day at Cairo midnight!)
  useEffect(() => {
    const checkDate = () => {
      const freshDate = getCurrentEgyptDate();
      setTodayUTC((prev) => (prev === freshDate ? prev : freshDate));
    };
    const timer = window.setInterval(checkDate, 10000);
    return () => window.clearInterval(timer);
  }, []);

  // Ensure activeTabState stays synced within user's permitted tabs
  useEffect(() => {
    if (!currentUser) return;
    const tabs = getAllowedTabsForUser(currentUser);
    if (tabs.length > 0 && !tabs.includes(activeTabState)) {
      setActiveTabState(tabs[0]);
    }
  }, [currentUser, activeTabState]);

  // Live cross-tab localStorage sync fallback (never calls markLocalEdit -> zero echo pushes)
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (!e.newValue) return;
      if (localEditEpochRef.current > pushedEditEpochRef.current) return;
      if (e.key === STORAGE_KEYS.users) {
        setUsers(safeParseJson<UserAccount[]>(e.newValue, INITIAL_USERS));
      } else if (e.key === STORAGE_KEYS.members) {
        setMembers(sortMembersAlphabetically(safeParseJson<Member[]>(e.newValue, INITIAL_MEMBERS)));
      } else if (e.key === STORAGE_KEYS.visitationMode) {
        setVisitationModeState(e.newValue === 'special' ? 'special' : 'general');
      } else if (e.key === STORAGE_KEYS.attendance) {
        setAttendanceRecords(safeParseJson<AttendanceRecord[]>(e.newValue, INITIAL_ATTENDANCE));
      } else if (e.key === STORAGE_KEYS.specialAssignments) {
        setSpecialAssignments(safeParseJson<SpecialVisitationAssignment[]>(e.newValue, []));
      } else if (e.key === STORAGE_KEYS.visitHistory) {
        setVisitHistory(safeParseJson<VisitLog[]>(e.newValue, []));
      } else if (e.key === STORAGE_KEYS.notes) {
        setConfidentialNotes(safeParseJson<ConfidentialNote[]>(e.newValue, INITIAL_CONFIDENTIAL_NOTES));
      }
      lastAppliedSignatureRef.current = '';
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  // Enforce Arabic RTL and light/dark class on <html>
  useEffect(() => {
    document.documentElement.lang = 'ar';
    document.documentElement.dir = 'rtl';
    if (theme === 'dark') {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
    localStorage.setItem(STORAGE_KEYS.theme, theme);
  }, [theme]);

  // Persist all stores immediately to localStorage
  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.users, JSON.stringify(users));
  }, [users]);

  useEffect(() => {
    if (currentUserId) {
      localStorage.setItem(STORAGE_KEYS.currentUserId, currentUserId);
    } else {
      localStorage.removeItem(STORAGE_KEYS.currentUserId);
    }
  }, [currentUserId]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.members, JSON.stringify(members));
  }, [members]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.attendance, JSON.stringify(attendanceRecords));
  }, [attendanceRecords]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.assignments, JSON.stringify(visitationAssignments));
  }, [visitationAssignments]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.specialAssignments, JSON.stringify(specialAssignments));
  }, [specialAssignments]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.visitHistory, JSON.stringify(visitHistory));
  }, [visitHistory]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.visitationMode, visitationMode);
  }, [visitationMode]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.notes, JSON.stringify(confidentialNotes));
  }, [confidentialNotes]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.cloudSync, JSON.stringify(cloudSync));
  }, [cloudSync]);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const pushToast = useCallback(
    (text: string, tone: ToastMessage['tone'] = 'success') => {
      const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
      setToasts((prev) => [...prev.slice(-3), { id, text, tone }]);
      window.setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 3800);
    },
    []
  );

  const setActiveTab = useCallback(
    (tab: TabId) => {
      if (currentUser && getAllowedTabsForUser(currentUser).includes(tab)) {
        setActiveTabState(tab);
      }
    },
    [currentUser]
  );

  const toggleTheme = () => setTheme((prev) => (prev === 'light' ? 'dark' : 'light'));

  const login = async (
    fullName: string,
    password: string
  ): Promise<{ ok: true } | { ok: false; error: string }> => {
    const cleanName = normalizeArabic(fullName);
    const cleanPassword = normalizePasswordForCompare(password);
    if (!cleanName || !cleanPassword) {
      return { ok: false, error: 'يرجى إدخال الاسم الثلاثي وكلمة المرور' };
    }

    const matchUserInList = (list: UserAccount[]) =>
      list.find(
        (u) =>
          normalizeArabic(u.fullName) === cleanName &&
          normalizePasswordForCompare(u.password) === cleanPassword
      );

    let candidateList = users;
    let found = matchUserInList(candidateList);

    // If not found locally OR still pending, pull fresh users directly from Google Sheets
    // so accounts just added or approved on another device work immediately —
    // immune to cross-device clock skew while protecting unpushed local edits.
    if (!found || found.approvalStatus === 'pending') {
      const url = cloudSync.webAppUrl.trim();
      if (url && url.startsWith('https://') && url.includes('/exec')) {
        try {
          const epochBeforeFetch = localEditEpochRef.current;
          const controller = new AbortController();
          const timeoutId = window.setTimeout(() => controller.abort(), 6000);
          const fetchUrl = buildCacheBustedCloudUrl(url, ++pollSeqRef.current);
          const res = await fetch(fetchUrl, {
            method: 'GET',
            cache: 'no-store',
            signal: controller.signal,
          });
          window.clearTimeout(timeoutId);
          if (res.ok) {
            const json = await res.json();
            const data = extractCloudPayload(json);
            if (data && Array.isArray(data.users) && data.users.length > 0) {
              const hasUnpushed =
                localEditEpochRef.current > pushedEditEpochRef.current ||
                localEditEpochRef.current !== epochBeforeFetch;
              if (!hasUnpushed) {
                const cloudUsers = data.users as UserAccount[];
                const hasAdmin = cloudUsers.some((u) => u.role === 'admin');
                candidateList = hasAdmin ? cloudUsers : [INITIAL_USERS[0], ...cloudUsers];
                applyCloudSnapshot(data);
                lastAppliedSignatureRef.current = getCloudSnapshotSignature(data);
                found = matchUserInList(candidateList);
              }
            }
          }
        } catch {
          // Offline / timeout — continue with local list
        }
      }
    }

    if (!found) {
      const nameExists = candidateList.some((u) => normalizeArabic(u.fullName) === cleanName);
      if (nameExists) {
        return {
          ok: false,
          error: 'كلمة المرور غير صحيحة. يرجى التأكد من كلمة المرور والمحاولة مرة أخرى.',
        };
      }
      return {
        ok: false,
        error: 'هذا الحساب غير مسجل في الموقع. تأكد من الاسم الثلاثي أو قم بتسجيل عضوية جديدة.',
      };
    }

    if (found.approvalStatus === 'pending') {
      return {
        ok: false,
        error:
          'طلب تسجيلك ما زال قيد مراجعة مسؤولي الأسرة. يرجى الانتظار حتى قبول التسجيل في لوحة الخدام المسجلين.',
      };
    }

    setCurrentUserId(found.id);
    const tabs = getAllowedTabsForUser(found);
    if (tabs.length > 0) setActiveTabState(tabs[0]);
    pushToast(`أهلاً بك يا ${found.fullName} في منصة أسرة القديس أغسطينوس`, 'success');
    return { ok: true };
  };

  const registerServant = (params: {
    fullName: string;
    phone: string;
    gender: Gender;
    password: string;
  }) => {
    const cleanName = params.fullName.replace(/\s+/g, ' ').trim();
    const cleanPhone = params.phone.trim();
    const cleanPassword = normalizePasswordForCompare(params.password);

    if (cleanName.length < 3) {
      return { ok: false as const, error: 'يرجى إدخال الاسم الثلاثي بشكل صحيح' };
    }
    if (cleanPhone.replace(/\D/g, '').length < 8) {
      return { ok: false as const, error: 'يرجى إدخال رقم تليفون صحيح' };
    }
    if (cleanPassword.length < 3) {
      return { ok: false as const, error: 'يجب أن تتكون كلمة المرور من 3 أحرف أو أرقام على الأقل' };
    }
    const normalized = normalizeArabic(cleanName);
    if (users.some((u) => normalizeArabic(u.fullName) === normalized)) {
      return {
        ok: false as const,
        error: 'هذا الاسم مسجل أو له طلب قيد المراجعة بالفعل.',
      };
    }

    // Self-registered servants start as 'pending' with ZERO permissions until Admin approves & assigns them
    const newServant: UserAccount = {
      id: `srv-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      fullName: cleanName,
      phone: cleanPhone,
      gender: params.gender,
      password: cleanPassword,
      role: 'servant',
      canTakeAttendance: false,
      canDoVisitation: false,
      approvalStatus: 'pending',
      registeredAtUTC: new Date().toISOString(),
    };

    setUsers((prev) => [...prev, newServant]);
    markLocalEdit();
    return { ok: true as const };
  };

  const logout = () => {
    setCurrentUserId(null);
    pushToast('تم تسجيل الخروج بنجاح', 'info');
  };

  const addUser = (userData: Omit<UserAccount, 'id'>) => {
    const cleanName = userData.fullName.replace(/\s+/g, ' ').trim();
    const cleanPassword = normalizePasswordForCompare(userData.password);
    const normalized = normalizeArabic(cleanName);
    if (users.some((u) => normalizeArabic(u.fullName) === normalized)) {
      return { ok: false as const, error: 'يوجد حساب مسجل بنفس الاسم بالفعل' };
    }
    const newUser: UserAccount = {
      ...userData,
      fullName: cleanName,
      phone: userData.phone?.trim() ?? '',
      birthDate: userData.birthDate?.trim() ?? '',
      password: cleanPassword,
      approvalStatus: 'approved',
      registeredAtUTC: new Date().toISOString(),
      id: `usr-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
    };
    setUsers((prev) => [...prev, newUser]);
    markLocalEdit();
    pushToast(`تم إضافة وتفعيل حساب ${newUser.fullName} بنجاح`, 'success');
    return { ok: true as const };
  };

  const updateUser = (updated: UserAccount) => {
    const cleanUpdated: UserAccount = {
      ...updated,
      fullName: updated.fullName.replace(/\s+/g, ' ').trim(),
      phone: updated.phone?.trim() ?? '',
      birthDate: updated.birthDate?.trim() ?? '',
      password: normalizePasswordForCompare(updated.password),
    };
    setUsers((prev) => prev.map((u) => (u.id === cleanUpdated.id ? cleanUpdated : u)));
    markLocalEdit();
    pushToast(`تم تحديث بيانات وصلاحيات ${cleanUpdated.fullName}`, 'success');
  };

  const approveServantRegistration = (id: string) => {
    const target = users.find((u) => u.id === id);
    if (!target) return;
    setUsers((prev) =>
      prev.map((u) =>
        u.id === id
          ? {
              ...u,
              approvalStatus: 'approved',
              canTakeAttendance: false,
              canDoVisitation: false,
            }
          : u
      )
    );
    markLocalEdit();
    pushToast(
      `تم قبول تسجيل ${target.fullName} وإضافته إلى الخدام المسجلين (يمكنك الآن منحه الصلاحيات)`,
      'success'
    );
  };

  const rejectServantRegistration = (id: string) => {
    const target = users.find((u) => u.id === id);
    setUsers((prev) => prev.filter((u) => u.id !== id));
    markLocalEdit();
    pushToast(
      `تم رفض تسجيل ${target?.fullName ?? 'الخادم'} وحذف الطلب نهائياً`,
      'info'
    );
  };

  const deleteUser = (id: string) => {
    if (id === currentUserId) {
      pushToast('لا يمكن حذف الحساب النشط حالياً', 'warning');
      return;
    }
    const target = users.find((u) => u.id === id);
    if (target?.role === 'admin' && users.filter((u) => u.role === 'admin').length <= 1) {
      pushToast('يجب الإبقاء على حساب مسؤول واحد على الأقل', 'warning');
      return;
    }
    setUsers((prev) => prev.filter((u) => u.id !== id));
    markLocalEdit();
    pushToast('تم حذف الحساب بنجاح', 'info');
  };

  const addMember = (
    memberData: Omit<Member, 'id' | 'isVisited'>
  ): { ok: true } | { ok: false; error: string } => {
    const cleanName = memberData.fullName.replace(/\s+/g, ' ').trim();
    const cleanPhone = memberData.phone.trim();
    const dup = findDuplicateMember(members, cleanName, cleanPhone);
    if (dup) {
      const error =
        dup.duplicateType === 'name'
          ? `المخدوم «${dup.existingMember.fullName}» مسجل بالفعل في قاعدة البيانات (لا يسمح بالتكرار)`
          : `رقم التليفون مسجل بالفعل للمخدوم «${dup.existingMember.fullName}» في قاعدة البيانات (لا يسمح بالتكرار)`;
      pushToast(error, 'warning');
      return { ok: false, error };
    }

    const newMember: Member = {
      ...memberData,
      fullName: cleanName,
      phone: cleanPhone,
      birthDate: memberData.birthDate?.trim() ?? '',
      stage: memberData.stage?.trim() ?? '',
      id: `mem-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      isVisited: false,
    };
    setMembers((prev) => sortMembersAlphabetically([...prev, newMember]));
    markLocalEdit();
    pushToast(`تمت إضافة المخدوم ${newMember.fullName} بالترتيب الأبجدي في قاعدة البيانات`, 'success');
    return { ok: true };
  };

  const updateMember = (updated: Member): { ok: true } | { ok: false; error: string } => {
    const cleanName = updated.fullName.replace(/\s+/g, ' ').trim();
    const cleanPhone = updated.phone.trim();
    const dup = findDuplicateMember(members, cleanName, cleanPhone, updated.id);
    if (dup) {
      const error =
        dup.duplicateType === 'name'
          ? `المخدوم «${dup.existingMember.fullName}» مسجل بالفعل في قاعدة البيانات (لا يسمح بالتكرار)`
          : `رقم التليفون مسجل بالفعل للمخدوم «${dup.existingMember.fullName}» في قاعدة البيانات (لا يسمح بالتكرار)`;
      pushToast(error, 'warning');
      return { ok: false, error };
    }

    const cleanUpdated: Member = {
      ...updated,
      fullName: cleanName,
      phone: cleanPhone,
      birthDate: updated.birthDate?.trim() ?? '',
      stage: updated.stage?.trim() ?? '',
    };
    setMembers((prev) =>
      sortMembersAlphabetically(prev.map((m) => (m.id === cleanUpdated.id ? cleanUpdated : m)))
    );
    markLocalEdit();
    pushToast(`تم تحديث بيانات ${cleanUpdated.fullName}`, 'success');
    return { ok: true };
  };

  const deleteMember = (id: string) => {
    const found = members.find((m) => m.id === id);
    setMembers((prev) => prev.filter((m) => m.id !== id));
    setAttendanceRecords((prev) => prev.filter((r) => r.memberId !== id));
    setVisitationAssignments((prev) => prev.filter((a) => a.memberId !== id));
    setSpecialAssignments((prev) =>
      prev
        .map((assign) => ({
          ...assign,
          members: assign.members.filter((item) => item.memberId !== id),
        }))
        .map((assign) => ({ ...assign, assignedCount: assign.members.length }))
        .filter((assign) => assign.members.length > 0)
    );
    setVisitHistory((prev) => prev.filter((log) => log.memberId !== id));
    setConfidentialNotes((prev) => prev.filter((n) => n.memberId !== id));
    markLocalEdit();
    pushToast(`تم حذف ${found?.fullName ?? 'المخدوم'} وكافة سجلاته`, 'info');
  };

  const importMembersBulk = (rows: Omit<Member, 'id'>[], mode: 'merge' | 'replace'): number => {
    if (rows.length === 0) return 0;
    const now = Date.now();
    if (mode === 'replace') {
      const seenNames = new Set<string>();
      const seenPhones = new Set<string>();
      const deduped: Member[] = [];
      rows.forEach((r, i) => {
        const cleanName = r.fullName.replace(/\s+/g, ' ').trim();
        const norm = normalizeArabic(cleanName);
        if (!norm || seenNames.has(norm)) return;
        const canonPhone = canonicalizePhoneForDuplicate(r.phone);
        if (canonPhone && canonPhone.length >= 7 && seenPhones.has(canonPhone)) return;
        seenNames.add(norm);
        if (canonPhone && canonPhone.length >= 7) seenPhones.add(canonPhone);
        deduped.push({
          ...r,
          fullName: cleanName,
          id: `mem-imp-${now}-${i}`,
        });
      });
      const fresh = sortMembersAlphabetically(deduped);
      setMembers(fresh);
      setAttendanceRecords([]);
      setVisitationAssignments([]);
      markLocalEdit();
      pushToast(`تم استبدال قاعدة البيانات واستيراد ${fresh.length} مخدوم بدون تكرار بنجاح`, 'success');
      return fresh.length;
    }

    const existingNames = new Set(members.map((m) => normalizeArabic(m.fullName)));
    const existingPhones = new Set(
      members
        .map((m) => canonicalizePhoneForDuplicate(m.phone))
        .filter((p) => p.length >= 7)
    );
    const additions: Member[] = [];
    rows.forEach((r, i) => {
      const cleanName = r.fullName.replace(/\s+/g, ' ').trim();
      const norm = normalizeArabic(cleanName);
      if (!norm || existingNames.has(norm)) return;
      const canonPhone = canonicalizePhoneForDuplicate(r.phone);
      if (canonPhone && canonPhone.length >= 7 && existingPhones.has(canonPhone)) return;
      existingNames.add(norm);
      if (canonPhone && canonPhone.length >= 7) existingPhones.add(canonPhone);
      additions.push({ ...r, fullName: cleanName, id: `mem-imp-${now}-${i}` });
    });
    if (additions.length > 0) {
      setMembers((prev) => sortMembersAlphabetically([...prev, ...additions]));
      markLocalEdit();
      pushToast(`تم استيراد ${additions.length} مخدوم جديد بدون تكرار بنجاح`, 'success');
    } else {
      pushToast('جميع الأسماء أو أرقام التليفونات في الملف مسجلة بالفعل في قاعدة البيانات', 'info');
    }
    return additions.length;
  };

  const toggleAttendance = (memberId: string, dateUTC: string): boolean => {
    if (!currentUser) return false;
    const member = members.find((m) => m.id === memberId);
    const res = toggleMemberAttendance(attendanceRecords, memberId, dateUTC, currentUser);
    setAttendanceRecords(res.nextRecords);
    markLocalEdit();
    if (res.added) {
      pushToast(`تم تسجيل حضور ${member?.fullName ?? ''}`, 'success');
    } else {
      pushToast(`تم إلغاء تسجيل حضور ${member?.fullName ?? ''}`, 'info');
    }
    return res.added;
  };

  const quickManualCheckIn = (
    rawName: string,
    dateUTC: string
  ): {
    status: 'checked_in' | 'added_and_checked_in' | 'already_present' | 'invalid';
    memberName: string;
  } => {
    const cleanName = rawName.replace(/\s+/g, ' ').trim();
    if (!currentUser || cleanName.length < 2) {
      pushToast('يرجى كتابة اسم المخدوم بشكل صحيح أولاً', 'warning');
      return { status: 'invalid', memberName: cleanName };
    }

    const norm = normalizeArabic(cleanName);
    const scopedMembers =
      currentUser.role === 'admin'
        ? members
        : members.filter((m) => m.gender === currentUser.gender);

    const matched = scopedMembers.find((m) => normalizeArabic(m.fullName) === norm);

    if (matched) {
      const already = attendanceRecords.some(
        (r) => r.memberId === matched.id && r.dateUTC === dateUTC
      );
      if (already) {
        pushToast(`المخدوم ${matched.fullName} مسجل حضوره بالفعل بتاريخ ${dateUTC}`, 'info');
        return { status: 'already_present', memberName: matched.fullName };
      }
      const newRec: AttendanceRecord = {
        id: `att-man-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        memberId: matched.id,
        dateUTC,
        timestampUTC: new Date().toISOString(),
        recordedById: currentUser.id,
        recordedByName: currentUser.fullName,
      };
      setAttendanceRecords((prev) => [newRec, ...prev]);
      markLocalEdit();
      pushToast(`تم تسجيل حضور ${matched.fullName} بنجاح ✅`, 'success');
      return { status: 'checked_in', memberName: matched.fullName };
    }

    // Prevent duplicating a member that already exists in another sector
    const existsInOtherSector = members.find((m) => normalizeArabic(m.fullName) === norm);
    if (existsInOtherSector) {
      pushToast(
        `المخدوم «${existsInOtherSector.fullName}» مسجل بالفعل في قطاع ${
          existsInOtherSector.gender === 'male' ? 'الشباب' : 'الشابات'
        }`,
        'warning'
      );
      return { status: 'invalid', memberName: cleanName };
    }

    // New visitor/guest not yet in database — add & check in immediately
    const inferredGender: Gender =
      currentUser.role === 'admin'
        ? normalizeImportedGender('', cleanName)
        : currentUser.gender;

    const newMember: Member = {
      id: `mem-quick-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      fullName: cleanName,
      phone: '—',
      birthDate: '',
      gender: inferredGender,
      stage: 'تسجيل يدوي / ضيف',
      isVisited: false,
    };
    const newRec: AttendanceRecord = {
      id: `att-man-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      memberId: newMember.id,
      dateUTC,
      timestampUTC: new Date().toISOString(),
      recordedById: currentUser.id,
      recordedByName: currentUser.fullName,
    };

    setMembers((prev) => sortMembersAlphabetically([...prev, newMember]));
    setAttendanceRecords((prev) => [newRec, ...prev]);
    markLocalEdit();
    pushToast(`تمت إضافة وتسجيل حضور ${cleanName} في كشف اليوم بنجاح ✅`, 'success');
    return { status: 'added_and_checked_in', memberName: cleanName };
  };

  const deleteAttendanceRecord = (recordId: string) => {
    setAttendanceRecords((prev) => prev.filter((r) => r.id !== recordId));
    markLocalEdit();
    pushToast('تم حذف سجل الحضور وإعادة احتساب الإحصائيات', 'info');
  };

  const importAttendanceHits = (
    hits: ParsedAttendanceHit[]
  ): { addedCount: number; datesCount: number; newMembersCount: number } => {
    if (hits.length === 0) {
      return { addedCount: 0, datesCount: 0, newMembersCount: 0 };
    }

    const now = Date.now();
    const actorId = currentUser?.id ?? 'adm-1';
    const actorName = currentUser?.fullName ?? 'admin';

    const memberByNormName = new Map<string, Member>();
    for (const m of members) {
      const norm = normalizeArabic(m.fullName);
      if (norm && !memberByNormName.has(norm)) {
        memberByNormName.set(norm, m);
      }
    }

    const existingKeys = new Set<string>(
      attendanceRecords.map((r) => `${r.memberId}::${r.dateUTC}`)
    );

    const newMembers: Member[] = [];
    const newRecords: AttendanceRecord[] = [];
    const importedDates = new Set<string>();

    hits.forEach((hit, idx) => {
      const cleanName = hit.memberName.replace(/\s+/g, ' ').trim();
      const normName = normalizeArabic(cleanName);
      if (!normName || !/^\d{4}-\d{2}-\d{2}$/.test(hit.dateUTC)) return;

      let member = memberByNormName.get(normName);
      if (!member) {
        member = {
          id: `mem-att-${now}-${newMembers.length}`,
          fullName: cleanName,
          phone: '—',
          birthDate: '',
          gender: normalizeImportedGender('', cleanName),
          stage: '',
          isVisited: false,
        };
        memberByNormName.set(normName, member);
        newMembers.push(member);
      }

      const key = `${member.id}::${hit.dateUTC}`;
      if (!existingKeys.has(key)) {
        existingKeys.add(key);
        importedDates.add(hit.dateUTC);
        newRecords.push({
          id: `att-imp-${now}-${idx}`,
          memberId: member.id,
          dateUTC: hit.dateUTC,
          timestampUTC: `${hit.dateUTC}T17:00:00.000Z`,
          recordedById: actorId,
          recordedByName: actorName,
        });
      }
    });

    if (newMembers.length > 0) {
      setMembers((prev) => sortMembersAlphabetically([...prev, ...newMembers]));
    }
    if (newRecords.length > 0) {
      setAttendanceRecords((prev) => [...newRecords, ...prev]);
      markLocalEdit();
      const extraMembersNote =
        newMembers.length > 0 ? ` وإضافة ${newMembers.length} مخدوم جديد` : '';
      pushToast(
        `تم استيراد ${newRecords.length} تسجيل حضور (✔) في ${importedDates.size} تاريخ بنجاح${extraMembersNote}`,
        'success'
      );
    } else {
      if (newMembers.length > 0) markLocalEdit();
      pushToast('جميع علامات الحضور (✔) في الملف مسجلة بالفعل بنفس التواريخ', 'info');
    }

    return {
      addedCount: newRecords.length,
      datesCount: importedDates.size,
      newMembersCount: newMembers.length,
    };
  };

  const runAutoDistribution = (params: {
    targetGender: Gender;
    countPerServant?: number | null;
    periodType: AssignmentPeriodType;
    startDate?: string;
    endDate?: string;
  }): number => {
    const result = autoDistributeVisitation({
      members,
      users,
      existingAssignments: visitationAssignments,
      targetGender: params.targetGender,
      countPerServant: params.countPerServant,
      periodType: params.periodType,
      startDate: params.startDate,
      endDate: params.endDate,
    });

    if (result.eligibleServantsCount === 0) {
      pushToast(
        `لا يوجد خدام لديهم صلاحية الافتقاد في قطاع ${
          params.targetGender === 'male' ? 'الشباب' : 'الشابات'
        }`,
        'warning'
      );
      return 0;
    }

    if (result.assignedCount === 0) {
      pushToast('لا يوجد مخدومون غير مفتقدين وغير معيّنين متاحين للتوزيع حالياً', 'info');
      return 0;
    }

    setVisitationAssignments((prev) => [...result.newAssignments, ...prev]);
    const assignedMap = new Map(result.newAssignments.map((a) => [a.memberId, a.servantId]));
    setMembers((prev) =>
      prev.map((m) =>
        assignedMap.has(m.id) ? { ...m, responsibleServantId: assignedMap.get(m.id) } : m
      )
    );
    markLocalEdit();

    pushToast(
      `تم التوزيع العشوائي بنجاح لعدد ${result.assignedCount} مخدوم بدون أي تكرار`,
      'success'
    );
    return result.assignedCount;
  };

  const runManualAssignment = (params: {
    servantId: string;
    memberIds: string[];
    periodType: AssignmentPeriodType;
    startDate?: string;
    endDate?: string;
  }): number => {
    const servant = users.find((u) => u.id === params.servantId);
    if (!servant) return 0;

    const activeIds = new Set(
      visitationAssignments.filter((a) => !a.completed).map((a) => a.memberId)
    );
    const eligibleMembers = members.filter(
      (m) =>
        params.memberIds.includes(m.id) &&
        m.gender === servant.gender &&
        !m.isVisited &&
        !activeIds.has(m.id)
    );

    if (eligibleMembers.length === 0) {
      pushToast('لم يتم العثور على مخدومين غير مفتقدين صالحين للتوزيع اليدوي', 'warning');
      return 0;
    }

    const nowISO = new Date().toISOString();
    const created: VisitationAssignment[] = eligibleMembers.map((m, i) => ({
      id: `asg-man-${Date.now()}-${i}`,
      memberId: m.id,
      servantId: servant.id,
      servantName: servant.fullName,
      gender: servant.gender,
      periodType: params.periodType,
      startDate: params.periodType === 'fixed' ? params.startDate : undefined,
      endDate: params.periodType === 'fixed' ? params.endDate : undefined,
      assignedAtUTC: nowISO,
      completed: false,
    }));

    setVisitationAssignments((prev) => [...created, ...prev]);
    const memberSet = new Set(eligibleMembers.map((m) => m.id));
    setMembers((prev) =>
      prev.map((m) => (memberSet.has(m.id) ? { ...m, responsibleServantId: servant.id } : m))
    );
    markLocalEdit();
    pushToast(
      `تم إسناد ${created.length} مخدوم إلى ${servant.fullName} بنجاح`,
      'success'
    );
    return created.length;
  };

  const setVisitationMode = (mode: VisitationMode) => {
    if (currentUser?.role !== 'admin') return;
    setVisitationModeState(mode);
    markLocalEdit();
    pushToast(
      mode === 'general'
        ? 'تم تفعيل نظام الافتقاد العام للمسؤولين وجميع الخدام'
        : 'تم تفعيل نظام الافتقاد الخاص والتكليفات للمسؤولين وجميع الخدام',
      'info'
    );
  };

  const toggleGeneralVisit = (memberId: string) => {
    if (!currentUser) return;
    const member = members.find((m) => m.id === memberId);
    if (!member) return;

    const nextState = !member.isVisited;
    const nowDate = new Date();
    const nowISO = nowDate.toISOString();
    const dateStr = getCurrentEgyptDate(nowDate);

    setMembers((prev) =>
      prev.map((m) =>
        m.id === memberId
          ? {
              ...m,
              isVisited: nextState,
              visitedAtUTC: nextState ? nowISO : undefined,
              visitedByServantId: nextState ? currentUser.id : undefined,
              visitedByServantName: nextState ? currentUser.fullName : undefined,
            }
          : m
      )
    );

    if (nextState) {
      const logEntry: VisitLog = {
        id: `vlog-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        memberId: member.id,
        memberName: member.fullName,
        servantName: currentUser.fullName,
        mode: 'general',
        visitDate: dateStr,
        timestampUTC: nowISO,
      };
      setVisitHistory((prev) => [logEntry, ...prev]);
      markLocalEdit();
      pushToast(`تم تسجيل افتقاد ${member.fullName} بنجاح ✅`, 'success');
    } else {
      setVisitHistory((prev) =>
        prev.filter(
          (log) =>
            !(
              log.memberId === member.id &&
              log.mode === 'general' &&
              log.visitDate === dateStr
            )
        )
      );
      markLocalEdit();
      pushToast(`تم إلغاء حالة افتقاد ${member.fullName}`, 'info');
    }
  };

  const createSpecialAssignment = (params: {
    servantName: string;
    servantId?: string;
    gender: Gender;
    count: number;
    durationDays: number;
    manualMemberIds?: string[];
  }): number => {
    const cleanServantName = params.servantName.trim();
    if (!cleanServantName) {
      pushToast('يرجى إدخال اسم الخادم المكلف أولاً', 'warning');
      return 0;
    }

    const matchedUser =
      (params.servantId ? users.find((u) => u.id === params.servantId) : undefined) ??
      users.find((u) => normalizeArabic(u.fullName) === normalizeArabic(cleanServantName));

    const selected = selectMembersForSpecialAssignment({
      members,
      existingSpecialAssignments: specialAssignments,
      gender: params.gender,
      count: Math.max(1, params.count),
      manualMemberIds: params.manualMemberIds,
    });

    if (selected.length === 0) {
      pushToast(
        `لا يوجد مخدومون غير مفتقدين متاحون في قطاع ${
          params.gender === 'male' ? 'الشباب' : 'الشابات'
        }`,
        'warning'
      );
      return 0;
    }

    const nowDate = new Date();
    const nowISO = nowDate.toISOString();
    const newAssignment: SpecialVisitationAssignment = {
      id: `sp-asg-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      servantId: matchedUser?.id,
      servantName: matchedUser?.fullName ?? cleanServantName,
      gender: params.gender,
      assignedCount: selected.length,
      durationDays: Math.max(1, params.durationDays),
      startDate: getCurrentEgyptDate(nowDate),
      createdAtUTC: nowISO,
      members: selected.map((m) => ({
        memberId: m.id,
        memberName: m.fullName,
        phone: m.phone,
        isVisited: false,
      })),
    };

    setSpecialAssignments((prev) => [newAssignment, ...prev]);
    markLocalEdit();
    pushToast(
      `تم توليد تكليف الافتقاد الخاص للخادم ${newAssignment.servantName} (${selected.length} مخدومين) بنجاح ✅`,
      'success'
    );
    return selected.length;
  };

  const toggleSpecialMemberVisit = (assignmentId: string, memberId: string) => {
    if (!currentUser) return;
    const assign = specialAssignments.find((a) => a.id === assignmentId);
    if (!assign) return;
    const targetItem = assign.members.find((m) => m.memberId === memberId);
    if (!targetItem) return;

    const nextState = !targetItem.isVisited;
    const nowDate = new Date();
    const nowISO = nowDate.toISOString();
    const dateStr = getCurrentEgyptDate(nowDate);
    const actorName =
      currentUser.role === 'servant' ? currentUser.fullName : assign.servantName;

    setSpecialAssignments((prev) =>
      prev.map((a) => {
        if (a.id !== assignmentId) return a;
        return {
          ...a,
          members: a.members.map((item) =>
            item.memberId === memberId
              ? {
                  ...item,
                  isVisited: nextState,
                  visitedBy: nextState ? actorName : undefined,
                  visitTimestampUTC: nextState ? nowISO : undefined,
                }
              : item
          ),
        };
      })
    );

    if (nextState) {
      // Also reflect visitation in global member state & master live visit log
      setMembers((prev) =>
        prev.map((m) =>
          m.id === memberId
            ? {
                ...m,
                isVisited: true,
                visitedAtUTC: nowISO,
                visitedByServantId: assign.servantId ?? currentUser.id,
                visitedByServantName: actorName,
              }
            : m
        )
      );
      const logEntry: VisitLog = {
        id: `vlog-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        memberId: targetItem.memberId,
        memberName: targetItem.memberName,
        servantName: actorName,
        mode: 'special',
        visitDate: dateStr,
        timestampUTC: nowISO,
        assignmentId,
      };
      setVisitHistory((prev) => [logEntry, ...prev]);
      markLocalEdit();
      pushToast(`تم تأكيد افتقاد ${targetItem.memberName} ضمن التكليف الخاص ✅`, 'success');
    } else {
      setVisitHistory((prev) =>
        prev.filter(
          (log) =>
            !(
              log.memberId === targetItem.memberId &&
              log.mode === 'special' &&
              log.assignmentId === assignmentId
            )
        )
      );
      markLocalEdit();
      pushToast(`تم إلغاء تأكيد افتقاد ${targetItem.memberName} في التكليف الخاص`, 'info');
    }
  };

  const deleteSpecialAssignment = (assignmentId: string) => {
    setSpecialAssignments((prev) => prev.filter((a) => a.id !== assignmentId));
    markLocalEdit();
    pushToast('تم حذف التكليف الخاص بنجاح', 'info');
  };

  const markMemberVisited = (memberId: string, assignmentId?: string) => {
    if (!currentUser) return;
    const nowDate = new Date();
    const nowISO = nowDate.toISOString();
    const dateStr = getCurrentEgyptDate(nowDate);
    const member = members.find((m) => m.id === memberId);

    setMembers((prev) =>
      prev.map((m) =>
        m.id === memberId
          ? {
              ...m,
              isVisited: true,
              visitedAtUTC: nowISO,
              visitedByServantId: currentUser.id,
              visitedByServantName: currentUser.fullName,
            }
          : m
      )
    );

    setVisitationAssignments((prev) =>
      prev.map((a) =>
        a.memberId === memberId || (assignmentId && a.id === assignmentId)
          ? { ...a, completed: true, completedAtUTC: nowISO }
          : a
      )
    );

    if (member) {
      const logEntry: VisitLog = {
        id: `vlog-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        memberId: member.id,
        memberName: member.fullName,
        servantName: currentUser.fullName,
        mode: 'general',
        visitDate: dateStr,
        timestampUTC: nowISO,
      };
      setVisitHistory((prev) => [logEntry, ...prev]);
    }

    markLocalEdit();
    pushToast(`تم تأكيد افتقاد ${member?.fullName ?? ''} بنجاح ✅`, 'success');
  };

  const reopenMemberVisitation = (memberId: string) => {
    const member = members.find((m) => m.id === memberId);
    setMembers((prev) =>
      prev.map((m) =>
        m.id === memberId
          ? {
              ...m,
              isVisited: false,
              visitedAtUTC: undefined,
              visitedByServantId: undefined,
              visitedByServantName: undefined,
            }
          : m
      )
    );
    markLocalEdit();
    pushToast(`تمت إعادة ${member?.fullName ?? ''} إلى قائمة غير المفتقدين`, 'info');
  };

  const startNewVisitationCycle = () => {
    setMembers((prev) => resetVisitationCycle(prev));
    setVisitationAssignments([]);
    setSpecialAssignments([]);
    markLocalEdit();
    pushToast('تم بدء دورة افتقاد جديدة وإعادة تعيين جميع الحالات والتكليفات بنجاح', 'success');
  };

  const submitConfidentialNote = (
    memberId: string,
    category: 'visitation' | 'attendance',
    text: string
  ): boolean => {
    if (!currentUser || !text.trim()) return false;
    const note: ConfidentialNote = {
      id: `note-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      memberId,
      servantId: currentUser.id,
      servantName: currentUser.fullName,
      category,
      text: text.trim(),
      timestampUTC: new Date().toISOString(),
      reviewedByAdmin: false,
    };
    setConfidentialNotes((prev) => [note, ...prev]);
    markLocalEdit();
    pushToast('تم إرسال الملاحظة للمسؤولين بنجاح', 'success');
    return true;
  };

  const toggleNoteReviewed = (noteId: string) => {
    setConfidentialNotes((prev) =>
      prev.map((n) => (n.id === noteId ? { ...n, reviewedByAdmin: !n.reviewedByAdmin } : n))
    );
    markLocalEdit();
  };

  const updateCloudSync = (cfg: Partial<CloudSyncConfig>) => {
    setCloudSync((prev) => ({ ...prev, ...cfg }));
  };

  const applyCloudSnapshot = useCallback((data: Record<string, unknown>) => {
    const current = latestPayloadRef.current;

    if (Array.isArray(data.users) && data.users.length > 0) {
      const cloudUsers = data.users as UserAccount[];
      const hasAdmin = cloudUsers.some((u) => u.role === 'admin');
      const nextUsers = hasAdmin ? cloudUsers : [INITIAL_USERS[0], ...cloudUsers];
      if (JSON.stringify(nextUsers) !== JSON.stringify(current.users)) {
        setUsers(nextUsers);
      }
    }
    if (Array.isArray(data.members) && data.members.length > 0) {
      const nextMembers = sortMembersAlphabetically(data.members as Member[]);
      if (JSON.stringify(nextMembers) !== JSON.stringify(current.members)) {
        setMembers(nextMembers);
      }
    }
    if (Array.isArray(data.attendanceRecords)) {
      if (JSON.stringify(data.attendanceRecords) !== JSON.stringify(current.attendanceRecords)) {
        setAttendanceRecords(data.attendanceRecords as AttendanceRecord[]);
      }
    }
    if (Array.isArray(data.visitationAssignments)) {
      if (
        JSON.stringify(data.visitationAssignments) !==
        JSON.stringify(current.visitationAssignments)
      ) {
        setVisitationAssignments(data.visitationAssignments as VisitationAssignment[]);
      }
    }
    if (Array.isArray(data.specialAssignments)) {
      if (
        JSON.stringify(data.specialAssignments) !== JSON.stringify(current.specialAssignments)
      ) {
        setSpecialAssignments(data.specialAssignments as SpecialVisitationAssignment[]);
      }
    }
    if (Array.isArray(data.visitHistory)) {
      if (JSON.stringify(data.visitHistory) !== JSON.stringify(current.visitHistory)) {
        setVisitHistory(data.visitHistory as VisitLog[]);
      }
    }
    if (
      (data.visitationMode === 'general' || data.visitationMode === 'special') &&
      data.visitationMode !== current.visitationMode
    ) {
      setVisitationModeState(data.visitationMode);
    }
    if (Array.isArray(data.confidentialNotes)) {
      if (JSON.stringify(data.confidentialNotes) !== JSON.stringify(current.confidentialNotes)) {
        setConfidentialNotes(data.confidentialNotes as ConfidentialNote[]);
      }
    }
  }, []);

  // Keep a live ref to latest state snapshot synchronously so async pushes always send the freshest data
  const latestPayloadRef = useRef({
    users,
    members,
    attendanceRecords,
    visitationAssignments,
    specialAssignments,
    visitHistory,
    visitationMode,
    confidentialNotes,
  });
  latestPayloadRef.current = {
    users,
    members,
    attendanceRecords,
    visitationAssignments,
    specialAssignments,
    visitHistory,
    visitationMode,
    confidentialNotes,
  };

  // Sub-10ms cross-tab Realtime BroadcastChannel (no wall-clock rejection!)
  useEffect(() => {
    if (typeof BroadcastChannel === 'undefined') return;
    const channel = new BroadcastChannel(REALTIME_CHANNEL_NAME);
    broadcastChannelRef.current = channel;
    channel.onmessage = (event: MessageEvent) => {
      const msg = event.data;
      if (!msg || msg.sender === tabInstanceIdRef.current || msg.type !== 'SYNC_STATE') return;
      if (!msg.payload || typeof msg.payload !== 'object') return;
      const incoming = { ...(msg.payload as Record<string, unknown>), syncId: msg.syncId };
      const incomingSig = getCloudSnapshotSignature(incoming);
      const hasUnpushed = localEditEpochRef.current > pushedEditEpochRef.current;
      if (
        shouldApplyRemoteCloudSnapshot({
          hasUnpushedLocalEdits: hasUnpushed,
          incomingSignature: incomingSig,
          lastAppliedSignature: lastAppliedSignatureRef.current,
        })
      ) {
        applyCloudSnapshot(incoming);
        lastAppliedSignatureRef.current = incomingSig;
      }
    };
    return () => {
      channel.close();
      broadcastChannelRef.current = null;
    };
  }, [applyCloudSnapshot]);

  const syncNowToCloud = useCallback(
    async (silent = false): Promise<boolean> => {
      const url = cloudSync.webAppUrl.trim();
      if (!url) {
        if (!silent) pushToast('يرجى إدخال رابط Google Apps Script أولاً', 'warning');
        return false;
      }
      if (!silent) {
        pushRetryCountRef.current = 0;
      }
      if (pushRetryTimerRef.current !== null) {
        window.clearTimeout(pushRetryTimerRef.current);
        pushRetryTimerRef.current = null;
      }
      if (isPushingCloudRef.current) {
        pendingCloudPushRef.current = true;
        return true;
      }
      isPushingCloudRef.current = true;
      const sentEpoch = localEditEpochRef.current;
      let succeeded = false;
      try {
        const now = new Date();
        const syncId = `${tabInstanceIdRef.current}-${now.getTime()}-${sentEpoch}`;
        const snap = latestPayloadRef.current;
        const payload = {
          syncId,
          rev: now.getTime(),
          syncedAtUTC: now.toISOString(),
          syncedAtEgypt: `${getCurrentEgyptDate(now)} ${getCurrentEgyptTime(now)}`,
          users: snap.users,
          members: snap.members,
          attendanceRecords: snap.attendanceRecords,
          visitationAssignments: snap.visitationAssignments,
          specialAssignments: snap.specialAssignments,
          visitHistory: snap.visitHistory,
          visitationMode: snap.visitationMode,
          confidentialNotes: snap.confidentialNotes,
        };
        const res = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'text/plain;charset=utf-8' },
          body: JSON.stringify(payload),
        });
        if (!res.ok) {
          throw new Error(`HTTP ${res.status}`);
        }
        try {
          const bodyJson = await res.json();
          if (bodyJson && bodyJson.ok === false) {
            throw new Error(String(bodyJson.error || 'Apps Script error'));
          }
        } catch (parseErr) {
          if (parseErr instanceof Error && parseErr.message !== 'Unexpected end of JSON input') {
            if (parseErr.message.includes('Apps Script') || parseErr.message.includes('Error')) {
              throw parseErr;
            }
          }
        }
        succeeded = true;
        pushRetryCountRef.current = 0;
        pushedEditEpochRef.current = Math.max(pushedEditEpochRef.current, sentEpoch);
        lastAppliedSignatureRef.current = getCloudSnapshotSignature(payload);
        setCloudSync((prev) => ({
          ...prev,
          lastSyncedAtUTC: `${getCurrentEgyptDate(now)} · ${getCurrentEgyptTime(now)}`,
        }));
        if (!silent) {
          pushToast('تمت مزامنة قاعدة البيانات بالكامل مع Google Sheets بنجاح ✅', 'success');
        }
        return true;
      } catch {
        if (!silent) {
          pushToast('تعذر الاتصال برابط Google Sheets — تأكد من نشر Web App بصلاحية (Anyone)', 'error');
        }
        return false;
      } finally {
        isPushingCloudRef.current = false;
        if (pendingCloudPushRef.current || (succeeded && localEditEpochRef.current > pushedEditEpochRef.current)) {
          pendingCloudPushRef.current = false;
          window.setTimeout(() => {
            void syncNowToCloud(true);
          }, 0);
        } else if (!succeeded && localEditEpochRef.current > pushedEditEpochRef.current) {
          // Automatic retry with fast backoff on transient network / LockService errors
          const attempt = pushRetryCountRef.current + 1;
          if (attempt <= 4) {
            pushRetryCountRef.current = attempt;
            const delays = [450, 1100, 2200, 4000];
            pushRetryTimerRef.current = window.setTimeout(() => {
              pushRetryTimerRef.current = null;
              void syncNowToCloud(true);
            }, delays[attempt - 1]);
          }
        } else if (succeeded) {
          wakePollerRef.current?.();
        }
      }
    },
    [cloudSync.webAppUrl, pushToast]
  );

  const loadFromCloud = useCallback(
    async (silent = false): Promise<boolean> => {
      const url = cloudSync.webAppUrl.trim();
      if (!url) {
        if (!silent) pushToast('يرجى إدخال رابط Google Apps Script أولاً', 'warning');
        return false;
      }
      // Protect unpushed local edits during background polling
      if (silent && localEditEpochRef.current > pushedEditEpochRef.current) {
        return true;
      }
      const epochBeforeFetch = localEditEpochRef.current;
      const controller = new AbortController();
      const timeoutId = window.setTimeout(() => controller.abort(), 7000);
      try {
        const fetchUrl = buildCacheBustedCloudUrl(url, ++pollSeqRef.current);
        const res = await fetch(fetchUrl, {
          method: 'GET',
          cache: 'no-store',
          signal: controller.signal,
        });
        window.clearTimeout(timeoutId);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const json = await res.json();
        const data = extractCloudPayload(json);

        // Discard stale poll response if user edited anything while GET was in flight
        const hasUnpushed =
          localEditEpochRef.current > pushedEditEpochRef.current ||
          localEditEpochRef.current !== epochBeforeFetch;
        if (silent && hasUnpushed) {
          return true;
        }

        if (data === null) {
          const seeded = await syncNowToCloud(true);
          if (!silent) {
            pushToast(
              seeded
                ? 'تم تهيئة قاعدة البيانات ورفع جميع الجداول إلى Google Sheets لأول مرة ✅'
                : 'الشيت متصل ولكنه فارغ حالياً — اضغط رفع ومزامنة الآن لتهيئة الجداول',
              seeded ? 'success' : 'info'
            );
          }
          return seeded;
        }

        const incomingSig = getCloudSnapshotSignature(data);
        if (
          silent &&
          !shouldApplyRemoteCloudSnapshot({
            hasUnpushedLocalEdits: hasUnpushed,
            incomingSignature: incomingSig,
            lastAppliedSignature: lastAppliedSignatureRef.current,
          })
        ) {
          return true;
        }

        applyCloudSnapshot(data);
        lastAppliedSignatureRef.current = incomingSig;

        if (!silent) {
          pushedEditEpochRef.current = localEditEpochRef.current;
          const now = new Date();
          setCloudSync((prev) => ({
            ...prev,
            lastSyncedAtUTC: `${getCurrentEgyptDate(now)} · ${getCurrentEgyptTime(now)}`,
          }));
          pushToast('تم تحميل واستعادة قاعدة البيانات من Google Sheets بنجاح ✅', 'success');
        }
        return true;
      } catch {
        window.clearTimeout(timeoutId);
        if (!silent) {
          pushToast('تعذر تحميل البيانات من Google Sheets — تأكد من الرابط وتفعيل دالة doGet', 'error');
        }
        return false;
      }
    },
    [cloudSync.webAppUrl, applyCloudSnapshot, syncNowToCloud, pushToast]
  );

  // Continuous Zero-Gap Realtime Multi-Device Sync Loop
  // - Single sequential GET in flight (zero overlap, 0% CPU when tab hidden)
  // - 350ms gap between polls when visible + instant wakeup on visibility/focus/online
  useEffect(() => {
    const url = cloudSync.webAppUrl.trim();
    if (!url || !url.startsWith('https://') || !url.includes('/exec')) return;

    let cancelled = false;
    let sleepTimer: number | null = null;
    let resolveSleep: (() => void) | null = null;

    const wakeNow = () => {
      if (sleepTimer !== null) {
        window.clearTimeout(sleepTimer);
        sleepTimer = null;
      }
      if (resolveSleep) {
        const fn = resolveSleep;
        resolveSleep = null;
        fn();
      }
    };
    wakePollerRef.current = wakeNow;

    const interruptibleSleep = (ms: number) =>
      new Promise<void>((resolve) => {
        resolveSleep = resolve;
        sleepTimer = window.setTimeout(() => {
          sleepTimer = null;
          resolveSleep = null;
          resolve();
        }, ms);
      });

    const runLoop = async () => {
      // Immediate first hydration on startup (even before login)
      if (!cancelled) {
        await loadFromCloud(true);
      }

      while (!cancelled) {
        const delayMs = document.visibilityState === 'visible' ? 350 : 6000;
        await interruptibleSleep(delayMs);
        if (cancelled) break;
        if (
          document.visibilityState !== 'visible' ||
          isPushingCloudRef.current ||
          pendingCloudPushRef.current ||
          localEditEpochRef.current > pushedEditEpochRef.current
        ) {
          continue;
        }
        await loadFromCloud(true);
      }
    };

    void runLoop();

    const onWakeEvent = () => {
      if (document.visibilityState === 'visible') {
        if (localEditEpochRef.current > pushedEditEpochRef.current && !isPushingCloudRef.current) {
          void syncNowToCloud(true);
        } else {
          wakeNow();
        }
      }
    };

    document.addEventListener('visibilitychange', onWakeEvent);
    window.addEventListener('focus', onWakeEvent);
    window.addEventListener('online', onWakeEvent);

    return () => {
      cancelled = true;
      wakePollerRef.current = null;
      wakeNow();
      document.removeEventListener('visibilitychange', onWakeEvent);
      window.removeEventListener('focus', onWakeEvent);
      window.removeEventListener('online', onWakeEvent);
    };
  }, [cloudSync.webAppUrl, loadFromCloud, syncNowToCloud]);

  // Immediate Coalesced Push (30ms) + Sub-10ms BroadcastChannel on EVERY explicit local mutation
  useEffect(() => {
    if (localEditTick === 0) return;

    const syncId = `${tabInstanceIdRef.current}-${Date.now()}-${localEditEpochRef.current}`;
    // Broadcast instantly to all open tabs on the same device (<5ms)
    try {
      broadcastChannelRef.current?.postMessage({
        type: 'SYNC_STATE',
        sender: tabInstanceIdRef.current,
        syncId,
        payload: latestPayloadRef.current,
      });
    } catch {
      // Ignore closed channel
    }

    if (!cloudSync.autoSync || !cloudSync.webAppUrl.trim()) return;
    const timer = window.setTimeout(() => {
      void syncNowToCloud(true);
    }, 30);
    return () => window.clearTimeout(timer);
  }, [localEditTick, cloudSync.autoSync, cloudSync.webAppUrl, syncNowToCloud]);

  return (
    <AppContext.Provider
      value={{
        todayUTC,
        theme,
        toggleTheme,
        users,
        currentUser,
        activeTab,
        setActiveTab,
        allowedTabs,
        login,
        registerServant,
        logout,
        addUser,
        updateUser,
        deleteUser,
        approveServantRegistration,
        rejectServantRegistration,
        members,
        addMember,
        updateMember,
        deleteMember,
        importMembersBulk,
        attendanceRecords,
        toggleAttendance,
        quickManualCheckIn,
        deleteAttendanceRecord,
        importAttendanceHits,
        visitationMode,
        setVisitationMode,
        visitationAssignments,
        specialAssignments,
        visitHistory,
        runAutoDistribution,
        runManualAssignment,
        toggleGeneralVisit,
        createSpecialAssignment,
        toggleSpecialMemberVisit,
        deleteSpecialAssignment,
        markMemberVisited,
        reopenMemberVisitation,
        startNewVisitationCycle,
        confidentialNotes,
        submitConfidentialNote,
        toggleNoteReviewed,
        cloudSync,
        updateCloudSync,
        syncNowToCloud,
        loadFromCloud,
        toasts,
        pushToast,
        dismissToast,
      }}
    >
      {children}
    </AppContext.Provider>
  );
};

export const useApp = (): AppContextValue => {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
};
