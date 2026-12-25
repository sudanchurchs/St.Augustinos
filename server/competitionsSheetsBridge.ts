import type { CompetitionsDatabase } from '../src/types/competitions.ts';
import {
  DEFAULT_COMPETITIONS_SHEETS_URL,
  fetchCompetitionsFromSheets,
  mergeCompetitionsDbs,
  pingCompetitionsSheets,
  pushCompetitionsToSheets,
  type SyncableCompetitionsDb,
} from '../src/utils/competitionsSheetsSync.ts';
import {
  loadCompetitionsDb,
  registerCompetitionsDbSavedHook,
  saveCompetitionsDb,
} from './competitionsDb.ts';

const POLL_INTERVAL_MS = 3000;
const RETRY_DELAYS_MS = [2000, 5000, 12000, 30000];
const ALLOWED_SHEETS_HOSTS = new Set([
  'script.google.com',
  'script.googleusercontent.com',
]);

let started = false;
let pollTimer: NodeJS.Timeout | null = null;
let retryTimer: NodeJS.Timeout | null = null;
let retryAttempt = 0;

let inFlightPull: Promise<boolean> | null = null;
let inFlightPush = false;
let hasPendingPush = false;
let pendingPushSnapshot: CompetitionsDatabase | null = null;

let hasInitialPullCompleted = false;
let lastPullAt = 0;
let lastKnownRemoteTs = '';

function resolveServerSheetsUrl(): string | null {
  if (process.env.COMPETITIONS_DISABLE_SHEETS_SYNC === '1') {
    return null;
  }
  const candidate = String(
    process.env.COMPETITIONS_SHEETS_URL || DEFAULT_COMPETITIONS_SHEETS_URL
  ).trim();
  if (!candidate) return null;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'https:') return null;
    if (!ALLOWED_SHEETS_HOSTS.has(parsed.hostname.toLowerCase())) return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

export function isSheetsSyncEnabled(): boolean {
  return resolveServerSheetsUrl() !== null;
}

function toSyncable(db: CompetitionsDatabase): SyncableCompetitionsDb {
  return {
    version: Number(db.version) || 0,
    updatedAt: db.updatedAt || '2026-01-01T00:00:00.000Z',
    adminClaimed: Boolean(db.adminClaimed),
    series: Array.isArray(db.series) ? db.series : [],
    competitions: Array.isArray(db.competitions) ? db.competitions : [],
    questions: Array.isArray(db.questions) ? db.questions : [],
    users: Array.isArray(db.users) ? db.users : [],
    attempts: Array.isArray(db.attempts) ? db.attempts : [],
    supportTickets: Array.isArray(db.supportTickets) ? db.supportTickets : [],
    auditLogs: Array.isArray(db.auditLogs) ? db.auditLogs : [],
    imports: Array.isArray(db.imports) ? db.imports : [],
    settings: db.settings || {
      supportWhatsAppNumber: '',
      supportWelcomeText: '',
    },
    settingsUpdatedAt: db.settingsUpdatedAt || db.updatedAt || '2026-01-01T00:00:00.000Z',
    deletedIds: db.deletedIds || {},
  };
}

function cloneDb(db: CompetitionsDatabase): CompetitionsDatabase {
  return JSON.parse(JSON.stringify(db)) as CompetitionsDatabase;
}

export function computeDbSyncSignature(db: CompetitionsDatabase | SyncableCompetitionsDb): string {
  const users = [...(db.users || [])]
    .sort((a, b) => a.id.localeCompare(b.id))
    .map(
      (u) =>
        `${u.id}|${u.fullName}|${u.phone}|${u.rawPhone}|${u.role}|${u.isPrimaryAdmin ? 1 : 0}|${u.isActive ? 1 : 0}|${u.isImportedPlaceholder ? 1 : 0}|${u.passwordHash}|${u.updatedAt}`
    )
    .join(';');

  const series = [...(db.series || [])]
    .sort((a, b) => a.id.localeCompare(b.id))
    .map((s) => `${s.id}|${s.title}|${s.status}|${s.sortOrder}|${s.updatedAt}`)
    .join(';');

  const comps = [...(db.competitions || [])]
    .sort((a, b) => a.id.localeCompare(b.id))
    .map((c) => `${c.id}|${c.seriesId}|${c.title}|${c.slug}|${c.status}|${c.updatedAt}`)
    .join(';');

  const questions = [...(db.questions || [])]
    .sort((a, b) => a.id.localeCompare(b.id))
    .map(
      (q) =>
        `${q.id}|${q.competitionId}|${q.sortOrder}|${q.points}|${(q as { updatedAt?: string }).updatedAt || ''}|${q.text.length}`
    )
    .join(';');

  const attempts = [...(db.attempts || [])]
    .sort((a, b) => a.id.localeCompare(b.id))
    .map(
      (a) =>
        `${a.id}|${a.status}|${a.score}|${a.totalPoints}|${a.percentage}|${a.antiCheatLocked ? 1 : 0}|${a.submittedAt || ''}|${a.lastSavedAt || ''}`
    )
    .join(';');

  const tickets = [...(db.supportTickets || [])]
    .sort((a, b) => a.id.localeCompare(b.id))
    .map((t) => `${t.id}|${t.status}|${t.updatedAt}`)
    .join(';');

  const deleted = Object.entries(db.deletedIds || {})
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, v]) => `${k}:${v}`)
    .join(',');

  const settingsPart = `${db.settings?.supportWhatsAppNumber || ''}|${db.settings?.supportWelcomeText || ''}|${db.settingsUpdatedAt || ''}`;

  return [
    `adm:${db.adminClaimed ? 1 : 0}`,
    `u:${users}`,
    `s:${series}`,
    `c:${comps}`,
    `q:${questions}`,
    `a:${attempts}`,
    `t:${tickets}`,
    `d:${deleted}`,
    `cfg:${settingsPart}`,
  ].join('#');
}

function schedulePushRetry(): void {
  if (retryTimer) return;
  const delay = RETRY_DELAYS_MS[Math.min(retryAttempt, RETRY_DELAYS_MS.length - 1)];
  retryAttempt += 1;
  retryTimer = setTimeout(() => {
    retryTimer = null;
    if (hasPendingPush && !pendingPushSnapshot) {
      pendingPushSnapshot = cloneDb(loadCompetitionsDb());
    }
    void flushPushQueue();
  }, delay);
  retryTimer.unref?.();
}

async function flushPushQueue(): Promise<void> {
  if (inFlightPush) return;
  const url = resolveServerSheetsUrl();
  if (!url) return;
  if (!pendingPushSnapshot) return;

  inFlightPush = true;
  if (retryTimer) {
    clearTimeout(retryTimer);
    retryTimer = null;
  }

  try {
    while (pendingPushSnapshot) {
      const snapshot = pendingPushSnapshot;
      pendingPushSnapshot = null;

      const res = await pushCompetitionsToSheets(toSyncable(snapshot), url);
      if (res.ok) {
        retryAttempt = 0;
        hasPendingPush = pendingPushSnapshot !== null;
        if (res.lastUpdated) {
          lastKnownRemoteTs = res.lastUpdated;
        }
        lastPullAt = Date.now();
        hasInitialPullCompleted = true;

        // Only fold back remote merged state when no newer local mutation is queued
        if (!pendingPushSnapshot && res.mergedData) {
          const currentLocal = loadCompetitionsDb();
          const merged = mergeCompetitionsDbs(toSyncable(currentLocal), res.mergedData);
          if (computeDbSyncSignature(currentLocal) !== computeDbSyncSignature(merged)) {
            saveCompetitionsDb(merged as CompetitionsDatabase, { skipSheetsPush: true });
          }
        }
      } else if (res.retryable) {
        // Put the latest state back into the queue and retry with backoff
        if (!pendingPushSnapshot) {
          pendingPushSnapshot = cloneDb(loadCompetitionsDb());
        }
        hasPendingPush = true;
        schedulePushRetry();
        break;
      } else {
        // Non-retryable (e.g. older Apps Script without comp_save support)
        hasPendingPush = false;
        break;
      }
    }
  } finally {
    inFlightPush = false;
  }
}

export function scheduleServerSheetsPush(db: CompetitionsDatabase): void {
  if (!resolveServerSheetsUrl()) return;
  hasPendingPush = true;
  pendingPushSnapshot = cloneDb(db);
  void flushPushQueue();
}

export async function pullCompetitionsFromSheetsServer(force = false): Promise<boolean> {
  const url = resolveServerSheetsUrl();
  if (!url) return false;
  if (inFlightPush) return false;
  if (inFlightPull) return inFlightPull;

  const task = (async (): Promise<boolean> => {
    try {
      if (!force && lastKnownRemoteTs) {
        const ping = await pingCompetitionsSheets(url);
        if (!ping || !ping.supported) {
          return false;
        }
        if (ping.lastUpdated && ping.lastUpdated === lastKnownRemoteTs) {
          lastPullAt = Date.now();
          hasInitialPullCompleted = true;
          return false;
        }
      }

      const remote = await fetchCompetitionsFromSheets(url);
      if (!remote || !remote.supported) {
        return false;
      }

      // If a local mutation started pushing while we waited on Sheets, never overwrite it
      if (inFlightPush || hasPendingPush) {
        return false;
      }

      lastPullAt = Date.now();
      hasInitialPullCompleted = true;
      if (remote.lastUpdated) {
        lastKnownRemoteTs = remote.lastUpdated;
      }

      if (!remote.data) {
        // Remote sheet is empty; avoid overwriting unexpectedly during blind boot unless already mutated
        return false;
      }

      const currentLocal = loadCompetitionsDb();
      const beforeSig = computeDbSyncSignature(currentLocal);
      const merged = mergeCompetitionsDbs(toSyncable(currentLocal), remote.data);
      const afterSig = computeDbSyncSignature(merged);

      if (beforeSig !== afterSig) {
        saveCompetitionsDb(merged as CompetitionsDatabase, { skipSheetsPush: true });
        return true;
      }
      return false;
    } catch {
      return false;
    } finally {
      inFlightPull = null;
    }
  })();

  inFlightPull = task;
  return task;
}

export async function ensureSheetsPullFresh(maxAgeMs = 1500): Promise<void> {
  if (!resolveServerSheetsUrl()) return;
  if (inFlightPush || hasPendingPush) return;
  if (hasInitialPullCompleted && Date.now() - lastPullAt < maxAgeMs) return;

  const timeoutMs = hasInitialPullCompleted ? 2500 : 6000;
  let timer: NodeJS.Timeout | null = null;
  try {
    await Promise.race([
      pullCompetitionsFromSheetsServer(!hasInitialPullCompleted),
      new Promise<void>((resolve) => {
        timer = setTimeout(resolve, timeoutMs);
        timer.unref?.();
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export function startServerSheetsLiveSync(): void {
  if (started) return;
  started = true;
  registerCompetitionsDbSavedHook(scheduleServerSheetsPush);

  if (!resolveServerSheetsUrl()) {
    return;
  }

  void pullCompetitionsFromSheetsServer(true).catch(() => {
    // ignore initial background failure; polling loop retries automatically
  });

  pollTimer = setInterval(() => {
    if (hasPendingPush && !inFlightPush && !retryTimer) {
      if (!pendingPushSnapshot) {
        pendingPushSnapshot = cloneDb(loadCompetitionsDb());
      }
      void flushPushQueue();
      return;
    }
    void pullCompetitionsFromSheetsServer(false);
  }, POLL_INTERVAL_MS);
  pollTimer.unref?.();
}
