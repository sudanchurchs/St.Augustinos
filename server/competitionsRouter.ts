import crypto from 'node:crypto';
import express, { type NextFunction, type Request, type Response } from 'express';
import * as XLSX from 'xlsx';
import type {
  AntiCheatViolation,
  AttemptAnswerRecord,
  CompetitionAttempt,
  CompetitionPart,
  CompetitionQuestion,
  CompetitionSeries,
  CompetitionStatus,
  CompetitionUser,
  PublicCompetitionSummary,
  SubmittedAnswerValue,
  SupportTicketStatus,
  SupportTicketType,
} from '../src/types/competitions.ts';
import {
  clampMaxViolations,
  computeAiCheatRiskAssessment,
  formatAntiCheatStatusArabic,
} from '../src/utils/antiCheat.ts';
import {
  clampQuestionImageMaxHeight,
  clampQuestionImageWidth,
  normalizeQuestionImageFit,
  resolvePrimaryAdminId,
} from '../src/utils/competitionsShared.ts';
import {
  appendAuditLog,
  claimFirstAdmin,
  createGateSession,
  createSession,
  getEnvAdminConfig,
  getSessionByToken,
  isAdminConfigured,
  isGateSessionValid,
  loadCompetitionsDb,
  markDbDeleted,
  nextMonotonicIso,
  revokeAllUserSessions,
  revokeGateSession,
  revokeSession,
  saveCompetitionsDb,
  toPublicUser,
  verifyCompetitionsGatePassword,
} from './competitionsDb.ts';
import { ensureSheetsPullFresh } from './competitionsSheetsBridge.ts';
import {
  buildCompetitionSlug,
  computeExactPercentage,
  computeStarRating,
  createEntityId,
  formatDurationArabic,
  generateSessionToken,
  getCompetitionSlugAliases,
  gradeAttempt,
  hasCorrectAnswerChanged,
  hashPassword,
  isValidSlug,
  normalizeAndValidateCompetitionPhone,
  normalizeCompetitionName,
  normalizeDigits,
  parseGoogleFormScore,
  parseQuestionsTemplateRows,
  recalculateAttemptAgainstQuestions,
  sanitizeQuestionForParticipant,
  sanitizeSlug,
  sanitizeWhatsAppNumber,
  validateCompetitionForPublish,
  validateCompetitionAdminName,
  validateTripartiteCompetitionName,
  verifyPassword,
} from './competitionsLogic.ts';
import {
  attachCompetitionsSseClient,
  getCompetitionsSyncState,
} from './competitionsEvents.ts';
import {
  extractQuestionsFromImages,
  extractQuestionsFromPdf,
  extractQuestionsFromPlainText,
  extractQuestionsFromWord,
  fetchAndParseGoogleForm,
  normalizeExtractedQuestions,
} from './competitionsSmartImport.ts';
import {
  deleteCoverFileIfUnreferenced,
  getCoverMimeTypeFromExt,
  isValidCoverImageUrl,
  resolveCoverFilePath,
  saveCompetitionCoverImage,
} from './competitionsCovers.ts';

const COOKIE_NAME = 'st_aug_comp_sid';
const GATE_COOKIE_NAME = 'st_aug_comp_gate';
const SESSION_MAX_AGE_SEC = 60 * 60 * 24 * 30; // 30 days
const GATE_MAX_AGE_SEC = 60 * 60 * 12; // 12 hours

// Simple in-memory sliding-window rate limiter for auth & support endpoints
const rateLimitBuckets = new Map<string, { count: number; resetAt: number }>();

function checkRateLimit(key: string, maxRequests: number, windowMs: number): boolean {
  const now = Date.now();
  const bucket = rateLimitBuckets.get(key);
  if (!bucket || bucket.resetAt <= now) {
    rateLimitBuckets.set(key, { count: 1, resetAt: now + windowMs });
    return true;
  }
  if (bucket.count >= maxRequests) {
    return false;
  }
  bucket.count += 1;
  return true;
}

function getClientIp(req: Request): string {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.trim()) {
    return forwarded.split(',')[0].trim();
  }
  return req.socket.remoteAddress || 'unknown';
}

function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    try {
      out[k] = decodeURIComponent(v);
    } catch {
      out[k] = v;
    }
  }
  return out;
}

function extractSessionToken(req: Request): { token: string; source: 'bearer' | 'cookie' | 'none' } {
  const authHeader = req.headers.authorization;
  if (typeof authHeader === 'string' && authHeader.toLowerCase().startsWith('bearer ')) {
    const bearer = authHeader.slice(7).trim();
    if (bearer) return { token: bearer, source: 'bearer' };
  }
  const cookies = parseCookies(req.headers.cookie);
  if (cookies[COOKIE_NAME]) {
    return { token: cookies[COOKIE_NAME], source: 'cookie' };
  }
  return { token: '', source: 'none' };
}

function isOriginTrustedForCookieMutation(req: Request): boolean {
  const requestedWith = String(req.headers['x-requested-with'] || '');
  if (requestedWith === 'XMLHttpRequest' || requestedWith === 'StAugustinosCompetitions') {
    return true;
  }
  const origin = req.headers.origin;
  if (!origin) return true; // same-origin non-browser or direct test
  try {
    const originHost = new URL(origin).host.toLowerCase();
    const forwardedHost = String(req.headers['x-forwarded-host'] || '').split(',')[0].trim().toLowerCase();
    const host = String(req.headers.host || '').toLowerCase();
    return Boolean((forwardedHost && originHost === forwardedHost) || (host && originHost === host));
  } catch {
    return false;
  }
}

function extractGateToken(req: Request): string {
  const headerVal = req.headers['x-competitions-gate'];
  if (typeof headerVal === 'string' && headerVal.trim()) {
    return headerVal.trim();
  }
  const cookies = parseCookies(req.headers.cookie);
  return cookies[GATE_COOKIE_NAME] || '';
}

function emitCookieValue(req: Request, res: Response, name: string, value: string, maxAgeSec: number): void {
  const isHttps =
    req.secure ||
    String(req.headers['x-forwarded-proto'] || '').includes('https');
  const attrs = [
    `${name}=${encodeURIComponent(value)}`,
    'Path=/',
    'HttpOnly',
    `Max-Age=${maxAgeSec}`,
  ];
  if (isHttps) {
    attrs.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    attrs.push('SameSite=Lax');
  }
  res.append('Set-Cookie', attrs.join('; '));
}

function emitSessionCookie(req: Request, res: Response, token: string): void {
  emitCookieValue(req, res, COOKIE_NAME, token, SESSION_MAX_AGE_SEC);
}

function clearSessionCookie(req: Request, res: Response): void {
  emitCookieValue(req, res, COOKIE_NAME, '', 0);
}

function emitGateCookie(req: Request, res: Response, token: string): void {
  emitCookieValue(req, res, GATE_COOKIE_NAME, token, GATE_MAX_AGE_SEC);
}

function clearGateCookie(req: Request, res: Response): void {
  emitCookieValue(req, res, GATE_COOKIE_NAME, '', 0);
}

interface AuthedRequest extends Request {
  compUser?: CompetitionUser;
  compSessionToken?: string;
}

function resolveUserFromRequest(req: AuthedRequest): CompetitionUser | null {
  const { token, source } = extractSessionToken(req);
  if (!token) return null;

  // Enforce CSRF protection on cookie-authenticated mutations
  if (source === 'cookie' && ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) {
    if (!isOriginTrustedForCookieMutation(req)) {
      return null;
    }
  }

  const session = getSessionByToken(token);
  if (!session) return null;
  const db = loadCompetitionsDb();
  const user = db.users.find((u) => u.id === session.userId);
  if (!user || !user.isActive) return null;
  req.compUser = user;
  req.compSessionToken = token;
  return user;
}

function requireAuth(req: AuthedRequest, res: Response, next: NextFunction): void {
  const user = resolveUserFromRequest(req);
  if (!user) {
    res.status(401).json({ ok: false, error: 'يرجى تسجيل الدخول أولاً للوصول إلى هذا القسم.' });
    return;
  }
  next();
}

function requireAdmin(req: AuthedRequest, res: Response, next: NextFunction): void {
  const user = resolveUserFromRequest(req);
  if (!user) {
    res.status(401).json({ ok: false, error: 'يرجى تسجيل الدخول أولاً.' });
    return;
  }
  if (user.role !== 'admin') {
    res.status(403).json({ ok: false, error: 'هذه العملية متاحة لمسؤول المسابقات فقط.' });
    return;
  }
  next();
}

function ensureUniqueSlug(desired: string, existingCompetitions: CompetitionPart[], excludeId?: string): string {
  const base = sanitizeSlug(desired) || `comp-${crypto.randomBytes(3).toString('hex')}`;
  let candidate = base;
  let counter = 2;
  const taken = new Set(
    existingCompetitions.filter((c) => c.id !== excludeId).map((c) => c.slug.toLowerCase())
  );
  while (taken.has(candidate.toLowerCase()) || !isValidSlug(candidate)) {
    candidate = `${base}-${counter}`;
    counter += 1;
  }
  return candidate;
}

function ensureEnvAdminUserInDb(): CompetitionUser | null {
  const envCfg = getEnvAdminConfig();
  if (!envCfg.password || !envCfg.phone) return null;
  const db = loadCompetitionsDb();
  const existing = db.users.find(
    (u) =>
      u.role === 'admin' &&
      (u.phone === envCfg.phone ||
        normalizeCompetitionName(u.fullName) === envCfg.normalizedName)
  );
  if (existing) {
    return existing;
  }
  return null;
}

function getPrimaryAdminId(users: CompetitionUser[]): string | null {
  return resolvePrimaryAdminId(users);
}

function isActorPrimaryAdmin(actor: CompetitionUser, users: CompetitionUser[]): boolean {
  if (actor.role !== 'admin') return false;
  const primaryId = getPrimaryAdminId(users);
  return primaryId !== null && actor.id === primaryId;
}

function buildPublicCompetitionSummary(
  comp: CompetitionPart,
  seriesTitle: string,
  allQuestions: CompetitionQuestion[],
  userAttempts: CompetitionAttempt[]
): PublicCompetitionSummary {
  const qList = allQuestions.filter((q) => q.competitionId === comp.id);
  const totalPoints = Math.round(qList.reduce((acc, q) => acc + (Number(q.points) || 0), 0) * 100) / 100;
  const compAttempts = userAttempts.filter((a) => a.competitionId === comp.id);
  const finished = compAttempts.filter((a) => a.status !== 'in_progress');
  const inProgress = compAttempts.find((a) => a.status === 'in_progress');

  let bestAttempt: CompetitionAttempt | null = null;
  for (const att of finished) {
    if (!bestAttempt) {
      bestAttempt = att;
      continue;
    }
    const prevPct = att.exactPercentage ?? computeExactPercentage(att.score, att.totalPoints);
    const bestPct = bestAttempt.exactPercentage ?? computeExactPercentage(bestAttempt.score, bestAttempt.totalPoints);
    if (prevPct > bestPct || (prevPct === bestPct && att.score > bestAttempt.score)) {
      bestAttempt = att;
    }
  }

  const bestExactPct = bestAttempt
    ? bestAttempt.exactPercentage ?? computeExactPercentage(bestAttempt.score, bestAttempt.totalPoints)
    : null;
  const bestStars = bestAttempt
    ? bestAttempt.stars ?? computeStarRating(bestExactPct ?? 0)
    : null;

  const userStatus: 'not_started' | 'in_progress' | 'completed' = inProgress
    ? 'in_progress'
    : finished.length > 0
    ? 'completed'
    : 'not_started';

  const maxAllowed = Math.max(1, Number(comp.maxAttempts) || 1);
  const userCanStart =
    comp.status === 'published' && (Boolean(inProgress) || finished.length < maxAllowed);

  const sortedByRecent = [...compAttempts].sort(
    (a, b) => new Date(b.submittedAt || b.startedAt).getTime() - new Date(a.submittedAt || a.startedAt).getTime()
  );

  return {
    ...comp,
    seriesTitle,
    questionCount: qList.length,
    totalPoints,
    userAttemptsCount: finished.length,
    userBestScore: bestAttempt ? bestAttempt.score : null,
    userBestPercentage: bestAttempt ? bestAttempt.percentage : null,
    userBestExactPercentage: bestExactPct,
    userBestStars: bestStars,
    userLastAttemptId: sortedByRecent[0]?.id ?? null,
    userHasInProgress: Boolean(inProgress),
    userCanStart,
    userStatus,
  };
}

function hydrateAttemptStarFields(a: CompetitionAttempt): CompetitionAttempt {
  if (a.status === 'in_progress') {
    return a;
  }
  const exactPercentage =
    typeof a.exactPercentage === 'number' && Number.isFinite(a.exactPercentage)
      ? a.exactPercentage
      : computeExactPercentage(a.score, a.totalPoints);
  const stars =
    typeof a.stars === 'number' && a.stars >= 1 && a.stars <= 5
      ? a.stars
      : computeStarRating(exactPercentage);
  return { ...a, exactPercentage, stars };
}

function sanitizeAttemptForParticipant(
  attempt: CompetitionAttempt,
  showCorrectAnswers: boolean,
  isAdmin: boolean
): CompetitionAttempt {
  const hydrated = hydrateAttemptStarFields(attempt);
  if (isAdmin || showCorrectAnswers || hydrated.source === 'google_forms') {
    return hydrated;
  }
  return {
    ...hydrated,
    answers: hydrated.answers.map((rec) => ({
      ...rec,
      snapshot: {
        ...rec.snapshot,
        correctOptionIds: undefined,
        correctBoolean: undefined,
        explanation: undefined,
        rows: rec.snapshot.rows?.map((r) => ({ id: r.id, prompt: r.prompt, correctChoiceId: '' })),
      },
    })),
  };
}

function cleanCsvCell(value: unknown): string {
  const str = String(value ?? '');
  // Neutralize Excel formula injection for untrusted strings
  if (/^[=+\-@\t\r]/.test(str)) {
    return `'${str}`;
  }
  return str;
}

export function createCompetitionsRouter(): express.Router {
  const router = express.Router();

  // Security headers specifically on API responses
  router.use((_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    next();
  });

  // =====================================================================
  // ACCESS GATE (must be unlocked before ANY competitions screen or API)
  // =====================================================================

  router.get('/gate/status', (req, res) => {
    const token = extractGateToken(req);
    res.json({ ok: true, unlocked: isGateSessionValid(token) });
  });

  router.post('/gate/verify', (req, res) => {
    if (!isOriginTrustedForCookieMutation(req)) {
      res.status(403).json({ ok: false, error: 'طلب غير مصرح به.' });
      return;
    }
    const ip = getClientIp(req);
    if (!checkRateLimit(`gate:${ip}`, 10, 15 * 60 * 1000)) {
      res.status(429).json({
        ok: false,
        error: 'تم تجاوز عدد المحاولات المسموح به. يرجى الانتظار قليلاً ثم المحاولة مرة أخرى.',
      });
      return;
    }
    const password = String(req.body?.password ?? '');
    if (!verifyCompetitionsGatePassword(password)) {
      res.status(401).json({
        ok: false,
        error: 'كلمة المرور غير صحيحة. لا يمكن فتح لوحة المسابقات بدون كلمة المرور الصحيحة.',
      });
      return;
    }
    const gateToken = generateSessionToken();
    createGateSession(gateToken);
    emitGateCookie(req, res, gateToken);
    res.json({ ok: true, unlocked: true, gateToken });
  });

  router.post('/gate/lock', (req, res) => {
    if (!isOriginTrustedForCookieMutation(req)) {
      res.status(403).json({ ok: false, error: 'طلب غير مصرح به.' });
      return;
    }
    const gateToken = extractGateToken(req);
    if (gateToken) revokeGateSession(gateToken);
    clearGateCookie(req, res);
    res.json({ ok: true, unlocked: false });
  });

  // Public competition cover images (immutable filename, strictly validated)
  // Placed BEFORE requireCompetitionsGate so WhatsApp/Telegram/Facebook/X crawlers can fetch link previews.
  router.get('/covers/:fileName', async (req, res) => {
    const filePath = resolveCoverFilePath(req.params.fileName);
    if (!filePath) {
      res.status(400).json({ ok: false, error: 'اسم ملف الصورة غير صالح.' });
      return;
    }
    const ext = filePath.split('.').pop() || 'jpg';
    res.setHeader('Content-Type', getCoverMimeTypeFromExt(ext));
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.sendFile(filePath, (err) => {
      if (err && !res.headersSent) {
        res.status(404).json({ ok: false, error: 'الصورة غير موجودة.' });
      }
    });
  });

  // Note: Public/participant routes below are accessible directly via isolated #competition links
  // so participants land straight on Login / Register without entering the dashboard gate password.
  // The /gate/* endpoints stay enforced when entering from the main Attendance/Visitation login screen,
  // and ALL /admin/* routes remain strictly protected by requireAdmin.

  // =====================================================================
  // REAL-TIME SYNC (Version ping + SSE push — no private data leaked)
  // =====================================================================

  router.get('/version', (_req, res) => {
    res.json({ ok: true, ...getCompetitionsSyncState() });
  });

  router.get('/events', (req, res) => {
    const cleanup = attachCompetitionsSseClient(res);
    req.on('close', cleanup);
    res.on('close', cleanup);
  });

  // =====================================================================
  // META & AUTH
  // =====================================================================

  router.get('/meta', (_req, res) => {
    const db = loadCompetitionsDb();
    res.json({
      ok: true,
      adminConfigured: isAdminConfigured(),
      envAdminActive: Boolean(getEnvAdminConfig().password),
      supportWhatsAppNumber: db.settings.supportWhatsAppNumber || '',
      supportWelcomeText: db.settings.supportWelcomeText || '',
    });
  });

  router.post('/auth/setup-admin', (req, res) => {
    const ip = getClientIp(req);
    if (!checkRateLimit(`setup-admin:${ip}`, 10, 15 * 60 * 1000)) {
      res.status(429).json({ ok: false, error: 'محاولات كثيرة. يرجى الانتظار قليلاً ثم المحاولة مرة أخرى.' });
      return;
    }
    const fullName = String(req.body?.fullName || '').trim();
    const rawPhone = String(req.body?.phone || '').trim();
    const password = String(req.body?.password || '');
    const confirmPassword = String(req.body?.confirmPassword || password);

    const nameCheck = validateCompetitionAdminName(String(req.body?.fullName || ''));
    if (!nameCheck.ok) {
      res.status(400).json({ ok: false, error: nameCheck.error });
      return;
    }
    if (password.length < 8) {
      res.status(400).json({ ok: false, error: 'يجب ألا تقل كلمة مرور المسؤول عن 8 أحرف.' });
      return;
    }
    if (password !== confirmPassword) {
      res.status(400).json({ ok: false, error: 'كلمتا المرور غير متطابقتين.' });
      return;
    }

    const result = claimFirstAdmin({ fullName: nameCheck.clean, rawPhone, password });
    if (!result.ok) {
      const status = result.error.includes('مسبقاً') ? 403 : 400;
      res.status(status).json({ ok: false, error: result.error });
      return;
    }

    const token = generateSessionToken();
    createSession(token, result.user.id, 'admin');
    emitSessionCookie(req, res, token);

    res.status(201).json({
      ok: true,
      token,
      user: toPublicUser(result.user, 0),
    });
  });

  router.post('/auth/register', (req, res) => {
    const ip = getClientIp(req);
    if (!checkRateLimit(`register:${ip}`, 20, 15 * 60 * 1000)) {
      res.status(429).json({ ok: false, error: 'محاولات تسجيل كثيرة. يرجى الانتظار قليلاً.' });
      return;
    }

    const fullName = String(req.body?.fullName || '').replace(/\s+/g, ' ').trim();
    const rawPhone = String(req.body?.phone || '').trim();
    const email = String(req.body?.email || '').trim() || undefined;
    const password = String(req.body?.password || '');
    const confirmPassword = String(req.body?.confirmPassword || '');

    const nameCheck = validateTripartiteCompetitionName(String(req.body?.fullName || ''));
    if (!nameCheck.ok) {
      res.status(400).json({ ok: false, error: nameCheck.error });
      return;
    }
    const phoneCheck = normalizeAndValidateCompetitionPhone(rawPhone);
    if (!phoneCheck.ok) {
      res.status(400).json({ ok: false, error: phoneCheck.error });
      return;
    }
    if (password.length < 6) {
      res.status(400).json({ ok: false, error: 'كلمة المرور يجب أن تكون 6 أحرف على الأقل.' });
      return;
    }
    if (password !== confirmPassword) {
      res.status(400).json({ ok: false, error: 'كلمة المرور وتأكيد كلمة المرور غير متطابقتين.' });
      return;
    }

    const db = loadCompetitionsDb();
    const existing = db.users.find((u) => u.phone === phoneCheck.canonical);
    const now = new Date().toISOString();

    if (existing && !existing.isImportedPlaceholder) {
      res.status(409).json({
        ok: false,
        error: 'رقم التليفون مسجل بالفعل بحساب آخر. يمكنك تسجيل الدخول بالاسم الثلاثي وكلمة المرور أو إرسال طلب دعم.',
      });
      return;
    }

    const existingByName = db.users.find(
      (u) =>
        !u.isImportedPlaceholder &&
        (!existing || u.id !== existing.id) &&
        normalizeCompetitionName(u.fullName) === nameCheck.normalized
    );
    if (existingByName) {
      res.status(409).json({
        ok: false,
        error: 'هذا الاسم الثلاثي مسجل بالفعل بحساب آخر. يرجى كتابة اسم رباعي مميز أو تسجيل الدخول.',
      });
      return;
    }

    let user: CompetitionUser;
    if (existing && existing.isImportedPlaceholder) {
      // Seamlessly link imported Google Forms attempts to the newly registered user!
      user = {
        ...existing,
        fullName: nameCheck.clean,
        rawPhone: phoneCheck.display,
        email: email || existing.email,
        passwordHash: hashPassword(password),
        isImportedPlaceholder: false,
        isActive: true,
        updatedAt: now,
      };
      const idx = db.users.findIndex((u) => u.id === existing.id);
      db.users[idx] = user;
      for (const att of db.attempts) {
        if (att.userId === user.id) {
          att.userFullName = nameCheck.clean;
          att.userPhone = phoneCheck.display;
        }
      }
      appendAuditLog(db, {
        actorId: user.id,
        actorName: user.fullName,
        actorRole: 'participant',
        action: 'ربط حساب مستورد',
        entityType: 'user',
        entityId: user.id,
        entityTitle: user.fullName,
        details: 'قام المشارك بتفعيل حسابه وربط نتائجه المستوردة سابقاً من Google Forms.',
      });
    } else {
      user = {
        id: createEntityId('usr'),
        fullName: nameCheck.clean,
        phone: phoneCheck.canonical,
        rawPhone: phoneCheck.display,
        email,
        passwordHash: hashPassword(password),
        role: 'participant',
        isActive: true,
        isImportedPlaceholder: false,
        createdAt: now,
        updatedAt: now,
      };
      db.users.push(user);
    }

    saveCompetitionsDb(db);

    const token = generateSessionToken();
    createSession(token, user.id, user.role);
    emitSessionCookie(req, res, token);

    const attemptCount = db.attempts.filter((a) => a.userId === user.id && a.status !== 'in_progress').length;
    res.status(201).json({
      ok: true,
      token,
      user: toPublicUser(user, attemptCount),
    });
  });

  router.post('/auth/login', async (req, res) => {
    const ip = getClientIp(req);
    const rawName = String(req.body?.fullName || '');
    const normalizedName = normalizeCompetitionName(rawName);
    const password = String(req.body?.password || '');

    if (!checkRateLimit(`login:${ip}:${normalizedName.slice(0, 40)}`, 15, 15 * 60 * 1000)) {
      res.status(429).json({
        ok: false,
        error: 'تم تجاوز عدد محاولات الدخول المسموح بها. يرجى الانتظار 15 دقيقة ثم المحاولة مرة أخرى.',
      });
      return;
    }

    if (!normalizedName || !password) {
      res.status(400).json({ ok: false, error: 'يرجى إدخال الاسم وكلمة المرور.' });
      return;
    }

    await ensureSheetsPullFresh(1500).catch(() => {});
    const db = loadCompetitionsDb();

    // Check env-configured admin credentials first (overrides any fallback hash)
    const envCfg = getEnvAdminConfig();
    if (envCfg.password && envCfg.normalizedName && normalizedName === envCfg.normalizedName) {
      const a = Buffer.from(password);
      const b = Buffer.from(envCfg.password);
      const match = a.length === b.length && crypto.timingSafeEqual(a, b);
      if (match) {
        let adminUser = ensureEnvAdminUserInDb();
        if (!adminUser) {
          const now = new Date().toISOString();
          adminUser = {
            id: createEntityId('usr-adm'),
            fullName: envCfg.name,
            phone: envCfg.phone || 'admin',
            rawPhone: envCfg.rawPhone,
            passwordHash: hashPassword(envCfg.password),
            role: 'admin',
            isPrimaryAdmin: true,
            isActive: true,
            isImportedPlaceholder: false,
            createdAt: now,
            updatedAt: now,
          };
          db.users.push(adminUser);
          saveCompetitionsDb(db);
        }
        const token = generateSessionToken();
        createSession(token, adminUser.id, 'admin');
        emitSessionCookie(req, res, token);
        res.json({ ok: true, token, user: toPublicUser(adminUser, 0) });
        return;
      }
    }

    const candidates = db.users.filter(
      (u) => !u.isImportedPlaceholder && normalizeCompetitionName(u.fullName) === normalizedName
    );
    const user =
      candidates.length === 1
        ? candidates[0]
        : candidates.find((u) => verifyPassword(password, u.passwordHash)) ?? candidates[0];

    if (!user || !verifyPassword(password, user.passwordHash)) {
      res.status(401).json({ ok: false, error: 'الاسم أو كلمة المرور غير صحيحة.' });
      return;
    }
    if (!user.isActive) {
      res.status(403).json({
        ok: false,
        error: 'تم تعطيل هذا الحساب مؤقتاً. يرجى التواصل مع مسؤول المسابقات عبر زر «تحتاج مساعدة؟».',
      });
      return;
    }

    const token = generateSessionToken();
    createSession(token, user.id, user.role);
    emitSessionCookie(req, res, token);

    const attemptCount = db.attempts.filter((a) => a.userId === user.id && a.status !== 'in_progress').length;
    const pubUser = toPublicUser(user, attemptCount);
    pubUser.isPrimaryAdmin = isActorPrimaryAdmin(user, db.users);
    res.json({ ok: true, token, user: pubUser });
  });

  router.post('/auth/logout', (req: AuthedRequest, res) => {
    const { token } = extractSessionToken(req);
    if (token) {
      revokeSession(token);
    }
    clearSessionCookie(req, res);
    res.json({ ok: true });
  });

  router.get('/auth/me', (req: AuthedRequest, res) => {
    const user = resolveUserFromRequest(req);
    if (!user) {
      res.json({ ok: true, user: null });
      return;
    }
    const db = loadCompetitionsDb();
    const attemptCount = db.attempts.filter((a) => a.userId === user.id && a.status !== 'in_progress').length;
    const pubUser = toPublicUser(user, attemptCount);
    pubUser.isPrimaryAdmin = isActorPrimaryAdmin(user, db.users);
    res.json({ ok: true, user: pubUser });
  });

  router.post('/auth/change-password', requireAuth, (req: AuthedRequest, res) => {
    const user = req.compUser!;
    const currentPassword = String(req.body?.currentPassword || '');
    const newPassword = String(req.body?.newPassword || '');
    const confirmPassword = String(req.body?.confirmPassword || '');

    if (!verifyPassword(currentPassword, user.passwordHash)) {
      res.status(400).json({ ok: false, error: 'كلمة المرور الحالية غير صحيحة.' });
      return;
    }
    if (newPassword.length < 6) {
      res.status(400).json({ ok: false, error: 'كلمة المرور الجديدة يجب أن تكون 6 أحرف على الأقل.' });
      return;
    }
    if (newPassword !== confirmPassword) {
      res.status(400).json({ ok: false, error: 'كلمة المرور الجديدة وتأكيدها غير متطابقتين.' });
      return;
    }

    const db = loadCompetitionsDb();
    const target = db.users.find((u) => u.id === user.id);
    if (!target) {
      res.status(404).json({ ok: false, error: 'الحساب غير موجود.' });
      return;
    }
    target.passwordHash = hashPassword(newPassword);
    target.updatedAt = new Date().toISOString();
    appendAuditLog(db, {
      actorId: user.id,
      actorName: user.fullName,
      actorRole: user.role,
      action: 'تغيير كلمة المرور',
      entityType: 'user',
      entityId: user.id,
      entityTitle: user.fullName,
      details: 'قام المستخدم بتغيير كلمة المرور الخاصة بحسابه.',
    });
    saveCompetitionsDb(db);
    res.json({ ok: true });
  });

  // =====================================================================
  // SUPPORT TICKETS (Public submission)
  // =====================================================================

  router.post('/support', (req: AuthedRequest, res) => {
    const ip = getClientIp(req);
    if (!checkRateLimit(`support:${ip}`, 15, 15 * 60 * 1000)) {
      res.status(429).json({ ok: false, error: 'تم إرسال عدة طلبات خلال وقت قصير. يرجى الانتظار قليلاً.' });
      return;
    }
    const maybeUser = resolveUserFromRequest(req);
    const fullName = String(req.body?.fullName || maybeUser?.fullName || '').trim();
    const rawPhone = String(req.body?.phone || maybeUser?.rawPhone || '').trim();
    const type = String(req.body?.type || 'other') as SupportTicketType;
    const message = String(req.body?.message || '').trim();

    const allowedTypes: SupportTicketType[] = [
      'forgot_password',
      'login_issue',
      'site_error',
      'question_error',
      'other',
    ];
    if (!allowedTypes.includes(type)) {
      res.status(400).json({ ok: false, error: 'نوع المشكلة غير صالح.' });
      return;
    }
    if (fullName.length < 2) {
      res.status(400).json({ ok: false, error: 'يرجى كتابة الاسم.' });
      return;
    }
    if (!rawPhone) {
      res.status(400).json({ ok: false, error: 'يرجى كتابة رقم التليفون للتواصل معك.' });
      return;
    }
    if (message.length < 5) {
      res.status(400).json({ ok: false, error: 'يرجى كتابة شرح مختصر للمشكلة.' });
      return;
    }

    const db = loadCompetitionsDb();
    const now = new Date().toISOString();
    const ticket = {
      id: createEntityId('tkt'),
      userId: maybeUser?.id,
      fullName,
      phone: rawPhone,
      type,
      message,
      status: 'new' as SupportTicketStatus,
      createdAt: now,
      updatedAt: now,
    };
    db.supportTickets.unshift(ticket);
    saveCompetitionsDb(db);

    res.status(201).json({ ok: true, ticket });
  });

  // =====================================================================
  // PUBLIC / PARTICIPANT COMPETITIONS
  // =====================================================================

  router.get('/public', (req: AuthedRequest, res) => {
    const maybeUser = resolveUserFromRequest(req);
    const db = loadCompetitionsDb();
    const userAttempts = maybeUser
      ? db.attempts.filter((a) => a.userId === maybeUser.id)
      : [];

    const visibleSeries = [...db.series]
      .filter((s) => s.status === 'active')
      .sort((a, b) => a.sortOrder - b.sortOrder);

    const seriesPayload = visibleSeries
      .map((s) => {
        const comps = db.competitions
          .filter((c) => c.seriesId === s.id && (c.status === 'published' || c.status === 'archived'))
          .sort((a, b) => a.partNumber - b.partNumber)
          .map((c) => buildPublicCompetitionSummary(c, s.title, db.questions, userAttempts));
        return {
          ...s,
          competitions: comps,
        };
      })
      .filter((s) => s.competitions.length > 0);

    res.json({ ok: true, series: seriesPayload });
  });

  router.get('/by-slug/:slug', (req: AuthedRequest, res) => {
    const maybeUser = resolveUserFromRequest(req);
    const isAdmin = maybeUser?.role === 'admin';
    let rawSlug = String(req.params.slug || '').trim();
    try {
      rawSlug = decodeURIComponent(rawSlug).trim();
    } catch {
      // Keep raw string if already decoded
    }
    const lowerSlug = rawSlug.toLowerCase();
    const aliasSet = new Set(getCompetitionSlugAliases(rawSlug).map((s) => s.toLowerCase()));
    const db = loadCompetitionsDb();

    const comp =
      db.competitions.find((c) => c.slug.toLowerCase() === lowerSlug) ||
      db.competitions.find((c) => aliasSet.has(c.slug.toLowerCase()));
    if (!comp) {
      res.status(404).json({ ok: false, error: 'المسابقة المطلوبة غير موجودة.' });
      return;
    }

    // Strict backend visibility check: unpublished/draft competitions are hidden from participants!
    if (!isAdmin && comp.status !== 'published' && comp.status !== 'archived') {
      res.status(404).json({ ok: false, error: 'هذه المسابقة غير منشورة حالياً ولا يمكن الوصول إليها.' });
      return;
    }

    const series = db.series.find((s) => s.id === comp.seriesId);
    const userAttempts = maybeUser ? db.attempts.filter((a) => a.userId === maybeUser.id) : [];
    const summary = buildPublicCompetitionSummary(comp, series?.title || 'سلسلة عامة', db.questions, userAttempts);

    const myCompAttempts = userAttempts
      .filter((a) => a.competitionId === comp.id)
      .sort((a, b) => new Date(b.startedAt).getTime() - new Date(a.startedAt).getTime())
      .map((a) => ({
        id: a.id,
        status: a.status,
        score: a.score,
        totalPoints: a.totalPoints,
        percentage: a.percentage,
        exactPercentage: a.exactPercentage ?? computeExactPercentage(a.score, a.totalPoints),
        stars: a.stars ?? computeStarRating(a.exactPercentage ?? computeExactPercentage(a.score, a.totalPoints)),
        submittedAt: a.submittedAt,
        startedAt: a.startedAt,
        antiCheatLocked: Boolean(a.antiCheatLocked),
        antiCheatLockReason: a.antiCheatLockReason,
      }));

    res.json({
      ok: true,
      competition: summary,
      attempts: myCompAttempts,
      requiresAuth: !maybeUser,
    });
  });

  router.post('/:id/attempts/start', requireAuth, (req: AuthedRequest, res) => {
    const user = req.compUser!;
    const compId = String(req.params.id || '');
    const db = loadCompetitionsDb();

    const comp = db.competitions.find((c) => c.id === compId);
    if (!comp) {
      res.status(404).json({ ok: false, error: 'المسابقة غير موجودة.' });
      return;
    }
    if (comp.status !== 'published') {
      res.status(403).json({ ok: false, error: 'هذه المسابقة غير متاحة للحل حالياً.' });
      return;
    }

    const questions = db.questions
      .filter((q) => q.competitionId === comp.id)
      .sort((a, b) => a.sortOrder - b.sortOrder);

    if (questions.length === 0) {
      res.status(400).json({ ok: false, error: 'لا توجد أسئلة متاحة في هذه المسابقة حالياً.' });
      return;
    }

    const lockedAttempt = db.attempts.find(
      (a) => a.userId === user.id && a.competitionId === comp.id && a.antiCheatLocked
    );
    if (lockedAttempt) {
      res.status(403).json({
        ok: false,
        error:
          lockedAttempt.antiCheatLockReason ||
          'تم إغلاق هذه المسابقة لحسابك بسبب مخالفة نظام منع الغش. تواصل مع مسؤول المسابقات لإعادة فتحها.',
      });
      return;
    }

    const existingInProgress = db.attempts.find(
      (a) => a.userId === user.id && a.competitionId === comp.id && a.status === 'in_progress'
    );
    if (existingInProgress) {
      res.json({
        ok: true,
        attempt: {
          id: existingInProgress.id,
          competitionId: existingInProgress.competitionId,
          startedAt: existingInProgress.startedAt,
          draftAnswers: existingInProgress.draftAnswers,
          status: existingInProgress.status,
          timerMinutes: comp.timerMinutes,
          lastSavedAt: existingInProgress.lastSavedAt,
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
        questions: questions.map(sanitizeQuestionForParticipant),
      });
      return;
    }

    const finishedCount = db.attempts.filter(
      (a) => a.userId === user.id && a.competitionId === comp.id && a.status !== 'in_progress'
    ).length;
    const maxAllowed = Math.max(1, Number(comp.maxAttempts) || 1);
    if (finishedCount >= maxAllowed) {
      res.status(409).json({
        ok: false,
        error: `لقد استنفدت عدد المحاولات المسموح بها لهذه المسابقة (${maxAllowed}). يمكنك عرض نتيجتك من سجل حسابك.`,
      });
      return;
    }

    const series = db.series.find((s) => s.id === comp.seriesId);
    const now = new Date().toISOString();
    const totalPoints = Math.round(questions.reduce((acc, q) => acc + (Number(q.points) || 0), 0) * 100) / 100;

    const attempt: CompetitionAttempt = {
      id: createEntityId('att'),
      userId: user.id,
      userFullName: user.fullName,
      userPhone: user.rawPhone,
      competitionId: comp.id,
      competitionTitle: comp.title,
      seriesId: comp.seriesId,
      seriesTitle: series?.title || 'سلسلة عامة',
      score: 0,
      totalPoints,
      percentage: 0,
      exactPercentage: 0,
      stars: 1,
      correctCount: 0,
      wrongCount: 0,
      unansweredCount: questions.length,
      startedAt: now,
      submittedAt: null,
      durationSeconds: null,
      source: 'website',
      status: 'in_progress',
      draftAnswers: {},
      answers: [],
      lastSavedAt: now,
    };

    db.attempts.unshift(attempt);
    saveCompetitionsDb(db);

    res.status(201).json({
      ok: true,
      attempt: {
        id: attempt.id,
        competitionId: attempt.competitionId,
        startedAt: attempt.startedAt,
        draftAnswers: attempt.draftAnswers,
        status: attempt.status,
        timerMinutes: comp.timerMinutes,
        lastSavedAt: attempt.lastSavedAt,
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
      questions: questions.map(sanitizeQuestionForParticipant),
    });
  });

  router.put('/attempts/:attemptId/draft', requireAuth, (req: AuthedRequest, res) => {
    const user = req.compUser!;
    const attemptId = String(req.params.attemptId || '');
    const draftAnswers = req.body?.draftAnswers;

    if (!draftAnswers || typeof draftAnswers !== 'object' || Array.isArray(draftAnswers)) {
      res.status(400).json({ ok: false, error: 'صيغة الإجابات المحفوظة غير صالحة.' });
      return;
    }

    const db = loadCompetitionsDb();
    const attempt = db.attempts.find((a) => a.id === attemptId);
    if (!attempt || attempt.userId !== user.id) {
      res.status(404).json({ ok: false, error: 'المحاولة غير موجودة.' });
      return;
    }
    if (attempt.status !== 'in_progress') {
      res.status(409).json({ ok: false, error: 'تم تسليم هذه المحاولة بالفعل ولا يمكن تعديلها.' });
      return;
    }

    const now = new Date().toISOString();
    attempt.draftAnswers = draftAnswers as Record<string, SubmittedAnswerValue>;
    attempt.lastSavedAt = now;
    saveCompetitionsDb(db);

    res.json({ ok: true, lastSavedAt: now });
  });

  router.post('/attempts/:attemptId/anticheat-violation', requireAuth, (req: AuthedRequest, res) => {
    const user = req.compUser!;
    const attemptId = String(req.params.attemptId || '');
    const db = loadCompetitionsDb();
    const attempt = db.attempts.find((a) => a.id === attemptId && a.userId === user.id);
    if (!attempt) {
      res.status(404).json({ ok: false, error: 'المحاولة غير موجودة.' });
      return;
    }
    const comp = db.competitions.find((c) => c.id === attempt.competitionId);
    const questions = db.questions
      .filter((q) => q.competitionId === attempt.competitionId)
      .sort((a, b) => a.sortOrder - b.sortOrder);

    const now = new Date();
    const nowIso = now.toISOString();
    const incomingViolation = req.body?.violation as AntiCheatViolation | undefined;
    if (incomingViolation && incomingViolation.type) {
      if (!Array.isArray(attempt.antiCheatViolations)) attempt.antiCheatViolations = [];
      attempt.antiCheatViolations.push({
        ...incomingViolation,
        timestamp: incomingViolation.timestamp || nowIso,
      });
    }
    if (req.body?.draftAnswers && typeof req.body.draftAnswers === 'object' && !Array.isArray(req.body.draftAnswers)) {
      attempt.draftAnswers = req.body.draftAnswers as Record<string, SubmittedAnswerValue>;
    }

    const lockNow = Boolean(req.body?.lockAttempt);
    if (lockNow && !attempt.antiCheatLocked) {
      attempt.antiCheatLocked = true;
      attempt.antiCheatLockedAt = nowIso;
      attempt.antiCheatLockReason =
        String(req.body?.lockReason || '').trim() ||
        'تم إغلاق المسابقة تلقائياً بسبب مخالفة نظام منع الغش.';
    }

    if (lockNow && attempt.status === 'in_progress') {
      const graded = gradeAttempt(questions, attempt.draftAnswers || {});
      const startedMs = new Date(attempt.startedAt).getTime();
      const durationSeconds = Number.isFinite(startedMs)
        ? Math.max(1, Math.round((now.getTime() - startedMs) / 1000))
        : null;
      attempt.score = graded.score;
      attempt.totalPoints = graded.totalPoints;
      attempt.percentage = graded.percentage;
      attempt.exactPercentage = graded.exactPercentage;
      attempt.stars = graded.stars;
      attempt.correctCount = graded.correctCount;
      attempt.wrongCount = graded.wrongCount;
      attempt.unansweredCount = graded.unansweredCount;
      attempt.answers = graded.answers;
      attempt.submittedAt = nowIso;
      attempt.durationSeconds = durationSeconds;
      attempt.status = 'completed';
    }

    const risk = computeAiCheatRiskAssessment(attempt.antiCheatViolations, {
      durationSeconds: attempt.durationSeconds,
      questionCount: questions.length,
      locked: Boolean(attempt.antiCheatLocked),
    });
    attempt.aiCheatRiskScore = risk.score;
    attempt.aiCheatRiskLevel = risk.level;
    attempt.aiCheatFlags = risk.flags;
    attempt.lastSavedAt = nowIso;
    saveCompetitionsDb(db);

    const showAnswers = Boolean(comp?.showCorrectAnswersAfterSubmit);
    res.json({
      ok: true,
      locked: Boolean(attempt.antiCheatLocked),
      attempt: sanitizeAttemptForParticipant(attempt, showAnswers, user.role === 'admin'),
      showCorrectAnswersAfterSubmit: showAnswers,
      violationsCount: (attempt.antiCheatViolations || []).length,
      aiCheatRiskScore: risk.score,
    });
  });

  router.post('/attempts/:attemptId/submit', requireAuth, (req: AuthedRequest, res) => {
    const user = req.compUser!;
    const attemptId = String(req.params.attemptId || '');
    const incomingAnswers = (req.body?.answers || {}) as Record<string, SubmittedAnswerValue>;
    const submissionToken = String(req.body?.submissionToken || '').trim();
    const acMeta = req.body?.antiCheatMeta as
      | { violations?: AntiCheatViolation[]; locked?: boolean; lockReason?: string }
      | undefined;

    const db = loadCompetitionsDb();
    const attempt = db.attempts.find((a) => a.id === attemptId);
    if (!attempt || attempt.userId !== user.id) {
      res.status(404).json({ ok: false, error: 'المحاولة غير موجودة.' });
      return;
    }

    // Idempotent duplicate-submission guard
    if (attempt.status !== 'in_progress') {
      const comp = db.competitions.find((c) => c.id === attempt.competitionId);
      res.json({
        ok: true,
        alreadySubmitted: true,
        attempt: sanitizeAttemptForParticipant(
          attempt,
          Boolean(comp?.showCorrectAnswersAfterSubmit),
          user.role === 'admin'
        ),
        showCorrectAnswersAfterSubmit: Boolean(comp?.showCorrectAnswersAfterSubmit),
      });
      return;
    }

    const comp = db.competitions.find((c) => c.id === attempt.competitionId);
    const questions = db.questions
      .filter((q) => q.competitionId === attempt.competitionId)
      .sort((a, b) => a.sortOrder - b.sortOrder);

    const mergedAnswers: Record<string, SubmittedAnswerValue> = {
      ...attempt.draftAnswers,
      ...(incomingAnswers && typeof incomingAnswers === 'object' ? incomingAnswers : {}),
    };

    const graded = gradeAttempt(questions, mergedAnswers);
    const now = new Date();
    const nowIso = now.toISOString();
    const startedMs = new Date(attempt.startedAt).getTime();
    const durationSeconds = Number.isFinite(startedMs)
      ? Math.max(1, Math.round((now.getTime() - startedMs) / 1000))
      : null;

    if (acMeta && Array.isArray(acMeta.violations) && acMeta.violations.length > 0) {
      const existingIds = new Set((attempt.antiCheatViolations || []).map((v) => v.id));
      const merged = [...(attempt.antiCheatViolations || [])];
      for (const v of acMeta.violations) {
        if (v && v.type && !existingIds.has(v.id)) merged.push(v);
      }
      attempt.antiCheatViolations = merged;
    }
    if (acMeta?.locked) {
      attempt.antiCheatLocked = true;
      attempt.antiCheatLockedAt = attempt.antiCheatLockedAt || nowIso;
      attempt.antiCheatLockReason =
        acMeta.lockReason ||
        attempt.antiCheatLockReason ||
        'تم إغلاق المسابقة تلقائياً بسبب مخالفة نظام منع الغش.';
    }

    const risk = computeAiCheatRiskAssessment(attempt.antiCheatViolations, {
      durationSeconds,
      questionCount: questions.length,
      locked: Boolean(attempt.antiCheatLocked),
    });

    attempt.draftAnswers = mergedAnswers;
    attempt.score = graded.score;
    attempt.totalPoints = graded.totalPoints;
    attempt.percentage = graded.percentage;
    attempt.exactPercentage = graded.exactPercentage;
    attempt.stars = graded.stars;
    attempt.correctCount = graded.correctCount;
    attempt.wrongCount = graded.wrongCount;
    attempt.unansweredCount = graded.unansweredCount;
    attempt.answers = graded.answers;
    attempt.submittedAt = nowIso;
    attempt.lastSavedAt = nowIso;
    attempt.durationSeconds = durationSeconds;
    attempt.status = 'completed';
    attempt.aiCheatRiskScore = risk.score;
    attempt.aiCheatRiskLevel = risk.level;
    attempt.aiCheatFlags = risk.flags;
    if (submissionToken) {
      attempt.submissionToken = submissionToken;
    }

    saveCompetitionsDb(db);

    const showAnswers = Boolean(comp?.showCorrectAnswersAfterSubmit);
    res.json({
      ok: true,
      alreadySubmitted: false,
      attempt: sanitizeAttemptForParticipant(attempt, showAnswers, user.role === 'admin'),
      showCorrectAnswersAfterSubmit: showAnswers,
    });
  });

  router.get('/my-attempts', requireAuth, (req: AuthedRequest, res) => {
    const user = req.compUser!;
    const db = loadCompetitionsDb();
    const compMap = new Map(db.competitions.map((c) => [c.id, c]));

    const list = db.attempts
      .filter((a) => a.userId === user.id)
      .sort((a, b) => new Date(b.submittedAt || b.startedAt).getTime() - new Date(a.submittedAt || a.startedAt).getTime())
      .map((a) => {
        const comp = compMap.get(a.competitionId);
        const h = hydrateAttemptStarFields(a);
        return {
          id: h.id,
          competitionId: h.competitionId,
          competitionSlug: comp?.slug || '',
          competitionTitle: h.competitionTitle,
          seriesId: h.seriesId,
          seriesTitle: h.seriesTitle,
          score: h.score,
          totalPoints: h.totalPoints,
          percentage: h.percentage,
          exactPercentage: h.exactPercentage,
          stars: h.stars,
          correctCount: h.correctCount,
          wrongCount: h.wrongCount,
          unansweredCount: h.unansweredCount,
          startedAt: h.startedAt,
          submittedAt: h.submittedAt,
          durationSeconds: h.durationSeconds,
          source: h.source,
          status: h.status,
          showCorrectAnswersAfterSubmit: Boolean(comp?.showCorrectAnswersAfterSubmit),
        };
      });

    res.json({ ok: true, attempts: list });
  });

  router.get('/attempts/:attemptId', requireAuth, (req: AuthedRequest, res) => {
    const user = req.compUser!;
    const attemptId = String(req.params.attemptId || '');
    const db = loadCompetitionsDb();

    const attempt = db.attempts.find((a) => a.id === attemptId);
    if (!attempt) {
      res.status(404).json({ ok: false, error: 'المحاولة غير موجودة.' });
      return;
    }

    // Strict ownership enforcement
    if (attempt.userId !== user.id && user.role !== 'admin') {
      res.status(403).json({ ok: false, error: 'غير مصرح لك بعرض نتائج مشارك آخر.' });
      return;
    }

    const comp = db.competitions.find((c) => c.id === attempt.competitionId);
    const showAnswers = Boolean(comp?.showCorrectAnswersAfterSubmit);

    res.json({
      ok: true,
      attempt: sanitizeAttemptForParticipant(attempt, showAnswers, user.role === 'admin'),
      competitionSlug: comp?.slug || '',
      showCorrectAnswersAfterSubmit: showAnswers || user.role === 'admin',
    });
  });

  // =====================================================================
  // ADMIN ROUTES (strictly backend RBAC-protected!)
  // =====================================================================

  const admin = express.Router();
  admin.use(requireAdmin);

  admin.get('/overview', async (_req, res) => {
    await ensureSheetsPullFresh(1500).catch(() => {});
    const db = loadCompetitionsDb();
    const completed = db.attempts.filter((a) => a.status !== 'in_progress').map(hydrateAttemptStarFields);
    const avgStars =
      completed.length > 0
        ? Math.round((completed.reduce((sum, a) => sum + (a.stars || 1), 0) / completed.length) * 10) / 10
        : 0;

    res.json({
      ok: true,
      stats: {
        seriesCount: db.series.length,
        competitionsCount: db.competitions.length,
        publishedCount: db.competitions.filter((c) => c.status === 'published').length,
        draftCount: db.competitions.filter((c) => c.status === 'draft').length,
        unpublishedCount: db.competitions.filter((c) => c.status === 'unpublished').length,
        archivedCount: db.competitions.filter((c) => c.status === 'archived').length,
        participantsCount: db.users.filter((u) => u.role === 'participant').length,
        attemptsCount: completed.length,
        openTicketsCount: db.supportTickets.filter((t) => t.status !== 'resolved').length,
        avgStars,
      },
    });
  });

  // ---- SERIES CRUD ----
  admin.get('/series', (_req, res) => {
    const db = loadCompetitionsDb();
    const series = [...db.series]
      .sort((a, b) => a.sortOrder - b.sortOrder)
      .map((s) => ({
        ...s,
        competitionCount: db.competitions.filter((c) => c.seriesId === s.id).length,
      }));
    res.json({ ok: true, series });
  });

  admin.post('/series', (req: AuthedRequest, res) => {
    const title = String(req.body?.title || '').trim();
    const description = String(req.body?.description || '').trim();
    const sortOrder = Number(req.body?.sortOrder);
    if (!title) {
      res.status(400).json({ ok: false, error: 'يرجى إدخال عنوان السلسلة.' });
      return;
    }
    const db = loadCompetitionsDb();
    const now = new Date().toISOString();
    const item: CompetitionSeries = {
      id: createEntityId('ser'),
      title,
      description,
      sortOrder: Number.isFinite(sortOrder) && sortOrder > 0 ? sortOrder : db.series.length + 1,
      status: 'active',
      createdAt: now,
      updatedAt: now,
    };
    db.series.push(item);
    appendAuditLog(db, {
      actorId: req.compUser!.id,
      actorName: req.compUser!.fullName,
      actorRole: 'admin',
      action: 'إنشاء سلسلة مسابقات',
      entityType: 'series',
      entityId: item.id,
      entityTitle: item.title,
      details: `ترتيب: ${item.sortOrder}`,
    });
    saveCompetitionsDb(db);
    res.status(201).json({ ok: true, series: item });
  });

  admin.put('/series/:id', (req: AuthedRequest, res) => {
    const db = loadCompetitionsDb();
    const item = db.series.find((s) => s.id === req.params.id);
    if (!item) {
      res.status(404).json({ ok: false, error: 'السلسلة غير موجودة.' });
      return;
    }
    if (req.body?.title !== undefined) {
      const title = String(req.body.title).trim();
      if (!title) {
        res.status(400).json({ ok: false, error: 'عنوان السلسلة لا يمكن أن يكون فارغاً.' });
        return;
      }
      item.title = title;
    }
    if (req.body?.description !== undefined) item.description = String(req.body.description).trim();
    if (req.body?.sortOrder !== undefined) {
      const ord = Number(req.body.sortOrder);
      if (Number.isFinite(ord)) item.sortOrder = ord;
    }
    if (req.body?.status === 'active' || req.body?.status === 'archived') {
      item.status = req.body.status;
    }
    item.updatedAt = new Date().toISOString();
    appendAuditLog(db, {
      actorId: req.compUser!.id,
      actorName: req.compUser!.fullName,
      actorRole: 'admin',
      action: 'تعديل سلسلة مسابقات',
      entityType: 'series',
      entityId: item.id,
      entityTitle: item.title,
      details: `الحالة: ${item.status === 'active' ? 'نشطة' : 'مؤرشفة'}`,
    });
    saveCompetitionsDb(db);
    res.json({ ok: true, series: item });
  });

  admin.delete('/series/:id', (req: AuthedRequest, res) => {
    const db = loadCompetitionsDb();
    const idx = db.series.findIndex((s) => s.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ ok: false, error: 'السلسلة غير موجودة.' });
      return;
    }
    const item = db.series[idx];
    const related = db.competitions.filter((c) => c.seriesId === item.id);
    if (related.length > 0) {
      res.status(409).json({
        ok: false,
        error: `لا يمكن حذف السلسلة لأنها تحتوي على ${related.length} أجزاء. احذف الأجزاء أو قم بأرشفة السلسلة بدلاً من ذلك.`,
      });
      return;
    }
    db.series.splice(idx, 1);
    markDbDeleted(db, item.id, item.updatedAt, item.createdAt);
    appendAuditLog(db, {
      actorId: req.compUser!.id,
      actorName: req.compUser!.fullName,
      actorRole: 'admin',
      action: 'حذف سلسلة مسابقات',
      entityType: 'series',
      entityId: item.id,
      entityTitle: item.title,
      details: 'تم حذف السلسلة نهائياً.',
    });
    saveCompetitionsDb(db);
    res.json({ ok: true });
  });

  // ---- COMPETITIONS CRUD & PUBLISHING ----
  admin.get('/competitions', (_req, res) => {
    const db = loadCompetitionsDb();
    const seriesMap = new Map(db.series.map((s) => [s.id, s.title]));
    const list = [...db.competitions]
      .sort((a, b) => {
        if (a.seriesId !== b.seriesId) return a.seriesId.localeCompare(b.seriesId);
        return a.partNumber - b.partNumber;
      })
      .map((c) => {
        const qs = db.questions.filter((q) => q.competitionId === c.id);
        const attempts = db.attempts.filter((a) => a.competitionId === c.id && a.status !== 'in_progress');
        return {
          ...c,
          seriesTitle: seriesMap.get(c.seriesId) || 'سلسلة عامة',
          questionCount: qs.length,
          totalPoints: Math.round(qs.reduce((acc, q) => acc + (Number(q.points) || 0), 0) * 100) / 100,
          attemptCount: attempts.length,
        };
      });
    res.json({ ok: true, competitions: list });
  });

  admin.post('/covers/upload', (req: AuthedRequest, res) => {
    const dataUrl = String(req.body?.dataUrl ?? '');
    const competitionHint = String(req.body?.competitionHint ?? '').trim();
    if (!dataUrl) {
      res.status(400).json({ ok: false, error: 'يرجى اختيار ملف صورة صالح.' });
      return;
    }
    const saved = saveCompetitionCoverImage(dataUrl, competitionHint);
    if (!saved.ok) {
      res.status(400).json({ ok: false, error: saved.error });
      return;
    }
    res.status(201).json({
      ok: true,
      coverImageUrl: saved.publicUrl,
      mimeType: saved.mimeType,
    });
  });

  admin.post('/competitions', (req: AuthedRequest, res) => {
    const db = loadCompetitionsDb();
    const seriesId = String(req.body?.seriesId || '').trim();
    const title = String(req.body?.title || '').trim();
    const description = String(req.body?.description || '').trim();
    const partNumber = Math.max(1, Math.round(Number(req.body?.partNumber) || 1));
    const customSlug = String(req.body?.slug || '').trim();
    const coverImageUrlRaw = String(req.body?.coverImageUrl ?? '').trim();
    const maxAttempts = Math.max(1, Number(req.body?.maxAttempts) || 1);
    const showCorrectAnswersAfterSubmit = req.body?.showCorrectAnswersAfterSubmit !== false;
    const timerMinutesRaw = req.body?.timerMinutes;
    const timerMinutes =
      timerMinutesRaw !== null && timerMinutesRaw !== undefined && timerMinutesRaw !== ''
        ? Math.max(1, Math.round(Number(timerMinutesRaw)))
        : null;

    const targetSeries = db.series.find((s) => s.id === seriesId);
    if (!seriesId || !targetSeries) {
      res.status(400).json({ ok: false, error: 'يرجى اختيار سلسلة مسابقات صالحة.' });
      return;
    }
    if (!title) {
      res.status(400).json({ ok: false, error: 'يرجى إدخال عنوان المسابقة / الجزء.' });
      return;
    }
    if (!isValidCoverImageUrl(coverImageUrlRaw)) {
      res.status(400).json({ ok: false, error: 'رابط صورة المسابقة غير صالح.' });
      return;
    }

    const desiredSlug = buildCompetitionSlug({
      seriesTitle: targetSeries.title,
      title,
      partNumber,
      customSlug: customSlug || undefined,
    });
    const slug = ensureUniqueSlug(desiredSlug, db.competitions);
    const now = new Date().toISOString();
    // Rule: new competitions ALWAYS start in draft mode!
    const comp: CompetitionPart = {
      id: createEntityId('comp'),
      seriesId,
      title,
      partNumber,
      description,
      slug,
      coverImageUrl: coverImageUrlRaw || undefined,
      status: 'draft',
      maxAttempts,
      showCorrectAnswersAfterSubmit,
      antiCheatEnabled: Boolean(req.body?.antiCheatEnabled),
      aiAntiCheatEnabled: Boolean(req.body?.aiAntiCheatEnabled),
      antiCheatMaxViolations: clampMaxViolations(req.body?.antiCheatMaxViolations),
      timerMinutes: Number.isFinite(timerMinutes) ? timerMinutes : null,
      publishedAt: null,
      createdAt: now,
      updatedAt: now,
    };
    db.competitions.push(comp);
    appendAuditLog(db, {
      actorId: req.compUser!.id,
      actorName: req.compUser!.fullName,
      actorRole: 'admin',
      action: 'إنشاء مسابقة (مسودة)',
      entityType: 'competition',
      entityId: comp.id,
      entityTitle: comp.title,
      details: `الرابط: /competitions/${comp.slug} — بدأت كمسودة.`,
    });
    saveCompetitionsDb(db);
    res.status(201).json({ ok: true, competition: comp });
  });

  admin.put('/competitions/:id', (req: AuthedRequest, res) => {
    const db = loadCompetitionsDb();
    const comp = db.competitions.find((c) => c.id === req.params.id);
    if (!comp) {
      res.status(404).json({ ok: false, error: 'المسابقة غير موجودة.' });
      return;
    }

    if (req.body?.seriesId !== undefined) {
      const nextSeries = String(req.body.seriesId).trim();
      if (!db.series.some((s) => s.id === nextSeries)) {
        res.status(400).json({ ok: false, error: 'السلسلة المختارة غير موجودة.' });
        return;
      }
      comp.seriesId = nextSeries;
    }
    if (req.body?.title !== undefined) {
      const title = String(req.body.title).trim();
      if (!title) {
        res.status(400).json({ ok: false, error: 'عنوان المسابقة لا يمكن أن يكون فارغاً.' });
        return;
      }
      comp.title = title;
    }
    if (req.body?.description !== undefined) comp.description = String(req.body.description).trim();
    if (req.body?.partNumber !== undefined) {
      const pn = Number(req.body.partNumber);
      if (Number.isFinite(pn) && pn > 0) comp.partNumber = Math.round(pn);
    }
    if (req.body?.slug !== undefined) {
      const rawInput = String(req.body.slug).trim();
      const seriesTitleForSlug = db.series.find((s) => s.id === comp.seriesId)?.title || '';
      const cleaned = rawInput
        ? sanitizeSlug(
            buildCompetitionSlug({
              seriesTitle: seriesTitleForSlug,
              title: comp.title,
              partNumber: comp.partNumber,
              customSlug: rawInput,
            })
          )
        : sanitizeSlug(
            buildCompetitionSlug({
              seriesTitle: seriesTitleForSlug,
              title: comp.title,
              partNumber: comp.partNumber,
            })
          );
      if (!isValidSlug(cleaned)) {
        res.status(400).json({ ok: false, error: 'الرابط المختصر (Slug) غير صالح أو محجوز.' });
        return;
      }
      const conflict = db.competitions.find(
        (c) => c.id !== comp.id && c.slug.toLowerCase() === cleaned.toLowerCase()
      );
      if (conflict) {
        res.status(409).json({ ok: false, error: `الرابط «${cleaned}» مستخدم بالفعل لمسابقة أخرى.` });
        return;
      }
      comp.slug = cleaned;
    }
    if (req.body?.maxAttempts !== undefined) {
      comp.maxAttempts = Math.max(1, Math.round(Number(req.body.maxAttempts) || 1));
    }
    if (req.body?.showCorrectAnswersAfterSubmit !== undefined) {
      comp.showCorrectAnswersAfterSubmit = Boolean(req.body.showCorrectAnswersAfterSubmit);
    }
    if (req.body?.antiCheatEnabled !== undefined) {
      comp.antiCheatEnabled = Boolean(req.body.antiCheatEnabled);
    }
    if (req.body?.aiAntiCheatEnabled !== undefined) {
      comp.aiAntiCheatEnabled = Boolean(req.body.aiAntiCheatEnabled);
    }
    if (req.body?.antiCheatMaxViolations !== undefined) {
      comp.antiCheatMaxViolations = clampMaxViolations(req.body.antiCheatMaxViolations);
    }
    if (req.body?.timerMinutes !== undefined) {
      const t = req.body.timerMinutes;
      comp.timerMinutes = t === null || t === '' ? null : Math.max(1, Math.round(Number(t)));
    }
    let previousCoverUrl: string | undefined;
    if (req.body?.coverImageUrl !== undefined) {
      const nextCover = String(req.body.coverImageUrl ?? '').trim();
      if (!isValidCoverImageUrl(nextCover)) {
        res.status(400).json({ ok: false, error: 'رابط صورة المسابقة غير صالح.' });
        return;
      }
      if ((comp.coverImageUrl || '') !== nextCover) {
        previousCoverUrl = comp.coverImageUrl;
        comp.coverImageUrl = nextCover || undefined;
      }
    }
    comp.updatedAt = new Date().toISOString();
    appendAuditLog(db, {
      actorId: req.compUser!.id,
      actorName: req.compUser!.fullName,
      actorRole: 'admin',
      action: 'تعديل إعدادات مسابقة',
      entityType: 'competition',
      entityId: comp.id,
      entityTitle: comp.title,
      details: `الرابط: /competitions/${comp.slug}، المحاولات: ${comp.maxAttempts}`,
    });
    saveCompetitionsDb(db);
    if (previousCoverUrl) {
      deleteCoverFileIfUnreferenced(previousCoverUrl, db.competitions);
    }
    res.json({ ok: true, competition: comp });
  });

  admin.post('/competitions/:id/duplicate', (req: AuthedRequest, res) => {
    const db = loadCompetitionsDb();
    const original = db.competitions.find((c) => c.id === req.params.id);
    if (!original) {
      res.status(404).json({ ok: false, error: 'المسابقة غير موجودة.' });
      return;
    }
    const now = new Date().toISOString();
    const newId = createEntityId('comp');
    const nextPartNumber = original.partNumber + 1;
    const origSeriesTitle = db.series.find((s) => s.id === original.seriesId)?.title || '';
    const copy: CompetitionPart = {
      ...original,
      id: newId,
      title: `${original.title} (نسخة)`,
      partNumber: nextPartNumber,
      slug: ensureUniqueSlug(
        buildCompetitionSlug({
          seriesTitle: origSeriesTitle,
          title: original.title,
          partNumber: nextPartNumber,
        }),
        db.competitions
      ),
      status: 'draft', // Always draft on duplicate!
      publishedAt: null,
      createdAt: now,
      updatedAt: now,
    };
    db.competitions.push(copy);

    const origQuestions = db.questions
      .filter((q) => q.competitionId === original.id)
      .sort((a, b) => a.sortOrder - b.sortOrder);

    for (const q of origQuestions) {
      const qCopy: CompetitionQuestion = {
        ...JSON.parse(JSON.stringify(q)),
        id: createEntityId('q'),
        competitionId: newId,
        createdAt: now,
        updatedAt: now,
      };
      db.questions.push(qCopy);
    }

    appendAuditLog(db, {
      actorId: req.compUser!.id,
      actorName: req.compUser!.fullName,
      actorRole: 'admin',
      action: 'نسخ مسابقة',
      entityType: 'competition',
      entityId: copy.id,
      entityTitle: copy.title,
      details: `تم نسخ ${origQuestions.length} سؤال من «${original.title}» إلى مسودة جديدة.`,
    });
    saveCompetitionsDb(db);
    res.status(201).json({ ok: true, competition: copy });
  });

  admin.post('/competitions/:id/publish', (req: AuthedRequest, res) => {
    const db = loadCompetitionsDb();
    const comp = db.competitions.find((c) => c.id === req.params.id);
    if (!comp) {
      res.status(404).json({ ok: false, error: 'المسابقة غير موجودة.' });
      return;
    }
    const qs = db.questions.filter((q) => q.competitionId === comp.id);
    const issues = validateCompetitionForPublish(comp, qs);
    if (issues.length > 0) {
      res.status(400).json({
        ok: false,
        error: 'تعذر نشر المسابقة لوجود أخطاء أو بيانات ناقصة. يرجى مراجعتها أولاً.',
        issues,
      });
      return;
    }
    comp.status = 'published';
    comp.publishedAt = new Date().toISOString();
    comp.updatedAt = comp.publishedAt;
    appendAuditLog(db, {
      actorId: req.compUser!.id,
      actorName: req.compUser!.fullName,
      actorRole: 'admin',
      action: 'نشر مسابقة',
      entityType: 'competition',
      entityId: comp.id,
      entityTitle: comp.title,
      details: `أصبحت متاحة للمشاركين على /competitions/${comp.slug}`,
    });
    saveCompetitionsDb(db);
    res.json({ ok: true, competition: comp });
  });

  admin.post('/competitions/:id/unpublish', (req: AuthedRequest, res) => {
    const db = loadCompetitionsDb();
    const comp = db.competitions.find((c) => c.id === req.params.id);
    if (!comp) {
      res.status(404).json({ ok: false, error: 'المسابقة غير موجودة.' });
      return;
    }
    comp.status = 'unpublished';
    comp.updatedAt = new Date().toISOString();
    appendAuditLog(db, {
      actorId: req.compUser!.id,
      actorName: req.compUser!.fullName,
      actorRole: 'admin',
      action: 'إلغاء نشر مسابقة',
      entityType: 'competition',
      entityId: comp.id,
      entityTitle: comp.title,
      details: 'تم إخفاء المسابقة عن المشاركين فوراً.',
    });
    saveCompetitionsDb(db);
    res.json({ ok: true, competition: comp });
  });

  admin.post('/competitions/:id/archive', (req: AuthedRequest, res) => {
    const db = loadCompetitionsDb();
    const comp = db.competitions.find((c) => c.id === req.params.id);
    if (!comp) {
      res.status(404).json({ ok: false, error: 'المسابقة غير موجودة.' });
      return;
    }
    comp.status = 'archived';
    comp.updatedAt = new Date().toISOString();
    appendAuditLog(db, {
      actorId: req.compUser!.id,
      actorName: req.compUser!.fullName,
      actorRole: 'admin',
      action: 'أرشفة مسابقة',
      entityType: 'competition',
      entityId: comp.id,
      entityTitle: comp.title,
      details: 'تم إغلاق الحل مع حفظ كامل النتائج والتاريخ.',
    });
    saveCompetitionsDb(db);
    res.json({ ok: true, competition: comp });
  });

  admin.get('/competitions/:id/preview', (req, res) => {
    const db = loadCompetitionsDb();
    const comp = db.competitions.find((c) => c.id === req.params.id);
    if (!comp) {
      res.status(404).json({ ok: false, error: 'المسابقة غير موجودة.' });
      return;
    }
    const series = db.series.find((s) => s.id === comp.seriesId);
    const questions = db.questions
      .filter((q) => q.competitionId === comp.id)
      .sort((a, b) => a.sortOrder - b.sortOrder)
      .map(sanitizeQuestionForParticipant);
    const totalPoints = Math.round(questions.reduce((s, q) => s + q.points, 0) * 100) / 100;
    res.json({
      ok: true,
      competition: { ...comp, seriesTitle: series?.title || 'سلسلة عامة', totalPoints },
      questions,
    });
  });

  admin.delete('/competitions/:id', (req: AuthedRequest, res) => {
    const db = loadCompetitionsDb();
    const idx = db.competitions.findIndex((c) => c.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ ok: false, error: 'المسابقة غير موجودة.' });
      return;
    }
    const comp = db.competitions[idx];
    const removedQuestions = db.questions.filter((q) => q.competitionId === comp.id);
    const removedAttempts = db.attempts.filter((a) => a.competitionId === comp.id);
    db.competitions.splice(idx, 1);
    markDbDeleted(db, comp.id, comp.updatedAt, comp.createdAt);
    for (const q of removedQuestions) markDbDeleted(db, q.id, q.updatedAt, q.createdAt);
    for (const a of removedAttempts) markDbDeleted(db, a.id, a.submittedAt, a.lastSavedAt, a.startedAt);
    db.questions = db.questions.filter((q) => q.competitionId !== comp.id);
    db.attempts = db.attempts.filter((a) => a.competitionId !== comp.id);
    appendAuditLog(db, {
      actorId: req.compUser!.id,
      actorName: req.compUser!.fullName,
      actorRole: 'admin',
      action: 'حذف مسابقة',
      entityType: 'competition',
      entityId: comp.id,
      entityTitle: comp.title,
      details: 'تم حذف المسابقة وأسئلتها ومحاولاتها.',
    });
    saveCompetitionsDb(db);
    deleteCoverFileIfUnreferenced(comp.coverImageUrl, db.competitions);
    res.json({ ok: true });
  });

  // ---- QUESTIONS CRUD ----
  admin.get('/competitions/:id/questions', (req, res) => {
    const db = loadCompetitionsDb();
    const comp = db.competitions.find((c) => c.id === req.params.id);
    if (!comp) {
      res.status(404).json({ ok: false, error: 'المسابقة غير موجودة.' });
      return;
    }
    const questions = db.questions
      .filter((q) => q.competitionId === comp.id)
      .sort((a, b) => a.sortOrder - b.sortOrder);
    const attemptCount = db.attempts.filter(
      (a) => a.competitionId === comp.id && a.status !== 'in_progress'
    ).length;
    res.json({ ok: true, competition: comp, questions, attemptCount });
  });

  admin.post('/competitions/:id/questions', (req: AuthedRequest, res) => {
    const db = loadCompetitionsDb();
    const comp = db.competitions.find((c) => c.id === req.params.id);
    if (!comp) {
      res.status(404).json({ ok: false, error: 'المسابقة غير موجودة.' });
      return;
    }
    const type = String(req.body?.type || 'mcq');
    if (type !== 'mcq' && type !== 'true_false' && type !== 'table_matching' && type !== 'text') {
      res.status(400).json({ ok: false, error: 'نوع السؤال غير مدعوم (المتاح: اختيار من متعدد، صح أو خطأ، جدول/توصيل، إجابة كتابية).' });
      return;
    }

    const existingQs = db.questions.filter((q) => q.competitionId === comp.id);
    const now = new Date().toISOString();
    const imgUrl = req.body?.imageUrl ? String(req.body.imageUrl).trim() : undefined;
    const q: CompetitionQuestion = {
      id: createEntityId('q'),
      competitionId: comp.id,
      type,
      text: String(req.body?.text || '').trim(),
      points: Math.max(0.5, Number(req.body?.points) || 1),
      sortOrder: existingQs.length + 1,
      explanation: req.body?.explanation ? String(req.body.explanation).trim() : undefined,
      imageUrl: imgUrl,
      ...(imgUrl
        ? {
            imageWidthPercent: clampQuestionImageWidth(req.body?.imageWidthPercent),
            imageMaxHeightPx: clampQuestionImageMaxHeight(req.body?.imageMaxHeightPx),
            imageFit: normalizeQuestionImageFit(req.body?.imageFit),
          }
        : {}),
      createdAt: now,
      updatedAt: now,
    };

    if (type === 'mcq') {
      q.allowMultiple = Boolean(req.body?.allowMultiple);
      q.options = Array.isArray(req.body?.options) ? req.body.options : [];
      q.correctOptionIds = Array.isArray(req.body?.correctOptionIds) ? req.body.correctOptionIds : [];
    } else if (type === 'true_false') {
      q.correctBoolean = Boolean(req.body?.correctBoolean);
    } else if (type === 'table_matching') {
      q.partialCredit = req.body?.partialCredit !== false;
      q.choices = Array.isArray(req.body?.choices) ? req.body.choices : [];
      q.rows = Array.isArray(req.body?.rows) ? req.body.rows : [];
    } else if (type === 'text') {
      q.correctText = String(req.body?.correctText || '').trim();
      const alt = Array.isArray(req.body?.acceptedAnswers)
        ? req.body.acceptedAnswers.map((a: unknown) => String(a ?? '').trim()).filter(Boolean)
        : [];
      q.acceptedAnswers = alt.length > 0 ? alt : undefined;
      q.textPlaceholder = req.body?.textPlaceholder ? String(req.body.textPlaceholder).trim() : undefined;
    }

    db.questions.push(q);
    appendAuditLog(db, {
      actorId: req.compUser!.id,
      actorName: req.compUser!.fullName,
      actorRole: 'admin',
      action: 'إضافة سؤال',
      entityType: 'question',
      entityId: q.id,
      entityTitle: q.text.slice(0, 60) || 'سؤال جديد',
      details: `في المسابقة: ${comp.title}`,
    });
    saveCompetitionsDb(db);
    res.status(201).json({ ok: true, question: q });
  });

  admin.put('/questions/:id', (req: AuthedRequest, res) => {
    const db = loadCompetitionsDb();
    const q = db.questions.find((item) => item.id === req.params.id);
    if (!q) {
      res.status(404).json({ ok: false, error: 'السؤال غير موجود.' });
      return;
    }
    const comp = db.competitions.find((c) => c.id === q.competitionId);
    const affectedAttempts = db.attempts.filter(
      (a) => a.competitionId === q.competitionId && a.source === 'website' && a.status !== 'in_progress'
    );

    const nextImageUrl =
      req.body?.imageUrl !== undefined ? String(req.body.imageUrl).trim() || undefined : q.imageUrl;
    const nextPartial: Partial<CompetitionQuestion> = {
      text: req.body?.text !== undefined ? String(req.body.text).trim() : q.text,
      points: req.body?.points !== undefined ? Math.max(0.5, Number(req.body.points) || 1) : q.points,
      explanation: req.body?.explanation !== undefined ? String(req.body.explanation).trim() || undefined : q.explanation,
      imageUrl: nextImageUrl,
      imageWidthPercent: nextImageUrl
        ? req.body?.imageWidthPercent !== undefined
          ? clampQuestionImageWidth(req.body.imageWidthPercent)
          : clampQuestionImageWidth(q.imageWidthPercent)
        : undefined,
      imageMaxHeightPx: nextImageUrl
        ? req.body?.imageMaxHeightPx !== undefined
          ? clampQuestionImageMaxHeight(req.body.imageMaxHeightPx)
          : clampQuestionImageMaxHeight(q.imageMaxHeightPx)
        : undefined,
      imageFit: nextImageUrl
        ? req.body?.imageFit !== undefined
          ? normalizeQuestionImageFit(req.body.imageFit)
          : normalizeQuestionImageFit(q.imageFit)
        : undefined,
      allowMultiple: req.body?.allowMultiple !== undefined ? Boolean(req.body.allowMultiple) : q.allowMultiple,
      options: req.body?.options !== undefined ? req.body.options : q.options,
      correctOptionIds: req.body?.correctOptionIds !== undefined ? req.body.correctOptionIds : q.correctOptionIds,
      correctBoolean: req.body?.correctBoolean !== undefined ? Boolean(req.body.correctBoolean) : q.correctBoolean,
      choices: req.body?.choices !== undefined ? req.body.choices : q.choices,
      rows: req.body?.rows !== undefined ? req.body.rows : q.rows,
      partialCredit: req.body?.partialCredit !== undefined ? Boolean(req.body.partialCredit) : q.partialCredit,
      correctText: req.body?.correctText !== undefined ? String(req.body.correctText ?? '').trim() : q.correctText,
      acceptedAnswers:
        req.body?.acceptedAnswers !== undefined
          ? Array.isArray(req.body.acceptedAnswers)
            ? req.body.acceptedAnswers.map((a: unknown) => String(a ?? '').trim()).filter(Boolean)
            : []
          : q.acceptedAnswers,
      textPlaceholder:
        req.body?.textPlaceholder !== undefined
          ? String(req.body.textPlaceholder ?? '').trim() || undefined
          : q.textPlaceholder,
    };

    const answerChanged = hasCorrectAnswerChanged(q, nextPartial);
    const confirmed = req.body?.confirmPublishedEdit === true;
    if (affectedAttempts.length > 0 && !confirmed) {
      res.status(409).json({
        ok: false,
        requiresConfirmation: true,
        answerChanged,
        affectedAttemptsCount: affectedAttempts.length,
        error: `توجد ${affectedAttempts.length} محاولة مسجلة لهذه المسابقة. يرجى تأكيد التعديل واختيار طريقة التعامل مع النتائج السابقة.`,
      });
      return;
    }

    Object.assign(q, nextPartial, { updatedAt: new Date().toISOString() });

    let recalculatedCount = 0;
    const shouldRecalculate = req.body?.recalculateAttempts === true;
    if (affectedAttempts.length > 0 && shouldRecalculate) {
      const currentQs = db.questions.filter((item) => item.competitionId === q.competitionId);
      const nowIso = new Date().toISOString();
      db.attempts = db.attempts.map((att) => {
        if (att.competitionId === q.competitionId && att.source === 'website' && att.status !== 'in_progress') {
          recalculatedCount += 1;
          return recalculateAttemptAgainstQuestions(att, currentQs, nowIso);
        }
        return att;
      });
    }

    appendAuditLog(db, {
      actorId: req.compUser!.id,
      actorName: req.compUser!.fullName,
      actorRole: 'admin',
      action: shouldRecalculate && recalculatedCount > 0 ? 'تعديل سؤال وإعادة حساب النتائج' : 'تعديل سؤال',
      entityType: 'question',
      entityId: q.id,
      entityTitle: q.text.slice(0, 60) || 'سؤال',
      details:
        affectedAttempts.length > 0
          ? shouldRecalculate
            ? `في «${comp?.title || ''}» — أُعيد حساب ${recalculatedCount} محاولة.`
            : `في «${comp?.title || ''}» — تُركت النتائج السابقة كما هي (مع حفظ النسخة السابقة).`
          : `في «${comp?.title || ''}».`,
    });

    saveCompetitionsDb(db);
    res.json({ ok: true, question: q, recalculatedCount });
  });

  admin.delete('/questions/:id', (req: AuthedRequest, res) => {
    const db = loadCompetitionsDb();
    const idx = db.questions.findIndex((item) => item.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ ok: false, error: 'السؤال غير موجود.' });
      return;
    }
    const q = db.questions[idx];
    const comp = db.competitions.find((c) => c.id === q.competitionId);
    const affectedAttempts = db.attempts.filter(
      (a) => a.competitionId === q.competitionId && a.source === 'website' && a.status !== 'in_progress'
    );
    const confirmed = req.query.confirm === 'true' || req.body?.confirm === true;
    if (affectedAttempts.length > 0 && !confirmed) {
      res.status(409).json({
        ok: false,
        requiresConfirmation: true,
        affectedAttemptsCount: affectedAttempts.length,
        error: `توجد ${affectedAttempts.length} محاولة مسجلة لهذه المسابقة. هل تريد حذف السؤال نهائياً؟`,
      });
      return;
    }

    db.questions.splice(idx, 1);
    markDbDeleted(db, q.id, q.updatedAt, q.createdAt);
    const siblings = db.questions
      .filter((item) => item.competitionId === q.competitionId)
      .sort((a, b) => a.sortOrder - b.sortOrder);
    siblings.forEach((s, i) => {
      s.sortOrder = i + 1;
    });

    let recalculatedCount = 0;
    const shouldRecalculate = req.query.recalculate === 'true' || req.body?.recalculateAttempts === true;
    if (affectedAttempts.length > 0 && shouldRecalculate) {
      const nowIso = new Date().toISOString();
      db.attempts = db.attempts.map((att) => {
        if (att.competitionId === q.competitionId && att.source === 'website' && att.status !== 'in_progress') {
          recalculatedCount += 1;
          return recalculateAttemptAgainstQuestions(att, siblings, nowIso);
        }
        return att;
      });
    }

    appendAuditLog(db, {
      actorId: req.compUser!.id,
      actorName: req.compUser!.fullName,
      actorRole: 'admin',
      action: 'حذف سؤال',
      entityType: 'question',
      entityId: q.id,
      entityTitle: q.text.slice(0, 60) || 'سؤال محذوف',
      details: `في «${comp?.title || ''}»${recalculatedCount > 0 ? ` — أُعيد حساب ${recalculatedCount} محاولة.` : '.'}`,
    });
    saveCompetitionsDb(db);
    res.json({ ok: true, recalculatedCount });
  });

  admin.post('/questions/:id/duplicate', (req: AuthedRequest, res) => {
    const db = loadCompetitionsDb();
    const orig = db.questions.find((item) => item.id === req.params.id);
    if (!orig) {
      res.status(404).json({ ok: false, error: 'السؤال غير موجود.' });
      return;
    }
    const siblings = db.questions.filter((item) => item.competitionId === orig.competitionId);
    const now = new Date().toISOString();
    const copy: CompetitionQuestion = {
      ...JSON.parse(JSON.stringify(orig)),
      id: createEntityId('q'),
      text: `${orig.text} (نسخة)`,
      sortOrder: siblings.length + 1,
      createdAt: now,
      updatedAt: now,
    };
    db.questions.push(copy);
    appendAuditLog(db, {
      actorId: req.compUser!.id,
      actorName: req.compUser!.fullName,
      actorRole: 'admin',
      action: 'نسخ سؤال',
      entityType: 'question',
      entityId: copy.id,
      entityTitle: copy.text.slice(0, 60),
      details: 'تم تكرار السؤال داخل نفس المسابقة.',
    });
    saveCompetitionsDb(db);
    res.status(201).json({ ok: true, question: copy });
  });

  admin.post('/competitions/:id/questions/reorder', (req: AuthedRequest, res) => {
    const orderedIds = Array.isArray(req.body?.orderedIds) ? (req.body.orderedIds as string[]) : [];
    const db = loadCompetitionsDb();
    const compQs = db.questions.filter((q) => q.competitionId === req.params.id);
    const orderMap = new Map(orderedIds.map((id, idx) => [id, idx + 1]));
    for (const q of compQs) {
      const nextOrd = orderMap.get(q.id);
      if (nextOrd !== undefined) {
        q.sortOrder = nextOrd;
      }
    }
    saveCompetitionsDb(db);
    res.json({
      ok: true,
      questions: compQs.sort((a, b) => a.sortOrder - b.sortOrder),
    });
  });

  // ---- ATTEMPTS / ARCHIVE ----
  admin.get('/attempts', (req, res) => {
    const db = loadCompetitionsDb();
    const q = String(req.query.search || '').trim().toLowerCase();
    const seriesId = String(req.query.seriesId || '').trim();
    const competitionId = String(req.query.competitionId || '').trim();
    const dateFrom = String(req.query.dateFrom || '').trim();
    const dateTo = String(req.query.dateTo || '').trim();
    const minStars = Number(req.query.minStars || 0);
    const minPct = Number(req.query.minPercentage || 0);
    const sortBy = String(req.query.sort || 'newest');

    let list = db.attempts
      .filter((a) => a.status !== 'in_progress')
      .map(hydrateAttemptStarFields);

    if (seriesId) list = list.filter((a) => a.seriesId === seriesId);
    if (competitionId) list = list.filter((a) => a.competitionId === competitionId);
    if (q) {
      const qDigits = normalizeDigits(q).replace(/\D/g, '');
      list = list.filter(
        (a) =>
          a.userFullName.toLowerCase().includes(q) ||
          a.userPhone.toLowerCase().includes(q) ||
          (qDigits && a.userPhone.replace(/\D/g, '').includes(qDigits))
      );
    }
    if (dateFrom) {
      list = list.filter((a) => (a.submittedAt || a.startedAt).slice(0, 10) >= dateFrom);
    }
    if (dateTo) {
      list = list.filter((a) => (a.submittedAt || a.startedAt).slice(0, 10) <= dateTo);
    }
    if (minStars >= 1 && minStars <= 5) {
      list = list.filter((a) => (a.stars || 1) >= minStars);
    }
    if (minPct > 0) {
      list = list.filter((a) => (a.exactPercentage ?? a.percentage) >= minPct);
    }

    if (sortBy === 'highest') {
      list.sort((a, b) => {
        const diff = (b.exactPercentage ?? b.percentage) - (a.exactPercentage ?? a.percentage);
        if (Math.abs(diff) > 1e-6) return diff;
        return new Date(b.submittedAt || b.startedAt).getTime() - new Date(a.submittedAt || a.startedAt).getTime();
      });
    } else {
      list.sort(
        (a, b) => new Date(b.submittedAt || b.startedAt).getTime() - new Date(a.submittedAt || a.startedAt).getTime()
      );
    }

    res.json({ ok: true, attempts: list });
  });

  admin.delete('/attempts/:id', (req: AuthedRequest, res) => {
    const db = loadCompetitionsDb();
    const idx = db.attempts.findIndex((a) => a.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ ok: false, error: 'المحاولة غير موجودة.' });
      return;
    }
    const [removed] = db.attempts.splice(idx, 1);
    markDbDeleted(db, removed.id, removed.submittedAt, removed.lastSavedAt, removed.startedAt);
    const reason = String(req.body?.reason || req.query.reason || 'حذف إداري / سماح بإعادة الحل').trim();
    appendAuditLog(db, {
      actorId: req.compUser!.id,
      actorName: req.compUser!.fullName,
      actorRole: 'admin',
      action: 'حذف محاولة / السماح بإعادة الحل',
      entityType: 'attempt',
      entityId: removed.id,
      entityTitle: `${removed.userFullName} — ${removed.competitionTitle}`,
      details: `النتيجة السابقة: ${removed.score}/${removed.totalPoints} (${removed.percentage}%). السبب: ${reason}`,
    });
    saveCompetitionsDb(db);
    res.json({ ok: true });
  });

  admin.post('/attempts/:id/unlock', (req: AuthedRequest, res) => {
    const db = loadCompetitionsDb();
    const target = db.attempts.find((a) => a.id === req.params.id);
    if (!target) {
      res.status(404).json({ ok: false, error: 'المحاولة غير موجودة.' });
      return;
    }
    target.antiCheatLocked = false;
    target.antiCheatLockedAt = null;
    target.antiCheatLockReason = undefined;
    target.status = 'in_progress';
    target.submittedAt = null;
    target.lastSavedAt = new Date().toISOString();
    appendAuditLog(db, {
      actorId: req.compUser!.id,
      actorName: req.compUser!.fullName,
      actorRole: 'admin',
      action: 'فك قفل منع الغش',
      entityType: 'attempt',
      entityId: target.id,
      entityTitle: `${target.userFullName} — ${target.competitionTitle}`,
      details: String(req.body?.reason || 'إعادة فتح المسابقة للمشارك بعد مراجعة المسؤول').trim(),
    });
    saveCompetitionsDb(db);
    res.json({ ok: true, attempt: target });
  });

  // ---- USERS & ADMINS ----
  admin.get('/users', async (req, res) => {
    await ensureSheetsPullFresh(1500).catch(() => {});
    const db = loadCompetitionsDb();
    const primaryAdminId = getPrimaryAdminId(db.users);
    const rawSearch = String(req.query.search || '').trim();
    const searchNorm = normalizeCompetitionName(rawSearch);
    const searchDigits = normalizeDigits(rawSearch).replace(/\D/g, '');

    let users = db.users.map((u) => {
      const attCount = db.attempts.filter((a) => a.userId === u.id && a.status !== 'in_progress').length;
      const pub = toPublicUser(u, attCount);
      pub.isPrimaryAdmin = u.id === primaryAdminId;
      return pub;
    });

    if (rawSearch) {
      users = users.filter(
        (u) =>
          (searchNorm && normalizeCompetitionName(u.fullName).includes(searchNorm)) ||
          u.rawPhone.toLowerCase().includes(rawSearch.toLowerCase()) ||
          (searchDigits && u.phone.includes(searchDigits))
      );
    }

    users.sort((a, b) => {
      if (a.isPrimaryAdmin !== b.isPrimaryAdmin) return a.isPrimaryAdmin ? -1 : 1;
      if (a.role !== b.role) return a.role === 'admin' ? -1 : 1;
      return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    });
    res.json({ ok: true, users });
  });

  admin.post('/users', (req: AuthedRequest, res) => {
    const role: 'admin' | 'participant' = req.body?.role === 'admin' ? 'admin' : 'participant';
    const rawFullName = String(req.body?.fullName || '');
    const nameCheck =
      role === 'admin'
        ? validateCompetitionAdminName(rawFullName)
        : validateTripartiteCompetitionName(rawFullName);
    if (!nameCheck.ok) {
      res.status(400).json({ ok: false, error: nameCheck.error });
      return;
    }
    const rawPhoneInput = String(req.body?.phone || '').trim();
    const password = String(req.body?.password || '');
    const confirmPassword = String(req.body?.confirmPassword ?? password);
    const minLen = role === 'admin' ? 8 : 6;

    if (password.length < minLen) {
      res.status(400).json({
        ok: false,
        error:
          role === 'admin'
            ? 'كلمة مرور الأدمن يجب ألا تقل عن 8 أحرف.'
            : 'كلمة مرور المشارك يجب ألا تقل عن 6 أحرف.',
      });
      return;
    }
    if (password !== confirmPassword) {
      res.status(400).json({ ok: false, error: 'كلمة المرور وتأكيد كلمة المرور غير متطابقتين.' });
      return;
    }

    const db = loadCompetitionsDb();
    if (role === 'admin' && !isActorPrimaryAdmin(req.compUser!, db.users)) {
      res.status(403).json({
        ok: false,
        error: 'إضافة حساب أدمن إضافي متاحة فقط من داخل حساب الأدمن الرئيسي (جرجس سمير).',
      });
      return;
    }
    let canonicalPhone = '';
    let displayPhone = '';
    if (rawPhoneInput) {
      const phoneCheck = normalizeAndValidateCompetitionPhone(rawPhoneInput);
      if (!phoneCheck.ok) {
        res.status(400).json({ ok: false, error: phoneCheck.error });
        return;
      }
      canonicalPhone = phoneCheck.canonical;
      displayPhone = phoneCheck.display;
      const phoneTaken = db.users.find(
        (u) => !u.isImportedPlaceholder && u.phone === canonicalPhone
      );
      if (phoneTaken) {
        res.status(409).json({ ok: false, error: 'رقم التليفون مستخدم بالفعل بحساب آخر.' });
        return;
      }
    } else {
      canonicalPhone = `nophone-${createEntityId('ph')}`;
      displayPhone = '';
    }

    const duplicateName = db.users.find(
      (u) => !u.isImportedPlaceholder && normalizeCompetitionName(u.fullName) === nameCheck.normalized
    );
    if (duplicateName) {
      res.status(409).json({
        ok: false,
        error:
          role === 'admin'
            ? 'هذا الاسم مستخدم بالفعل بحساب آخر. يرجى اختيار اسم مميز.'
            : 'هذا الاسم الثلاثي مستخدم بالفعل بحساب آخر. يرجى كتابة اسم رباعي مميز.',
      });
      return;
    }

    const now = new Date().toISOString();
    const newUser: CompetitionUser = {
      id: createEntityId(role === 'admin' ? 'usr-adm' : 'usr'),
      fullName: nameCheck.clean,
      phone: canonicalPhone,
      rawPhone: displayPhone,
      passwordHash: hashPassword(password),
      role,
      isPrimaryAdmin: false,
      isActive: true,
      isImportedPlaceholder: false,
      createdAt: now,
      updatedAt: now,
    };
    db.users.push(newUser);
    appendAuditLog(db, {
      actorId: req.compUser!.id,
      actorName: req.compUser!.fullName,
      actorRole: 'admin',
      action: role === 'admin' ? 'إضافة حساب أدمن إضافي' : 'إضافة حساب مشارك جديد',
      entityType: 'user',
      entityId: newUser.id,
      entityTitle: newUser.fullName,
      details:
        role === 'admin'
          ? 'تم إنشاء حساب أدمن إضافي غير الأدمن الرئيسي بصلاحية إدارة لوحة المسابقات.'
          : 'تم إنشاء حساب مشارك جديد بواسطة الأدمن.',
    });
    saveCompetitionsDb(db);
    res.status(201).json({ ok: true, user: toPublicUser(newUser, 0) });
  });

  admin.patch('/users/:id', (req: AuthedRequest, res) => {
    const db = loadCompetitionsDb();
    if (!isActorPrimaryAdmin(req.compUser!, db.users)) {
      res.status(403).json({
        ok: false,
        error: 'تعديل بيانات المشاركين والأدمن متاح فقط للأدمن الرئيسي (جرجس سمير).',
      });
      return;
    }
    const primaryAdminId = getPrimaryAdminId(db.users);
    const user = db.users.find((u) => u.id === req.params.id);
    if (!user) {
      res.status(404).json({ ok: false, error: 'الحساب غير موجود.' });
      return;
    }
    const targetIsPrimary = primaryAdminId !== null && user.id === primaryAdminId;

    // Role validation (cannot demote primary admin)
    let nextRole: 'admin' | 'participant' = user.role;
    if (req.body?.role !== undefined) {
      if (!['admin', 'participant'].includes(String(req.body.role))) {
        res.status(400).json({ ok: false, error: 'نوع الصلاحية غير صالح.' });
        return;
      }
      if (targetIsPrimary && req.body.role !== 'admin') {
        res.status(403).json({ ok: false, error: 'لا يمكن تغيير صلاحية الأدمن الرئيسي.' });
        return;
      }
      if (user.id === req.compUser!.id && req.body.role !== user.role) {
        res.status(400).json({ ok: false, error: 'لا يمكنك تعديل صلاحية حسابك الحالي.' });
        return;
      }
      nextRole = req.body.role;
    }

    // Active status validation (cannot deactivate primary admin or self)
    let nextActive = user.isActive;
    if (req.body?.isActive !== undefined) {
      if (targetIsPrimary && !req.body.isActive) {
        res.status(403).json({ ok: false, error: 'لا يمكن إيقاف حساب الأدمن الرئيسي.' });
        return;
      }
      if (user.id === req.compUser!.id && !req.body.isActive) {
        res.status(400).json({ ok: false, error: 'لا يمكنك إيقاف حسابك الحالي.' });
        return;
      }
      nextActive = Boolean(req.body.isActive);
    }

    // Full name validation
    const rawFullName = req.body?.fullName !== undefined ? String(req.body.fullName) : user.fullName;
    const cleanInputName = rawFullName.replace(/\s+/g, ' ').trim();
    const isNameChanged = normalizeCompetitionName(cleanInputName) !== normalizeCompetitionName(user.fullName);
    let finalFullName = user.fullName;
    if (isNameChanged || !user.fullName) {
      const nameCheck =
        nextRole === 'admin'
          ? validateCompetitionAdminName(rawFullName)
          : validateTripartiteCompetitionName(rawFullName);
      if (!nameCheck.ok) {
        res.status(400).json({ ok: false, error: nameCheck.error });
        return;
      }
      const dupName = db.users.find(
        (u) =>
          u.id !== user.id &&
          !u.isImportedPlaceholder &&
          normalizeCompetitionName(u.fullName) === nameCheck.normalized
      );
      if (dupName && !targetIsPrimary) {
        res.status(409).json({ ok: false, error: 'هذا الاسم مستخدم بالفعل بحساب آخر.' });
        return;
      }
      finalFullName = nameCheck.clean;
    }

    // Phone validation (optional; keep existing untouched legacy format if unchanged)
    let finalPhone = user.phone;
    let finalRawPhone = user.rawPhone;
    const oldRawPhone = user.rawPhone;
    if (req.body?.phone !== undefined) {
      const rawPhoneInput = String(req.body.phone || '').trim();
      if (rawPhoneInput !== String(user.rawPhone || '').trim()) {
        if (targetIsPrimary && rawPhoneInput.length > 0) {
          res.status(400).json({
            ok: false,
            error: 'الحساب الرئيسي (جرجس سمير) يجب أن يبقى بدون رقم تليفون لتمييزه عن باقي الحسابات.',
          });
          return;
        }
        if (!rawPhoneInput) {
          finalRawPhone = '';
          finalPhone = targetIsPrimary ? 'admin-primary-gerges' : `nophone-${createEntityId('ph')}`;
        } else {
          const phoneCheck = normalizeAndValidateCompetitionPhone(rawPhoneInput);
          if (!phoneCheck.ok) {
            res.status(400).json({ ok: false, error: phoneCheck.error });
            return;
          }
          const phoneTaken = db.users.find(
            (u) => u.id !== user.id && !u.isImportedPlaceholder && u.phone === phoneCheck.canonical
          );
          if (phoneTaken) {
            res.status(409).json({ ok: false, error: 'رقم التليفون مستخدم بالفعل بحساب آخر.' });
            return;
          }
          finalPhone = phoneCheck.canonical;
          finalRawPhone = phoneCheck.display;
        }
      }
    }

    // Optional password change
    const newPassword = req.body?.newPassword !== undefined ? String(req.body.newPassword) : '';
    let passwordChanged = false;
    if (newPassword) {
      const minLen = nextRole === 'admin' ? 8 : 6;
      if (newPassword.length < minLen) {
        res.status(400).json({
          ok: false,
          error:
            nextRole === 'admin'
              ? 'كلمة مرور الأدمن يجب أن تكون 8 أحرف على الأقل.'
              : 'كلمة مرور المشارك يجب أن تكون 6 أحرف على الأقل.',
        });
        return;
      }
      user.passwordHash = hashPassword(newPassword);
      user.isImportedPlaceholder = false;
      passwordChanged = true;
    }

    const roleChanged = user.role !== nextRole;
    const activeChanged = user.isActive !== nextActive;
    const nameChangedReal = user.fullName !== finalFullName;
    const phoneChangedReal = user.rawPhone !== finalRawPhone || user.phone !== finalPhone;

    user.fullName = finalFullName;
    user.phone = finalPhone;
    user.rawPhone = finalRawPhone;
    user.role = nextRole;
    user.isActive = nextActive;
    user.isPrimaryAdmin = targetIsPrimary;
    user.updatedAt = nextMonotonicIso(user.updatedAt, user.createdAt, db.updatedAt);

    // Cascade updated name & phone to attempts and support tickets so the whole site stays consistent
    if (nameChangedReal || phoneChangedReal) {
      for (const att of db.attempts) {
        if (att.userId === user.id) {
          att.userFullName = finalFullName;
          att.userPhone = finalRawPhone || finalPhone;
          att.lastSavedAt = user.updatedAt;
        }
      }
      for (const tkt of db.supportTickets) {
        if (
          (oldRawPhone && tkt.phone === oldRawPhone) ||
          (tkt.userId && tkt.userId === user.id)
        ) {
          tkt.fullName = finalFullName;
          if (finalRawPhone) tkt.phone = finalRawPhone;
          tkt.updatedAt = user.updatedAt;
        }
      }
    }

    if (roleChanged || activeChanged || passwordChanged) {
      if (user.id !== req.compUser!.id) {
        revokeAllUserSessions(user.id);
      }
    }

    appendAuditLog(db, {
      actorId: req.compUser!.id,
      actorName: req.compUser!.fullName,
      actorRole: 'admin',
      action: 'تعديل بيانات حساب',
      entityType: 'user',
      entityId: user.id,
      entityTitle: user.fullName,
      details: `${finalRawPhone ? `الهاتف: ${finalRawPhone} · ` : ''}الصلاحية: ${nextRole === 'admin' ? (targetIsPrimary ? 'أدمن رئيسي' : 'أدمن إضافي') : 'مشارك'} · الحالة: ${nextActive ? 'نشط' : 'موقوف'}${passwordChanged ? ' · تم تغيير كلمة المرور' : ''}`,
    });

    saveCompetitionsDb(db);
    const attCount = db.attempts.filter((a) => a.userId === user.id && a.status !== 'in_progress').length;
    const pub = toPublicUser(user, attCount);
    pub.isPrimaryAdmin = targetIsPrimary;
    res.json({ ok: true, user: pub });
  });

  admin.patch('/users/:id/role', (req: AuthedRequest, res) => {
    const targetRole: 'admin' | 'participant' =
      req.body?.role === 'admin' ? 'admin' : req.body?.role === 'participant' ? 'participant' : ('' as 'participant');
    if (!['admin', 'participant'].includes(String(req.body?.role || ''))) {
      res.status(400).json({ ok: false, error: 'نوع الصلاحية غير صالح.' });
      return;
    }
    const db = loadCompetitionsDb();
    if (!isActorPrimaryAdmin(req.compUser!, db.users)) {
      res.status(403).json({
        ok: false,
        error: 'تعديل صلاحيات الأدمن متاح فقط من داخل حساب الأدمن الرئيسي (جرجس سمير).',
      });
      return;
    }
    const primaryAdminId = getPrimaryAdminId(db.users);
    const user = db.users.find((u) => u.id === req.params.id);
    if (!user) {
      res.status(404).json({ ok: false, error: 'المستخدم غير موجود.' });
      return;
    }
    if (user.id === req.compUser!.id) {
      res.status(400).json({ ok: false, error: 'لا يمكنك تعديل صلاحية حسابك الحالي.' });
      return;
    }
    if (user.id === primaryAdminId && targetRole !== 'admin') {
      res.status(403).json({ ok: false, error: 'لا يمكن إلغاء صلاحية الأدمن الرئيسي.' });
      return;
    }
    if (user.isImportedPlaceholder && targetRole === 'admin') {
      res.status(400).json({
        ok: false,
        error: 'لا يمكن ترقية حساب مستورد لم يفعّل كلمة مروره بعد.',
      });
      return;
    }
    if (user.role === 'admin' && targetRole === 'participant') {
      const activeAdmins = db.users.filter((u) => u.role === 'admin' && u.isActive);
      if (activeAdmins.length <= 1) {
        res.status(400).json({ ok: false, error: 'يجب الإبقاء على حساب أدمن نشط واحد على الأقل.' });
        return;
      }
    }

    user.role = targetRole;
    if (targetRole === 'admin' && user.id !== primaryAdminId) {
      user.isPrimaryAdmin = false;
    }
    user.updatedAt = nextMonotonicIso(user.updatedAt, user.createdAt, db.updatedAt);
    revokeAllUserSessions(user.id);
    appendAuditLog(db, {
      actorId: req.compUser!.id,
      actorName: req.compUser!.fullName,
      actorRole: 'admin',
      action: targetRole === 'admin' ? 'ترقية مشارك إلى أدمن إضافي' : 'إلغاء صلاحية الأدمن الإضافي',
      entityType: 'user',
      entityId: user.id,
      entityTitle: user.fullName,
      details: `الصلاحية الجديدة: ${targetRole === 'admin' ? 'أدمن إضافي' : 'مشارك'}`,
    });
    saveCompetitionsDb(db);
    const pub = toPublicUser(user);
    pub.isPrimaryAdmin = user.id === primaryAdminId;
    res.json({ ok: true, user: pub });
  });

  admin.post('/users/:id/reset-password', (req: AuthedRequest, res) => {
    const newPassword = String(req.body?.newPassword || '');
    const db = loadCompetitionsDb();
    const primaryAdminId = getPrimaryAdminId(db.users);
    const user = db.users.find((u) => u.id === req.params.id);
    if (!user) {
      res.status(404).json({ ok: false, error: 'المستخدم غير موجود.' });
      return;
    }
    const targetIsPrimary = primaryAdminId !== null && user.id === primaryAdminId;
    if (
      user.id !== req.compUser!.id &&
      (targetIsPrimary || user.role === 'admin') &&
      !isActorPrimaryAdmin(req.compUser!, db.users)
    ) {
      res.status(403).json({
        ok: false,
        error: 'إعادة تعيين كلمة مرور الأدمن الرئيسي أو أي أدمن آخر متاحة للأدمن الرئيسي (جرجس سمير) فقط.',
      });
      return;
    }
    const minLen = user.role === 'admin' ? 8 : 6;
    if (newPassword.length < minLen) {
      res.status(400).json({
        ok: false,
        error:
          user.role === 'admin'
            ? 'كلمة مرور الأدمن الجديدة يجب أن تكون 8 أحرف على الأقل.'
            : 'كلمة المرور الجديدة يجب أن تكون 6 أحرف على الأقل.',
      });
      return;
    }
    user.passwordHash = hashPassword(newPassword);
    user.isImportedPlaceholder = false;
    user.updatedAt = nextMonotonicIso(user.updatedAt, user.createdAt, db.updatedAt);
    revokeAllUserSessions(user.id);
    appendAuditLog(db, {
      actorId: req.compUser!.id,
      actorName: req.compUser!.fullName,
      actorRole: 'admin',
      action: 'إعادة تعيين كلمة مرور حساب',
      entityType: 'user',
      entityId: user.id,
      entityTitle: user.fullName,
      details: `${user.rawPhone ? `رقم الهاتف: ${user.rawPhone} — ` : ''}تم إنهاء الجلسات السابقة.`,
    });
    saveCompetitionsDb(db);
    res.json({ ok: true });
  });

  admin.patch('/users/:id/toggle-active', (req: AuthedRequest, res) => {
    const db = loadCompetitionsDb();
    const primaryAdminId = getPrimaryAdminId(db.users);
    const user = db.users.find((u) => u.id === req.params.id);
    if (!user) {
      res.status(404).json({ ok: false, error: 'المستخدم غير موجود.' });
      return;
    }
    if (user.id === req.compUser!.id) {
      res.status(400).json({ ok: false, error: 'لا يمكنك تعطيل حساب المسؤول الخاص بك.' });
      return;
    }
    if (primaryAdminId !== null && user.id === primaryAdminId) {
      res.status(403).json({ ok: false, error: 'لا يمكن تعطيل حساب الأدمن الرئيسي.' });
      return;
    }
    if (user.role === 'admin' && !isActorPrimaryAdmin(req.compUser!, db.users)) {
      res.status(403).json({
        ok: false,
        error: 'تعطيل أو تفعيل حساب أدمن آخر متاح للأدمن الرئيسي (جرجس سمير) فقط.',
      });
      return;
    }
    user.isActive = !user.isActive;
    user.updatedAt = nextMonotonicIso(user.updatedAt, user.createdAt, db.updatedAt);
    if (!user.isActive) {
      revokeAllUserSessions(user.id);
    }
    appendAuditLog(db, {
      actorId: req.compUser!.id,
      actorName: req.compUser!.fullName,
      actorRole: 'admin',
      action: user.isActive ? 'تفعيل حساب' : 'تعطيل حساب',
      entityType: 'user',
      entityId: user.id,
      entityTitle: user.fullName,
      details: `الحالة الجديدة: ${user.isActive ? 'نشط' : 'معطّل'}`,
    });
    saveCompetitionsDb(db);
    const pub = toPublicUser(user);
    pub.isPrimaryAdmin = user.id === primaryAdminId;
    res.json({ ok: true, user: pub });
  });

  admin.delete('/users/:id', (req: AuthedRequest, res) => {
    const db = loadCompetitionsDb();
    const primaryAdminId = getPrimaryAdminId(db.users);
    const idx = db.users.findIndex((u) => u.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ ok: false, error: 'الحساب غير موجود.' });
      return;
    }
    const target = db.users[idx];
    if (target.id === req.compUser!.id) {
      res.status(400).json({ ok: false, error: 'لا يمكنك حذف حسابك الحالي.' });
      return;
    }
    if (primaryAdminId !== null && target.id === primaryAdminId) {
      res.status(403).json({ ok: false, error: 'لا يمكن حذف حساب الأدمن الرئيسي (جرجس سمير).' });
      return;
    }
    if (target.role === 'admin' && !isActorPrimaryAdmin(req.compUser!, db.users)) {
      res.status(403).json({
        ok: false,
        error: 'حذف حسابات الأدمن الأخرى متاح للأدمن الرئيسي (جرجس سمير) فقط.',
      });
      return;
    }

    db.users.splice(idx, 1);
    markDbDeleted(db, target.id, target.updatedAt, target.createdAt);
    revokeAllUserSessions(target.id);
    appendAuditLog(db, {
      actorId: req.compUser!.id,
      actorName: req.compUser!.fullName,
      actorRole: 'admin',
      action: target.role === 'admin' ? 'حذف حساب أدمن إضافي' : 'حذف حساب مشارك',
      entityType: 'user',
      entityId: target.id,
      entityTitle: target.fullName,
      details: `${target.rawPhone ? `رقم الهاتف: ${target.rawPhone} — ` : ''}تم حذف الحساب وإيقاف جميع جلساته.`,
    });
    saveCompetitionsDb(db);
    res.json({ ok: true });
  });

  // ---- SUPPORT TICKETS ----
  admin.get('/support', (_req, res) => {
    const db = loadCompetitionsDb();
    res.json({ ok: true, tickets: db.supportTickets });
  });

  admin.patch('/support/:id', (req: AuthedRequest, res) => {
    const db = loadCompetitionsDb();
    const ticket = db.supportTickets.find((t) => t.id === req.params.id);
    if (!ticket) {
      res.status(404).json({ ok: false, error: 'طلب الدعم غير موجود.' });
      return;
    }
    if (req.body?.status && ['new', 'in_progress', 'resolved'].includes(req.body.status)) {
      ticket.status = req.body.status as SupportTicketStatus;
    }
    if (req.body?.adminNote !== undefined) {
      ticket.adminNote = String(req.body.adminNote).trim();
    }
    ticket.updatedAt = new Date().toISOString();
    appendAuditLog(db, {
      actorId: req.compUser!.id,
      actorName: req.compUser!.fullName,
      actorRole: 'admin',
      action: 'تحديث طلب دعم',
      entityType: 'support',
      entityId: ticket.id,
      entityTitle: `${ticket.fullName} (${ticket.phone})`,
      details: `الحالة: ${ticket.status}`,
    });
    saveCompetitionsDb(db);
    res.json({ ok: true, ticket });
  });

  // ---- SETTINGS & AUDIT LOGS & BACKUP ----
  admin.get('/settings', (_req, res) => {
    const db = loadCompetitionsDb();
    res.json({ ok: true, settings: db.settings });
  });

  admin.put('/settings', (req: AuthedRequest, res) => {
    const db = loadCompetitionsDb();
    const waRaw = String(req.body?.supportWhatsAppNumber ?? '');
    const cleanedWa = waRaw.trim() ? sanitizeWhatsAppNumber(waRaw) : '';
    if (waRaw.trim() && !cleanedWa) {
      res.status(400).json({ ok: false, error: 'رقم واتساب غير صالح — أدخل الرقم برمز الدولة مثل 2010XXXXXXXX أو اتركه فارغاً لإخفائه.' });
      return;
    }
    db.settings.supportWhatsAppNumber = cleanedWa;
    if (req.body?.supportWelcomeText !== undefined) {
      db.settings.supportWelcomeText = String(req.body.supportWelcomeText).trim();
    }
    appendAuditLog(db, {
      actorId: req.compUser!.id,
      actorName: req.compUser!.fullName,
      actorRole: 'admin',
      action: 'تحديث إعدادات الدعم',
      entityType: 'settings',
      entityId: 'settings',
      entityTitle: 'إعدادات قسم المسابقات',
      details: cleanedWa ? `تم ضبط واتساب الدعم: +${cleanedWa}` : 'تم إخفاء زر واتساب (نموذج الدعم الداخلي فقط).',
    });
    saveCompetitionsDb(db);
    res.json({ ok: true, settings: db.settings });
  });

  admin.get('/audit-logs', (_req, res) => {
    const db = loadCompetitionsDb();
    res.json({ ok: true, logs: db.auditLogs });
  });

  admin.get('/backup', (req: AuthedRequest, res) => {
    const db = loadCompetitionsDb();
    const safeBackup = {
      ...db,
      users: db.users.map((u) => toPublicUser(u)),
    };
    appendAuditLog(db, {
      actorId: req.compUser!.id,
      actorName: req.compUser!.fullName,
      actorRole: 'admin',
      action: 'تنزيل نسخة احتياطية',
      entityType: 'export',
      entityId: 'backup',
      entityTitle: 'نسخة احتياطية JSON',
      details: `تشمل ${db.series.length} سلسلة و${db.competitions.length} مسابقة و${db.attempts.length} محاولة.`,
    });
    saveCompetitionsDb(db);
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="st-augustinos-competitions-backup-${new Date().toISOString().slice(0, 10)}.json"`
    );
    res.send(JSON.stringify(safeBackup, null, 2));
  });

  // ---- EXCEL & CSV EXPORT (with Stars column & RTL view!) ----
  admin.get('/export/attempts', (req: AuthedRequest, res) => {
    const db = loadCompetitionsDb();
    const format = String(req.query.format || 'xlsx').toLowerCase();
    const seriesId = String(req.query.seriesId || '').trim();
    const competitionId = String(req.query.competitionId || '').trim();
    const dateFrom = String(req.query.dateFrom || '').trim();
    const dateTo = String(req.query.dateTo || '').trim();

    let attempts = db.attempts
      .filter((a) => a.status !== 'in_progress')
      .map(hydrateAttemptStarFields);

    let fileLabel = 'كل-المسابقات';
    if (competitionId) {
      attempts = attempts.filter((a) => a.competitionId === competitionId);
      const comp = db.competitions.find((c) => c.id === competitionId);
      if (comp) fileLabel = comp.slug || comp.title;
    } else if (seriesId) {
      attempts = attempts.filter((a) => a.seriesId === seriesId);
      const s = db.series.find((item) => item.id === seriesId);
      if (s) fileLabel = s.title;
    }
    if (dateFrom) attempts = attempts.filter((a) => (a.submittedAt || a.startedAt).slice(0, 10) >= dateFrom);
    if (dateTo) attempts = attempts.filter((a) => (a.submittedAt || a.startedAt).slice(0, 10) <= dateTo);

    attempts.sort(
      (a, b) => new Date(b.submittedAt || b.startedAt).getTime() - new Date(a.submittedAt || a.startedAt).getTime()
    );

    const rows = attempts.map((a) => {
      const exactPct = a.exactPercentage ?? computeExactPercentage(a.score, a.totalPoints);
      const stars = a.stars ?? computeStarRating(exactPct);
      const submittedStr = a.submittedAt
        ? new Date(a.submittedAt).toLocaleString('ar-EG', { timeZone: 'Africa/Cairo' })
        : '—';
      const gradedAnswers = Array.isArray(a.answers)
        ? a.answers.filter((item) => !item.importedLabel)
        : [];
      const totalQuestions =
        gradedAnswers.length > 0
          ? gradedAnswers.length
          : a.correctCount + a.wrongCount > 0
          ? a.correctCount + a.wrongCount
          : 0;
      return {
        'الاسم': cleanCsvCell(a.userFullName),
        'رقم التليفون': cleanCsvCell(a.userPhone),
        'السلسلة': cleanCsvCell(a.seriesTitle),
        'الجزء / المسابقة': cleanCsvCell(a.competitionTitle),
        'الدرجة': a.score,
        'الدرجة الكلية': a.totalPoints,
        'النسبة المئوية': `${Math.round(exactPct * 100) / 100}%`,
        'النجوم': stars,
        'إجمالي الأسئلة': totalQuestions,
        'عدد الإجابات الصحيحة': a.correctCount,
        'عدد الإجابات الخاطئة': a.wrongCount,
        'تاريخ ووقت الحل': submittedStr,
        'مدة الحل': formatDurationArabic(a.durationSeconds),
        'مصدر المحاولة': a.source === 'google_forms' ? 'Google Forms' : 'الموقع',
        'حالة منع الغش': formatAntiCheatStatusArabic(a),
        'عدد المخالفات': Array.isArray(a.antiCheatViolations) ? a.antiCheatViolations.length : 0,
        'درجة اشتباه AI %': Number(a.aiCheatRiskScore) || 0,
      };
    });

    const dateTag = new Date().toISOString().slice(0, 10);
    const safeLabel = fileLabel.replace(/[^\p{L}\p{N}_-]+/gu, '-').slice(0, 40) || 'results';

    appendAuditLog(db, {
      actorId: req.compUser!.id,
      actorName: req.compUser!.fullName,
      actorRole: 'admin',
      action: format === 'csv' ? 'تصدير نتائج CSV' : 'تصدير نتائج Excel',
      entityType: 'export',
      entityId: competitionId || seriesId || 'all',
      entityTitle: fileLabel,
      details: `عدد الصفوف: ${rows.length}`,
    });
    saveCompetitionsDb(db);

    const ws = XLSX.utils.json_to_sheet(rows.length > 0 ? rows : [{
      'الاسم': '',
      'رقم التليفون': '',
      'السلسلة': '',
      'الجزء / المسابقة': '',
      'الدرجة': '',
      'الدرجة الكلية': '',
      'النسبة المئوية': '',
      'النجوم': '',
      'إجمالي الأسئلة': '',
      'عدد الإجابات الصحيحة': '',
      'عدد الإجابات الخاطئة': '',
      'تاريخ ووقت الحل': '',
      'مدة الحل': '',
      'مصدر المحاولة': '',
      'حالة منع الغش': '',
      'عدد المخالفات': '',
      'درجة اشتباه AI %': '',
    }]);

    // Enable RTL view inside Excel worksheet
    ws['!views'] = [{ rightToLeft: true }];
    ws['!cols'] = [
      { wch: 24 },
      { wch: 18 },
      { wch: 20 },
      { wch: 28 },
      { wch: 10 },
      { wch: 14 },
      { wch: 16 },
      { wch: 10 },
      { wch: 20 },
      { wch: 20 },
      { wch: 24 },
      { wch: 14 },
      { wch: 16 },
      { wch: 20 },
      { wch: 14 },
      { wch: 16 },
    ];

    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'النتائج');

    const asciiSlug = safeLabel.replace(/[^A-Za-z0-9_-]+/g, '').slice(0, 40) || 'results';
    const utf8Name = encodeURIComponent(`competitions-${safeLabel}-${dateTag}.${format === 'csv' ? 'csv' : 'xlsx'}`);

    if (format === 'csv') {
      const csv = '\uFEFF' + XLSX.utils.sheet_to_csv(ws);
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="competitions-${asciiSlug}-${dateTag}.csv"; filename*=UTF-8''${utf8Name}`
      );
      res.send(csv);
      return;
    }

    const buffer = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    );
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="competitions-${asciiSlug}-${dateTag}.xlsx"; filename*=UTF-8''${utf8Name}`
    );
    res.send(buffer);
  });

  admin.get('/export/questions-template', (_req, res) => {
    const templateRows = [
      {
        'نوع السؤال': 'اختيار من متعدد',
        'نص السؤال': 'في أي مدينة وُلد الرب يسوع؟',
        'الاختيارات': 'الناصرة | بيت لحم | أريحا | كفر ناحوم',
        'الإجابة الصحيحة': 'بيت لحم',
        'الدرجة': 2,
        'الشرح': 'متى 2: 1',
      },
      {
        'نوع السؤال': 'صح أو خطأ',
        'نص السؤال': 'صام الرب يسوع أربعين نهاراً وأربعين ليلة.',
        'الاختيارات': 'صح | خطأ',
        'الإجابة الصحيحة': 'صح',
        'الدرجة': 1,
        'الشرح': 'متى 4: 2',
      },
      {
        'نوع السؤال': 'جدول / توصيل',
        'نص السؤال': 'صل التطويبة بوعدها المناسب:',
        'الاختيارات': 'ملكوت السماوات | يرثون الأرض',
        'الإجابة الصحيحة': 'المساكين بالروح=>ملكوت السماوات | الودعاء=>يرثون الأرض',
        'الدرجة': 2,
        'الشرح': 'متى 5',
      },
    ];
    const ws = XLSX.utils.json_to_sheet(templateRows);
    ws['!views'] = [{ rightToLeft: true }];
    ws['!cols'] = [
      { wch: 18 },
      { wch: 42 },
      { wch: 36 },
      { wch: 42 },
      { wch: 10 },
      { wch: 24 },
    ];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'قالب الأسئلة');
    const buffer = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    );
    res.setHeader('Content-Disposition', 'attachment; filename="questions-import-template.xlsx"');
    res.send(buffer);
  });

  // ---- IMPORTS (Questions Template + Google Forms Results) ----
  admin.get('/imports', (_req, res) => {
    const db = loadCompetitionsDb();
    res.json({ ok: true, imports: db.imports });
  });

  admin.post('/imports/questions', (req: AuthedRequest, res) => {
    const competitionId = String(req.body?.competitionId || '').trim();
    const fileName = String(req.body?.fileName || 'questions.xlsx').trim();
    const rows = Array.isArray(req.body?.rows) ? req.body.rows : [];

    const db = loadCompetitionsDb();
    const comp = db.competitions.find((c) => c.id === competitionId);
    if (!comp) {
      res.status(404).json({ ok: false, error: 'المسابقة المستهدفة غير موجودة.' });
      return;
    }

    const { parsed, errors } = parseQuestionsTemplateRows(rows);
    const existingCount = db.questions.filter((q) => q.competitionId === comp.id).length;
    const now = new Date().toISOString();

    parsed.forEach((p, idx) => {
      db.questions.push({
        ...p.question,
        id: createEntityId('q'),
        competitionId: comp.id,
        sortOrder: existingCount + idx + 1,
        createdAt: now,
        updatedAt: now,
      });
    });

    // Rule: never auto-publish imported questions!
    if (comp.status !== 'published' && comp.status !== 'archived') {
      comp.status = 'draft';
    }
    comp.updatedAt = now;

    const batch = {
      id: createEntityId('imp'),
      source: 'questions_template' as const,
      fileName,
      competitionId: comp.id,
      competitionTitle: comp.title,
      successCount: parsed.length,
      failedCount: errors.length,
      skippedCount: 0,
      importedByName: req.compUser!.fullName,
      createdAt: now,
      notes: 'تُحفظ الأسئلة في وضع المسودة للمراجعة قبل النشر.',
    };
    db.imports.unshift(batch);

    appendAuditLog(db, {
      actorId: req.compUser!.id,
      actorName: req.compUser!.fullName,
      actorRole: 'admin',
      action: 'استيراد أسئلة من قالب',
      entityType: 'import',
      entityId: batch.id,
      entityTitle: comp.title,
      details: `نجح: ${parsed.length}، أخطاء: ${errors.length} (الملف: ${fileName}).`,
    });
    saveCompetitionsDb(db);

    res.json({ ok: true, batch, successCount: parsed.length, errors });
  });

  admin.post('/imports/google-forms', (req: AuthedRequest, res) => {
    const db = loadCompetitionsDb();
    const fileName = String(req.body?.fileName || 'google-forms.csv').trim();
    const mode = String(req.body?.mode || 'existing'); // 'existing' | 'new_archived'
    const defaultTotalPoints = Math.max(1, Number(req.body?.defaultTotalPoints) || 100);
    const mappedRows = Array.isArray(req.body?.rows) ? req.body.rows : [];

    let comp: CompetitionPart | undefined;
    let seriesTitle = 'سلسلة عامة';

    if (mode === 'new_archived') {
      const seriesId = String(req.body?.seriesId || '').trim();
      const newTitle = String(req.body?.newCompetitionTitle || '').trim();
      if (!seriesId || !db.series.some((s) => s.id === seriesId)) {
        res.status(400).json({ ok: false, error: 'يرجى اختيار سلسلة مسابقات صالحة للمسابقة المؤرشفة.' });
        return;
      }
      if (!newTitle) {
        res.status(400).json({ ok: false, error: 'يرجى إدخال عنوان للمسابقة المؤرشفة الجديدة.' });
        return;
      }
      const now = new Date().toISOString();
      const existingInSeries = db.competitions.filter((c) => c.seriesId === seriesId);
      const nextPartNum = existingInSeries.length + 1;
      seriesTitle = db.series.find((s) => s.id === seriesId)?.title || 'سلسلة عامة';
      comp = {
        id: createEntityId('comp'),
        seriesId,
        title: newTitle,
        partNumber: nextPartNum,
        description: `نتائج مستوردة من Google Forms (${fileName})`,
        slug: ensureUniqueSlug(
          buildCompetitionSlug({
            seriesTitle,
            title: newTitle,
            partNumber: nextPartNum,
          }),
          db.competitions
        ),
        status: 'archived',
        maxAttempts: 1,
        showCorrectAnswersAfterSubmit: true,
        timerMinutes: null,
        publishedAt: null,
        createdAt: now,
        updatedAt: now,
        isImportedArchive: true,
      };
      db.competitions.push(comp);
    } else {
      const competitionId = String(req.body?.competitionId || '').trim();
      comp = db.competitions.find((c) => c.id === competitionId);
      if (!comp) {
        res.status(404).json({ ok: false, error: 'المسابقة المستهدفة غير موجودة.' });
        return;
      }
      seriesTitle = db.series.find((s) => s.id === comp!.seriesId)?.title || 'سلسلة عامة';
    }

    const batchId = createEntityId('imp');
    const now = new Date().toISOString();
    let successCount = 0;
    let skippedCount = 0;
    let failedCount = 0;
    const issues: string[] = [];

    const existingImportedPhones = new Set(
      db.attempts
        .filter((a) => a.competitionId === comp!.id && a.source === 'google_forms')
        .map((a) => a.userPhone.replace(/\D/g, ''))
    );
    const seenPhonesInBatch = new Set<string>();

    mappedRows.forEach((raw: Record<string, unknown>, idx: number) => {
      const rowNum = idx + 1;
      const fullName = String(raw.fullName || '').trim();
      const rawPhone = String(raw.phone || '').trim();
      const rawScore = String(raw.score || '').trim();
      const rawDate = String(raw.timestamp || '').trim();
      const responseDetails = Array.isArray(raw.answers) ? raw.answers : [];

      if (!fullName || !rawPhone) {
        failedCount += 1;
        issues.push(`صف ${rowNum}: بيانات ناقصة (الاسم أو رقم التليفون فارغ).`);
        return;
      }
      const phoneCheck = normalizeAndValidateCompetitionPhone(rawPhone);
      if (!phoneCheck.ok) {
        failedCount += 1;
        issues.push(`صف ${rowNum} (${fullName}): ${phoneCheck.error}`);
        return;
      }

      if (seenPhonesInBatch.has(phoneCheck.canonical) || existingImportedPhones.has(phoneCheck.canonical)) {
        skippedCount += 1;
        issues.push(`صف ${rowNum} (${fullName}): رقم مكرر تم تخطيه (${phoneCheck.display}).`);
        return;
      }
      seenPhonesInBatch.add(phoneCheck.canonical);

      // Link to existing user OR create placeholder account linked later on signup!
      let user = db.users.find((u) => u.phone === phoneCheck.canonical);
      if (!user) {
        user = {
          id: createEntityId('usr-imp'),
          fullName,
          phone: phoneCheck.canonical,
          rawPhone: phoneCheck.display,
          passwordHash: '', // cannot log in until participant registers with this phone number
          role: 'participant',
          isActive: true,
          isImportedPlaceholder: true,
          createdAt: now,
          updatedAt: now,
        };
        db.users.push(user);
      }

      const parsedScore = parseGoogleFormScore(rawScore);
      const totalPoints = parsedScore.totalPoints && parsedScore.totalPoints > 0
        ? parsedScore.totalPoints
        : defaultTotalPoints;
      const exactPct = computeExactPercentage(parsedScore.score, totalPoints);
      const stars = computeStarRating(exactPct);

      let submittedIso = now;
      if (rawDate) {
        const parsedDate = new Date(rawDate);
        if (!Number.isNaN(parsedDate.getTime())) {
          submittedIso = parsedDate.toISOString();
        }
      }

      const answers: AttemptAnswerRecord[] = responseDetails
        .filter((d: unknown) => d && typeof d === 'object')
        .map((d: Record<string, unknown>, qIdx: number) => ({
          questionId: `imp-q-${qIdx + 1}`,
          answer: null,
          earnedPoints: 0,
          maxPoints: 0,
          isCorrect: false,
          importedLabel: String(d.label || `سؤال ${qIdx + 1}`),
          importedResponse: String(d.value || ''),
          snapshot: {
            questionId: `imp-q-${qIdx + 1}`,
            type: 'mcq',
            text: String(d.label || `سؤال ${qIdx + 1}`),
            points: 0,
            sortOrder: qIdx + 1,
          },
        }));

      db.attempts.unshift({
        id: createEntityId('att-gf'),
        userId: user.id,
        userFullName: user.fullName,
        userPhone: user.rawPhone,
        competitionId: comp!.id,
        competitionTitle: comp!.title,
        seriesId: comp!.seriesId,
        seriesTitle,
        score: parsedScore.score,
        totalPoints,
        percentage: Math.round(exactPct),
        exactPercentage: exactPct,
        stars,
        correctCount: 0,
        wrongCount: 0,
        unansweredCount: 0,
        startedAt: submittedIso,
        submittedAt: submittedIso,
        durationSeconds: null,
        source: 'google_forms',
        status: 'imported',
        draftAnswers: {},
        answers,
        lastSavedAt: now,
        importBatchId: batchId,
      });
      successCount += 1;
    });

    const batch = {
      id: batchId,
      source: 'google_forms_results' as const,
      fileName,
      competitionId: comp.id,
      competitionTitle: comp.title,
      successCount,
      failedCount,
      skippedCount,
      importedByName: req.compUser!.fullName,
      createdAt: now,
      notes: `استيراد نتائج Google Forms إلى «${comp.title}».`,
    };
    db.imports.unshift(batch);

    appendAuditLog(db, {
      actorId: req.compUser!.id,
      actorName: req.compUser!.fullName,
      actorRole: 'admin',
      action: 'استيراد نتائج Google Forms',
      entityType: 'import',
      entityId: batchId,
      entityTitle: comp.title,
      details: `نجح: ${successCount}، مكرر متخطى: ${skippedCount}، فشل: ${failedCount} (الملف: ${fileName}).`,
    });
    saveCompetitionsDb(db);

    res.json({
      ok: true,
      batch,
      competition: comp,
      successCount,
      skippedCount,
      failedCount,
      issues: issues.slice(0, 50),
    });
  });

  // ---- SMART IMPORTS (Google Forms URL, PDF AI, Camera/Images AI, Smart Save) ----
  admin.post('/imports/google-form-url', async (req: AuthedRequest, res) => {
    const ip = getClientIp(req);
    if (!checkRateLimit(`smart-imp:${ip}`, 20, 15 * 60 * 1000)) {
      res.status(429).json({
        ok: false,
        error: 'تم تجاوز الحد المؤقت لطلبات الاستيراد. يرجى الانتظار قليلاً والمحاولة مرة أخرى.',
      });
      return;
    }
    const url = String(req.body?.url || '').trim();
    if (!url) {
      res.status(400).json({ ok: false, error: 'يرجى إدخال رابط نموذج Google Forms.' });
      return;
    }
    try {
      const result = await fetchAndParseGoogleForm(url);
      res.json({ ok: true, result });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : 'تعذر قراءة رابط Google Forms.',
      });
    }
  });

  admin.post('/imports/extract-pdf', async (req: AuthedRequest, res) => {
    const ip = getClientIp(req);
    if (!checkRateLimit(`smart-imp:${ip}`, 15, 15 * 60 * 1000)) {
      res.status(429).json({
        ok: false,
        error: 'تم تجاوز الحد المؤقت لطلبات الاستخراج. يرجى الانتظار قليلاً والمحاولة مرة أخرى.',
      });
      return;
    }
    const fileName = String(req.body?.fileName || 'competition.pdf').trim();
    const dataBase64 = String(req.body?.dataBase64 || '').trim();
    const hint = String(req.body?.hint || '').trim();
    if (!dataBase64) {
      res.status(400).json({ ok: false, error: 'يرجى اختيار ملف PDF صالح.' });
      return;
    }
    try {
      const result = await extractQuestionsFromPdf({ fileName, dataBase64, hint });
      res.json({ ok: true, result });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : 'تعذر استخراج الأسئلة من ملف PDF.',
      });
    }
  });

  admin.post('/imports/extract-images', async (req: AuthedRequest, res) => {
    const ip = getClientIp(req);
    if (!checkRateLimit(`smart-imp:${ip}`, 20, 15 * 60 * 1000)) {
      res.status(429).json({
        ok: false,
        error: 'تم تجاوز الحد المؤقت لطلبات الاستخراج. يرجى الانتظار قليلاً والمحاولة مرة أخرى.',
      });
      return;
    }
    const images = Array.isArray(req.body?.images) ? req.body.images : [];
    const hint = String(req.body?.hint || '').trim();
    if (images.length === 0) {
      res.status(400).json({ ok: false, error: 'يرجى التقاط صورة واحدة على الأقل أو اختيار صور.' });
      return;
    }
    try {
      const result = await extractQuestionsFromImages({ images, hint });
      res.json({ ok: true, result });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : 'تعذر استخراج الأسئلة من الصور.',
      });
    }
  });

  admin.post('/imports/extract-word', async (req: AuthedRequest, res) => {
    const ip = getClientIp(req);
    if (!checkRateLimit(`smart-imp:${ip}`, 30, 15 * 60 * 1000)) {
      res.status(429).json({
        ok: false,
        error: 'تم تجاوز الحد المؤقت لطلبات الاستخراج. يرجى الانتظار قليلاً والمحاولة مرة أخرى.',
      });
      return;
    }
    const fileName = String(req.body?.fileName || 'competition.docx').trim();
    const dataBase64 = String(req.body?.dataBase64 || '').trim();
    if (!dataBase64) {
      res.status(400).json({ ok: false, error: 'يرجى اختيار ملف Word (.docx) صالح.' });
      return;
    }
    try {
      const result = await extractQuestionsFromWord({ fileName, dataBase64 });
      res.json({ ok: true, result });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : 'تعذر استخراج الأسئلة من ملف Word.',
      });
    }
  });

  admin.post('/imports/extract-text', (req: AuthedRequest, res) => {
    const ip = getClientIp(req);
    if (!checkRateLimit(`smart-imp:${ip}`, 60, 15 * 60 * 1000)) {
      res.status(429).json({
        ok: false,
        error: 'تم تجاوز الحد المؤقت لطلبات الاستخراج. يرجى الانتظار قليلاً والمحاولة مرة أخرى.',
      });
      return;
    }
    const text = String(req.body?.text || '');
    const sourceLabel = String(req.body?.sourceLabel || '').trim() || undefined;
    if (!text.trim()) {
      res.status(400).json({ ok: false, error: 'يرجى لصق النص أو رفع ملف نصي يحتوي على أسئلة أولاً.' });
      return;
    }
    try {
      const result = extractQuestionsFromPlainText({ text, sourceLabel });
      res.json({ ok: true, result });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : 'تعذر استخراج الأسئلة من النص.',
      });
    }
  });

  admin.post('/imports/smart-save', (req: AuthedRequest, res) => {
    const db = loadCompetitionsDb();
    const sourceTypeRaw = String(req.body?.sourceType || 'pdf_ai');
    const sourceType: 'google_forms_url' | 'camera_ai' | 'pdf_ai' | 'word_doc' | 'plain_text' =
      sourceTypeRaw === 'google_forms_url' ||
      sourceTypeRaw === 'camera_ai' ||
      sourceTypeRaw === 'word_doc' ||
      sourceTypeRaw === 'plain_text'
        ? sourceTypeRaw
        : 'pdf_ai';
    const sourceLabel = String(req.body?.sourceLabel || 'استيراد ذكي').trim().slice(0, 180);
    const mode = req.body?.mode === 'existing' ? 'existing' : 'new';
    const publishImmediately = Boolean(req.body?.publishImmediately);
    const replaceExistingQuestions = Boolean(req.body?.replaceExistingQuestions);
    const rawQuestions = Array.isArray(req.body?.questions) ? req.body.questions : [];

    const normalized = normalizeExtractedQuestions(rawQuestions);
    if (normalized.length === 0) {
      res.status(400).json({ ok: false, error: 'لا توجد أسئلة صالحة للحفظ. أضف سؤالاً واحداً على الأقل.' });
      return;
    }

    const now = new Date().toISOString();
    let comp: CompetitionPart | undefined;

    if (mode === 'new') {
      const newTitle = String(req.body?.newCompetitionTitle || '').trim();
      const newDesc = String(req.body?.newCompetitionDescription || '').trim();
      const rawPartNum = Number(req.body?.partNumber);
      const timerRaw = Number(req.body?.timerMinutes);
      const maxAttemptsRaw = Number(req.body?.maxAttempts);
      const showCorrectAnswersAfterSubmit = req.body?.showCorrectAnswersAfterSubmit !== false;

      if (!newTitle) {
        res.status(400).json({ ok: false, error: 'يرجى إدخال عنوان المسابقة الجديدة.' });
        return;
      }

      let seriesId = String(req.body?.seriesId || '').trim();
      const newSeriesTitle = String(req.body?.newSeriesTitle || '').trim();
      let seriesTitle = '';

      if (newSeriesTitle) {
        const existingSeries = db.series.find(
          (s) => s.title.trim().toLowerCase() === newSeriesTitle.toLowerCase()
        );
        if (existingSeries) {
          seriesId = existingSeries.id;
          seriesTitle = existingSeries.title;
        } else {
          const createdSeries: CompetitionSeries = {
            id: createEntityId('series'),
            title: newSeriesTitle,
            description: '',
            sortOrder: db.series.length + 1,
            status: 'active',
            createdAt: now,
            updatedAt: now,
          };
          db.series.push(createdSeries);
          seriesId = createdSeries.id;
          seriesTitle = createdSeries.title;
        }
      } else {
        const foundSeries = db.series.find((s) => s.id === seriesId);
        if (!foundSeries) {
          res.status(400).json({ ok: false, error: 'يرجى اختيار سلسلة مسابقات أو إدخال اسم سلسلة جديدة.' });
          return;
        }
        seriesTitle = foundSeries.title;
      }

      const inSeries = db.competitions.filter((c) => c.seriesId === seriesId);
      const partNumber =
        Number.isFinite(rawPartNum) && rawPartNum > 0
          ? Math.round(rawPartNum)
          : inSeries.length + 1;

      const requestedSlug = String(req.body?.slug || '').trim();
      const coverImageUrlRaw = String(req.body?.coverImageUrl ?? '').trim();
      if (!isValidCoverImageUrl(coverImageUrlRaw)) {
        res.status(400).json({ ok: false, error: 'رابط صورة المسابقة غير صالح.' });
        return;
      }
      const computedSlug = ensureUniqueSlug(
        buildCompetitionSlug({
          seriesTitle,
          title: newTitle,
          partNumber,
          customSlug: requestedSlug || undefined,
        }),
        db.competitions
      );

      comp = {
        id: createEntityId('comp'),
        seriesId,
        title: newTitle,
        partNumber,
        description: newDesc,
        slug: computedSlug,
        coverImageUrl: coverImageUrlRaw || undefined,
        status: 'draft',
        maxAttempts: Number.isFinite(maxAttemptsRaw) && maxAttemptsRaw >= 1 ? Math.min(20, Math.round(maxAttemptsRaw)) : 1,
        showCorrectAnswersAfterSubmit,
        timerMinutes: Number.isFinite(timerRaw) && timerRaw > 0 ? Math.round(timerRaw) : null,
        publishedAt: null,
        createdAt: now,
        updatedAt: now,
      };
      db.competitions.push(comp);
    } else {
      const competitionId = String(req.body?.competitionId || '').trim();
      comp = db.competitions.find((c) => c.id === competitionId);
      if (!comp) {
        res.status(404).json({ ok: false, error: 'المسابقة المستهدفة غير موجودة.' });
        return;
      }
      if (replaceExistingQuestions) {
        const hasAttempts = db.attempts.some((a) => a.competitionId === comp!.id);
        if (hasAttempts) {
          res.status(409).json({
            ok: false,
            error: 'لا يمكن استبدال الأسئلة لمسابقة بها محاولات مشاركين سابقة. استخدم خيار الإضافة بدلاً من الاستبدال.',
          });
          return;
        }
        db.questions = db.questions.filter((q) => q.competitionId !== comp!.id);
      }
    }

    const existingCount = db.questions.filter((q) => q.competitionId === comp!.id).length;
    const savedQuestions: CompetitionQuestion[] = [];

    normalized.forEach((draft, idx) => {
      const qId = createEntityId('q');
      const base: CompetitionQuestion = {
        id: qId,
        competitionId: comp!.id,
        type: draft.type,
        text: draft.text,
        points: draft.points,
        sortOrder: existingCount + idx + 1,
        explanation: draft.explanation,
        createdAt: now,
        updatedAt: now,
      };
      if (draft.type === 'mcq') {
        const opts = (draft.options || []).map((o, oIdx) => ({
          id: o.id || `opt-${oIdx + 1}`,
          text: o.text,
        }));
        const validIds = new Set(opts.map((o) => o.id));
        const correctIds = (draft.correctOptionIds || []).filter((id) => validIds.has(id));
        base.options = opts;
        base.correctOptionIds = correctIds;
        base.allowMultiple = Boolean(draft.allowMultiple) || correctIds.length > 1;
      } else if (draft.type === 'true_false') {
        base.correctBoolean = draft.correctBoolean;
      } else if (draft.type === 'table_matching') {
        base.choices = draft.choices || [];
        base.rows = draft.rows || [];
        base.partialCredit = draft.partialCredit !== false;
      } else if (draft.type === 'text') {
        base.correctText = String(draft.correctText || '').trim();
        base.acceptedAnswers =
          draft.acceptedAnswers && draft.acceptedAnswers.length > 0
            ? draft.acceptedAnswers
            : undefined;
        base.textPlaceholder = draft.textPlaceholder;
      }
      db.questions.push(base);
      savedQuestions.push(base);
    });

    comp.updatedAt = now;

    // Validate before publishing if requested
    let published = comp.status === 'published';
    let publishIssues: ReturnType<typeof validateCompetitionForPublish> = [];
    if (publishImmediately) {
      const compQuestions = db.questions.filter((q) => q.competitionId === comp!.id);
      publishIssues = validateCompetitionForPublish(comp, compQuestions);
      if (publishIssues.length === 0) {
        comp.status = 'published';
        comp.publishedAt = comp.publishedAt || now;
        published = true;
      } else {
        comp.status = 'draft';
        published = false;
      }
    }

    const batchId = createEntityId('imp');
    const sourceArabic =
      sourceType === 'google_forms_url'
        ? 'رابط Google Forms'
        : sourceType === 'camera_ai'
        ? 'الكاميرا / صور الأسئلة'
        : sourceType === 'word_doc'
        ? 'ملف Word (.docx)'
        : sourceType === 'plain_text'
        ? 'نص مباشر (Plain Text)'
        : 'ملف PDF';

    const batch = {
      id: batchId,
      source: sourceType,
      fileName: sourceLabel,
      competitionId: comp.id,
      competitionTitle: comp.title,
      successCount: savedQuestions.length,
      failedCount: publishIssues.length,
      skippedCount: 0,
      importedByName: req.compUser!.fullName,
      createdAt: now,
      notes: published
        ? `تم حفظ ونشر ${savedQuestions.length} سؤال عبر ${sourceArabic} ومزامنتها فوراً مع جميع المشاركين.`
        : `تم حفظ ${savedQuestions.length} سؤال كمسودة عبر ${sourceArabic} للمراجعة قبل النشر.`,
    };
    db.imports.unshift(batch);

    appendAuditLog(db, {
      actorId: req.compUser!.id,
      actorName: req.compUser!.fullName,
      actorRole: 'admin',
      action: published ? `استيراد ونشر مسابقة (${sourceArabic})` : `استيراد أسئلة كمسودة (${sourceArabic})`,
      entityType: 'import',
      entityId: batchId,
      entityTitle: comp.title,
      details: `تم حفظ ${savedQuestions.length} سؤال من ${sourceLabel}. الحالة: ${published ? 'منشورة' : 'مسودة'}.`,
    });

    saveCompetitionsDb(db);

    res.json({
      ok: true,
      batch,
      competition: comp,
      savedCount: savedQuestions.length,
      published,
      publishIssues,
    });
  });

  router.use('/admin', admin);
  return router;
}
