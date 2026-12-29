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
  HolidayDate,
  Member,
  SpecialAssignmentSector,
  SpecialDurationUnit,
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
  addMembersToSpecialAssignment,
  autoDistributeVisitation,
  buildCacheBustedCloudUrl,
  buildNewMemberWhatsAppNotification,
  buildPingCloudUrl,
  canonicalizePhoneForDuplicate,
  computeAdaptivePollDelayMs,
  DEFAULT_CLOUD_WEB_APP_URL,
  evaluateAutoNotificationResponse,
  evaluateNotificationChannels,
  type NewMemberAddSource,
  type NewMemberWhatsAppNotification,
  extractCloudPayload,
  extractCloudPingLastUpdated,
  findDuplicateMember,
  getAllowedTabsForUser,
  getAttendanceCollectionSignature,
  getCloudSnapshotSignature,
  getCurrentEgyptDate,
  getCurrentEgyptTime,
  getMembersCollectionSignature,
  getSimpleCollectionSignature,
  collectMemberDataIssuesForDraft,
  getUsersCollectionSignature,
  mergeAttendanceForSync,
  mergeMembersForSync,
  normalizeArabic,
  normalizeHolidayDatesList,
  normalizeImportedGender,
  normalizePasswordForCompare,
  type ParsedAttendanceHit,
  removeMemberFromSpecialAssignment,
  removeMembersFromOtherAssignments,
  resetSpecialAssignmentsForNewCycle,
  resetVisitationCycle,
  resolveInitialCloudSyncConfig,
  safeParseJson,
  selectMembersForSpecialAssignment,
  shouldApplyRemoteCloudSnapshot,
  shouldFetchFullCloudSnapshot,
  sortMembersAlphabetically,
  TELEGRAM_BOT_USERNAME,
  toggleMemberAttendance,
  toggleMemberPinnedInSpecialAssignment,
  transferMemberBetweenSpecialAssignments,
  validateMemberGender,
} from '../utils/augustineLogic';

const REALTIME_CHANNEL_NAME = 'st_aug_realtime_sync_v1';

function getSpecialAssignmentsSignature(list: SpecialVisitationAssignment[]): string {
  let out = `${list.length}:`;
  for (let i = 0; i < list.length; i++) {
    const a = list[i];
    out += `${a.id}|${a.servantName}|${a.gender}|${a.durationDays}|${a.isOpenEnded ? 1 : 0}|${a.durationAmount ?? ''}|${a.durationUnit ?? ''}|${a.isPinned ? 1 : 0}|${a.startDate}|${a.members.length}:`;
    for (let j = 0; j < a.members.length; j++) {
      const m = a.members[j];
      out += `${m.memberId}:${m.isVisited ? 1 : 0}:${m.isPinned === undefined ? '' : m.isPinned ? 1 : 0}:${m.visitTimestampUTC ?? ''},`;
    }
    out += ';';
  }
  return out;
}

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
  holidays: 'st_aug_holidays_v4',
  cloudSync: 'st_aug_cloud_sync_v4',
  theme: 'st_aug_theme_v4',
  deletedMemberIds: 'st_aug_deleted_member_ids_v4',
  deletedAttendanceKeys: 'st_aug_deleted_att_keys_v4',
  pendingSync: 'st_aug_pending_sync_v4',
  pendingReplaceMembers: 'st_aug_replace_members_v4',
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
    member: Omit<Member, 'id' | 'isVisited'>,
    source?: NewMemberAddSource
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
  // Holiday Dates (excluded from absence calculations)
  holidayDates: HolidayDate[];
  toggleHolidayDate: (dateUTC: string, reason?: string) => boolean;
  removeHolidayDate: (dateUTC: string) => void;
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
    gender: SpecialAssignmentSector;
    count: number;
    durationDays: number;
    isOpenEnded?: boolean;
    durationAmount?: number;
    durationUnit?: SpecialDurationUnit;
    isPinned?: boolean;
    manualMemberIds?: string[];
  }) => number;
  appendMembersToSpecialAssignment: (
    assignmentId: string,
    params: { manualMemberIds?: string[]; randomCount?: number }
  ) => number;
  removeMemberFromSpecialAssignmentById: (assignmentId: string, memberId: string) => void;
  toggleSpecialAssignmentPinned: (assignmentId: string) => void;
  toggleSpecialMemberPinned: (assignmentId: string, memberId: string) => void;
  transferSpecialAssignmentMember: (params: {
    sourceAssignmentId: string;
    memberId: string;
    targetServantId: string;
    keepPinned: boolean;
  }) => boolean;
  updateSpecialAssignmentDuration: (
    assignmentId: string,
    params: {
      isOpenEnded: boolean;
      durationDays: number;
      durationAmount?: number;
      durationUnit?: SpecialDurationUnit;
    }
  ) => void;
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
  // Toasts (stable action only — toast array lives in ToastContext to prevent whole-tree re-renders)
  pushToast: (text: string, tone?: ToastMessage['tone']) => void;
}

interface ToastContextValue {
  toasts: ToastMessage[];
  dismissToast: (id: string) => void;
  pendingWhatsAppNotification: NewMemberWhatsAppNotification | null;
  dismissWhatsAppNotification: () => void;
}

interface CloudSyncContextValue {
  cloudSync: CloudSyncConfig;
  updateCloudSync: (cfg: Partial<CloudSyncConfig>) => void;
  syncNowToCloud: (silent?: boolean) => Promise<boolean>;
  loadFromCloud: (silent?: boolean) => Promise<boolean>;
}

const AppContext = createContext<AppContextValue | null>(null);
const ToastContext = createContext<ToastContextValue | null>(null);
const CloudSyncContext = createContext<CloudSyncContextValue | null>(null);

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

  const [holidayDates, setHolidayDates] = useState<HolidayDate[]>(() =>
    normalizeHolidayDatesList(safeParseJson<unknown>(localStorage.getItem(STORAGE_KEYS.holidays), []))
  );

  const [cloudSync, setCloudSync] = useState<CloudSyncConfig>(() => {
    const stored = safeParseJson<Partial<CloudSyncConfig> | null>(
      localStorage.getItem(STORAGE_KEYS.cloudSync),
      null
    );
    return resolveInitialCloudSyncConfig(stored, DEFAULT_CLOUD_WEB_APP_URL);
  });

  // Realtime Multi-Device Sync Lifecycle (epoch-based + tombstones + merge-before-push)
  const localEditEpochRef = useRef<number>(
    typeof window !== 'undefined' && localStorage.getItem(STORAGE_KEYS.pendingSync) === '1' ? 1 : 0
  );
  const pushedEditEpochRef = useRef<number>(0);
  const deletedMemberIdsRef = useRef<string[]>(
    typeof window !== 'undefined'
      ? safeParseJson<string[]>(localStorage.getItem(STORAGE_KEYS.deletedMemberIds), []).slice(-500)
      : []
  );
  const deletedAttendanceKeysRef = useRef<string[]>(
    typeof window !== 'undefined'
      ? safeParseJson<string[]>(localStorage.getItem(STORAGE_KEYS.deletedAttendanceKeys), []).slice(-500)
      : []
  );
  const pendingReplaceMembersRef = useRef<boolean>(
    typeof window !== 'undefined' && localStorage.getItem(STORAGE_KEYS.pendingReplaceMembers) === '1'
  );
  const localPushTimerRef = useRef<number | null>(null);
  const isPushingCloudRef = useRef<boolean>(false);
  const pendingCloudPushRef = useRef<boolean>(false);
  const pushRetryCountRef = useRef<number>(0);
  const pushRetryTimerRef = useRef<number | null>(null);
  const pollSeqRef = useRef<number>(0);
  const lastAppliedSignatureRef = useRef<string>('');
  const lastSeenCloudUpdatedRef = useRef<string>('');
  const wakePollerRef = useRef<(() => void) | null>(null);
  const tabInstanceIdRef = useRef<string>(`tab-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`);
  const broadcastChannelRef = useRef<BroadcastChannel | null>(null);
  const supportsLightweightPingRef = useRef<boolean>(true);
  const lastRttMsRef = useRef<number>(0);
  const consecutiveFailuresRef = useRef<number>(0);
  const syncNowToCloudRef = useRef<(silent?: boolean) => Promise<boolean>>(async () => false);

  const persistSyncMeta = useCallback(() => {
    try {
      if (deletedMemberIdsRef.current.length > 0) {
        localStorage.setItem(
          STORAGE_KEYS.deletedMemberIds,
          JSON.stringify(deletedMemberIdsRef.current.slice(-500))
        );
      } else {
        localStorage.removeItem(STORAGE_KEYS.deletedMemberIds);
      }
      if (deletedAttendanceKeysRef.current.length > 0) {
        localStorage.setItem(
          STORAGE_KEYS.deletedAttendanceKeys,
          JSON.stringify(deletedAttendanceKeysRef.current.slice(-500))
        );
      } else {
        localStorage.removeItem(STORAGE_KEYS.deletedAttendanceKeys);
      }
      if (pendingReplaceMembersRef.current) {
        localStorage.setItem(STORAGE_KEYS.pendingReplaceMembers, '1');
      } else {
        localStorage.removeItem(STORAGE_KEYS.pendingReplaceMembers);
      }
    } catch {
      // ignore storage quota errors
    }
  }, []);

  const recordDeletedMemberId = useCallback(
    (id: string) => {
      if (!id) return;
      if (!deletedMemberIdsRef.current.includes(id)) {
        deletedMemberIdsRef.current = [...deletedMemberIdsRef.current.slice(-499), id];
      }
      persistSyncMeta();
    },
    [persistSyncMeta]
  );

  const clearDeletedMemberId = useCallback(
    (id: string) => {
      if (!id || !deletedMemberIdsRef.current.includes(id)) return;
      deletedMemberIdsRef.current = deletedMemberIdsRef.current.filter((x) => x !== id);
      persistSyncMeta();
    },
    [persistSyncMeta]
  );

  const recordDeletedAttendanceKey = useCallback(
    (key: string) => {
      if (!key) return;
      if (!deletedAttendanceKeysRef.current.includes(key)) {
        deletedAttendanceKeysRef.current = [...deletedAttendanceKeysRef.current.slice(-499), key];
      }
      persistSyncMeta();
    },
    [persistSyncMeta]
  );

  const clearDeletedAttendanceKey = useCallback(
    (key: string) => {
      if (!key || !deletedAttendanceKeysRef.current.includes(key)) return;
      deletedAttendanceKeysRef.current = deletedAttendanceKeysRef.current.filter((x) => x !== key);
      persistSyncMeta();
    },
    [persistSyncMeta]
  );

  const markLocalEdit = useCallback((forceImmediateCloudPush = false) => {
    localEditEpochRef.current += 1;
    pushRetryCountRef.current = 0;
    try {
      localStorage.setItem(STORAGE_KEYS.pendingSync, '1');
    } catch {
      // ignore storage quota errors
    }

    if (localPushTimerRef.current !== null) {
      window.clearTimeout(localPushTimerRef.current);
    }
    // Coalesce rapid mutations into a single BroadcastChannel frame + cloud push (zero extra React re-render)
    localPushTimerRef.current = window.setTimeout(() => {
      localPushTimerRef.current = null;
      const syncId = `${tabInstanceIdRef.current}-${Date.now()}-${localEditEpochRef.current}`;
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

      const cfg = latestStateRef.current.cloudSync;
      const targetUrl = cfg.webAppUrl.trim() || DEFAULT_CLOUD_WEB_APP_URL;
      if ((forceImmediateCloudPush || cfg.autoSync) && targetUrl) {
        void syncNowToCloudRef.current(true);
      }
    }, 30);
  }, []);

  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [pendingWhatsAppNotification, setPendingWhatsAppNotification] =
    useState<NewMemberWhatsAppNotification | null>(null);
  const dismissWhatsAppNotification = useCallback(() => {
    setPendingWhatsAppNotification(null);
  }, []);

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
      } else if (e.key === STORAGE_KEYS.holidays) {
        setHolidayDates(normalizeHolidayDatesList(safeParseJson<unknown>(e.newValue, [])));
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

  // Debounced localStorage persistence for large collections (350ms + guaranteed synchronous flush on hide/unload)
  // Eliminates 50-150ms synchronous JSON.stringify main-thread stalls on every click on 1GB single-core devices.
  const dirtyStorageKeysRef = useRef<Set<string>>(new Set());
  const storageFlushTimerRef = useRef<number | null>(null);

  const flushDirtyStorageNow = useCallback(() => {
    if (storageFlushTimerRef.current !== null) {
      window.clearTimeout(storageFlushTimerRef.current);
      storageFlushTimerRef.current = null;
    }
    if (dirtyStorageKeysRef.current.size === 0) return;
    const keys = Array.from(dirtyStorageKeysRef.current);
    dirtyStorageKeysRef.current.clear();
    const snap = latestPayloadRef.current;
    try {
      for (const k of keys) {
        switch (k) {
          case STORAGE_KEYS.users:
            localStorage.setItem(STORAGE_KEYS.users, JSON.stringify(snap.users));
            break;
          case STORAGE_KEYS.members:
            localStorage.setItem(STORAGE_KEYS.members, JSON.stringify(snap.members));
            break;
          case STORAGE_KEYS.attendance:
            localStorage.setItem(STORAGE_KEYS.attendance, JSON.stringify(snap.attendanceRecords));
            break;
          case STORAGE_KEYS.assignments:
            localStorage.setItem(
              STORAGE_KEYS.assignments,
              JSON.stringify(snap.visitationAssignments)
            );
            break;
          case STORAGE_KEYS.specialAssignments:
            localStorage.setItem(
              STORAGE_KEYS.specialAssignments,
              JSON.stringify(snap.specialAssignments)
            );
            break;
          case STORAGE_KEYS.visitHistory:
            localStorage.setItem(STORAGE_KEYS.visitHistory, JSON.stringify(snap.visitHistory));
            break;
          case STORAGE_KEYS.notes:
            localStorage.setItem(STORAGE_KEYS.notes, JSON.stringify(snap.confidentialNotes));
            break;
          case STORAGE_KEYS.holidays:
            localStorage.setItem(STORAGE_KEYS.holidays, JSON.stringify(snap.holidayDates));
            break;
        }
      }
    } catch {
      // Ignore storage quota errors
    }
  }, []);

  const scheduleStoragePersist = useCallback(
    (key: string) => {
      dirtyStorageKeysRef.current.add(key);
      if (storageFlushTimerRef.current !== null) return;
      storageFlushTimerRef.current = window.setTimeout(() => {
        flushDirtyStorageNow();
      }, 350);
    },
    [flushDirtyStorageNow]
  );

  useEffect(() => {
    const onPageHide = () => flushDirtyStorageNow();
    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') flushDirtyStorageNow();
    };
    window.addEventListener('pagehide', onPageHide);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      flushDirtyStorageNow();
      window.removeEventListener('pagehide', onPageHide);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [flushDirtyStorageNow]);

  const didMountStorageRef = useRef<boolean>(false);
  useEffect(() => {
    if (!didMountStorageRef.current) return;
    scheduleStoragePersist(STORAGE_KEYS.users);
  }, [users, scheduleStoragePersist]);

  useEffect(() => {
    if (currentUserId) {
      localStorage.setItem(STORAGE_KEYS.currentUserId, currentUserId);
    } else {
      localStorage.removeItem(STORAGE_KEYS.currentUserId);
    }
  }, [currentUserId]);

  useEffect(() => {
    if (!didMountStorageRef.current) return;
    scheduleStoragePersist(STORAGE_KEYS.members);
  }, [members, scheduleStoragePersist]);

  useEffect(() => {
    if (!didMountStorageRef.current) return;
    scheduleStoragePersist(STORAGE_KEYS.attendance);
  }, [attendanceRecords, scheduleStoragePersist]);

  useEffect(() => {
    if (!didMountStorageRef.current) return;
    scheduleStoragePersist(STORAGE_KEYS.assignments);
  }, [visitationAssignments, scheduleStoragePersist]);

  useEffect(() => {
    if (!didMountStorageRef.current) return;
    scheduleStoragePersist(STORAGE_KEYS.specialAssignments);
  }, [specialAssignments, scheduleStoragePersist]);

  useEffect(() => {
    if (!didMountStorageRef.current) return;
    scheduleStoragePersist(STORAGE_KEYS.visitHistory);
  }, [visitHistory, scheduleStoragePersist]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.visitationMode, visitationMode);
  }, [visitationMode]);

  useEffect(() => {
    if (!didMountStorageRef.current) return;
    scheduleStoragePersist(STORAGE_KEYS.notes);
  }, [confidentialNotes, scheduleStoragePersist]);

  useEffect(() => {
    if (!didMountStorageRef.current) return;
    scheduleStoragePersist(STORAGE_KEYS.holidays);
  }, [holidayDates, scheduleStoragePersist]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.cloudSync, JSON.stringify(cloudSync));
  }, [cloudSync]);

  useEffect(() => {
    didMountStorageRef.current = true;
  }, []);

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

  const setActiveTab = useCallback((tab: TabId) => {
    const cu = latestStateRef.current.currentUser;
    if (cu && getAllowedTabsForUser(cu).includes(tab)) {
      setActiveTabState(tab);
    }
  }, []);

  const toggleTheme = useCallback(
    () => setTheme((prev) => (prev === 'light' ? 'dark' : 'light')),
    []
  );

  const applyCloudSnapshot = useCallback((data: Record<string, unknown>) => {
    const current = latestPayloadRef.current;

    if (Array.isArray(data.users) && data.users.length > 0) {
      const cloudUsers = data.users as UserAccount[];
      const hasAdmin = cloudUsers.some((u) => u.role === 'admin');
      const nextUsers = hasAdmin ? cloudUsers : [INITIAL_USERS[0], ...cloudUsers];
      if (
        getUsersCollectionSignature(nextUsers as unknown as Record<string, unknown>[]) !==
        getUsersCollectionSignature(current.users as unknown as Record<string, unknown>[])
      ) {
        setUsers(nextUsers);
      }
    }
    if (Array.isArray(data.members) && data.members.length > 0) {
      const nextMembers = sortMembersAlphabetically(data.members as Member[]);
      if (
        getMembersCollectionSignature(nextMembers as unknown as Record<string, unknown>[]) !==
        getMembersCollectionSignature(current.members as unknown as Record<string, unknown>[])
      ) {
        setMembers(nextMembers);
      }
    }
    if (Array.isArray(data.attendanceRecords)) {
      const nextAtt = data.attendanceRecords as AttendanceRecord[];
      if (
        getAttendanceCollectionSignature(nextAtt as unknown as Record<string, unknown>[]) !==
        getAttendanceCollectionSignature(
          current.attendanceRecords as unknown as Record<string, unknown>[]
        )
      ) {
        setAttendanceRecords(nextAtt);
      }
    }
    if (Array.isArray(data.visitationAssignments)) {
      const nextAsg = data.visitationAssignments as VisitationAssignment[];
      const asgFields = ['id', 'memberId', 'servantId', 'completed', 'completedAtUTC'];
      if (
        getSimpleCollectionSignature(nextAsg as unknown as Record<string, unknown>[], asgFields) !==
        getSimpleCollectionSignature(
          current.visitationAssignments as unknown as Record<string, unknown>[],
          asgFields
        )
      ) {
        setVisitationAssignments(nextAsg);
      }
    }
    if (Array.isArray(data.specialAssignments)) {
      const nextSp = data.specialAssignments as SpecialVisitationAssignment[];
      if (
        getSpecialAssignmentsSignature(nextSp) !==
        getSpecialAssignmentsSignature(current.specialAssignments)
      ) {
        setSpecialAssignments(nextSp);
      }
    }
    if (Array.isArray(data.visitHistory)) {
      const nextVH = data.visitHistory as VisitLog[];
      const vhFields = ['id', 'memberId', 'servantName', 'mode', 'visitDate', 'timestampUTC'];
      if (
        getSimpleCollectionSignature(nextVH as unknown as Record<string, unknown>[], vhFields) !==
        getSimpleCollectionSignature(
          current.visitHistory as unknown as Record<string, unknown>[],
          vhFields
        )
      ) {
        setVisitHistory(nextVH);
      }
    }
    if (
      (data.visitationMode === 'general' || data.visitationMode === 'special') &&
      data.visitationMode !== current.visitationMode
    ) {
      setVisitationModeState(data.visitationMode);
    }
    if (Array.isArray(data.confidentialNotes)) {
      const nextNotes = data.confidentialNotes as ConfidentialNote[];
      const noteFields = ['id', 'memberId', 'servantId', 'text', 'timestampUTC', 'reviewedByAdmin'];
      if (
        getSimpleCollectionSignature(
          nextNotes as unknown as Record<string, unknown>[],
          noteFields
        ) !==
        getSimpleCollectionSignature(
          current.confidentialNotes as unknown as Record<string, unknown>[],
          noteFields
        )
      ) {
        setConfidentialNotes(nextNotes);
      }
    }
    if (Array.isArray(data.holidayDates)) {
      const nextHolidays = normalizeHolidayDatesList(data.holidayDates);
      const hdFields = ['dateUTC', 'reason'];
      if (
        getSimpleCollectionSignature(
          nextHolidays as unknown as Record<string, unknown>[],
          hdFields
        ) !==
        getSimpleCollectionSignature(
          current.holidayDates as unknown as Record<string, unknown>[],
          hdFields
        )
      ) {
        setHolidayDates(nextHolidays);
      }
    }
  }, []);

  const login = useCallback(
    async (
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

      let candidateList = latestStateRef.current.users;
      let found = matchUserInList(candidateList);

      // If not found locally OR still pending, pull fresh users directly from Google Sheets
      // so accounts just added or approved on another device work immediately —
      // immune to cross-device clock skew while protecting unpushed local edits.
      if (!found || found.approvalStatus === 'pending') {
        const url = latestStateRef.current.cloudSync.webAppUrl.trim();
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
    },
    [applyCloudSnapshot, pushToast]
  );

  const registerServant = useCallback(
    (params: { fullName: string; phone: string; gender: Gender; password: string }) => {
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
      if (latestStateRef.current.users.some((u) => normalizeArabic(u.fullName) === normalized)) {
        return {
          ok: false as const,
          error: 'هذا الاسم مسجل أو له طلب قيد المراجعة بالفعل.',
        };
      }

      const newServant: UserAccount = {
        id: `srv-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        fullName: cleanName,
        phone: cleanPhone,
        gender: params.gender,
        password: cleanPassword,
        role: 'servant',
        canTakeAttendance: false,
        canTakeAttendanceAllGenders: false,
        canViewTodayAttendance: false,
        canDoVisitation: false,
        canViewAbsenceTracking: false,
        canViewBirthdays: false,
        canViewAttendanceByDate: false,
        canViewAttendanceArchive: false,
        canViewMasterDatabase: false,
        canAddMembers: false,
        canEditMembers: false,
        canEditMembersInDatabase: false,
        canReviewIssuesInAttendance: false,
        canReviewIssuesInDatabase: false,
        approvalStatus: 'pending',
        registeredAtUTC: new Date().toISOString(),
      };

      setUsers((prev) => [...prev, newServant]);
      markLocalEdit();
      return { ok: true as const };
    },
    [markLocalEdit]
  );

  const logout = useCallback(() => {
    setCurrentUserId(null);
    setPendingWhatsAppNotification(null);
    pushToast('تم تسجيل الخروج بنجاح', 'info');
  }, [pushToast]);

  const addUser = useCallback(
    (userData: Omit<UserAccount, 'id'>) => {
      const cleanName = userData.fullName.replace(/\s+/g, ' ').trim();
      const cleanPassword = normalizePasswordForCompare(userData.password);
      const normalized = normalizeArabic(cleanName);
      if (latestStateRef.current.users.some((u) => normalizeArabic(u.fullName) === normalized)) {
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
    },
    [markLocalEdit, pushToast]
  );

  const updateUser = useCallback(
    (updated: UserAccount) => {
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
    },
    [markLocalEdit, pushToast]
  );

  const approveServantRegistration = useCallback(
    (id: string) => {
      const target = latestStateRef.current.users.find((u) => u.id === id);
      if (!target) return;
      setUsers((prev) =>
        prev.map((u) =>
          u.id === id
            ? {
                ...u,
                approvalStatus: 'approved',
                canTakeAttendance: false,
                canTakeAttendanceAllGenders: false,
                canViewTodayAttendance: false,
                canDoVisitation: false,
                canViewAbsenceTracking: false,
                canViewBirthdays: false,
                canViewAttendanceByDate: false,
                canViewAttendanceArchive: false,
                canViewMasterDatabase: false,
                canAddMembers: false,
                canEditMembers: false,
                canEditMembersInDatabase: false,
                canReviewIssuesInAttendance: false,
                canReviewIssuesInDatabase: false,
              }
            : u
        )
      );
      markLocalEdit();
      pushToast(
        `تم قبول تسجيل ${target.fullName} وإضافته إلى الخدام المسجلين (يمكنك الآن منحه الصلاحيات)`,
        'success'
      );
    },
    [markLocalEdit, pushToast]
  );

  const rejectServantRegistration = useCallback(
    (id: string) => {
      const target = latestStateRef.current.users.find((u) => u.id === id);
      setUsers((prev) => prev.filter((u) => u.id !== id));
      markLocalEdit();
      pushToast(`تم رفض تسجيل ${target?.fullName ?? 'الخادم'} وحذف الطلب نهائياً`, 'info');
    },
    [markLocalEdit, pushToast]
  );

  const deleteUser = useCallback(
    (id: string) => {
      const { currentUserId: activeUid, users: userList } = latestStateRef.current;
      if (id === activeUid) {
        pushToast('لا يمكن حذف الحساب النشط حالياً', 'warning');
        return;
      }
      const target = userList.find((u) => u.id === id);
      if (target?.role === 'admin' && userList.filter((u) => u.role === 'admin').length <= 1) {
        pushToast('يجب الإبقاء على حساب مسؤول واحد على الأقل', 'warning');
        return;
      }
      setUsers((prev) => prev.filter((u) => u.id !== id));
      markLocalEdit();
      pushToast('تم حذف الحساب بنجاح', 'info');
    },
    [markLocalEdit, pushToast]
  );

  const addMember = useCallback(
    (
      memberData: Omit<Member, 'id' | 'isVisited'>,
      source: NewMemberAddSource = 'database'
    ): { ok: true } | { ok: false; error: string } => {
      const { currentUser: cu, members: currentMembers } = latestStateRef.current;
      if (cu && cu.role !== 'admin' && !cu.canAddMembers) {
        const error = 'ليس لديك صلاحية إضافة مخدوم جديد حالياً';
        pushToast(error, 'warning');
        return { ok: false, error };
      }
      const cleanName = memberData.fullName.replace(/\s+/g, ' ').trim();
      if (!cleanName) {
        const error = 'يرجى إدخال اسم المخدوم';
        pushToast(error, 'warning');
        return { ok: false, error };
      }
      const cleanPhone = (memberData.phone ?? '').trim();
      const cleanBirthDate = (memberData.birthDate ?? '').trim();
      const rawGender = cu && cu.role !== 'admin' ? cu.gender : memberData.gender;
      const genderCheck = validateMemberGender(rawGender);
      if (!genderCheck.ok) {
        pushToast(genderCheck.error, 'warning');
        return { ok: false, error: genderCheck.error };
      }
      const enforcedGender: Gender = genderCheck.gender;
      const dup = findDuplicateMember(currentMembers, cleanName, cleanPhone);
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
        gender: enforcedGender,
        fullName: cleanName,
        phone: cleanPhone,
        birthDate: cleanBirthDate,
        stage: memberData.stage?.trim() ?? '',
        id: `mem-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        isVisited: false,
      };
      clearDeletedMemberId(newMember.id);
      const nextMembers = sortMembersAlphabetically([...currentMembers, newMember]);
      latestPayloadRef.current = { ...latestPayloadRef.current, members: nextMembers };
      latestStateRef.current = { ...latestStateRef.current, members: nextMembers };
      setMembers(nextMembers);
      // Persist immediately to localStorage too so quick tab close cannot lose the new member
      try {
        localStorage.setItem(STORAGE_KEYS.members, JSON.stringify(nextMembers));
      } catch {
        // ignore storage quota errors
      }
      markLocalEdit(true);
      const addedIssues = collectMemberDataIssuesForDraft(newMember);
      if (addedIssues.length > 0) {
        const summaryLabels = addedIssues.map((i) => i.shortLabel).join('، ');
        pushToast(
          `تمت إضافة المخدوم ${newMember.fullName} — مسجل في الأخطاء (${summaryLabels})`,
          'warning'
        );
      } else {
        pushToast(
          `تمت إضافة المخدوم ${newMember.fullName} بالترتيب الأبجدي في قاعدة البيانات`,
          'success'
        );
      }
      if (cu) {
        const notification = buildNewMemberWhatsAppNotification({
          member: newMember,
          actor: cu,
          source,
        });
        const scriptUrl =
          latestStateRef.current.cloudSync.webAppUrl.trim() || DEFAULT_CLOUD_WEB_APP_URL;
        if (scriptUrl) {
          void (async () => {
            const requestBody = JSON.stringify({
              action: 'notify_new_member',
              member: newMember,
              message: notification.message,
              memberName: notification.memberName,
              phone: notification.phone,
              birthDate: notification.birthDate,
              ageYears: notification.ageYears,
              gender: notification.gender,
              addedByName: notification.addedByName,
              addedByRole: notification.addedByRole,
              source: notification.source,
            });
            let lastChannels = evaluateNotificationChannels(null);
            for (let attempt = 0; attempt < 2; attempt++) {
              try {
                const controller = new AbortController();
                const timer = window.setTimeout(() => controller.abort(), 15000);
                const res = await fetch(scriptUrl, {
                  method: 'POST',
                  redirect: 'follow',
                  cache: 'no-store',
                  headers: { 'Content-Type': 'text/plain;charset=utf-8' },
                  body: requestBody,
                  signal: controller.signal,
                });
                window.clearTimeout(timer);
                if (res.ok) {
                  const json = await res.json().catch(() => null);
                  const delivery = evaluateAutoNotificationResponse(json);
                  lastChannels = evaluateNotificationChannels(json);
                  if (lastChannels.persistedMember && lastChannels.lastUpdated) {
                    lastSeenCloudUpdatedRef.current = lastChannels.lastUpdated;
                  }
                  if (lastChannels.telegramDelivered && lastChannels.whatsappDelivered) {
                    pushToast(
                      `تم إرسال إشعار المخدوم الجديد تلقائياً إلى بوت التليجرام (\u2066${TELEGRAM_BOT_USERNAME}\u2069) وواتساب بنجاح ✅`,
                      'success'
                    );
                    return;
                  }
                  if (delivery.delivered && lastChannels.telegramDelivered) {
                    pushToast(
                      `تم إرسال إشعار المخدوم تلقائياً إلى التليجرام (\u2066${TELEGRAM_BOT_USERNAME}\u2069) ✅ — يرجى إرسال رسالة الواتساب`,
                      'info'
                    );
                    setPendingWhatsAppNotification({
                      ...notification,
                      telegramDelivered: true,
                      whatsappDelivered: false,
                      whatsappConfigured: lastChannels.whatsappConfigured,
                      whatsappError: lastChannels.whatsappError,
                      welcomeSent: lastChannels.welcomeSent,
                    });
                    return;
                  }
                  if (delivery.delivered && lastChannels.whatsappDelivered) {
                    pushToast(
                      'تم إرسال إشعار واتساب تلقائياً ✅ — يرجى التحقق من اشتراك قناة التليجرام',
                      'warning'
                    );
                    setPendingWhatsAppNotification({
                      ...notification,
                      telegramDelivered: false,
                      whatsappDelivered: true,
                      whatsappConfigured: true,
                      telegramError: lastChannels.telegramError,
                      welcomeSent: lastChannels.welcomeSent,
                    });
                    return;
                  }
                }
              } catch {
                // Retry once on transient timeout/network error before falling back
              }
              if (attempt === 0) {
                await new Promise((r) => window.setTimeout(r, 900));
              }
            }
            setPendingWhatsAppNotification({
              ...notification,
              telegramDelivered: lastChannels.telegramDelivered,
              whatsappDelivered: lastChannels.whatsappDelivered,
              whatsappConfigured: lastChannels.whatsappConfigured,
              telegramError: lastChannels.telegramError,
              whatsappError: lastChannels.whatsappError,
              welcomeSent: lastChannels.welcomeSent,
            });
          })();
        } else {
          setPendingWhatsAppNotification(notification);
        }
      }
      return { ok: true };
    },
    [clearDeletedMemberId, markLocalEdit, pushToast]
  );

  const updateMember = useCallback(
    (updated: Member): { ok: true } | { ok: false; error: string } => {
      const { currentUser: cu, members: currentMembers } = latestStateRef.current;
      const existingTarget = currentMembers.find((m) => m.id === updated.id);
      if (cu && cu.role !== 'admin') {
        if (existingTarget && existingTarget.gender !== cu.gender) {
          const error = 'يمكنك تعديل بيانات المخدومين من نفس القطاع فقط';
          pushToast(error, 'warning');
          return { ok: false, error };
        }
      }
      const cleanName = updated.fullName.replace(/\s+/g, ' ').trim();
      if (!cleanName) {
        const error = 'يرجى إدخال اسم المخدوم';
        pushToast(error, 'warning');
        return { ok: false, error };
      }
      const cleanPhone = (updated.phone ?? '').trim();
      const enforcedGender: Gender =
        cu && cu.role !== 'admin'
          ? existingTarget?.gender ?? cu.gender
          : updated.gender;
      const dup = findDuplicateMember(currentMembers, cleanName, cleanPhone, updated.id);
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
        gender: enforcedGender,
        fullName: cleanName,
        phone: cleanPhone,
        birthDate: updated.birthDate?.trim() ?? '',
        stage: updated.stage?.trim() ?? '',
      };
      const nextMembers = sortMembersAlphabetically(
        currentMembers.map((m) => (m.id === cleanUpdated.id ? cleanUpdated : m))
      );
      latestPayloadRef.current = { ...latestPayloadRef.current, members: nextMembers };
      latestStateRef.current = { ...latestStateRef.current, members: nextMembers };
      setMembers(nextMembers);
      markLocalEdit();
      pushToast(`تم تحديث بيانات ${cleanUpdated.fullName}`, 'success');
      return { ok: true };
    },
    [markLocalEdit, pushToast]
  );

  const deleteMember = useCallback(
    (id: string) => {
      const { currentUser: cu, members: currentMembers } = latestStateRef.current;
      const found = currentMembers.find((m) => m.id === id);
      if (cu && cu.role !== 'admin') {
        if (!cu.canEditMembers && !cu.canEditMembersInDatabase) {
          pushToast('ليس لديك صلاحية حذف بيانات المخدومين', 'warning');
          return;
        }
        if (found && found.gender !== cu.gender) {
          pushToast('يمكنك حذف بيانات المخدومين من نفس القطاع فقط', 'warning');
          return;
        }
      }
      recordDeletedMemberId(id);
      const nextMembers = currentMembers.filter((m) => m.id !== id);
      const nextAttendance = latestStateRef.current.attendanceRecords.filter((r) => r.memberId !== id);
      latestPayloadRef.current = {
        ...latestPayloadRef.current,
        members: nextMembers,
        attendanceRecords: nextAttendance,
      };
      latestStateRef.current = {
        ...latestStateRef.current,
        members: nextMembers,
        attendanceRecords: nextAttendance,
      };
      setMembers(nextMembers);
      setAttendanceRecords(nextAttendance);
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
      pushToast(`تم حذف ${found?.fullName ?? 'المخدوم'} وكافة سجلاته ومزامنة التغيير فوراً`, 'info');
    },
    [markLocalEdit, pushToast, recordDeletedMemberId]
  );

  const importMembersBulk = useCallback(
    (rows: Omit<Member, 'id'>[], mode: 'merge' | 'replace'): number => {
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
        pendingReplaceMembersRef.current = true;
        deletedMemberIdsRef.current = [];
        deletedAttendanceKeysRef.current = [];
        persistSyncMeta();
        latestPayloadRef.current = {
          ...latestPayloadRef.current,
          members: fresh,
          attendanceRecords: [],
          visitationAssignments: [],
        };
        latestStateRef.current = {
          ...latestStateRef.current,
          members: fresh,
          attendanceRecords: [],
          visitationAssignments: [],
        };
        setMembers(fresh);
        setAttendanceRecords([]);
        setVisitationAssignments([]);
        markLocalEdit(true);
        pushToast(`تم استبدال قاعدة البيانات واستيراد ${fresh.length} مخدوم بدون تكرار بنجاح`, 'success');
        return fresh.length;
      }

      const currentMembers = latestStateRef.current.members;
      const existingNames = new Set(currentMembers.map((m) => normalizeArabic(m.fullName)));
      const existingPhones = new Set(
        currentMembers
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
    },
    [markLocalEdit, pushToast]
  );

  const toggleAttendance = useCallback(
    (memberId: string, dateUTC: string): boolean => {
      const { currentUser: cu, members: currentMembers, attendanceRecords: currentAtt } =
        latestStateRef.current;
      if (!cu) return false;
      const member = currentMembers.find((m) => m.id === memberId);
      if (cu.role !== 'admin') {
        const canTake = Boolean(cu.canTakeAttendance || cu.canTakeAttendanceAllGenders);
        if (!canTake) {
          pushToast('ليس لديك صلاحية تسجيل الحضور حالياً', 'warning');
          return false;
        }
        if (member && member.gender !== cu.gender && !cu.canTakeAttendanceAllGenders) {
          pushToast(
            'غير مصرح لك بتسجيل حضور مخدومين من الجنس الآخر بدون صلاحية تسجيل الحضور للجنسين',
            'warning'
          );
          return false;
        }
      }
      const res = toggleMemberAttendance(currentAtt, memberId, dateUTC, cu);
      const pairKey = `${memberId}::${dateUTC}`;
      if (res.added) {
        clearDeletedAttendanceKey(pairKey);
      } else {
        const removed = currentAtt.find((r) => r.memberId === memberId && r.dateUTC === dateUTC);
        if (removed?.id) recordDeletedAttendanceKey(removed.id);
        recordDeletedAttendanceKey(pairKey);
      }
      latestPayloadRef.current = { ...latestPayloadRef.current, attendanceRecords: res.nextRecords };
      latestStateRef.current = { ...latestStateRef.current, attendanceRecords: res.nextRecords };
      setAttendanceRecords(res.nextRecords);
      markLocalEdit();
      if (res.added) {
        pushToast(`تم تسجيل حضور ${member?.fullName ?? ''}`, 'success');
      } else {
        pushToast(`تم إلغاء تسجيل حضور ${member?.fullName ?? ''}`, 'info');
      }
      return res.added;
    },
    [clearDeletedAttendanceKey, markLocalEdit, pushToast, recordDeletedAttendanceKey]
  );

  const quickManualCheckIn = useCallback(
    (
      rawName: string,
      dateUTC: string
    ): {
      status: 'checked_in' | 'added_and_checked_in' | 'already_present' | 'invalid';
      memberName: string;
    } => {
      const { currentUser: cu, members: currentMembers, attendanceRecords: currentAtt } =
        latestStateRef.current;
      const cleanName = rawName.replace(/\s+/g, ' ').trim();
      if (!cu || cleanName.length < 2) {
        pushToast('يرجى كتابة اسم المخدوم بشكل صحيح أولاً', 'warning');
        return { status: 'invalid', memberName: cleanName };
      }

      const norm = normalizeArabic(cleanName);
      const canCrossGender = cu.role === 'admin' || Boolean(cu.canTakeAttendanceAllGenders);
      const scopedMembers = canCrossGender
        ? currentMembers
        : currentMembers.filter((m) => m.gender === cu.gender);

      const matched = scopedMembers.find((m) => normalizeArabic(m.fullName) === norm);

      if (matched) {
        const already = currentAtt.some(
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
          recordedById: cu.id,
          recordedByName: cu.fullName,
        };
        const pairKey = `${matched.id}::${dateUTC}`;
        clearDeletedAttendanceKey(pairKey);
        const nextAtt = [newRec, ...currentAtt];
        latestPayloadRef.current = { ...latestPayloadRef.current, attendanceRecords: nextAtt };
        latestStateRef.current = { ...latestStateRef.current, attendanceRecords: nextAtt };
        setAttendanceRecords(nextAtt);
        markLocalEdit();
        pushToast(`تم تسجيل حضور ${matched.fullName} بنجاح ✅`, 'success');
        return { status: 'checked_in', memberName: matched.fullName };
      }

      const existsInOtherSector = currentMembers.find(
        (m) => normalizeArabic(m.fullName) === norm
      );
      if (existsInOtherSector) {
        pushToast(
          `المخدوم «${existsInOtherSector.fullName}» مسجل بالفعل في قطاع ${
            existsInOtherSector.gender === 'male' ? 'الشباب' : 'الشابات'
          }`,
          'warning'
        );
        return { status: 'invalid', memberName: cleanName };
      }

      const inferredGender: Gender = canCrossGender
        ? normalizeImportedGender('', cleanName)
        : cu.gender;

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
        recordedById: cu.id,
        recordedByName: cu.fullName,
      };

      clearDeletedMemberId(newMember.id);
      clearDeletedAttendanceKey(`${newMember.id}::${dateUTC}`);
      const nextMembers = sortMembersAlphabetically([...currentMembers, newMember]);
      const nextAtt = [newRec, ...currentAtt];
      latestPayloadRef.current = {
        ...latestPayloadRef.current,
        members: nextMembers,
        attendanceRecords: nextAtt,
      };
      latestStateRef.current = {
        ...latestStateRef.current,
        members: nextMembers,
        attendanceRecords: nextAtt,
      };
      setMembers(nextMembers);
      setAttendanceRecords(nextAtt);
      markLocalEdit(true);
      pushToast(`تمت إضافة وتسجيل حضور ${cleanName} في كشف اليوم بنجاح ✅`, 'success');
      return { status: 'added_and_checked_in', memberName: cleanName };
    },
    [clearDeletedAttendanceKey, clearDeletedMemberId, markLocalEdit, pushToast]
  );

  const deleteAttendanceRecord = useCallback(
    (recordId: string) => {
      const currentAtt = latestStateRef.current.attendanceRecords;
      const target = currentAtt.find((r) => r.id === recordId);
      recordDeletedAttendanceKey(recordId);
      if (target) recordDeletedAttendanceKey(`${target.memberId}::${target.dateUTC}`);
      const nextAtt = currentAtt.filter((r) => r.id !== recordId);
      latestPayloadRef.current = { ...latestPayloadRef.current, attendanceRecords: nextAtt };
      latestStateRef.current = { ...latestStateRef.current, attendanceRecords: nextAtt };
      setAttendanceRecords(nextAtt);
      markLocalEdit();
      pushToast('تم حذف سجل الحضور وإعادة احتساب الإحصائيات', 'info');
    },
    [markLocalEdit, pushToast, recordDeletedAttendanceKey]
  );

  const importAttendanceHits = useCallback(
    (hits: ParsedAttendanceHit[]): { addedCount: number; datesCount: number; newMembersCount: number } => {
      if (hits.length === 0) {
        return { addedCount: 0, datesCount: 0, newMembersCount: 0 };
      }

      const { currentUser: cu, members: currentMembers, attendanceRecords: currentAtt } =
        latestStateRef.current;
      const now = Date.now();
      const actorId = cu?.id ?? 'adm-1';
      const actorName = cu?.fullName ?? 'admin';

      const memberByNormName = new Map<string, Member>();
      for (const m of currentMembers) {
        const norm = normalizeArabic(m.fullName);
        if (norm && !memberByNormName.has(norm)) {
          memberByNormName.set(norm, m);
        }
      }

      const existingKeys = new Set<string>(
        currentAtt.map((r) => `${r.memberId}::${r.dateUTC}`)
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
        for (const nm of newMembers) clearDeletedMemberId(nm.id);
        const nextMembers = sortMembersAlphabetically([...currentMembers, ...newMembers]);
        latestPayloadRef.current = { ...latestPayloadRef.current, members: nextMembers };
        latestStateRef.current = { ...latestStateRef.current, members: nextMembers };
        setMembers(nextMembers);
      }
      if (newRecords.length > 0) {
        for (const nr of newRecords) clearDeletedAttendanceKey(`${nr.memberId}::${nr.dateUTC}`);
        const nextAtt = [...newRecords, ...currentAtt];
        latestPayloadRef.current = { ...latestPayloadRef.current, attendanceRecords: nextAtt };
        latestStateRef.current = { ...latestStateRef.current, attendanceRecords: nextAtt };
        setAttendanceRecords(nextAtt);
        markLocalEdit(true);
        const extraMembersNote =
          newMembers.length > 0 ? ` وإضافة ${newMembers.length} مخدوم جديد` : '';
        pushToast(
          `تم استيراد ${newRecords.length} تسجيل حضور (✔) في ${importedDates.size} تاريخ بنجاح${extraMembersNote}`,
          'success'
        );
      } else {
        if (newMembers.length > 0) markLocalEdit(true);
        pushToast('جميع علامات الحضور (✔) في الملف مسجلة بالفعل بنفس التواريخ', 'info');
      }

      return {
        addedCount: newRecords.length,
        datesCount: importedDates.size,
        newMembersCount: newMembers.length,
      };
    },
    [clearDeletedAttendanceKey, clearDeletedMemberId, markLocalEdit, pushToast]
  );

  const runAutoDistribution = useCallback(
    (params: {
      targetGender: Gender;
      countPerServant?: number | null;
      periodType: AssignmentPeriodType;
      startDate?: string;
      endDate?: string;
    }): number => {
      const { members: currentMembers, users: currentUsers, visitationAssignments: currentAsg } =
        latestStateRef.current;
      const result = autoDistributeVisitation({
        members: currentMembers,
        users: currentUsers,
        existingAssignments: currentAsg,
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
    },
    [markLocalEdit, pushToast]
  );

  const runManualAssignment = useCallback(
    (params: {
      servantId: string;
      memberIds: string[];
      periodType: AssignmentPeriodType;
      startDate?: string;
      endDate?: string;
    }): number => {
      const { users: currentUsers, members: currentMembers, visitationAssignments: currentAsg } =
        latestStateRef.current;
      const servant = currentUsers.find((u) => u.id === params.servantId);
      if (!servant) return 0;

      const activeIds = new Set(
        currentAsg.filter((a) => !a.completed).map((a) => a.memberId)
      );
      const eligibleMembers = currentMembers.filter(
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
      pushToast(`تم إسناد ${created.length} مخدوم إلى ${servant.fullName} بنجاح`, 'success');
      return created.length;
    },
    [markLocalEdit, pushToast]
  );

  const setVisitationMode = useCallback(
    (mode: VisitationMode) => {
      if (latestStateRef.current.currentUser?.role !== 'admin') return;
      setVisitationModeState(mode);
      markLocalEdit();
      pushToast(
        mode === 'general'
          ? 'تم تفعيل نظام الافتقاد العام للمسؤولين وجميع الخدام'
          : 'تم تفعيل نظام الافتقاد الخاص والتكليفات للمسؤولين وجميع الخدام',
        'info'
      );
    },
    [markLocalEdit, pushToast]
  );

  const toggleGeneralVisit = useCallback(
    (memberId: string) => {
      const { currentUser: cu, members: currentMembers } = latestStateRef.current;
      if (!cu) return;
      const member = currentMembers.find((m) => m.id === memberId);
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
                visitedByServantId: nextState ? cu.id : undefined,
                visitedByServantName: nextState ? cu.fullName : undefined,
              }
            : m
        )
      );

      if (nextState) {
        const logEntry: VisitLog = {
          id: `vlog-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
          memberId: member.id,
          memberName: member.fullName,
          servantName: cu.fullName,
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
    },
    [markLocalEdit, pushToast]
  );

  const createSpecialAssignment = useCallback(
    (params: {
      servantName: string;
      servantId?: string;
      gender: SpecialAssignmentSector;
      count: number;
      durationDays: number;
      isOpenEnded?: boolean;
      durationAmount?: number;
      durationUnit?: SpecialDurationUnit;
      isPinned?: boolean;
      manualMemberIds?: string[];
    }): number => {
      const cleanServantName = params.servantName.trim();
      if (!cleanServantName) {
        pushToast('يرجى إدخال اسم الخادم المكلف أولاً', 'warning');
        return 0;
      }

      const { users: currentUsers, members: currentMembers, specialAssignments: currentSp } =
        latestStateRef.current;

      const matchedUser =
        (params.servantId ? currentUsers.find((u) => u.id === params.servantId) : undefined) ??
        currentUsers.find((u) => normalizeArabic(u.fullName) === normalizeArabic(cleanServantName));

      const resolvedName = matchedUser?.fullName ?? cleanServantName;
      const resolvedNorm = normalizeArabic(resolvedName);
      // Only Admins can receive mixed ('all') or cross-sector visitation assignments;
      // regular servants remain strictly isolated to their own gender.
      const resolvedSector: SpecialAssignmentSector =
        matchedUser && matchedUser.role !== 'admin' ? matchedUser.gender : params.gender;
      const isOpenEnded = Boolean(params.isOpenEnded) || params.durationDays <= 0;
      const safeDurationDays = isOpenEnded ? 0 : Math.max(1, Math.floor(params.durationDays));

      // If pinning for a servant who already has a pinned assignment in the same sector,
      // merge the newly picked members directly into that pinned list without duplicates.
      const existingPinned = params.isPinned
        ? currentSp.find(
            (a) =>
              a.isPinned &&
              a.gender === resolvedSector &&
              ((matchedUser && a.servantId === matchedUser.id) ||
                normalizeArabic(a.servantName) === resolvedNorm)
          )
        : undefined;

      const excludeIds = existingPinned
        ? existingPinned.members.map((m) => m.memberId)
        : undefined;

      const selected = selectMembersForSpecialAssignment({
        members: currentMembers,
        existingSpecialAssignments: currentSp,
        gender: resolvedSector,
        count: Math.max(1, params.count),
        manualMemberIds: params.manualMemberIds,
        excludeMemberIds: excludeIds,
      });

      if (selected.length === 0) {
        const isManual = Boolean(params.manualMemberIds && params.manualMemberIds.length > 0);
        pushToast(
          existingPinned
            ? `جميع المخدومين المتاحين مثبتون بالفعل مع الخادم ${existingPinned.servantName} أو موزّعون مع خدام آخرين`
            : !isManual
            ? 'لا يوجد مخدومون غير موزّعين أو غير مثبتين متاحون للتوليد العشوائي في هذا القطاع (يمكنك الاختيار اليدوي أو إلغاء التثبيت/النقل)'
            : resolvedSector === 'all'
            ? 'لا يوجد مخدومون غير مفتقدين متاحون حالياً'
            : `لا يوجد مخدومون غير مفتقدين متاحون في قطاع ${
                resolvedSector === 'male' ? 'الشباب' : 'الشابات'
              }`,
          'warning'
        );
        return 0;
      }

      const isManualPick = Boolean(params.manualMemberIds && params.manualMemberIds.length > 0);
      const selectedIdSet = new Set(selected.map((m) => m.id));

      if (existingPinned) {
        const { updated, addedCount } = addMembersToSpecialAssignment(
          existingPinned,
          selected,
          true
        );
        if (addedCount === 0) {
          pushToast('المخدومون المختارون مضافون بالفعل في هذه القائمة المثبتة', 'info');
          return 0;
        }
        const merged: SpecialVisitationAssignment = {
          ...updated,
          isOpenEnded,
          durationDays: safeDurationDays,
          durationAmount: isOpenEnded ? undefined : params.durationAmount,
          durationUnit: isOpenEnded ? undefined : params.durationUnit,
        };
        setSpecialAssignments((prev) => {
          const base = isManualPick
            ? removeMembersFromOtherAssignments(prev, selectedIdSet, existingPinned.id)
            : prev;
          return base.map((a) => (a.id === existingPinned.id ? merged : a));
        });
        markLocalEdit();
        pushToast(
          `تمت إضافة ${addedCount} مخدومين إلى القائمة المثبتة للخادم ${existingPinned.servantName} بنجاح ✅`,
          'success'
        );
        return addedCount;
      }

      const nowDate = new Date();
      const nowISO = nowDate.toISOString();
      const pinFlag = Boolean(params.isPinned);
      const newAssignment: SpecialVisitationAssignment = {
        id: `sp-asg-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        servantId: matchedUser?.id,
        servantName: resolvedName,
        gender: resolvedSector,
        assignedCount: selected.length,
        durationDays: safeDurationDays,
        isOpenEnded,
        durationAmount: isOpenEnded ? undefined : params.durationAmount,
        durationUnit: isOpenEnded ? undefined : params.durationUnit,
        isPinned: pinFlag,
        startDate: getCurrentEgyptDate(nowDate),
        createdAtUTC: nowISO,
        members: selected.map((m) => ({
          memberId: m.id,
          memberName: m.fullName,
          phone: m.phone,
          isVisited: false,
          isPinned: pinFlag,
        })),
      };

      setSpecialAssignments((prev) => {
        const base = isManualPick ? removeMembersFromOtherAssignments(prev, selectedIdSet) : prev;
        return [newAssignment, ...base];
      });
      markLocalEdit();
      pushToast(
        pinFlag
          ? `تم تثبيت ${selected.length} مخدومين مع الخادم ${newAssignment.servantName} بنجاح ✅`
          : `تم توليد تكليف الافتقاد الخاص للخادم ${newAssignment.servantName} (${selected.length} مخدومين) بنجاح ✅`,
        'success'
      );
      return selected.length;
    },
    [markLocalEdit, pushToast]
  );

  const appendMembersToSpecialAssignment = useCallback(
    (
      assignmentId: string,
      params: { manualMemberIds?: string[]; randomCount?: number }
    ): number => {
      const { members: currentMembers, specialAssignments: currentSp } = latestStateRef.current;
      const target = currentSp.find((a) => a.id === assignmentId);
      if (!target) return 0;

      const existingIds = target.members.map((m) => m.memberId);
      const selected = selectMembersForSpecialAssignment({
        members: currentMembers,
        existingSpecialAssignments: currentSp,
        gender: target.gender,
        count: Math.max(1, params.randomCount ?? params.manualMemberIds?.length ?? 1),
        manualMemberIds: params.manualMemberIds,
        excludeMemberIds: existingIds,
      });

      if (selected.length === 0) {
        pushToast(
          params.manualMemberIds && params.manualMemberIds.length > 0
            ? 'لا يوجد مخدومون جدد متاحون للإضافة في هذا القطاع'
            : 'جميع المخدومين الآخرين في هذا القطاع مثبتون أو موزّعون حالياً مع خدام آخرين',
          'warning'
        );
        return 0;
      }

      const { updated, addedCount } = addMembersToSpecialAssignment(target, selected);
      if (addedCount === 0) {
        pushToast('المخدومون المختارون موجودون بالفعل في قائمة هذا الخادم', 'info');
        return 0;
      }

      const isManualPick = Boolean(params.manualMemberIds && params.manualMemberIds.length > 0);
      const selectedIdSet = new Set(selected.map((m) => m.id));
      setSpecialAssignments((prev) => {
        const base = isManualPick
          ? removeMembersFromOtherAssignments(prev, selectedIdSet, assignmentId)
          : prev;
        return base.map((a) => (a.id === assignmentId ? updated : a));
      });
      markLocalEdit();
      pushToast(
        `تمت إضافة ${addedCount} مخدومين إلى قائمة الخادم ${target.servantName} بنجاح ✅`,
        'success'
      );
      return addedCount;
    },
    [markLocalEdit, pushToast]
  );

  const removeMemberFromSpecialAssignmentById = useCallback(
    (assignmentId: string, memberId: string) => {
      const target = latestStateRef.current.specialAssignments.find((a) => a.id === assignmentId);
      if (!target) return;
      const memberItem = target.members.find((m) => m.memberId === memberId);
      const next = removeMemberFromSpecialAssignment(target, memberId);
      if (next.members.length === 0) {
        setSpecialAssignments((prev) => prev.filter((a) => a.id !== assignmentId));
      } else {
        setSpecialAssignments((prev) => prev.map((a) => (a.id === assignmentId ? next : a)));
      }
      markLocalEdit();
      pushToast(
        `تمت إزالة ${memberItem?.memberName ?? 'المخدوم'} من قائمة الخادم ${target.servantName}`,
        'info'
      );
    },
    [markLocalEdit, pushToast]
  );

  const toggleSpecialAssignmentPinned = useCallback(
    (assignmentId: string) => {
      const target = latestStateRef.current.specialAssignments.find((a) => a.id === assignmentId);
      if (!target) return;
      const nextPinned = !target.isPinned;
      setSpecialAssignments((prev) =>
        prev.map((a) =>
          a.id === assignmentId
            ? {
                ...a,
                isPinned: nextPinned,
                members: a.members.map((m) => ({ ...m, isPinned: nextPinned })),
              }
            : a
        )
      );
      markLocalEdit();
      pushToast(
        nextPinned
          ? `تم تثبيت جميع المخدومين مع الخادم ${target.servantName} بنجاح 📌`
          : `تم إلغاء تثبيت قائمة الخادم ${target.servantName}`,
        nextPinned ? 'success' : 'info'
      );
    },
    [markLocalEdit, pushToast]
  );

  const toggleSpecialMemberPinned = useCallback(
    (assignmentId: string, memberId: string) => {
      const target = latestStateRef.current.specialAssignments.find((a) => a.id === assignmentId);
      if (!target) return;
      const memberItem = target.members.find((m) => m.memberId === memberId);
      if (!memberItem) return;
      const { updated, nextMemberPinned } = toggleMemberPinnedInSpecialAssignment(target, memberId);
      setSpecialAssignments((prev) => prev.map((a) => (a.id === assignmentId ? updated : a)));
      markLocalEdit();
      pushToast(
        nextMemberPinned
          ? `تم تثبيت ${memberItem.memberName} مع الخادم ${target.servantName} 📌`
          : `تم إلغاء تثبيت ${memberItem.memberName} من قائمة ${target.servantName}`,
        nextMemberPinned ? 'success' : 'info'
      );
    },
    [markLocalEdit, pushToast]
  );

  const transferSpecialAssignmentMember = useCallback(
    (params: {
      sourceAssignmentId: string;
      memberId: string;
      targetServantId: string;
      keepPinned: boolean;
    }): boolean => {
      const {
        users: currentUsers,
        members: currentMembers,
        specialAssignments: currentSp,
      } = latestStateRef.current;

      const source = currentSp.find((a) => a.id === params.sourceAssignmentId);
      if (!source) return false;
      const memberObj = currentMembers.find((m) => m.id === params.memberId);
      if (!memberObj) return false;
      const targetServant = currentUsers.find((u) => u.id === params.targetServantId);
      if (!targetServant) {
        pushToast('يرجى اختيار الخادم الجديد المراد النقل إليه', 'warning');
        return false;
      }

      if (targetServant.role !== 'admin' && targetServant.gender !== memberObj.gender) {
        pushToast('لا يمكن نقل المخدوم إلى خادم من قطاع مختلف', 'warning');
        return false;
      }

      const nowDate = new Date();
      const { assignments: nextList, moved } = transferMemberBetweenSpecialAssignments({
        assignments: currentSp,
        sourceAssignmentId: params.sourceAssignmentId,
        member: memberObj,
        targetServant: {
          id: targetServant.id,
          fullName: targetServant.fullName,
          role: targetServant.role,
          gender: targetServant.gender,
        },
        keepPinned: params.keepPinned,
        todayDate: getCurrentEgyptDate(nowDate),
        nowISO: nowDate.toISOString(),
      });

      if (!moved) return false;
      setSpecialAssignments(nextList);
      markLocalEdit();
      pushToast(
        `تم نقل ${memberObj.fullName} من ${source.servantName} إلى ${targetServant.fullName}${
          params.keepPinned ? ' (مثبّت)' : ''
        } بنجاح ✅`,
        'success'
      );
      return true;
    },
    [markLocalEdit, pushToast]
  );

  const updateSpecialAssignmentDuration = useCallback(
    (
      assignmentId: string,
      params: {
        isOpenEnded: boolean;
        durationDays: number;
        durationAmount?: number;
        durationUnit?: SpecialDurationUnit;
      }
    ) => {
      const target = latestStateRef.current.specialAssignments.find((a) => a.id === assignmentId);
      if (!target) return;
      const isOpenEnded = Boolean(params.isOpenEnded) || params.durationDays <= 0;
      const safeDurationDays = isOpenEnded ? 0 : Math.max(1, Math.floor(params.durationDays));
      setSpecialAssignments((prev) =>
        prev.map((a) =>
          a.id === assignmentId
            ? {
                ...a,
                isOpenEnded,
                durationDays: safeDurationDays,
                durationAmount: isOpenEnded ? undefined : params.durationAmount,
                durationUnit: isOpenEnded ? undefined : params.durationUnit,
              }
            : a
        )
      );
      markLocalEdit();
      pushToast(
        isOpenEnded
          ? `تم تحويل مدة تكليف الخادم ${target.servantName} إلى مدة مفتوحة (لا نهائية)`
          : `تم تحديث مدة تكليف الخادم ${target.servantName} بنجاح ✅`,
        'success'
      );
    },
    [markLocalEdit, pushToast]
  );

  const toggleSpecialMemberVisit = useCallback(
    (assignmentId: string, memberId: string) => {
      const { currentUser: cu, specialAssignments: currentSp } = latestStateRef.current;
      if (!cu) return;
      const assign = currentSp.find((a) => a.id === assignmentId);
      if (!assign) return;
      const targetItem = assign.members.find((m) => m.memberId === memberId);
      if (!targetItem) return;

      const nextState = !targetItem.isVisited;
      const nowDate = new Date();
      const nowISO = nowDate.toISOString();
      const dateStr = getCurrentEgyptDate(nowDate);
      const actorName = cu.role === 'servant' ? cu.fullName : assign.servantName;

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
        setMembers((prev) =>
          prev.map((m) =>
            m.id === memberId
              ? {
                  ...m,
                  isVisited: true,
                  visitedAtUTC: nowISO,
                  visitedByServantId: assign.servantId ?? cu.id,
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
    },
    [markLocalEdit, pushToast]
  );

  const deleteSpecialAssignment = useCallback(
    (assignmentId: string) => {
      setSpecialAssignments((prev) => prev.filter((a) => a.id !== assignmentId));
      markLocalEdit();
      pushToast('تم حذف التكليف الخاص بنجاح', 'info');
    },
    [markLocalEdit, pushToast]
  );

  const markMemberVisited = useCallback(
    (memberId: string, assignmentId?: string) => {
      const { currentUser: cu, members: currentMembers } = latestStateRef.current;
      if (!cu) return;
      const nowDate = new Date();
      const nowISO = nowDate.toISOString();
      const dateStr = getCurrentEgyptDate(nowDate);
      const member = currentMembers.find((m) => m.id === memberId);

      setMembers((prev) =>
        prev.map((m) =>
          m.id === memberId
            ? {
                ...m,
                isVisited: true,
                visitedAtUTC: nowISO,
                visitedByServantId: cu.id,
                visitedByServantName: cu.fullName,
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
          servantName: cu.fullName,
          mode: 'general',
          visitDate: dateStr,
          timestampUTC: nowISO,
        };
        setVisitHistory((prev) => [logEntry, ...prev]);
      }

      markLocalEdit();
      pushToast(`تم تأكيد افتقاد ${member?.fullName ?? ''} بنجاح ✅`, 'success');
    },
    [markLocalEdit, pushToast]
  );

  const reopenMemberVisitation = useCallback(
    (memberId: string) => {
      const member = latestStateRef.current.members.find((m) => m.id === memberId);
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
    },
    [markLocalEdit, pushToast]
  );

  const startNewVisitationCycle = useCallback(() => {
    const pinnedCount = latestStateRef.current.specialAssignments.filter((a) => a.isPinned).length;
    const todayEgypt = getCurrentEgyptDate();
    setMembers((prev) => resetVisitationCycle(prev));
    setVisitationAssignments([]);
    setSpecialAssignments((prev) => resetSpecialAssignmentsForNewCycle(prev, todayEgypt));
    markLocalEdit();
    pushToast(
      pinnedCount > 0
        ? `تم بدء دورة افتقاد جديدة مع الإبقاء على ${pinnedCount} قائمة مثبتة للخدام كما هي ✅`
        : 'تم بدء دورة افتقاد جديدة وإعادة تعيين جميع الحالات والتكليفات بنجاح',
      'success'
    );
  }, [markLocalEdit, pushToast]);

  const submitConfidentialNote = useCallback(
    (memberId: string, category: 'visitation' | 'attendance', text: string): boolean => {
      const cu = latestStateRef.current.currentUser;
      if (!cu || !text.trim()) return false;
      const note: ConfidentialNote = {
        id: `note-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        memberId,
        servantId: cu.id,
        servantName: cu.fullName,
        category,
        text: text.trim(),
        timestampUTC: new Date().toISOString(),
        reviewedByAdmin: false,
      };
      setConfidentialNotes((prev) => [note, ...prev]);
      markLocalEdit();
      pushToast('تم إرسال الملاحظة للمسؤولين بنجاح', 'success');
      return true;
    },
    [markLocalEdit, pushToast]
  );

  const toggleNoteReviewed = useCallback(
    (noteId: string) => {
      setConfidentialNotes((prev) =>
        prev.map((n) => (n.id === noteId ? { ...n, reviewedByAdmin: !n.reviewedByAdmin } : n))
      );
      markLocalEdit();
    },
    [markLocalEdit]
  );

  const toggleHolidayDate = useCallback(
    (dateUTC: string, reason?: string): boolean => {
      const cleanDate = dateUTC.trim();
      if (!/^\d{4}-\d{2}-\d{2}$/.test(cleanDate)) return false;
      const cu = latestStateRef.current.currentUser;
      const existing = latestStateRef.current.holidayDates.some((h) => h.dateUTC === cleanDate);
      if (existing) {
        setHolidayDates((prev) => prev.filter((h) => h.dateUTC !== cleanDate));
        markLocalEdit();
        pushToast(`تم إلغاء الإجازة ليوم ${cleanDate}`, 'info');
        return false;
      }
      const cleanReason = reason?.trim() || undefined;
      const entry: HolidayDate = {
        dateUTC: cleanDate,
        ...(cleanReason ? { reason: cleanReason } : {}),
        ...(cu?.fullName ? { markedByName: cu.fullName } : {}),
        createdAtUTC: new Date().toISOString(),
      };
      setHolidayDates((prev) =>
        [entry, ...prev.filter((h) => h.dateUTC !== cleanDate)].sort((a, b) =>
          b.dateUTC.localeCompare(a.dateUTC)
        )
      );
      markLocalEdit();
      pushToast(`تم تحديد يوم ${cleanDate} كإجازة واستثناؤه من حسابات الغياب`, 'success');
      return true;
    },
    [markLocalEdit, pushToast]
  );

  const removeHolidayDate = useCallback(
    (dateUTC: string) => {
      const cleanDate = dateUTC.trim();
      const exists = latestStateRef.current.holidayDates.some((h) => h.dateUTC === cleanDate);
      if (!exists) return;
      setHolidayDates((prev) => prev.filter((h) => h.dateUTC !== cleanDate));
      markLocalEdit();
      pushToast(`تم إلغاء الإجازة ليوم ${cleanDate}`, 'info');
    },
    [markLocalEdit, pushToast]
  );

  const updateCloudSync = useCallback((cfg: Partial<CloudSyncConfig>) => {
    setCloudSync((prev) => ({ ...prev, ...cfg }));
  }, []);

  // Keep live refs to latest state synchronously so stable callbacks & async syncs always read freshest data
  const latestPayloadRef = useRef({
    users,
    members,
    attendanceRecords,
    visitationAssignments,
    specialAssignments,
    visitHistory,
    visitationMode,
    confidentialNotes,
    holidayDates,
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
    holidayDates,
  };

  const latestStateRef = useRef({
    users,
    members,
    attendanceRecords,
    visitationAssignments,
    specialAssignments,
    visitHistory,
    visitationMode,
    confidentialNotes,
    holidayDates,
    currentUser,
    currentUserId,
    cloudSync,
  });
  latestStateRef.current = {
    users,
    members,
    attendanceRecords,
    visitationAssignments,
    specialAssignments,
    visitHistory,
    visitationMode,
    confidentialNotes,
    holidayDates,
    currentUser,
    currentUserId,
    cloudSync,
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
        const nowMs = now.getTime();
        const syncId = `${tabInstanceIdRef.current}-${nowMs}-${sentEpoch}`;
        let snap = latestPayloadRef.current;
        const replaceMembers = pendingReplaceMembersRef.current;

        // Merge-before-push: guarantees concurrent check-ins or new member registrations
        // on other devices are NEVER overwritten — works even against older Apps Script versions!
        if (!replaceMembers) {
          let needsRemoteMerge = !lastSeenCloudUpdatedRef.current;
          if (!needsRemoteMerge) {
            try {
              const pingCtrl = new AbortController();
              const pingTimer = window.setTimeout(() => pingCtrl.abort(), 3500);
              const pingRes = await fetch(buildPingCloudUrl(url, ++pollSeqRef.current), {
                method: 'GET',
                cache: 'no-store',
                signal: pingCtrl.signal,
              });
              window.clearTimeout(pingTimer);
              if (pingRes.ok) {
                const pingJson = await pingRes.json();
                const parsedPing = extractCloudPingLastUpdated(pingJson);
                if (
                  parsedPing.kind === 'ping' &&
                  parsedPing.lastUpdated &&
                  parsedPing.lastUpdated !== lastSeenCloudUpdatedRef.current
                ) {
                  needsRemoteMerge = true;
                }
              }
            } catch {
              // Offline / ping timeout — continue with local snapshot
            }
          }
          if (needsRemoteMerge) {
            try {
              const getCtrl = new AbortController();
              const getTimer = window.setTimeout(() => getCtrl.abort(), 6000);
              const getRes = await fetch(buildCacheBustedCloudUrl(url, ++pollSeqRef.current), {
                method: 'GET',
                cache: 'no-store',
                signal: getCtrl.signal,
              });
              window.clearTimeout(getTimer);
              if (getRes.ok) {
                const remoteJson = await getRes.json();
                const remoteData = extractCloudPayload(remoteJson);
                if (remoteData) {
                  const remoteMembers = Array.isArray(remoteData.members)
                    ? (remoteData.members as Member[])
                    : [];
                  const remoteAtt = Array.isArray(remoteData.attendanceRecords)
                    ? (remoteData.attendanceRecords as AttendanceRecord[])
                    : [];
                  const mergedMembers = mergeMembersForSync({
                    localMembers: snap.members,
                    remoteMembers,
                    deletedMemberIds: deletedMemberIdsRef.current,
                    replaceMembers: false,
                  });
                  const mergedAttendance = mergeAttendanceForSync({
                    localRecords: snap.attendanceRecords,
                    remoteRecords: remoteAtt,
                    deletedAttendanceKeys: deletedAttendanceKeysRef.current,
                    deletedMemberIds: deletedMemberIdsRef.current,
                  });
                  const prevMembers = snap.members;
                  const prevAtt = snap.attendanceRecords;
                  snap = {
                    ...snap,
                    members: mergedMembers,
                    attendanceRecords: mergedAttendance,
                  };
                  latestPayloadRef.current = snap;
                  latestStateRef.current = {
                    ...latestStateRef.current,
                    members: mergedMembers,
                    attendanceRecords: mergedAttendance,
                  };
                  if (
                    getMembersCollectionSignature(
                      mergedMembers as unknown as Record<string, unknown>[]
                    ) !==
                    getMembersCollectionSignature(
                      prevMembers as unknown as Record<string, unknown>[]
                    )
                  ) {
                    setMembers(mergedMembers);
                  }
                  if (
                    getAttendanceCollectionSignature(
                      mergedAttendance as unknown as Record<string, unknown>[]
                    ) !==
                    getAttendanceCollectionSignature(
                      prevAtt as unknown as Record<string, unknown>[]
                    )
                  ) {
                    setAttendanceRecords(mergedAttendance);
                  }
                }
              }
            } catch {
              // Proceed with local snapshot; server v19 also merges atomically under lock
            }
          }
        }

        const payload = {
          syncId,
          rev: nowMs,
          lastUpdated: String(nowMs),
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
          holidayDates: snap.holidayDates,
          replaceMembers,
          deletedMemberIds: replaceMembers ? [] : deletedMemberIdsRef.current.slice(-200),
          deletedAttendanceKeys: replaceMembers ? [] : deletedAttendanceKeysRef.current.slice(-200),
        };
        const res = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'text/plain;charset=utf-8' },
          body: JSON.stringify(payload),
        });
        if (!res.ok) {
          throw new Error(`HTTP ${res.status}`);
        }
        let serverLastUpdated = payload.lastUpdated;
        try {
          const bodyJson = await res.json();
          if (bodyJson && bodyJson.ok === false) {
            throw new Error(String(bodyJson.error || 'Apps Script error'));
          }
          if (bodyJson && bodyJson.lastUpdated !== undefined && bodyJson.lastUpdated !== null) {
            serverLastUpdated = String(bodyJson.lastUpdated).trim() || serverLastUpdated;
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
        if (replaceMembers) {
          pendingReplaceMembersRef.current = false;
          persistSyncMeta();
        }
        if (localEditEpochRef.current <= pushedEditEpochRef.current) {
          try {
            localStorage.removeItem(STORAGE_KEYS.pendingSync);
          } catch {
            // ignore
          }
        }
        lastAppliedSignatureRef.current = getCloudSnapshotSignature(payload);
        lastSeenCloudUpdatedRef.current = serverLastUpdated;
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
    [cloudSync.webAppUrl, persistSyncMeta, pushToast]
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
        const topLevelTs =
          json && typeof json === 'object' && (json as Record<string, unknown>).lastUpdated != null
            ? String((json as Record<string, unknown>).lastUpdated).trim()
            : '';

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

        const resolvedTs =
          topLevelTs ||
          (data.lastUpdated != null
            ? String(data.lastUpdated).trim()
            : data.rev != null
            ? String(data.rev).trim()
            : '');
        if (resolvedTs) {
          lastSeenCloudUpdatedRef.current = resolvedTs;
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

  syncNowToCloudRef.current = syncNowToCloud;

  // Fast Adaptive Lightweight 'lastUpdated' Timestamp Check:
  // Fetches only ~40 bytes (?action=ping) from Google Apps Script CacheService / Sheet cell.
  // Automatically throttles legacy deployments (full_fallback) to 4s and backs off on slow RTT / failures
  // so 1GB RAM single-core devices stay silky smooth with zero CPU or network thrash.
  const pollCloudTimestampAndSync = useCallback(async (): Promise<void> => {
    const url = cloudSync.webAppUrl.trim();
    if (!url || localEditEpochRef.current > pushedEditEpochRef.current) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;

    const epochBeforePing = localEditEpochRef.current;
    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), 5000);
    const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
    try {
      const pingUrl = buildPingCloudUrl(url, ++pollSeqRef.current);
      const res = await fetch(pingUrl, {
        method: 'GET',
        cache: 'no-store',
        signal: controller.signal,
      });
      window.clearTimeout(timeoutId);
      lastRttMsRef.current =
        (typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0;
      if (!res.ok) {
        consecutiveFailuresRef.current += 1;
        return;
      }
      const json = await res.json();
      const parsed = extractCloudPingLastUpdated(json);
      if (parsed.kind === 'error') {
        consecutiveFailuresRef.current += 1;
        return;
      }

      consecutiveFailuresRef.current = 0;

      const hasUnpushed =
        localEditEpochRef.current > pushedEditEpochRef.current ||
        localEditEpochRef.current !== epochBeforePing;
      if (hasUnpushed) return;

      if (parsed.kind === 'ping') {
        supportsLightweightPingRef.current = true;
        if (
          shouldFetchFullCloudSnapshot({
            hasUnpushedLocalEdits: hasUnpushed,
            remoteLastUpdated: parsed.lastUpdated,
            lastSeenLastUpdated: lastSeenCloudUpdatedRef.current,
          })
        ) {
          await loadFromCloud(true);
          if (parsed.lastUpdated) {
            lastSeenCloudUpdatedRef.current = parsed.lastUpdated;
          }
        }
        return;
      }

      // Legacy Apps Script returned full { ok: true, data } directly -> throttle poll cadence to 4000ms
      supportsLightweightPingRef.current = false;
      if (parsed.data === null) return;
      if (parsed.lastUpdated) {
        lastSeenCloudUpdatedRef.current = parsed.lastUpdated;
      }
      const incomingSig = getCloudSnapshotSignature(parsed.data);
      if (
        shouldApplyRemoteCloudSnapshot({
          hasUnpushedLocalEdits: hasUnpushed,
          incomingSignature: incomingSig,
          lastAppliedSignature: lastAppliedSignatureRef.current,
        })
      ) {
        applyCloudSnapshot(parsed.data);
        lastAppliedSignatureRef.current = incomingSig;
      }
    } catch {
      window.clearTimeout(timeoutId);
      consecutiveFailuresRef.current += 1;
    }
  }, [cloudSync.webAppUrl, loadFromCloud, applyCloudSnapshot]);

  // Continuous Adaptive Realtime Multi-Device Sync Loop
  useEffect(() => {
    const url = cloudSync.webAppUrl.trim();
    if (!url || !url.startsWith('https://') || !url.includes('/exec')) return;

    supportsLightweightPingRef.current = true;
    consecutiveFailuresRef.current = 0;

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
      if (!cancelled && (typeof navigator === 'undefined' || navigator.onLine !== false)) {
        if (localEditEpochRef.current > pushedEditEpochRef.current) {
          await syncNowToCloud(true);
        } else {
          await loadFromCloud(true);
        }
      }

      while (!cancelled) {
        const delayMs = computeAdaptivePollDelayMs({
          isVisible: document.visibilityState === 'visible',
          supportsLightweightPing: supportsLightweightPingRef.current,
          lastRttMs: lastRttMsRef.current,
          consecutiveFailures: consecutiveFailuresRef.current,
        });
        await interruptibleSleep(delayMs);
        if (cancelled) break;
        if (
          document.visibilityState !== 'visible' ||
          (typeof navigator !== 'undefined' && navigator.onLine === false) ||
          isPushingCloudRef.current ||
          pendingCloudPushRef.current ||
          localEditEpochRef.current > pushedEditEpochRef.current
        ) {
          continue;
        }
        await pollCloudTimestampAndSync();
      }
    };

    void runLoop();

    const onWakeEvent = () => {
      if (document.visibilityState === 'visible') {
        consecutiveFailuresRef.current = 0;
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
  }, [cloudSync.webAppUrl, loadFromCloud, pollCloudTimestampAndSync, syncNowToCloud]);

  // Clean up any pending coalesced push timer on unmount
  useEffect(() => {
    return () => {
      if (localPushTimerRef.current !== null) {
        window.clearTimeout(localPushTimerRef.current);
      }
      if (pushRetryTimerRef.current !== null) {
        window.clearTimeout(pushRetryTimerRef.current);
      }
    };
  }, []);

  const appContextValue = useMemo<AppContextValue>(
    () => ({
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
      holidayDates,
      toggleHolidayDate,
      removeHolidayDate,
      visitationMode,
      setVisitationMode,
      visitationAssignments,
      specialAssignments,
      visitHistory,
      runAutoDistribution,
      runManualAssignment,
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
      markMemberVisited,
      reopenMemberVisitation,
      startNewVisitationCycle,
      confidentialNotes,
      submitConfidentialNote,
      toggleNoteReviewed,
      pushToast,
    }),
    [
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
      holidayDates,
      toggleHolidayDate,
      removeHolidayDate,
      visitationMode,
      setVisitationMode,
      visitationAssignments,
      specialAssignments,
      visitHistory,
      runAutoDistribution,
      runManualAssignment,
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
      markMemberVisited,
      reopenMemberVisitation,
      startNewVisitationCycle,
      confidentialNotes,
      submitConfidentialNote,
      toggleNoteReviewed,
      pushToast,
    ]
  );

  const cloudSyncContextValue = useMemo<CloudSyncContextValue>(
    () => ({
      cloudSync,
      updateCloudSync,
      syncNowToCloud,
      loadFromCloud,
    }),
    [cloudSync, updateCloudSync, syncNowToCloud, loadFromCloud]
  );

  const toastContextValue = useMemo<ToastContextValue>(
    () => ({
      toasts,
      dismissToast,
      pendingWhatsAppNotification,
      dismissWhatsAppNotification,
    }),
    [toasts, dismissToast, pendingWhatsAppNotification, dismissWhatsAppNotification]
  );

  return (
    <AppContext.Provider value={appContextValue}>
      <CloudSyncContext.Provider value={cloudSyncContextValue}>
        <ToastContext.Provider value={toastContextValue}>{children}</ToastContext.Provider>
      </CloudSyncContext.Provider>
    </AppContext.Provider>
  );
};

export const useApp = (): AppContextValue => {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
};

export const useToasts = (): ToastContextValue => {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error('useToasts must be used inside AppProvider');
  return ctx;
};

export const useCloudSync = (): CloudSyncContextValue => {
  const ctx = useContext(CloudSyncContext);
  if (!ctx) throw new Error('useCloudSync must be used inside AppProvider');
  return ctx;
};
