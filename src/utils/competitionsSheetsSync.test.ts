import assert from 'node:assert/strict';
import test from 'node:test';
import {
  extractCompetitionsSheetsPayload,
  mergeCompetitionsDbs,
  type SyncableCompetitionsDb,
} from './competitionsSheetsSync.ts';

function baseDb(overrides: Partial<SyncableCompetitionsDb> = {}): SyncableCompetitionsDb {
  return {
    version: 1,
    updatedAt: '2026-12-22T10:00:00.000Z',
    adminClaimed: true,
    series: [],
    competitions: [],
    questions: [],
    users: [
      {
        id: 'admin-primary',
        fullName: 'جرجس سمير',
        phone: '',
        rawPhone: '',
        passwordHash: 'salt:hash',
        role: 'admin',
        isPrimaryAdmin: true,
        isActive: true,
        createdAt: '2026-12-20T10:00:00.000Z',
        updatedAt: '2026-12-20T10:00:00.000Z',
      },
    ],
    attempts: [],
    supportTickets: [],
    auditLogs: [],
    imports: [],
    settings: {
      supportWhatsAppNumber: '',
      supportWelcomeText: 'أهلاً',
    },
    ...overrides,
  };
}

test('mergeCompetitionsDbs brings newly added admin from Google Sheets onto a fresh phone', () => {
  const phoneLocal = baseDb();
  const sheetsRemote = baseDb({
    version: 4,
    updatedAt: '2026-12-22T11:00:00.000Z',
    users: [
      ...phoneLocal.users,
      {
        id: 'admin-2',
        fullName: 'مينا عادل فوزي',
        phone: '201012345678',
        rawPhone: '01012345678',
        passwordHash: 'salt2:hash2',
        role: 'admin',
        isPrimaryAdmin: false,
        isActive: true,
        createdAt: '2026-12-22T10:55:00.000Z',
        updatedAt: '2026-12-22T10:55:00.000Z',
      },
    ],
  });

  const merged = mergeCompetitionsDbs(phoneLocal, sheetsRemote);
  assert.equal(merged.users.length, 2);
  assert.ok(merged.users.some((u) => u.fullName === 'مينا عادل فوزي' && u.role === 'admin'));
  assert.ok(merged.users.some((u) => u.isPrimaryAdmin));
});

test('mergeCompetitionsDbs keeps newer password/role updates and honors tombstones', () => {
  const local = baseDb({
    updatedAt: '2026-12-22T10:00:00.000Z',
    users: [
      ...baseDb().users,
      {
        id: 'user-1',
        fullName: 'بيتر نبيل سمير',
        phone: '201200000000',
        rawPhone: '01200000000',
        passwordHash: 'old:hash',
        role: 'participant',
        isActive: true,
        createdAt: '2026-12-21T10:00:00.000Z',
        updatedAt: '2026-12-21T10:00:00.000Z',
      },
    ],
    competitions: [
      {
        id: 'comp-del',
        seriesId: 's1',
        title: 'محذوفة',
        partNumber: 1,
        description: '',
        slug: 'deleted-part',
        status: 'draft',
        maxAttempts: 1,
        showCorrectAnswersAfterSubmit: true,
        timerMinutes: null,
        publishedAt: null,
        createdAt: '2026-12-21T10:00:00.000Z',
        updatedAt: '2026-12-21T10:00:00.000Z',
      },
    ],
  });

  const remote = baseDb({
    updatedAt: '2026-12-22T12:00:00.000Z',
    users: [
      ...baseDb().users,
      {
        id: 'user-1',
        fullName: 'بيتر نبيل سمير',
        phone: '201200000000',
        rawPhone: '01200000000',
        passwordHash: 'new:hash',
        role: 'admin',
        isActive: true,
        createdAt: '2026-12-21T10:00:00.000Z',
        updatedAt: '2026-12-22T12:00:00.000Z',
      },
    ],
    deletedIds: {
      'comp-del': '2026-12-22T11:30:00.000Z',
      'admin-primary': '2026-12-22T12:00:00.000Z', // must stay protected
    },
  });

  const merged = mergeCompetitionsDbs(local, remote);
  const upgraded = merged.users.find((u) => u.id === 'user-1');
  assert.equal(upgraded?.role, 'admin');
  assert.equal(upgraded?.passwordHash, 'new:hash');
  assert.equal(merged.competitions.length, 0);
  assert.ok(merged.users.some((u) => u.id === 'admin-primary'));
});

test('extractCompetitionsSheetsPayload rejects Attendance DB payload safely', () => {
  const attendanceResponse = {
    ok: true,
    lastUpdated: '12345',
    data: { members: [], attendanceRecords: [] },
  };
  const parsed = extractCompetitionsSheetsPayload(attendanceResponse);
  assert.equal(parsed.supported, false);
  assert.equal(parsed.data, null);

  const compEmpty = extractCompetitionsSheetsPayload({
    ok: true,
    scope: 'competitions',
    lastUpdated: '',
    data: null,
  });
  assert.equal(compEmpty.supported, true);
  assert.equal(compEmpty.data, null);

  const compPopulated = extractCompetitionsSheetsPayload({
    ok: true,
    scope: 'competitions',
    lastUpdated: '99999',
    data: baseDb(),
  });
  assert.equal(compPopulated.supported, true);
  assert.equal(compPopulated.lastUpdated, '99999');
  assert.equal(compPopulated.data?.users.length, 1);
});

test('mergeCompetitionsDbs keeps local promotion on timestamp tie and permanently blocks deleted users even with clock skew', () => {
  const local = baseDb({
    updatedAt: '2026-12-24T12:00:00.000Z',
    users: [
      ...baseDb().users,
      {
        id: 'promoted-1',
        fullName: 'بيشوي عادل',
        phone: '201011111111',
        rawPhone: '01011111111',
        passwordHash: 'h1',
        role: 'admin',
        isActive: true,
        createdAt: '2026-12-20T10:00:00.000Z',
        updatedAt: '2026-12-24T12:00:00.000Z',
      },
    ],
    deletedIds: {
      'deleted-user-1': '2026-12-24T12:00:00.000Z',
    },
  });

  const staleRemote = baseDb({
    updatedAt: '2026-12-24T12:00:00.000Z',
    users: [
      ...baseDb().users,
      {
        id: 'promoted-1',
        fullName: 'بيشوي عادل',
        phone: '201011111111',
        rawPhone: '01011111111',
        passwordHash: 'h1',
        role: 'participant',
        isActive: true,
        createdAt: '2026-12-20T10:00:00.000Z',
        updatedAt: '2026-12-24T12:00:00.000Z',
      },
      {
        id: 'deleted-user-1',
        fullName: 'محذوف نهائياً',
        phone: '201022222222',
        rawPhone: '01022222222',
        passwordHash: 'h2',
        role: 'participant',
        isActive: true,
        createdAt: '2026-12-20T10:00:00.000Z',
        // Simulates a device whose clock is ahead by 10 minutes
        updatedAt: '2026-12-24T12:10:00.000Z',
      },
    ],
  });

  const merged = mergeCompetitionsDbs(local, staleRemote);
  assert.equal(merged.users.find((u) => u.id === 'promoted-1')?.role, 'admin');
  assert.equal(merged.users.some((u) => u.id === 'deleted-user-1'), false);
  assert.ok(merged.users.some((u) => u.fullName === 'جرجس سمير'));
});

test('mergeCompetitionsDbs keeps ONLY phone-less جرجس سمير primary and permanently deletes u-primary (01000000001)', () => {
  const realPrimary = {
    id: 'usr-adm-primary',
    fullName: 'جرجس سمير',
    phone: 'admin-primary-gerges',
    rawPhone: '',
    passwordHash: 'h0',
    role: 'admin' as const,
    isPrimaryAdmin: true,
    isActive: true,
    createdAt: '2026-12-20T10:00:00.000Z',
    updatedAt: '2026-12-20T10:00:00.000Z',
  };
  const dup = {
    id: 'u-primary',
    fullName: 'جرجس سمير',
    phone: '201000000001',
    rawPhone: '01000000001',
    passwordHash: 'h1',
    role: 'admin' as const,
    isPrimaryAdmin: true,
    isActive: true,
    createdAt: '2026-12-20T10:00:00.000Z',
    updatedAt: '2026-12-20T10:00:00.000Z',
  };

  // Without tombstone: only usr-adm-primary has isPrimaryAdmin === true
  const normalized = mergeCompetitionsDbs(
    baseDb({ users: [realPrimary, dup] }),
    baseDb({ users: [realPrimary, dup] })
  );
  assert.equal(normalized.users.find((u) => u.id === 'usr-adm-primary')?.isPrimaryAdmin, true);
  assert.equal(normalized.users.find((u) => u.id === 'u-primary')?.isPrimaryAdmin, false);

  // With tombstone: u-primary is permanently deleted while usr-adm-primary stays intact
  const deleted = mergeCompetitionsDbs(
    baseDb({ users: [realPrimary], deletedIds: { 'u-primary': '2026-12-25T12:00:00.000Z' } }),
    baseDb({ users: [realPrimary, dup] })
  );
  assert.equal(deleted.users.some((u) => u.id === 'u-primary'), false);
  assert.equal(deleted.users.some((u) => u.id === 'usr-adm-primary'), true);
});

