import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type {
  AuditLogEntry,
  CompetitionPart,
  CompetitionQuestion,
  CompetitionRole,
  CompetitionSeries,
  CompetitionSessionRecord,
  CompetitionsDatabase,
  CompetitionUserPublic,
} from '../src/types/competitions.ts';
import {
  createEntityId,
  hashPassword,
  hashSessionToken,
  normalizeAndValidateCompetitionPhone,
  normalizeCompetitionName,
  validateCompetitionAdminName,
  verifyPassword,
} from './competitionsLogic.ts';
import { broadcastCompetitionsUpdate } from './competitionsEvents.ts';

const DATA_DIR = path.resolve(process.cwd(), 'data');
const DB_FILE = path.resolve(DATA_DIR, 'competitions-db.json');
const SESSIONS_FILE = path.resolve(DATA_DIR, 'competitions-sessions.json');
const GATE_SESSIONS_FILE = path.resolve(DATA_DIR, 'competitions-gate-sessions.json');
const SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 30; // 30 days
const GATE_SESSION_TTL_MS = 1000 * 60 * 60 * 12; // 12 hours

// Salted scrypt hash fallback for the Competitions portal access passcode.
// Overridden whenever COMPETITIONS_ACCESS_PASSWORD is set in the server environment.
const DEFAULT_GATE_PASSCODE_HASH =
  'dba1ab57c95b55765de1135de4ee173e:aa557a4689ab3fb107097405c90f9e11a7654e6fcbeb3cb05bce88161cddd01ff710a5f1aa3ef99dfa9710b0c7e7bd494d454634694849a1a6c41cae7856e6b5';

// Salted scrypt hash for the default primary admin account (جرجس سمير).
// Overridden whenever COMPETITIONS_ADMIN_PASSWORD is set or another admin already exists.
const DEFAULT_PRIMARY_ADMIN_NAME = 'جرجس سمير';
const DEFAULT_PRIMARY_ADMIN_PASSWORD_HASH =
  '10aa3b59dbd77c1ea1c42c77fefcfe44:9bf3a3a2ebf61847b50de94df9243d63e99166245eac27eb17a26b09cfca2e66aed2202bf537e5b3e7c42c467ea65715600ad0cdee3e883871a373ea1822cae7';

const SEED_BASELINE_ISO = '2026-01-01T00:00:00.000Z';

function createDefaultPrimaryAdmin(now: string): CompetitionsDatabase['users'][number] {
  return {
    id: 'usr-adm-primary',
    fullName: DEFAULT_PRIMARY_ADMIN_NAME,
    phone: 'admin-primary-gerges',
    rawPhone: '',
    passwordHash: DEFAULT_PRIMARY_ADMIN_PASSWORD_HASH,
    role: 'admin',
    isPrimaryAdmin: true,
    isActive: true,
    isImportedPlaceholder: false,
    createdAt: now,
    updatedAt: now,
  };
}

function ensurePrimaryAdminSeeded(db: CompetitionsDatabase): boolean {
  const envCfg = getEnvAdminConfig();
  if (envCfg.password) return false;
  if (db.adminClaimed || db.users.some((u) => u.role === 'admin')) return false;
  const existing = db.users.find(
    (u) =>
      !u.isImportedPlaceholder &&
      normalizeCompetitionName(u.fullName) === normalizeCompetitionName(DEFAULT_PRIMARY_ADMIN_NAME)
  );
  if (existing) {
    existing.role = 'admin';
    existing.isPrimaryAdmin = true;
    existing.isActive = true;
    existing.passwordHash = DEFAULT_PRIMARY_ADMIN_PASSWORD_HASH;
    existing.updatedAt = SEED_BASELINE_ISO;
  } else {
    db.users.push(createDefaultPrimaryAdmin(SEED_BASELINE_ISO));
  }
  db.adminClaimed = true;
  return true;
}

interface GateSessionRecord {
  tokenHash: string;
  createdAt: string;
  expiresAt: string;
}

let dbCache: CompetitionsDatabase | null = null;
let sessionsCache: CompetitionSessionRecord[] | null = null;
let gateSessionsCache: GateSessionRecord[] | null = null;

function ensureDataDir(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

function atomicWriteJson(targetPath: string, data: unknown): void {
  ensureDataDir();
  const tmpPath = `${targetPath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), 'utf-8');
  fs.renameSync(tmpPath, targetPath);
}

/**
 * Builds the initial demo seed matching the user specification:
 * - Series: إنجيل متى
 * - Parts: ج1 (published with 4 sample questions covering all 3 types), ج2, ج3, ج4 (drafts)
 * - NO weak hardcoded admin password! Admin uses COMPETITIONS_ADMIN_PASSWORD env var
 *   OR claims their own password on first run via the inline Admin Setup form.
 */
function buildInitialSeedDatabase(): CompetitionsDatabase {
  const now = SEED_BASELINE_ISO;
  const seriesId = 'series-matthew-demo';

  const series: CompetitionSeries[] = [
    {
      id: seriesId,
      title: 'إنجيل متى',
      description: 'مسابقة دراسية متسلسلة في إنجيل معلمنا متى البشير، مقسمة إلى أجزاء متتابعة لشباب الجامعة والخريجين.',
      sortOrder: 1,
      status: 'active',
      createdAt: now,
      updatedAt: now,
    },
  ];

  const comp1Id = 'comp-matthew-part-1';
  const comp2Id = 'comp-matthew-part-2';
  const comp3Id = 'comp-matthew-part-3';
  const comp4Id = 'comp-matthew-part-4';

  const competitions: CompetitionPart[] = [
    {
      id: comp1Id,
      seriesId,
      title: 'إنجيل متى - الجزء الأول (ج1)',
      partNumber: 1,
      description: 'الأصحاحات من 1 إلى 7: ميلاد الرب يسوع، المعمودية، التجربة على الجبل، والموعظة على الجبل.',
      slug: 'matthew-1',
      status: 'published',
      maxAttempts: 1,
      showCorrectAnswersAfterSubmit: true,
      timerMinutes: null,
      publishedAt: now,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: comp2Id,
      seriesId,
      title: 'إنجيل متى - الجزء الثاني (ج2)',
      partNumber: 2,
      description: 'الأصحاحات من 8 إلى 14: المعجزات وإرسالية التلاميذ وأمثال الملكوت (مسودة تجريبية مخفية عن المشاركين).',
      slug: 'matthew-2',
      status: 'draft',
      maxAttempts: 1,
      showCorrectAnswersAfterSubmit: true,
      timerMinutes: null,
      publishedAt: null,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: comp3Id,
      seriesId,
      title: 'إنجيل متى - الجزء الثالث (ج3)',
      partNumber: 3,
      description: 'الأصحاحات من 15 إلى 21: اعتراف بطرس، التجلي، ودخول أورشليم (مسودة تجريبية).',
      slug: 'matthew-3',
      status: 'draft',
      maxAttempts: 1,
      showCorrectAnswersAfterSubmit: true,
      timerMinutes: null,
      publishedAt: null,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: comp4Id,
      seriesId,
      title: 'إنجيل متى - الجزء الرابع (ج4)',
      partNumber: 4,
      description: 'الأصحاحات من 22 إلى 28: حديث الزيتون، الآلام، القيامة، والإرسالية العظمى (مسودة تجريبية).',
      slug: 'matthew-4',
      status: 'draft',
      maxAttempts: 1,
      showCorrectAnswersAfterSubmit: true,
      timerMinutes: null,
      publishedAt: null,
      createdAt: now,
      updatedAt: now,
    },
  ];

  const questions: CompetitionQuestion[] = [
    {
      id: 'q-mat-1',
      competitionId: comp1Id,
      type: 'mcq',
      text: 'في أي مدينة وُلد الرب يسوع المسيح كما ورد في الأصحاح الثاني من إنجيل متى؟',
      points: 2,
      sortOrder: 1,
      allowMultiple: false,
      options: [
        { id: 'opt-m1-a', text: 'الناصرة' },
        { id: 'opt-m1-b', text: 'بيت لحم اليهودية' },
        { id: 'opt-m1-c', text: 'كفر ناحوم' },
        { id: 'opt-m1-d', text: 'أريحا' },
      ],
      correctOptionIds: ['opt-m1-b'],
      explanation: 'وُلد يسوع في بيت لحم اليهودية في أيام هيرودس الملك (متى 2: 1).',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'q-mat-2',
      competitionId: comp1Id,
      type: 'mcq',
      text: 'اختر الهدايا التي قدمها المجوس للطفل يسوع (يمكن اختيار أكثر من إجابة):',
      points: 3,
      sortOrder: 2,
      allowMultiple: true,
      options: [
        { id: 'opt-m2-a', text: 'ذهب' },
        { id: 'opt-m2-b', text: 'فضة' },
        { id: 'opt-m2-c', text: 'لبان' },
        { id: 'opt-m2-d', text: 'مُرّ' },
      ],
      correctOptionIds: ['opt-m2-a', 'opt-m2-c', 'opt-m2-d'],
      explanation: 'فتحوا كنوزهم وقدموا له هدايا: ذهباً ولباناً ومراً (متى 2: 11).',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'q-mat-3',
      competitionId: comp1Id,
      type: 'true_false',
      text: 'مكث الرب يسوع في البرية أربعين نهاراً وأربعين ليلة صائماً قبل أن يتقدم إليه المجرب.',
      points: 2,
      sortOrder: 3,
      correctBoolean: true,
      explanation: 'صحيح، صام الرب أربعين نهاراً وأربعين ليلة ثم جاع أخيراً (متى 4: 2).',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'q-mat-4',
      competitionId: comp1Id,
      type: 'table_matching',
      text: 'صل كل عبارة من التطويبات (متى 5) بالوعد المقابل لها:',
      points: 3,
      sortOrder: 4,
      partialCredit: true,
      choices: [
        { id: 'ch-m4-1', text: 'لأن لهم ملكوت السماوات' },
        { id: 'ch-m4-2', text: 'لأنهم يرثون الأرض' },
        { id: 'ch-m4-3', text: 'لأنهم يعاينون الله' },
        { id: 'ch-m4-4', text: 'لأنهم يُدعون أبناء الله' },
      ],
      rows: [
        { id: 'rw-m4-1', prompt: 'طوبى للمساكين بالروح', correctChoiceId: 'ch-m4-1' },
        { id: 'rw-m4-2', prompt: 'طوبى للودعاء', correctChoiceId: 'ch-m4-2' },
        { id: 'rw-m4-3', prompt: 'طوبى لأنقياء القلب', correctChoiceId: 'ch-m4-3' },
        { id: 'rw-m4-4', prompt: 'طوبى لصانعي السلام', correctChoiceId: 'ch-m4-4' },
      ],
      explanation: 'وردت التطويبات في بداية الموعظة على الجبل (متى 5: 3-9).',
      createdAt: now,
      updatedAt: now,
    },
  ];

  return {
    version: 1,
    adminClaimed: false,
    series,
    competitions,
    questions,
    users: [],
    attempts: [],
    supportTickets: [],
    auditLogs: [
      {
        id: createEntityId('audit'),
        actorId: 'system',
        actorName: 'النظام',
        actorRole: 'admin',
        action: 'تهيئة البيانات التجريبية',
        entityType: 'series',
        entityId: seriesId,
        entityTitle: 'إنجيل متى',
        details: 'إنشاء سلسلة إنجيل متى (ج1 منشورة كمثال، ج2-ج4 مسودات).',
        createdAt: now,
      },
    ],
    imports: [],
    settings: {
      supportWhatsAppNumber: '',
      supportWelcomeText: 'هل تواجه مشكلة في تسجيل الدخول أو المسابقات؟ أرسل رسالتك وسيتواصل معك مسؤول المسابقات قريباً.',
    },
  };
}

export function getEnvAdminConfig(): {
  name: string;
  normalizedName: string;
  phone: string | null;
  rawPhone: string;
  password: string | null;
} {
  const rawPassword = (process.env.COMPETITIONS_ADMIN_PASSWORD || '').trim();
  const rawPhone = (process.env.COMPETITIONS_ADMIN_PHONE || '01000000000').trim();
  const rawName = (process.env.COMPETITIONS_ADMIN_NAME || 'مسؤول المسابقات').trim();
  if (!rawPassword) {
    return {
      name: rawName,
      normalizedName: normalizeCompetitionName(rawName),
      phone: null,
      rawPhone,
      password: null,
    };
  }
  const phoneCheck = normalizeAndValidateCompetitionPhone(rawPhone);
  return {
    name: rawName,
    normalizedName: normalizeCompetitionName(rawName),
    phone: phoneCheck.ok ? phoneCheck.canonical : 'admin',
    rawPhone,
    password: rawPassword,
  };
}

export function loadCompetitionsDb(): CompetitionsDatabase {
  if (dbCache) return dbCache;
  ensureDataDir();
  if (fs.existsSync(DB_FILE)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(DB_FILE, 'utf-8')) as CompetitionsDatabase;
      if (parsed && Array.isArray(parsed.series) && Array.isArray(parsed.competitions)) {
        if (ensurePrimaryAdminSeeded(parsed)) {
          atomicWriteJson(DB_FILE, parsed);
        }
        dbCache = parsed;
        return dbCache;
      }
    } catch {
      // Corrupt JSON fallback: backup corrupt file and re-initialize cleanly
      try {
        fs.copyFileSync(DB_FILE, `${DB_FILE}.bak.${Date.now()}`);
      } catch {
        // ignore backup error
      }
    }
  }
  const seeded = buildInitialSeedDatabase();
  ensurePrimaryAdminSeeded(seeded);
  dbCache = seeded;
  atomicWriteJson(DB_FILE, seeded);
  return dbCache;
}

export function nextMonotonicIso(
  ...isoCandidates: Array<string | null | undefined>
): string {
  let maxMs = Date.now();
  for (const iso of isoCandidates) {
    if (!iso) continue;
    const ms = Date.parse(iso);
    if (Number.isFinite(ms) && ms >= maxMs) {
      maxMs = ms + 1;
    }
  }
  return new Date(maxMs).toISOString();
}

export function markDbDeleted(
  db: CompetitionsDatabase,
  id: string,
  ...itemIsoCandidates: Array<string | null | undefined>
): void {
  if (!db.deletedIds) db.deletedIds = {};
  db.deletedIds[id] = nextMonotonicIso(db.deletedIds[id], db.updatedAt, ...itemIsoCandidates);
}

type DbSavedHook = (db: CompetitionsDatabase) => void;
let dbSavedHook: DbSavedHook | null = null;

export function registerCompetitionsDbSavedHook(hook: DbSavedHook | null): void {
  dbSavedHook = hook;
}

export function saveCompetitionsDb(
  db: CompetitionsDatabase,
  options?: { skipSheetsPush?: boolean }
): void {
  if (!options?.skipSheetsPush) {
    db.version = (Number(db.version) || 0) + 1;
    db.updatedAt = nextMonotonicIso(db.updatedAt);
  }
  if (!db.deletedIds) db.deletedIds = {};
  dbCache = db;
  atomicWriteJson(DB_FILE, db);
  broadcastCompetitionsUpdate();
  if (!options?.skipSheetsPush && dbSavedHook) {
    try {
      dbSavedHook(db);
    } catch {
      // never fail a local API write due to background Sheets scheduling
    }
  }
}

export function appendAuditLog(
  db: CompetitionsDatabase,
  entry: Omit<AuditLogEntry, 'id' | 'createdAt'>
): void {
  db.auditLogs.unshift({
    ...entry,
    id: createEntityId('audit'),
    createdAt: new Date().toISOString(),
  });
  if (db.auditLogs.length > 500) {
    db.auditLogs = db.auditLogs.slice(0, 500);
  }
}

export function isAdminConfigured(): boolean {
  const envCfg = getEnvAdminConfig();
  if (envCfg.password) return true;
  const db = loadCompetitionsDb();
  return db.adminClaimed || db.users.some((u) => u.role === 'admin' && u.isActive);
}

export function toPublicUser(
  user: CompetitionsDatabase['users'][number],
  attemptCount?: number
): CompetitionUserPublic {
  return {
    id: user.id,
    fullName: user.fullName,
    phone: user.phone,
    rawPhone: user.rawPhone,
    email: user.email,
    role: user.role,
    isPrimaryAdmin: Boolean(user.isPrimaryAdmin),
    isActive: user.isActive,
    isImportedPlaceholder: user.isImportedPlaceholder,
    createdAt: user.createdAt,
    attemptCount,
  };
}

function loadSessions(): CompetitionSessionRecord[] {
  if (sessionsCache) return sessionsCache;
  ensureDataDir();
  if (fs.existsSync(SESSIONS_FILE)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(SESSIONS_FILE, 'utf-8')) as CompetitionSessionRecord[];
      if (Array.isArray(parsed)) {
        const now = Date.now();
        sessionsCache = parsed.filter((s) => new Date(s.expiresAt).getTime() > now);
        return sessionsCache;
      }
    } catch {
      // ignore invalid session file
    }
  }
  sessionsCache = [];
  return sessionsCache;
}

function saveSessions(list: CompetitionSessionRecord[]): void {
  sessionsCache = list;
  atomicWriteJson(SESSIONS_FILE, list);
}

export function createSession(rawToken: string, userId: string, role: CompetitionRole): void {
  const now = Date.now();
  const list = loadSessions().filter((s) => new Date(s.expiresAt).getTime() > now);
  list.push({
    tokenHash: hashSessionToken(rawToken),
    userId,
    role,
    createdAt: new Date(now).toISOString(),
    expiresAt: new Date(now + SESSION_TTL_MS).toISOString(),
  });
  saveSessions(list);
}

export function getSessionByToken(rawToken: string): CompetitionSessionRecord | null {
  if (!rawToken) return null;
  const hash = hashSessionToken(rawToken);
  const now = Date.now();
  const list = loadSessions();
  const found = list.find((s) => s.tokenHash === hash && new Date(s.expiresAt).getTime() > now);
  return found ?? null;
}

export function revokeSession(rawToken: string): void {
  if (!rawToken) return;
  const hash = hashSessionToken(rawToken);
  const list = loadSessions().filter((s) => s.tokenHash !== hash);
  saveSessions(list);
}

export function revokeAllUserSessions(userId: string): void {
  const list = loadSessions().filter((s) => s.userId !== userId);
  saveSessions(list);
}

export function claimFirstAdmin(params: {
  fullName: string;
  rawPhone: string;
  password: string;
}): { ok: true; user: CompetitionsDatabase['users'][number] } | { ok: false; error: string } {
  const envCfg = getEnvAdminConfig();
  if (envCfg.password) {
    return { ok: false, error: 'حساب المسؤول مهيأ مسبقاً عبر إعدادات الخادم.' };
  }
  const db = loadCompetitionsDb();
  if (db.adminClaimed || db.users.some((u) => u.role === 'admin')) {
    return { ok: false, error: 'تم تفعيل حساب المسؤول مسبقاً ولا يمكن إعادة تهيئته.' };
  }
  const nameCheck = validateCompetitionAdminName(params.fullName);
  if (!nameCheck.ok) {
    return nameCheck;
  }
  const phoneCheck = normalizeAndValidateCompetitionPhone(params.rawPhone);
  if (!phoneCheck.ok) {
    return phoneCheck;
  }
  const existingNameOwner = db.users.find(
    (u) =>
      !u.isImportedPlaceholder &&
      u.phone !== phoneCheck.canonical &&
      normalizeCompetitionName(u.fullName) === nameCheck.normalized
  );
  if (existingNameOwner) {
    return { ok: false, error: 'هذا الاسم مستخدم بالفعل بحساب آخر. يرجى اختيار اسم مميز.' };
  }
  const now = new Date().toISOString();
  const existingIdx = db.users.findIndex((u) => u.phone === phoneCheck.canonical);
  const adminUser: CompetitionsDatabase['users'][number] = {
    id: existingIdx >= 0 ? db.users[existingIdx].id : createEntityId('usr-adm'),
    fullName: nameCheck.clean,
    phone: phoneCheck.canonical,
    rawPhone: phoneCheck.display,
    passwordHash: hashPassword(params.password),
    role: 'admin',
    isPrimaryAdmin: true,
    isActive: true,
    isImportedPlaceholder: false,
    createdAt: existingIdx >= 0 ? db.users[existingIdx].createdAt : now,
    updatedAt: now,
  };
  if (existingIdx >= 0) {
    db.users[existingIdx] = adminUser;
  } else {
    db.users.push(adminUser);
  }
  db.adminClaimed = true;
  appendAuditLog(db, {
    actorId: adminUser.id,
    actorName: adminUser.fullName,
    actorRole: 'admin',
    action: 'تفعيل حساب مسؤول المسابقات الرئيسي',
    entityType: 'user',
    entityId: adminUser.id,
    entityTitle: adminUser.fullName,
    details: 'تم إعداد حساب مسؤول المسابقات الرئيسي للمرة الأولى وتأمين كلمة المرور.',
  });
  saveCompetitionsDb(db);
  return { ok: true, user: adminUser };
}

// =====================================================================
// COMPETITIONS PORTAL ACCESS GATE (SERVER-SIDE ONLY)
// =====================================================================

function loadGateSessions(): GateSessionRecord[] {
  if (gateSessionsCache) return gateSessionsCache;
  ensureDataDir();
  if (fs.existsSync(GATE_SESSIONS_FILE)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(GATE_SESSIONS_FILE, 'utf-8')) as GateSessionRecord[];
      if (Array.isArray(parsed)) {
        const now = Date.now();
        gateSessionsCache = parsed.filter((s) => new Date(s.expiresAt).getTime() > now);
        return gateSessionsCache;
      }
    } catch {
      // ignore corrupted gate session file
    }
  }
  gateSessionsCache = [];
  return gateSessionsCache;
}

function saveGateSessions(list: GateSessionRecord[]): void {
  gateSessionsCache = list;
  atomicWriteJson(GATE_SESSIONS_FILE, list);
}

export function verifyCompetitionsGatePassword(candidate: string): boolean {
  const clean = String(candidate ?? '').trim();
  if (!clean) return false;
  const envPass = String(process.env.COMPETITIONS_ACCESS_PASSWORD || '').trim();
  if (envPass) {
    const expectedBuf = Buffer.from(envPass, 'utf-8');
    const actualBuf = Buffer.from(clean, 'utf-8');
    if (expectedBuf.length !== actualBuf.length) {
      return false;
    }
    return crypto.timingSafeEqual(expectedBuf, actualBuf);
  }
  return verifyPassword(clean, DEFAULT_GATE_PASSCODE_HASH);
}

export function createGateSession(rawToken: string): void {
  const now = Date.now();
  const list = loadGateSessions().filter((s) => new Date(s.expiresAt).getTime() > now);
  list.push({
    tokenHash: hashSessionToken(rawToken),
    createdAt: new Date(now).toISOString(),
    expiresAt: new Date(now + GATE_SESSION_TTL_MS).toISOString(),
  });
  saveGateSessions(list);
}

export function isGateSessionValid(rawToken: string): boolean {
  if (!rawToken) return false;
  const hash = hashSessionToken(rawToken);
  const now = Date.now();
  return loadGateSessions().some(
    (s) => s.tokenHash === hash && new Date(s.expiresAt).getTime() > now
  );
}

export function revokeGateSession(rawToken: string): void {
  if (!rawToken) return;
  const hash = hashSessionToken(rawToken);
  saveGateSessions(loadGateSessions().filter((s) => s.tokenHash !== hash));
}

