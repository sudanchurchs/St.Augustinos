import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addMembersToSpecialAssignment,
  autoDistributeVisitation,
  buildAttendanceSummaryMap,
  buildCacheBustedCloudUrl,
  buildMembersDataIssuesMap,
  buildNewMemberWhatsAppMessage,
  buildNewMemberWhatsAppNotification,
  buildOrderedAttendanceForDate,
  buildPingCloudUrl,
  buildPinnedServantByMemberMap,
  calculateMemberAge,
  canonicalizePhoneForDuplicate,
  canUserTakeCrossGenderAttendance,
  collectMemberDataIssuesForDraft,
  computeAbsenceBucketCounts,
  computeAdaptivePollDelayMs,
  computeEffectiveAbsenceDays,
  computeTodayAttendanceStats,
  convertAbsenceDurationToDays,
  convertSpecialDurationToDays,
  countActiveServantPermissions,
  countSkippedHolidaysBetween,
  DEFAULT_CLOUD_WEB_APP_URL,
  doesMemberMatchSector,
  doesSpecialAssignmentBelongToUser,
  evaluateAutoNotificationResponse,
  evaluateNotificationChannels,
  mergeAttendanceForSync,
  mergeMembersForSync,
  NEW_MEMBER_WHATSAPP_RECIPIENTS,
  TELEGRAM_BOT_URL,
  extractCloudPayload,
  extractCloudPingLastUpdated,
  filterMembersByAbsenceDuration,
  filterMembersByExactAbsenceBucket,
  filterManualSelectableMembers,
  filterServantsForCombobox,
  findDatabaseSheetName,
  findDuplicateMember,
  formatMemberPhoneForSave,
  formatSpecialDurationLabel,
  formatSpecialSectorLabel,
  formatTimeWithSecondsFromUTC,
  getAllowedTabsForUser,
  getApprovedUsers,
  getAttendanceCollectionSignature,
  getAttendanceVisibleMembersForUser,
  getBirthdaysBreakdownUTC,
  getCloudSnapshotSignature,
  getMembersCollectionSignature,
  getMemberAttendanceStatusBadge,
  getRandomEligiblePoolStats,
  getUsersCollectionSignature,
  getCurrentEgyptDate,
  getCurrentEgyptTime,
  getCurrentUTCDate,
  getDaysSinceLastAttendance,
  getExactAbsenceDayRange,
  getLatestAttendanceDate,
  getPendingServantRegistrations,
  prioritizeUserSpecialAssignments,
  getTrueUTCDate,
  getUpcomingBirthdays,
  getVisibleMembersForUser,
  groupAttendanceDatesHierarchy,
  isAutoWhatsAppDeliveredAll,
  isSpecialMemberPinned,
  matchesArabicSearch,
  matchesMemberIssueFilter,
  matchesMemberSearch,
  normalizeArabic,
  normalizeHolidayDateSet,
  normalizeHolidayDatesList,
  normalizePasswordForCompare,
  parseAttendanceHtmlDocument,
  parseAttendanceSheetMatrix,
  parseImportedMemberRows,
  parsePhoneToCountryAndLocal,
  parseSheetMatrixToMembers,
  removeMemberFromSpecialAssignment,
  removeMembersFromOtherAssignments,
  resetSpecialAssignmentsForNewCycle,
  resetVisitationCycle,
  resolveInitialCloudSyncConfig,
  selectMembersForSpecialAssignment,
  shouldApplyRemoteCloudSnapshot,
  shouldFetchFullCloudSnapshot,
  sortMembersAlphabetically,
  sortMembersUnvisitedFirst,
  summarizeMembersDataIssues,
  toggleMemberAttendance,
  toggleMemberPinnedInSpecialAssignment,
  toggleUserAdminRoleWithPermissions,
  transferMemberBetweenSpecialAssignments,
  validateCountryPhone,
  validateExistingMemberBirthDate,
  validateExistingMemberName,
  validateExistingMemberPhone,
  validateMemberBirthDate,
  validateMemberGender,
  validateTripartiteName,
} from './augustineLogic';
import type {
  AttendanceRecord,
  Member,
  SpecialVisitationAssignment,
  UserAccount,
  VisitationAssignment,
} from '../types/app';

const users: UserAccount[] = [
  { id: 'a1', fullName: 'مسؤول الأسرة الرئيسي', password: '1234', role: 'admin', gender: 'male', canTakeAttendance: true, canDoVisitation: true },
  { id: 'm1', fullName: 'أبانوب جرجس', password: '1234', role: 'servant', gender: 'male', canTakeAttendance: true, canDoVisitation: true },
  { id: 'm2', fullName: 'كيرلس مجدي', password: '1234', role: 'servant', gender: 'male', canTakeAttendance: true, canDoVisitation: false },
  { id: 'f1', fullName: 'مريم هاني', password: '1234', role: 'servant', gender: 'female', canTakeAttendance: false, canDoVisitation: true },
];

const members: Member[] = [
  { id: '1', fullName: 'أحمد إبراهيم', phone: '0120001', birthDate: '2000-11-30', gender: 'male', isVisited: false },
  { id: '2', fullName: 'مينا شنودة', phone: '0120002', birthDate: '2001-05-10', gender: 'male', isVisited: true },
  { id: '3', fullName: 'مارينا صبحي', phone: '0100003', birthDate: '2000-11-28', gender: 'female', isVisited: false },
  { id: '4', fullName: 'مونيكا فايز', phone: '0100004', birthDate: '2002-01-15', gender: 'female', isVisited: false },
];

test('Arabic normalization matches hamza, taa marbuta, and alef maqsura seamlessly', () => {
  assert.equal(normalizeArabic('أحمد إبراهيم'), normalizeArabic('احمد ابراهيم'));
  assert.equal(normalizeArabic('فاطمة'), normalizeArabic('فاطمه'));
  assert.equal(normalizeArabic('مصطفى'), normalizeArabic('مصطفي'));
  assert.equal(matchesArabicSearch('أبانوب جرجس', 'ابانوب'), true);
});

test('Real-time member search matches Arabic names and phone numbers including Arabic-Indic digits', () => {
  assert.equal(matchesMemberSearch(members[0], 'احمد'), true);
  assert.equal(matchesMemberSearch(members[0], '0120001'), true);
  assert.equal(matchesMemberSearch(members[0], '٠١٢٠٠٠١'), true);
  assert.equal(matchesMemberSearch(members[0], '0100003'), false);
});

test('Strict gender isolation prevents servants from ever seeing opposite gender members', () => {
  const maleVisible = getVisibleMembersForUser(members, users[1]);
  assert.equal(maleVisible.every((m) => m.gender === 'male'), true);
  assert.equal(maleVisible.length, 2);

  const femaleVisible = getVisibleMembersForUser(members, users[3]);
  assert.equal(femaleVisible.every((m) => m.gender === 'female'), true);
  assert.equal(femaleVisible.length, 2);

  const adminAll = getVisibleMembersForUser(members, users[0], 'all');
  assert.equal(adminAll.length, 4);
});

test('Strict granular permission-based tab visibility decouples every dashboard independently and hides unauthorized tabs', () => {
  const attendanceOnlyTabs = getAllowedTabsForUser(users[2]);
  assert.deepEqual(attendanceOnlyTabs, ['attendance']);

  const visitationOnlyTabs = getAllowedTabsForUser(users[3]);
  assert.deepEqual(visitationOnlyTabs, ['visitation']);
  assert.equal(visitationOnlyTabs.includes('attendance'), false);
  assert.equal(visitationOnlyTabs.includes('today_attendance'), false);
  assert.equal(visitationOnlyTabs.includes('absence_tracking'), false);

  const noPermissionServant: UserAccount = {
    ...users[2],
    canTakeAttendance: false,
    canDoVisitation: false,
  };
  assert.deepEqual(getAllowedTabsForUser(noPermissionServant), []);

  const customGrantServant: UserAccount = {
    ...noPermissionServant,
    canViewTodayAttendance: true,
    canViewAbsenceTracking: true,
    canViewBirthdays: true,
    canViewAttendanceByDate: true,
    canViewAttendanceArchive: true,
    canViewMasterDatabase: true,
  };
  assert.deepEqual(getAllowedTabsForUser(customGrantServant), [
    'today_attendance',
    'absence_tracking',
    'birthdays',
    'attendance_by_date',
    'attendance_archive',
    'master_database',
  ]);

  const adminTabs = getAllowedTabsForUser(users[0]);
  assert.ok(adminTabs.includes('admin_analytics'));
  assert.ok(adminTabs.includes('birthdays'));
  assert.ok(adminTabs.includes('absence_tracking'));
  assert.ok(adminTabs.includes('servants_manager'));
  assert.ok(adminTabs.includes('master_database'));
});

test('Smart auto-distribution enforces strict anti-repetition and gender matching', () => {
  const existing: VisitationAssignment[] = [
    {
      id: 'ex-1',
      memberId: '3',
      servantId: 'f1',
      servantName: 'مريم هاني',
      gender: 'female',
      periodType: 'open',
      assignedAtUTC: '2026-11-27T10:00:00Z',
      completed: false,
    },
  ];

  // Male sector: member 2 is already visited (MUST be skipped!), only member 1 is eligible, and only m1 has canDoVisitation
  const maleDist = autoDistributeVisitation({
    members,
    users,
    existingAssignments: existing,
    targetGender: 'male',
    countPerServant: 5,
    periodType: 'fixed',
    startDate: '2026-11-28',
    endDate: '2026-12-05',
    randomFn: () => 0.5,
  });
  assert.equal(maleDist.assignedCount, 1);
  assert.equal(maleDist.newAssignments[0].memberId, '1');
  assert.equal(maleDist.newAssignments[0].servantId, 'm1');

  // Female sector: member 3 is already actively assigned (MUST be skipped!), so only member 4 is assigned
  const femaleDist = autoDistributeVisitation({
    members,
    users,
    existingAssignments: existing,
    targetGender: 'female',
    countPerServant: 5,
    periodType: 'open',
    randomFn: () => 0.5,
  });
  assert.equal(femaleDist.assignedCount, 1);
  assert.equal(femaleDist.newAssignments[0].memberId, '4');
  assert.equal(femaleDist.newAssignments[0].servantId, 'f1');

  // Reset cycle makes member 2 eligible again
  const reset = resetVisitationCycle(members);
  assert.equal(reset.every((m) => m.isVisited === false), true);
});

test('Attendance toggle, absence days, birthdays, and Excel/CSV parser ignore Responsible Servant column', () => {
  const recs: AttendanceRecord[] = [];
  const step1 = toggleMemberAttendance(recs, '1', '2026-11-10', users[1], () => 'att-1');
  assert.equal(step1.added, true);
  assert.equal(getDaysSinceLastAttendance('1', step1.nextRecords, '2026-11-28'), 18);

  const step2 = toggleMemberAttendance(step1.nextRecords, '1', '2026-11-10', users[1]);
  assert.equal(step2.added, false);
  assert.equal(step2.nextRecords.length, 0);

  const bdays = getUpcomingBirthdays(members, 10, '2026-11-28');
  assert.equal(bdays.length, 2);
  assert.equal(bdays[0].member.id, '3');
  assert.equal(bdays[0].isToday, true);

  assert.equal(
    findDatabaseSheetName(['ملخص', 'قاعدة\u00A0البيانات', 'الحضور']),
    'قاعدة\u00A0البيانات'
  );

  const imported = parseImportedMemberRows([
    {
      'اسم الخادم المسؤول': 'خادم يجب تجاهله',
      'الاسم': 'مارك مجدي',
      'رقم التليفون': '1299998888',
      'تاريخ الميلاد': '15/04/2001',
      'النوع': 'ذكر',
    },
    {
      'الخادم المسؤول': 'خادمة يجب تجاهلها',
      'الاسم': 'ناردين سامي',
      'رقم التليفون': '01088887777',
      'تاريخ الميلاد': 37449,
      'النوع': 'أنثى',
    },
  ]);
  assert.equal(imported.length, 2);
  assert.equal(imported[0].fullName, 'مارك مجدي');
  assert.equal(imported[0].phone, '01299998888');
  assert.equal(imported[0].birthDate, '2001-04-15');
  assert.equal(imported[0].gender, 'male');
  assert.equal(imported[0].responsibleServantId, undefined);
  assert.equal(imported[1].fullName, 'ناردين سامي');
  assert.equal(imported[1].gender, 'female');
  assert.equal(imported[1].birthDate, '2002-07-12');
});

test('Matrix parser skips banner/summary rows above header row, cleans scientific phones, and handles blank genders', () => {
  const matrix: unknown[][] = [
    ['قاعدة بيانات شباب القديس أغسطينوس (الأساسية)', '', '', '', '', ''],
    ['', '', '', '', '', ''],
    ['العدد الكلي للأشخاص', 262, '', '', '', ''],
    ['م', 'الاسم', 'رقم التليفون', 'تاريخ الميلاد', 'النوع', 'الخادم المسؤول'],
    [1, 'انجي امير وصفي', '1555866031', '', 'أنثى', 'خادم يتم تجاهله'],
    [2, 'بريسكلا بشري', '2.49923E+11', '', 'أنثى', ''],
    [3, 'مارينا نشات', '01559448438', '', '', ''],
    [4, 'كيرلس باخوم', '', '', '', ''],
    [61, '', '', '', '', ''],
  ];
  const parsed = parseSheetMatrixToMembers(matrix);
  assert.equal(parsed.length, 4);
  assert.equal(parsed[0].phone, '01555866031');
  assert.equal(parsed[0].gender, 'female');
  assert.equal(parsed[1].phone, '+249923000000');
  assert.equal(parsed[2].gender, 'female');
  assert.equal(parsed[3].gender, 'male');
  assert.equal(parsed[3].phone, '—');
});

test('Attendance sheet matrix parser extracts ✔ marks under column dates and groups by Year/Month/Day', () => {
  const matrix: unknown[][] = [
    ['سجل حضور شهر أكتوبر 2026', '', '', '', ''],
    ['م', 'الاسم', '2026-10-13', '20/10/2026', '27'],
    [1, 'ابادير امجد', '✔', '', '✓'],
    [2, 'اردينا حداد', '', '✅', '✔'],
    ['الإجمالي', '', 1, 1, 2],
  ];
  const parsed = parseAttendanceSheetMatrix(matrix, 'أكتوبر 2026');
  assert.deepEqual(parsed.datesFound, ['2026-10-13', '2026-10-20', '2026-10-27']);
  assert.equal(parsed.hits.length, 4);
  assert.deepEqual(parsed.hits[0], { memberName: 'ابادير امجد', dateUTC: '2026-10-13' });
  assert.deepEqual(parsed.hits[1], { memberName: 'ابادير امجد', dateUTC: '2026-10-27' });
  assert.deepEqual(parsed.hits[2], { memberName: 'اردينا حداد', dateUTC: '2026-10-20' });

  const hierarchy = groupAttendanceDatesHierarchy([
    { id: '1', memberId: 'm1', dateUTC: '2026-10-13', timestampUTC: '2026-10-13T17:00:00Z', recordedById: 'a1', recordedByName: 'admin' },
    { id: '2', memberId: 'm2', dateUTC: '2026-10-13', timestampUTC: '2026-10-13T17:00:00Z', recordedById: 'a1', recordedByName: 'admin' },
    { id: '3', memberId: 'm1', dateUTC: '2026-11-03', timestampUTC: '2026-11-03T17:00:00Z', recordedById: 'a1', recordedByName: 'admin' },
  ]);
  assert.equal(hierarchy.length, 1);
  assert.equal(hierarchy[0].year, '2026');
  assert.equal(hierarchy[0].months.length, 2);
  assert.equal(hierarchy[0].months[0].monthLabel, 'أكتوبر 2026');
  assert.equal(hierarchy[0].months[0].totalCheckins, 2);
  assert.equal(hierarchy[0].months[1].monthLabel, 'نوفمبر 2026');
});

test('Live today KPI stats and absentee duration presets compute accurately', () => {
  const recs: AttendanceRecord[] = [
    { id: 'r1', memberId: '1', dateUTC: '2026-11-28', timestampUTC: '2026-11-28T10:00:00Z', recordedById: 'a1', recordedByName: 'admin' },
    { id: 'r2', memberId: '2', dateUTC: '2026-11-10', timestampUTC: '2026-11-10T10:00:00Z', recordedById: 'a1', recordedByName: 'admin' }, // 18 days absent
    { id: 'r3', memberId: '3', dateUTC: '2026-10-20', timestampUTC: '2026-10-20T10:00:00Z', recordedById: 'a1', recordedByName: 'admin' }, // 39 days absent
    // member 4 has never attended
  ];

  const stats = computeTodayAttendanceStats(members, recs, '2026-11-28');
  assert.equal(stats.total, 4);
  assert.equal(stats.totalPresent, 1);
  assert.equal(stats.attendanceRate, 25);
  assert.equal(stats.maleCount, 2);
  assert.equal(stats.presentMaleCount, 1);
  assert.equal(stats.maleRate, 50);
  assert.equal(stats.femaleCount, 2);
  assert.equal(stats.presentFemaleCount, 0);
  assert.equal(stats.femaleRate, 0);

  // Legacy threshold helper excludes never-attended member 4
  const twoWeeksMin = filterMembersByAbsenceDuration(members, recs, 14, '2026-11-28');
  assert.deepEqual(twoWeeksMin.map((x) => x.member.id), ['3', '2']);
  assert.equal(twoWeeksMin[0].daysAbsent, 39);
  assert.equal(twoWeeksMin[0].weeksAbsent, 5);

  const oneMonthMin = filterMembersByAbsenceDuration(members, recs, 30, '2026-11-28');
  assert.deepEqual(oneMonthMin.map((x) => x.member.id), ['3']);
});

test('Exact mutually-exclusive absence buckets follow 3.11 -> 17.11 (2w) -> 24.11 (3w) -> 1.12 (1m) and isolate never-attended members', () => {
  const recs: AttendanceRecord[] = [
    // Member 1 attended on 2026-11-03
    { id: 'r1', memberId: '1', dateUTC: '2026-11-03', timestampUTC: '2026-11-03T17:00:00Z', recordedById: 'a1', recordedByName: 'admin' },
    // Member 2 attended on 2026-11-10
    { id: 'r2', memberId: '2', dateUTC: '2026-11-10', timestampUTC: '2026-11-10T17:00:00Z', recordedById: 'a1', recordedByName: 'admin' },
    // Member 3 attended on 2026-10-06
    { id: 'r3', memberId: '3', dateUTC: '2026-10-06', timestampUTC: '2026-10-06T17:00:00Z', recordedById: 'a1', recordedByName: 'admin' },
    // Member 4 has NEVER attended
  ];

  // On 2026-11-17: Member 1 missed 10.11 & 17.11 (14 days) -> ONLY in '2w'
  assert.deepEqual(
    filterMembersByExactAbsenceBucket(members, recs, { mode: '2w' }, '2026-11-17').map((r) => r.member.id),
    ['1']
  );
  assert.deepEqual(
    filterMembersByExactAbsenceBucket(members, recs, { mode: '3w' }, '2026-11-17').map((r) => r.member.id),
    []
  );
  // Member 2 missed only 17.11 (7 days) -> ONLY in '1w'
  assert.deepEqual(
    filterMembersByExactAbsenceBucket(members, recs, { mode: '1w' }, '2026-11-17').map((r) => r.member.id),
    ['2']
  );

  // On 2026-11-24: Member 1 also missed 24.11 (21 days) -> ONLY in '3w', NOT in '2w' or '1m'
  assert.deepEqual(
    filterMembersByExactAbsenceBucket(members, recs, { mode: '2w' }, '2026-11-24').map((r) => r.member.id),
    ['2']
  );
  assert.deepEqual(
    filterMembersByExactAbsenceBucket(members, recs, { mode: '3w' }, '2026-11-24').map((r) => r.member.id),
    ['1']
  );
  assert.deepEqual(
    filterMembersByExactAbsenceBucket(members, recs, { mode: '1m' }, '2026-11-24').map((r) => r.member.id),
    ['3']
  );

  // On 2026-12-01: Member 1 also missed 1.12 (28 days) -> ONLY in '1m', NOT in '2w' or '3w'
  assert.deepEqual(
    filterMembersByExactAbsenceBucket(members, recs, { mode: '2w' }, '2026-12-01').map((r) => r.member.id),
    []
  );
  assert.deepEqual(
    filterMembersByExactAbsenceBucket(members, recs, { mode: '3w' }, '2026-12-01').map((r) => r.member.id),
    ['2']
  );
  assert.deepEqual(
    filterMembersByExactAbsenceBucket(members, recs, { mode: '1m' }, '2026-12-01').map((r) => r.member.id),
    ['1']
  );
  // Member 3 on 2026-12-01 is 56 days -> ONLY in '2m'
  assert.deepEqual(
    filterMembersByExactAbsenceBucket(members, recs, { mode: '2m' }, '2026-12-01').map((r) => r.member.id),
    ['3']
  );

  // Member 4 (never attended) NEVER appears in any duration filter and ONLY appears in 'never_attended'
  assert.deepEqual(
    filterMembersByExactAbsenceBucket(members, recs, { mode: 'never_attended' }, '2026-12-01').map((r) => r.member.id),
    ['4']
  );
  assert.deepEqual(
    filterMembersByExactAbsenceBucket(members, recs, { mode: 'custom', amount: 1, unit: 'month' }, '2026-12-01').map((r) => r.member.id),
    ['1']
  );
  assert.deepEqual(getExactAbsenceDayRange(2, 'week'), { minDays: 14, maxDaysExclusive: 21 });
  assert.deepEqual(getExactAbsenceDayRange(1, 'month'), { minDays: 28, maxDaysExclusive: 56 });
  assert.deepEqual(getExactAbsenceDayRange(10, 'day'), { minDays: 10, maxDaysExclusive: 11 });
});

test('Absence duration unit converter and special assignment selection work accurately', () => {
  assert.equal(convertAbsenceDurationToDays(5, 'day'), 5);
  assert.equal(convertAbsenceDurationToDays(2, 'week'), 14);
  assert.equal(convertAbsenceDurationToDays(1, 'month'), 30);
  assert.equal(convertAbsenceDurationToDays(1, 'year'), 365);

  const selectedFemales = selectMembersForSpecialAssignment({
    members,
    existingSpecialAssignments: [],
    gender: 'female',
    count: 2,
    randomFn: () => 0.5,
  });
  assert.equal(selectedFemales.length, 2);
  assert.equal(selectedFemales.every((m) => m.gender === 'female'), true);

  // Male sector only has 1 unvisited male (member 1; member 2 is already visited)
  const selectedMales = selectMembersForSpecialAssignment({
    members,
    existingSpecialAssignments: [],
    gender: 'male',
    count: 5,
    randomFn: () => 0.5,
  });
  assert.equal(selectedMales.length, 1);
  assert.equal(selectedMales[0].id, '1');
});

test('sortMembersUnvisitedFirst places unvisited members at top and visited members at bottom', () => {
  const mixed = [
    { id: 'v1', fullName: 'أبانوب ثابت', isVisited: true },
    { id: 'u1', fullName: 'مينا جرجس', isVisited: false },
    { id: 'v2', fullName: 'باسم عادل', isVisited: true },
    { id: 'u2', fullName: 'جرجس سامي', isVisited: false },
  ];
  const sorted = sortMembersUnvisitedFirst(mixed);
  assert.deepEqual(
    sorted.map((m) => m.id),
    ['u2', 'u1', 'v1', 'v2']
  );
  assert.equal(sorted[0].isVisited, false);
  assert.equal(sorted[1].isVisited, false);
  assert.equal(sorted[2].isVisited, true);
  assert.equal(sorted[3].isVisited, true);
});

test('Egypt timezone (Africa/Cairo) rolls over to 2026-11-29 accurately at 22:00:00Z and formats seconds', () => {
  // 2026-11-28 21:59:59 UTC = 2026-11-28 23:59:59 Cairo
  assert.equal(getCurrentEgyptDate(new Date('2026-11-28T21:59:59Z')), '2026-11-28');
  // 2026-11-28 22:00:00 UTC = 2026-11-29 00:00:00 Cairo (midnight rollover!)
  assert.equal(getCurrentEgyptDate(new Date('2026-11-28T22:00:00Z')), '2026-11-29');
  assert.equal(getCurrentUTCDate(new Date('2026-11-28T22:06:56Z')), '2026-11-29');

  const timeStr = getCurrentEgyptTime(new Date('2026-11-28T22:06:56Z'));
  assert.match(timeStr, /12:06:56/);
});

test('Google Sheets cloud sync config defaults to live Apps Script URL with autoSync and safely parses responses', () => {
  assert.ok(DEFAULT_CLOUD_WEB_APP_URL.startsWith('https://script.google.com/macros/s/'));
  assert.ok(DEFAULT_CLOUD_WEB_APP_URL.endsWith('/exec'));

  // Fresh device or browser with previously empty URL upgrades automatically
  const fresh = resolveInitialCloudSyncConfig(null);
  assert.equal(fresh.webAppUrl, DEFAULT_CLOUD_WEB_APP_URL);
  assert.equal(fresh.autoSync, true);

  const previouslyEmpty = resolveInitialCloudSyncConfig({ webAppUrl: '   ', autoSync: false });
  assert.equal(previouslyEmpty.webAppUrl, DEFAULT_CLOUD_WEB_APP_URL);
  assert.equal(previouslyEmpty.autoSync, true);

  // Explicit custom URL is preserved
  const custom = resolveInitialCloudSyncConfig({
    webAppUrl: 'https://script.google.com/macros/s/custom/exec',
    autoSync: false,
  });
  assert.equal(custom.webAppUrl, 'https://script.google.com/macros/s/custom/exec');
  assert.equal(custom.autoSync, false);

  // Empty brand-new Google Sheet returns null (signals safe initial seed)
  assert.equal(extractCloudPayload({ ok: true, data: null }), null);
  // Populated Google Sheet returns snapshot object
  const snap = extractCloudPayload({ ok: true, data: { members: [{ id: '1' }] } });
  assert.deepEqual(snap, { members: [{ id: '1' }] });
  // Script error throws clearly
  assert.throws(() => extractCloudPayload({ ok: false, error: 'Permission denied' }), /Permission denied/);
});

test('HTML attendance parser extracts only ✔ rows with exact column header dates and detects Excel frameset wrappers', () => {
  const framesetHtml = `<html><head><xml><x:ExcelWorkbook><x:ExcelWorksheets>
    <x:ExcelWorksheet><x:Name>أكتوبر 2026</x:Name><x:WorksheetSource HRef="سجل%20الحضور_files/sheet002.htm"/></x:ExcelWorksheet>
    <x:ExcelWorksheet><x:Name>نوفمبر 2026</x:Name><x:WorksheetSource HRef="سجل%20الحضور_files/sheet003.htm"/></x:ExcelWorksheet>
  </x:ExcelWorksheets></x:ExcelWorkbook></xml></head><frameset><frame src="sheet002.htm"></frameset></html>`;
  const framesetRes = parseAttendanceHtmlDocument(framesetHtml, 'سجل الحضور.htm');
  assert.equal(framesetRes.isFramesetShell, true);
  assert.equal(framesetRes.hits.length, 0);
  assert.deepEqual(framesetRes.referencedSheets, [
    'sheet002.htm (أكتوبر 2026)',
    'sheet003.htm (نوفمبر 2026)',
  ]);

  const sheetHtml = `<html><head><title>أكتوبر 2026</title></head><body>
    <table>
      <tr><td>م</td><td>الاسم</td><td>13.10.2026</td><td>٢٠/١٠/٢٠٢٦</td><td>27 أكتوبر 2026</td></tr>
      <tr><td>1</td><td>أحمد إبراهيم</td><td>&#10004;</td><td></td><td></td></tr>
      <tr><td>2</td><td>مينا شنودة</td><td>✔</td><td>✔</td><td></td></tr>
      <tr><td>3</td><td>مارينا صبحي</td><td></td><td><span style="font-family:Wingdings">ü</span></td><td>✔</td></tr>
      <tr><td>4</td><td>مونيكا فايز</td><td></td><td></td><td></td></tr>
    </table>
  </body></html>`;
  const parsed = parseAttendanceHtmlDocument(sheetHtml, 'sheet002.htm');
  assert.equal(parsed.isFramesetShell, false);
  assert.deepEqual(parsed.datesFound, ['2026-10-13', '2026-10-20', '2026-10-27']);
  assert.deepEqual(parsed.hits, [
    { memberName: 'أحمد إبراهيم', dateUTC: '2026-10-13' },
    { memberName: 'مينا شنودة', dateUTC: '2026-10-13' },
    { memberName: 'مينا شنودة', dateUTC: '2026-10-20' },
    { memberName: 'مارينا صبحي', dateUTC: '2026-10-20' },
    { memberName: 'مارينا صبحي', dateUTC: '2026-10-27' },
  ]);
});

test('Session-anchored absence buckets: first day 13.10 -> missed 20.10 = 1w only -> missed 20.10 & 27.10 = 2w only -> zero records = never_attended only', () => {
  // After 20.10.2026 meeting: Member 1 attended 13.10 only, Member 2 attended 20.10, Member 4 never attended
  const recsAfterOct20: AttendanceRecord[] = [
    { id: 'a1', memberId: '1', dateUTC: '2026-10-13', timestampUTC: '2026-10-13T17:00:00Z', recordedById: 'a1', recordedByName: 'admin' },
    { id: 'a2', memberId: '2', dateUTC: '2026-10-20', timestampUTC: '2026-10-20T17:00:00Z', recordedById: 'a1', recordedByName: 'admin' },
  ];
  const refOct20 = getLatestAttendanceDate(recsAfterOct20)!;
  assert.equal(refOct20, '2026-10-20');
  assert.deepEqual(
    filterMembersByExactAbsenceBucket(members, recsAfterOct20, { mode: '1w' }, refOct20).map((r) => r.member.id),
    ['1']
  );
  assert.deepEqual(
    filterMembersByExactAbsenceBucket(members, recsAfterOct20, { mode: '2w' }, refOct20).map((r) => r.member.id),
    []
  );
  assert.deepEqual(
    filterMembersByExactAbsenceBucket(members, recsAfterOct20, { mode: 'never_attended' }, refOct20).map((r) => r.member.id),
    ['3', '4']
  );

  // After 27.10.2026 meeting: Member 1 missed BOTH 20.10 & 27.10 -> moves to 2w ONLY; Member 2 missed 27.10 -> 1w ONLY; Member 3 attended 27.10 -> not absent!
  const recsAfterOct27: AttendanceRecord[] = [
    ...recsAfterOct20,
    { id: 'a3', memberId: '3', dateUTC: '2026-10-27', timestampUTC: '2026-10-27T17:00:00Z', recordedById: 'a1', recordedByName: 'admin' },
  ];
  const refOct27 = getLatestAttendanceDate(recsAfterOct27)!;
  assert.equal(refOct27, '2026-10-27');
  assert.deepEqual(
    filterMembersByExactAbsenceBucket(members, recsAfterOct27, { mode: '1w' }, refOct27).map((r) => r.member.id),
    ['2']
  );
  assert.deepEqual(
    filterMembersByExactAbsenceBucket(members, recsAfterOct27, { mode: '2w' }, refOct27).map((r) => r.member.id),
    ['1']
  );
  assert.deepEqual(
    filterMembersByExactAbsenceBucket(members, recsAfterOct27, { mode: 'never_attended' }, refOct27).map((r) => r.member.id),
    ['4']
  );
});

test('sortMembersAlphabetically places newly added members in strict Arabic alphabetical order rather than top', () => {
  const unsorted = [
    { id: 'new-1', fullName: 'يوسف زكريا' },
    { id: 'm-1', fullName: 'أبانوب مجدي' },
    { id: 'm-2', fullName: 'باسم عادل' },
    { id: 'm-3', fullName: 'تامر فوزي' },
    { id: 'new-2', fullName: 'إبراهيم سامي' },
  ];
  const sorted = sortMembersAlphabetically(unsorted);
  assert.deepEqual(
    sorted.map((m) => m.fullName),
    ['أبانوب مجدي', 'إبراهيم سامي', 'باسم عادل', 'تامر فوزي', 'يوسف زكريا']
  );
});

test('normalizePasswordForCompare trims whitespace and converts Arabic-Indic digits', () => {
  assert.equal(normalizePasswordForCompare('  ١٢٣٤  '), '1234');
  assert.equal(normalizePasswordForCompare('pass ٢٠٢٦'), 'pass 2026');
  assert.equal(normalizePasswordForCompare('۰۹۸۷'), '0987');
});

test('Pending servant registrations are isolated from approved users and combobox filtering works with Arabic search', () => {
  const mixedUsers: UserAccount[] = [
    ...users,
    {
      id: 'p1',
      fullName: 'مايكل نادر',
      phone: '01234567890',
      password: '9999',
      role: 'servant',
      gender: 'male',
      canTakeAttendance: false,
      canDoVisitation: false,
      approvalStatus: 'pending',
    },
    {
      id: 'ap1',
      fullName: 'بيتر ماهر',
      phone: '01234567891',
      password: '8888',
      role: 'servant',
      gender: 'male',
      canTakeAttendance: false,
      canDoVisitation: false,
      approvalStatus: 'approved',
    },
  ];

  const pending = getPendingServantRegistrations(mixedUsers);
  assert.deepEqual(pending.map((u) => u.id), ['p1']);

  const approved = getApprovedUsers(mixedUsers);
  assert.equal(approved.some((u) => u.id === 'p1'), false);
  assert.equal(approved.some((u) => u.id === 'ap1'), true);

  // Newly approved servant with zero permissions has NO tabs
  const approvedZeroPerm = approved.find((u) => u.id === 'ap1')!;
  assert.deepEqual(getAllowedTabsForUser(approvedZeroPerm), []);

  // Combobox returns all approved users alphabetically when query is empty, never includes pending
  const allCombobox = filterServantsForCombobox(mixedUsers, '');
  assert.equal(allCombobox.some((u) => u.id === 'p1'), false);
  assert.equal(allCombobox.length, approved.length);

  // Combobox filters by Arabic normalized prefix/substring
  const filtered = filterServantsForCombobox(mixedUsers, 'ابانوب');
  assert.deepEqual(filtered.map((u) => u.fullName), ['أبانوب جرجس']);

  const filteredPending = filterServantsForCombobox(mixedUsers, 'مايكل');
  assert.equal(filteredPending.length, 0);
});

test('Realtime sync helpers bust caches, detect every state mutation, and stay 100% immune to cross-device clock skew', () => {
  assert.equal(
    buildCacheBustedCloudUrl('https://script.google.com/macros/s/abc/exec', 7, 1700000000123),
    'https://script.google.com/macros/s/abc/exec?_ts=1700000000123&_n=7'
  );
  assert.equal(
    buildCacheBustedCloudUrl('https://script.google.com/macros/s/abc/exec?v=1', 8, 1700000000456),
    'https://script.google.com/macros/s/abc/exec?v=1&_ts=1700000000456&_n=8'
  );

  const baseSnap: Record<string, unknown> = {
    rev: 1799999999000, // Even if Device B had a huge future timestamp!
    visitationMode: 'general',
    users,
    members,
    attendanceRecords: [],
    visitationAssignments: [],
    specialAssignments: [],
    visitHistory: [],
    confidentialNotes: [],
  };
  const sigBase = getCloudSnapshotSignature(baseSnap);
  assert.ok(sigBase.length > 0);

  // Device A has a 10-minute-behind clock (smaller rev!), yet toggles a servant's permission
  const permToggledSnap: Record<string, unknown> = {
    ...baseSnap,
    rev: 1799999000000, // SMALLER rev due to clock skew!
    users: users.map((u) => (u.id === 'm2' ? { ...u, canDoVisitation: true } : u)),
  };
  const sigPerm = getCloudSnapshotSignature(permToggledSnap);
  assert.notEqual(sigPerm, sigBase);

  // Must apply even though rev was smaller!
  assert.equal(
    shouldApplyRemoteCloudSnapshot({
      hasUnpushedLocalEdits: false,
      incomingSignature: sigPerm,
      lastAppliedSignature: sigBase,
    }),
    true
  );

  // Identical unchanged snapshot must short-circuit in O(1) (no redundant re-renders)
  assert.equal(
    shouldApplyRemoteCloudSnapshot({
      hasUnpushedLocalEdits: false,
      incomingSignature: sigPerm,
      lastAppliedSignature: sigPerm,
    }),
    false
  );

  // Unpushed local edits on this device MUST NEVER be clobbered by an incoming poll
  assert.equal(
    shouldApplyRemoteCloudSnapshot({
      hasUnpushedLocalEdits: true,
      incomingSignature: sigPerm,
      lastAppliedSignature: sigBase,
    }),
    false
  );

  // Detects special assignment addition, attendance addition, and visitation mode toggle
  const sigSpecial = getCloudSnapshotSignature({
    ...baseSnap,
    visitationMode: 'special',
    specialAssignments: [
      {
        id: 'sp-1',
        servantName: 'أبانوب جرجس',
        gender: 'male',
        durationDays: 7,
        members: [{ memberId: '1', isVisited: false }],
      },
    ],
  });
  assert.notEqual(sigSpecial, sigBase);

  const sigAtt = getCloudSnapshotSignature({
    ...baseSnap,
    attendanceRecords: [{ id: 'a1', memberId: '1', dateUTC: '2026-11-29' }],
  });
  assert.notEqual(sigAtt, sigBase);
});

test('buildOrderedAttendanceForDate ranks strictly by arrival timestamp (seconds) and preserves global numbers across gender isolation', () => {
  const sampleMembers: Member[] = [
    { id: 'm-abanoub', fullName: 'أبانوب مجدي كامل', phone: '+201011111111', birthDate: '2001-01-01', gender: 'male', isVisited: false },
    { id: 'f-ardina', fullName: 'أردينا سمير ثابت', phone: '+201022222222', birthDate: '2002-02-02', gender: 'female', isVisited: false },
    { id: 'f-demiana', fullName: 'دميانة عادل فوزي', phone: '+201033333333', birthDate: '2003-03-03', gender: 'female', isVisited: false },
    { id: 'm-mikhail', fullName: 'ميخائيل جرجس نادر', phone: '+201044444444', birthDate: '2000-04-04', gender: 'male', isVisited: false },
  ];

  // Arrival order (intentionally opposite to Arabic alphabetical order):
  // #1 ميخائيل (male) -> #2 أردينا (female) -> #3 أبانوب (male) -> #4 دميانة (female)
  const dayRecords: AttendanceRecord[] = [
    { id: 'r3', memberId: 'm-abanoub', dateUTC: '2026-11-29', timestampUTC: '2026-11-29T16:00:15.000Z', recordedById: 'm1', recordedByName: 'أبانوب جرجس' },
    { id: 'r4', memberId: 'f-demiana', dateUTC: '2026-11-29', timestampUTC: '2026-11-29T16:00:22.000Z', recordedById: 'f1', recordedByName: 'مريم فؤاد' },
    { id: 'r1', memberId: 'm-mikhail', dateUTC: '2026-11-29', timestampUTC: '2026-11-29T16:00:05.000Z', recordedById: 'm1', recordedByName: 'أبانوب جرجس' },
    { id: 'r2', memberId: 'f-ardina', dateUTC: '2026-11-29', timestampUTC: '2026-11-29T16:00:09.000Z', recordedById: 'f1', recordedByName: 'مريم فؤاد' },
  ];

  const adminUser = users[0];
  const maleServant = users[1];
  const femaleServant = users[3];

  // Admin sees all 4 in exact chronological order #1, #2, #3, #4
  const adminView = buildOrderedAttendanceForDate({
    records: dayRecords,
    members: sampleMembers,
    dateUTC: '2026-11-29',
    user: adminUser,
  });
  assert.deepEqual(
    adminView.map((e) => [e.arrivalNumber, e.member.fullName]),
    [
      [1, 'ميخائيل جرجس نادر'],
      [2, 'أردينا سمير ثابت'],
      [3, 'أبانوب مجدي كامل'],
      [4, 'دميانة عادل فوزي'],
    ]
  );

  // Male servant sees ONLY males with preserved global arrival numbers #1 and #3
  const maleView = buildOrderedAttendanceForDate({
    records: dayRecords,
    members: sampleMembers,
    dateUTC: '2026-11-29',
    user: maleServant,
  });
  assert.deepEqual(
    maleView.map((e) => [e.arrivalNumber, e.member.fullName]),
    [
      [1, 'ميخائيل جرجس نادر'],
      [3, 'أبانوب مجدي كامل'],
    ]
  );

  // Female servant sees ONLY females with preserved global arrival numbers #2 and #4
  const femaleView = buildOrderedAttendanceForDate({
    records: dayRecords,
    members: sampleMembers,
    dateUTC: '2026-11-29',
    user: femaleServant,
  });
  assert.deepEqual(
    femaleView.map((e) => [e.arrivalNumber, e.member.fullName]),
    [
      [2, 'أردينا سمير ثابت'],
      [4, 'دميانة عادل فوزي'],
    ]
  );

  // Seconds formatting works accurately
  assert.match(formatTimeWithSecondsFromUTC('2026-11-29T16:00:05.000Z'), /:00:05/);
});

test('Tripartite name validation, Egypt (+20, 10 digits) & Sudan (+249, 9 digits) phone validation, and zero-duplicate checks', () => {
  // Tripartite name
  assert.equal(validateTripartiteName('مينا').ok, false);
  assert.equal(validateTripartiteName('مينا جرجس').ok, false);
  const validName = validateTripartiteName('  مينا   جرجس   حبيب  ');
  assert.equal(validName.ok, true);
  if (validName.ok) assert.equal(validName.cleanName, 'مينا جرجس حبيب');

  // Sudan (+249) requires EXACTLY 9 digits
  const sdShort = validateCountryPhone('SD', '91234567');
  assert.equal(sdShort.ok, false);
  if (!sdShort.ok) assert.match(sdShort.error, /خطأ الرقم ناقص/);

  const sdLong = validateCountryPhone('SD', '9123456789');
  assert.equal(sdLong.ok, false);
  if (!sdLong.ok) assert.match(sdLong.error, /خطأ الرقم زايد/);

  const sdOk = validateCountryPhone('SD', '٩١٢٣٤٥٦٧٨');
  assert.equal(sdOk.ok, true);
  if (sdOk.ok) assert.equal(sdOk.formatted, '+249912345678');

  // Egypt (+20) requires EXACTLY 10 digits
  const egShort = validateCountryPhone('EG', '101234567');
  assert.equal(egShort.ok, false);
  if (!egShort.ok) assert.match(egShort.error, /خطأ الرقم ناقص/);

  const egLong = validateCountryPhone('EG', '01012345678'); // 11 digits
  assert.equal(egLong.ok, false);
  if (!egLong.ok) assert.match(egLong.error, /خطأ الرقم زايد/);

  const egOk = validateCountryPhone('EG', '1012345678');
  assert.equal(egOk.ok, true);
  if (egOk.ok) assert.equal(egOk.formatted, '+201012345678');

  // Parse existing phone back to country + local digits
  assert.deepEqual(parsePhoneToCountryAndLocal('+249912345678'), { country: 'SD', localDigits: '912345678' });
  assert.deepEqual(parsePhoneToCountryAndLocal('01012345678'), { country: 'EG', localDigits: '1012345678' });
  assert.deepEqual(parsePhoneToCountryAndLocal('+201012345678'), { country: 'EG', localDigits: '1012345678' });

  // Canonical duplicate phone detection across local & international formats
  assert.equal(canonicalizePhoneForDuplicate('01012345678'), canonicalizePhoneForDuplicate('+201012345678'));
  assert.equal(canonicalizePhoneForDuplicate('0912345678'), canonicalizePhoneForDuplicate('+249912345678'));

  // findDuplicateMember catches normalized Arabic name & cross-format phone
  const db: Member[] = [
    { id: 'd1', fullName: 'أحمد إبراهيم سامي', phone: '01012345678', birthDate: '2001-01-01', gender: 'male', isVisited: false },
    { id: 'd2', fullName: 'مريم عادل فوزي', phone: '+249912345678', birthDate: '2002-02-02', gender: 'female', isVisited: false },
  ];

  const dupName = findDuplicateMember(db, 'احمد ابراهيم سامى', '+201299999999');
  assert.equal(dupName?.duplicateType, 'name');
  assert.equal(dupName?.existingMember.id, 'd1');

  const dupPhoneEg = findDuplicateMember(db, 'شخص جديد تماما', '+201012345678');
  assert.equal(dupPhoneEg?.duplicateType, 'phone');
  assert.equal(dupPhoneEg?.existingMember.id, 'd1');

  const dupPhoneSd = findDuplicateMember(db, 'شخص سوداني جديد', '0912345678');
  assert.equal(dupPhoneSd?.duplicateType, 'phone');
  assert.equal(dupPhoneSd?.existingMember.id, 'd2');

  // Excluding self during edit allows saving without false duplicate
  assert.equal(findDuplicateMember(db, 'أحمد إبراهيم سامي', '+201012345678', 'd1'), null);
});

test('canAddMembers and canEditMembers permissions update allowed tabs and realtime cloud snapshot signature immediately', () => {
  const baseServant: UserAccount = {
    id: 'srv-perm-test',
    fullName: 'مينا عاطف نجيب',
    password: '1234',
    role: 'servant',
    gender: 'male',
    canTakeAttendance: false,
    canDoVisitation: false,
    canAddMembers: false,
    canEditMembers: false,
    approvalStatus: 'approved',
  };

  assert.deepEqual(getAllowedTabsForUser(baseServant), []);
  assert.deepEqual(getAllowedTabsForUser({ ...baseServant, canAddMembers: true }), ['attendance']);
  assert.deepEqual(getAllowedTabsForUser({ ...baseServant, canEditMembers: true }), ['attendance']);
  assert.deepEqual(
    getAllowedTabsForUser({
      ...baseServant,
      canTakeAttendance: true,
      canViewTodayAttendance: true,
      canEditMembers: true,
    }),
    ['attendance', 'today_attendance']
  );

  const snapBase = {
    visitationMode: 'general',
    users: [baseServant],
    members: [],
    attendanceRecords: [],
    visitationAssignments: [],
    specialAssignments: [],
    visitHistory: [],
    confidentialNotes: [],
  };

  const sig0 = getCloudSnapshotSignature(snapBase);
  const sigAddOn = getCloudSnapshotSignature({
    ...snapBase,
    users: [{ ...baseServant, canAddMembers: true }],
  });
  const sigEditOn = getCloudSnapshotSignature({
    ...snapBase,
    users: [{ ...baseServant, canEditMembers: true }],
  });
  const sigBothOn = getCloudSnapshotSignature({
    ...snapBase,
    users: [{ ...baseServant, canAddMembers: true, canEditMembers: true }],
  });

  assert.notEqual(sigAddOn, sig0);
  assert.notEqual(sigEditOn, sig0);
  assert.notEqual(sigBothOn, sigAddOn);
  assert.notEqual(sigBothOn, sigEditOn);

  // Every single one of the newly grantable dashboard & audit permissions must mutate the realtime cloud signature
  const granularFlags = [
    'canViewTodayAttendance',
    'canViewAbsenceTracking',
    'canViewBirthdays',
    'canViewAttendanceByDate',
    'canViewAttendanceArchive',
    'canViewMasterDatabase',
    'canEditMembersInDatabase',
    'canReviewIssuesInAttendance',
    'canReviewIssuesInDatabase',
  ] as const;

  const seenSigs = new Set<string>([sig0]);
  for (const flag of granularFlags) {
    const sigFlag = getCloudSnapshotSignature({
      ...snapBase,
      users: [{ ...baseServant, [flag]: true }],
    });
    assert.equal(seenSigs.has(sigFlag), false, `Expected unique signature for ${flag}`);
    seenSigs.add(sigFlag);
  }
});

test('getBirthdaysBreakdownUTC accurately computes today, upcoming week (+1..+7), previous week (-1..-7), within 30 days (0..+30), and year-boundary wraparound', () => {
  const bdayMembers: Member[] = [
    { id: 'b-today', fullName: 'مينا اليوم', phone: '0100001', birthDate: '2000-11-29', gender: 'male', isVisited: false },
    { id: 'b-plus1', fullName: 'مارك غدا', phone: '0100002', birthDate: '2001-11-30', gender: 'male', isVisited: false },
    { id: 'b-plus7', fullName: 'مريم بعد اسبوع', phone: '0100003', birthDate: '1999-12-06', gender: 'female', isVisited: false },
    { id: 'b-plus8', fullName: 'يوسف بعد 8 ايام', phone: '0100004', birthDate: '2002-12-07', gender: 'male', isVisited: false },
    { id: 'b-plus30', fullName: 'دميانة بعد 30 يوم', phone: '0100005', birthDate: '2000-12-29', gender: 'female', isVisited: false },
    { id: 'b-plus31', fullName: 'جرجس بعد 31 يوم', phone: '0100006', birthDate: '2000-12-30', gender: 'male', isVisited: false },
    { id: 'b-minus1', fullName: 'باسم امس', phone: '0100007', birthDate: '2000-11-28', gender: 'male', isVisited: false },
    { id: 'b-minus7', fullName: 'سارة قبل اسبوع', phone: '0100008', birthDate: '2001-11-22', gender: 'female', isVisited: false },
    { id: 'b-minus8', fullName: 'فادي قبل 8 ايام', phone: '0100009', birthDate: '2001-11-21', gender: 'male', isVisited: false },
    { id: 'b-none', fullName: 'بدون تاريخ ميلاد', phone: '0100010', birthDate: '', gender: 'male', isVisited: false },
  ];

  const breakdown = getBirthdaysBreakdownUTC(bdayMembers, '2026-11-29');
  assert.deepEqual(breakdown.today.map((e) => e.member.id), ['b-today']);
  assert.deepEqual(breakdown.upcomingWeek.map((e) => [e.member.id, e.dayOffset]), [
    ['b-plus1', 1],
    ['b-plus7', 7],
  ]);
  assert.deepEqual(breakdown.previousWeek.map((e) => [e.member.id, e.dayOffset]), [
    ['b-minus1', -1],
    ['b-minus7', -7],
  ]);
  assert.deepEqual(breakdown.within30Days.map((e) => [e.member.id, e.dayOffset]), [
    ['b-today', 0],
    ['b-plus1', 1],
    ['b-plus7', 7],
    ['b-plus8', 8],
    ['b-plus30', 30],
  ]);

  // Year boundary: Dec 30 -> Jan 2 is +3 (upcomingWeek & within30Days), Dec 27 is -3 (previousWeek)
  const boundaryMembers: Member[] = [
    { id: 'jan2', fullName: 'مينا يناير', phone: '0101', birthDate: '2001-01-02', gender: 'male', isVisited: false },
    { id: 'dec27', fullName: 'مريم ديسمبر', phone: '0102', birthDate: '2001-12-27', gender: 'female', isVisited: false },
  ];
  const dec30 = getBirthdaysBreakdownUTC(boundaryMembers, '2026-12-30');
  assert.deepEqual(dec30.upcomingWeek.map((e) => [e.member.id, e.dayOffset]), [['jan2', 3]]);
  assert.deepEqual(dec30.previousWeek.map((e) => [e.member.id, e.dayOffset]), [['dec27', -3]]);

  // Year boundary reverse: Jan 2 -> Dec 27 is -6 (previousWeek), Jan 2 is 0 (today)
  const jan2 = getBirthdaysBreakdownUTC(boundaryMembers, '2026-01-02');
  assert.deepEqual(jan2.today.map((e) => e.member.id), ['jan2']);
  assert.deepEqual(jan2.previousWeek.map((e) => [e.member.id, e.dayOffset]), [['dec27', -6]]);

  // True UTC stays on 2026-11-29 at 22:15Z even though Cairo is already 2026-11-30
  assert.equal(getTrueUTCDate(new Date('2026-11-29T22:15:00Z')), '2026-11-29');
  assert.equal(getCurrentEgyptDate(new Date('2026-11-29T22:15:00Z')), '2026-11-30');
});

test('Fast lastUpdated ping helpers avoid wasted downloads when unchanged and trigger immediate full sync on change', () => {
  assert.equal(
    buildPingCloudUrl('https://script.google.com/macros/s/abc/exec', 5, 1700000000123),
    'https://script.google.com/macros/s/abc/exec?action=ping&_ts=1700000000123&_n=5'
  );
  assert.equal(
    buildPingCloudUrl('https://script.google.com/macros/s/abc/exec?v=1', 6, 1700000000456),
    'https://script.google.com/macros/s/abc/exec?v=1&action=ping&_ts=1700000000456&_n=6'
  );

  // Lightweight ping response
  const ping = extractCloudPingLastUpdated({ ok: true, lastUpdated: '1732919000111' });
  assert.deepEqual(ping, { kind: 'ping', lastUpdated: '1732919000111' });

  // Backward-compatible full response from older Apps Script
  const fallback = extractCloudPingLastUpdated({ ok: true, data: { rev: 1732919000222, users: [] } });
  assert.equal(fallback.kind, 'full_fallback');
  if (fallback.kind === 'full_fallback') {
    assert.equal(fallback.lastUpdated, '1732919000222');
  }

  // Unchanged timestamp -> NO full download
  assert.equal(
    shouldFetchFullCloudSnapshot({
      hasUnpushedLocalEdits: false,
      remoteLastUpdated: '1732919000111',
      lastSeenLastUpdated: '1732919000111',
    }),
    false
  );

  // Changed timestamp (even smaller due to another device clock skew) -> IMMEDIATE full sync
  assert.equal(
    shouldFetchFullCloudSnapshot({
      hasUnpushedLocalEdits: false,
      remoteLastUpdated: '1732918000000',
      lastSeenLastUpdated: '1732919000111',
    }),
    true
  );

  // Unpushed local edits -> never clobber
  assert.equal(
    shouldFetchFullCloudSnapshot({
      hasUnpushedLocalEdits: true,
      remoteLastUpdated: '1732919999999',
      lastSeenLastUpdated: '1732919000111',
    }),
    false
  );
});

test('toggleUserAdminRoleWithPermissions enables ALL 14 permissions when promoted to admin and revokes ALL 14 when demoted', () => {
  const zeroServant: UserAccount = {
    id: 'srv-role-1',
    fullName: 'كيرلس فوزي نادر',
    password: '1234',
    role: 'servant',
    gender: 'male',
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
    approvalStatus: 'approved',
  };

  assert.equal(countActiveServantPermissions(zeroServant), 0);

  // Promote to admin -> ALL 14 permissions true
  const promoted = toggleUserAdminRoleWithPermissions(zeroServant);
  assert.equal(promoted.role, 'admin');
  assert.equal(countActiveServantPermissions(promoted), 14);
  assert.equal(promoted.canTakeAttendance, true);
  assert.equal(promoted.canTakeAttendanceAllGenders, true);
  assert.equal(promoted.canViewTodayAttendance, true);
  assert.equal(promoted.canDoVisitation, true);
  assert.equal(promoted.canViewAbsenceTracking, true);
  assert.equal(promoted.canViewBirthdays, true);
  assert.equal(promoted.canViewAttendanceByDate, true);
  assert.equal(promoted.canViewAttendanceArchive, true);
  assert.equal(promoted.canViewMasterDatabase, true);
  assert.equal(promoted.canAddMembers, true);
  assert.equal(promoted.canEditMembers, true);
  assert.equal(promoted.canEditMembersInDatabase, true);
  assert.equal(promoted.canReviewIssuesInAttendance, true);
  assert.equal(promoted.canReviewIssuesInDatabase, true);

  // Revoke admin -> demoted to servant with ALL 14 permissions false & 0 tabs
  const demoted = toggleUserAdminRoleWithPermissions(promoted);
  assert.equal(demoted.role, 'servant');
  assert.equal(countActiveServantPermissions(demoted), 0);
  assert.deepEqual(getAllowedTabsForUser(demoted), []);
  assert.equal(demoted.canTakeAttendance, false);
  assert.equal(demoted.canTakeAttendanceAllGenders, false);
  assert.equal(demoted.canViewTodayAttendance, false);
  assert.equal(demoted.canDoVisitation, false);
  assert.equal(demoted.canViewAbsenceTracking, false);
  assert.equal(demoted.canViewBirthdays, false);
  assert.equal(demoted.canViewAttendanceByDate, false);
  assert.equal(demoted.canViewAttendanceArchive, false);
  assert.equal(demoted.canViewMasterDatabase, false);
  assert.equal(demoted.canAddMembers, false);
  assert.equal(demoted.canEditMembers, false);
  assert.equal(demoted.canEditMembersInDatabase, false);
  assert.equal(demoted.canReviewIssuesInAttendance, false);
  assert.equal(demoted.canReviewIssuesInDatabase, false);

  // Granting issue review or cross-gender attendance opens the corresponding tab
  assert.deepEqual(
    getAllowedTabsForUser({ ...demoted, canTakeAttendanceAllGenders: true }),
    ['attendance']
  );
  assert.deepEqual(
    getAllowedTabsForUser({ ...demoted, canReviewIssuesInAttendance: true }),
    ['attendance']
  );
  assert.deepEqual(
    getAllowedTabsForUser({ ...demoted, canReviewIssuesInDatabase: true }),
    ['master_database']
  );
  assert.deepEqual(
    getAllowedTabsForUser({ ...demoted, canEditMembersInDatabase: true }),
    ['master_database']
  );
});

test('canTakeAttendanceAllGenders grants cross-gender attendance ONLY when explicitly enabled while preserving gender isolation on other dashboards', () => {
  const maleServantRestricted: UserAccount = {
    id: 'srv-m-restricted',
    fullName: 'أبانوب مجدي',
    password: '123',
    role: 'servant',
    gender: 'male',
    canTakeAttendance: true,
    canTakeAttendanceAllGenders: false,
    canDoVisitation: false,
  };
  const femaleServantPermitted: UserAccount = {
    id: 'srv-f-cross',
    fullName: 'مريم هاني',
    password: '123',
    role: 'servant',
    gender: 'female',
    canTakeAttendance: true,
    canTakeAttendanceAllGenders: true,
    canViewTodayAttendance: true,
    canDoVisitation: false,
  };

  assert.equal(canUserTakeCrossGenderAttendance(maleServantRestricted), false);
  assert.equal(canUserTakeCrossGenderAttendance(femaleServantPermitted), true);

  // Restricted male servant sees ONLY males even if filter='all' or 'female'
  assert.equal(
    getAttendanceVisibleMembersForUser(members, maleServantRestricted, 'all').every(
      (m) => m.gender === 'male'
    ),
    true
  );
  assert.equal(
    getAttendanceVisibleMembersForUser(members, maleServantRestricted, 'female').every(
      (m) => m.gender === 'male'
    ),
    true
  );

  // Permitted female servant sees BOTH genders in Attendance and can filter by male/female/all
  const allForPermitted = getAttendanceVisibleMembersForUser(members, femaleServantPermitted, 'all');
  assert.equal(allForPermitted.length, members.length);
  assert.equal(
    getAttendanceVisibleMembersForUser(members, femaleServantPermitted, 'male').every(
      (m) => m.gender === 'male'
    ),
    true
  );
  assert.equal(
    getAttendanceVisibleMembersForUser(members, femaleServantPermitted, 'female').every(
      (m) => m.gender === 'female'
    ),
    true
  );

  // Other dashboards (getVisibleMembersForUser) remain strictly same-gender for servants
  assert.equal(
    getVisibleMembersForUser(members, femaleServantPermitted, 'all').every(
      (m) => m.gender === 'female'
    ),
    true
  );

  // buildOrderedAttendanceForDate respects allowCrossGender
  const recs: AttendanceRecord[] = [
    { id: 'c1', memberId: '1', dateUTC: '2026-10-20', timestampUTC: '2026-10-20T17:00:00Z', recordedById: 'srv-f-cross', recordedByName: 'مريم هاني' },
    { id: 'c2', memberId: '3', dateUTC: '2026-10-20', timestampUTC: '2026-10-20T17:01:00Z', recordedById: 'srv-f-cross', recordedByName: 'مريم هاني' },
  ];
  const orderedWithCross = buildOrderedAttendanceForDate({
    records: recs,
    members,
    dateUTC: '2026-10-20',
    user: femaleServantPermitted,
    allowCrossGender: true,
  });
  assert.equal(orderedWithCross.length, 2);
  const orderedWithoutCross = buildOrderedAttendanceForDate({
    records: recs,
    members,
    dateUTC: '2026-10-20',
    user: maleServantRestricted,
    allowCrossGender: true,
  });
  assert.equal(orderedWithoutCross.length, 1);
  assert.equal(orderedWithoutCross[0].member.gender, 'male');

  // Sync signature detects toggling canTakeAttendanceAllGenders
  const sigBefore = getUsersCollectionSignature([maleServantRestricted as unknown as Record<string, unknown>]);
  const sigAfter = getUsersCollectionSignature([
    { ...maleServantRestricted, canTakeAttendanceAllGenders: true } as unknown as Record<string, unknown>,
  ]);
  assert.notEqual(sigBefore, sigAfter);
});

test('O(M+R) buildAttendanceSummaryMap and computeAbsenceBucketCounts match exact bucket filters', () => {
  const sampleRecs: AttendanceRecord[] = [
    { id: 'r1', memberId: '1', dateUTC: '2026-10-06', timestampUTC: '2026-10-06T17:00:00Z', recordedById: 'a1', recordedByName: 'admin' },
    { id: 'r2', memberId: '1', dateUTC: '2026-10-13', timestampUTC: '2026-10-13T17:00:00Z', recordedById: 'a1', recordedByName: 'admin' },
    { id: 'r3', memberId: '2', dateUTC: '2026-10-20', timestampUTC: '2026-10-20T17:00:00Z', recordedById: 'a1', recordedByName: 'admin' },
    { id: 'r4', memberId: '3', dateUTC: '2026-09-29', timestampUTC: '2026-09-29T17:00:00Z', recordedById: 'a1', recordedByName: 'admin' },
  ];
  const ref = '2026-10-27';
  const summaryMap = buildAttendanceSummaryMap(sampleRecs);

  assert.deepEqual(summaryMap.get('1'), { lastDateUTC: '2026-10-13', totalCount: 2 });
  assert.deepEqual(summaryMap.get('2'), { lastDateUTC: '2026-10-20', totalCount: 1 });
  assert.deepEqual(summaryMap.get('3'), { lastDateUTC: '2026-09-29', totalCount: 1 });
  assert.equal(summaryMap.get('4'), undefined);

  const counts = computeAbsenceBucketCounts(members, sampleRecs, ref, summaryMap);
  assert.deepEqual(counts, {
    '1w': 1,
    '2w': 1,
    '3w': 0,
    '1m': 1,
    '2m': 0,
    never_attended: 1,
  });

  assert.equal(
    filterMembersByExactAbsenceBucket(members, sampleRecs, { mode: '1w' }, ref, summaryMap).length,
    counts['1w']
  );
  assert.equal(
    filterMembersByExactAbsenceBucket(members, sampleRecs, { mode: '2w' }, ref, summaryMap).length,
    counts['2w']
  );
  assert.equal(
    filterMembersByExactAbsenceBucket(members, sampleRecs, { mode: '1m' }, ref, summaryMap).length,
    counts['1m']
  );
  assert.equal(
    filterMembersByExactAbsenceBucket(members, sampleRecs, { mode: 'never_attended' }, ref, summaryMap).length,
    counts.never_attended
  );
});

test('computeAdaptivePollDelayMs protects 1GB single-core devices from full-snapshot floods and adapts to latency', () => {
  assert.equal(
    computeAdaptivePollDelayMs({ isVisible: true, supportsLightweightPing: true, lastRttMs: 180, consecutiveFailures: 0 }),
    750
  );
  assert.equal(
    computeAdaptivePollDelayMs({ isVisible: true, supportsLightweightPing: true, lastRttMs: 850, consecutiveFailures: 0 }),
    1000
  );
  assert.equal(
    computeAdaptivePollDelayMs({ isVisible: true, supportsLightweightPing: true, lastRttMs: 1600, consecutiveFailures: 0 }),
    1500
  );
  assert.equal(
    computeAdaptivePollDelayMs({ isVisible: true, supportsLightweightPing: false, lastRttMs: 300, consecutiveFailures: 0 }),
    4000
  );
  assert.equal(
    computeAdaptivePollDelayMs({ isVisible: true, supportsLightweightPing: true, consecutiveFailures: 2 }),
    3000
  );
  assert.equal(
    computeAdaptivePollDelayMs({ isVisible: false, supportsLightweightPing: true, lastRttMs: 100 }),
    10000
  );
});

test('Zero-stringify collection signatures detect individual field changes deterministically', () => {
  const sigM1 = getMembersCollectionSignature(members as unknown as Array<Record<string, unknown>>);
  const sigM2 = getMembersCollectionSignature(
    members.map((m) => (m.id === '1' ? { ...m, phone: '01999999999' } : m)) as unknown as Array<
      Record<string, unknown>
    >
  );
  assert.notEqual(sigM1, sigM2);

  const sigU1 = getUsersCollectionSignature(users as unknown as Array<Record<string, unknown>>);
  const sigU2 = getUsersCollectionSignature(
    users.map((u) => (u.id === 'm1' ? { ...u, canEditMembers: true } : u)) as unknown as Array<
      Record<string, unknown>
    >
  );
  assert.notEqual(sigU1, sigU2);

  const att1: AttendanceRecord[] = [
    { id: 'x1', memberId: '1', dateUTC: '2026-10-20', timestampUTC: '2026-10-20T10:00:00Z', recordedById: 'a1', recordedByName: 'admin' },
  ];
  const att2: AttendanceRecord[] = [
    ...att1,
    { id: 'x2', memberId: '2', dateUTC: '2026-10-20', timestampUTC: '2026-10-20T10:01:00Z', recordedById: 'a1', recordedByName: 'admin' },
  ];
  assert.notEqual(
    getAttendanceCollectionSignature(att1 as unknown as Array<Record<string, unknown>>),
    getAttendanceCollectionSignature(att2 as unknown as Array<Record<string, unknown>>)
  );
});

test('calculateMemberAge computes exact age across before/on/after birthday and handles missing/invalid dates', () => {
  assert.equal(calculateMemberAge('2002-05-10', '2026-12-01'), 24);
  assert.equal(calculateMemberAge('2002-12-01', '2026-12-01'), 24);
  assert.equal(calculateMemberAge('2002-12-02', '2026-12-01'), 23);
  assert.equal(calculateMemberAge('', '2026-12-01'), null);
  assert.equal(calculateMemberAge('invalid', '2026-12-01'), null);
  assert.equal(calculateMemberAge('2030-01-01', '2026-12-01'), null);
});

test('buildNewMemberWhatsAppNotification builds exact message & wa.me link for +249911382966 only', () => {
  assert.deepEqual(
    NEW_MEMBER_WHATSAPP_RECIPIENTS.map((r) => r.phone),
    ['+249911382966']
  );

  // Admin adding male member from attendance dashboard
  const notifAdmin = buildNewMemberWhatsAppNotification({
    member: {
      id: 'mem-101',
      fullName: 'بيتر مجدي فؤاد',
      phone: '+201012345678',
      birthDate: '2002-05-10',
      gender: 'male',
    },
    actor: {
      fullName: 'admin',
      role: 'admin',
      gender: 'male',
    },
    source: 'attendance',
    referenceDateYYYYMMDD: '2026-12-01',
  });

  assert.equal(notifAdmin.ageYears, 24);
  assert.equal(notifAdmin.targets.length, 1);
  assert.ok(notifAdmin.targets[0].url.startsWith('https://wa.me/249911382966?text='));

  const decodedFirst = decodeURIComponent(notifAdmin.targets[0].url.split('?text=')[1]);
  assert.equal(decodedFirst, notifAdmin.message);
  assert.match(notifAdmin.message, /بيتر مجدي فؤاد/);
  assert.match(notifAdmin.message, /\+201012345678/);
  assert.match(notifAdmin.message, /24 سنة/);
  assert.match(notifAdmin.message, /ذكر \(شباب\)/);
  assert.match(notifAdmin.message, /admin \(مسؤول\)/);
  assert.match(notifAdmin.message, /تسجيل الحضور/);

  // Female servant adding female member directly from master database without birthDate
  const msgServant = buildNewMemberWhatsAppMessage({
    memberName: 'مريم عادل بطرس',
    phone: '+249912345678',
    birthDate: '',
    ageYears: null,
    gender: 'female',
    addedByName: 'دميانة سمير',
    addedByRole: 'servant',
    addedByGender: 'female',
    source: 'database',
  });
  assert.match(msgServant, /مريم عادل بطرس/);
  assert.match(msgServant, /\+249912345678/);
  assert.match(msgServant, /غير مسجل/);
  assert.match(msgServant, /أنثى \(شابات\)/);
  assert.match(msgServant, /دميانة سمير \(خادمة\)/);
  assert.match(msgServant, /قاعدة البيانات/);
});

test('validateMemberBirthDate and validateMemberGender strictly require valid birthDate and explicit gender for new members', () => {
  const emptyBirth = validateMemberBirthDate('', '2026-12-01');
  assert.equal(emptyBirth.ok, false);
  if (!emptyBirth.ok) assert.match(emptyBirth.error, /تاريخ الميلاد/);

  const futureBirth = validateMemberBirthDate('2030-05-01', '2026-12-01');
  assert.equal(futureBirth.ok, false);

  const okBirth = validateMemberBirthDate('2003-04-12', '2026-12-01');
  assert.equal(okBirth.ok, true);
  if (okBirth.ok) assert.equal(okBirth.cleanBirthDate, '2003-04-12');

  const emptyGender = validateMemberGender('');
  assert.equal(emptyGender.ok, false);
  if (!emptyGender.ok) assert.match(emptyGender.error, /الجنس/);

  const maleGender = validateMemberGender('male');
  assert.equal(maleGender.ok, true);
  if (maleGender.ok) assert.equal(maleGender.gender, 'male');

  const femaleGender = validateMemberGender('female');
  assert.equal(femaleGender.ok, true);
  if (femaleGender.ok) assert.equal(femaleGender.gender, 'female');
});

test('evaluateAutoNotificationResponse handles Telegram, WhatsApp, and combined auto-delivery accurately', () => {
  assert.equal(TELEGRAM_BOT_URL, 'https://t.me/staugustinos_bot');

  assert.deepEqual(
    evaluateAutoNotificationResponse({
      ok: true,
      provider: 'telegram',
      autoSent: true,
      telegramSent: 1,
      sentCount: 1,
    }),
    { delivered: true, channel: 'telegram' }
  );

  assert.deepEqual(
    evaluateAutoNotificationResponse({
      ok: true,
      provider: 'telegram+callmebot',
      autoSent: true,
      telegramSent: 1,
      whatsappSent: 2,
      sentCount: 3,
    }),
    { delivered: true, channel: 'both' }
  );

  assert.equal(
    isAutoWhatsAppDeliveredAll({ ok: true, autoSent: true, sentCount: 1, totalTargets: 1 }),
    true
  );
  assert.equal(
    isAutoWhatsAppDeliveredAll({ ok: true, autoSent: true, sentCount: 1, totalTargets: 2 }, 2),
    false
  );
  assert.equal(
    isAutoWhatsAppDeliveredAll({ ok: true, autoSent: false, sentCount: 0, totalTargets: 1 }),
    false
  );
  assert.equal(isAutoWhatsAppDeliveredAll({ ok: true, lastUpdated: '1700000000' }), false);
  assert.equal(isAutoWhatsAppDeliveredAll(null), false);
});

test('validateExistingMemberPhone audits missing phones, Sudan (+249 -> 9 digits), Egypt (+20 -> 10 digits, 0 -> 10 digits), and invalid formats', () => {
  // Missing phones
  for (const emptyVal of ['', '   ', '—', '-']) {
    const res = validateExistingMemberPhone(emptyVal);
    assert.equal(res?.type, 'missing_phone');
    assert.match(res?.detail ?? '', /لا يوجد رقم هاتف/);
  }

  // Sudan valid (exact 9 digits after +249 / 00249 / 249, including Arabic digits)
  assert.equal(validateExistingMemberPhone('+249911382966'), null);
  assert.equal(validateExistingMemberPhone('00249911382966'), null);
  assert.equal(validateExistingMemberPhone('249911382966'), null);
  assert.equal(validateExistingMemberPhone('+٢٤٩٩١١٣٨٢٩٦٦'), null);

  // Sudan short & long
  const sudanShort = validateExistingMemberPhone('+24991138296');
  assert.equal(sudanShort?.type, 'phone_short');
  assert.match(sudanShort?.detail ?? '', /8 من 9/);

  const sudanLong = validateExistingMemberPhone('+2499113829661');
  assert.equal(sudanLong?.type, 'phone_long');
  assert.match(sudanLong?.detail ?? '', /10 بدلاً من 9/);

  // Egypt international valid (exact 10 digits after +20 / 0020 / 20)
  assert.equal(validateExistingMemberPhone('+201012345678'), null);
  assert.equal(validateExistingMemberPhone('00201012345678'), null);
  assert.equal(validateExistingMemberPhone('201012345678'), null);

  // Egypt international short & long
  const egIntlShort = validateExistingMemberPhone('+20101234567');
  assert.equal(egIntlShort?.type, 'phone_short');
  assert.match(egIntlShort?.detail ?? '', /9 من 10/);

  const egIntlLong = validateExistingMemberPhone('+2010123456789');
  assert.equal(egIntlLong?.type, 'phone_long');
  assert.match(egIntlLong?.detail ?? '', /11 بدلاً من 10/);

  // Egypt local starting with 0 (exact 10 digits after leading 0)
  assert.equal(validateExistingMemberPhone('01288651567'), null);
  assert.equal(validateExistingMemberPhone('٠١٠١٢٣٤٥٦٧٨'), null);

  const egLocalShort = validateExistingMemberPhone('0128865156');
  assert.equal(egLocalShort?.type, 'phone_short');
  assert.match(egLocalShort?.detail ?? '', /9 من 10 أرقام بعد الصفر/);

  const egLocalLong = validateExistingMemberPhone('012886515678');
  assert.equal(egLocalLong?.type, 'phone_long');
  assert.match(egLocalLong?.detail ?? '', /11 بدلاً من 10 أرقام بعد الصفر/);

  // Unrecognized format without 0 or country code
  const invalidFmt = validateExistingMemberPhone('12886515671');
  assert.equal(invalidFmt?.type, 'phone_invalid_format');
});

test('buildMembersDataIssuesMap & summarizeMembersDataIssues detect duplicate names, incomplete names, phone issues, and missing/invalid birth dates', () => {
  const sample: Member[] = [
    { id: 'ok-1', fullName: 'مينا عادل فوزي', phone: '01012345678', birthDate: '2001-01-01', gender: 'male', isVisited: false },
    { id: 'dup-1', fullName: 'أحمد إبراهيم محمد', phone: '+249911382966', birthDate: '2000-02-02', gender: 'male', isVisited: false },
    { id: 'dup-2', fullName: 'احمد ابراهيم محمد', phone: '', birthDate: '', gender: 'male', isVisited: false },
    { id: 'sd-short', fullName: 'مارينا صبحي', phone: '+24991138296', birthDate: '2002-04-04', gender: 'female', isVisited: false },
    { id: 'eg-long', fullName: 'سارة هاني يوسف', phone: '012345678901', birthDate: '2035-05-05', gender: 'female', isVisited: false },
  ];

  const map = buildMembersDataIssuesMap(sample, '2026-12-01');
  assert.equal(map.has('ok-1'), false);
  assert.deepEqual(map.get('dup-1')?.map((i) => i.type), ['duplicate_name']);
  assert.deepEqual(map.get('dup-2')?.map((i) => i.type), [
    'duplicate_name',
    'missing_phone',
    'missing_birth_date',
  ]);
  assert.deepEqual(map.get('sd-short')?.map((i) => i.type), ['incomplete_name', 'phone_short']);
  assert.deepEqual(map.get('eg-long')?.map((i) => i.type), ['phone_long', 'invalid_birth_date']);

  const allSummary = summarizeMembersDataIssues(sample, map);
  assert.deepEqual(allSummary, {
    totalMembersWithIssues: 4,
    duplicateNameCount: 2,
    incompleteNameCount: 1,
    missingPhoneCount: 1,
    invalidPhoneCount: 2,
    missingBirthDateCount: 1,
    invalidBirthDateCount: 1,
  });

  const femaleOnlySummary = summarizeMembersDataIssues(
    sample.filter((m) => m.gender === 'female'),
    map
  );
  assert.deepEqual(femaleOnlySummary, {
    totalMembersWithIssues: 2,
    duplicateNameCount: 0,
    incompleteNameCount: 1,
    missingPhoneCount: 0,
    invalidPhoneCount: 2,
    missingBirthDateCount: 0,
    invalidBirthDateCount: 1,
  });

  // Category filter helper
  assert.equal(matchesMemberIssueFilter(map.get('ok-1'), 'all'), false);
  assert.equal(matchesMemberIssueFilter(map.get('dup-2'), 'missing_birth_date'), true);
  assert.equal(matchesMemberIssueFilter(map.get('dup-2'), 'missing_phone'), true);
  assert.equal(matchesMemberIssueFilter(map.get('dup-2'), 'invalid_phone'), false);
  assert.equal(matchesMemberIssueFilter(map.get('sd-short'), 'invalid_phone'), true);
  assert.equal(matchesMemberIssueFilter(map.get('sd-short'), 'incomplete_name'), true);
  assert.equal(matchesMemberIssueFilter(map.get('eg-long'), 'invalid_birth_date'), true);
});

test('formatMemberPhoneForSave & collectMemberDataIssuesForDraft allow incomplete member data while surfacing every issue', () => {
  // Empty phone saves as '' and triggers missing_phone
  assert.equal(formatMemberPhoneForSave('EG', ''), '');
  assert.equal(formatMemberPhoneForSave('SD', '   '), '');

  // Partial/excess phones still save with country dial code so audit catches exact error
  assert.equal(formatMemberPhoneForSave('EG', '1012345'), '+201012345');
  assert.equal(formatMemberPhoneForSave('SD', '91234567'), '+24991234567');
  assert.equal(formatMemberPhoneForSave('EG', '01012345678'), '+2001012345678');

  // Name only (no phone, no birthDate)
  const nameOnlyIssues = collectMemberDataIssuesForDraft(
    { fullName: 'مينا عادل', phone: '', birthDate: '' },
    '2026-12-01'
  );
  assert.deepEqual(
    nameOnlyIssues.map((i) => i.type),
    ['incomplete_name', 'missing_phone', 'missing_birth_date']
  );

  // Full tripartite name with short EG phone and missing birthDate
  const shortPhoneIssues = collectMemberDataIssuesForDraft(
    { fullName: 'مينا عادل فوزي', phone: formatMemberPhoneForSave('EG', '10123'), birthDate: '' },
    '2026-12-01'
  );
  assert.deepEqual(
    shortPhoneIssues.map((i) => i.type),
    ['phone_short', 'missing_birth_date']
  );

  // Complete valid member has zero issues
  assert.deepEqual(
    collectMemberDataIssuesForDraft(
      {
        fullName: 'مينا عادل فوزي',
        phone: formatMemberPhoneForSave('EG', '1012345678'),
        birthDate: '2001-05-10',
      },
      '2026-12-01'
    ),
    []
  );

  // Direct validator checks
  assert.equal(validateExistingMemberName('مينا')?.type, 'incomplete_name');
  assert.equal(validateExistingMemberName('مينا عادل فوزي'), null);
  assert.equal(validateExistingMemberBirthDate('', '2026-12-01')?.type, 'missing_birth_date');
  assert.equal(validateExistingMemberBirthDate('2099-01-01', '2026-12-01')?.type, 'invalid_birth_date');
  assert.equal(validateExistingMemberBirthDate('2001-05-10', '2026-12-01'), null);
});

test('Holiday dates are cleanly normalized, deduplicated, and sorted newest-first', () => {
  const normalized = normalizeHolidayDatesList([
    '2026-10-20',
    { dateUTC: '2026-10-27', reason: '  عيد رسمي  ', markedByName: 'admin' },
    { dateUTC: '2026-10-20', reason: 'إجازة أسبوعية' },
    'not-a-date',
    { dateUTC: '' },
    null,
  ]);
  assert.deepEqual(
    normalized.map((h) => ({ dateUTC: h.dateUTC, reason: h.reason })),
    [
      { dateUTC: '2026-10-27', reason: 'عيد رسمي' },
      { dateUTC: '2026-10-20', reason: 'إجازة أسبوعية' },
    ]
  );

  const set = normalizeHolidayDateSet(normalized);
  assert.equal(set.size, 2);
  assert.equal(set.has('2026-10-20'), true);
  assert.equal(set.has('2026-10-27'), true);
});

test('computeEffectiveAbsenceDays & absence buckets skip marked holiday dates accurately', () => {
  // Single holiday on 2026-10-20 between last attendance 2026-10-13 and reference 2026-10-27
  const oneHoliday = [{ dateUTC: '2026-10-20', reason: 'إجازة' }];
  assert.deepEqual(
    computeEffectiveAbsenceDays('2026-10-13', '2026-10-27', oneHoliday),
    { rawDays: 14, skippedHolidays: 1, effectiveDays: 7 }
  );

  // Holiday ON the reference date (2026-10-20) means member who attended 2026-10-13 is NOT absent
  assert.deepEqual(
    computeEffectiveAbsenceDays('2026-10-13', '2026-10-20', oneHoliday),
    { rawDays: 7, skippedHolidays: 1, effectiveDays: 0 }
  );

  // Two consecutive holidays (2026-10-20 & 2026-10-27) before reference 2026-11-03 => 21 - 14 = 7 days (1w)
  const twoHolidays = ['2026-10-20', '2026-10-27'];
  assert.deepEqual(
    computeEffectiveAbsenceDays('2026-10-13', '2026-11-03', twoHolidays),
    { rawDays: 21, skippedHolidays: 2, effectiveDays: 7 }
  );

  // Earlier holiday (before last attendance) and future holiday (after reference) must be ignored
  const boundaryHolidays = normalizeHolidayDateSet(['2026-10-06', '2026-10-13', '2026-11-10']);
  assert.equal(countSkippedHolidaysBetween('2026-10-13', '2026-10-27', boundaryHolidays), 0);
  assert.deepEqual(
    computeEffectiveAbsenceDays('2026-10-13', '2026-10-27', boundaryHolidays),
    { rawDays: 14, skippedHolidays: 0, effectiveDays: 14 }
  );

  // Full bucket & filter verification across 4 members:
  // m1: last attended 2026-10-13 (raw 14d -> with 2026-10-20 holiday => 7d = 1w)
  // m2: attended 2026-10-27 (0d -> not absent)
  // m3: last attended 2026-09-29 (raw 28d -> with 2026-10-20 holiday => 21d = 3w)
  // m4: never attended (remains in never_attended)
  const recs: AttendanceRecord[] = [
    { id: 'h1', memberId: '1', dateUTC: '2026-10-13', timestampUTC: '2026-10-13T17:00:00Z', recordedById: 'a1', recordedByName: 'admin' },
    { id: 'h2', memberId: '2', dateUTC: '2026-10-27', timestampUTC: '2026-10-27T17:00:00Z', recordedById: 'a1', recordedByName: 'admin' },
    { id: 'h3', memberId: '3', dateUTC: '2026-09-29', timestampUTC: '2026-09-29T17:00:00Z', recordedById: 'a1', recordedByName: 'admin' },
  ];
  const ref = '2026-10-27';
  const summaryMap = buildAttendanceSummaryMap(recs);

  // Without holiday: m1 is 2w, m3 is 1m, m4 is never_attended
  assert.deepEqual(computeAbsenceBucketCounts(members, recs, ref, summaryMap, []), {
    '1w': 0,
    '2w': 1,
    '3w': 0,
    '1m': 1,
    '2m': 0,
    never_attended: 1,
  });

  // With 2026-10-20 holiday: m1 moves to 1w, m3 moves to 3w, m4 remains never_attended
  assert.deepEqual(computeAbsenceBucketCounts(members, recs, ref, summaryMap, oneHoliday), {
    '1w': 1,
    '2w': 0,
    '3w': 1,
    '1m': 0,
    '2m': 0,
    never_attended: 1,
  });

  const oneWeekRows = filterMembersByExactAbsenceBucket(
    members,
    recs,
    { mode: '1w' },
    ref,
    summaryMap,
    oneHoliday
  );
  assert.equal(oneWeekRows.length, 1);
  assert.equal(oneWeekRows[0].member.id, '1');
  assert.equal(oneWeekRows[0].daysAbsent, 7);
  assert.equal(oneWeekRows[0].weeksAbsent, 1);
  assert.equal(oneWeekRows[0].skippedHolidaysCount, 1);

  assert.equal(
    filterMembersByExactAbsenceBucket(members, recs, { mode: '2w' }, ref, summaryMap, oneHoliday).length,
    0
  );

  // getDaysSinceLastAttendance & filterMembersByAbsenceDuration also respect holidayDates
  assert.equal(getDaysSinceLastAttendance('1', recs, ref), 14);
  assert.equal(getDaysSinceLastAttendance('1', recs, ref, oneHoliday), 7);
  assert.deepEqual(
    filterMembersByAbsenceDuration(members, recs, 14, ref, summaryMap, oneHoliday).map((r) => r.member.id),
    ['3']
  );

  // Cloud snapshot signature changes whenever holidayDates changes
  const baseSnap = { users, members, attendanceRecords: recs, holidayDates: [] };
  const withHolSnap = { users, members, attendanceRecords: recs, holidayDates: oneHoliday };
  const editedReasonSnap = {
    users,
    members,
    attendanceRecords: recs,
    holidayDates: [{ dateUTC: '2026-10-20', reason: 'رحلة الأسرة' }],
  };
  assert.notEqual(getCloudSnapshotSignature(baseSnap), getCloudSnapshotSignature(withHolSnap));
  assert.notEqual(getCloudSnapshotSignature(withHolSnap), getCloudSnapshotSignature(editedReasonSnap));
});

test('Special visitation supports open-ended duration, day/week/month custom duration formatting, and conversion', () => {
  assert.equal(convertSpecialDurationToDays(5, 'day'), 5);
  assert.equal(convertSpecialDurationToDays(2, 'week'), 14);
  assert.equal(convertSpecialDurationToDays(3, 'month'), 90);
  assert.equal(convertSpecialDurationToDays(0, 'day'), 1);

  assert.equal(
    formatSpecialDurationLabel({ durationDays: 0, isOpenEnded: true }),
    'مدة مفتوحة (لا نهائية)'
  );
  assert.equal(
    formatSpecialDurationLabel({ durationDays: 0 }),
    'مدة مفتوحة (لا نهائية)'
  );
  assert.equal(
    formatSpecialDurationLabel({ durationDays: 1, durationAmount: 1, durationUnit: 'day' }),
    'يوم واحد'
  );
  assert.equal(
    formatSpecialDurationLabel({ durationDays: 2, durationAmount: 2, durationUnit: 'day' }),
    'يومان'
  );
  assert.equal(
    formatSpecialDurationLabel({ durationDays: 5, durationAmount: 5, durationUnit: 'day' }),
    '5 أيام'
  );
  assert.equal(
    formatSpecialDurationLabel({ durationDays: 7, durationAmount: 1, durationUnit: 'week' }),
    'أسبوع واحد (7 أيام)'
  );
  assert.equal(
    formatSpecialDurationLabel({ durationDays: 14, durationAmount: 2, durationUnit: 'week' }),
    'أسبوعان (14 يوم)'
  );
  assert.equal(
    formatSpecialDurationLabel({ durationDays: 21, durationAmount: 3, durationUnit: 'week' }),
    '3 أسابيع (21 يوم)'
  );
  assert.equal(
    formatSpecialDurationLabel({ durationDays: 30, durationAmount: 1, durationUnit: 'month' }),
    'شهر واحد (30 يوم)'
  );
  assert.equal(
    formatSpecialDurationLabel({ durationDays: 60, durationAmount: 2, durationUnit: 'month' }),
    'شهران (60 يوم)'
  );
  assert.equal(
    formatSpecialDurationLabel({ durationDays: 90, durationAmount: 3, durationUnit: 'month' }),
    '3 شهور (90 يوم)'
  );
  // Legacy assignments without durationUnit
  assert.equal(formatSpecialDurationLabel({ durationDays: 14 }), 'أسبوعان (14 يوم)');
  assert.equal(formatSpecialDurationLabel({ durationDays: 30 }), 'شهر واحد (30 يوم)');
  assert.equal(formatSpecialDurationLabel({ durationDays: 10 }), '10 أيام');
});

test('Pinned special visitation assignments support adding/removing members, block duplicate auto-picks, and survive cycle resets', () => {
  const poolMembers: Member[] = [
    { id: 'm-1', fullName: 'مينا مجدي كامل', phone: '+201011111111', birthDate: '2000-01-01', gender: 'male', isVisited: false },
    { id: 'm-2', fullName: 'كيرلس سامي نادر', phone: '+201022222222', birthDate: '2000-02-02', gender: 'male', isVisited: false },
    { id: 'm-3', fullName: 'بيتر عادل فوزي', phone: '+201033333333', birthDate: '2000-03-03', gender: 'male', isVisited: false },
    { id: 'm-4', fullName: 'مارك هاني ثابت', phone: '+201044444444', birthDate: '2000-04-04', gender: 'male', isVisited: false },
  ];

  const pinnedAssignment: SpecialVisitationAssignment = {
    id: 'sp-pinned-1',
    servantId: 'm1',
    servantName: 'أبانوب جرجس',
    gender: 'male',
    assignedCount: 2,
    durationDays: 0,
    isOpenEnded: true,
    isPinned: true,
    startDate: '2026-11-01',
    createdAtUTC: '2026-11-01T10:00:00Z',
    members: [
      { memberId: 'm-1', memberName: 'مينا مجدي كامل', phone: '+201011111111', isVisited: true, visitTimestampUTC: '2026-11-05T12:00:00Z' },
      { memberId: 'm-2', memberName: 'كيرلس سامي نادر', phone: '+201022222222', isVisited: false },
    ],
  };

  const temporaryAssignment: SpecialVisitationAssignment = {
    id: 'sp-temp-1',
    servantId: 'm2',
    servantName: 'كيرلس مجدي',
    gender: 'male',
    assignedCount: 1,
    durationDays: 14,
    durationAmount: 2,
    durationUnit: 'week',
    isOpenEnded: false,
    isPinned: false,
    startDate: '2026-11-01',
    createdAtUTC: '2026-11-01T10:00:00Z',
    members: [
      { memberId: 'm-3', memberName: 'بيتر عادل فوزي', phone: '+201033333333', isVisited: false },
    ],
  };

  // 1. Add more members to pinned assignment (ignores duplicate m-1, appends m-4)
  const { updated: expanded, addedCount } = addMembersToSpecialAssignment(pinnedAssignment, [poolMembers[0], poolMembers[3]]);
  assert.equal(addedCount, 1);
  assert.equal(expanded.assignedCount, 3);
  assert.deepEqual(expanded.members.map((m) => m.memberId), ['m-1', 'm-2', 'm-4']);
  assert.equal(expanded.members[0].isVisited, true);
  assert.equal(expanded.members[2].isVisited, false);

  // 2. Remove a single member from pinned assignment
  const afterRemove = removeMemberFromSpecialAssignment(expanded, 'm-2');
  assert.equal(afterRemove.assignedCount, 2);
  assert.deepEqual(afterRemove.members.map((m) => m.memberId), ['m-1', 'm-4']);

  // 3. Pinned lookup map maps every member in a pinned assignment to its servant (and ignores unpinned)
  const pinnedMap = buildPinnedServantByMemberMap([afterRemove, temporaryAssignment]);
  assert.equal(pinnedMap.get('m-1')?.servantName, 'أبانوب جرجس');
  assert.equal(pinnedMap.get('m-4')?.servantName, 'أبانوب جرجس');
  assert.equal(pinnedMap.has('m-3'), false);

  // 4. Random auto-selection NEVER steals pinned members (even if isVisited is true on pinned member!)
  const autoPicked = selectMembersForSpecialAssignment({
    members: poolMembers,
    existingSpecialAssignments: [afterRemove],
    gender: 'male',
    count: 10,
    randomFn: () => 0.5,
  });
  assert.deepEqual(autoPicked.map((m) => m.id).sort(), ['m-2', 'm-3']);

  // 5. Explicit excludeMemberIds works alongside pinned protection
  const autoPickedExclude = selectMembersForSpecialAssignment({
    members: poolMembers,
    existingSpecialAssignments: [afterRemove],
    gender: 'male',
    count: 10,
    excludeMemberIds: ['m-2'],
    randomFn: () => 0.5,
  });
  assert.deepEqual(autoPickedExclude.map((m) => m.id), ['m-3']);

  // 6. Starting a new visitation cycle removes temporary assignments, preserves pinned ones, and resets isVisited to false
  const afterReset = resetSpecialAssignmentsForNewCycle([afterRemove, temporaryAssignment], '2026-12-03');
  assert.equal(afterReset.length, 1);
  assert.equal(afterReset[0].id, 'sp-pinned-1');
  assert.equal(afterReset[0].isPinned, true);
  assert.equal(afterReset[0].startDate, '2026-12-03');
  assert.deepEqual(afterReset[0].members.map((m) => [m.memberId, m.isVisited]), [
    ['m-1', false],
    ['m-4', false],
  ]);

  // 7. Cloud snapshot signature detects pinning & open-ended/unit duration changes
  const baseSnap = { users, members: poolMembers, specialAssignments: [temporaryAssignment] };
  const pinnedSnap = { users, members: poolMembers, specialAssignments: [{ ...temporaryAssignment, isPinned: true }] };
  const openSnap = { users, members: poolMembers, specialAssignments: [{ ...temporaryAssignment, isOpenEnded: true, durationDays: 0 }] };
  const monthSnap = { users, members: poolMembers, specialAssignments: [{ ...temporaryAssignment, durationDays: 60, durationAmount: 2, durationUnit: 'month' as const }] };
  assert.notEqual(getCloudSnapshotSignature(baseSnap), getCloudSnapshotSignature(pinnedSnap));
  assert.notEqual(getCloudSnapshotSignature(baseSnap), getCloudSnapshotSignature(openSnap));
  assert.notEqual(getCloudSnapshotSignature(baseSnap), getCloudSnapshotSignature(monthSnap));
});

test('Admin all-sector special visitation selects boys, girls, or both together seamlessly', () => {
  assert.equal(doesMemberMatchSector('male', 'all'), true);
  assert.equal(doesMemberMatchSector('female', 'all'), true);
  assert.equal(doesMemberMatchSector('male', 'male'), true);
  assert.equal(doesMemberMatchSector('female', 'male'), false);
  assert.equal(formatSpecialSectorLabel('all'), 'شباب وشابات');
  assert.equal(formatSpecialSectorLabel('male'), 'شباب');
  assert.equal(formatSpecialSectorLabel('female'), 'شابات');

  const mixedMembers: Member[] = [
    { id: 'b1', fullName: 'مينا عادل ثابت', phone: '+201011111111', birthDate: '2001-01-01', gender: 'male', isVisited: false },
    { id: 'g1', fullName: 'مريم هاني فوزي', phone: '+201022222222', birthDate: '2001-02-02', gender: 'female', isVisited: false },
    { id: 'b2', fullName: 'بيتر سامي كامل', phone: '+201033333333', birthDate: '2001-03-03', gender: 'male', isVisited: false },
    { id: 'g2', fullName: 'مارينا نبيل زكي', phone: '+201044444444', birthDate: '2001-04-04', gender: 'female', isVisited: false },
  ];

  // Manual pick with gender: 'all' keeps BOTH males and females
  const manualMixed = selectMembersForSpecialAssignment({
    members: mixedMembers,
    existingSpecialAssignments: [],
    gender: 'all',
    count: 2,
    manualMemberIds: ['b1', 'g1'],
  });
  assert.deepEqual(manualMixed.map((m) => m.id).sort(), ['b1', 'g1']);

  // Random pick with gender: 'all' draws from both genders
  const randomMixed = selectMembersForSpecialAssignment({
    members: mixedMembers,
    existingSpecialAssignments: [],
    gender: 'all',
    count: 4,
    randomFn: () => 0.5,
  });
  assert.equal(randomMixed.length, 4);
  assert.equal(randomMixed.some((m) => m.gender === 'male'), true);
  assert.equal(randomMixed.some((m) => m.gender === 'female'), true);
});

test('getMemberAttendanceStatusBadge shows present last week, days, weeks, months, holiday skipping, and never attended accurately', () => {
  const ref = '2026-12-01';
  const attRecs: AttendanceRecord[] = [
    { id: 'r1', memberId: 'm-present', dateUTC: '2026-12-01', timestampUTC: '2026-12-01T17:00:00Z', recordedById: 'a1', recordedByName: 'admin' },
    { id: 'r2', memberId: 'm-3days', dateUTC: '2026-11-28', timestampUTC: '2026-11-28T17:00:00Z', recordedById: 'a1', recordedByName: 'admin' },
    { id: 'r3', memberId: 'm-1week', dateUTC: '2026-11-24', timestampUTC: '2026-11-24T17:00:00Z', recordedById: 'a1', recordedByName: 'admin' },
    { id: 'r4', memberId: 'm-2weeks', dateUTC: '2026-11-17', timestampUTC: '2026-11-17T17:00:00Z', recordedById: 'a1', recordedByName: 'admin' },
    { id: 'r5', memberId: 'm-1month', dateUTC: '2026-11-03', timestampUTC: '2026-11-03T17:00:00Z', recordedById: 'a1', recordedByName: 'admin' },
    { id: 'r6', memberId: 'm-2months', dateUTC: '2026-10-06', timestampUTC: '2026-10-06T17:00:00Z', recordedById: 'a1', recordedByName: 'admin' },
  ];
  const summary = buildAttendanceSummaryMap(attRecs);

  const bPresent = getMemberAttendanceStatusBadge('m-present', attRecs, ref, summary);
  assert.equal(bPresent.status, 'present_recent');
  assert.equal(bPresent.label, 'حاضر في آخر أسبوع');

  const b3Days = getMemberAttendanceStatusBadge('m-3days', attRecs, ref, summary);
  assert.equal(b3Days.status, 'absent');
  assert.equal(b3Days.label, 'غائب منذ 3 أيام');

  const b1Week = getMemberAttendanceStatusBadge('m-1week', attRecs, ref, summary);
  assert.equal(b1Week.label, 'غائب منذ أسبوع');

  const b2Weeks = getMemberAttendanceStatusBadge('m-2weeks', attRecs, ref, summary);
  assert.equal(b2Weeks.label, 'غائب منذ أسبوعين');

  const b1Month = getMemberAttendanceStatusBadge('m-1month', attRecs, ref, summary);
  assert.equal(b1Month.label, 'غائب منذ شهر');

  const b2Months = getMemberAttendanceStatusBadge('m-2months', attRecs, ref, summary);
  assert.equal(b2Months.label, 'غائب منذ شهرين');

  const bNever = getMemberAttendanceStatusBadge('m-never', attRecs, ref, summary);
  assert.equal(bNever.status, 'never_attended');
  assert.equal(bNever.label, 'لم يحضر من قبل');

  // Holiday skipping: if 2026-11-24 was a holiday, m-2weeks (last attended 2026-11-17) is only 1 week absent!
  const bHolidayAdjusted = getMemberAttendanceStatusBadge('m-2weeks', attRecs, ref, summary, ['2026-11-24']);
  assert.equal(bHolidayAdjusted.label, 'غائب منذ أسبوع');
  assert.equal(bHolidayAdjusted.skippedHolidays, 1);
});

test('Auto-generation strictly excludes pinned & already-assigned members; pinned members can be unpinned, removed, or transferred flexibly', () => {
  const boys: Member[] = [
    { id: 'b1', fullName: 'مينا عادل ثابت', phone: '+201011111111', birthDate: '2001-01-01', gender: 'male', isVisited: false },
    { id: 'b2', fullName: 'بيتر سامي كامل', phone: '+201022222222', birthDate: '2001-02-02', gender: 'male', isVisited: false },
    { id: 'b3', fullName: 'كيرلس هاني فوزي', phone: '+201033333333', birthDate: '2001-03-03', gender: 'male', isVisited: false },
    { id: 'b4', fullName: 'أبانوب نبيل زكي', phone: '+201044444444', birthDate: '2001-04-04', gender: 'male', isVisited: false },
    { id: 'b5', fullName: 'جورج ماهر شكري', phone: '+201055555555', birthDate: '2001-05-05', gender: 'male', isVisited: false },
  ];

  // Servant A has b1 & b2 PINNED; Servant B has b3 temporarily assigned (non-pinned)
  const spA: SpecialVisitationAssignment = {
    id: 'sp-a',
    servantId: 'srv-a',
    servantName: 'خادم أول',
    gender: 'male',
    assignedCount: 2,
    durationDays: 0,
    isOpenEnded: true,
    isPinned: true,
    startDate: '2026-12-01',
    createdAtUTC: '2026-12-01T10:00:00Z',
    members: [
      { memberId: 'b1', memberName: boys[0].fullName, phone: boys[0].phone, isVisited: false, isPinned: true },
      { memberId: 'b2', memberName: boys[1].fullName, phone: boys[1].phone, isVisited: false, isPinned: true },
    ],
  };
  const spB: SpecialVisitationAssignment = {
    id: 'sp-b',
    servantId: 'srv-b',
    servantName: 'خادم ثاني',
    gender: 'male',
    assignedCount: 1,
    durationDays: 7,
    isOpenEnded: false,
    isPinned: false,
    startDate: '2026-12-01',
    createdAtUTC: '2026-12-01T10:00:00Z',
    members: [
      { memberId: 'b3', memberName: boys[2].fullName, phone: boys[2].phone, isVisited: false, isPinned: false },
    ],
  };

  // 1. Pool stats accurately count 2 eligible (b4, b5), 2 pinned excluded (b1, b2), 1 assigned excluded (b3)
  const stats = getRandomEligiblePoolStats({
    members: boys,
    existingSpecialAssignments: [spA, spB],
    gender: 'male',
  });
  assert.deepEqual(stats, { eligibleCount: 2, pinnedExcludedCount: 2, assignedExcludedCount: 1 });

  // 2. Random auto-generation asking for 5 members ONLY returns b4 & b5 — NEVER steals pinned (b1, b2) or assigned (b3)!
  const autoSelected = selectMembersForSpecialAssignment({
    members: boys,
    existingSpecialAssignments: [spA, spB],
    gender: 'male',
    count: 5,
    randomFn: () => 0.5,
  });
  assert.deepEqual(autoSelected.map((m) => m.id).sort(), ['b4', 'b5']);

  // 3. Unpinning b2 individually from spA leaves b1 pinned, makes b2 unpinned
  const { updated: spAAfterUnpin, nextMemberPinned } = toggleMemberPinnedInSpecialAssignment(spA, 'b2');
  assert.equal(nextMemberPinned, false);
  assert.equal(spAAfterUnpin.isPinned, true); // b1 is still pinned
  assert.equal(isSpecialMemberPinned(spAAfterUnpin, spAAfterUnpin.members[0]), true);
  assert.equal(isSpecialMemberPinned(spAAfterUnpin, spAAfterUnpin.members[1]), false);

  // Cycle reset keeps ONLY individually-pinned b1 and drops unpinned b2 & spB
  const afterCycle = resetSpecialAssignmentsForNewCycle([spAAfterUnpin, spB], '2026-12-10');
  assert.equal(afterCycle.length, 1);
  assert.deepEqual(afterCycle[0].members.map((m) => m.memberId), ['b1']);

  // 4. Transferring pinned member b1 directly from Servant A to Servant B removes b1 from Servant A and attaches to Servant B
  const transferred = transferMemberBetweenSpecialAssignments({
    assignments: [spA, spB],
    sourceAssignmentId: 'sp-a',
    member: boys[0],
    targetServant: { id: 'srv-b', fullName: 'خادم ثاني', role: 'servant', gender: 'male' },
    keepPinned: true,
    todayDate: '2026-12-06',
    nowISO: '2026-12-06T12:00:00Z',
  });
  assert.equal(transferred.moved, true);
  const newSpA = transferred.assignments.find((a) => a.id === 'sp-a');
  const newSpB = transferred.assignments.find((a) => a.id === 'sp-b');
  assert.deepEqual(newSpA?.members.map((m) => m.memberId), ['b2']);
  assert.deepEqual(newSpB?.members.map((m) => m.memberId).sort(), ['b1', 'b3']);
  assert.equal(
    isSpecialMemberPinned(newSpB!, newSpB!.members.find((m) => m.memberId === 'b1')!),
    true
  );
  assert.equal(
    isSpecialMemberPinned(newSpB!, newSpB!.members.find((m) => m.memberId === 'b3')!),
    false
  );

  // 5. Transferring the LAST member (b2) out of Servant A deletes empty source assignment and creates a new assignment for Servant C
  const transferredLast = transferMemberBetweenSpecialAssignments({
    assignments: transferred.assignments,
    sourceAssignmentId: 'sp-a',
    member: boys[1],
    targetServant: { id: 'srv-c', fullName: 'خادم ثالث', role: 'servant', gender: 'male' },
    keepPinned: true,
    todayDate: '2026-12-06',
    nowISO: '2026-12-06T12:05:00Z',
  });
  assert.equal(transferredLast.moved, true);
  assert.equal(transferredLast.assignments.some((a) => a.id === 'sp-a'), false);
  const spC = transferredLast.assignments.find((a) => a.servantId === 'srv-c');
  assert.ok(spC);
  assert.equal(spC!.isPinned, true);
  assert.deepEqual(spC!.members.map((m) => m.memberId), ['b2']);

  // 6. Manual reassignment helper cleanly strips moved members from previous assignments
  const afterManualStrip = removeMembersFromOtherAssignments(transferredLast.assignments, new Set(['b2']));
  assert.equal(afterManualStrip.some((a) => a.servantId === 'srv-c'), false);
});

test('filterManualSelectableMembers hides pinned members by default, reveals them on unpin, and supports explicit showPinned toggle', () => {
  const boys: Member[] = [
    { id: 'b1', fullName: 'أبانوب سامي جرجس', phone: '+201011111111', birthDate: '2001-01-01', gender: 'male', isVisited: false },
    { id: 'b2', fullName: 'كيرلس هاني فوزي', phone: '+201022222222', birthDate: '2001-02-02', gender: 'male', isVisited: false },
    { id: 'b3', fullName: 'جورج ماهر شكري', phone: '+201033333333', birthDate: '2001-03-03', gender: 'male', isVisited: false },
  ];
  const spA: SpecialVisitationAssignment = {
    id: 'sp-a',
    servantId: 'srv-a',
    servantName: 'خادم أول',
    gender: 'male',
    assignedCount: 2,
    durationDays: 0,
    isOpenEnded: true,
    isPinned: true,
    startDate: '2026-12-01',
    createdAtUTC: '2026-12-01T10:00:00Z',
    members: [
      { memberId: 'b1', memberName: boys[0].fullName, phone: boys[0].phone, isVisited: false, isPinned: true },
      { memberId: 'b2', memberName: boys[1].fullName, phone: boys[1].phone, isVisited: false, isPinned: true },
    ],
  };

  // 1. Default (showPinned = false): pinned b1 & b2 are HIDDEN; only unpinned b3 appears
  const hiddenDefault = filterManualSelectableMembers({
    members: boys,
    existingSpecialAssignments: [spA],
    gender: 'male',
  });
  assert.deepEqual(hiddenDefault.eligibleMembers.map((m) => m.id), ['b3']);
  assert.equal(hiddenDefault.hiddenPinnedCount, 2);
  assert.equal(hiddenDefault.totalPinnedInPoolCount, 2);

  // 2. When admin toggles showPinned = true: ALL 3 appear (b1, b2, b3), hiddenPinnedCount = 0
  const shownExplicit = filterManualSelectableMembers({
    members: boys,
    existingSpecialAssignments: [spA],
    gender: 'male',
    showPinned: true,
  });
  assert.deepEqual(shownExplicit.eligibleMembers.map((m) => m.id), ['b1', 'b2', 'b3']);
  assert.equal(shownExplicit.hiddenPinnedCount, 0);
  assert.equal(shownExplicit.totalPinnedInPoolCount, 2);

  // 3. After unpinning b2 individually: b2 IMMEDIATELY reappears even with showPinned = false while b1 stays hidden!
  const { updated: spAAfterUnpin } = toggleMemberPinnedInSpecialAssignment(spA, 'b2');
  const afterUnpin = filterManualSelectableMembers({
    members: boys,
    existingSpecialAssignments: [spAAfterUnpin],
    gender: 'male',
    showPinned: false,
  });
  assert.deepEqual(afterUnpin.eligibleMembers.map((m) => m.id), ['b2', 'b3']);
  assert.equal(afterUnpin.hiddenPinnedCount, 1);
  assert.equal(afterUnpin.totalPinnedInPoolCount, 1);
});

test('prioritizeUserSpecialAssignments places logged-in admin assignments strictly first by ID or normalized Arabic name', () => {
  const mkAssign = (
    id: string,
    servantName: string,
    servantId?: string
  ): SpecialVisitationAssignment => ({
    id,
    servantId,
    servantName,
    gender: 'all',
    assignedCount: 1,
    durationDays: 7,
    startDate: '2026-12-01',
    createdAtUTC: '2026-12-01T10:00:00Z',
    members: [],
  });

  const adminUser = { id: 'admin-42', fullName: 'أبانوب مجدي كامل' };
  const list: SpecialVisitationAssignment[] = [
    mkAssign('sa-1', 'كيرلس هاني', 'srv-1'),
    mkAssign('sa-2', 'مريم عادل', 'srv-2'),
    mkAssign('sa-admin-by-name', 'ابانوب مجدي كامل'), // no servantId, normalized hamza match
    mkAssign('sa-3', 'بيشوي سامي', 'srv-3'),
    mkAssign('sa-admin-by-id', 'أبانوب مجدي (اسم قديم)', 'admin-42'), // exact servantId match
  ];

  assert.equal(doesSpecialAssignmentBelongToUser(list[0], adminUser), false);
  assert.equal(doesSpecialAssignmentBelongToUser(list[2], adminUser), true);
  assert.equal(doesSpecialAssignmentBelongToUser(list[4], adminUser), true);
  assert.equal(doesSpecialAssignmentBelongToUser(list[2], null), false);

  const res = prioritizeUserSpecialAssignments(list, adminUser);
  assert.deepEqual(
    res.ownAssignments.map((a) => a.id),
    ['sa-admin-by-name', 'sa-admin-by-id']
  );
  assert.deepEqual(
    res.otherAssignments.map((a) => a.id),
    ['sa-1', 'sa-2', 'sa-3']
  );
  assert.deepEqual(
    res.ordered.map((a) => a.id),
    ['sa-admin-by-name', 'sa-admin-by-id', 'sa-1', 'sa-2', 'sa-3']
  );
  // Original array must not be mutated
  assert.deepEqual(
    list.map((a) => a.id),
    ['sa-1', 'sa-2', 'sa-admin-by-name', 'sa-3', 'sa-admin-by-id']
  );

  // Admin with no personal assignment keeps all others intact
  const noOwn = prioritizeUserSpecialAssignments(list, { id: 'admin-99', fullName: 'مسؤول آخر' });
  assert.equal(noOwn.ownAssignments.length, 0);
  assert.equal(noOwn.otherAssignments.length, 5);
  assert.deepEqual(
    noOwn.ordered.map((a) => a.id),
    list.map((a) => a.id)
  );
});

test('mergeMembersForSync preserves concurrent new members, dedupes normalized Arabic names, respects tombstones, and honors replaceMembers', () => {
  const mA: Member = { id: 'm1', fullName: 'أحمد إبراهيم علي', phone: '+201011111111', birthDate: '2000-01-01', gender: 'male', isVisited: false };
  const mNewRemote: Member = { id: 'm-new', fullName: 'انسطاسيا ايليا ابراهيم', phone: '+249911111111', birthDate: '2002-05-05', gender: 'female', isVisited: false };
  const mDeleted: Member = { id: 'm-del', fullName: 'شخص محذوف', phone: '01200000000', birthDate: '', gender: 'male', isVisited: false };

  // Remote has newly registered member; stale local device only has m1 + edited phone -> BOTH must survive!
  const merged = mergeMembersForSync({
    localMembers: [{ ...mA, phone: '+201022222222' }, mDeleted],
    remoteMembers: [mA, mNewRemote, mDeleted],
    deletedMemberIds: ['m-del'],
    replaceMembers: false,
  });
  assert.deepEqual(merged.map((m) => m.id).sort(), ['m-new', 'm1']);
  assert.equal(merged.find((m) => m.id === 'm1')?.phone, '+201022222222');

  // Normalized Arabic name dedupe keeps richest phone/birthDate/stage when local lacks them
  const dupMerged = mergeMembersForSync({
    localMembers: [{ id: 'm-local-dup', fullName: 'احمد ابراهيم علي', phone: '—', birthDate: '', gender: 'male', isVisited: false }],
    remoteMembers: [{ ...mA, stage: 'خريج' }],
  });
  assert.equal(dupMerged.length, 1);
  assert.equal(dupMerged[0].id, 'm-local-dup');
  assert.equal(dupMerged[0].phone, '+201011111111');
  assert.equal(dupMerged[0].birthDate, '2000-01-01');
  assert.equal(dupMerged[0].stage, 'خريج');

  // Intentional replaceMembers replaces remote completely
  const replaced = mergeMembersForSync({
    localMembers: [mA],
    remoteMembers: [mA, mNewRemote],
    replaceMembers: true,
  });
  assert.deepEqual(replaced.map((m) => m.id), ['m1']);
});

test('mergeAttendanceForSync preserves concurrent check-ins across devices while respecting attendance and member tombstones', () => {
  const rRemote: AttendanceRecord = {
    id: 'att-r1',
    memberId: 'm1',
    dateUTC: '2026-12-29',
    timestampUTC: '2026-12-29T18:25:59.000Z',
    recordedById: 'srv1',
    recordedByName: 'جيد نشأت',
  };
  const rLocal: AttendanceRecord = {
    id: 'att-l1',
    memberId: 'm2',
    dateUTC: '2026-12-29',
    timestampUTC: '2026-12-29T18:26:53.000Z',
    recordedById: 'srv2',
    recordedByName: 'لافين رضا',
  };
  const rUnchecked: AttendanceRecord = {
    id: 'att-del',
    memberId: 'm3',
    dateUTC: '2026-12-29',
    timestampUTC: '2026-12-29T18:20:00.000Z',
    recordedById: 'srv1',
    recordedByName: 'جيد نشأت',
  };
  const rOfDeletedMember: AttendanceRecord = {
    id: 'att-m4',
    memberId: 'm-deleted',
    dateUTC: '2026-12-29',
    timestampUTC: '2026-12-29T18:10:00.000Z',
    recordedById: 'srv1',
    recordedByName: 'جيد نشأت',
  };

  const merged = mergeAttendanceForSync({
    localRecords: [rLocal],
    remoteRecords: [rRemote, rUnchecked, rOfDeletedMember],
    deletedAttendanceKeys: ['m3::2026-12-29'],
    deletedMemberIds: ['m-deleted'],
  });
  assert.deepEqual(merged.map((r) => r.id), ['att-l1', 'att-r1']);
});

test('evaluateNotificationChannels separates Telegram and WhatsApp delivery cleanly and reads persistedMember + lastUpdated', () => {
  // Telegram succeeded, WhatsApp NOT configured -> MUST report telegramDelivered=true, whatsappDelivered=false, whatsappConfigured=false
  const tgOnly = evaluateNotificationChannels({
    ok: true,
    provider: 'telegram',
    telegramSent: 2,
    whatsappSent: 0,
    whatsappConfigured: false,
    persistedMember: true,
    lastUpdated: '1798569000000',
    errors: [],
  });
  assert.equal(tgOnly.telegramDelivered, true);
  assert.equal(tgOnly.whatsappDelivered, false);
  assert.equal(tgOnly.whatsappConfigured, false);
  assert.equal(tgOnly.telegramSent, 2);
  assert.equal(tgOnly.persistedMember, true);
  assert.equal(tgOnly.lastUpdated, '1798569000000');

  // Both channels succeeded
  const bothOk = evaluateNotificationChannels({
    ok: true,
    provider: 'telegram+whatsapp',
    telegramSent: 3,
    whatsappSent: 1,
    whatsappConfigured: true,
    welcomeSent: true,
    persistedMember: true,
    lastUpdated: '1798569000001',
    errors: [],
  }, 1);
  assert.equal(bothOk.telegramDelivered, true);
  assert.equal(bothOk.whatsappDelivered, true);
  assert.equal(bothOk.whatsappConfigured, true);
  assert.equal(bothOk.welcomeSent, true);

  // WhatsApp configured but provider returned HTTP error
  const waFailed = evaluateNotificationChannels({
    ok: true,
    provider: 'telegram',
    telegramSent: 1,
    whatsappSent: 0,
    whatsappConfigured: true,
    errors: ['greenapi:249911382966@c.us:HTTP 401 unauthorized'],
  }, 1);
  assert.equal(waFailed.telegramDelivered, true);
  assert.equal(waFailed.whatsappDelivered, false);
  assert.equal(waFailed.whatsappConfigured, true);
  assert.match(waFailed.whatsappError, /401/);

  // Null/network failure
  const missing = evaluateNotificationChannels(null);
  assert.equal(missing.telegramDelivered, false);
  assert.equal(missing.whatsappDelivered, false);
  assert.equal(missing.telegramError, 'no_response');
});
