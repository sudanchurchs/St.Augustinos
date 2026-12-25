import type {
  AuditLogEntry,
  CompetitionAttempt,
  CompetitionPart,
  CompetitionQuestion,
  CompetitionSeries,
  CompetitionsSettings,
  ImportBatchRecord,
  SupportTicket,
} from '../types/competitions';
import {
  isPrimaryAdminUserRecord,
  resolvePrimaryAdminId,
} from './competitionsShared';

export const COMPETITIONS_CLOUD_STORAGE_KEY = 'st_aug_cloud_sync_v4';
export const DEFAULT_COMPETITIONS_SHEETS_URL =
  'https://script.google.com/macros/s/AKfycbwa52cb5kJIOhtEI2Us07KZYuT7JCK00jU5xUSkBATMt6pbTUPIq3j4qN3Un0Ujtm7A/exec';

export interface SyncableCompetitionUser {
  id: string;
  fullName: string;
  phone: string;
  rawPhone: string;
  email?: string;
  passwordHash: string;
  role: 'admin' | 'participant';
  isPrimaryAdmin?: boolean;
  isActive: boolean;
  isImportedPlaceholder?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface SyncableCompetitionsDb {
  version: number;
  updatedAt: string;
  adminClaimed: boolean;
  series: CompetitionSeries[];
  competitions: CompetitionPart[];
  questions: CompetitionQuestion[];
  users: SyncableCompetitionUser[];
  attempts: CompetitionAttempt[];
  supportTickets: SupportTicket[];
  auditLogs: AuditLogEntry[];
  imports: ImportBatchRecord[];
  settings: CompetitionsSettings;
  settingsUpdatedAt?: string;
  deletedIds?: Record<string, string>;
}

/**
 * Resolves the active Google Apps Script Web App URL configured in the app (or the default live sheet URL).
 */
export function resolveCompetitionsSheetsUrl(): string {
  try {
    if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem(COMPETITIONS_CLOUD_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as { webAppUrl?: string };
        const stored = typeof parsed?.webAppUrl === 'string' ? parsed.webAppUrl.trim() : '';
        if (stored && stored.startsWith('https://')) {
          return stored;
        }
      }
    }
  } catch {
    // ignore corrupt localStorage
  }
  return DEFAULT_COMPETITIONS_SHEETS_URL;
}

function parseIsoMs(iso: string | null | undefined): number {
  if (!iso) return 0;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : 0;
}

function mergeTombstones(
  a?: Record<string, string>,
  b?: Record<string, string>
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const map of [a, b]) {
    if (!map || typeof map !== 'object') continue;
    for (const [id, ts] of Object.entries(map)) {
      if (!id || typeof ts !== 'string') continue;
      if (!out[id] || parseIsoMs(ts) > parseIsoMs(out[id])) {
        out[id] = ts;
      }
    }
  }
  const entries = Object.entries(out);
  if (entries.length > 600) {
    entries.sort((x, y) => parseIsoMs(y[1]) - parseIsoMs(x[1]));
    return Object.fromEntries(entries.slice(0, 600));
  }
  return out;
}

function isProtectedPrimaryAdminRecord(u: SyncableCompetitionUser | null | undefined): boolean {
  return isPrimaryAdminUserRecord(u);
}

function mergeEntitiesById<T extends { id: string }>(
  localList: T[],
  remoteList: T[],
  getTimestamp: (item: T) => number,
  deletedIds: Record<string, string>,
  options?: { protectItem?: (item: T) => boolean; permanentTombstone?: boolean }
): T[] {
  const byId = new Map<string, T>();

  const consider = (item: T) => {
    if (!item || typeof item.id !== 'string' || !item.id) return;
    const isProtected = options?.protectItem ? options.protectItem(item) : false;
    const itemTs = getTimestamp(item);
    const deletedTs = parseIsoMs(deletedIds[item.id]);
    if (!isProtected && deletedTs > 0 && (options?.permanentTombstone || deletedTs >= itemTs)) {
      byId.delete(item.id);
      return;
    }
    const existing = byId.get(item.id);
    if (!existing) {
      byId.set(item.id, item);
      return;
    }
    const existingTs = getTimestamp(existing);
    // Strict `>` guarantees fresh local state wins on exact timestamp ties
    if (itemTs > existingTs) {
      byId.set(item.id, item);
    }
  };

  for (const item of localList || []) consider(item);
  for (const item of remoteList || []) consider(item);

  return Array.from(byId.values());
}

/**
 * Conflict-safe bidirectional merge between local browser DB and Google Sheets DB.
 * Guarantees newly added admins/participants/competitions/attempts on ANY device are preserved
 * while honoring newer updates and explicit deletions (tombstones).
 */
export function mergeCompetitionsDbs(
  local: SyncableCompetitionsDb,
  remote: SyncableCompetitionsDb
): SyncableCompetitionsDb {
  const deletedIds = mergeTombstones(local.deletedIds, remote.deletedIds);
  const localUpdatedMs = parseIsoMs(local.updatedAt);
  const remoteUpdatedMs = parseIsoMs(remote.updatedAt);

  const series = mergeEntitiesById(
    local.series,
    remote.series,
    (s) => Math.max(parseIsoMs(s.updatedAt), parseIsoMs(s.createdAt)),
    deletedIds
  ).sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0));

  const competitions = mergeEntitiesById(
    local.competitions,
    remote.competitions,
    (c) => Math.max(parseIsoMs(c.updatedAt), parseIsoMs(c.createdAt)),
    deletedIds
  ).sort((a, b) => (a.partNumber ?? 0) - (b.partNumber ?? 0));

  const questions = mergeEntitiesById(
    local.questions,
    remote.questions,
    (q) =>
      Math.max(
        parseIsoMs((q as CompetitionQuestion & { updatedAt?: string }).updatedAt),
        parseIsoMs((q as CompetitionQuestion & { createdAt?: string }).createdAt),
        remoteUpdatedMs >= localUpdatedMs ? remoteUpdatedMs : localUpdatedMs
      ),
    deletedIds
  ).sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0));

  const mergedUsersRaw = mergeEntitiesById(
    local.users,
    remote.users,
    (u) => Math.max(parseIsoMs(u.updatedAt), parseIsoMs(u.createdAt)),
    deletedIds,
    {
      protectItem: (u) => isProtectedPrimaryAdminRecord(u),
      permanentTombstone: true,
    }
  );
  const singlePrimaryId = resolvePrimaryAdminId(mergedUsersRaw);
  const users = mergedUsersRaw.map((u) => {
    const shouldBePrimary = singlePrimaryId !== null && u.id === singlePrimaryId;
    if (Boolean(u.isPrimaryAdmin) === shouldBePrimary) return u;
    return { ...u, isPrimaryAdmin: shouldBePrimary };
  });

  const attempts = mergeEntitiesById(
    local.attempts,
    remote.attempts,
    (a) =>
      Math.max(
        parseIsoMs(a.submittedAt),
        parseIsoMs(a.lastSavedAt),
        parseIsoMs(a.startedAt)
      ),
    deletedIds
  ).sort((a, b) => parseIsoMs(b.submittedAt || b.startedAt) - parseIsoMs(a.submittedAt || a.startedAt));

  const supportTickets = mergeEntitiesById(
    local.supportTickets,
    remote.supportTickets,
    (t) => Math.max(parseIsoMs(t.updatedAt), parseIsoMs(t.createdAt)),
    deletedIds
  ).sort((a, b) => parseIsoMs(b.createdAt) - parseIsoMs(a.createdAt));

  const auditLogs = mergeEntitiesById(
    local.auditLogs,
    remote.auditLogs,
    (l) => parseIsoMs(l.createdAt),
    deletedIds
  )
    .sort((a, b) => parseIsoMs(b.createdAt) - parseIsoMs(a.createdAt))
    .slice(0, 300);

  const imports = mergeEntitiesById(
    local.imports,
    remote.imports,
    (i) => parseIsoMs(i.createdAt),
    deletedIds
  ).sort((a, b) => parseIsoMs(b.createdAt) - parseIsoMs(a.createdAt));

  const localSettingsMs = parseIsoMs(local.settingsUpdatedAt) || localUpdatedMs;
  const remoteSettingsMs = parseIsoMs(remote.settingsUpdatedAt) || remoteUpdatedMs;
  const useRemoteSettings = remoteSettingsMs >= localSettingsMs;

  const latestUpdatedAt =
    remoteUpdatedMs >= localUpdatedMs ? remote.updatedAt : local.updatedAt;

  return {
    version: Math.max(Number(local.version) || 0, Number(remote.version) || 0),
    updatedAt: latestUpdatedAt || new Date().toISOString(),
    adminClaimed: Boolean(local.adminClaimed || remote.adminClaimed),
    series,
    competitions,
    questions,
    users,
    attempts,
    supportTickets,
    auditLogs,
    imports,
    settings: useRemoteSettings ? remote.settings || local.settings : local.settings || remote.settings,
    settingsUpdatedAt: useRemoteSettings
      ? remote.settingsUpdatedAt || remote.updatedAt
      : local.settingsUpdatedAt || local.updatedAt,
    deletedIds,
  };
}

/**
 * Validates that a Google Apps Script response belongs to Competitions (never the Attendance DB).
 */
export function extractCompetitionsSheetsPayload(
  responseJson: unknown
): { supported: boolean; lastUpdated: string; data: SyncableCompetitionsDb | null } {
  if (!responseJson || typeof responseJson !== 'object') {
    return { supported: false, lastUpdated: '', data: null };
  }
  const env = responseJson as Record<string, unknown>;
  if (env.ok === false) {
    return { supported: false, lastUpdated: '', data: null };
  }
  const lastUpdated = typeof env.lastUpdated === 'string' ? env.lastUpdated : String(env.lastUpdated ?? '');

  // New Apps Script v11+ explicitly stamps scope: 'competitions'
  if (env.scope === 'competitions') {
    if (!env.data) {
      return { supported: true, lastUpdated, data: null };
    }
    const d = env.data as Record<string, unknown>;
    if (Array.isArray(d.users) && Array.isArray(d.competitions) && Array.isArray(d.series)) {
      return {
        supported: true,
        lastUpdated,
        data: d as unknown as SyncableCompetitionsDb,
      };
    }
    return { supported: true, lastUpdated, data: null };
  }

  // Reject Attendance DB snapshots (which carry `members` / `attendanceRecords`) safely
  const d = env.data as Record<string, unknown> | null | undefined;
  if (d && typeof d === 'object' && !Array.isArray(d)) {
    if (Array.isArray(d.members) || Array.isArray(d.attendanceRecords)) {
      return { supported: false, lastUpdated: '', data: null };
    }
    if (Array.isArray(d.competitions) && Array.isArray(d.series) && Array.isArray(d.users)) {
      return {
        supported: true,
        lastUpdated,
        data: d as unknown as SyncableCompetitionsDb,
      };
    }
  }

  return { supported: false, lastUpdated: '', data: null };
}

let pingCounter = 0;

export function buildCompetitionsSheetsUrl(
  baseUrl: string,
  action: 'comp_get' | 'comp_ping'
): string {
  const sep = baseUrl.includes('?') ? '&' : '?';
  pingCounter = (pingCounter + 1) % 1000000;
  return `${baseUrl}${sep}action=${action}&_ts=${Date.now()}&_n=${pingCounter}`;
}

export async function pingCompetitionsSheets(
  webAppUrl: string = resolveCompetitionsSheetsUrl()
): Promise<{ supported: boolean; lastUpdated: string } | null> {
  if (!webAppUrl || typeof fetch === 'undefined') return null;
  const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = ctrl ? setTimeout(() => ctrl.abort(), 7000) : null;
  try {
    const res = await fetch(buildCompetitionsSheetsUrl(webAppUrl, 'comp_ping'), {
      method: 'GET',
      cache: 'no-store',
      redirect: 'follow',
      signal: ctrl?.signal,
    });
    if (!res.ok) return null;
    const text = await res.text();
    const parsed = JSON.parse(text) as Record<string, unknown>;
    if (parsed && parsed.ok === true && parsed.scope === 'competitions') {
      return {
        supported: true,
        lastUpdated: String(parsed.lastUpdated ?? ''),
      };
    }
    return { supported: false, lastUpdated: '' };
  } catch {
    return null;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export async function fetchCompetitionsFromSheets(
  webAppUrl: string = resolveCompetitionsSheetsUrl()
): Promise<{ supported: boolean; lastUpdated: string; data: SyncableCompetitionsDb | null } | null> {
  if (!webAppUrl || typeof fetch === 'undefined') return null;
  const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = ctrl ? setTimeout(() => ctrl.abort(), 12000) : null;
  try {
    const res = await fetch(buildCompetitionsSheetsUrl(webAppUrl, 'comp_get'), {
      method: 'GET',
      cache: 'no-store',
      redirect: 'follow',
      signal: ctrl?.signal,
    });
    if (!res.ok) return null;
    const text = await res.text();
    const parsed = JSON.parse(text) as unknown;
    return extractCompetitionsSheetsPayload(parsed);
  } catch {
    return null;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export async function pushCompetitionsToSheets(
  db: SyncableCompetitionsDb,
  webAppUrl: string = resolveCompetitionsSheetsUrl(),
  options?: { keepalive?: boolean }
): Promise<{
  ok: boolean;
  lastUpdated: string;
  unsupported?: boolean;
  retryable?: boolean;
  mergedData?: SyncableCompetitionsDb;
}> {
  if (!webAppUrl || typeof fetch === 'undefined') {
    return { ok: false, lastUpdated: '', retryable: true };
  }
  const lastUpdated = String(Date.now());
  const payload = JSON.stringify({
    action: 'comp_save',
    lastUpdated,
    data: db,
  });
  const canKeepalive = Boolean(options?.keepalive && payload.length < 58000);
  const ctrl = !canKeepalive && typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = ctrl ? setTimeout(() => ctrl.abort(), 20000) : null;
  try {
    // Use text/plain so browsers skip CORS preflight OPTIONS on Google Apps Script Web Apps
    const res = await fetch(webAppUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      redirect: 'follow',
      keepalive: canKeepalive,
      body: payload,
      signal: ctrl?.signal,
    });
    if (!res.ok) return { ok: false, lastUpdated: '', retryable: true };
    const text = await res.text();
    const parsed = JSON.parse(text) as Record<string, unknown>;
    if (parsed && parsed.ok === true && parsed.scope === 'competitions') {
      const mergedCandidate = parsed.data as Record<string, unknown> | undefined;
      const mergedData =
        mergedCandidate &&
        Array.isArray(mergedCandidate.users) &&
        Array.isArray(mergedCandidate.competitions) &&
        Array.isArray(mergedCandidate.series)
          ? (mergedCandidate as unknown as SyncableCompetitionsDb)
          : undefined;
      return {
        ok: true,
        lastUpdated: String(parsed.lastUpdated || lastUpdated),
        mergedData,
      };
    }
    if (parsed && parsed.retryable === true) {
      return { ok: false, lastUpdated: '', retryable: true };
    }
    return { ok: false, lastUpdated: '', unsupported: true, retryable: false };
  } catch {
    return { ok: false, lastUpdated: '', retryable: true };
  } finally {
    if (timer) clearTimeout(timer);
  }
}
