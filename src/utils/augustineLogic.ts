import type {
  AbsenceDurationUnit,
  AssignmentPeriodType,
  AttendanceRecord,
  CloudSyncConfig,
  Gender,
  HolidayDate,
  Member,
  Role,
  SpecialAssignmentMember,
  SpecialAssignmentSector,
  SpecialDurationUnit,
  SpecialVisitationAssignment,
  TabId,
  UserAccount,
  VisitationAssignment,
} from '../types/app';

export function safeParseJson<T>(raw: string | null, fallback: T): T {
  if (!raw) return fallback;
  try {
    const parsed = JSON.parse(raw);
    return parsed === null || parsed === undefined ? fallback : (parsed as T);
  } catch {
    return fallback;
  }
}

export const EGYPT_TIMEZONE = 'Africa/Cairo';

const EGYPT_DATE_FORMATTER = (() => {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: EGYPT_TIMEZONE,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
  } catch {
    return null;
  }
})();

const EGYPT_TIME_FORMATTER = (() => {
  try {
    return new Intl.DateTimeFormat('ar-EG', {
      timeZone: EGYPT_TIMEZONE,
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: true,
      numberingSystem: 'latn',
    });
  } catch {
    return null;
  }
})();

const EGYPT_SHORT_TIME_FORMATTER = (() => {
  try {
    return new Intl.DateTimeFormat('ar-EG', {
      timeZone: EGYPT_TIMEZONE,
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
      numberingSystem: 'latn',
    });
  } catch {
    return null;
  }
})();

/**
 * Returns the exact current date (YYYY-MM-DD) in Egypt timezone (Africa/Cairo),
 * accounting accurately for UTC+2 / DST transitions.
 */
export function getCurrentEgyptDate(now: Date = new Date()): string {
  if (EGYPT_DATE_FORMATTER) {
    try {
      const parts = EGYPT_DATE_FORMATTER.formatToParts(now);
      const y = parts.find((p) => p.type === 'year')?.value;
      const m = parts.find((p) => p.type === 'month')?.value;
      const d = parts.find((p) => p.type === 'day')?.value;
      if (y && m && d) {
        return `${y}-${m}-${d}`;
      }
    } catch {
      // Fallback below
    }
  }
  const cairoMs = now.getTime() + 2 * 60 * 60 * 1000;
  return new Date(cairoMs).toISOString().split('T')[0];
}

/**
 * Alias kept for backward compatibility — always returns live Egypt (Africa/Cairo) date YYYY-MM-DD.
 */
export function getCurrentUTCDate(now: Date = new Date()): string {
  return getCurrentEgyptDate(now);
}

/**
 * Returns the exact Universal Time Coordinated (UTC) date YYYY-MM-DD (never offset by Cairo/local TZ).
 */
export function getTrueUTCDate(now: Date = new Date()): string {
  return now.toISOString().split('T')[0];
}

/**
 * Returns the live second-accurate wall-clock time in Egypt (Africa/Cairo), e.g. "12:08:42 ص".
 */
export function getCurrentEgyptTime(now: Date = new Date()): string {
  if (EGYPT_TIME_FORMATTER) {
    try {
      return EGYPT_TIME_FORMATTER.format(now);
    } catch {
      // Fallback below
    }
  }
  const cairoMs = now.getTime() + 2 * 60 * 60 * 1000;
  return new Date(cairoMs).toISOString().slice(11, 19);
}

export function formatTimeFromUTC(iso: string): string {
  if (!EGYPT_SHORT_TIME_FORMATTER) return '';
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    return EGYPT_SHORT_TIME_FORMATTER.format(d);
  } catch {
    return '';
  }
}

export function formatTimeWithSecondsFromUTC(iso: string): string {
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    if (EGYPT_TIME_FORMATTER) {
      return EGYPT_TIME_FORMATTER.format(d);
    }
    const cairoMs = d.getTime() + 2 * 60 * 60 * 1000;
    return new Date(cairoMs).toISOString().slice(11, 19);
  } catch {
    return '';
  }
}

/**
 * Normalizes Arabic text for forgiving search:
 * أ / إ / آ -> ا, ة -> ه, ى -> ي, strips tashkeel diacritics & extra spaces.
 */
export function normalizeArabic(text: string): string {
  return text
    .trim()
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/\s+/g, ' ');
}

export function matchesArabicSearch(target: string, query: string): boolean {
  const q = normalizeArabic(query);
  if (!q) return true;
  return normalizeArabic(target).includes(q);
}

/**
 * Strict Gender Isolation:
 * - Admins see all members (optionally filtered by genderFilter).
 * - Male servants ONLY see male members.
 * - Female servants ONLY see female members.
 */
export function getVisibleMembersForUser(
  members: Member[],
  user: UserAccount,
  adminGenderFilter: 'all' | Gender = 'all'
): Member[] {
  if (user.role === 'admin') {
    if (adminGenderFilter === 'all') return members;
    return members.filter((m) => m.gender === adminGenderFilter);
  }
  return members.filter((m) => m.gender === user.gender);
}

/**
 * Returns true when a user is allowed to take attendance across both genders
 * (either Admin or a Servant explicitly granted `canTakeAttendanceAllGenders`).
 */
export function canUserTakeCrossGenderAttendance(user: UserAccount): boolean {
  return user.role === 'admin' || Boolean(user.canTakeAttendanceAllGenders);
}

/**
 * Attendance-scoped member visibility:
 * - Admin or Servant with `canTakeAttendanceAllGenders` can view both genders
 *   and optionally filter by `genderFilter` ('all' | 'male' | 'female').
 * - Standard Servants remain strictly isolated to their own gender.
 */
export function getAttendanceVisibleMembersForUser(
  members: Member[],
  user: UserAccount,
  genderFilter: 'all' | Gender = 'all'
): Member[] {
  if (canUserTakeCrossGenderAttendance(user)) {
    if (genderFilter === 'all') return members;
    return members.filter((m) => m.gender === genderFilter);
  }
  return members.filter((m) => m.gender === user.gender);
}

/**
 * Strict Permission-Based Tab Visibility:
 * - Admin gets all dashboards (including Analytics & Servants Manager).
 * - Servant gets ONLY the exact dashboards explicitly enabled in Servants Manager.
 */
export function getAllowedTabsForUser(user: UserAccount): TabId[] {
  if (user.role === 'admin') {
    return [
      'admin_analytics',
      'attendance',
      'today_attendance',
      'visitation',
      'absence_tracking',
      'birthdays',
      'attendance_by_date',
      'attendance_archive',
      'master_database',
      'servants_manager',
    ];
  }
  const tabs: TabId[] = [];
  if (
    user.canTakeAttendance ||
    user.canTakeAttendanceAllGenders ||
    user.canAddMembers ||
    user.canEditMembers ||
    user.canReviewIssuesInAttendance
  ) {
    tabs.push('attendance');
  }
  if (user.canViewTodayAttendance) {
    tabs.push('today_attendance');
  }
  if (user.canDoVisitation) {
    tabs.push('visitation');
  }
  if (user.canViewAbsenceTracking) {
    tabs.push('absence_tracking');
  }
  if (user.canViewBirthdays) {
    tabs.push('birthdays');
  }
  if (user.canViewAttendanceByDate) {
    tabs.push('attendance_by_date');
  }
  if (user.canViewAttendanceArchive) {
    tabs.push('attendance_archive');
  }
  if (
    user.canViewMasterDatabase ||
    user.canEditMembersInDatabase ||
    user.canReviewIssuesInDatabase
  ) {
    tabs.push('master_database');
  }
  return tabs;
}

export interface MemberAttendanceSummary {
  lastDateUTC: string | null;
  totalCount: number;
}

/**
 * Single-pass O(R) index mapping memberId -> { lastDateUTC, totalCount }.
 * Replaces repeated O(R) array scans inside member tables (eliminates O(M * R) freezes).
 */
export function buildAttendanceSummaryMap(
  records: AttendanceRecord[]
): Map<string, MemberAttendanceSummary> {
  const map = new Map<string, MemberAttendanceSummary>();
  for (let i = 0; i < records.length; i++) {
    const r = records[i];
    const existing = map.get(r.memberId);
    if (!existing) {
      map.set(r.memberId, { lastDateUTC: r.dateUTC, totalCount: 1 });
    } else {
      existing.totalCount += 1;
      if (r.dateUTC > (existing.lastDateUTC ?? '')) {
        existing.lastDateUTC = r.dateUTC;
      }
    }
  }
  return map;
}

export function getMemberAttendanceSummary(
  memberId: string,
  records: AttendanceRecord[]
): MemberAttendanceSummary {
  let latest: string | null = null;
  let totalCount = 0;
  for (let i = 0; i < records.length; i++) {
    const r = records[i];
    if (r.memberId === memberId) {
      totalCount += 1;
      if (latest === null || r.dateUTC > latest) {
        latest = r.dateUTC;
      }
    }
  }
  return { lastDateUTC: latest, totalCount };
}

export type HolidayDateInput = string | HolidayDate;

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Normalizes a list of holiday entries (strings or HolidayDate objects) into a deduplicated
 * Set of valid YYYY-MM-DD date strings.
 */
export function normalizeHolidayDateSet(
  holidayDates?: readonly HolidayDateInput[] | Set<string>
): Set<string> {
  if (!holidayDates) return new Set<string>();
  if (holidayDates instanceof Set) {
    const out = new Set<string>();
    holidayDates.forEach((d) => {
      const clean = typeof d === 'string' ? d.trim() : '';
      if (ISO_DATE_RE.test(clean)) out.add(clean);
    });
    return out;
  }
  const out = new Set<string>();
  for (let i = 0; i < holidayDates.length; i++) {
    const item = holidayDates[i];
    const clean =
      typeof item === 'string'
        ? item.trim()
        : item && typeof item === 'object' && typeof item.dateUTC === 'string'
        ? item.dateUTC.trim()
        : '';
    if (ISO_DATE_RE.test(clean)) out.add(clean);
  }
  return out;
}

/**
 * Normalizes and deduplicates raw holiday entries (e.g. from localStorage or cloud sync)
 * into clean HolidayDate objects sorted newest-first.
 */
export function normalizeHolidayDatesList(raw: unknown): HolidayDate[] {
  if (!Array.isArray(raw)) return [];
  const byDate = new Map<string, HolidayDate>();
  for (let i = 0; i < raw.length; i++) {
    const item = raw[i];
    if (typeof item === 'string') {
      const clean = item.trim();
      if (ISO_DATE_RE.test(clean) && !byDate.has(clean)) {
        byDate.set(clean, { dateUTC: clean });
      }
    } else if (item && typeof item === 'object') {
      const rec = item as Record<string, unknown>;
      const clean = typeof rec.dateUTC === 'string' ? rec.dateUTC.trim() : '';
      if (!ISO_DATE_RE.test(clean)) continue;
      const reason = typeof rec.reason === 'string' ? rec.reason.trim() : undefined;
      const markedByName =
        typeof rec.markedByName === 'string' ? rec.markedByName.trim() : undefined;
      const createdAtUTC =
        typeof rec.createdAtUTC === 'string' ? rec.createdAtUTC.trim() : undefined;
      byDate.set(clean, {
        dateUTC: clean,
        ...(reason ? { reason } : {}),
        ...(markedByName ? { markedByName } : {}),
        ...(createdAtUTC ? { createdAtUTC } : {}),
      });
    }
  }
  return Array.from(byDate.values()).sort((a, b) => b.dateUTC.localeCompare(a.dateUTC));
}

/**
 * Counts how many marked holiday dates fall strictly after a member's last attendance
 * and on or before the reference date: (lastDateUTC, referenceDateUTC].
 */
export function countSkippedHolidaysBetween(
  lastDateUTC: string,
  referenceDateUTC: string,
  holidaySet: Set<string>
): number {
  if (!holidaySet || holidaySet.size === 0) return 0;
  if (!lastDateUTC || !referenceDateUTC || referenceDateUTC <= lastDateUTC) return 0;
  let skipped = 0;
  holidaySet.forEach((h) => {
    if (h > lastDateUTC && h <= referenceDateUTC) {
      skipped += 1;
    }
  });
  return skipped;
}

/**
 * Computes effective absence days while skipping any marked holiday dates in
 * (lastDateUTC, referenceDateUTC]. Since meetings are weekly, each skipped holiday
 * deducts 7 calendar days so members are never penalized for holidays with no meeting.
 */
export function computeEffectiveAbsenceDays(
  lastDateUTC: string,
  referenceDateUTC: string,
  holidayDatesOrSet?: readonly HolidayDateInput[] | Set<string>,
  endMsOverride?: number
): { rawDays: number; skippedHolidays: number; effectiveDays: number } | null {
  const endMs =
    endMsOverride !== undefined ? endMsOverride : Date.parse(`${referenceDateUTC}T00:00:00Z`);
  const rawDays = diffDaysFromDateStrings(lastDateUTC, endMs);
  if (rawDays === null) return null;
  const holidaySet =
    holidayDatesOrSet instanceof Set
      ? holidayDatesOrSet
      : normalizeHolidayDateSet(holidayDatesOrSet);
  const skippedHolidays = countSkippedHolidaysBetween(lastDateUTC, referenceDateUTC, holidaySet);
  const effectiveDays = Math.max(0, rawDays - skippedHolidays * 7);
  return { rawDays, skippedHolidays, effectiveDays };
}

function diffDaysFromDateStrings(startDateUTC: string, endMs: number): number | null {
  const start = Date.parse(`${startDateUTC}T00:00:00Z`);
  if (Number.isNaN(start) || Number.isNaN(endMs)) return null;
  return Math.max(0, Math.floor((endMs - start) / 86400000));
}

export function getDaysSinceLastAttendance(
  memberId: string,
  records: AttendanceRecord[],
  todayUTC: string = getCurrentUTCDate(),
  holidayDates?: readonly HolidayDateInput[]
): number | null {
  const { lastDateUTC } = getMemberAttendanceSummary(memberId, records);
  if (!lastDateUTC) return null;
  const result = computeEffectiveAbsenceDays(lastDateUTC, todayUTC, holidayDates);
  return result ? result.effectiveDays : null;
}

export function isMemberPresentOnDate(
  records: AttendanceRecord[],
  memberId: string,
  dateUTC: string
): boolean {
  return records.some((r) => r.memberId === memberId && r.dateUTC === dateUTC);
}

export function toggleMemberAttendance(
  records: AttendanceRecord[],
  memberId: string,
  dateUTC: string,
  actor: UserAccount,
  idFactory: () => string = () => `att-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`
): { nextRecords: AttendanceRecord[]; added: boolean } {
  const existingIdx = records.findIndex(
    (r) => r.memberId === memberId && r.dateUTC === dateUTC
  );
  if (existingIdx >= 0) {
    return {
      nextRecords: records.filter((_, idx) => idx !== existingIdx),
      added: false,
    };
  }
  const newRec: AttendanceRecord = {
    id: idFactory(),
    memberId,
    dateUTC,
    timestampUTC: new Date().toISOString(),
    recordedById: actor.id,
    recordedByName: actor.fullName,
  };
  return {
    nextRecords: [newRec, ...records],
    added: true,
  };
}

/**
 * SMART RANDOM AUTO-DISTRIBUTION WITH STRICT ANTI-REPETITION:
 * - Strictly selects ONLY from members matching targetGender where isVisited === false
 *   AND not currently holding an active (uncompleted) assignment.
 * - Matches strictly Male Members -> Male Servants (with canDoVisitation),
 *   Female Members -> Female Servants (with canDoVisitation).
 * - If countPerServant is null/undefined/0, distributes all available unvisited members evenly.
 */
export function autoDistributeVisitation(params: {
  members: Member[];
  users: UserAccount[];
  existingAssignments: VisitationAssignment[];
  targetGender: Gender;
  countPerServant?: number | null;
  periodType: AssignmentPeriodType;
  startDate?: string;
  endDate?: string;
  randomFn?: () => number;
}): {
  newAssignments: VisitationAssignment[];
  assignedCount: number;
  eligibleServantsCount: number;
} {
  const {
    members,
    users,
    existingAssignments,
    targetGender,
    countPerServant,
    periodType,
    startDate,
    endDate,
    randomFn = Math.random,
  } = params;

  const eligibleServants = users.filter(
    (u) => u.role === 'servant' && u.gender === targetGender && u.canDoVisitation
  );

  if (eligibleServants.length === 0) {
    return { newAssignments: [], assignedCount: 0, eligibleServantsCount: 0 };
  }

  const activeAssignedMemberIds = new Set(
    existingAssignments.filter((a) => !a.completed).map((a) => a.memberId)
  );

  // STRICT ANTI-REPETITION POOL: only unvisited + not currently assigned + matching gender
  const pool = members.filter(
    (m) =>
      m.gender === targetGender &&
      !m.isVisited &&
      !activeAssignedMemberIds.has(m.id)
  );

  // Fisher-Yates shuffle
  const shuffled = [...pool];
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(randomFn() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }

  const maxTotal =
    countPerServant && countPerServant > 0
      ? Math.min(shuffled.length, countPerServant * eligibleServants.length)
      : shuffled.length;

  const nowISO = new Date().toISOString();
  const newAssignments: VisitationAssignment[] = [];

  // Track current active load per servant for fairness
  const load = new Map<string, number>();
  for (const srv of eligibleServants) {
    load.set(
      srv.id,
      existingAssignments.filter((a) => !a.completed && a.servantId === srv.id).length
    );
  }

  const perServantAdded = new Map<string, number>();
  for (const srv of eligibleServants) {
    perServantAdded.set(srv.id, 0);
  }

  for (let i = 0; i < maxTotal; i++) {
    const member = shuffled[i];
    const availableServants = eligibleServants.filter((srv) =>
      countPerServant && countPerServant > 0
        ? (perServantAdded.get(srv.id) ?? 0) < countPerServant
        : true
    );
    if (availableServants.length === 0) break;

    let chosen = availableServants[0];
    let minLoad = load.get(chosen.id) ?? 0;
    for (let k = 1; k < availableServants.length; k++) {
      const candidateLoad = load.get(availableServants[k].id) ?? 0;
      if (candidateLoad < minLoad) {
        chosen = availableServants[k];
        minLoad = candidateLoad;
      }
    }

    load.set(chosen.id, minLoad + 1);
    perServantAdded.set(chosen.id, (perServantAdded.get(chosen.id) ?? 0) + 1);

    newAssignments.push({
      id: `asg-${Date.now()}-${i}-${Math.random().toString(36).slice(2, 5)}`,
      memberId: member.id,
      servantId: chosen.id,
      servantName: chosen.fullName,
      gender: targetGender,
      periodType,
      startDate: periodType === 'fixed' ? startDate : undefined,
      endDate: periodType === 'fixed' ? endDate : undefined,
      assignedAtUTC: nowISO,
      completed: false,
    });
  }

  return {
    newAssignments,
    assignedCount: newAssignments.length,
    eligibleServantsCount: eligibleServants.length,
  };
}

export function resetVisitationCycle(members: Member[]): Member[] {
  return members.map((m) => ({
    ...m,
    isVisited: false,
    visitedAtUTC: undefined,
    visitedByServantId: undefined,
    visitedByServantName: undefined,
  }));
}

export interface UpcomingBirthday {
  member: Member;
  daysUntil: number;
  isToday: boolean;
}

export function getUpcomingBirthdays(
  members: Member[],
  withinDays: number = 30,
  todayUTC: string = getCurrentUTCDate()
): UpcomingBirthday[] {
  const todayDate = new Date(`${todayUTC}T00:00:00Z`);
  const year = todayDate.getUTCFullYear();
  const result: UpcomingBirthday[] = [];

  for (const m of members) {
    if (!m.birthDate || !/^\d{4}-\d{2}-\d{2}$/.test(m.birthDate)) continue;
    const [, mm, dd] = m.birthDate.split('-').map(Number);
    if (!mm || !dd) continue;

    let nextBday = new Date(Date.UTC(year, mm - 1, dd));
    if (nextBday.getTime() < todayDate.getTime()) {
      nextBday = new Date(Date.UTC(year + 1, mm - 1, dd));
    }
    const diffDays = Math.round((nextBday.getTime() - todayDate.getTime()) / 86400000);
    if (diffDays >= 0 && diffDays <= withinDays) {
      result.push({
        member: m,
        daysUntil: diffDays,
        isToday: diffDays === 0,
      });
    }
  }

  return result.sort((a, b) => a.daysUntil - b.daysUntil);
}

export interface BirthdayEntryUTC {
  member: Member;
  /** Signed day offset from UTC today: 0 = today, +1..+30 = upcoming, -1..-7 = past */
  dayOffset: number;
  /** Absolute number of days from today */
  absDays: number;
  /** Celebration date in YYYY-MM-DD (UTC) */
  celebrationDateUTC: string;
  /** Turning age (null if birth year is invalid/missing) */
  turningAge: number | null;
}

export interface BirthdaysBreakdownUTC {
  todayUTC: string;
  today: BirthdayEntryUTC[];
  upcomingWeek: BirthdayEntryUTC[]; // +1 .. +7 days after today (UTC)
  previousWeek: BirthdayEntryUTC[]; // -1 .. -7 days before today (UTC)
  within30Days: BirthdayEntryUTC[]; // 0 .. +30 days from today (UTC)
}

/**
 * Computes exact UTC-based birthday groups:
 * - today: exact match on today's UTC month/day (dayOffset === 0)
 * - upcomingWeek: every birthday falling in the next 7 days (+1..+7 from today UTC), handling Dec->Jan wraparound
 * - previousWeek: every birthday that fell in the previous 7 days (-1..-7 before today UTC), handling Jan->Dec wraparound
 * - within30Days: every birthday falling within 0..+30 days from today UTC
 */
export function getBirthdaysBreakdownUTC(
  members: Member[],
  todayUTC: string = getTrueUTCDate()
): BirthdaysBreakdownUTC {
  const baseDate = new Date(`${todayUTC}T00:00:00Z`);
  const baseMs = baseDate.getTime();
  const baseYear = baseDate.getUTCFullYear();

  const today: BirthdayEntryUTC[] = [];
  const upcomingWeek: BirthdayEntryUTC[] = [];
  const previousWeek: BirthdayEntryUTC[] = [];
  const within30Days: BirthdayEntryUTC[] = [];

  if (Number.isNaN(baseMs)) {
    return { todayUTC, today, upcomingWeek, previousWeek, within30Days };
  }

  for (const m of members) {
    if (!m.birthDate || !/^\d{4}-\d{2}-\d{2}$/.test(m.birthDate)) continue;
    const [birthYear, mm, dd] = m.birthDate.split('-').map(Number);
    if (!mm || !dd || mm < 1 || mm > 12 || dd < 1 || dd > 31) continue;

    // Evaluate candidate occurrences in (baseYear - 1, baseYear, baseYear + 1) to handle year boundaries cleanly
    const candidates = [baseYear - 1, baseYear, baseYear + 1].map((yr) => {
      const dt = new Date(Date.UTC(yr, mm - 1, dd));
      const offset = Math.round((dt.getTime() - baseMs) / 86400000);
      const iso = dt.toISOString().split('T')[0];
      const age = birthYear > 1900 && birthYear <= yr ? yr - birthYear : null;
      return { offset, iso, age };
    });

    // Nearest non-negative occurrence for Today / Upcoming Week / Within 30 Days
    const nextOcc = candidates
      .filter((c) => c.offset >= 0)
      .sort((a, b) => a.offset - b.offset)[0];

    if (nextOcc) {
      const entry: BirthdayEntryUTC = {
        member: m,
        dayOffset: nextOcc.offset,
        absDays: nextOcc.offset,
        celebrationDateUTC: nextOcc.iso,
        turningAge: nextOcc.age,
      };
      if (nextOcc.offset === 0) {
        today.push(entry);
      }
      if (nextOcc.offset >= 1 && nextOcc.offset <= 7) {
        upcomingWeek.push(entry);
      }
      if (nextOcc.offset >= 0 && nextOcc.offset <= 30) {
        within30Days.push(entry);
      }
    }

    // Nearest strictly negative occurrence for Previous Week (-1 .. -7 days)
    const prevOcc = candidates
      .filter((c) => c.offset < 0 && c.offset >= -7)
      .sort((a, b) => b.offset - a.offset)[0];

    if (prevOcc) {
      previousWeek.push({
        member: m,
        dayOffset: prevOcc.offset,
        absDays: Math.abs(prevOcc.offset),
        celebrationDateUTC: prevOcc.iso,
        turningAge: prevOcc.age,
      });
    }
  }

  const byNameAr = (a: BirthdayEntryUTC, b: BirthdayEntryUTC) =>
    a.member.fullName.localeCompare(b.member.fullName, 'ar');

  today.sort(byNameAr);
  upcomingWeek.sort((a, b) => a.dayOffset - b.dayOffset || byNameAr(a, b));
  previousWeek.sort((a, b) => a.absDays - b.absDays || byNameAr(a, b));
  within30Days.sort((a, b) => a.dayOffset - b.dayOffset || byNameAr(a, b));

  return { todayUTC, today, upcomingWeek, previousWeek, within30Days };
}

export function normalizePhoneDigits(raw: string): string {
  const arabicIndic = '٠١٢٣٤٥٦٧٨٩';
  const easternArabic = '۰۱۲۳۴۵۶۷۸۹';
  let out = '';
  for (const ch of raw) {
    const idxA = arabicIndic.indexOf(ch);
    if (idxA >= 0) {
      out += String(idxA);
      continue;
    }
    const idxE = easternArabic.indexOf(ch);
    if (idxE >= 0) {
      out += String(idxE);
      continue;
    }
    if (/\d/.test(ch)) {
      out += ch;
    }
  }
  return out;
}

export function matchesMemberSearch(
  member: Pick<Member, 'fullName' | 'phone' | 'stage'>,
  query: string
): boolean {
  const trimmed = query.trim();
  if (!trimmed) return true;
  if (matchesArabicSearch(member.fullName, trimmed)) return true;
  if (member.stage && matchesArabicSearch(member.stage, trimmed)) return true;

  const qDigits = normalizePhoneDigits(trimmed);
  if (qDigits.length > 0) {
    const phoneDigits = normalizePhoneDigits(member.phone || '');
    if (phoneDigits.includes(qDigits)) return true;
  }
  return (member.phone || '').toLowerCase().includes(trimmed.toLowerCase());
}

export function findDatabaseSheetName(sheetNames: string[]): string | undefined {
  if (sheetNames.length === 0) return undefined;
  const target = normalizeArabic('قاعدة البيانات');
  const exact = sheetNames.find((name) => {
    const cleaned = normalizeArabic(name.replace(/\u00A0/g, ' '));
    return cleaned === target || cleaned.includes(target);
  });
  return exact ?? sheetNames[0];
}

const KNOWN_FEMALE_FIRST_NAMES = [
  'بربار',
  'جويل',
  'جيسك',
  'فبروني',
  'فيلومين',
  'فلومين',
  'كاترين',
  'مارين',
  'يوستين',
  'مريم',
  'مريان',
  'مريهام',
  'دميان',
  'فيرين',
  'فيرونيك',
  'مارتين',
  'ميرن',
  'مير',
  'مونيك',
  'كلار',
  'سار',
  'ايرين',
  'ايلاري',
  'انج',
  'استير',
  'اغاب',
  'اردين',
  'الكسندر',
  'اليس',
  'الفيرا',
  'انطوني',
  'اورسيل',
  'بارثين',
  'برثين',
  'بريسكلا',
  'بلاجي',
  'بوتامين',
  'ترفين',
  'تريز',
  'ثيدور',
  'جريس',
  'جوان',
  'جول',
  'جويس',
  'جين',
  'دانيل',
  'دولاج',
  'دينور',
  'راشيل',
  'رفق',
  'روجين',
  'روفين',
  'ساندر',
  'ساند',
  'سعاد',
  'سوسن',
  'سونيت',
  'سيسيلي',
  'شير',
  'عطيات',
  'فالير',
  'فيول',
  'كارن',
  'كارولين',
  'كريستين',
  'لافين',
  'مادون',
  'مارول',
  'مار',
  'مايفن',
  'منيرف',
  'مهرات',
  'مهرائيل',
  'ميلفين',
  'ناريمان',
  'نانس',
  'وداد',
  'يوليان',
  'يوليت',
];

export function normalizeImportedGender(rawValue: unknown, fullName = ''): Gender {
  const val = normalizeArabic(String(rawValue ?? ''));
  if (
    val.includes('انثي') ||
    val.includes('بنت') ||
    val.includes('بنات') ||
    val.includes('شابه') ||
    val.includes('شابات') ||
    val.includes('سيد') ||
    val.includes('female') ||
    val === 'f'
  ) {
    return 'female';
  }
  if (val.includes('ذكر') || val.includes('ولد') || val.includes('شاب') || val === 'male' || val === 'm') {
    return 'male';
  }
  // When gender cell is blank, infer accurately from first name
  if (fullName) {
    const firstWord = normalizeArabic(fullName).split(' ')[0] || '';
    if (
      firstWord &&
      firstWord !== 'مارك' &&
      firstWord !== 'مارتن' &&
      firstWord !== 'مارفن' &&
      firstWord !== 'ماريو' &&
      KNOWN_FEMALE_FIRST_NAMES.some((prefix) => firstWord.startsWith(normalizeArabic(prefix)))
    ) {
      return 'female';
    }
  }
  return 'male';
}

export function formatImportedPhone(raw: unknown): string {
  if (raw === null || raw === undefined) return '';
  let str = String(raw).trim();
  if (!str) return '';

  // Handle scientific notation exported by Excel (e.g. 2.49923E+11)
  if (/^[+-]?\d+(\.\d+)?[eE][+-]?\d+$/.test(str)) {
    const num = Number(str);
    if (Number.isFinite(num)) {
      str = Math.round(num).toString();
    }
  }

  const hasPlus = str.startsWith('+');
  const digits = normalizePhoneDigits(str);
  if (!digits) return '';

  // Restore missing leading 0 on 10-digit Egyptian mobile numbers (e.g. 1555866031 -> 01555866031)
  if (!hasPlus && digits.length === 10 && digits.startsWith('1')) {
    return `0${digits}`;
  }
  // International Sudanese/Egyptian format with +
  if (hasPlus || digits.startsWith('249')) {
    return `+${digits}`;
  }
  return digits;
}

function parseFlexibleBirthDate(raw: unknown): string {
  if (raw === null || raw === undefined || raw === '') return '';
  if (typeof raw === 'number' && raw > 1000 && raw < 90000) {
    // Excel serial date (days since 1899-12-30)
    const epochMs = Date.UTC(1899, 11, 30) + Math.round(raw) * 86400000;
    const d = new Date(epochMs);
    if (!Number.isNaN(d.getTime())) {
      return d.toISOString().split('T')[0];
    }
  }
  const str = String(raw).trim();
  if (!str) return '';
  if (/^\d{4}-\d{1,2}-\d{1,2}$/.test(str)) {
    const [y, m, d] = str.split('-');
    return `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
  }
  const dmy = str.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})$/);
  if (dmy) {
    const first = Number(dmy[1]);
    const second = Number(dmy[2]);
    let year = Number(dmy[3]);
    if (year < 100) year += year >= 30 ? 1900 : 2000;
    const day = first > 12 ? first : second > 12 ? second : first;
    const month = first > 12 ? second : second > 12 ? first : second;
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    }
  }
  const parsed = new Date(str);
  if (!Number.isNaN(parsed.getTime())) {
    return parsed.toISOString().split('T')[0];
  }
  return '';
}

function isServantColumnKey(normalizedKey: string): boolean {
  return (
    normalizedKey.includes(normalizeArabic('خادم')) ||
    normalizedKey.includes(normalizeArabic('مسؤول')) ||
    normalizedKey.includes(normalizeArabic('مسئول')) ||
    normalizedKey.includes('servant') ||
    normalizedKey.includes('leader')
  );
}

/**
 * Parses a raw 2D spreadsheet matrix (header: 1) by dynamically scanning for the real
 * header row (even when title banners & summary stats occupy rows 1..7 above the table).
 * Explicitly ignores the "الخادم المسؤول" column.
 */
export function parseSheetMatrixToMembers(matrix: unknown[][]): Omit<Member, 'id'>[] {
  if (!Array.isArray(matrix) || matrix.length === 0) return [];

  const maxScan = Math.min(matrix.length, 30);
  let headerRowIndex = -1;
  let nameCol = -1;
  let phoneCol = -1;
  let birthCol = -1;
  let genderCol = -1;
  let stageCol = -1;

  for (let r = 0; r < maxScan; r++) {
    const row = matrix[r];
    if (!Array.isArray(row)) continue;

    let foundName = -1;
    let foundPhone = -1;
    let foundBirth = -1;
    let foundGender = -1;
    let foundStage = -1;

    row.forEach((cell, idx) => {
      const nk = normalizeArabic(String(cell ?? '').replace(/\u00A0/g, ' '));
      if (!nk || isServantColumnKey(nk)) return;

      if (
        foundName === -1 &&
        (nk === normalizeArabic('الاسم') ||
          nk === normalizeArabic('اسم') ||
          nk.includes(normalizeArabic('اسم المخدوم')) ||
          nk === 'name' ||
          nk === 'full name')
      ) {
        foundName = idx;
      } else if (
        foundPhone === -1 &&
        ['تليفون', 'هاتف', 'موبايل', 'واتس', 'phone', 'tel', 'mobile'].some((kw) =>
          nk.includes(normalizeArabic(kw))
        )
      ) {
        foundPhone = idx;
      } else if (
        foundBirth === -1 &&
        ['ميلاد', 'تاريخ الميلاد', 'birth', 'dob'].some((kw) => nk.includes(normalizeArabic(kw)))
      ) {
        foundBirth = idx;
      } else if (
        foundGender === -1 &&
        ['النوع', 'نوع', 'جنس', 'قطاع', 'gender', 'sex'].some((kw) =>
          nk.includes(normalizeArabic(kw))
        )
      ) {
        foundGender = idx;
      } else if (
        foundStage === -1 &&
        ['كليه', 'مرحله', 'فرقه', 'خريج', 'دراسه', 'stage', 'faculty'].some((kw) =>
          nk.includes(normalizeArabic(kw))
        )
      ) {
        foundStage = idx;
      }
    });

    if (foundName !== -1) {
      headerRowIndex = r;
      nameCol = foundName;
      phoneCol = foundPhone;
      birthCol = foundBirth;
      genderCol = foundGender;
      stageCol = foundStage;
      break;
    }
  }

  if (headerRowIndex === -1 || nameCol === -1) return [];

  const parsed: Omit<Member, 'id'>[] = [];
  for (let r = headerRowIndex + 1; r < matrix.length; r++) {
    const row = matrix[r];
    if (!Array.isArray(row)) continue;

    const fullName = String(row[nameCol] ?? '')
      .replace(/\s+/g, ' ')
      .trim();
    if (!fullName || fullName.length < 2 || /^\d+$/.test(fullName)) continue;

    const phone = phoneCol >= 0 ? formatImportedPhone(row[phoneCol]) : '';
    const birthDate = birthCol >= 0 ? parseFlexibleBirthDate(row[birthCol]) : '';
    const genderRaw = genderCol >= 0 ? row[genderCol] : '';
    const stage = stageCol >= 0 ? String(row[stageCol] ?? '').trim() : '';

    parsed.push({
      fullName,
      phone: phone || '—',
      birthDate,
      gender: normalizeImportedGender(genderRaw, fullName),
      stage,
      isVisited: false,
    });
  }

  return parsed;
}

export function parseImportedMemberRows(
  rows: Record<string, unknown>[]
): Omit<Member, 'id'>[] {
  if (rows.length === 0) return [];
  const keys = Object.keys(rows[0]);
  const matrix: unknown[][] = [
    keys,
    ...rows.map((r) => keys.map((k) => r[k])),
  ];
  return parseSheetMatrixToMembers(matrix);
}

export function decodeSpreadsheetText(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  // Inspect ASCII header first for explicit Windows-1256 / Arabic Excel charset declarations
  const probeLen = Math.min(bytes.length, 4096);
  let asciiHead = '';
  for (let i = 0; i < probeLen; i++) {
    asciiHead += bytes[i] < 128 ? String.fromCharCode(bytes[i]) : ' ';
  }
  const declaredArabicWin =
    /charset\s*=\s*["']?\s*(windows-1256|cp1256|iso-8859-6)/i.test(asciiHead);

  if (declaredArabicWin) {
    try {
      return new TextDecoder('windows-1256').decode(bytes).replace(/^\uFEFF/, '');
    } catch {
      // fall through to utf-8
    }
  }

  const utf8 = new TextDecoder('utf-8', { fatal: false }).decode(bytes).replace(/^\uFEFF/, '');
  // If UTF-8 produced replacement characters, fall back to Windows-1256 (Arabic Excel ANSI)
  if (utf8.includes('\uFFFD')) {
    try {
      return new TextDecoder('windows-1256').decode(bytes);
    } catch {
      return utf8;
    }
  }
  return utf8;
}

export function buildWhatsAppUrl(phone: string, message?: string): string {
  const digits = normalizePhoneDigits(phone);
  const intl = digits.startsWith('0') ? `2${digits}` : digits;
  const base = `https://wa.me/${intl}`;
  return message ? `${base}?text=${encodeURIComponent(message)}` : base;
}

const ARABIC_MONTH_NAME_TO_NUM: Record<string, number> = {
  يناير: 1,
  كانون: 1,
  فبراير: 2,
  شباط: 2,
  مارس: 3,
  اذار: 3,
  ابريل: 4,
  نيسان: 4,
  مايو: 5,
  ايار: 5,
  يونيو: 6,
  يونيه: 6,
  حزيران: 6,
  يوليو: 7,
  يوليه: 7,
  تموز: 7,
  اغسطس: 8,
  اب: 8,
  سبتمبر: 9,
  ايلول: 9,
  اكتوبر: 10,
  تشرين: 10,
  نوفمبر: 11,
  ديسمبر: 12,
};

export const ARABIC_MONTH_LABELS = [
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

function toAsciiDigits(text: string): string {
  return text
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)));
}

function extractYearMonthHint(text: string): { year: number; month: number } | null {
  const norm = normalizeArabic(toAsciiDigits(text).replace(/\u00A0/g, ' '));
  const yearMatch = norm.match(/\b(20\d{2})\b/);
  if (!yearMatch) return null;
  const year = Number(yearMatch[1]);
  for (const [key, monthNum] of Object.entries(ARABIC_MONTH_NAME_TO_NUM)) {
    if (norm.includes(key)) {
      return { year, month: monthNum };
    }
  }
  return null;
}

export function extractDateFromHeaderCell(
  raw: unknown,
  sheetYearMonthHint?: { year: number; month: number } | null
): string | null {
  if (raw === null || raw === undefined || raw === '') return null;

  // Excel serial date (e.g. 46308 -> 2026-10-13)
  if (typeof raw === 'number' && raw >= 35000 && raw <= 75000) {
    const epochMs = Date.UTC(1899, 11, 30) + Math.round(raw) * 86400000;
    const d = new Date(epochMs);
    if (!Number.isNaN(d.getTime())) {
      return d.toISOString().split('T')[0];
    }
  }

  const str = toAsciiDigits(String(raw))
    .replace(/\u00A0/g, ' ')
    .trim();
  if (!str) return null;

  // Day-only number when sheet has a clear "أكتوبر 2026" hint
  if (sheetYearMonthHint && /^\d{1,2}$/.test(str)) {
    const day = Number(str);
    if (day >= 1 && day <= 31) {
      return `${sheetYearMonthHint.year}-${String(sheetYearMonthHint.month).padStart(
        2,
        '0'
      )}-${String(day).padStart(2, '0')}`;
    }
  }

  // YYYY-MM-DD or YYYY/MM/DD or YYYY.MM.DD anywhere inside the header cell
  const isoMatch = str.match(/\b(20\d{2})[/.-](\d{1,2})[/.-](\d{1,2})\b/);
  if (isoMatch) {
    const y = isoMatch[1];
    const m = isoMatch[2].padStart(2, '0');
    const d = isoMatch[3].padStart(2, '0');
    if (Number(m) >= 1 && Number(m) <= 12 && Number(d) >= 1 && Number(d) <= 31) {
      return `${y}-${m}-${d}`;
    }
  }

  // DD/MM/YYYY or DD.MM.YYYY or DD-MM-YYYY anywhere inside header cell
  const dmyMatch = str.match(/\b(\d{1,2})[/.-](\d{1,2})[/.-](20\d{2}|\d{2})\b/);
  if (dmyMatch) {
    const first = Number(dmyMatch[1]);
    const second = Number(dmyMatch[2]);
    let year = Number(dmyMatch[3]);
    if (year < 100) year += 2000;
    // Prefer DD/MM/YYYY (standard Arabic Excel), unless second > 12 (MM/DD/YYYY)
    let day = first;
    let month = second;
    if (second > 12 && first <= 12) {
      month = first;
      day = second;
    } else if (
      sheetYearMonthHint &&
      first === sheetYearMonthHint.month &&
      second <= 31 &&
      second !== sheetYearMonthHint.month
    ) {
      month = first;
      day = second;
    }
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    }
  }

  // Inline Arabic month header: e.g. "13 أكتوبر 2026" or "13 اكتوبر" (with sheet year hint)
  const normCell = normalizeArabic(str);
  for (const [monthKey, monthNum] of Object.entries(ARABIC_MONTH_NAME_TO_NUM)) {
    if (normCell.includes(monthKey)) {
      const yearInCell = normCell.match(/\b(20\d{2})\b/);
      const dayMatch = normCell.match(/\b(\d{1,2})\b/);
      const resolvedYear = yearInCell ? Number(yearInCell[1]) : sheetYearMonthHint?.year;
      if (dayMatch && resolvedYear) {
        const day = Number(dayMatch[1]);
        if (day >= 1 && day <= 31) {
          return `${resolvedYear}-${String(monthNum).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
        }
      }
    }
  }

  // DD/MM without year when sheet has a year/month hint
  if (sheetYearMonthHint) {
    const dmMatch = str.match(/\b(\d{1,2})[/.-](\d{1,2})\b/);
    if (dmMatch) {
      const a = Number(dmMatch[1]);
      const b = Number(dmMatch[2]);
      let day = a;
      let month = b;
      if (a === sheetYearMonthHint.month && b <= 31 && b !== sheetYearMonthHint.month) {
        month = a;
        day = b;
      }
      if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
        return `${sheetYearMonthHint.year}-${String(month).padStart(2, '0')}-${String(
          day
        ).padStart(2, '0')}`;
      }
    }
  }

  return null;
}

export function isAttendanceCheckmarkCell(raw: unknown): boolean {
  if (raw === true || raw === 1) return true;
  if (raw === null || raw === undefined || raw === false || raw === 0) return false;
  const s = String(raw).trim();
  if (!s) return false;
  if (/[✔✓✅☑√]/.test(s)) return true;
  const norm = normalizeArabic(s);
  return (
    norm === '1' ||
    norm === 'x' ||
    norm === 'yes' ||
    norm === 'true' ||
    norm === 'p' ||
    norm === 'صح' ||
    norm === 'حاضر' ||
    norm === 'ح'
  );
}

export interface ParsedAttendanceHit {
  memberName: string;
  dateUTC: string;
}

/**
 * Parses an attendance sheet (2D matrix) where column headers contain dates
 * (e.g. 2026-10-13, 2026-10-20, 13/10/2026, or day numbers under a sheet titled "أكتوبر 2026")
 * and member rows contain ✔ / ✓ / ✅ checkmarks under those dates.
 */
export function parseAttendanceSheetMatrix(
  matrix: unknown[][],
  sheetName = ''
): { hits: ParsedAttendanceHit[]; datesFound: string[] } {
  if (!Array.isArray(matrix) || matrix.length === 0) {
    return { hits: [], datesFound: [] };
  }

  let hint = extractYearMonthHint(sheetName);
  const maxScan = Math.min(matrix.length, 30);

  if (!hint) {
    for (let r = 0; r < Math.min(matrix.length, 8); r++) {
      const row = matrix[r];
      if (!Array.isArray(row)) continue;
      for (const cell of row) {
        const found = extractYearMonthHint(String(cell ?? ''));
        if (found) {
          hint = found;
          break;
        }
      }
      if (hint) break;
    }
  }

  let headerRowIndex = -1;
  let nameCol = -1;
  let dateCols: { colIdx: number; dateUTC: string }[] = [];

  for (let r = 0; r < maxScan; r++) {
    const row = matrix[r];
    if (!Array.isArray(row)) continue;

    let candidateNameCol = -1;
    const candidateDates: { colIdx: number; dateUTC: string }[] = [];

    row.forEach((cell, idx) => {
      const nk = normalizeArabic(String(cell ?? '').replace(/\u00A0/g, ' '));
      if (
        candidateNameCol === -1 &&
        nk &&
        !isServantColumnKey(nk) &&
        (nk === normalizeArabic('الاسم') ||
          nk === normalizeArabic('اسم') ||
          nk.includes(normalizeArabic('اسم المخدوم')) ||
          nk === 'name')
      ) {
        candidateNameCol = idx;
        return;
      }

      // Skip index/serial column (col 0) when checking day-only hints unless it's a full date
      const parsedDate = extractDateFromHeaderCell(cell, idx > 1 ? hint : null);
      if (parsedDate) {
        candidateDates.push({ colIdx: idx, dateUTC: parsedDate });
      }
    });

    if (candidateNameCol !== -1 && candidateDates.length > 0) {
      headerRowIndex = r;
      nameCol = candidateNameCol;
      dateCols = candidateDates;
      break;
    }
    // Also handle case where dates are on the row immediately BELOW the الاسم header
    if (candidateNameCol !== -1 && candidateDates.length === 0 && r + 1 < matrix.length) {
      const nextRow = matrix[r + 1];
      if (Array.isArray(nextRow)) {
        const nextDates: { colIdx: number; dateUTC: string }[] = [];
        nextRow.forEach((cell, idx) => {
          const parsedDate = extractDateFromHeaderCell(cell, idx > 1 ? hint : null);
          if (parsedDate) nextDates.push({ colIdx: idx, dateUTC: parsedDate });
        });
        if (nextDates.length > 0) {
          headerRowIndex = r + 1;
          nameCol = candidateNameCol;
          dateCols = nextDates;
          break;
        }
      }
    }

    // Also handle case where dates are in the first cell ABOVE the الاسم header (row r - 1)
    if (candidateNameCol !== -1 && candidateDates.length === 0 && r > 0) {
      const prevRow = matrix[r - 1];
      if (Array.isArray(prevRow)) {
        const prevDates: { colIdx: number; dateUTC: string }[] = [];
        prevRow.forEach((cell, idx) => {
          const parsedDate = extractDateFromHeaderCell(cell, idx > 1 ? hint : null);
          if (parsedDate) prevDates.push({ colIdx: idx, dateUTC: parsedDate });
        });
        if (prevDates.length > 0) {
          headerRowIndex = r;
          nameCol = candidateNameCol;
          dateCols = prevDates;
          break;
        }
      }
    }
  }

  // Fallback: dates appear directly in row 0 (first cell of each column) without an explicit "الاسم" header
  if (headerRowIndex === -1) {
    for (let r = 0; r < Math.min(matrix.length, 6); r++) {
      const row = matrix[r];
      if (!Array.isArray(row)) continue;
      const foundDates: { colIdx: number; dateUTC: string }[] = [];
      row.forEach((cell, idx) => {
        const parsedDate = extractDateFromHeaderCell(cell, idx > 1 ? hint : null);
        if (parsedDate) foundDates.push({ colIdx: idx, dateUTC: parsedDate });
      });
      if (foundDates.length > 0) {
        const dateColSet = new Set(foundDates.map((d) => d.colIdx));
        const maxCols = Math.max(row.length, ...matrix.slice(r + 1, r + 15).map((rw) => rw.length));
        let bestCol = -1;
        let bestScore = 0;
        for (let c = 0; c < maxCols; c++) {
          if (dateColSet.has(c)) continue;
          let score = 0;
          for (let rr = r + 1; rr < Math.min(matrix.length, r + 20); rr++) {
            const val = String(matrix[rr]?.[c] ?? '').trim();
            if (/[\u0600-\u06FF]{2,}/.test(val) && !isAttendanceCheckmarkCell(val)) {
              score += 1;
            }
          }
          if (score > bestScore) {
            bestScore = score;
            bestCol = c;
          }
        }
        if (bestCol !== -1) {
          headerRowIndex = r;
          nameCol = bestCol;
          dateCols = foundDates;
          break;
        }
      }
    }
  }

  if (headerRowIndex === -1 || nameCol === -1 || dateCols.length === 0) {
    return { hits: [], datesFound: [] };
  }

  const hits: ParsedAttendanceHit[] = [];
  const seenKey = new Set<string>();

  for (let r = headerRowIndex + 1; r < matrix.length; r++) {
    const row = matrix[r];
    if (!Array.isArray(row)) continue;

    const memberName = String(row[nameCol] ?? '')
      .replace(/\s+/g, ' ')
      .trim();
    if (!memberName || memberName.length < 2 || /^\d+$/.test(memberName)) continue;

    const normName = normalizeArabic(memberName);
    if (
      normName.includes(normalizeArabic('الاجمالي')) ||
      normName.includes(normalizeArabic('المجموع')) ||
      normName.includes(normalizeArabic('العدد'))
    ) {
      continue;
    }

    for (const { colIdx, dateUTC } of dateCols) {
      if (isAttendanceCheckmarkCell(row[colIdx])) {
        const key = `${normName}::${dateUTC}`;
        if (!seenKey.has(key)) {
          seenKey.add(key);
          hits.push({ memberName, dateUTC });
        }
      }
    }
  }

  return {
    hits,
    datesFound: Array.from(new Set(dateCols.map((d) => d.dateUTC))).sort(),
  };
}

function decodeHtmlEntitiesBasic(str: string): string {
  return str
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(Number(dec)));
}

/**
 * Extracts every HTML <table> into a clean 2D matrix (handling colspan, rowspan,
 * HTML checkmark entities &#10004;, and Wingdings checkmarks).
 * Works seamlessly in both browsers (DOMParser) and Node unit tests.
 */
export function parseHtmlTablesToMatrices(html: string): string[][][] {
  if (!html || !/<table[\s>]/i.test(html)) return [];

  if (typeof DOMParser !== 'undefined') {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const tables = Array.from(doc.querySelectorAll('table'));
    const matrices: string[][][] = [];

    for (const table of tables) {
      const grid: string[][] = [];
      const rows = Array.from(table.querySelectorAll('tr'));
      rows.forEach((tr, rowIdx) => {
        if (!grid[rowIdx]) grid[rowIdx] = [];
        let colIdx = 0;
        const cells = Array.from(tr.children).filter(
          (el) => el.tagName === 'TD' || el.tagName === 'TH'
        );
        for (const cell of cells) {
          while (grid[rowIdx][colIdx] !== undefined) colIdx += 1;
          const colspan = Math.max(1, Number(cell.getAttribute('colspan')) || 1);
          const rowspan = Math.max(1, Number(cell.getAttribute('rowspan')) || 1);
          let text = (cell.textContent ?? '').replace(/\u00A0/g, ' ').replace(/\s+/g, ' ').trim();
          const styleAttr = (cell.getAttribute('style') ?? '') + ' ' + cell.innerHTML;
          if (
            /wingdings|webdings|marlett/i.test(styleAttr) &&
            (text === 'ü' || text === 'a' || text === 'P' || text === 'þ')
          ) {
            text = '✔';
          }
          for (let r = 0; r < rowspan; r++) {
            if (!grid[rowIdx + r]) grid[rowIdx + r] = [];
            for (let c = 0; c < colspan; c++) {
              grid[rowIdx + r][colIdx + c] = r === 0 && c === 0 ? text : '';
            }
          }
          colIdx += colspan;
        }
      });
      if (grid.length > 0) matrices.push(grid);
    }
    return matrices;
  }

  // Lightweight fallback for Node.js environments without DOMParser
  const matrices: string[][][] = [];
  const tableMatches = html.match(/<table\b[\s\S]*?<\/table>/gi) ?? [];
  for (const tableHtml of tableMatches) {
    const grid: string[][] = [];
    const trMatches = tableHtml.match(/<tr\b[\s\S]*?<\/tr>/gi) ?? [];
    trMatches.forEach((trHtml, rowIdx) => {
      if (!grid[rowIdx]) grid[rowIdx] = [];
      let colIdx = 0;
      const cellRegex = /<(td|th)\b([^>]*)>([\s\S]*?)<\/\1>/gi;
      let match: RegExpExecArray | null;
      while ((match = cellRegex.exec(trHtml)) !== null) {
        while (grid[rowIdx][colIdx] !== undefined) colIdx += 1;
        const attrs = match[2] ?? '';
        const inner = match[3] ?? '';
        const colspan = Math.max(1, Number(attrs.match(/colspan\s*=\s*["']?(\d+)/i)?.[1]) || 1);
        const rowspan = Math.max(1, Number(attrs.match(/rowspan\s*=\s*["']?(\d+)/i)?.[1]) || 1);
        let text = decodeHtmlEntitiesBasic(inner.replace(/<[^>]+>/g, ' '))
          .replace(/\u00A0/g, ' ')
          .replace(/\s+/g, ' ')
          .trim();
        if (
          /wingdings|webdings|marlett/i.test(attrs + ' ' + inner) &&
          (text === 'ü' || text === 'a' || text === 'P' || text === 'þ')
        ) {
          text = '✔';
        }
        for (let r = 0; r < rowspan; r++) {
          if (!grid[rowIdx + r]) grid[rowIdx + r] = [];
          for (let c = 0; c < colspan; c++) {
            grid[rowIdx + r][colIdx + c] = r === 0 && c === 0 ? text : '';
          }
        }
        colIdx += colspan;
      }
    });
    if (grid.length > 0) matrices.push(grid);
  }
  return matrices;
}

export interface ParsedAttendanceHtmlResult {
  hits: ParsedAttendanceHit[];
  datesFound: string[];
  isFramesetShell: boolean;
  referencedSheets: string[];
}

/**
 * Parses an uploaded HTML / HTM / MHT attendance file:
 * - Detects Excel Frameset shell files (which only point to sheet002.htm / sheet003.htm).
 * - Extracts all HTML tables and reads ONLY rows with ✔ checkmarks under each column's header date.
 */
export function parseAttendanceHtmlDocument(
  htmlText: string,
  filenameHint = ''
): ParsedAttendanceHtmlResult {
  const hasTable = /<table[\s>]/i.test(htmlText);
  const hasFrameset = /<frameset[\s>]/i.test(htmlText);

  if (hasFrameset && !hasTable) {
    const refs: string[] = [];
    const nameRegex = /<x:Name>([^<]+)<\/x:Name>[\s\S]*?<x:WorksheetSource\s+HRef="([^"]+)"/gi;
    let m: RegExpExecArray | null;
    while ((m = nameRegex.exec(htmlText)) !== null) {
      const sheetLabel = m[1].trim();
      const filePart = decodeURIComponent(m[2].split('/').pop() ?? m[2]);
      refs.push(`${filePart} (${sheetLabel})`);
    }
    return {
      hits: [],
      datesFound: [],
      isFramesetShell: true,
      referencedSheets: refs,
    };
  }

  // Extract optional title/heading month-year hint
  const titleMatch = htmlText.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const combinedHint = `${filenameHint} ${titleMatch ? decodeHtmlEntitiesBasic(titleMatch[1]) : ''}`;

  const matrices = parseHtmlTablesToMatrices(htmlText);
  const allHits: ParsedAttendanceHit[] = [];
  const allDates = new Set<string>();
  const seenKey = new Set<string>();

  for (const matrix of matrices) {
    const parsed = parseAttendanceSheetMatrix(matrix, combinedHint);
    for (const d of parsed.datesFound) allDates.add(d);
    for (const hit of parsed.hits) {
      const k = `${normalizeArabic(hit.memberName)}::${hit.dateUTC}`;
      if (!seenKey.has(k)) {
        seenKey.add(k);
        allHits.push(hit);
      }
    }
  }

  return {
    hits: allHits,
    datesFound: Array.from(allDates).sort(),
    isFramesetShell: false,
    referencedSheets: [],
  };
}

/**
 * Returns the latest recorded meeting date (YYYY-MM-DD) in attendanceRecords,
 * or null if no attendance has been recorded yet.
 */
export function getLatestAttendanceDate(records: AttendanceRecord[]): string | null {
  let latest: string | null = null;
  for (const r of records) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(r.dateUTC)) continue;
    if (!latest || r.dateUTC > latest) {
      latest = r.dateUTC;
    }
  }
  return latest;
}

export interface MonthAttendanceGroup {
  year: string;
  month: string; // '01'..'12'
  monthKey: string; // 'YYYY-MM'
  monthLabel: string; // e.g. 'أكتوبر 2026'
  dates: string[]; // sorted YYYY-MM-DD
  totalCheckins: number;
}

export interface YearAttendanceGroup {
  year: string;
  months: MonthAttendanceGroup[];
  totalCheckins: number;
  totalDays: number;
}

export function groupAttendanceDatesHierarchy(records: AttendanceRecord[]): YearAttendanceGroup[] {
  const countByDate = new Map<string, number>();
  for (const r of records) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(r.dateUTC)) continue;
    countByDate.set(r.dateUTC, (countByDate.get(r.dateUTC) ?? 0) + 1);
  }

  const allDates = Array.from(countByDate.keys()).sort();
  const yearsMap = new Map<string, Map<string, string[]>>();

  for (const date of allDates) {
    const [year, month] = date.split('-');
    if (!yearsMap.has(year)) yearsMap.set(year, new Map());
    const monthsMap = yearsMap.get(year)!;
    if (!monthsMap.has(month)) monthsMap.set(month, []);
    monthsMap.get(month)!.push(date);
  }

  const result: YearAttendanceGroup[] = [];
  const sortedYears = Array.from(yearsMap.keys()).sort((a, b) => b.localeCompare(a));

  for (const year of sortedYears) {
    const monthsMap = yearsMap.get(year)!;
    const sortedMonths = Array.from(monthsMap.keys()).sort();
    const months: MonthAttendanceGroup[] = sortedMonths.map((month) => {
      const dates = monthsMap.get(month)!.sort();
      const totalCheckins = dates.reduce((acc, d) => acc + (countByDate.get(d) ?? 0), 0);
      const monthIdx = Number(month) - 1;
      const arabicName = ARABIC_MONTH_LABELS[monthIdx] ?? month;
      return {
        year,
        month,
        monthKey: `${year}-${month}`,
        monthLabel: `${arabicName} ${year}`,
        dates,
        totalCheckins,
      };
    });

    result.push({
      year,
      months,
      totalCheckins: months.reduce((acc, m) => acc + m.totalCheckins, 0),
      totalDays: months.reduce((acc, m) => acc + m.dates.length, 0),
    });
  }

  return result;
}

export interface TodayAttendanceStats {
  total: number;
  totalPresent: number;
  maleCount: number;
  femaleCount: number;
  presentMaleCount: number;
  presentFemaleCount: number;
  attendanceRate: number;
  maleRate: number;
  femaleRate: number;
}

export function computeTodayAttendanceStats(
  members: Member[],
  records: AttendanceRecord[],
  dateUTC: string
): TodayAttendanceStats {
  const total = members.length;
  const presentSet = new Set(
    records.filter((r) => r.dateUTC === dateUTC).map((r) => r.memberId)
  );

  let maleCount = 0;
  let femaleCount = 0;
  let presentMaleCount = 0;
  let presentFemaleCount = 0;

  for (const m of members) {
    const isPresent = presentSet.has(m.id);
    if (m.gender === 'male') {
      maleCount += 1;
      if (isPresent) presentMaleCount += 1;
    } else {
      femaleCount += 1;
      if (isPresent) presentFemaleCount += 1;
    }
  }

  const totalPresent = presentMaleCount + presentFemaleCount;

  return {
    total,
    totalPresent,
    maleCount,
    femaleCount,
    presentMaleCount,
    presentFemaleCount,
    attendanceRate: total > 0 ? Math.round((totalPresent / total) * 100) : 0,
    maleRate: maleCount > 0 ? Math.round((presentMaleCount / maleCount) * 100) : 0,
    femaleRate: femaleCount > 0 ? Math.round((presentFemaleCount / femaleCount) * 100) : 0,
  };
}

export interface AbsenteeSummary {
  member: Member;
  lastDateUTC: string | null;
  daysAbsent: number | null;
  weeksAbsent: number | null;
  skippedHolidaysCount?: number;
}

export type AbsencePresetFilter =
  | '1w'
  | '2w'
  | '3w'
  | '1m'
  | '2m'
  | 'never_attended'
  | 'custom';

export interface AbsenceDayRange {
  minDays: number;
  maxDaysExclusive: number;
}

/**
 * Returns the exact mutually-exclusive [minDays, maxDaysExclusive) window for a
 * custom amount + unit so members only appear in the exact duration they match.
 * Aligned to weekly meetings:
 * - 1 week = 7..13 days, 2 weeks = 14..20 days, 3 weeks = 21..27 days
 * - 1 month = 28..55 days (4 weekly meetings, e.g. attended 3.11 -> absent on 1.12 = 28 days)
 * - 2 months = 56..83 days, 3 months = 84..119 days, 4+ months = [n*30, (n+1)*30)
 */
export function getExactAbsenceDayRange(
  amount: number,
  unit: AbsenceDurationUnit
): AbsenceDayRange {
  const n = Math.max(1, Math.floor(Number.isFinite(amount) ? amount : 1));
  switch (unit) {
    case 'day':
      return { minDays: n, maxDaysExclusive: n + 1 };
    case 'week':
      return { minDays: n * 7, maxDaysExclusive: (n + 1) * 7 };
    case 'month':
      if (n === 1) return { minDays: 28, maxDaysExclusive: 56 };
      if (n === 2) return { minDays: 56, maxDaysExclusive: 84 };
      if (n === 3) return { minDays: 84, maxDaysExclusive: 120 };
      return { minDays: n * 30, maxDaysExclusive: (n + 1) * 30 };
    case 'year':
      return { minDays: n * 365, maxDaysExclusive: (n + 1) * 365 };
  }
}

export function getPresetAbsenceDayRange(
  preset: Exclude<AbsencePresetFilter, 'never_attended' | 'custom'>
): AbsenceDayRange {
  switch (preset) {
    case '1w':
      return { minDays: 7, maxDaysExclusive: 14 };
    case '2w':
      return { minDays: 14, maxDaysExclusive: 21 };
    case '3w':
      return { minDays: 21, maxDaysExclusive: 28 };
    case '1m':
      return { minDays: 28, maxDaysExclusive: 56 };
    case '2m':
      return { minDays: 56, maxDaysExclusive: 84 };
  }
}

export interface AbsenceBucketCounts {
  '1w': number;
  '2w': number;
  '3w': number;
  '1m': number;
  '2m': number;
  never_attended: number;
}

/**
 * Single-pass O(M + R) counter for all 6 preset absence buckets simultaneously.
 * Replaces 6 separate calls to filterMembersByExactAbsenceBucket on every render.
 */
export function computeAbsenceBucketCounts(
  members: Member[],
  records: AttendanceRecord[],
  todayUTC: string = getCurrentUTCDate(),
  precomputedSummaryMap?: Map<string, MemberAttendanceSummary>,
  holidayDates?: readonly HolidayDateInput[]
): AbsenceBucketCounts {
  const summaryMap = precomputedSummaryMap ?? buildAttendanceSummaryMap(records);
  const holidaySet = normalizeHolidayDateSet(holidayDates);
  const endMs = Date.parse(`${todayUTC}T00:00:00Z`);
  const counts: AbsenceBucketCounts = {
    '1w': 0,
    '2w': 0,
    '3w': 0,
    '1m': 0,
    '2m': 0,
    never_attended: 0,
  };

  for (let i = 0; i < members.length; i++) {
    const summary = summaryMap.get(members[i].id);
    if (!summary || !summary.lastDateUTC) {
      counts.never_attended += 1;
      continue;
    }
    const calc = computeEffectiveAbsenceDays(summary.lastDateUTC, todayUTC, holidaySet, endMs);
    if (!calc || calc.effectiveDays < 7) continue;
    const days = calc.effectiveDays;
    if (days < 14) counts['1w'] += 1;
    else if (days < 21) counts['2w'] += 1;
    else if (days < 28) counts['3w'] += 1;
    else if (days < 56) counts['1m'] += 1;
    else if (days < 84) counts['2m'] += 1;
  }

  return counts;
}

/**
 * Strictly filters members by exact non-overlapping absence bucket in O(M + R):
 * - Never-attended members (no attendance record ever) ONLY appear in 'never_attended'.
 * - Attended members ONLY appear in the exact duration bucket matching their effective absence days
 *   (automatically skipping any marked holiday dates in (lastDateUTC, todayUTC]).
 */
export function filterMembersByExactAbsenceBucket(
  members: Member[],
  records: AttendanceRecord[],
  filter:
    | { mode: 'never_attended' }
    | { mode: '1w' | '2w' | '3w' | '1m' | '2m' }
    | { mode: 'custom'; amount: number; unit: AbsenceDurationUnit },
  todayUTC: string = getCurrentUTCDate(),
  precomputedSummaryMap?: Map<string, MemberAttendanceSummary>,
  holidayDates?: readonly HolidayDateInput[]
): AbsenteeSummary[] {
  const summaryMap = precomputedSummaryMap ?? buildAttendanceSummaryMap(records);
  const results: AbsenteeSummary[] = [];

  if (filter.mode === 'never_attended') {
    for (let i = 0; i < members.length; i++) {
      const member = members[i];
      const summary = summaryMap.get(member.id);
      if (!summary || summary.lastDateUTC === null) {
        results.push({
          member,
          lastDateUTC: null,
          daysAbsent: null,
          weeksAbsent: null,
        });
      }
    }
    return results.sort((a, b) => ARABIC_COLLATOR.compare(a.member.fullName, b.member.fullName));
  }

  const range =
    filter.mode === 'custom'
      ? getExactAbsenceDayRange(filter.amount, filter.unit)
      : getPresetAbsenceDayRange(filter.mode);
  const holidaySet = normalizeHolidayDateSet(holidayDates);
  const endMs = Date.parse(`${todayUTC}T00:00:00Z`);

  for (let i = 0; i < members.length; i++) {
    const member = members[i];
    const summary = summaryMap.get(member.id);
    if (!summary || !summary.lastDateUTC) continue;
    const calc = computeEffectiveAbsenceDays(summary.lastDateUTC, todayUTC, holidaySet, endMs);
    if (!calc) continue;
    const daysAbsent = calc.effectiveDays;
    if (daysAbsent >= range.minDays && daysAbsent < range.maxDaysExclusive) {
      results.push({
        member,
        lastDateUTC: summary.lastDateUTC,
        daysAbsent,
        weeksAbsent: Math.floor(daysAbsent / 7),
        ...(calc.skippedHolidays > 0 ? { skippedHolidaysCount: calc.skippedHolidays } : {}),
      });
    }
  }

  return results.sort((a, b) => {
    const scoreA = a.daysAbsent ?? 0;
    const scoreB = b.daysAbsent ?? 0;
    if (scoreB !== scoreA) return scoreB - scoreA;
    return ARABIC_COLLATOR.compare(a.member.fullName, b.member.fullName);
  });
}

export function filterMembersByAbsenceDuration(
  members: Member[],
  records: AttendanceRecord[],
  thresholdDays: number,
  todayUTC: string = getCurrentUTCDate(),
  precomputedSummaryMap?: Map<string, MemberAttendanceSummary>,
  holidayDates?: readonly HolidayDateInput[]
): AbsenteeSummary[] {
  const summaryMap = precomputedSummaryMap ?? buildAttendanceSummaryMap(records);
  const minDays = Math.max(0, Number.isFinite(thresholdDays) ? thresholdDays : 0);
  const holidaySet = normalizeHolidayDateSet(holidayDates);
  const endMs = Date.parse(`${todayUTC}T00:00:00Z`);
  const results: AbsenteeSummary[] = [];

  for (let i = 0; i < members.length; i++) {
    const member = members[i];
    const summary = summaryMap.get(member.id);
    if (!summary || !summary.lastDateUTC) continue;
    const calc = computeEffectiveAbsenceDays(summary.lastDateUTC, todayUTC, holidaySet, endMs);
    // Exclude never-attended members from duration-based reports
    if (!calc) continue;
    const daysAbsent = calc.effectiveDays;
    if (minDays === 0 || daysAbsent >= minDays) {
      results.push({
        member,
        lastDateUTC: summary.lastDateUTC,
        daysAbsent,
        weeksAbsent: Math.floor(daysAbsent / 7),
        ...(calc.skippedHolidays > 0 ? { skippedHolidaysCount: calc.skippedHolidays } : {}),
      });
    }
  }

  return results.sort((a, b) => {
    const scoreA = a.daysAbsent ?? 0;
    const scoreB = b.daysAbsent ?? 0;
    if (scoreB !== scoreA) return scoreB - scoreA;
    return ARABIC_COLLATOR.compare(a.member.fullName, b.member.fullName);
  });
}

export function convertAbsenceDurationToDays(
  amount: number,
  unit: AbsenceDurationUnit
): number {
  const safeAmount = Math.max(0, Number.isFinite(amount) ? amount : 0);
  switch (unit) {
    case 'week':
      return Math.round(safeAmount * 7);
    case 'month':
      return Math.round(safeAmount * 30);
    case 'year':
      return Math.round(safeAmount * 365);
    case 'day':
    default:
      return Math.round(safeAmount);
  }
}

export const ABSENCE_UNIT_LABELS: Record<AbsenceDurationUnit, string> = {
  day: 'يوم',
  week: 'أسبوع',
  month: 'شهر',
  year: 'سنة',
};

export const SPECIAL_DURATION_UNIT_LABELS: Record<SpecialDurationUnit, string> = {
  day: 'يوم',
  week: 'أسبوع',
  month: 'شهر',
};

/**
 * Converts a special visitation duration (amount + day/week/month) to total days.
 */
export function convertSpecialDurationToDays(
  amount: number,
  unit: SpecialDurationUnit
): number {
  const n = Math.max(1, Math.floor(Number.isFinite(amount) ? amount : 1));
  switch (unit) {
    case 'week':
      return n * 7;
    case 'month':
      return n * 30;
    case 'day':
    default:
      return n;
  }
}

/**
 * Formats an Arabic human-readable label for a special visitation assignment's duration
 * (supporting open-ended / infinite duration as well as day, week, and month units).
 */
export function formatSpecialDurationLabel(
  assignment: Pick<
    SpecialVisitationAssignment,
    'durationDays' | 'isOpenEnded' | 'durationAmount' | 'durationUnit'
  >
): string {
  if (assignment.isOpenEnded || !assignment.durationDays || assignment.durationDays <= 0) {
    return 'مدة مفتوحة (لا نهائية)';
  }

  const days = Math.max(1, Math.floor(assignment.durationDays));
  const amount =
    assignment.durationAmount && assignment.durationAmount > 0
      ? Math.floor(assignment.durationAmount)
      : undefined;
  const unit = assignment.durationUnit;

  const formatDaysArabic = (d: number): string => {
    if (d === 1) return 'يوم واحد';
    if (d === 2) return 'يومان';
    if (d >= 3 && d <= 10) return `${d} أيام`;
    return `${d} يوم`;
  };

  if (amount && unit) {
    if (unit === 'day') {
      return formatDaysArabic(amount);
    }
    if (unit === 'week') {
      const unitText =
        amount === 1
          ? 'أسبوع واحد'
          : amount === 2
          ? 'أسبوعان'
          : amount >= 3 && amount <= 10
          ? `${amount} أسابيع`
          : `${amount} أسبوع`;
      return `${unitText} (${formatDaysArabic(days)})`;
    }
    if (unit === 'month') {
      const unitText =
        amount === 1
          ? 'شهر واحد'
          : amount === 2
          ? 'شهران'
          : amount >= 3 && amount <= 10
          ? `${amount} شهور`
          : `${amount} شهر`;
      return `${unitText} (${formatDaysArabic(days)})`;
    }
  }

  // Legacy assignments without explicit unit
  if (days === 7) return 'أسبوع واحد (7 أيام)';
  if (days === 14) return 'أسبوعان (14 يوم)';
  if (days === 30) return 'شهر واحد (30 يوم)';
  return formatDaysArabic(days);
}

/**
 * Returns whether an individual member inside a SpecialVisitationAssignment is currently pinned.
 */
export function isSpecialMemberPinned(
  assignment: Pick<SpecialVisitationAssignment, 'isPinned'>,
  item: Pick<SpecialAssignmentMember, 'isPinned'>
): boolean {
  return item.isPinned !== undefined ? Boolean(item.isPinned) : Boolean(assignment.isPinned);
}

/**
 * Appends new members to an existing SpecialVisitationAssignment without duplicates
 * and updates assignedCount automatically.
 */
export function addMembersToSpecialAssignment(
  assignment: SpecialVisitationAssignment,
  membersToAdd: Member[],
  defaultPinned?: boolean
): { updated: SpecialVisitationAssignment; addedCount: number } {
  const existingIds = new Set(assignment.members.map((m) => m.memberId));
  const pinForNew = defaultPinned !== undefined ? defaultPinned : Boolean(assignment.isPinned);
  const additions: SpecialAssignmentMember[] = membersToAdd
    .filter((m) => !existingIds.has(m.id))
    .map((m) => ({
      memberId: m.id,
      memberName: m.fullName,
      phone: m.phone,
      isVisited: false,
      isPinned: pinForNew,
    }));

  if (additions.length === 0) {
    return { updated: assignment, addedCount: 0 };
  }

  const normalizedExisting: SpecialAssignmentMember[] = assignment.members.map((item) => ({
    ...item,
    isPinned: isSpecialMemberPinned(assignment, item),
  }));
  const nextMembers = [...normalizedExisting, ...additions];
  const anyPinned = nextMembers.some((item) => Boolean(item.isPinned));
  return {
    updated: {
      ...assignment,
      isPinned: anyPinned,
      assignedCount: nextMembers.length,
      members: nextMembers,
    },
    addedCount: additions.length,
  };
}

/**
 * Removes a single member from a SpecialVisitationAssignment and recalculates assignedCount and isPinned.
 */
export function removeMemberFromSpecialAssignment(
  assignment: SpecialVisitationAssignment,
  memberId: string
): SpecialVisitationAssignment {
  const nextMembers = assignment.members
    .filter((m) => m.memberId !== memberId)
    .map((m) => ({ ...m, isPinned: isSpecialMemberPinned(assignment, m) }));
  return {
    ...assignment,
    isPinned: nextMembers.some((m) => Boolean(m.isPinned)),
    assignedCount: nextMembers.length,
    members: nextMembers,
  };
}

/**
 * Toggles the pinned status of a single member inside a SpecialVisitationAssignment
 * without disturbing the pinned state of sibling members.
 */
export function toggleMemberPinnedInSpecialAssignment(
  assignment: SpecialVisitationAssignment,
  memberId: string
): { updated: SpecialVisitationAssignment; nextMemberPinned: boolean } {
  let nextMemberPinned = false;
  const nextMembers: SpecialAssignmentMember[] = assignment.members.map((item) => {
    const currentlyPinned = isSpecialMemberPinned(assignment, item);
    if (item.memberId === memberId) {
      nextMemberPinned = !currentlyPinned;
      return { ...item, isPinned: nextMemberPinned };
    }
    return { ...item, isPinned: currentlyPinned };
  });
  return {
    updated: {
      ...assignment,
      isPinned: nextMembers.some((m) => Boolean(m.isPinned)),
      members: nextMembers,
    },
    nextMemberPinned,
  };
}

/**
 * Removes specified memberIds from all assignments except an optional kept assignment ID,
 * dropping any assignment that becomes empty. Used when manually reassigning or transferring members.
 */
export function removeMembersFromOtherAssignments(
  assignments: SpecialVisitationAssignment[],
  memberIds: Set<string>,
  exceptAssignmentId?: string
): SpecialVisitationAssignment[] {
  if (memberIds.size === 0) return assignments;
  const result: SpecialVisitationAssignment[] = [];
  for (const a of assignments) {
    if (exceptAssignmentId && a.id === exceptAssignmentId) {
      result.push(a);
      continue;
    }
    const hadAny = a.members.some((m) => memberIds.has(m.memberId));
    if (!hadAny) {
      result.push(a);
      continue;
    }
    const remaining = a.members
      .filter((m) => !memberIds.has(m.memberId))
      .map((m) => ({ ...m, isPinned: isSpecialMemberPinned(a, m) }));
    if (remaining.length > 0) {
      result.push({
        ...a,
        isPinned: remaining.some((m) => Boolean(m.isPinned)),
        assignedCount: remaining.length,
        members: remaining,
      });
    }
  }
  return result;
}

/**
 * Transfers a single member (even if currently pinned) from one servant's assignment
 * directly to another servant's assignment, removing them from the source servant
 * and either appending to an existing compatible assignment or creating a new one.
 */
export function transferMemberBetweenSpecialAssignments(params: {
  assignments: SpecialVisitationAssignment[];
  sourceAssignmentId: string;
  member: Member;
  targetServant: {
    id?: string;
    fullName: string;
    role?: Role;
    gender: Gender;
  };
  keepPinned: boolean;
  todayDate: string;
  nowISO?: string;
}): { assignments: SpecialVisitationAssignment[]; moved: boolean } {
  const {
    assignments,
    sourceAssignmentId,
    member,
    targetServant,
    keepPinned,
    todayDate,
    nowISO = new Date().toISOString(),
  } = params;

  const source = assignments.find((a) => a.id === sourceAssignmentId);
  if (!source) return { assignments, moved: false };
  const sourceItem = source.members.find((m) => m.memberId === member.id);
  if (!sourceItem) return { assignments, moved: false };

  // Non-admin servants can only receive members matching their own gender
  if (targetServant.role !== 'admin' && targetServant.gender !== member.gender) {
    return { assignments, moved: false };
  }

  const targetNorm = normalizeArabic(targetServant.fullName);
  // Remove member from source assignment (and any other stray copy)
  const cleaned = removeMembersFromOtherAssignments(assignments, new Set([member.id]));

  // Prefer an existing compatible assignment belonging to targetServant
  const matchesTargetServant = (a: SpecialVisitationAssignment) =>
    doesMemberMatchSector(member.gender, a.gender) &&
    ((targetServant.id && a.servantId === targetServant.id) ||
      normalizeArabic(a.servantName) === targetNorm);

  const exactPinTarget = cleaned.find(
    (a) => matchesTargetServant(a) && Boolean(a.isPinned) === keepPinned
  );
  const existingTarget = exactPinTarget ?? cleaned.find(matchesTargetServant);

  if (existingTarget) {
    const { updated } = addMembersToSpecialAssignment(existingTarget, [member], keepPinned);
    return {
      assignments: cleaned.map((a) => (a.id === existingTarget.id ? updated : a)),
      moved: true,
    };
  }

  const targetSector: SpecialAssignmentSector =
    targetServant.role === 'admin' ? 'all' : member.gender;
  const isOpen = keepPinned ? true : Boolean(source.isOpenEnded) || source.durationDays <= 0;
  const newAssignment: SpecialVisitationAssignment = {
    id: `sp-asg-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
    servantId: targetServant.id,
    servantName: targetServant.fullName,
    gender: targetSector,
    assignedCount: 1,
    durationDays: isOpen ? 0 : Math.max(1, source.durationDays),
    isOpenEnded: isOpen,
    durationAmount: isOpen ? undefined : source.durationAmount,
    durationUnit: isOpen ? undefined : source.durationUnit,
    isPinned: keepPinned,
    startDate: todayDate,
    createdAtUTC: nowISO,
    members: [
      {
        memberId: member.id,
        memberName: member.fullName,
        phone: member.phone,
        isVisited: false,
        isPinned: keepPinned,
      },
    ],
  };

  return {
    assignments: [newAssignment, ...cleaned],
    moved: true,
  };
}

/**
 * Resets special assignments when starting a new visitation cycle:
 * - Clears temporary (non-pinned) members and assignments.
 * - Preserves pinned members intact with their servant, resetting only their
 *   visited flags so the servant starts the new cycle with their pinned members.
 */
export function resetSpecialAssignmentsForNewCycle(
  assignments: SpecialVisitationAssignment[],
  newStartDate: string
): SpecialVisitationAssignment[] {
  const preserved: SpecialVisitationAssignment[] = [];
  for (const a of assignments) {
    const pinnedMembers = a.members
      .filter((item) => isSpecialMemberPinned(a, item))
      .map((item) => ({
        ...item,
        isPinned: true,
        isVisited: false,
        visitedBy: undefined,
        visitTimestampUTC: undefined,
      }));
    if (pinnedMembers.length > 0) {
      preserved.push({
        ...a,
        isPinned: true,
        assignedCount: pinnedMembers.length,
        startDate: newStartDate,
        members: pinnedMembers,
      });
    }
  }
  return preserved;
}

/**
 * Builds a Map<memberId, servantInfo> of all members currently pinned to a servant.
 */
export function buildPinnedServantByMemberMap(
  assignments: SpecialVisitationAssignment[]
): Map<string, { servantName: string; servantId?: string; assignmentId: string }> {
  const map = new Map<string, { servantName: string; servantId?: string; assignmentId: string }>();
  for (let i = 0; i < assignments.length; i++) {
    const a = assignments[i];
    for (let j = 0; j < a.members.length; j++) {
      const m = a.members[j];
      if (!isSpecialMemberPinned(a, m)) continue;
      if (!map.has(m.memberId)) {
        map.set(m.memberId, {
          servantName: a.servantName,
          servantId: a.servantId,
          assignmentId: a.id,
        });
      }
    }
  }
  return map;
}

export function doesMemberMatchSector(
  memberGender: Gender,
  sector: SpecialAssignmentSector
): boolean {
  return sector === 'all' || memberGender === sector;
}

export function formatSpecialSectorLabel(sector: SpecialAssignmentSector): string {
  if (sector === 'all') return 'شباب وشابات';
  return sector === 'male' ? 'شباب' : 'شابات';
}

export interface MemberAttendanceStatusBadge {
  status: 'present_recent' | 'absent' | 'never_attended';
  label: string;
  lastDateUTC: string | null;
  effectiveDays: number | null;
  skippedHolidays: number;
}

function formatArabicDaysRemainder(days: number): string {
  if (days <= 0) return '';
  if (days === 1) return 'يوم واحد';
  if (days === 2) return 'يومين';
  if (days <= 10) return `${days} أيام`;
  return `${days} يوم`;
}

function formatArabicWeeksWord(weeks: number): string {
  if (weeks === 1) return 'أسبوع';
  if (weeks === 2) return 'أسبوعين';
  if (weeks <= 10) return `${weeks} أسابيع`;
  return `${weeks} أسبوع`;
}

function formatArabicMonthsWord(months: number): string {
  if (months === 1) return 'شهر';
  if (months === 2) return 'شهرين';
  if (months <= 10) return `${months} شهور`;
  return `${months} شهر`;
}

/**
 * Computes a concise, holiday-aware attendance/absence badge for a member relative to
 * referenceDateUTC (typically the latest recorded attendance date or today).
 * - effectiveDays === 0 -> "حاضر في آخر أسبوع"
 * - 1..6 days -> "غائب منذ يوم / يومين / X أيام"
 * - 7..27 days -> "غائب منذ أسبوع / أسبوعين / 3 أسابيع" (+ optional days)
 * - 28+ days -> "غائب منذ شهر / شهرين / X شهور" (+ optional weeks/days)
 * - no attendance -> "لم يحضر من قبل"
 */
export function getMemberAttendanceStatusBadge(
  memberId: string,
  records: AttendanceRecord[],
  referenceDateUTC: string = getCurrentUTCDate(),
  summaryMap?: Map<string, MemberAttendanceSummary>,
  holidayDatesOrSet?: readonly HolidayDateInput[] | Set<string>
): MemberAttendanceStatusBadge {
  const lastDateUTC = summaryMap
    ? summaryMap.get(memberId)?.lastDateUTC ?? null
    : getMemberAttendanceSummary(memberId, records).lastDateUTC;

  if (!lastDateUTC) {
    return {
      status: 'never_attended',
      label: 'لم يحضر من قبل',
      lastDateUTC: null,
      effectiveDays: null,
      skippedHolidays: 0,
    };
  }

  const eff = computeEffectiveAbsenceDays(lastDateUTC, referenceDateUTC, holidayDatesOrSet);
  if (!eff) {
    return {
      status: 'never_attended',
      label: 'لم يحضر من قبل',
      lastDateUTC,
      effectiveDays: null,
      skippedHolidays: 0,
    };
  }

  const { effectiveDays, skippedHolidays } = eff;
  if (effectiveDays === 0) {
    return {
      status: 'present_recent',
      label: 'حاضر في آخر أسبوع',
      lastDateUTC,
      effectiveDays: 0,
      skippedHolidays,
    };
  }

  if (effectiveDays < 7) {
    return {
      status: 'absent',
      label: `غائب منذ ${formatArabicDaysRemainder(effectiveDays)}`,
      lastDateUTC,
      effectiveDays,
      skippedHolidays,
    };
  }

  if (effectiveDays < 28) {
    const weeks = Math.floor(effectiveDays / 7);
    const remDays = effectiveDays % 7;
    const remPart =
      remDays > 0
        ? remDays === 1
          ? ' ويوم'
          : ` و${formatArabicDaysRemainder(remDays)}`
        : '';
    return {
      status: 'absent',
      label: `غائب منذ ${formatArabicWeeksWord(weeks)}${remPart}`,
      lastDateUTC,
      effectiveDays,
      skippedHolidays,
    };
  }

  const months = Math.floor(effectiveDays / 28);
  const afterMonths = effectiveDays % 28;
  const remWeeks = Math.floor(afterMonths / 7);
  const remDays = afterMonths % 7;
  let remPart = '';
  if (remWeeks > 0) {
    remPart = ` و${formatArabicWeeksWord(remWeeks)}`;
  } else if (remDays > 0) {
    remPart = remDays === 1 ? ' ويوم' : ` و${formatArabicDaysRemainder(remDays)}`;
  }

  return {
    status: 'absent',
    label: `غائب منذ ${formatArabicMonthsWord(months)}${remPart}`,
    lastDateUTC,
    effectiveDays,
    skippedHolidays,
  };
}

export interface RandomEligiblePoolStats {
  eligibleCount: number;
  pinnedExcludedCount: number;
  assignedExcludedCount: number;
}

/**
 * Computes exact live counts of members eligible for automatic (random) special visitation
 * in a given sector, showing how many were excluded because they are pinned or already distributed.
 */
export function getRandomEligiblePoolStats(params: {
  members: Member[];
  existingSpecialAssignments: SpecialVisitationAssignment[];
  gender: SpecialAssignmentSector;
  excludeMemberIds?: string[];
}): RandomEligiblePoolStats {
  const { members, existingSpecialAssignments, gender, excludeMemberIds } = params;
  const excludedSet = new Set(excludeMemberIds ?? []);
  const pinnedMemberIds = new Set<string>();
  const assignedMemberIds = new Set<string>();

  for (const assign of existingSpecialAssignments) {
    for (const item of assign.members) {
      if (isSpecialMemberPinned(assign, item)) {
        pinnedMemberIds.add(item.memberId);
      } else {
        assignedMemberIds.add(item.memberId);
      }
    }
  }

  let eligibleCount = 0;
  let pinnedExcludedCount = 0;
  let assignedExcludedCount = 0;

  for (const m of members) {
    if (!doesMemberMatchSector(m.gender, gender)) continue;
    if (excludedSet.has(m.id)) continue;
    if (pinnedMemberIds.has(m.id)) {
      pinnedExcludedCount += 1;
      continue;
    }
    if (assignedMemberIds.has(m.id)) {
      assignedExcludedCount += 1;
      continue;
    }
    if (!m.isVisited) {
      eligibleCount += 1;
    }
  }

  return { eligibleCount, pinnedExcludedCount, assignedExcludedCount };
}

export interface ManualSelectablePoolResult {
  eligibleMembers: Member[];
  hiddenPinnedCount: number;
  totalPinnedInPoolCount: number;
}

/**
 * Filters members for manual Special Visitation pickers:
 * - By default (showPinned = false), members currently pinned to ANY servant are hidden
 *   from the manual list (remaining safely pinned with their servant) and automatically
 *   reappear the moment their pin is removed.
 * - When showPinned = true, pinned members are shown alongside unpinned members so the
 *   admin can intentionally view or reassign them.
 */
export function filterManualSelectableMembers(params: {
  members: Member[];
  existingSpecialAssignments: SpecialVisitationAssignment[];
  gender: SpecialAssignmentSector;
  includeVisited?: boolean;
  excludeMemberIds?: Iterable<string>;
  searchQuery?: string;
  showPinned?: boolean;
}): ManualSelectablePoolResult {
  const {
    members,
    existingSpecialAssignments,
    gender,
    includeVisited = false,
    excludeMemberIds,
    searchQuery = '',
    showPinned = false,
  } = params;

  const excludedSet = new Set(excludeMemberIds ?? []);
  const pinnedMap = buildPinnedServantByMemberMap(existingSpecialAssignments);

  const eligibleMembers: Member[] = [];
  let hiddenPinnedCount = 0;
  let totalPinnedInPoolCount = 0;

  for (const m of members) {
    if (!doesMemberMatchSector(m.gender, gender)) continue;
    if (!includeVisited && m.isVisited) continue;
    if (excludedSet.has(m.id)) continue;

    const isPinned = pinnedMap.has(m.id);
    if (isPinned) {
      totalPinnedInPoolCount += 1;
      if (!showPinned) {
        hiddenPinnedCount += 1;
        continue;
      }
    }

    if (searchQuery && !matchesMemberSearch(m, searchQuery)) continue;
    eligibleMembers.push(m);
  }

  return { eligibleMembers, hiddenPinnedCount, totalPinnedInPoolCount };
}

/**
 * Determines whether a Special Visitation Assignment belongs to the given user
 * (matching by servantId or Arabic-normalized fullName, consistent with VisitationView).
 */
export function doesSpecialAssignmentBelongToUser(
  assignment: Pick<SpecialVisitationAssignment, 'servantId' | 'servantName'>,
  user: Pick<UserAccount, 'id' | 'fullName'> | null | undefined
): boolean {
  if (!user) return false;
  if (user.id && assignment.servantId && assignment.servantId === user.id) {
    return true;
  }
  const normUser = normalizeArabic(user.fullName);
  const normAssign = normalizeArabic(assignment.servantName);
  return Boolean(normUser && normAssign && normUser === normAssign);
}

/**
 * Partitions and orders Special Visitation Assignments so the logged-in admin/user's
 * own assignments always appear FIRST, followed by all other servants' assignments
 * in their original relative order (without mutating the input array).
 */
export function prioritizeUserSpecialAssignments<
  T extends Pick<SpecialVisitationAssignment, 'servantId' | 'servantName'>,
>(
  assignments: T[],
  user: Pick<UserAccount, 'id' | 'fullName'> | null | undefined
): {
  ordered: T[];
  ownAssignments: T[];
  otherAssignments: T[];
} {
  const ownAssignments: T[] = [];
  const otherAssignments: T[] = [];

  for (const assign of assignments) {
    if (doesSpecialAssignmentBelongToUser(assign, user)) {
      ownAssignments.push(assign);
    } else {
      otherAssignments.push(assign);
    }
  }

  return {
    ordered: [...ownAssignments, ...otherAssignments],
    ownAssignments,
    otherAssignments,
  };
}

/**
 * Selects eligible unvisited members for a Special Visitation Assignment:
 * - Manual mode: allows picking any sector-matching member (even if pinned elsewhere,
 *   so admins can freely reassign/transfer pinned members).
 * - Automatic/Random mode: STRICTLY excludes every member who is pinned to any servant
 *   OR already distributed in an active special assignment, selecting only unassigned & unpinned members.
 */
export function selectMembersForSpecialAssignment(params: {
  members: Member[];
  existingSpecialAssignments: SpecialVisitationAssignment[];
  gender: SpecialAssignmentSector;
  count: number;
  manualMemberIds?: string[];
  excludeMemberIds?: string[];
  randomFn?: () => number;
}): Member[] {
  const {
    members,
    existingSpecialAssignments,
    gender,
    count,
    manualMemberIds,
    excludeMemberIds,
    randomFn = Math.random,
  } = params;

  const excludedSet = new Set(excludeMemberIds ?? []);

  if (manualMemberIds && manualMemberIds.length > 0) {
    const set = new Set(manualMemberIds);
    return members.filter(
      (m) => set.has(m.id) && !excludedSet.has(m.id) && doesMemberMatchSector(m.gender, gender)
    );
  }

  const pinnedMemberIds = new Set<string>();
  const assignedMemberIds = new Set<string>();
  for (const assign of existingSpecialAssignments) {
    for (const item of assign.members) {
      if (isSpecialMemberPinned(assign, item)) {
        pinnedMemberIds.add(item.memberId);
      }
      assignedMemberIds.add(item.memberId);
    }
  }

  // Strictly pick ONLY unassigned & unpinned members who haven't been visited yet
  const eligiblePool = members.filter(
    (m) =>
      doesMemberMatchSector(m.gender, gender) &&
      !m.isVisited &&
      !excludedSet.has(m.id) &&
      !pinnedMemberIds.has(m.id) &&
      !assignedMemberIds.has(m.id)
  );

  const shuffled = [...eligiblePool];
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(randomFn() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }

  return shuffled.slice(0, Math.max(1, count));
}

/**
 * Sorts members so that unvisited members always appear at the top,
 * and visited members automatically move to the bottom (sorted alphabetically within each group).
 */
export function sortMembersUnvisitedFirst<
  T extends Pick<Member, 'isVisited' | 'fullName'>
>(list: T[]): T[] {
  if (list.length <= 1) return [...list];
  const decorated = list.map((item) => ({
    item,
    key: normalizeArabic(item.fullName),
  }));
  decorated.sort((a, b) => {
    if (a.item.isVisited !== b.item.isVisited) {
      return a.item.isVisited ? 1 : -1;
    }
    return ARABIC_COLLATOR.compare(a.key, b.key);
  });
  return decorated.map((d) => d.item);
}

export const DEFAULT_CLOUD_WEB_APP_URL =
  'https://script.google.com/macros/s/AKfycbwa52cb5kJIOhtEI2Us07KZYuT7JCK00jU5xUSkBATMt6pbTUPIq3j4qN3Un0Ujtm7A/exec';

/**
 * Resolves initial Google Sheets CloudSyncConfig.
 * Ensures any fresh device or browser with a previously empty webAppUrl automatically
 * connects to the default Apps Script database with Auto-Sync enabled.
 */
export function resolveInitialCloudSyncConfig(
  stored: Partial<CloudSyncConfig> | null | undefined,
  defaultUrl: string = DEFAULT_CLOUD_WEB_APP_URL
): CloudSyncConfig {
  const storedUrl = typeof stored?.webAppUrl === 'string' ? stored.webAppUrl.trim() : '';
  if (!storedUrl) {
    return {
      webAppUrl: defaultUrl,
      autoSync: true,
      lastSyncedAtUTC: stored?.lastSyncedAtUTC,
    };
  }
  return {
    webAppUrl: storedUrl,
    autoSync: typeof stored?.autoSync === 'boolean' ? stored.autoSync : true,
    lastSyncedAtUTC: stored?.lastSyncedAtUTC,
  };
}

/**
 * Validates and extracts the persisted app state snapshot returned by Apps Script doGet().
 * Returns `null` when the sheet is brand new and has not been seeded yet (`{ ok: true, data: null }`),
 * returns the payload object when populated, and throws on `{ ok: false }` or invalid responses.
 */
export function extractCloudPayload(responseJson: unknown): Record<string, unknown> | null {
  if (!responseJson || typeof responseJson !== 'object') {
    throw new Error('Invalid cloud response');
  }
  const envelope = responseJson as Record<string, unknown>;
  if (envelope.ok === false) {
    throw new Error(typeof envelope.error === 'string' ? envelope.error : 'Apps Script error');
  }
  if ('data' in envelope) {
    if (envelope.data === null || envelope.data === undefined) {
      return null;
    }
    if (typeof envelope.data === 'object' && !Array.isArray(envelope.data)) {
      return envelope.data as Record<string, unknown>;
    }
    throw new Error('Malformed cloud data payload');
  }
  return envelope;
}

const ARABIC_COLLATOR = new Intl.Collator('ar', { sensitivity: 'base' });

/**
 * Sorts members strictly in Arabic alphabetical order by fullName.
 * Ensures newly added members never stick at the top of Master Database or Attendance lists.
 */
export function sortMembersAlphabetically<T extends Pick<Member, 'fullName'>>(list: T[]): T[] {
  if (list.length <= 1) return [...list];
  // Schwartzian transform: normalize each name ONCE in O(N) instead of O(N log N) inside comparator
  const decorated = list.map((item) => ({
    item,
    key: normalizeArabic(item.fullName),
  }));
  decorated.sort((a, b) => ARABIC_COLLATOR.compare(a.key, b.key));
  return decorated.map((d) => d.item);
}

/**
 * Normalizes passwords for reliable login matching across mobile Arabic/English keyboards:
 * trims surrounding whitespace and converts Arabic-Indic digits (٠-٩) to ASCII digits (0-9).
 */
export function normalizePasswordForCompare(password: string): string {
  return toAsciiDigits(String(password ?? '')).trim();
}

/**
 * Returns self-registered servants still awaiting Admin approval.
 */
export function getPendingServantRegistrations(users: UserAccount[]): UserAccount[] {
  return users.filter((u) => u.approvalStatus === 'pending');
}

/**
 * Returns approved accounts (all admins + approved servants; excludes pending registrations).
 */
export function getApprovedUsers(users: UserAccount[]): UserAccount[] {
  return users.filter((u) => u.approvalStatus !== 'pending');
}

/**
 * Filters approved registered users (from Servants Manager) for the Special Visitation combobox.
 * Matches normalized Arabic substrings and returns all eligible servants when query is empty.
 */
export function filterServantsForCombobox(
  users: UserAccount[],
  query: string
): UserAccount[] {
  const approved = getApprovedUsers(users);
  const filtered = query.trim()
    ? approved.filter((u) => matchesArabicSearch(u.fullName, query))
    : approved;
  return [...filtered].sort((a, b) => {
    // Prioritize servants with visitation permission, then alphabetical Arabic order
    const scoreA = a.role === 'servant' && a.canDoVisitation ? 0 : a.role === 'servant' ? 1 : 2;
    const scoreB = b.role === 'servant' && b.canDoVisitation ? 0 : b.role === 'servant' ? 1 : 2;
    if (scoreA !== scoreB) return scoreA - scoreB;
    return ARABIC_COLLATOR.compare(normalizeArabic(a.fullName), normalizeArabic(b.fullName));
  });
}

/**
 * Appends unique cache-busting query parameters (_ts and _n) to a Google Apps Script Web App URL
 * so mobile browsers, WebViews, and 302 redirect chains never return a stale cached snapshot.
 */
export function buildCacheBustedCloudUrl(
  baseUrl: string,
  pollSeq: number,
  nowMs: number = Date.now()
): string {
  const trimmed = baseUrl.trim();
  if (!trimmed) return '';
  const sep = trimmed.includes('?') ? '&' : '?';
  return `${trimmed}${sep}_ts=${Math.floor(nowMs)}&_n=${pollSeq}`;
}

/**
 * Builds the ultra-lightweight lastUpdated polling endpoint URL (?action=ping&_ts=...&_n=...)
 * so client devices check a ~40-byte timestamp every 500ms-1s and only download the full
 * Google Sheet snapshot when lastUpdated actually changes.
 */
export function buildPingCloudUrl(
  baseUrl: string,
  pollSeq: number,
  nowMs: number = Date.now()
): string {
  const trimmed = baseUrl.trim();
  if (!trimmed) return '';
  const sep = trimmed.includes('?') ? '&' : '?';
  return `${trimmed}${sep}action=ping&_ts=${Math.floor(nowMs)}&_n=${pollSeq}`;
}

export type CloudPingResult =
  | { kind: 'ping'; lastUpdated: string }
  | { kind: 'full_fallback'; lastUpdated: string; data: Record<string, unknown> | null }
  | { kind: 'error'; error: string };

/**
 * Parses a response from GET ?action=ping.
 * - New Apps Script deployments return { ok: true, lastUpdated: "1732919000123" } (no data field).
 * - Older deployments that ignore ?action=ping return { ok: true, data: {...} }, handled gracefully as full_fallback.
 */
export function extractCloudPingLastUpdated(response: unknown): CloudPingResult {
  if (!response || typeof response !== 'object') {
    return { kind: 'error', error: 'Invalid cloud ping response' };
  }
  const obj = response as Record<string, unknown>;
  if (obj.ok === false) {
    return { kind: 'error', error: String(obj.error || 'Apps Script error') };
  }
  const rawTs =
    obj.lastUpdated !== undefined && obj.lastUpdated !== null
      ? String(obj.lastUpdated).trim()
      : '';
  if ('data' in obj) {
    const dataObj =
      obj.data && typeof obj.data === 'object' ? (obj.data as Record<string, unknown>) : null;
    const fallbackTs =
      rawTs ||
      (dataObj?.lastUpdated !== undefined && dataObj?.lastUpdated !== null
        ? String(dataObj.lastUpdated).trim()
        : dataObj?.rev !== undefined && dataObj?.rev !== null
        ? String(dataObj.rev).trim()
        : '');
    return { kind: 'full_fallback', lastUpdated: fallbackTs, data: dataObj };
  }
  return { kind: 'ping', lastUpdated: rawTs };
}

/**
 * Decides whether a lightweight ping response requires fetching the full Google Sheet snapshot.
 * Immune to cross-device clock skew by comparing exact equality rather than '>' comparison.
 */
export function shouldFetchFullCloudSnapshot(params: {
  hasUnpushedLocalEdits: boolean;
  remoteLastUpdated: string;
  lastSeenLastUpdated: string;
}): boolean {
  if (params.hasUnpushedLocalEdits) return false;
  if (!params.remoteLastUpdated) return false;
  return params.remoteLastUpdated !== params.lastSeenLastUpdated;
}

/**
 * Computes a CPU- & RAM-friendly adaptive polling interval:
 * - Tab hidden: slow 10s interval (zero background churn on 1GB RAM devices).
 * - Lightweight `?action=ping` supported (~40 bytes): fast 750ms sub-second sync,
 *   gently adapting if the connection/CPU is slow (RTT > 600ms) or failing.
 * - Legacy Apps Script returning full JSON payload (`full_fallback`): throttles to 4000ms
 *   so an older Apps Script deployment NEVER floods low-end devices with full downloads twice a second!
 */
export function computeAdaptivePollDelayMs(params: {
  isVisible: boolean;
  supportsLightweightPing: boolean;
  lastRttMs?: number;
  consecutiveFailures?: number;
}): number {
  if (!params.isVisible) return 10000;
  const failures = Math.max(0, params.consecutiveFailures ?? 0);
  if (failures > 0) {
    return Math.min(12000, 1500 * Math.pow(2, Math.min(failures - 1, 3)));
  }
  if (!params.supportsLightweightPing) {
    return 4000;
  }
  const rtt = Math.max(0, params.lastRttMs ?? 0);
  if (rtt > 1200) return 1500;
  if (rtt > 600) return 1000;
  return 750;
}

/**
 * Fast zero-JSON.stringify FNV-1a collection fingerprints for O(N) diffing in applyCloudSnapshot.
 * Eliminates giant temporary string allocations on 1GB RAM devices.
 */
export function getUsersCollectionSignature(usersList: Array<Record<string, unknown>>): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < usersList.length; i++) {
    const u = usersList[i];
    if (!u || typeof u !== 'object') continue;
    h = fnv1aUpdate(
      h,
      `${u.id}|${u.fullName}|${u.phone}|${u.birthDate}|${u.password}|${u.role}|${u.gender}|${u.canTakeAttendance ? 1 : 0}|${u.canTakeAttendanceAllGenders ? 1 : 0}|${u.canViewTodayAttendance ? 1 : 0}|${u.canDoVisitation ? 1 : 0}|${u.canViewAbsenceTracking ? 1 : 0}|${u.canViewBirthdays ? 1 : 0}|${u.canViewAttendanceByDate ? 1 : 0}|${u.canViewAttendanceArchive ? 1 : 0}|${u.canViewMasterDatabase ? 1 : 0}|${u.canAddMembers ? 1 : 0}|${u.canEditMembers ? 1 : 0}|${u.canEditMembersInDatabase ? 1 : 0}|${u.canReviewIssuesInAttendance ? 1 : 0}|${u.canReviewIssuesInDatabase ? 1 : 0}|${u.approvalStatus ?? 'approved'}\x1f`
    );
  }
  return `${usersList.length}:${h.toString(16)}`;
}

export function getMembersCollectionSignature(membersList: Array<Record<string, unknown>>): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < membersList.length; i++) {
    const m = membersList[i];
    if (!m || typeof m !== 'object') continue;
    h = fnv1aUpdate(
      h,
      `${m.id}|${m.fullName}|${m.phone}|${m.birthDate}|${m.gender}|${m.stage}|${m.isVisited ? 1 : 0}|${m.visitedAtUTC ?? ''}|${m.visitedByServantName ?? ''}|${m.responsibleServantId ?? ''}\x1f`
    );
  }
  return `${membersList.length}:${h.toString(16)}`;
}

export function getAttendanceCollectionSignature(attList: Array<Record<string, unknown>>): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < attList.length; i++) {
    const r = attList[i];
    if (!r || typeof r !== 'object') continue;
    h = fnv1aUpdate(h, `${r.id}|${r.memberId}|${r.dateUTC}|${r.timestampUTC}\x1f`);
  }
  return `${attList.length}:${h.toString(16)}`;
}

export function getSimpleCollectionSignature(
  list: Array<Record<string, unknown>>,
  fields: string[]
): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < list.length; i++) {
    const item = list[i];
    if (!item || typeof item !== 'object') continue;
    for (let f = 0; f < fields.length; f++) {
      h = fnv1aUpdate(h, String(item[fields[f]] ?? ''));
      h = fnv1aUpdate(h, '|');
    }
    h = fnv1aUpdate(h, '\x1f');
  }
  return `${list.length}:${h.toString(16)}`;
}

/**
 * Toggles a user's Admin role cleanly:
 * - Promoting to Admin: enables ALL 14 permissions.
 * - Revoking Admin (demoting to Servant): revokes ALL 14 permissions so the account starts clean.
 */
export function toggleUserAdminRoleWithPermissions(user: UserAccount): UserAccount {
  const promoting = user.role !== 'admin';
  return {
    ...user,
    role: promoting ? 'admin' : 'servant',
    canTakeAttendance: promoting,
    canTakeAttendanceAllGenders: promoting,
    canViewTodayAttendance: promoting,
    canDoVisitation: promoting,
    canViewAbsenceTracking: promoting,
    canViewBirthdays: promoting,
    canViewAttendanceByDate: promoting,
    canViewAttendanceArchive: promoting,
    canViewMasterDatabase: promoting,
    canAddMembers: promoting,
    canEditMembers: promoting,
    canEditMembersInDatabase: promoting,
    canReviewIssuesInAttendance: promoting,
    canReviewIssuesInDatabase: promoting,
  };
}

/**
 * Counts how many of the 14 granular servant permissions are currently enabled.
 */
export function countActiveServantPermissions(user: UserAccount): number {
  if (user.role === 'admin') return 14;
  const flags = [
    user.canTakeAttendance,
    user.canTakeAttendanceAllGenders,
    user.canViewTodayAttendance,
    user.canDoVisitation,
    user.canViewAbsenceTracking,
    user.canViewBirthdays,
    user.canViewAttendanceByDate,
    user.canViewAttendanceArchive,
    user.canViewMasterDatabase,
    user.canAddMembers,
    user.canEditMembers,
    user.canEditMembersInDatabase,
    user.canReviewIssuesInAttendance,
    user.canReviewIssuesInDatabase,
  ];
  return flags.filter(Boolean).length;
}

function fnv1aUpdate(hash: number, str: string): number {
  let h = hash >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h;
}

/**
 * Computes a fast, deterministic O(N) content signature for a cloud state snapshot.
 * Detects every change across users/permissions/approvals, members, attendance,
 * visitation mode/assignments, visit history, and notes — completely immune to
 * cross-device wall-clock skew and avoiding expensive JSON.stringify on every poll.
 */
export function getCloudSnapshotSignature(data: Record<string, unknown> | null | undefined): string {
  if (!data || typeof data !== 'object') return '';

  let h = 0x811c9dc5;
  const feed = (val: unknown) => {
    h = fnv1aUpdate(h, String(val ?? ''));
    h = fnv1aUpdate(h, '\x1f');
  };

  feed(data.visitationMode === 'special' ? 'special' : 'general');

  const usersArr = Array.isArray(data.users) ? (data.users as Array<Record<string, unknown>>) : [];
  feed(`u:${usersArr.length}`);
  for (let i = 0; i < usersArr.length; i++) {
    const u = usersArr[i];
    if (!u || typeof u !== 'object') continue;
    feed(
      `${u.id}|${u.fullName}|${u.phone}|${u.birthDate}|${u.password}|${u.role}|${u.gender}|${u.canTakeAttendance ? 1 : 0}|${u.canTakeAttendanceAllGenders ? 1 : 0}|${u.canViewTodayAttendance ? 1 : 0}|${u.canDoVisitation ? 1 : 0}|${u.canViewAbsenceTracking ? 1 : 0}|${u.canViewBirthdays ? 1 : 0}|${u.canViewAttendanceByDate ? 1 : 0}|${u.canViewAttendanceArchive ? 1 : 0}|${u.canViewMasterDatabase ? 1 : 0}|${u.canAddMembers ? 1 : 0}|${u.canEditMembers ? 1 : 0}|${u.canEditMembersInDatabase ? 1 : 0}|${u.canReviewIssuesInAttendance ? 1 : 0}|${u.canReviewIssuesInDatabase ? 1 : 0}|${u.approvalStatus ?? 'approved'}`
    );
  }

  const membersArr = Array.isArray(data.members)
    ? (data.members as Array<Record<string, unknown>>)
    : [];
  feed(`m:${membersArr.length}`);
  for (let i = 0; i < membersArr.length; i++) {
    const m = membersArr[i];
    if (!m || typeof m !== 'object') continue;
    feed(
      `${m.id}|${m.fullName}|${m.phone}|${m.birthDate}|${m.gender}|${m.stage}|${m.isVisited ? 1 : 0}|${m.visitedAtUTC ?? ''}|${m.responsibleServantId ?? ''}`
    );
  }

  const attArr = Array.isArray(data.attendanceRecords)
    ? (data.attendanceRecords as Array<Record<string, unknown>>)
    : [];
  feed(`a:${attArr.length}`);
  for (let i = 0; i < attArr.length; i++) {
    const r = attArr[i];
    if (!r || typeof r !== 'object') continue;
    feed(`${r.id}|${r.memberId}|${r.dateUTC}`);
  }

  const assignArr = Array.isArray(data.visitationAssignments)
    ? (data.visitationAssignments as Array<Record<string, unknown>>)
    : [];
  feed(`va:${assignArr.length}`);
  for (let i = 0; i < assignArr.length; i++) {
    const a = assignArr[i];
    if (!a || typeof a !== 'object') continue;
    feed(`${a.id}|${a.memberId}|${a.servantId}|${a.completed ? 1 : 0}`);
  }

  const spArr = Array.isArray(data.specialAssignments)
    ? (data.specialAssignments as Array<Record<string, unknown>>)
    : [];
  feed(`sp:${spArr.length}`);
  for (let i = 0; i < spArr.length; i++) {
    const s = spArr[i];
    if (!s || typeof s !== 'object') continue;
    const items = Array.isArray(s.members) ? (s.members as Array<Record<string, unknown>>) : [];
    feed(
      `${s.id}|${s.servantId ?? ''}|${s.servantName}|${s.gender}|${s.durationDays}|${s.isOpenEnded ? 1 : 0}|${s.durationAmount ?? ''}|${s.durationUnit ?? ''}|${s.isPinned ? 1 : 0}|${items.length}`
    );
    for (let j = 0; j < items.length; j++) {
      const it = items[j];
      if (!it || typeof it !== 'object') continue;
      feed(`${it.memberId}:${it.isVisited ? 1 : 0}`);
    }
  }

  const vhArr = Array.isArray(data.visitHistory)
    ? (data.visitHistory as Array<Record<string, unknown>>)
    : [];
  feed(`vh:${vhArr.length}`);
  for (let i = 0; i < vhArr.length; i++) {
    const v = vhArr[i];
    if (!v || typeof v !== 'object') continue;
    feed(`${v.id}|${v.memberId}|${v.mode}|${v.visitDate}`);
  }

  const notesArr = Array.isArray(data.confidentialNotes)
    ? (data.confidentialNotes as Array<Record<string, unknown>>)
    : [];
  feed(`n:${notesArr.length}`);
  for (let i = 0; i < notesArr.length; i++) {
    const n = notesArr[i];
    if (!n || typeof n !== 'object') continue;
    feed(`${n.id}|${n.memberId}|${n.reviewedByAdmin ? 1 : 0}|${n.text}`);
  }

  const holidaysArr = Array.isArray(data.holidayDates)
    ? (data.holidayDates as Array<Record<string, unknown> | string>)
    : [];
  feed(`hd:${holidaysArr.length}`);
  for (let i = 0; i < holidaysArr.length; i++) {
    const item = holidaysArr[i];
    if (typeof item === 'string') {
      feed(`${item}|`);
    } else if (item && typeof item === 'object') {
      feed(`${item.dateUTC ?? ''}|${item.reason ?? ''}`);
    }
  }

  const syncId = typeof data.syncId === 'string' ? data.syncId : '';
  return `${h.toString(16)}:${usersArr.length}:${membersArr.length}:${attArr.length}:${spArr.length}:${notesArr.length}:${holidaysArr.length}:${syncId}`;
}

/**
 * Decides whether an incoming remote cloud snapshot should be applied to local React state.
 * - NEVER compares wall-clock timestamps across devices (100% immune to clock skew).
 * - Blocks remote overwrite ONLY when this device currently has unpushed local edits.
 * - Skips redundant updates in O(1) when the incoming snapshot signature matches what is already applied.
 */
export function shouldApplyRemoteCloudSnapshot(params: {
  hasUnpushedLocalEdits: boolean;
  incomingSignature: string;
  lastAppliedSignature: string;
}): boolean {
  if (params.hasUnpushedLocalEdits) return false;
  if (!params.incomingSignature) return false;
  if (params.incomingSignature === params.lastAppliedSignature) return false;
  return true;
}

/**
 * Conflict-free union merge for `members` across concurrent devices:
 * - Preserves newly added members from BOTH `local` and `remote` so a servant checking in
 *   attendance on a stale device can never wipe out a newly registered member.
 * - Respects explicit deletion tombstones (`deletedMemberIds`).
 * - When `replaceMembers` is true (intentional Excel/CSV replace import), local wins as-is.
 * - Deduplicates by `id` first, then by normalized Arabic `fullName` (keeping local on conflict).
 */
export function mergeMembersForSync(params: {
  localMembers: Member[];
  remoteMembers: Member[];
  deletedMemberIds?: string[];
  replaceMembers?: boolean;
}): Member[] {
  const { localMembers, remoteMembers, deletedMemberIds = [], replaceMembers = false } = params;
  if (replaceMembers) {
    return sortMembersAlphabetically(localMembers);
  }
  const deletedSet = new Set(deletedMemberIds.filter(Boolean));
  const byId = new Map<string, Member>();
  const idByNormName = new Map<string, string>();

  const registerMember = (m: Member, isLocal: boolean) => {
    if (!m || !m.id || deletedSet.has(m.id)) return;
    const normName = normalizeArabic(m.fullName || '');
    if (byId.has(m.id)) {
      if (isLocal) {
        const prev = byId.get(m.id)!;
        const prevNorm = normalizeArabic(prev.fullName || '');
        if (prevNorm && idByNormName.get(prevNorm) === m.id) {
          idByNormName.delete(prevNorm);
        }
        byId.set(m.id, m);
        if (normName) idByNormName.set(normName, m.id);
      }
      return;
    }
    if (normName && idByNormName.has(normName)) {
      const existingId = idByNormName.get(normName)!;
      if (isLocal) {
        const existing = byId.get(existingId);
        // Keep the existing remote record only if local has no extra contact/birth info, else prefer local
        const merged: Member = {
          ...(existing ?? m),
          ...m,
          phone: m.phone && m.phone !== '—' ? m.phone : existing?.phone ?? m.phone,
          birthDate: m.birthDate || existing?.birthDate || '',
          stage: m.stage || existing?.stage || '',
        };
        byId.delete(existingId);
        byId.set(m.id, merged);
        idByNormName.set(normName, m.id);
      }
      return;
    }
    byId.set(m.id, m);
    if (normName) idByNormName.set(normName, m.id);
  };

  for (const r of remoteMembers) {
    registerMember(r, false);
  }
  for (const l of localMembers) {
    registerMember(l, true);
  }
  return sortMembersAlphabetically(Array.from(byId.values()));
}

/**
 * Conflict-free union merge for `attendanceRecords` across concurrent devices:
 * - Preserves simultaneous check-ins made on different phones for different members/dates.
 * - Respects explicit deletion/uncheck tombstones (`deletedAttendanceKeys` containing either
 *   record `id` or `memberId::dateUTC`) and deleted members (`deletedMemberIds`).
 */
export function mergeAttendanceForSync(params: {
  localRecords: AttendanceRecord[];
  remoteRecords: AttendanceRecord[];
  deletedAttendanceKeys?: string[];
  deletedMemberIds?: string[];
}): AttendanceRecord[] {
  const {
    localRecords,
    remoteRecords,
    deletedAttendanceKeys = [],
    deletedMemberIds = [],
  } = params;
  const deletedAttSet = new Set(deletedAttendanceKeys.filter(Boolean));
  const deletedMemSet = new Set(deletedMemberIds.filter(Boolean));
  const byPairKey = new Map<string, AttendanceRecord>();

  const isDeleted = (r: AttendanceRecord) =>
    !r ||
    !r.id ||
    !r.memberId ||
    !r.dateUTC ||
    deletedMemSet.has(r.memberId) ||
    deletedAttSet.has(r.id) ||
    deletedAttSet.has(`${r.memberId}::${r.dateUTC}`);

  for (const r of remoteRecords) {
    if (isDeleted(r)) continue;
    byPairKey.set(`${r.memberId}::${r.dateUTC}`, r);
  }
  for (const l of localRecords) {
    if (isDeleted(l)) continue;
    byPairKey.set(`${l.memberId}::${l.dateUTC}`, l);
  }
  return Array.from(byPairKey.values()).sort((a, b) =>
    String(b.timestampUTC || '').localeCompare(String(a.timestampUTC || ''))
  );
}

export interface OrderedAttendanceEntry {
  /** Global 1-based arrival order across ALL members (males & females) on that date */
  arrivalNumber: number;
  member: Member;
  record: AttendanceRecord;
}

/**
 * Builds the exact chronological check-in list for a specific date:
 * 1. Sorts ALL attendance records on `dateUTC` (across BOTH males and females) strictly
 *    by check-in timestamp ascending (hour, minute, second, millisecond) — NEVER alphabetically.
 * 2. Assigns each arrival its global 1-based `arrivalNumber` (#1, #2, #3, #4...).
 * 3. Applies strict gender isolation (Male servant sees only males with their global numbers e.g. #1, #3;
 *    Female servant sees only females with their global numbers e.g. #2, #4;
 *    Admin sees all in full global order or filtered by adminGenderFilter preserving global numbers).
 */
export function buildOrderedAttendanceForDate(params: {
  records: AttendanceRecord[];
  members: Member[];
  dateUTC: string;
  user: UserAccount;
  adminGenderFilter?: 'all' | Gender;
  searchQuery?: string;
  allowCrossGender?: boolean;
}): OrderedAttendanceEntry[] {
  const {
    records,
    members,
    dateUTC,
    user,
    adminGenderFilter = 'all',
    searchQuery = '',
    allowCrossGender = false,
  } = params;

  const memberById = new Map<string, Member>();
  for (const m of members) memberById.set(m.id, m);

  // Deduplicate by memberId on dateUTC keeping the earliest check-in timestamp
  const earliestByMember = new Map<string, AttendanceRecord>();
  for (const r of records) {
    if (r.dateUTC !== dateUTC) continue;
    if (!memberById.has(r.memberId)) continue;
    const prev = earliestByMember.get(r.memberId);
    if (!prev) {
      earliestByMember.set(r.memberId, r);
    } else {
      const tCur = Date.parse(r.timestampUTC);
      const tPrev = Date.parse(prev.timestampUTC);
      if (Number.isFinite(tCur) && (!Number.isFinite(tPrev) || tCur < tPrev)) {
        earliestByMember.set(r.memberId, r);
      }
    }
  }

  // Sort globally by exact timestamp (hour:minute:second:ms) ascending
  const globalSorted = Array.from(earliestByMember.values()).sort((a, b) => {
    const tA = Date.parse(a.timestampUTC);
    const tB = Date.parse(b.timestampUTC);
    if (Number.isFinite(tA) && Number.isFinite(tB) && tA !== tB) {
      return tA - tB;
    }
    const cmpTs = a.timestampUTC.localeCompare(b.timestampUTC);
    if (cmpTs !== 0) return cmpTs;
    return a.id.localeCompare(b.id);
  });

  const ranked: OrderedAttendanceEntry[] = [];
  globalSorted.forEach((record, index) => {
    const member = memberById.get(record.memberId);
    if (!member) return;
    ranked.push({
      arrivalNumber: index + 1,
      member,
      record,
    });
  });

  const canViewAllGenders =
    user.role === 'admin' || (allowCrossGender && Boolean(user.canTakeAttendanceAllGenders));

  return ranked.filter(({ member }) => {
    if (!canViewAllGenders) {
      if (member.gender !== user.gender) return false;
    } else if (adminGenderFilter !== 'all' && member.gender !== adminGenderFilter) {
      return false;
    }
    if (searchQuery.trim()) {
      return matchesMemberSearch(member, searchQuery);
    }
    return true;
  });
}

export type PhoneCountryCode = 'EG' | 'SD';

export const PHONE_COUNTRY_CONFIG: Record<
  PhoneCountryCode,
  {
    code: PhoneCountryCode;
    label: string;
    dialCode: string;
    requiredDigits: number;
    placeholder: string;
  }
> = {
  EG: {
    code: 'EG',
    label: 'مصر',
    dialCode: '+20',
    requiredDigits: 10,
    placeholder: '10XXXXXXXX (10 أرقام)',
  },
  SD: {
    code: 'SD',
    label: 'السودان',
    dialCode: '+249',
    requiredDigits: 9,
    placeholder: '9XXXXXXXX (9 أرقام)',
  },
};

/**
 * Validates that a member's name is strictly tripartite (الاسم الثلاثي — at least 3 valid words).
 */
export function validateTripartiteName(
  rawName: string
): { ok: true; cleanName: string } | { ok: false; error: string } {
  const cleanName = rawName.replace(/\s+/g, ' ').trim();
  if (!cleanName) {
    return { ok: false, error: 'يرجى إدخال الاسم الثلاثي للمخدوم' };
  }
  const parts = cleanName.split(' ').filter((w) => w.length > 0);
  if (parts.length < 3) {
    return {
      ok: false,
      error: 'يجب إدخال الاسم ثلاثياً على الأقل (مثال: الاسم الأول + اسم الأب + اسم الجد)',
    };
  }
  if (parts.some((w) => w.replace(/[^\p{L}\p{N}]/gu, '').length < 2)) {
    return {
      ok: false,
      error: 'يرجى كتابة كل جزء من الاسم الثلاثي بشكل واضح وكامل',
    };
  }
  return { ok: true, cleanName };
}

/**
 * Validates local phone digits against the chosen country code (Egypt = 10 digits, Sudan = 9 digits).
 * Produces explicit Arabic error messages: "خطأ الرقم ناقص" or "خطأ الرقم زايد".
 */
export function validateCountryPhone(
  country: PhoneCountryCode,
  rawLocalDigits: string
): { ok: true; formatted: string; localDigits: string } | { ok: false; error: string } {
  const cfg = PHONE_COUNTRY_CONFIG[country];
  const digits = normalizePhoneDigits(rawLocalDigits);

  if (digits.length < cfg.requiredDigits) {
    return {
      ok: false,
      error: `خطأ الرقم ناقص — يجب إدخال ${cfg.requiredDigits} أرقام بعد رمز ${cfg.label} (${cfg.dialCode})`,
    };
  }
  if (digits.length > cfg.requiredDigits) {
    return {
      ok: false,
      error: `خطأ الرقم زايد — يجب إدخال ${cfg.requiredDigits} أرقام فقط بعد رمز ${cfg.label} (${cfg.dialCode})`,
    };
  }
  return {
    ok: true,
    formatted: `${cfg.dialCode}${digits}`,
    localDigits: digits,
  };
}

/**
 * Validates that a required birth date (YYYY-MM-DD) is provided and realistic (not in the future).
 */
export function validateMemberBirthDate(
  rawBirthDate: string,
  referenceDateYYYYMMDD: string = getCurrentEgyptDate()
): { ok: true; cleanBirthDate: string } | { ok: false; error: string } {
  const cleanBirthDate = (rawBirthDate || '').trim();
  if (!cleanBirthDate) {
    return { ok: false, error: 'يرجى اختيار تاريخ الميلاد (حقل إجباري)' };
  }
  const age = calculateMemberAge(cleanBirthDate, referenceDateYYYYMMDD);
  if (age === null) {
    return { ok: false, error: 'يرجى إدخال تاريخ ميلاد صحيح' };
  }
  return { ok: true, cleanBirthDate };
}

/**
 * Validates that a required gender ('male' | 'female') has been explicitly selected.
 */
export function validateMemberGender(
  rawGender: string
): { ok: true; gender: Gender } | { ok: false; error: string } {
  if (rawGender === 'male' || rawGender === 'female') {
    return { ok: true, gender: rawGender };
  }
  return { ok: false, error: 'يرجى اختيار الجنس (شباب أو شابات)' };
}

/**
 * Formats a member's phone for saving without blocking on empty, short, or long numbers.
 * - Empty digits -> returns '' (will be audited as 'missing_phone').
 * - Non-empty digits -> attaches the selected country dial code (will be audited as valid, 'phone_short', or 'phone_long').
 */
export function formatMemberPhoneForSave(
  country: PhoneCountryCode,
  rawLocalDigits: string
): string {
  const digits = normalizePhoneDigits(rawLocalDigits || '');
  if (!digits) return '';
  return `${PHONE_COUNTRY_CONFIG[country].dialCode}${digits}`;
}

/**
 * Parses an existing stored phone string into its country code ('EG' or 'SD') and local digits
 * for pre-filling Edit Member forms seamlessly.
 */
export function parsePhoneToCountryAndLocal(phone: string): {
  country: PhoneCountryCode;
  localDigits: string;
} {
  const digits = normalizePhoneDigits(phone || '');
  if (!digits) {
    return { country: 'EG', localDigits: '' };
  }
  if (digits.startsWith('249')) {
    return { country: 'SD', localDigits: digits.slice(3) };
  }
  if (digits.startsWith('00249')) {
    return { country: 'SD', localDigits: digits.slice(5) };
  }
  if (digits.startsWith('20') && digits.length >= 11) {
    return { country: 'EG', localDigits: digits.slice(2).replace(/^0/, '') };
  }
  if (digits.startsWith('0020')) {
    return { country: 'EG', localDigits: digits.slice(4).replace(/^0/, '') };
  }
  if (digits.startsWith('01')) {
    return { country: 'EG', localDigits: digits.slice(1) };
  }
  if (digits.length === 10 && digits.startsWith('09')) {
    return { country: 'SD', localDigits: digits.slice(1) };
  }
  if (digits.startsWith('0') && !digits.startsWith('00')) {
    return { country: 'EG', localDigits: digits.slice(1) };
  }
  if (digits.length === 9 && digits.startsWith('9')) {
    return { country: 'SD', localDigits: digits };
  }
  return { country: 'EG', localDigits: digits };
}

/**
 * Normalizes any Egyptian or Sudanese phone representation (010..., +2010..., 2010..., 09..., +2499...)
 * into a single canonical digit string for airtight duplicate-phone detection across the database.
 */
export function canonicalizePhoneForDuplicate(phone: string): string {
  const digits = normalizePhoneDigits(phone || '');
  if (!digits) return '';
  if (digits.startsWith('00249')) return `249${digits.slice(5).replace(/^0/, '')}`;
  if (digits.startsWith('249')) return `249${digits.slice(3).replace(/^0/, '')}`;
  if (digits.startsWith('0020')) return `20${digits.slice(4).replace(/^0/, '')}`;
  if (digits.startsWith('20') && digits.length >= 11) return `20${digits.slice(2).replace(/^0/, '')}`;
  if (digits.length === 11 && digits.startsWith('01')) return `20${digits.slice(1)}`;
  if (digits.length === 10 && digits.startsWith('1')) return `20${digits}`;
  if (digits.length === 10 && digits.startsWith('09')) return `249${digits.slice(1)}`;
  if (digits.length === 9 && digits.startsWith('9')) return `249${digits}`;
  return digits;
}

/**
 * Checks whether a candidate member's name or phone already exists in the Master Database.
 */
export function findDuplicateMember(
  members: Member[],
  fullName: string,
  phone: string,
  excludeMemberId?: string
): { duplicateType: 'name' | 'phone'; existingMember: Member } | null {
  const normName = normalizeArabic(fullName);
  const canonPhone = canonicalizePhoneForDuplicate(phone);

  for (const m of members) {
    if (excludeMemberId && m.id === excludeMemberId) continue;
    if (normName && normalizeArabic(m.fullName) === normName) {
      return { duplicateType: 'name', existingMember: m };
    }
    if (canonPhone && canonPhone.length >= 7) {
      const existingCanon = canonicalizePhoneForDuplicate(m.phone);
      if (existingCanon && existingCanon === canonPhone) {
        return { duplicateType: 'phone', existingMember: m };
      }
    }
  }
  return null;
}

export type NewMemberAddSource = 'database' | 'attendance';

export const NEW_MEMBER_WHATSAPP_RECIPIENTS = [
  { phone: '+249911382966', label: 'السودان (+249911382966)' },
] as const;

export interface NewMemberWhatsAppTarget {
  phone: string;
  label: string;
  url: string;
}

export interface NewMemberWhatsAppNotification {
  id: string;
  memberName: string;
  phone: string;
  birthDate: string;
  ageYears: number | null;
  gender: Gender;
  addedByName: string;
  addedByRole: 'admin' | 'servant';
  addedByGender: Gender;
  source: NewMemberAddSource;
  message: string;
  targets: NewMemberWhatsAppTarget[];
  /** Optional server-side auto-delivery diagnostics shown in fallback modal */
  telegramDelivered?: boolean;
  whatsappDelivered?: boolean;
  whatsappConfigured?: boolean;
  telegramError?: string;
  whatsappError?: string;
  welcomeSent?: boolean;
}

/**
 * Computes exact whole-year age from an ISO birth date (YYYY-MM-DD) relative to a reference date.
 * Returns null if birthDate is empty, malformed, in the future, or implausible (> 120 years).
 */
export function calculateMemberAge(
  birthDate: string,
  referenceDateYYYYMMDD: string = getCurrentEgyptDate()
): number | null {
  const cleanBirth = (birthDate || '').trim();
  const cleanRef = (referenceDateYYYYMMDD || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(cleanBirth) || !/^\d{4}-\d{2}-\d{2}$/.test(cleanRef)) {
    return null;
  }
  const [by, bm, bd] = cleanBirth.split('-').map(Number);
  const [ry, rm, rd] = cleanRef.split('-').map(Number);
  if (
    !Number.isFinite(by) ||
    !Number.isFinite(bm) ||
    !Number.isFinite(bd) ||
    by < 1900 ||
    bm < 1 ||
    bm > 12 ||
    bd < 1 ||
    bd > 31
  ) {
    return null;
  }
  let age = ry - by;
  if (rm < bm || (rm === bm && rd < bd)) {
    age -= 1;
  }
  if (age < 0 || age > 120) return null;
  return age;
}

export function buildNewMemberWhatsAppMessage(params: {
  memberName: string;
  phone: string;
  birthDate: string;
  ageYears: number | null;
  gender: Gender;
  addedByName: string;
  addedByRole: 'admin' | 'servant';
  addedByGender: Gender;
  source: NewMemberAddSource;
}): string {
  const {
    memberName,
    phone,
    birthDate,
    ageYears,
    gender,
    addedByName,
    addedByRole,
    addedByGender,
    source,
  } = params;

  const genderLabel = gender === 'male' ? 'ذكر (شباب)' : 'أنثى (شابات)';
  const ageText =
    ageYears !== null
      ? `${ageYears} سنة${birthDate ? ` (${birthDate})` : ''}`
      : birthDate
      ? birthDate
      : 'غير مسجل';
  const roleLabel =
    addedByRole === 'admin' ? 'مسؤول' : addedByGender === 'female' ? 'خادمة' : 'خادم';
  const sourceLabel = source === 'database' ? 'قاعدة البيانات' : 'تسجيل الحضور';

  return [
    '🆕 تم إضافة مخدوم جديد - أسرة القديس أغسطينوس',
    '━━━━━━━━━━━━━━',
    `👤 الاسم: ${memberName}`,
    `📞 رقم التليفون: ${phone || 'غير مسجل'}`,
    `🎂 العمر: ${ageText}`,
    `⚧ الجنس: ${genderLabel}`,
    `✍️ تمت الإضافة بواسطة: ${addedByName} (${roleLabel})`,
    `📍 مصدر الإضافة: ${sourceLabel}`,
  ].join('\n');
}

export function buildNewMemberWhatsAppNotification(params: {
  member: Pick<Member, 'id' | 'fullName' | 'phone' | 'birthDate' | 'gender'>;
  actor: Pick<UserAccount, 'fullName' | 'role' | 'gender'>;
  source: NewMemberAddSource;
  referenceDateYYYYMMDD?: string;
}): NewMemberWhatsAppNotification {
  const ageYears = calculateMemberAge(
    params.member.birthDate || '',
    params.referenceDateYYYYMMDD ?? getCurrentEgyptDate()
  );
  const message = buildNewMemberWhatsAppMessage({
    memberName: params.member.fullName,
    phone: params.member.phone,
    birthDate: params.member.birthDate || '',
    ageYears,
    gender: params.member.gender,
    addedByName: params.actor.fullName,
    addedByRole: params.actor.role,
    addedByGender: params.actor.gender,
    source: params.source,
  });

  return {
    id: `wa-new-${params.member.id}-${Date.now()}`,
    memberName: params.member.fullName,
    phone: params.member.phone,
    birthDate: params.member.birthDate || '',
    ageYears,
    gender: params.member.gender,
    addedByName: params.actor.fullName,
    addedByRole: params.actor.role,
    addedByGender: params.actor.gender,
    source: params.source,
    message,
    targets: NEW_MEMBER_WHATSAPP_RECIPIENTS.map((recipient) => ({
      phone: recipient.phone,
      label: recipient.label,
      url: buildWhatsAppUrl(recipient.phone, message),
    })),
  };
}

export const TELEGRAM_BOT_USERNAME = '@staugustinos_bot';
export const TELEGRAM_BOT_URL = 'https://t.me/staugustinos_bot';

/**
 * Evaluates a Google Apps Script `notify_new_member` response to verify whether
 * automatic server-side notification delivery (Telegram and/or WhatsApp) succeeded.
 */
export function evaluateAutoNotificationResponse(
  responseJson: unknown,
  expectedWhatsAppTargets: number = NEW_MEMBER_WHATSAPP_RECIPIENTS.length
): { delivered: boolean; channel: 'telegram' | 'whatsapp' | 'both' | 'none' } {
  if (!responseJson || typeof responseJson !== 'object') {
    return { delivered: false, channel: 'none' };
  }
  const obj = responseJson as Record<string, unknown>;
  if (obj.ok !== true || obj.autoSent !== true) {
    return { delivered: false, channel: 'none' };
  }
  const provider = String(obj.provider ?? '');
  const telegramSent = Number(obj.telegramSent ?? (provider === 'telegram' ? obj.sentCount ?? 0 : 0));
  const whatsappSent = Number(
    obj.whatsappSent ?? (provider !== 'telegram' ? obj.sentCount ?? 0 : 0)
  );
  const tgOk = Number.isFinite(telegramSent) && telegramSent >= 1;
  const waOk = Number.isFinite(whatsappSent) && whatsappSent >= expectedWhatsAppTargets;

  if (tgOk && waOk) return { delivered: true, channel: 'both' };
  if (tgOk) return { delivered: true, channel: 'telegram' };
  if (waOk) return { delivered: true, channel: 'whatsapp' };
  return { delivered: false, channel: 'none' };
}

export interface NotificationChannelDiagnostics {
  telegramDelivered: boolean;
  whatsappDelivered: boolean;
  telegramSent: number;
  whatsappSent: number;
  whatsappConfigured: boolean;
  telegramError: string;
  whatsappError: string;
  welcomeSent: boolean;
  persistedMember: boolean;
  lastUpdated: string;
}

/**
 * Detailed per-channel evaluator for `notify_new_member` responses so the UI
 * never silently hides a failed/unconfigured WhatsApp or Telegram notification.
 */
export function evaluateNotificationChannels(
  responseJson: unknown,
  expectedWhatsAppTargets: number = NEW_MEMBER_WHATSAPP_RECIPIENTS.length
): NotificationChannelDiagnostics {
  if (!responseJson || typeof responseJson !== 'object') {
    return {
      telegramDelivered: false,
      whatsappDelivered: false,
      telegramSent: 0,
      whatsappSent: 0,
      whatsappConfigured: false,
      telegramError: 'no_response',
      whatsappError: 'no_response',
      welcomeSent: false,
      persistedMember: false,
      lastUpdated: '',
    };
  }
  const obj = responseJson as Record<string, unknown>;
  const provider = String(obj.provider ?? '');
  const telegramSent = Number(
    obj.telegramSent ?? (provider === 'telegram' ? obj.sentCount ?? 0 : 0)
  );
  const whatsappSent = Number(
    obj.whatsappSent ??
      (provider !== 'telegram' && provider !== 'none' ? obj.sentCount ?? 0 : 0)
  );
  const errors = Array.isArray(obj.errors) ? obj.errors.map((e) => String(e)) : [];
  const telegramErrors = errors.filter((e) => e.startsWith('tg:') || e === 'missing_token' || e === 'no_subscribers');
  const whatsappErrors = errors.filter((e) => e.startsWith('wa:') || e.startsWith('greenapi:'));
  const whatsappConfigured =
    typeof obj.whatsappConfigured === 'boolean'
      ? obj.whatsappConfigured
      : whatsappSent > 0 || whatsappErrors.length > 0;

  return {
    telegramDelivered: obj.ok === true && Number.isFinite(telegramSent) && telegramSent >= 1,
    whatsappDelivered:
      obj.ok === true &&
      Number.isFinite(whatsappSent) &&
      whatsappSent >= expectedWhatsAppTargets,
    telegramSent: Number.isFinite(telegramSent) ? telegramSent : 0,
    whatsappSent: Number.isFinite(whatsappSent) ? whatsappSent : 0,
    whatsappConfigured,
    telegramError: telegramErrors.join(' | ') || (obj.ok === false ? String(obj.error || '') : ''),
    whatsappError: whatsappErrors.join(' | '),
    welcomeSent: Boolean(obj.welcomeSent),
    persistedMember: Boolean(obj.persistedMember),
    lastUpdated: obj.lastUpdated != null ? String(obj.lastUpdated).trim() : '',
  };
}

/**
 * Backward-compatible helper checking whether all expected targets received automatic delivery.
 */
export function isAutoWhatsAppDeliveredAll(
  responseJson: unknown,
  expectedTargets: number = NEW_MEMBER_WHATSAPP_RECIPIENTS.length
): boolean {
  return evaluateAutoNotificationResponse(responseJson, expectedTargets).delivered;
}

export type MemberDataIssueType =
  | 'duplicate_name'
  | 'incomplete_name'
  | 'missing_phone'
  | 'phone_short'
  | 'phone_long'
  | 'phone_invalid_format'
  | 'missing_birth_date'
  | 'invalid_birth_date';

export type MemberIssueFilterCategory =
  | 'all'
  | 'duplicate_name'
  | 'incomplete_name'
  | 'missing_phone'
  | 'invalid_phone'
  | 'missing_birth_date'
  | 'invalid_birth_date';

export interface MemberDataIssue {
  type: MemberDataIssueType;
  shortLabel: string;
  detail: string;
}

export interface MembersDataIssuesSummary {
  totalMembersWithIssues: number;
  duplicateNameCount: number;
  incompleteNameCount: number;
  missingPhoneCount: number;
  invalidPhoneCount: number;
  missingBirthDateCount: number;
  invalidBirthDateCount: number;
}

/**
 * Checks whether a member's issue list matches a chosen error filter category.
 */
export function matchesMemberIssueFilter(
  issues: MemberDataIssue[] | undefined,
  category: MemberIssueFilterCategory
): boolean {
  if (!issues || issues.length === 0) return false;
  if (category === 'all') return true;
  if (category === 'invalid_phone') {
    return issues.some(
      (i) =>
        i.type === 'phone_short' ||
        i.type === 'phone_long' ||
        i.type === 'phone_invalid_format'
    );
  }
  return issues.some((i) => i.type === category);
}

/**
 * Audits an existing member's name for tripartite completeness (at least 3 clear words).
 */
export function validateExistingMemberName(rawName: string): MemberDataIssue | null {
  const cleanName = String(rawName || '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleanName) {
    return {
      type: 'incomplete_name',
      shortLabel: 'بدون اسم',
      detail: 'لا يوجد اسم مسجل لهذا المخدوم',
    };
  }
  const parts = cleanName.split(' ').filter((w) => w.length > 0);
  if (parts.length < 3) {
    return {
      type: 'incomplete_name',
      shortLabel: 'الاسم غير ثلاثي',
      detail:
        parts.length === 1
          ? 'الاسم ناقص (اسم واحد فقط — يفضّل استكمال الاسم الثلاثي)'
          : 'الاسم ناقص (اسمان فقط — يفضّل استكمال الاسم الثلاثي)',
    };
  }
  if (parts.some((w) => w.replace(/[^\p{L}\p{N}]/gu, '').length < 2)) {
    return {
      type: 'incomplete_name',
      shortLabel: 'الاسم غير مكتمل',
      detail: 'أحد أجزاء الاسم مختصر أو غير مكتمل (يفضّل استكمال الاسم الثلاثي)',
    };
  }
  return null;
}

/**
 * Audits an existing member's stored birth date:
 * - Empty / dash -> flagged ('missing_birth_date').
 * - Malformed / future / implausible -> flagged ('invalid_birth_date').
 */
export function validateExistingMemberBirthDate(
  rawBirthDate: string,
  referenceDateYYYYMMDD: string = getCurrentEgyptDate()
): MemberDataIssue | null {
  const clean = String(rawBirthDate || '').trim();
  if (!clean || clean === '—' || clean === '-') {
    return {
      type: 'missing_birth_date',
      shortLabel: 'بدون تاريخ ميلاد',
      detail: 'لا يوجد تاريخ ميلاد مسجل لهذا المخدوم',
    };
  }
  const age = calculateMemberAge(clean, referenceDateYYYYMMDD);
  if (age === null) {
    return {
      type: 'invalid_birth_date',
      shortLabel: 'تاريخ ميلاد غير صحيح',
      detail: 'تاريخ الميلاد المسجل غير صحيح أو في المستقبل',
    };
  }
  return null;
}

/**
 * Audits an existing member's stored phone number against Sudan & Egypt formatting rules:
 * - Missing / empty phone -> flagged ('missing_phone').
 * - Sudan (+249 / 00249 / 249): must have EXACTLY 9 digits after the country code.
 * - Egypt international (+20 / 0020 / 20): must have EXACTLY 10 digits after the country code.
 * - Egypt local (starts with single '0'): must have EXACTLY 10 digits after the leading zero.
 * - Any other unrecognized format -> flagged ('phone_invalid_format').
 */
export function validateExistingMemberPhone(rawPhone: string): MemberDataIssue | null {
  const cleaned = String(rawPhone || '')
    .replace(/[\u200B-\u200F\u202A-\u202E\u2066-\u2069]/g, '')
    .trim()
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0));

  const digits = cleaned.replace(/\D/g, '');
  if (!digits || cleaned === '—' || cleaned === '-') {
    return {
      type: 'missing_phone',
      shortLabel: 'بدون رقم هاتف',
      detail: 'لا يوجد رقم هاتف مسجل لهذا المخدوم',
    };
  }

  // 1) Sudan country code (+249 / 00249 / 249) -> requires exactly 9 digits after country code
  let sudanLocal: string | null = null;
  if (cleaned.startsWith('+249')) {
    sudanLocal = digits.slice(3);
  } else if (digits.startsWith('00249')) {
    sudanLocal = digits.slice(5);
  } else if (digits.startsWith('249')) {
    sudanLocal = digits.slice(3);
  }

  if (sudanLocal !== null) {
    if (sudanLocal.length < 9) {
      const missing = 9 - sudanLocal.length;
      return {
        type: 'phone_short',
        shortLabel: 'رقم سوداني ناقص',
        detail: `رقم سوداني ناقص (${sudanLocal.length} من 9 أرقام بعد +249 — ينقصه ${missing})`,
      };
    }
    if (sudanLocal.length > 9) {
      const extra = sudanLocal.length - 9;
      return {
        type: 'phone_long',
        shortLabel: 'رقم سوداني زائد',
        detail: `رقم سوداني زائد (${sudanLocal.length} بدلاً من 9 أرقام بعد +249 — زائد ${extra})`,
      };
    }
    return null;
  }

  // 2) Egypt international (+20 / 0020 / 20) -> requires exactly 10 digits after country code
  let egyptIntlLocal: string | null = null;
  if (cleaned.startsWith('+20')) {
    egyptIntlLocal = digits.slice(2);
  } else if (digits.startsWith('0020')) {
    egyptIntlLocal = digits.slice(4);
  } else if (digits.startsWith('20')) {
    egyptIntlLocal = digits.slice(2);
  }

  if (egyptIntlLocal !== null) {
    if (egyptIntlLocal.length < 10) {
      const missing = 10 - egyptIntlLocal.length;
      return {
        type: 'phone_short',
        shortLabel: 'رقم مصري ناقص',
        detail: `رقم مصري ناقص (${egyptIntlLocal.length} من 10 أرقام بعد +20 — ينقصه ${missing})`,
      };
    }
    if (egyptIntlLocal.length > 10) {
      const extra = egyptIntlLocal.length - 10;
      return {
        type: 'phone_long',
        shortLabel: 'رقم مصري زائد',
        detail: `رقم مصري زائد (${egyptIntlLocal.length} بدلاً من 10 أرقام بعد +20 — زائد ${extra})`,
      };
    }
    return null;
  }

  // 3) Egypt local format starting with 0 (and not 00) -> requires exactly 10 digits after leading 0
  if (digits.startsWith('0') && !digits.startsWith('00')) {
    const afterZero = digits.slice(1);
    if (afterZero.length < 10) {
      const missing = 10 - afterZero.length;
      return {
        type: 'phone_short',
        shortLabel: 'رقم مصري ناقص',
        detail: `رقم مصري ناقص (${afterZero.length} من 10 أرقام بعد الصفر — ينقصه ${missing})`,
      };
    }
    if (afterZero.length > 10) {
      const extra = afterZero.length - 10;
      return {
        type: 'phone_long',
        shortLabel: 'رقم مصري زائد',
        detail: `رقم مصري زائد (${afterZero.length} بدلاً من 10 أرقام بعد الصفر — زائد ${extra})`,
      };
    }
    return null;
  }

  // 4) Unrecognized / incomplete format without leading 0 or country code
  return {
    type: 'phone_invalid_format',
    shortLabel: 'صيغة رقم غير صحيحة',
    detail: `رقم غير مطابق لصيغة مصر أو السودان (${digits.length} أرقام بدون 0 أو رمز الدولة)`,
  };
}

/**
 * Collects all single-member data issues (incomplete name, missing/invalid phone, missing/invalid birth date)
 * for previewing in MemberFormModal and summarizing after saving.
 */
export function collectMemberDataIssuesForDraft(
  draft: { fullName: string; phone: string; birthDate: string },
  referenceDateYYYYMMDD: string = getCurrentEgyptDate()
): MemberDataIssue[] {
  const issues: MemberDataIssue[] = [];
  if (draft.fullName.trim()) {
    const nameIssue = validateExistingMemberName(draft.fullName);
    if (nameIssue) issues.push(nameIssue);
  }
  const phoneIssue = validateExistingMemberPhone(draft.phone);
  if (phoneIssue) issues.push(phoneIssue);
  const birthIssue = validateExistingMemberBirthDate(draft.birthDate, referenceDateYYYYMMDD);
  if (birthIssue) issues.push(birthIssue);
  return issues;
}

/**
 * Audits the entire member database for:
 * 1) Duplicate normalized Arabic names across all members
 * 2) Incomplete (non-tripartite) names
 * 3) Missing phones or invalid/incomplete/excess Sudan (+249) & Egypt (+20 / 0...) phones
 * 4) Missing or invalid birth dates
 * Returns a Map from memberId -> non-empty array of issues.
 */
export function buildMembersDataIssuesMap(
  members: Member[],
  referenceDateYYYYMMDD: string = getCurrentEgyptDate()
): Map<string, MemberDataIssue[]> {
  const nameCounts = new Map<string, number>();
  for (let i = 0; i < members.length; i++) {
    const norm = normalizeArabic(members[i].fullName);
    if (!norm) continue;
    nameCounts.set(norm, (nameCounts.get(norm) ?? 0) + 1);
  }

  const map = new Map<string, MemberDataIssue[]>();
  for (let i = 0; i < members.length; i++) {
    const m = members[i];
    const issues: MemberDataIssue[] = [];

    const norm = normalizeArabic(m.fullName);
    const dupCount = norm ? nameCounts.get(norm) ?? 0 : 0;
    if (dupCount > 1) {
      issues.push({
        type: 'duplicate_name',
        shortLabel: 'اسم مكرر',
        detail: `الاسم مكرر في قاعدة البيانات (${dupCount} مرات)`,
      });
    }

    const nameIssue = validateExistingMemberName(m.fullName);
    if (nameIssue) {
      issues.push(nameIssue);
    }

    const phoneIssue = validateExistingMemberPhone(m.phone);
    if (phoneIssue) {
      issues.push(phoneIssue);
    }

    const birthIssue = validateExistingMemberBirthDate(m.birthDate, referenceDateYYYYMMDD);
    if (birthIssue) {
      issues.push(birthIssue);
    }

    if (issues.length > 0) {
      map.set(m.id, issues);
    }
  }
  return map;
}

/**
 * Summarizes issue counts for a given visible subset of members (e.g. a servant's gender scope).
 */
export function summarizeMembersDataIssues(
  members: Member[],
  issuesMap: Map<string, MemberDataIssue[]>
): MembersDataIssuesSummary {
  let totalMembersWithIssues = 0;
  let duplicateNameCount = 0;
  let incompleteNameCount = 0;
  let missingPhoneCount = 0;
  let invalidPhoneCount = 0;
  let missingBirthDateCount = 0;
  let invalidBirthDateCount = 0;

  for (let i = 0; i < members.length; i++) {
    const issues = issuesMap.get(members[i].id);
    if (!issues || issues.length === 0) continue;
    totalMembersWithIssues += 1;
    for (let j = 0; j < issues.length; j++) {
      const t = issues[j].type;
      if (t === 'duplicate_name') duplicateNameCount += 1;
      else if (t === 'incomplete_name') incompleteNameCount += 1;
      else if (t === 'missing_phone') missingPhoneCount += 1;
      else if (t === 'missing_birth_date') missingBirthDateCount += 1;
      else if (t === 'invalid_birth_date') invalidBirthDateCount += 1;
      else invalidPhoneCount += 1;
    }
  }

  return {
    totalMembersWithIssues,
    duplicateNameCount,
    incompleteNameCount,
    missingPhoneCount,
    invalidPhoneCount,
    missingBirthDateCount,
    invalidBirthDateCount,
  };
}







