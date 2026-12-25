import type {
  AntiCheatViolation,
  AuditLogEntry,
  AttemptAnswerRecord,
  CompetitionAttempt,
  CompetitionPart,
  CompetitionQuestion,
  CompetitionSeries,
  CompetitionsSettings,
  CompetitionUserPublic,
  ImportBatchRecord,
  PublicCompetitionQuestion,
  PublicCompetitionSummary,
  PublishValidationIssue,
  SubmittedAnswerValue,
  SupportTicket,
  SupportTicketStatus,
  SupportTicketType,
} from '../types/competitions';
import {
  buildCompetitionSlug,
  clampQuestionImageMaxHeight,
  clampQuestionImageWidth,
  computeExactPercentage,
  computeStarRating,
  getCompetitionSlugAliases,
  isWrittenAnswerCorrect,
  normalizeQuestionImageFit,
  resolvePrimaryAdminId,
} from './competitionsShared';
import { clampMaxViolations, computeAiCheatRiskAssessment } from './antiCheat';
import {
  extractGoogleFormInBrowser,
  extractImagesInBrowser,
  extractPdfInBrowser,
  extractPlainTextInBrowser,
  extractWordInBrowser,
} from './browserSmartExtractors';
import { normalizeExtractedQuestions } from './smartImportShared';
import {
  fetchCompetitionsFromSheets,
  mergeCompetitionsDbs,
  pushCompetitionsToSheets,
} from './competitionsSheetsSync';

const LOCAL_DB_KEY = 'st_aug_comp_local_db_v1';
const LOCAL_USER_SESSION_KEY = 'st_aug_comp_local_uid_v1';
const LOCAL_GATE_KEY = 'st_aug_comp_local_gate_v1';

// Salted SHA-256 hashes (no plaintext passwords in client bundle)
const DEFAULT_GATE_HASH =
  'st_aug_gate_salt_v1_98a2f:52ce5c416337e66f3d5386ba29acd76e9356076e2d85b4c612786b1a3a87f2e6';
const DEFAULT_PRIMARY_ADMIN_NAME = 'جرجس سمير';
const DEFAULT_PRIMARY_ADMIN_HASH =
  'st_aug_admin_salt_v1_4c7e1:fb5f5d964c7a50e05cc510aaaebaabd0c23163e2cbeb73fe5a4e9b0ab922ba8a';

interface LocalUser {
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

interface LocalDb {
  version: number;
  updatedAt: string;
  adminClaimed: boolean;
  series: CompetitionSeries[];
  competitions: CompetitionPart[];
  questions: CompetitionQuestion[];
  users: LocalUser[];
  attempts: CompetitionAttempt[];
  supportTickets: SupportTicket[];
  auditLogs: AuditLogEntry[];
  imports: ImportBatchRecord[];
  settings: CompetitionsSettings;
  settingsUpdatedAt?: string;
  deletedIds?: Record<string, string>;
}

function makeId(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

function normalizeDigits(raw: string): string {
  return String(raw ?? '')
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0));
}

function normalizeName(raw: string): string {
  return normalizeDigits(raw)
    .replace(/[\u200B-\u200F\u202A-\u202E\u2066-\u2069]/g, '')
    .replace(/[\u064B-\u065F\u0670]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function validateTripartiteName(raw: string): { ok: true; fullName: string } | { ok: false; error: string } {
  const cleaned = String(raw ?? '').replace(/\s+/g, ' ').trim();
  const words = cleaned.split(/\s+/).filter(Boolean);
  if (words.length < 3) {
    return {
      ok: false,
      error: 'يرجى إدخال الاسم الثلاثي كاملاً (ثلاثة أسماء على الأقل، مثال: مينا عادل فوزي).',
    };
  }
  return { ok: true, fullName: cleaned };
}

function validateAdminName(raw: string): { ok: true; fullName: string } | { ok: false; error: string } {
  const cleaned = String(raw ?? '').replace(/\s+/g, ' ').trim();
  if (cleaned.length < 2) {
    return { ok: false, error: 'يرجى إدخال اسم حساب الأدمن.' };
  }
  return { ok: true, fullName: cleaned };
}

function normalizePhone(raw: string): { ok: true; phone: string; rawPhone: string } | { ok: false; error: string } {
  const rawPhone = String(raw ?? '').trim();
  const digits = normalizeDigits(rawPhone).replace(/[^\d]/g, '');
  if (digits.length < 7) {
    return { ok: false, error: 'يرجى إدخال رقم تليفون صحيح (7 أرقام على الأقل).' };
  }
  return { ok: true, phone: digits, rawPhone };
}

async function sha256Hex(text: string): Promise<string> {
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const data = new TextEncoder().encode(text);
    const digest = await crypto.subtle.digest('SHA-256', data);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  // Minimal deterministic fallback (only if crypto.subtle unavailable)
  let h1 = 0xdeadbeef ^ text.length;
  let h2 = 0x41c6ce57 ^ text.length;
  for (let i = 0; i < text.length; i++) {
    const ch = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return `${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0).toString(16).padStart(8, '0')}`;
}

async function hashPassword(password: string, salt?: string): Promise<string> {
  const s = salt || `local_${Math.random().toString(36).slice(2, 12)}`;
  const hex = await sha256Hex(`${s}:${password}`);
  return `${s}:${hex}`;
}

async function verifyPassword(password: string, storedHash: string): Promise<boolean> {
  const idx = storedHash.indexOf(':');
  if (idx === -1) return false;
  const salt = storedHash.slice(0, idx);
  const expected = storedHash.slice(idx + 1);
  const actual = await sha256Hex(`${salt}:${password}`);
  return actual === expected;
}

function buildSeedDb(): LocalDb {
  const now = new Date().toISOString();
  const seriesId = 'series-matthew-demo';
  const comp1Id = 'comp-matthew-part-1';

  return {
    version: 1,
    updatedAt: now,
    adminClaimed: true,
    series: [
      {
        id: seriesId,
        title: 'إنجيل متى',
        description:
          'مسابقة دراسية متسلسلة في إنجيل معلمنا متى البشير، مقسمة إلى أجزاء متتابعة لشباب الجامعة والخريجين.',
        sortOrder: 1,
        status: 'active',
        createdAt: now,
        updatedAt: now,
      },
    ],
    competitions: [
      {
        id: comp1Id,
        seriesId,
        title: 'إنجيل متى - الجزء الأول (ج1)',
        partNumber: 1,
        description:
          'الأصحاحات من 1 إلى 7: ميلاد الرب يسوع، المعمودية، التجربة على الجبل، والموعظة على الجبل.',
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
        id: 'comp-matthew-part-2',
        seriesId,
        title: 'إنجيل متى - الجزء الثاني (ج2)',
        partNumber: 2,
        description: 'الأصحاحات من 8 إلى 14: المعجزات وإرسالية التلاميذ وأمثال الملكوت (مسودة).',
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
        id: 'comp-matthew-part-3',
        seriesId,
        title: 'إنجيل متى - الجزء الثالث (ج3)',
        partNumber: 3,
        description: 'الأصحاحات من 15 إلى 21: اعتراف بطرس، التجلي، ودخول أورشليم (مسودة).',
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
        id: 'comp-matthew-part-4',
        seriesId,
        title: 'إنجيل متى - الجزء الرابع (ج4)',
        partNumber: 4,
        description: 'الأصحاحات من 22 إلى 28: حديث الزيتون، الآلام، القيامة، والإرسالية العظمى (مسودة).',
        slug: 'matthew-4',
        status: 'draft',
        maxAttempts: 1,
        showCorrectAnswersAfterSubmit: true,
        timerMinutes: null,
        publishedAt: null,
        createdAt: now,
        updatedAt: now,
      },
    ],
    questions: [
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
    ],
    users: [
      {
        id: 'usr-adm-primary',
        fullName: DEFAULT_PRIMARY_ADMIN_NAME,
        phone: 'admin-primary-gerges',
        rawPhone: '',
        passwordHash: DEFAULT_PRIMARY_ADMIN_HASH,
        role: 'admin',
        isPrimaryAdmin: true,
        isActive: true,
        createdAt: now,
        updatedAt: now,
      },
    ],
    attempts: [],
    supportTickets: [],
    auditLogs: [],
    imports: [],
    settings: {
      supportWhatsAppNumber: '',
      supportWelcomeText:
        'هل تواجه مشكلة في تسجيل الدخول أو المسابقات؟ أرسل رسالتك وسيتواصل معك مسؤول المسابقات قريباً.',
    },
  };
}

const LOCAL_PENDING_PUSH_KEY = 'st_aug_comp_pending_push_v1';
const RETRY_DELAYS_MS = [2000, 5000, 12000, 30000];

let memoryDb: LocalDb | null = null;
let lastSheetsPullAt = 0;
let lastSheetsKnownTs = '';
let inFlightPull: Promise<boolean> | null = null;
let inFlightPush: Promise<void> | null = null;
let pendingPushDb: LocalDb | null = null;
let pushTimer: ReturnType<typeof setTimeout> | null = null;
let retryTimer: ReturnType<typeof setTimeout> | null = null;
let retryAttempt = 0;
let lifecycleListenersBound = false;

function hasPendingPushFlag(): boolean {
  try {
    return typeof localStorage !== 'undefined' && localStorage.getItem(LOCAL_PENDING_PUSH_KEY) === '1';
  } catch {
    return false;
  }
}

function setPendingPushFlag(dirty: boolean): void {
  try {
    if (typeof localStorage === 'undefined') return;
    if (dirty) localStorage.setItem(LOCAL_PENDING_PUSH_KEY, '1');
    else localStorage.removeItem(LOCAL_PENDING_PUSH_KEY);
  } catch {
    // ignore storage errors
  }
}

function persistDbLocalOnly(db: LocalDb): void {
  memoryDb = db;
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(LOCAL_DB_KEY, JSON.stringify(db));
    }
  } catch {
    // ignore quota errors
  }
}

function scheduleRetryPush(): void {
  if (retryTimer) return;
  const delay = RETRY_DELAYS_MS[Math.min(retryAttempt, RETRY_DELAYS_MS.length - 1)];
  retryAttempt += 1;
  retryTimer = setTimeout(() => {
    retryTimer = null;
    if (hasPendingPushFlag()) {
      pendingPushDb = JSON.parse(JSON.stringify(loadDb())) as LocalDb;
      void flushPushQueue(false);
    }
  }, delay);
}

function bindLifecycleSyncListeners(): void {
  if (lifecycleListenersBound || typeof window === 'undefined') return;
  lifecycleListenersBound = true;
  const flushIfDirty = (keepalive = false) => {
    if (!hasPendingPushFlag()) return;
    pendingPushDb = JSON.parse(JSON.stringify(loadDb())) as LocalDb;
    void flushPushQueue(keepalive);
  };
  window.addEventListener('online', () => {
    retryAttempt = 0;
    flushIfDirty(false);
  });
  window.addEventListener('focus', () => flushIfDirty(false));
  window.addEventListener('pagehide', () => flushIfDirty(true));
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') flushIfDirty(true);
      else if (document.visibilityState === 'visible') flushIfDirty(false);
    });
  }
}

function loadDb(): LocalDb {
  bindLifecycleSyncListeners();
  if (memoryDb) return memoryDb;
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(LOCAL_DB_KEY) : null;
    if (raw) {
      const parsed = JSON.parse(raw) as LocalDb;
      if (parsed && Array.isArray(parsed.series) && Array.isArray(parsed.competitions)) {
        memoryDb = parsed;
        return parsed;
      }
    }
  } catch {
    // ignore corrupt localStorage
  }
  const seeded = buildSeedDb();
  persistDbLocalOnly(seeded);
  return seeded;
}

function flushPushQueue(keepalive = false): Promise<void> {
  if (pushTimer) {
    clearTimeout(pushTimer);
    pushTimer = null;
  }
  if (inFlightPush) return inFlightPush;
  const run = async () => {
    while (pendingPushDb) {
      const snapshot = pendingPushDb;
      pendingPushDb = null;
      const res = await pushCompetitionsToSheets(snapshot, undefined, { keepalive });
      if (res.ok) {
        retryAttempt = 0;
        if (retryTimer) {
          clearTimeout(retryTimer);
          retryTimer = null;
        }
        if (res.lastUpdated) {
          lastSheetsKnownTs = res.lastUpdated;
        }
        if (res.mergedData) {
          const merged = mergeCompetitionsDbs(loadDb(), res.mergedData) as LocalDb;
          persistDbLocalOnly(merged);
        }
        if (!pendingPushDb) {
          setPendingPushFlag(false);
        }
      } else if (res.retryable !== false) {
        // Keep dirty flag set and schedule automatic retry so ZERO edits are ever lost
        setPendingPushFlag(true);
        scheduleRetryPush();
        break;
      }
    }
  };
  inFlightPush = run().finally(() => {
    inFlightPush = null;
  });
  return inFlightPush;
}

function schedulePushToSheets(db: LocalDb, immediate = false): Promise<void> | void {
  setPendingPushFlag(true);
  pendingPushDb = JSON.parse(JSON.stringify(db)) as LocalDb;
  if (immediate) {
    return flushPushQueue(false);
  }
  if (pushTimer) clearTimeout(pushTimer);
  pushTimer = setTimeout(() => {
    pushTimer = null;
    void flushPushQueue(false);
  }, 180);
}

function nextMonotonicIso(...isoCandidates: Array<string | null | undefined>): string {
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

function markDeleted(db: LocalDb, id: string, ...itemIsoCandidates: Array<string | null | undefined>): void {
  if (!db.deletedIds) db.deletedIds = {};
  db.deletedIds[id] = nextMonotonicIso(db.deletedIds[id], db.updatedAt, ...itemIsoCandidates);
}

function saveDb(db: LocalDb, options?: { skipRemotePush?: boolean }): void {
  db.version = (db.version || 0) + 1;
  db.updatedAt = nextMonotonicIso(db.updatedAt);
  persistDbLocalOnly(db);
  if (!options?.skipRemotePush) {
    void schedulePushToSheets(db, false);
  }
}

function saveDbImmediateBackground(db: LocalDb): void {
  db.version = (db.version || 0) + 1;
  db.updatedAt = nextMonotonicIso(db.updatedAt);
  persistDbLocalOnly(db);
  void schedulePushToSheets(db, true);
}

async function saveDbAndFlush(db: LocalDb): Promise<void> {
  db.version = (db.version || 0) + 1;
  db.updatedAt = nextMonotonicIso(db.updatedAt);
  persistDbLocalOnly(db);
  await schedulePushToSheets(db, true);
}

async function syncFromSheetsIfNeeded(force = false): Promise<LocalDb> {
  const local = loadDb();
  // Never race a pull against an active push (prevents stale remote snapshots overwriting instant edits)
  if (inFlightPush) {
    return local;
  }
  const now = Date.now();
  const hadDirtyLocal = hasPendingPushFlag();
  if (!force && !hadDirtyLocal && now - lastSheetsPullAt < 2500) {
    return local;
  }
  if (inFlightPull) {
    await inFlightPull;
    return loadDb();
  }
  inFlightPull = (async () => {
    try {
      const remoteRes = await fetchCompetitionsFromSheets();
      lastSheetsPullAt = Date.now();
      if (!remoteRes || !remoteRes.supported) {
        if (hadDirtyLocal) scheduleRetryPush();
        return false;
      }
      if (remoteRes.lastUpdated) {
        lastSheetsKnownTs = remoteRes.lastUpdated;
      }
      if (!remoteRes.data) {
        // Brand-new empty _CompetitionsStateJSON sheet: seed it once so every device sees the primary admin & initial series
        void schedulePushToSheets(local, false);
        return false;
      }
      const merged = mergeCompetitionsDbs(loadDb(), remoteRes.data) as LocalDb;
      persistDbLocalOnly(merged);
      if (hadDirtyLocal || hasPendingPushFlag()) {
        await schedulePushToSheets(merged, true);
      }
      return true;
    } catch {
      if (hadDirtyLocal) scheduleRetryPush();
      return false;
    } finally {
      inFlightPull = null;
    }
  })();
  await inFlightPull;
  return loadDb();
}

export function getLastSheetsTimestamp(): string {
  return lastSheetsKnownTs;
}

export async function forceRefreshCompetitionsFromSheets(): Promise<boolean> {
  const before = memoryDb?.updatedAt || '';
  const merged = await syncFromSheetsIfNeeded(true);
  return merged.updatedAt !== before;
}

function getCurrentUser(db: LocalDb): LocalUser | null {
  try {
    const uid =
      typeof localStorage !== 'undefined' ? localStorage.getItem(LOCAL_USER_SESSION_KEY) : null;
    if (!uid) return null;
    return db.users.find((u) => u.id === uid && u.isActive) || null;
  } catch {
    return null;
  }
}

function setCurrentUserId(id: string | null): void {
  try {
    if (typeof localStorage === 'undefined') return;
    if (id) localStorage.setItem(LOCAL_USER_SESSION_KEY, id);
    else localStorage.removeItem(LOCAL_USER_SESSION_KEY);
  } catch {
    // ignore
  }
}

function toPublicUser(u: LocalUser, attemptCount = 0): CompetitionUserPublic {
  return {
    id: u.id,
    fullName: u.fullName,
    phone: u.phone,
    rawPhone: u.rawPhone,
    email: u.email,
    role: u.role,
    isPrimaryAdmin: u.isPrimaryAdmin,
    isActive: u.isActive,
    isImportedPlaceholder: u.isImportedPlaceholder,
    attemptCount,
    createdAt: u.createdAt,
  };
}

function sanitizeQuestion(q: CompetitionQuestion): PublicCompetitionQuestion {
  return {
    id: q.id,
    competitionId: q.competitionId,
    type: q.type,
    text: q.text,
    points: q.points,
    sortOrder: q.sortOrder,
    imageUrl: q.imageUrl,
    ...(q.imageUrl
      ? {
          imageWidthPercent: clampQuestionImageWidth(q.imageWidthPercent),
          imageMaxHeightPx: clampQuestionImageMaxHeight(q.imageMaxHeightPx),
          imageFit: normalizeQuestionImageFit(q.imageFit),
        }
      : {}),
    allowMultiple: q.allowMultiple,
    options: q.options?.map((o) => ({ id: o.id, text: o.text })),
    choices: q.choices?.map((c) => ({ id: c.id, text: c.text })),
    rows: q.rows?.map((r) => ({ id: r.id, prompt: r.prompt })),
    ...(q.type === 'text' && q.textPlaceholder ? { textPlaceholder: q.textPlaceholder } : {}),
  };
}

function buildSummary(
  comp: CompetitionPart,
  seriesTitle: string,
  allQuestions: CompetitionQuestion[],
  userAttempts: CompetitionAttempt[]
): PublicCompetitionSummary {
  const qs = allQuestions.filter((q) => q.competitionId === comp.id);
  const totalPoints = Math.round(qs.reduce((s, q) => s + (Number(q.points) || 0), 0) * 100) / 100;
  const mine = userAttempts.filter((a) => a.competitionId === comp.id);
  const finished = mine.filter((a) => a.status !== 'in_progress');
  const inProgress = mine.find((a) => a.status === 'in_progress');
  let best: CompetitionAttempt | null = null;
  for (const att of finished) {
    if (!best || (att.exactPercentage ?? att.percentage) > (best.exactPercentage ?? best.percentage)) {
      best = att;
    }
  }
  const bestPct = best ? best.exactPercentage ?? computeExactPercentage(best.score, best.totalPoints) : null;
  const bestStars = best ? best.stars ?? computeStarRating(bestPct ?? 0) : null;
  const userStatus: 'not_started' | 'in_progress' | 'completed' = inProgress
    ? 'in_progress'
    : finished.length > 0
    ? 'completed'
    : 'not_started';
  const sorted = [...mine].sort(
    (a, b) =>
      new Date(b.submittedAt || b.startedAt).getTime() -
      new Date(a.submittedAt || a.startedAt).getTime()
  );

  return {
    ...comp,
    seriesTitle,
    questionCount: qs.length,
    totalPoints,
    userAttemptsCount: finished.length,
    userBestScore: best ? best.score : null,
    userBestPercentage: best ? best.percentage : null,
    userBestExactPercentage: bestPct,
    userBestStars: bestStars,
    userLastAttemptId: sorted[0]?.id ?? null,
    userHasInProgress: Boolean(inProgress),
    userCanStart: comp.status === 'published' && (Boolean(inProgress) || finished.length < (comp.maxAttempts || 1)),
    userStatus,
  };
}

function gradeQuestionLocal(
  q: CompetitionQuestion,
  ans: SubmittedAnswerValue | undefined
): { isCorrect: boolean; earnedPoints: number } {
  const maxPts = Number(q.points) || 0;
  if (!ans) return { isCorrect: false, earnedPoints: 0 };

  if (q.type === 'true_false' && ans.type === 'true_false') {
    const ok = typeof ans.selectedBoolean === 'boolean' && ans.selectedBoolean === q.correctBoolean;
    return { isCorrect: ok, earnedPoints: ok ? maxPts : 0 };
  }
  if (q.type === 'mcq' && ans.type === 'mcq') {
    const expected = new Set(q.correctOptionIds || []);
    const got = new Set(ans.selectedOptionIds || []);
    const ok = expected.size > 0 && expected.size === got.size && [...expected].every((id) => got.has(id));
    return { isCorrect: ok, earnedPoints: ok ? maxPts : 0 };
  }
  if (q.type === 'table_matching' && ans.type === 'table_matching') {
    const rows = q.rows || [];
    if (rows.length === 0) return { isCorrect: false, earnedPoints: 0 };
    let matched = 0;
    for (const r of rows) {
      if (ans.rowSelections?.[r.id] === r.correctChoiceId) matched++;
    }
    const allCorrect = matched === rows.length;
    if (q.partialCredit !== false) {
      const earned = Math.round(((matched / rows.length) * maxPts) * 100) / 100;
      return { isCorrect: allCorrect, earnedPoints: earned };
    }
    return { isCorrect: allCorrect, earnedPoints: allCorrect ? maxPts : 0 };
  }
  if (q.type === 'text' && ans.type === 'text') {
    const ok = isWrittenAnswerCorrect(ans.textAnswer, q.correctText, q.acceptedAnswers);
    return { isCorrect: ok, earnedPoints: ok ? maxPts : 0 };
  }
  return { isCorrect: false, earnedPoints: 0 };
}

function validateForPublish(comp: CompetitionPart, qs: CompetitionQuestion[]): PublishValidationIssue[] {
  const issues: PublishValidationIssue[] = [];
  if (!comp.title.trim()) issues.push({ message: 'عنوان المسابقة مطلوب.' });
  if (qs.length === 0) issues.push({ message: 'يجب إضافة سؤال واحد على الأقل قبل النشر.' });
  qs.forEach((q, idx) => {
    if (!q.text.trim()) issues.push({ message: `السؤال ${idx + 1} فارغ.` });
    if (q.type === 'true_false' && typeof q.correctBoolean !== 'boolean') {
      issues.push({ message: `السؤال ${idx + 1} (صح/خطأ) بدون إجابة صحيحة محددة.` });
    }
    if (q.type === 'mcq' && (!q.options || q.options.length < 2 || !q.correctOptionIds?.length)) {
      issues.push({ message: `السؤال ${idx + 1} (اختيار من متعدد) يحتاج خيارين وإجابة صحيحة.` });
    }
    if (q.type === 'table_matching' && (!q.rows?.length || !q.choices?.length)) {
      issues.push({ message: `السؤال ${idx + 1} (مطابقة) غير مكتمل.` });
    }
    if (q.type === 'text' && !String(q.correctText ?? '').trim()) {
      issues.push({ message: `السؤال ${idx + 1} (إجابة كتابية) بدون إجابة صحيحة نموذجية.` });
    }
  });
  return issues;
}

function fail(error: string, status = 400, extra?: Record<string, unknown>): never {
  const err = new Error(error) as Error & { status: number } & Record<string, unknown>;
  err.status = status;
  if (extra) Object.assign(err, extra);
  throw err;
}

function ensureAdminLocal(db: LocalDb): LocalUser {
  const u = getCurrentUser(db);
  if (!u) fail('يرجى تسجيل الدخول بحساب المسؤول.', 401);
  if (u.role !== 'admin') fail('هذه العملية متاحة لمسؤول المسابقات فقط.', 403);
  return u;
}

function ensureUniqueSlug(desired: string, existing: CompetitionPart[], ignoreId?: string): string {
  const base = desired || 'competition';
  let candidate = base;
  let counter = 2;
  const used = new Set(existing.filter((c) => c.id !== ignoreId).map((c) => c.slug.toLowerCase()));
  while (used.has(candidate.toLowerCase())) {
    candidate = `${base}-${counter++}`;
  }
  return candidate;
}

export async function handleLocalCompetitionsRequest(
  path: string,
  options: RequestInit = {}
): Promise<unknown> {
  const method = (options.method || 'GET').toUpperCase();
  const [pathname, queryString = ''] = path.split('?');
  const params = new URLSearchParams(queryString);
  const body = options.body ? (JSON.parse(String(options.body)) as Record<string, unknown>) : {};
  const isGateEndpoint = pathname.startsWith('/gate/');
  const isInstantAdminUserMutation =
    (method === 'POST' && pathname === '/admin/users') ||
    (method === 'PATCH' && /^\/admin\/users\/[^/]+\/(role|toggle-active)$/.test(pathname)) ||
    (method === 'POST' && /^\/admin\/users\/[^/]+\/reset-password$/.test(pathname)) ||
    (method === 'DELETE' && /^\/admin\/users\/[^/]+$/.test(pathname));
  const hasLocalDirtyOrPush = hasPendingPushFlag() || Boolean(inFlightPush);
  const forceCloudSync =
    !hasLocalDirtyOrPush &&
    (pathname === '/auth/login' ||
      pathname === '/auth/register' ||
      pathname === '/admin/users' ||
      pathname === '/admin/overview');
  const db =
    isGateEndpoint || isInstantAdminUserMutation
      ? loadDb()
      : await syncFromSheetsIfNeeded(forceCloudSync);

  // ---- Gate ----
  if (pathname === '/gate/status' && method === 'GET') {
    const unlocked =
      typeof sessionStorage !== 'undefined' && sessionStorage.getItem(LOCAL_GATE_KEY) === '1';
    return { ok: true, unlocked };
  }
  if (pathname === '/gate/verify' && method === 'POST') {
    const pw = String(body.password ?? '');
    const ok = await verifyPassword(normalizeDigits(pw).trim(), DEFAULT_GATE_HASH);
    if (!ok) {
      fail('كلمة المرور غير صحيحة. لا يمكن فتح لوحة المسابقات بدون كلمة المرور الصحيحة.', 401);
    }
    if (typeof sessionStorage !== 'undefined') sessionStorage.setItem(LOCAL_GATE_KEY, '1');
    return { ok: true, unlocked: true, gateToken: 'local-gate-unlocked' };
  }
  if (pathname === '/gate/lock' && method === 'POST') {
    if (typeof sessionStorage !== 'undefined') sessionStorage.removeItem(LOCAL_GATE_KEY);
    return { ok: true, unlocked: false };
  }

  // ---- Version & Meta ----
  if (pathname === '/version' && method === 'GET') {
    return { ok: true, version: db.version, updatedAt: db.updatedAt };
  }
  if (pathname === '/meta' && method === 'GET') {
    return {
      ok: true,
      adminConfigured: true,
      envAdminActive: false,
      supportWhatsAppNumber: db.settings.supportWhatsAppNumber,
      supportWelcomeText: db.settings.supportWelcomeText,
    };
  }

  // ---- Auth ----
  if (pathname === '/auth/me' && method === 'GET') {
    const u = getCurrentUser(db);
    const cnt = u ? db.attempts.filter((a) => a.userId === u.id && a.status !== 'in_progress').length : 0;
    return { ok: true, user: u ? toPublicUser(u, cnt) : null };
  }
  if (pathname === '/auth/logout' && method === 'POST') {
    setCurrentUserId(null);
    return { ok: true };
  }
  if (pathname === '/auth/login' && method === 'POST') {
    const rawName = String(body.fullName ?? '').trim();
    const pw = String(body.password ?? '');
    const norm = normalizeName(rawName);
    if (!norm || !pw) fail('يرجى إدخال الاسم وكلمة المرور.', 400);
    const found = db.users.find(
      (u) => !u.isImportedPlaceholder && normalizeName(u.fullName) === norm
    );
    if (!found) fail('لم يتم العثور على حساب بهذا الاسم.', 401);
    if (!found.isActive) fail('تم إيقاف هذا الحساب مؤقتاً.', 403);
    const valid =
      (await verifyPassword(pw, found.passwordHash)) ||
      (await verifyPassword(normalizeDigits(pw).trim(), found.passwordHash));
    if (!valid) fail('كلمة المرور غير صحيحة.', 401);
    setCurrentUserId(found.id);
    const cnt = db.attempts.filter((a) => a.userId === found.id && a.status !== 'in_progress').length;
    return { ok: true, token: `local_${found.id}`, user: toPublicUser(found, cnt) };
  }
  if (pathname === '/auth/register' && method === 'POST') {
    const nameCheck = validateTripartiteName(String(body.fullName ?? ''));
    if (!nameCheck.ok) fail(nameCheck.error, 400);
    const phoneCheck = normalizePhone(String(body.phone ?? ''));
    if (!phoneCheck.ok) fail(phoneCheck.error, 400);
    const pw = String(body.password ?? '');
    const cpw = String(body.confirmPassword ?? '');
    if (pw.length < 4) fail('كلمة المرور يجب أن تكون 4 أحرف أو أرقام على الأقل.', 400);
    if (pw !== cpw) fail('كلمتا المرور غير متطابقتين.', 400);
    const normName = normalizeName(nameCheck.fullName);
    if (db.users.some((u) => !u.isImportedPlaceholder && normalizeName(u.fullName) === normName)) {
      fail('يوجد حساب مسجل بهذا الاسم بالفعل. يمكنك تسجيل الدخول مباشرة.', 409);
    }
    if (db.users.some((u) => !u.isImportedPlaceholder && u.phone === phoneCheck.phone)) {
      fail('رقم التليفون مسجل بحساب آخر بالفعل.', 409);
    }
    const now = new Date().toISOString();
    const user: LocalUser = {
      id: makeId('usr'),
      fullName: nameCheck.fullName,
      phone: phoneCheck.phone,
      rawPhone: phoneCheck.rawPhone,
      email: String(body.email ?? '').trim() || undefined,
      passwordHash: await hashPassword(pw),
      role: 'participant',
      isActive: true,
      createdAt: now,
      updatedAt: now,
    };
    db.users.push(user);
    await saveDbAndFlush(db);
    setCurrentUserId(user.id);
    return { ok: true, token: `local_${user.id}`, user: toPublicUser(user, 0) };
  }
  if (pathname === '/auth/change-password' && method === 'POST') {
    const u = getCurrentUser(db);
    if (!u) fail('يرجى تسجيل الدخول أولاً.', 401);
    const cur = String(body.currentPassword ?? '');
    const next = String(body.newPassword ?? '');
    const conf = String(body.confirmPassword ?? '');
    if (!(await verifyPassword(cur, u.passwordHash))) fail('كلمة المرور الحالية غير صحيحة.', 400);
    if (next.length < 4) fail('كلمة المرور الجديدة قصيرة جداً.', 400);
    if (next !== conf) fail('تأكيد كلمة المرور غير مطابق.', 400);
    u.passwordHash = await hashPassword(next);
    u.updatedAt = new Date().toISOString();
    await saveDbAndFlush(db);
    return { ok: true };
  }

  // ---- Support ----
  if (pathname === '/support' && method === 'POST') {
    const u = getCurrentUser(db);
    const now = new Date().toISOString();
    const ticket: SupportTicket = {
      id: makeId('tkt'),
      userId: u?.id,
      fullName: String(body.fullName ?? '').trim(),
      phone: String(body.phone ?? '').trim(),
      type: (body.type as SupportTicketType) || 'other',
      message: String(body.message ?? '').trim(),
      status: 'new',
      createdAt: now,
      updatedAt: now,
    };
    if (!ticket.fullName || !ticket.phone || ticket.message.length < 5) {
      fail('يرجى تعبئة الاسم ورقم التليفون وتفاصيل المشكلة.', 400);
    }
    db.supportTickets.unshift(ticket);
    await saveDbAndFlush(db);
    return { ok: true, ticket };
  }

  // ---- Public list & play ----
  if (pathname === '/public' && method === 'GET') {
    const u = getCurrentUser(db);
    const userAttempts = u ? db.attempts.filter((a) => a.userId === u.id) : [];
    const series = [...db.series]
      .filter((s) => s.status === 'active')
      .sort((a, b) => a.sortOrder - b.sortOrder)
      .map((s) => ({
        ...s,
        competitions: db.competitions
          .filter((c) => c.seriesId === s.id && (c.status === 'published' || c.status === 'archived'))
          .sort((a, b) => a.partNumber - b.partNumber)
          .map((c) => buildSummary(c, s.title, db.questions, userAttempts)),
      }))
      .filter((s) => s.competitions.length > 0);
    return { ok: true, series };
  }

  const bySlugMatch = pathname.match(/^\/by-slug\/(.+)$/);
  if (bySlugMatch && method === 'GET') {
    const rawSlug = decodeURIComponent(bySlugMatch[1]).trim();
    const aliases = new Set(getCompetitionSlugAliases(rawSlug).map((s) => s.toLowerCase()));
    aliases.add(rawSlug.toLowerCase());
    const u = getCurrentUser(db);
    const comp = db.competitions.find((c) => aliases.has(c.slug.toLowerCase()));
    if (!comp) fail('المسابقة المطلوبة غير موجودة.', 404);
    if (u?.role !== 'admin' && comp.status !== 'published' && comp.status !== 'archived') {
      fail('هذه المسابقة غير منشورة حالياً.', 404);
    }
    const series = db.series.find((s) => s.id === comp.seriesId);
    const userAttempts = u ? db.attempts.filter((a) => a.userId === u.id && a.competitionId === comp.id) : [];
    return {
      ok: true,
      competition: buildSummary(comp, series?.title || 'سلسلة عامة', db.questions, userAttempts),
      attempts: userAttempts
        .sort((a, b) => new Date(b.startedAt).getTime() - new Date(a.startedAt).getTime())
        .map((a) => ({
          id: a.id,
          status: a.status,
          score: a.score,
          totalPoints: a.totalPoints,
          percentage: a.percentage,
          exactPercentage: a.exactPercentage ?? a.percentage,
          stars: a.stars ?? computeStarRating(a.exactPercentage ?? a.percentage),
          submittedAt: a.submittedAt,
          startedAt: a.startedAt,
          antiCheatLocked: Boolean(a.antiCheatLocked),
          antiCheatLockReason: a.antiCheatLockReason,
        })),
      requiresAuth: !u,
    };
  }

  const startMatch = pathname.match(/^\/([^/]+)\/attempts\/start$/);
  if (startMatch && method === 'POST') {
    const u = getCurrentUser(db);
    if (!u) fail('يجب تسجيل الدخول أولاً قبل بدء المسابقة.', 401);
    const compId = decodeURIComponent(startMatch[1]);
    const comp = db.competitions.find((c) => c.id === compId);
    if (!comp || comp.status !== 'published') fail('هذه المسابقة غير متاحة حالياً.', 404);
    const lockedAttempt = db.attempts.find(
      (a) => a.userId === u.id && a.competitionId === comp.id && a.antiCheatLocked
    );
    if (lockedAttempt) {
      fail(
        lockedAttempt.antiCheatLockReason ||
          'تم إغلاق هذه المسابقة لحسابك بسبب مخالفة نظام منع الغش. يرجى التواصل مع مسؤول المسابقات لفك القفل.',
        403
      );
    }
    const existing = db.attempts.find(
      (a) => a.userId === u.id && a.competitionId === comp.id && a.status === 'in_progress'
    );
    const qs = db.questions
      .filter((q) => q.competitionId === comp.id)
      .sort((a, b) => a.sortOrder - b.sortOrder);
    if (existing) {
      return {
        ok: true,
        attempt: {
          id: existing.id,
          competitionId: comp.id,
          startedAt: existing.startedAt,
          draftAnswers: existing.draftAnswers || {},
          status: existing.status,
          timerMinutes: comp.timerMinutes,
          lastSavedAt: existing.lastSavedAt || existing.startedAt,
        },
        competition: {
          id: comp.id,
          title: comp.title,
          slug: comp.slug,
          description: comp.description,
          timerMinutes: comp.timerMinutes,
          showCorrectAnswersAfterSubmit: comp.showCorrectAnswersAfterSubmit,
          antiCheatEnabled: Boolean(comp.antiCheatEnabled),
          aiAntiCheatEnabled: Boolean(comp.aiAntiCheatEnabled),
          antiCheatMaxViolations: clampMaxViolations(comp.antiCheatMaxViolations),
        },
        questions: qs.map(sanitizeQuestion),
      };
    }
    const finishedCount = db.attempts.filter(
      (a) => a.userId === u.id && a.competitionId === comp.id && a.status !== 'in_progress'
    ).length;
    if (finishedCount >= (comp.maxAttempts || 1)) {
      fail('لقد استنفدت عدد المحاولات المسموح بها لهذه المسابقة.', 400);
    }
    const now = new Date().toISOString();
    const totalPoints = Math.round(qs.reduce((s, q) => s + q.points, 0) * 100) / 100;
    const att: CompetitionAttempt = {
      id: makeId('att'),
      competitionId: comp.id,
      competitionTitle: comp.title,
      seriesId: comp.seriesId,
      seriesTitle: db.series.find((s) => s.id === comp.seriesId)?.title || '',
      userId: u.id,
      userFullName: u.fullName,
      userPhone: u.rawPhone || u.phone,
      source: 'website',
      status: 'in_progress',
      startedAt: now,
      submittedAt: null,
      lastSavedAt: now,
      durationSeconds: null,
      score: 0,
      totalPoints,
      percentage: 0,
      exactPercentage: 0,
      stars: 1,
      correctCount: 0,
      wrongCount: 0,
      unansweredCount: qs.length,
      draftAnswers: {},
      answers: [],
    };
    db.attempts.push(att);
    await saveDbAndFlush(db);
    return {
      ok: true,
      attempt: {
        id: att.id,
        competitionId: comp.id,
        startedAt: att.startedAt,
        draftAnswers: {},
        status: att.status,
        timerMinutes: comp.timerMinutes,
        lastSavedAt: now,
      },
      competition: {
        id: comp.id,
        title: comp.title,
        slug: comp.slug,
        description: comp.description,
        timerMinutes: comp.timerMinutes,
        showCorrectAnswersAfterSubmit: comp.showCorrectAnswersAfterSubmit,
        antiCheatEnabled: Boolean(comp.antiCheatEnabled),
        aiAntiCheatEnabled: Boolean(comp.aiAntiCheatEnabled),
        antiCheatMaxViolations: clampMaxViolations(comp.antiCheatMaxViolations),
      },
      questions: qs.map(sanitizeQuestion),
    };
  }

  const draftMatch = pathname.match(/^\/attempts\/([^/]+)\/draft$/);
  if (draftMatch && method === 'PUT') {
    const u = getCurrentUser(db);
    if (!u) fail('يرجى تسجيل الدخول.', 401);
    const att = db.attempts.find((a) => a.id === decodeURIComponent(draftMatch[1]) && a.userId === u.id);
    if (!att || att.status !== 'in_progress') fail('المحاولة غير متاحة للتعديل.', 404);
    att.draftAnswers = (body.draftAnswers as Record<string, SubmittedAnswerValue>) || {};
    att.lastSavedAt = new Date().toISOString();
    saveDb(db);
    return { ok: true, lastSavedAt: att.lastSavedAt };
  }

  const acViolationMatch = pathname.match(/^\/attempts\/([^/]+)\/anticheat-violation$/);
  if (acViolationMatch && method === 'POST') {
    const u = getCurrentUser(db);
    if (!u) fail('يرجى تسجيل الدخول.', 401);
    const att = db.attempts.find((a) => a.id === decodeURIComponent(acViolationMatch[1]) && a.userId === u.id);
    if (!att) fail('المحاولة غير موجودة.', 404);
    const comp = db.competitions.find((c) => c.id === att.competitionId);
    const now = new Date().toISOString();
    const incomingViolation = body.violation as AntiCheatViolation | undefined;
    if (incomingViolation && incomingViolation.type) {
      if (!Array.isArray(att.antiCheatViolations)) att.antiCheatViolations = [];
      att.antiCheatViolations.push({
        ...incomingViolation,
        timestamp: incomingViolation.timestamp || now,
      });
    }
    if (body.draftAnswers && typeof body.draftAnswers === 'object') {
      att.draftAnswers = body.draftAnswers as Record<string, SubmittedAnswerValue>;
    }
    const qs = db.questions
      .filter((q) => q.competitionId === att.competitionId)
      .sort((a, b) => a.sortOrder - b.sortOrder);
    const lockNow = Boolean(body.lockAttempt);
    if (lockNow && !att.antiCheatLocked) {
      att.antiCheatLocked = true;
      att.antiCheatLockedAt = now;
      att.antiCheatLockReason =
        String(body.lockReason || '').trim() ||
        'تم إغلاق المسابقة تلقائياً بسبب مخالفة نظام منع الغش.';
    }
    if (lockNow && att.status === 'in_progress') {
      const answersMap = att.draftAnswers || {};
      let score = 0;
      let totalPoints = 0;
      let correctCount = 0;
      let wrongCount = 0;
      let unansweredCount = 0;
      const records: AttemptAnswerRecord[] = qs.map((q) => {
        const val = answersMap[q.id];
        const hasVal =
          val &&
          ((val.type === 'mcq' && val.selectedOptionIds.length > 0) ||
            (val.type === 'true_false' && typeof val.selectedBoolean === 'boolean') ||
            (val.type === 'table_matching' && Object.keys(val.rowSelections || {}).length > 0) ||
            (val.type === 'text' && String(val.textAnswer || '').trim().length > 0));
        const { isCorrect, earnedPoints } = gradeQuestionLocal(q, val);
        const maxPoints = Number(q.points) || 0;
        const isPartiallyCorrect = !isCorrect && earnedPoints > 0 && earnedPoints < maxPoints;
        score += earnedPoints;
        totalPoints += maxPoints;
        if (!hasVal) {
          unansweredCount++;
          wrongCount++;
        } else if (isCorrect) {
          correctCount++;
        } else {
          wrongCount++;
        }
        return {
          questionId: q.id,
          answer: val || null,
          earnedPoints,
          maxPoints,
          isCorrect,
          ...(isPartiallyCorrect ? { isPartiallyCorrect: true } : {}),
          snapshot: {
            questionId: q.id,
            type: q.type,
            text: q.text,
            points: maxPoints,
            sortOrder: q.sortOrder,
            explanation: q.explanation,
            imageUrl: q.imageUrl,
            imageWidthPercent: q.imageUrl ? q.imageWidthPercent : undefined,
            imageMaxHeightPx: q.imageUrl ? q.imageMaxHeightPx : undefined,
            imageFit: q.imageUrl ? q.imageFit : undefined,
            allowMultiple: q.allowMultiple,
            options: q.options,
            correctOptionIds: q.correctOptionIds,
            correctBoolean: q.correctBoolean,
            choices: q.choices,
            rows: q.rows,
            partialCredit: q.partialCredit,
            correctText: q.correctText,
            acceptedAnswers: q.acceptedAnswers,
            textPlaceholder: q.textPlaceholder,
          },
        };
      });
      score = Math.round(score * 100) / 100;
      totalPoints = Math.round(totalPoints * 100) / 100;
      const exactPercentage = computeExactPercentage(score, totalPoints);
      att.score = score;
      att.totalPoints = totalPoints;
      att.exactPercentage = exactPercentage;
      att.percentage = Math.round(exactPercentage);
      att.stars = computeStarRating(exactPercentage);
      att.correctCount = correctCount;
      att.wrongCount = wrongCount;
      att.unansweredCount = unansweredCount;
      att.answers = records;
      att.submittedAt = now;
      att.durationSeconds = Math.max(
        1,
        Math.round((new Date(now).getTime() - new Date(att.startedAt).getTime()) / 1000)
      );
      att.status = 'completed';
    }
    const risk = computeAiCheatRiskAssessment(att.antiCheatViolations, {
      durationSeconds: att.durationSeconds,
      questionCount: qs.length,
      locked: Boolean(att.antiCheatLocked),
    });
    att.aiCheatRiskScore = risk.score;
    att.aiCheatRiskLevel = risk.level;
    att.aiCheatFlags = risk.flags;
    att.lastSavedAt = now;
    await saveDbAndFlush(db);
    return {
      ok: true,
      locked: Boolean(att.antiCheatLocked),
      attempt: att,
      showCorrectAnswersAfterSubmit: comp?.showCorrectAnswersAfterSubmit !== false,
      violationsCount: (att.antiCheatViolations || []).length,
      aiCheatRiskScore: risk.score,
    };
  }

  const submitMatch = pathname.match(/^\/attempts\/([^/]+)\/submit$/);
  if (submitMatch && method === 'POST') {
    const u = getCurrentUser(db);
    if (!u) fail('يرجى تسجيل الدخول.', 401);
    const att = db.attempts.find((a) => a.id === decodeURIComponent(submitMatch[1]) && a.userId === u.id);
    if (!att) fail('المحاولة غير موجودة.', 404);
    const comp = db.competitions.find((c) => c.id === att.competitionId);
    if (att.status !== 'in_progress') {
      return {
        ok: true,
        alreadySubmitted: true,
        attempt: att,
        showCorrectAnswersAfterSubmit: comp?.showCorrectAnswersAfterSubmit !== false,
      };
    }
    const answersMap = (body.answers as Record<string, SubmittedAnswerValue>) || att.draftAnswers || {};
    const qs = db.questions
      .filter((q) => q.competitionId === att.competitionId)
      .sort((a, b) => a.sortOrder - b.sortOrder);
    let score = 0;
    let totalPoints = 0;
    let correctCount = 0;
    let wrongCount = 0;
    let unansweredCount = 0;
    const records: AttemptAnswerRecord[] = qs.map((q) => {
      const val = answersMap[q.id];
      const hasVal =
        val &&
        ((val.type === 'mcq' && val.selectedOptionIds.length > 0) ||
          (val.type === 'true_false' && typeof val.selectedBoolean === 'boolean') ||
          (val.type === 'table_matching' && Object.keys(val.rowSelections || {}).length > 0) ||
          (val.type === 'text' && String(val.textAnswer || '').trim().length > 0));
      const { isCorrect, earnedPoints } = gradeQuestionLocal(q, val);
      const maxPoints = Number(q.points) || 0;
      const isPartiallyCorrect = !isCorrect && earnedPoints > 0 && earnedPoints < maxPoints;
      score += earnedPoints;
      totalPoints += maxPoints;
      if (!hasVal) {
        unansweredCount++;
        wrongCount++;
      } else if (isCorrect) {
        correctCount++;
      } else {
        wrongCount++;
      }
      return {
        questionId: q.id,
        answer: val || null,
        earnedPoints,
        maxPoints,
        isCorrect,
        ...(isPartiallyCorrect ? { isPartiallyCorrect: true } : {}),
        snapshot: {
          questionId: q.id,
          type: q.type,
          text: q.text,
          points: maxPoints,
          sortOrder: q.sortOrder,
          explanation: q.explanation,
          imageUrl: q.imageUrl,
          imageWidthPercent: q.imageUrl ? q.imageWidthPercent : undefined,
          imageMaxHeightPx: q.imageUrl ? q.imageMaxHeightPx : undefined,
          imageFit: q.imageUrl ? q.imageFit : undefined,
          allowMultiple: q.allowMultiple,
          options: q.options,
          correctOptionIds: q.correctOptionIds,
          correctBoolean: q.correctBoolean,
          choices: q.choices,
          rows: q.rows,
          partialCredit: q.partialCredit,
          correctText: q.correctText,
          acceptedAnswers: q.acceptedAnswers,
          textPlaceholder: q.textPlaceholder,
        },
      };
    });
    const now = new Date().toISOString();
    const acMeta = body.antiCheatMeta as
      | { violations?: AntiCheatViolation[]; locked?: boolean; lockReason?: string }
      | undefined;
    if (acMeta?.violations && Array.isArray(acMeta.violations) && acMeta.violations.length > 0) {
      const existingIds = new Set((att.antiCheatViolations || []).map((v) => v.id));
      const merged = [...(att.antiCheatViolations || [])];
      for (const v of acMeta.violations) {
        if (v && (!v.id || !existingIds.has(v.id))) merged.push(v);
      }
      att.antiCheatViolations = merged;
    }
    if (acMeta?.locked) {
      att.antiCheatLocked = true;
      att.antiCheatLockedAt = att.antiCheatLockedAt || now;
      att.antiCheatLockReason =
        acMeta.lockReason ||
        att.antiCheatLockReason ||
        'تم إغلاق المسابقة تلقائياً بسبب مخالفة نظام منع الغش.';
    }
    score = Math.round(score * 100) / 100;
    totalPoints = Math.round(totalPoints * 100) / 100;
    const exactPercentage = computeExactPercentage(score, totalPoints);
    att.score = score;
    att.totalPoints = totalPoints;
    att.exactPercentage = exactPercentage;
    att.percentage = Math.round(exactPercentage);
    att.stars = computeStarRating(exactPercentage);
    att.correctCount = correctCount;
    att.wrongCount = wrongCount;
    att.unansweredCount = unansweredCount;
    att.answers = records;
    att.draftAnswers = {};
    att.submittedAt = now;
    att.durationSeconds = Math.max(
      1,
      Math.round((new Date(now).getTime() - new Date(att.startedAt).getTime()) / 1000)
    );
    att.status = 'completed';
    const risk = computeAiCheatRiskAssessment(att.antiCheatViolations, {
      durationSeconds: att.durationSeconds,
      questionCount: qs.length,
      locked: Boolean(att.antiCheatLocked),
    });
    att.aiCheatRiskScore = risk.score;
    att.aiCheatRiskLevel = risk.level;
    att.aiCheatFlags = risk.flags;
    await saveDbAndFlush(db);
    return {
      ok: true,
      alreadySubmitted: false,
      attempt: att,
      showCorrectAnswersAfterSubmit: comp?.showCorrectAnswersAfterSubmit !== false,
    };
  }

  if (pathname === '/my-attempts' && method === 'GET') {
    const u = getCurrentUser(db);
    if (!u) fail('يرجى تسجيل الدخول.', 401);
    const list = db.attempts
      .filter((a) => a.userId === u.id)
      .sort((a, b) => new Date(b.submittedAt || b.startedAt).getTime() - new Date(a.submittedAt || a.startedAt).getTime())
      .map((a) => {
        const comp = db.competitions.find((c) => c.id === a.competitionId);
        return {
          id: a.id,
          competitionId: a.competitionId,
          competitionSlug: comp?.slug || '',
          competitionTitle: a.competitionTitle,
          seriesId: a.seriesId,
          seriesTitle: a.seriesTitle,
          score: a.score,
          totalPoints: a.totalPoints,
          percentage: a.percentage,
          exactPercentage: a.exactPercentage ?? a.percentage,
          stars: a.stars ?? computeStarRating(a.exactPercentage ?? a.percentage),
          correctCount: a.correctCount,
          wrongCount: a.wrongCount,
          unansweredCount: a.unansweredCount,
          startedAt: a.startedAt,
          submittedAt: a.submittedAt,
          durationSeconds: a.durationSeconds,
          source: a.source,
          status: a.status,
          showCorrectAnswersAfterSubmit: comp?.showCorrectAnswersAfterSubmit !== false,
        };
      });
    return { ok: true, attempts: list };
  }

  const attDetailMatch = pathname.match(/^\/attempts\/([^/]+)$/);
  if (attDetailMatch && method === 'GET') {
    const u = getCurrentUser(db);
    if (!u) fail('يرجى تسجيل الدخول.', 401);
    const att = db.attempts.find((a) => a.id === decodeURIComponent(attDetailMatch[1]));
    if (!att) fail('المحاولة غير موجودة.', 404);
    if (att.userId !== u.id && u.role !== 'admin') fail('غير مصرح.', 403);
    const comp = db.competitions.find((c) => c.id === att.competitionId);
    return {
      ok: true,
      attempt: att,
      competitionSlug: comp?.slug || '',
      showCorrectAnswersAfterSubmit: comp?.showCorrectAnswersAfterSubmit !== false || u.role === 'admin',
    };
  }

  // ---- Admin APIs ----
  if (pathname.startsWith('/admin/')) {
    const adminUser = ensureAdminLocal(db);

    if (pathname === '/admin/overview' && method === 'GET') {
      const done = db.attempts.filter((a) => a.status !== 'in_progress');
      const avgStars = done.length
        ? Math.round((done.reduce((s, a) => s + (a.stars || 1), 0) / done.length) * 10) / 10
        : 0;
      return {
        ok: true,
        stats: {
          seriesCount: db.series.length,
          competitionsCount: db.competitions.length,
          publishedCount: db.competitions.filter((c) => c.status === 'published').length,
          draftCount: db.competitions.filter((c) => c.status === 'draft').length,
          unpublishedCount: db.competitions.filter((c) => c.status === 'unpublished').length,
          archivedCount: db.competitions.filter((c) => c.status === 'archived').length,
          participantsCount: db.users.filter((u) => u.role === 'participant').length,
          attemptsCount: done.length,
          openTicketsCount: db.supportTickets.filter((t) => t.status !== 'resolved').length,
          avgStars,
        },
      };
    }

    if (pathname === '/admin/covers/upload' && method === 'POST') {
      const dataUrl = String(body.dataUrl ?? '');
      if (!dataUrl.startsWith('data:image/')) fail('صيغة الصورة غير مدعومة.', 400);
      return { ok: true, coverImageUrl: dataUrl, mimeType: 'image/jpeg' };
    }

    if (pathname === '/admin/series' && method === 'GET') {
      return {
        ok: true,
        series: [...db.series]
          .sort((a, b) => a.sortOrder - b.sortOrder)
          .map((s) => ({
            ...s,
            competitionCount: db.competitions.filter((c) => c.seriesId === s.id).length,
          })),
      };
    }
    if (pathname === '/admin/series' && method === 'POST') {
      const now = new Date().toISOString();
      const s: CompetitionSeries = {
        id: makeId('ser'),
        title: String(body.title ?? '').trim(),
        description: String(body.description ?? '').trim(),
        sortOrder: Number(body.sortOrder) || db.series.length + 1,
        status: 'active',
        createdAt: now,
        updatedAt: now,
      };
      if (!s.title) fail('يرجى إدخال عنوان السلسلة.', 400);
      db.series.push(s);
      await saveDbAndFlush(db);
      return { ok: true, series: s };
    }
    const serIdMatch = pathname.match(/^\/admin\/series\/([^/]+)$/);
    if (serIdMatch && method === 'PUT') {
      const s = db.series.find((x) => x.id === decodeURIComponent(serIdMatch[1]));
      if (!s) fail('السلسلة غير موجودة.', 404);
      if (body.title !== undefined) s.title = String(body.title).trim();
      if (body.description !== undefined) s.description = String(body.description).trim();
      if (body.sortOrder !== undefined) s.sortOrder = Number(body.sortOrder) || s.sortOrder;
      if (body.status === 'active' || body.status === 'archived') s.status = body.status;
      s.updatedAt = new Date().toISOString();
      await saveDbAndFlush(db);
      return { ok: true, series: s };
    }
    if (serIdMatch && method === 'DELETE') {
      const id = decodeURIComponent(serIdMatch[1]);
      if (db.competitions.some((c) => c.seriesId === id)) {
        fail('لا يمكن حذف سلسلة تحتوي على أجزاء.', 400);
      }
      db.series = db.series.filter((s) => s.id !== id);
      markDeleted(db, id);
      await saveDbAndFlush(db);
      return { ok: true };
    }

    if (pathname === '/admin/competitions' && method === 'GET') {
      const sm = new Map(db.series.map((s) => [s.id, s.title]));
      return {
        ok: true,
        competitions: db.competitions.map((c) => {
          const qs = db.questions.filter((q) => q.competitionId === c.id);
          return {
            ...c,
            seriesTitle: sm.get(c.seriesId) || 'سلسلة عامة',
            questionCount: qs.length,
            totalPoints: Math.round(qs.reduce((acc, q) => acc + q.points, 0) * 100) / 100,
            attemptCount: db.attempts.filter((a) => a.competitionId === c.id && a.status !== 'in_progress').length,
          };
        }),
      };
    }
    if (pathname === '/admin/competitions' && method === 'POST') {
      const now = new Date().toISOString();
      const series = db.series.find((s) => s.id === body.seriesId);
      if (!series) fail('يرجى اختيار سلسلة صالحة.', 400);
      const title = String(body.title ?? '').trim();
      if (!title) fail('يرجى إدخال عنوان المسابقة.', 400);
      const partNumber = Math.max(1, Math.round(Number(body.partNumber) || 1));
      const slug = ensureUniqueSlug(
        buildCompetitionSlug({
          seriesTitle: series.title,
          title,
          partNumber,
          customSlug: String(body.slug ?? '').trim() || undefined,
        }),
        db.competitions
      );
      const comp: CompetitionPart = {
        id: makeId('comp'),
        seriesId: series.id,
        title,
        partNumber,
        description: String(body.description ?? '').trim(),
        slug,
        coverImageUrl: String(body.coverImageUrl ?? '').trim() || undefined,
        status: 'draft',
        maxAttempts: Math.max(1, Math.round(Number(body.maxAttempts) || 1)),
        showCorrectAnswersAfterSubmit: body.showCorrectAnswersAfterSubmit !== false,
        timerMinutes: body.timerMinutes ? Math.max(1, Math.round(Number(body.timerMinutes))) : null,
        antiCheatEnabled: Boolean(body.antiCheatEnabled),
        aiAntiCheatEnabled: Boolean(body.aiAntiCheatEnabled),
        antiCheatMaxViolations: clampMaxViolations(body.antiCheatMaxViolations),
        publishedAt: null,
        createdAt: now,
        updatedAt: now,
      };
      db.competitions.push(comp);
      await saveDbAndFlush(db);
      return { ok: true, competition: comp };
    }
    const compActionMatch = pathname.match(/^\/admin\/competitions\/([^/]+)\/(publish|unpublish|archive|duplicate|preview|questions)$/);
    if (compActionMatch) {
      const cid = decodeURIComponent(compActionMatch[1]);
      const action = compActionMatch[2];
      const comp = db.competitions.find((c) => c.id === cid);
      if (!comp) fail('المسابقة غير موجودة.', 404);
      if (action === 'publish' && method === 'POST') {
        const qs = db.questions.filter((q) => q.competitionId === comp.id);
        const issues = validateForPublish(comp, qs);
        if (issues.length > 0) fail(issues[0].message, 400, { issues });
        comp.status = 'published';
        comp.publishedAt = new Date().toISOString();
        comp.updatedAt = comp.publishedAt;
        await saveDbAndFlush(db);
        return { ok: true, competition: comp };
      }
      if (action === 'unpublish' && method === 'POST') {
        comp.status = 'unpublished';
        comp.updatedAt = new Date().toISOString();
        await saveDbAndFlush(db);
        return { ok: true, competition: comp };
      }
      if (action === 'archive' && method === 'POST') {
        comp.status = 'archived';
        comp.updatedAt = new Date().toISOString();
        await saveDbAndFlush(db);
        return { ok: true, competition: comp };
      }
      if (action === 'duplicate' && method === 'POST') {
        const now = new Date().toISOString();
        const newId = makeId('comp');
        const copy: CompetitionPart = {
          ...comp,
          id: newId,
          title: `${comp.title} (نسخة)`,
          partNumber: comp.partNumber + 1,
          slug: ensureUniqueSlug(`${comp.slug}-copy`, db.competitions),
          status: 'draft',
          publishedAt: null,
          createdAt: now,
          updatedAt: now,
        };
        db.competitions.push(copy);
        db.questions
          .filter((q) => q.competitionId === comp.id)
          .forEach((q) => {
            db.questions.push({ ...JSON.parse(JSON.stringify(q)), id: makeId('q'), competitionId: newId, createdAt: now, updatedAt: now });
          });
        await saveDbAndFlush(db);
        return { ok: true, competition: copy };
      }
      if (action === 'preview' && method === 'GET') {
        const qs = db.questions.filter((q) => q.competitionId === comp.id).sort((a, b) => a.sortOrder - b.sortOrder);
        return {
          ok: true,
          competition: {
            ...comp,
            seriesTitle: db.series.find((s) => s.id === comp.seriesId)?.title || '',
            totalPoints: Math.round(qs.reduce((s, q) => s + q.points, 0) * 100) / 100,
          },
          questions: qs.map(sanitizeQuestion),
        };
      }
      if (action === 'questions' && method === 'GET') {
        const qs = db.questions.filter((q) => q.competitionId === comp.id).sort((a, b) => a.sortOrder - b.sortOrder);
        return {
          ok: true,
          competition: comp,
          questions: qs,
          attemptCount: db.attempts.filter((a) => a.competitionId === comp.id).length,
        };
      }
      if (action === 'questions' && method === 'POST') {
        const now = new Date().toISOString();
        const qsCount = db.questions.filter((q) => q.competitionId === comp.id).length;
        const q: CompetitionQuestion = {
          ...(body as unknown as CompetitionQuestion),
          id: makeId('q'),
          competitionId: comp.id,
          sortOrder: qsCount + 1,
          points: Number(body.points) || 1,
          createdAt: now,
          updatedAt: now,
        };
        db.questions.push(q);
        await saveDbAndFlush(db);
        return { ok: true, question: q };
      }
    }
    const compIdMatch = pathname.match(/^\/admin\/competitions\/([^/]+)$/);
    if (compIdMatch && method === 'PUT') {
      const comp = db.competitions.find((c) => c.id === decodeURIComponent(compIdMatch[1]));
      if (!comp) fail('المسابقة غير موجودة.', 404);
      if (body.seriesId !== undefined) comp.seriesId = String(body.seriesId);
      if (body.title !== undefined) comp.title = String(body.title).trim();
      if (body.description !== undefined) comp.description = String(body.description).trim();
      if (body.partNumber !== undefined) comp.partNumber = Math.max(1, Math.round(Number(body.partNumber) || 1));
      if (body.slug !== undefined && String(body.slug).trim()) {
        comp.slug = ensureUniqueSlug(String(body.slug).trim(), db.competitions, comp.id);
      }
      if (body.coverImageUrl !== undefined) comp.coverImageUrl = String(body.coverImageUrl).trim() || undefined;
      if (body.maxAttempts !== undefined) comp.maxAttempts = Math.max(1, Math.round(Number(body.maxAttempts) || 1));
      if (body.showCorrectAnswersAfterSubmit !== undefined) {
        comp.showCorrectAnswersAfterSubmit = Boolean(body.showCorrectAnswersAfterSubmit);
      }
      if (body.timerMinutes !== undefined) {
        comp.timerMinutes = body.timerMinutes ? Math.max(1, Math.round(Number(body.timerMinutes))) : null;
      }
      if (body.antiCheatEnabled !== undefined) {
        comp.antiCheatEnabled = Boolean(body.antiCheatEnabled);
      }
      if (body.aiAntiCheatEnabled !== undefined) {
        comp.aiAntiCheatEnabled = Boolean(body.aiAntiCheatEnabled);
      }
      if (body.antiCheatMaxViolations !== undefined) {
        comp.antiCheatMaxViolations = clampMaxViolations(body.antiCheatMaxViolations);
      }
      comp.updatedAt = new Date().toISOString();
      await saveDbAndFlush(db);
      return { ok: true, competition: comp };
    }
    if (compIdMatch && method === 'DELETE') {
      const id = decodeURIComponent(compIdMatch[1]);
      db.questions.filter((q) => q.competitionId === id).forEach((q) => markDeleted(db, q.id));
      db.attempts.filter((a) => a.competitionId === id).forEach((a) => markDeleted(db, a.id));
      db.competitions = db.competitions.filter((c) => c.id !== id);
      db.questions = db.questions.filter((q) => q.competitionId !== id);
      db.attempts = db.attempts.filter((a) => a.competitionId !== id);
      markDeleted(db, id);
      await saveDbAndFlush(db);
      return { ok: true };
    }

    const qIdMatch = pathname.match(/^\/admin\/questions\/([^/]+)$/);
    if (qIdMatch && method === 'PUT') {
      const q = db.questions.find((x) => x.id === decodeURIComponent(qIdMatch[1]));
      if (!q) fail('السؤال غير موجود.', 404);
      Object.assign(q, body, { id: q.id, competitionId: q.competitionId, updatedAt: new Date().toISOString() });
      await saveDbAndFlush(db);
      return { ok: true, question: q, recalculatedCount: 0 };
    }
    if (qIdMatch && method === 'DELETE') {
      const id = decodeURIComponent(qIdMatch[1]);
      db.questions = db.questions.filter((x) => x.id !== id);
      markDeleted(db, id);
      await saveDbAndFlush(db);
      return { ok: true, recalculatedCount: 0 };
    }

    const qDupMatch = pathname.match(/^\/admin\/questions\/([^/]+)\/duplicate$/);
    if (qDupMatch && method === 'POST') {
      const orig = db.questions.find((x) => x.id === decodeURIComponent(qDupMatch[1]));
      if (!orig) fail('السؤال غير موجود.', 404);
      const siblings = db.questions.filter((x) => x.competitionId === orig.competitionId);
      const now = new Date().toISOString();
      const copy: CompetitionQuestion = {
        ...(JSON.parse(JSON.stringify(orig)) as CompetitionQuestion),
        id: makeId('q'),
        sortOrder: siblings.length + 1,
        createdAt: now,
        updatedAt: now,
      } as CompetitionQuestion;
      db.questions.push(copy);
      await saveDbAndFlush(db);
      return { ok: true, question: copy };
    }

    const qReorderMatch = pathname.match(/^\/admin\/competitions\/([^/]+)\/questions\/reorder$/);
    if (qReorderMatch && method === 'POST') {
      const cid = decodeURIComponent(qReorderMatch[1]);
      const orderedIds = Array.isArray(body.orderedIds) ? body.orderedIds.map(String) : [];
      const orderMap = new Map(orderedIds.map((id, i) => [id, i + 1]));
      const now = new Date().toISOString();
      db.questions.forEach((q) => {
        if (q.competitionId === cid && orderMap.has(q.id)) {
          q.sortOrder = orderMap.get(q.id)!;
          (q as CompetitionQuestion & { updatedAt?: string }).updatedAt = now;
        }
      });
      await saveDbAndFlush(db);
      const questions = db.questions
        .filter((q) => q.competitionId === cid)
        .sort((a, b) => a.sortOrder - b.sortOrder);
      return { ok: true, questions };
    }

    if (pathname === '/admin/attempts' && method === 'GET') {
      let list = [...db.attempts];
      const fSeries = params.get('seriesId') || '';
      const fComp = params.get('competitionId') || '';
      const fStatus = params.get('status') || '';
      const fSource = params.get('source') || '';
      const fSearch = (params.get('search') || '').trim().toLowerCase();
      if (fSeries) list = list.filter((a) => a.seriesId === fSeries);
      if (fComp) list = list.filter((a) => a.competitionId === fComp);
      if (fStatus) list = list.filter((a) => a.status === fStatus);
      if (fSource) list = list.filter((a) => a.source === fSource);
      if (fSearch) {
        list = list.filter(
          (a) =>
            (a.userFullName || '').toLowerCase().includes(fSearch) ||
            (a.userPhone || '').includes(fSearch)
        );
      }
      return { ok: true, attempts: list };
    }

    const attDelMatch = pathname.match(/^\/admin\/attempts\/([^/]+)$/);
    if (attDelMatch && method === 'DELETE') {
      const id = decodeURIComponent(attDelMatch[1]);
      const target = db.attempts.find((a) => a.id === id);
      if (!target) fail('المحاولة غير موجودة.', 404);
      db.attempts = db.attempts.filter((a) => a.id !== id);
      markDeleted(db, id);
      db.auditLogs.unshift({
        id: makeId('log'),
        action: 'حذف محاولة',
        entityType: 'attempt',
        entityId: id,
        entityTitle: `${target.userFullName} — ${target.competitionTitle}`,
        actorId: adminUser.id,
        actorName: adminUser.fullName,
        actorRole: adminUser.role,
        details: String(body.reason || 'حذف من الأرشيف'),
        createdAt: new Date().toISOString(),
      });
      await saveDbAndFlush(db);
      return { ok: true };
    }

    const attUnlockMatch = pathname.match(/^\/admin\/attempts\/([^/]+)\/unlock$/);
    if (attUnlockMatch && method === 'POST') {
      const id = decodeURIComponent(attUnlockMatch[1]);
      const target = db.attempts.find((a) => a.id === id);
      if (!target) fail('المحاولة غير موجودة.', 404);
      target.antiCheatLocked = false;
      target.antiCheatLockedAt = null;
      target.antiCheatLockReason = undefined;
      target.status = 'in_progress';
      target.submittedAt = null;
      target.lastSavedAt = new Date().toISOString();
      db.auditLogs.unshift({
        id: makeId('log'),
        action: 'فك قفل منع الغش',
        entityType: 'attempt',
        entityId: id,
        entityTitle: `${target.userFullName} — ${target.competitionTitle}`,
        actorId: adminUser.id,
        actorName: adminUser.fullName,
        actorRole: adminUser.role,
        details: String(body.reason || 'إعادة فتح المسابقة للمشارك بعد مراجعة المسؤول'),
        createdAt: new Date().toISOString(),
      });
      await saveDbAndFlush(db);
      return { ok: true, attempt: target };
    }
    if (pathname === '/admin/users' && method === 'GET') {
      const q = (params.get('search') || '').trim().toLowerCase();
      const primaryId = resolvePrimaryAdminId(db.users);
      const users = db.users
        .filter((u) => !q || u.fullName.toLowerCase().includes(q) || u.rawPhone.includes(q))
        .map((u) => {
          const pub = toPublicUser(
            u,
            db.attempts.filter((a) => a.userId === u.id && a.status !== 'in_progress').length
          );
          pub.isPrimaryAdmin = primaryId !== null && u.id === primaryId;
          return pub;
        })
        .sort((a, b) => {
          if (Boolean(a.isPrimaryAdmin) !== Boolean(b.isPrimaryAdmin)) return a.isPrimaryAdmin ? -1 : 1;
          if (a.role !== b.role) return a.role === 'admin' ? -1 : 1;
          return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
        });
      return { ok: true, users };
    }
    const primaryAdminIdLocal = resolvePrimaryAdminId(db.users);
    const actorIsPrimaryLocal =
      primaryAdminIdLocal !== null && adminUser.id === primaryAdminIdLocal;
    if (pathname === '/admin/users' && method === 'POST') {
      const role = body.role === 'admin' ? 'admin' : 'participant';
      if (role === 'admin' && !actorIsPrimaryLocal) {
        fail('إضافة حساب أدمن جديد متاحة فقط من داخل حساب الأدمن الرئيسي (جرجس سمير).', 403);
      }
      const nc = role === 'admin' ? validateAdminName(String(body.fullName ?? '')) : validateTripartiteName(String(body.fullName ?? ''));
      if (!nc.ok) fail(nc.error, 400);
      const pw = String(body.password ?? '');
      if (pw.length < 4 || pw !== String(body.confirmPassword ?? '')) fail('تحقق من كلمة المرور وتأكيدها.', 400);
      const ncNorm = normalizeName(nc.fullName);
      if (db.users.some((u) => !u.isImportedPlaceholder && normalizeName(u.fullName) === ncNorm)) {
        fail('يوجد حساب مسجل بهذا الاسم بالفعل.', 409);
      }
      const now = nextMonotonicIso(db.updatedAt);
      const newUser: LocalUser = {
        id: makeId('usr'),
        fullName: nc.fullName,
        phone: String(body.phone ?? '').replace(/\D/g, '') || makeId('ph'),
        rawPhone: String(body.phone ?? '').trim(),
        passwordHash: await hashPassword(pw),
        role,
        isPrimaryAdmin: false,
        isActive: true,
        createdAt: now,
        updatedAt: now,
      };
      db.users.push(newUser);
      db.auditLogs.unshift({
        id: makeId('log'),
        action: role === 'admin' ? 'إضافة أدمن إضافي' : 'إضافة مشارك',
        entityType: 'user',
        entityId: newUser.id,
        entityTitle: newUser.fullName,
        actorId: adminUser.id,
        actorName: adminUser.fullName,
        actorRole: adminUser.role,
        details: role === 'admin' ? 'تم إنشاء حساب أدمن جديد' : 'تم إنشاء حساب مشارك جديد',
        createdAt: now,
      });
      saveDbImmediateBackground(db);
      return { ok: true, user: toPublicUser(newUser, 0) };
    }
    const userEditMatch = pathname.match(/^\/admin\/users\/([^/]+)$/);
    if (userEditMatch && method === 'PATCH') {
      if (!actorIsPrimaryLocal) {
        fail('تعديل بيانات المشاركين والأدمن متاح فقط للأدمن الرئيسي (جرجس سمير).', 403);
      }
      const targetId = decodeURIComponent(userEditMatch[1]);
      const target = db.users.find((u) => u.id === targetId);
      if (!target) fail('الحساب غير موجود.', 404);
      const targetIsPrimary = primaryAdminIdLocal !== null && target.id === primaryAdminIdLocal;

      let nextRole: 'admin' | 'participant' = target.role;
      if (body.role !== undefined) {
        if (body.role !== 'admin' && body.role !== 'participant') fail('نوع الصلاحية غير صالح.', 400);
        if (targetIsPrimary && body.role !== 'admin') fail('لا يمكن تغيير صلاحية الأدمن الرئيسي.', 403);
        if (target.id === adminUser.id && body.role !== target.role) fail('لا يمكنك تعديل صلاحية حسابك الحالي.', 400);
        nextRole = body.role;
      }

      let nextActive = target.isActive;
      if (body.isActive !== undefined) {
        if (targetIsPrimary && !body.isActive) fail('لا يمكن إيقاف حساب الأدمن الرئيسي.', 403);
        if (target.id === adminUser.id && !body.isActive) fail('لا يمكنك إيقاف حسابك الحالي.', 400);
        nextActive = Boolean(body.isActive);
      }

      const rawFullName = body.fullName !== undefined ? String(body.fullName) : target.fullName;
      const isNameChanged = normalizeName(rawFullName) !== normalizeName(target.fullName);
      let finalFullName = target.fullName;
      if (isNameChanged || !target.fullName) {
        const nc =
          nextRole === 'admin'
            ? validateAdminName(rawFullName)
            : validateTripartiteName(rawFullName);
        if (!nc.ok) fail(nc.error, 400);
        const dup = db.users.find(
          (u) => u.id !== target.id && !u.isImportedPlaceholder && normalizeName(u.fullName) === normalizeName(nc.fullName)
        );
        if (dup && !targetIsPrimary) fail('يوجد حساب مسجل بهذا الاسم بالفعل.', 409);
        finalFullName = nc.fullName;
      }

      const oldRawPhone = target.rawPhone;
      let finalPhone = target.phone;
      let finalRawPhone = target.rawPhone;
      if (body.phone !== undefined) {
        const rawPhoneInput = String(body.phone ?? '').trim();
        if (rawPhoneInput !== String(target.rawPhone || '').trim()) {
          if (targetIsPrimary && rawPhoneInput.length > 0) {
            fail('الحساب الرئيسي (جرجس سمير) يجب أن يبقى بدون رقم تليفون لتمييزه عن باقي الحسابات.', 400);
          }
          if (!rawPhoneInput) {
            finalRawPhone = '';
            finalPhone = targetIsPrimary ? 'admin-primary-gerges' : makeId('ph');
          } else {
            const pc = normalizePhone(rawPhoneInput);
            if (!pc.ok) fail(pc.error, 400);
            const dupPhone = db.users.find(
              (u) => u.id !== target.id && !u.isImportedPlaceholder && u.phone === pc.phone
            );
            if (dupPhone) fail('رقم التليفون مستخدم بالفعل بحساب آخر.', 409);
            finalPhone = pc.phone;
            finalRawPhone = pc.rawPhone;
          }
        }
      }

      let passwordChanged = false;
      const newPw = body.newPassword !== undefined ? String(body.newPassword) : '';
      if (newPw) {
        const minLen = nextRole === 'admin' ? 8 : 6;
        if (newPw.length < minLen) {
          fail(
            nextRole === 'admin'
              ? 'كلمة مرور الأدمن يجب أن تكون 8 أحرف على الأقل.'
              : 'كلمة مرور المشارك يجب أن تكون 6 أحرف على الأقل.',
            400
          );
        }
        target.passwordHash = await hashPassword(newPw);
        target.isImportedPlaceholder = false;
        passwordChanged = true;
      }

      const nameChangedReal = target.fullName !== finalFullName;
      const phoneChangedReal = target.rawPhone !== finalRawPhone || target.phone !== finalPhone;
      target.fullName = finalFullName;
      target.phone = finalPhone;
      target.rawPhone = finalRawPhone;
      target.role = nextRole;
      target.isActive = nextActive;
      target.isPrimaryAdmin = targetIsPrimary;
      target.updatedAt = nextMonotonicIso(target.updatedAt, target.createdAt, db.updatedAt);

      if (nameChangedReal || phoneChangedReal) {
        for (const att of db.attempts) {
          if (att.userId === target.id) {
            att.userFullName = finalFullName;
            att.userPhone = finalRawPhone || finalPhone;
            att.lastSavedAt = target.updatedAt;
          }
        }
        for (const tkt of db.supportTickets) {
          if ((oldRawPhone && tkt.phone === oldRawPhone) || tkt.userId === target.id) {
            tkt.fullName = finalFullName;
            if (finalRawPhone) tkt.phone = finalRawPhone;
            tkt.updatedAt = target.updatedAt;
          }
        }
      }

      db.auditLogs.unshift({
        id: makeId('log'),
        action: 'تعديل بيانات حساب',
        entityType: 'user',
        entityId: target.id,
        entityTitle: target.fullName,
        actorId: adminUser.id,
        actorName: adminUser.fullName,
        actorRole: adminUser.role,
        details: `${finalRawPhone ? `الهاتف: ${finalRawPhone} · ` : ''}الصلاحية: ${nextRole === 'admin' ? (targetIsPrimary ? 'أدمن رئيسي' : 'أدمن إضافي') : 'مشارك'} · الحالة: ${nextActive ? 'نشط' : 'موقوف'}${passwordChanged ? ' · تم تغيير كلمة المرور' : ''}`,
        createdAt: target.updatedAt,
      });
      saveDbImmediateBackground(db);
      const pub = toPublicUser(target, db.attempts.filter((a) => a.userId === target.id && a.status !== 'in_progress').length);
      pub.isPrimaryAdmin = targetIsPrimary;
      return { ok: true, user: pub };
    }
    const userRoleMatch = pathname.match(/^\/admin\/users\/([^/]+)\/role$/);
    if (userRoleMatch && method === 'PATCH') {
      if (!actorIsPrimaryLocal) {
        fail('تعديل صلاحية الأدمن متاح للأدمن الرئيسي (جرجس سمير) فقط.', 403);
      }
      const target = db.users.find((u) => u.id === decodeURIComponent(userRoleMatch[1]));
      if (!target) fail('الحساب غير موجود.', 404);
      if (primaryAdminIdLocal !== null && target.id === primaryAdminIdLocal) {
        fail('لا يمكن تغيير صلاحية الأدمن الرئيسي.', 400);
      }
      const nextRole = body.role === 'admin' ? 'admin' : 'participant';
      target.role = nextRole;
      target.isPrimaryAdmin = false;
      target.updatedAt = nextMonotonicIso(target.updatedAt, target.createdAt, db.updatedAt);
      db.auditLogs.unshift({
        id: makeId('log'),
        action: nextRole === 'admin' ? 'ترقية إلى أدمن' : 'إرجاع إلى مشارك',
        entityType: 'user',
        entityId: target.id,
        entityTitle: target.fullName,
        actorId: adminUser.id,
        actorName: adminUser.fullName,
        actorRole: adminUser.role,
        details: nextRole === 'admin' ? 'تمت الترقية إلى صلاحية أدمن' : 'تم الإرجاع إلى صلاحية مشارك',
        createdAt: target.updatedAt,
      });
      saveDbImmediateBackground(db);
      return {
        ok: true,
        user: toPublicUser(target, db.attempts.filter((a) => a.userId === target.id && a.status !== 'in_progress').length),
      };
    }
    const userResetPwMatch = pathname.match(/^\/admin\/users\/([^/]+)\/reset-password$/);
    if (userResetPwMatch && method === 'POST') {
      const target = db.users.find((u) => u.id === decodeURIComponent(userResetPwMatch[1]));
      if (!target) fail('الحساب غير موجود.', 404);
      const targetIsPrimary = primaryAdminIdLocal !== null && target.id === primaryAdminIdLocal;
      if ((targetIsPrimary || target.role === 'admin') && target.id !== adminUser.id && !actorIsPrimaryLocal) {
        fail('إعادة تعيين كلمة مرور الأدمن الرئيسي أو أي أدمن آخر متاحة للأدمن الرئيسي (جرجس سمير) فقط.', 403);
      }
      const newPw = String(body.newPassword ?? '');
      const minLen = target.role === 'admin' ? 8 : 6;
      if (newPw.length < minLen) {
        fail(
          target.role === 'admin'
            ? 'كلمة مرور الأدمن الجديدة يجب أن تكون 8 أحرف على الأقل.'
            : 'كلمة المرور الجديدة يجب أن تكون 6 أحرف على الأقل.',
          400
        );
      }
      target.passwordHash = await hashPassword(newPw);
      target.updatedAt = nextMonotonicIso(target.updatedAt, target.createdAt, db.updatedAt);
      db.auditLogs.unshift({
        id: makeId('log'),
        action: 'إعادة تعيين كلمة مرور',
        entityType: 'user',
        entityId: target.id,
        entityTitle: target.fullName,
        actorId: adminUser.id,
        actorName: adminUser.fullName,
        actorRole: adminUser.role,
        details: 'تم تحديث كلمة مرور الحساب من لوحة المسؤول',
        createdAt: target.updatedAt,
      });
      saveDbImmediateBackground(db);
      return { ok: true };
    }
    const userToggleMatch = pathname.match(/^\/admin\/users\/([^/]+)\/toggle-active$/);
    if (userToggleMatch && method === 'PATCH') {
      const target = db.users.find((u) => u.id === decodeURIComponent(userToggleMatch[1]));
      if (!target) fail('الحساب غير موجود.', 404);
      if (primaryAdminIdLocal !== null && target.id === primaryAdminIdLocal) {
        fail('لا يمكن إيقاف حساب الأدمن الرئيسي.', 403);
      }
      if (target.id === adminUser.id) fail('لا يمكنك إيقاف حسابك الحالي.', 400);
      if (target.role === 'admin' && !actorIsPrimaryLocal) {
        fail('إيقاف أو تفعيل حساب أدمن آخر متاح للأدمن الرئيسي (جرجس سمير) فقط.', 403);
      }
      target.isActive = !target.isActive;
      target.updatedAt = nextMonotonicIso(target.updatedAt, target.createdAt, db.updatedAt);
      db.auditLogs.unshift({
        id: makeId('log'),
        action: target.isActive ? 'تفعيل حساب' : 'إيقاف حساب',
        entityType: 'user',
        entityId: target.id,
        entityTitle: target.fullName,
        actorId: adminUser.id,
        actorName: adminUser.fullName,
        actorRole: adminUser.role,
        details: target.isActive ? 'تم تفعيل الحساب' : 'تم إيقاف الحساب مؤقتاً',
        createdAt: target.updatedAt,
      });
      saveDbImmediateBackground(db);
      return {
        ok: true,
        user: toPublicUser(target, db.attempts.filter((a) => a.userId === target.id && a.status !== 'in_progress').length),
      };
    }
    const userDeleteMatch = pathname.match(/^\/admin\/users\/([^/]+)$/);
    if (userDeleteMatch && method === 'DELETE') {
      const targetId = decodeURIComponent(userDeleteMatch[1]);
      const idx = db.users.findIndex((u) => u.id === targetId);
      if (idx === -1) fail('الحساب غير موجود.', 404);
      const target = db.users[idx];
      if (target.id === adminUser.id) fail('لا يمكنك حذف حسابك الحالي.', 400);
      if (primaryAdminIdLocal !== null && target.id === primaryAdminIdLocal) {
        fail('لا يمكن حذف حساب الأدمن الرئيسي (جرجس سمير).', 403);
      }
      if (target.role === 'admin' && !actorIsPrimaryLocal) {
        fail('حذف حسابات الأدمن الأخرى متاح للأدمن الرئيسي (جرجس سمير) فقط.', 403);
      }
      db.users.splice(idx, 1);
      markDeleted(db, target.id, target.updatedAt, target.createdAt);
      db.auditLogs.unshift({
        id: makeId('log'),
        action: target.role === 'admin' ? 'حذف حساب أدمن إضافي' : 'حذف حساب مشارك',
        entityType: 'user',
        entityId: target.id,
        entityTitle: target.fullName,
        actorId: adminUser.id,
        actorName: adminUser.fullName,
        actorRole: adminUser.role,
        details: `${target.rawPhone ? `رقم الهاتف: ${target.rawPhone} — ` : ''}تم حذف الحساب ومزامنة الحذف مع Google Sheets.`,
        createdAt: nextMonotonicIso(target.updatedAt, db.updatedAt),
      });
      saveDbImmediateBackground(db);
      return { ok: true };
    }
    if (pathname === '/admin/support' && method === 'GET') {
      return { ok: true, tickets: db.supportTickets };
    }
    if (pathname === '/admin/settings' && method === 'GET') {
      return { ok: true, settings: db.settings };
    }
    if (pathname === '/admin/settings' && method === 'PUT') {
      db.settings = {
        supportWhatsAppNumber: String(body.supportWhatsAppNumber ?? '').trim(),
        supportWelcomeText: String(body.supportWelcomeText ?? '').trim(),
      };
      db.settingsUpdatedAt = new Date().toISOString();
      await saveDbAndFlush(db);
      return { ok: true, settings: db.settings };
    }
    if (pathname === '/admin/audit-logs' && method === 'GET') {
      return { ok: true, logs: db.auditLogs };
    }
    if (pathname === '/admin/imports' && method === 'GET') {
      return { ok: true, imports: db.imports };
    }
    if (pathname === '/admin/imports/google-form-url' && method === 'POST') {
      const result = await extractGoogleFormInBrowser(String(body.url || ''));
      return { ok: true, result };
    }
    if (pathname === '/admin/imports/extract-pdf' && method === 'POST') {
      const result = await extractPdfInBrowser({
        fileName: String(body.fileName || 'competition.pdf'),
        dataBase64: String(body.dataBase64 || ''),
      });
      return { ok: true, result };
    }
    if (pathname === '/admin/imports/extract-images' && method === 'POST') {
      const images = Array.isArray(body.images)
        ? (body.images as Array<{ dataBase64: string; mimeType?: string; name?: string }>)
        : [];
      const result = await extractImagesInBrowser({ images });
      return { ok: true, result };
    }
    if (pathname === '/admin/imports/extract-word' && method === 'POST') {
      const result = await extractWordInBrowser({
        fileName: String(body.fileName || 'competition.docx'),
        dataBase64: String(body.dataBase64 || ''),
      });
      return { ok: true, result };
    }
    if (pathname === '/admin/imports/extract-text' && method === 'POST') {
      const result = await extractPlainTextInBrowser({
        text: String(body.text || ''),
        sourceLabel: String(body.sourceLabel || '').trim() || undefined,
      });
      return { ok: true, result };
    }
    if (pathname === '/admin/imports/smart-save' && method === 'POST') {
      const now = new Date().toISOString();
      const sourceType =
        body.sourceType === 'pdf_ai' ||
        body.sourceType === 'camera_ai' ||
        body.sourceType === 'word_doc' ||
        body.sourceType === 'plain_text'
          ? body.sourceType
          : 'google_forms_url';
      const sourceLabel = String(body.sourceLabel || '').trim() || sourceType;
      const mode = body.mode === 'existing' ? 'existing' : 'new';
      const normalized = normalizeExtractedQuestions(
        Array.isArray(body.questions) ? body.questions : []
      );
      if (normalized.length === 0) {
        fail('لا توجد أسئلة صالحة للحفظ. يرجى إضافة سؤال واحد على الأقل.', 400);
      }

      let targetComp: CompetitionPart | undefined;
      if (mode === 'existing') {
        targetComp = db.competitions.find((c) => c.id === String(body.competitionId || ''));
        if (!targetComp) fail('المسابقة المحددة غير موجودة.', 404);
        if (body.replaceExistingQuestions) {
          db.questions = db.questions.filter((q) => q.competitionId !== targetComp!.id);
        }
        if (body.coverImageUrl !== undefined && String(body.coverImageUrl).trim()) {
          targetComp.coverImageUrl = String(body.coverImageUrl).trim();
        }
        targetComp.updatedAt = now;
      } else {
        let seriesId = String(body.seriesId || '').trim();
        if (!seriesId || !db.series.some((s) => s.id === seriesId)) {
          const newSeriesTitle = String(body.newSeriesTitle || '').trim() || 'مسابقات مستوردة';
          const newSeries: CompetitionSeries = {
            id: makeId('series'),
            title: newSeriesTitle,
            description: '',
            sortOrder: db.series.length + 1,
            status: 'active',
            createdAt: now,
            updatedAt: now,
          };
          db.series.push(newSeries);
          seriesId = newSeries.id;
        }
        const compTitle = String(body.newCompetitionTitle || '').trim() || 'مسابقة جديدة';
        const partNumber = Math.max(1, Math.round(Number(body.partNumber) || 1));
        const baseSlug =
          String(body.slug || '').trim() ||
          buildCompetitionSlug({ title: compTitle, partNumber });
        targetComp = {
          id: makeId('comp'),
          seriesId,
          title: compTitle,
          partNumber,
          description: String(body.newCompetitionDescription || '').trim(),
          slug: ensureUniqueSlug(baseSlug, db.competitions),
          coverImageUrl: String(body.coverImageUrl || '').trim() || undefined,
          status: 'draft',
          maxAttempts: Math.max(1, Math.round(Number(body.maxAttempts) || 1)),
          showCorrectAnswersAfterSubmit: body.showCorrectAnswersAfterSubmit !== false,
          timerMinutes: body.timerMinutes ? Math.max(1, Math.round(Number(body.timerMinutes))) : null,
          publishedAt: null,
          createdAt: now,
          updatedAt: now,
        };
        db.competitions.push(targetComp);
      }

      const startOrder = db.questions.filter((q) => q.competitionId === targetComp!.id).length;
      normalized.forEach((draft, idx) => {
        const q: CompetitionQuestion = {
          id: makeId('q'),
          competitionId: targetComp!.id,
          type: draft.type,
          text: draft.text,
          points: Number(draft.points) || 1,
          sortOrder: startOrder + idx + 1,
          explanation: draft.explanation,
          allowMultiple: draft.allowMultiple,
          options: draft.options,
          correctOptionIds: draft.correctOptionIds,
          correctBoolean: draft.correctBoolean,
          choices: draft.choices,
          rows: draft.rows,
          partialCredit: draft.partialCredit,
          correctText: draft.correctText,
          acceptedAnswers: draft.acceptedAnswers,
          textPlaceholder: draft.textPlaceholder,
          createdAt: now,
          updatedAt: now,
        };
        db.questions.push(q);
      });

      const compQs = db.questions
        .filter((q) => q.competitionId === targetComp!.id)
        .sort((a, b) => a.sortOrder - b.sortOrder);
      let publishIssues: PublishValidationIssue[] = [];
      let published = false;
      if (body.publishImmediately) {
        publishIssues = validateForPublish(targetComp, compQs);
        if (publishIssues.length === 0) {
          targetComp.status = 'published';
          targetComp.publishedAt = targetComp.publishedAt || now;
          targetComp.updatedAt = now;
          published = true;
        }
      }

      const batch: ImportBatchRecord = {
        id: makeId('imp'),
        source: sourceType,
        fileName: sourceLabel,
        competitionId: targetComp.id,
        competitionTitle: targetComp.title,
        successCount: normalized.length,
        skippedCount: 0,
        failedCount: 0,
        importedByName: adminUser.fullName,
        notes: publishIssues.length ? publishIssues.map((i) => i.message).join(' | ') : undefined,
        createdAt: now,
      };
      db.imports.unshift(batch);
      await saveDbAndFlush(db);
      return {
        ok: true,
        batch,
        competition: targetComp,
        savedCount: normalized.length,
        published,
        publishIssues,
      };
    }
    if (pathname === '/admin/imports/questions' && method === 'POST') {
      const now = new Date().toISOString();
      const targetComp = db.competitions.find((c) => c.id === String(body.competitionId || ''));
      if (!targetComp) fail('المسابقة غير موجودة.', 404);
      const rows = Array.isArray(body.rows) ? (body.rows as Array<Record<string, unknown>>) : [];
      let successCount = 0;
      let skippedCount = 0;
      const issues: string[] = [];
      const startOrder = db.questions.filter((q) => q.competitionId === targetComp.id).length;

      rows.forEach((row, idx) => {
        const text = String(row.question || row.text || row['السؤال'] || '').trim();
        if (!text) {
          skippedCount++;
          issues.push(`سطر ${idx + 1}: نص السؤال فارغ.`);
          return;
        }
        const rawType = String(row.type || row['النوع'] || 'mcq').trim().toLowerCase();
        const points = Math.max(0.5, Number(row.points || row['الدرجة'] || 1) || 1);
        const explanation = String(row.explanation || row['الشرح'] || '').trim() || undefined;
        if (rawType.includes('كتاب') || rawType.includes('مقالي') || rawType.includes('نص') || rawType === 'text' || rawType === 'short_text') {
          const parts = String(row.correct || row.answer || row['الإجابة'] || row['الإجابة الصحيحة'] || '')
            .split(/[|؛]/)
            .map((s) => s.trim())
            .filter(Boolean);
          if (parts.length === 0) {
            skippedCount++;
            issues.push(`سطر ${idx + 1}: السؤال الكتابي بدون إجابة صحيحة.`);
            return;
          }
          db.questions.push({
            id: makeId('q'),
            competitionId: targetComp.id,
            type: 'text',
            text,
            points,
            sortOrder: startOrder + successCount + 1,
            correctText: parts[0],
            acceptedAnswers: parts.slice(1).length > 0 ? parts.slice(1) : undefined,
            explanation,
            createdAt: now,
            updatedAt: now,
          });
          successCount++;
          return;
        }
        if (rawType.includes('true') || rawType.includes('false') || rawType.includes('صح') || rawType.includes('خط')) {
          const ansRaw = String(row.correct || row.answer || row['الإجابة'] || '').trim().toLowerCase();
          const correctBoolean = /^(true|1|yes|صح|صحيح|صواب|نعم)$/i.test(ansRaw);
          db.questions.push({
            id: makeId('q'),
            competitionId: targetComp.id,
            type: 'true_false',
            text,
            points,
            sortOrder: startOrder + successCount + 1,
            correctBoolean,
            explanation,
            createdAt: now,
            updatedAt: now,
          });
          successCount++;
          return;
        }
        const optsRaw = [
          row.option1 || row.a || row['خيار 1'],
          row.option2 || row.b || row['خيار 2'],
          row.option3 || row.c || row['خيار 3'],
          row.option4 || row.d || row['خيار 4'],
        ]
          .map((v) => String(v ?? '').trim())
          .filter(Boolean);
        if (optsRaw.length < 2) {
          skippedCount++;
          issues.push(`سطر ${idx + 1}: يحتاج خيارين على الأقل.`);
          return;
        }
        const options = optsRaw.map((t, i) => ({ id: `opt-${i + 1}`, text: t }));
        const ansRaw = String(row.correct || row.answer || row['الإجابة'] || '1').trim();
        const idxNum = Math.max(0, Math.min(options.length - 1, (parseInt(ansRaw, 10) || 1) - 1));
        db.questions.push({
          id: makeId('q'),
          competitionId: targetComp.id,
          type: 'mcq',
          text,
          points,
          sortOrder: startOrder + successCount + 1,
          allowMultiple: false,
          options,
          correctOptionIds: [options[idxNum].id],
          explanation,
          createdAt: now,
          updatedAt: now,
        });
        successCount++;
      });

      const batch: ImportBatchRecord = {
        id: makeId('imp'),
        source: 'questions_template',
        fileName: String(body.fileName || 'questions.xlsx'),
        competitionId: targetComp.id,
        competitionTitle: targetComp.title,
        successCount,
        skippedCount,
        failedCount: 0,
        importedByName: adminUser.fullName,
        notes: issues.length ? issues.join(' | ') : undefined,
        createdAt: now,
      };
      db.imports.unshift(batch);
      await saveDbAndFlush(db);
      return { ok: true, batch, successCount, skippedCount, failedCount: 0, issues };
    }
    if (pathname === '/admin/imports/google-forms' && method === 'POST') {
      const now = new Date().toISOString();
      const rows = Array.isArray(body.rows) ? (body.rows as Array<Record<string, unknown>>) : [];
      let comp: CompetitionPart | undefined;
      if (body.mode === 'existing') {
        comp = db.competitions.find((c) => c.id === String(body.competitionId || ''));
        if (!comp) fail('المسابقة غير موجودة.', 404);
      } else {
        const seriesId = String(body.seriesId || db.series[0]?.id || '');
        const title = String(body.newCompetitionTitle || 'نتائج Google Forms').trim();
        comp = {
          id: makeId('comp'),
          seriesId,
          title,
          partNumber: db.competitions.filter((c) => c.seriesId === seriesId).length + 1,
          description: 'مستوردة من نتائج Google Forms',
          slug: ensureUniqueSlug(buildCompetitionSlug({ title, partNumber: 1 }), db.competitions),
          status: 'archived',
          maxAttempts: 1,
          showCorrectAnswersAfterSubmit: true,
          timerMinutes: null,
          publishedAt: now,
          createdAt: now,
          updatedAt: now,
        };
        db.competitions.push(comp);
      }
      const seriesTitle = db.series.find((s) => s.id === comp!.seriesId)?.title || '';
      let successCount = 0;
      let skippedCount = 0;
      const issues: string[] = [];
      const colName = String(body.colName || '');
      const colPhone = String(body.colPhone || '');
      const colScore = String(body.colScore || '');
      const colTs = String(body.colTimestamp || '');
      const defaultTotal = Math.max(1, Number(body.defaultTotalPoints) || 10);

      rows.forEach((r, idx) => {
        const fullName = String(r[colName] || '').trim();
        const scoreRaw = String(r[colScore] || '').trim();
        if (!fullName) {
          skippedCount++;
          issues.push(`صف ${idx + 1}: الاسم فارغ.`);
          return;
        }
        const m = scoreRaw.match(/(\d+(?:\.\d+)?)\s*(?:\/|من)\s*(\d+(?:\.\d+)?)/);
        const score = m ? Number(m[1]) : Number(scoreRaw) || 0;
        const totalPoints = m ? Math.max(1, Number(m[2])) : defaultTotal;
        const pct = computeExactPercentage(score, totalPoints);
        const phone = String(r[colPhone] || '').trim();
        const submittedAt = colTs && r[colTs] ? new Date(String(r[colTs])).toISOString() : now;
        db.attempts.push({
          id: makeId('att'),
          userId: makeId('imp-u'),
          userFullName: fullName,
          userPhone: phone,
          competitionId: comp!.id,
          competitionTitle: comp!.title,
          seriesId: comp!.seriesId,
          seriesTitle,
          score,
          totalPoints,
          exactPercentage: pct,
          percentage: Math.round(pct),
          stars: computeStarRating(pct),
          correctCount: Math.round(score),
          wrongCount: Math.max(0, Math.round(totalPoints - score)),
          unansweredCount: 0,
          startedAt: submittedAt,
          submittedAt,
          lastSavedAt: submittedAt,
          durationSeconds: null,
          source: 'google_forms',
          status: 'completed',
          draftAnswers: {},
          answers: [],
        });
        successCount++;
      });

      const batch: ImportBatchRecord = {
        id: makeId('imp'),
        source: 'google_forms_results',
        fileName: String(body.fileName || 'google-forms-results.csv'),
        competitionId: comp.id,
        competitionTitle: comp.title,
        successCount,
        skippedCount,
        failedCount: 0,
        importedByName: adminUser.fullName,
        notes: issues.length ? issues.join(' | ') : undefined,
        createdAt: now,
      };
      db.imports.unshift(batch);
      await saveDbAndFlush(db);
      return { ok: true, batch, competition: comp, successCount, skippedCount, failedCount: 0, issues };
    }
    const supMatch = pathname.match(/^\/admin\/support\/([^/]+)$/);
    if (supMatch && method === 'PATCH') {
      const t = db.supportTickets.find((x) => x.id === decodeURIComponent(supMatch[1]));
      if (!t) fail('الرسالة غير موجودة.', 404);
      if (body.status) t.status = body.status as SupportTicketStatus;
      if (body.adminNote !== undefined) t.adminNote = String(body.adminNote);
      t.updatedAt = new Date().toISOString();
      await saveDbAndFlush(db);
      return { ok: true, ticket: t };
    }
  }

  fail('هذه العملية غير مدعومة في الوضع المحلي.', 404);
}
