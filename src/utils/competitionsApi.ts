import type {
  AntiCheatViolation,
  AuditLogEntry,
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
  SmartImportExtractionResult,
  ExtractedQuestionDraft,
  SubmittedAnswerValue,
  SupportTicket,
  SupportTicketStatus,
  SupportTicketType,
} from '../types/competitions';
import { handleLocalCompetitionsRequest } from './competitionsLocalFallback';

// Optional remote Express backend URL (e.g. if hosting frontend on GitHub Pages with a separate API server)
const CONFIGURED_API_BASE = (() => {
  try {
    const raw = (import.meta.env?.VITE_COMPETITIONS_API_URL || '').trim().replace(/\/+$/, '');
    return raw ? `${raw}/api/competitions` : '/api/competitions';
  } catch {
    return '/api/competitions';
  }
})();

let useLocalFallback = false;

export function isUsingLocalCompetitionsFallback(): boolean {
  if (useLocalFallback) return true;
  if (typeof window !== 'undefined' && CONFIGURED_API_BASE === '/api/competitions') {
    const host = window.location?.hostname?.toLowerCase() || '';
    if (host.endsWith('.github.io')) {
      useLocalFallback = true;
      return true;
    }
  }
  return false;
}

// In-memory Bearer & gate tokens fallback (never stored in localStorage or sessionStorage)
let inMemoryBearerToken: string | null = null;
let inMemoryGateToken: string | null = null;

export function setCompetitionsAuthToken(token: string | null): void {
  inMemoryBearerToken = token || null;
}

export function setCompetitionsGateToken(token: string | null): void {
  inMemoryGateToken = token || null;
}

export class CompetitionsApiError extends Error {
  status: number;
  gateLocked?: boolean;
  issues?: PublishValidationIssue[];
  requiresConfirmation?: boolean;
  answerChanged?: boolean;
  affectedAttemptsCount?: number;

  constructor(
    message: string,
    status: number,
    extra?: {
      gateLocked?: boolean;
      issues?: PublishValidationIssue[];
      requiresConfirmation?: boolean;
      answerChanged?: boolean;
      affectedAttemptsCount?: number;
    }
  ) {
    super(message);
    this.status = status;
    this.gateLocked = extra?.gateLocked;
    this.issues = extra?.issues;
    this.requiresConfirmation = extra?.requiresConfirmation;
    this.answerChanged = extra?.answerChanged;
    this.affectedAttemptsCount = extra?.affectedAttemptsCount;
  }
}

async function runLocalFallback<T>(path: string, options: RequestInit): Promise<T> {
  try {
    return (await handleLocalCompetitionsRequest(path, options)) as T;
  } catch (err) {
    const e = err as Error & { status?: number; gateLocked?: boolean; issues?: PublishValidationIssue[] };
    throw new CompetitionsApiError(
      e.message || 'حدث خطأ غير متوقع، يرجى المحاولة مرة أخرى.',
      e.status || 400,
      {
        gateLocked: Boolean(e.gateLocked),
        issues: e.issues,
      }
    );
  }
}

async function apiRequest<T>(path: string, options: RequestInit = {}): Promise<T> {
  if (isUsingLocalCompetitionsFallback()) {
    return runLocalFallback<T>(path, options);
  }

  const headers: Record<string, string> = {
    'X-Requested-With': 'StAugustinosCompetitions',
    ...(options.headers as Record<string, string> | undefined),
  };
  if (options.body && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json';
  }
  if (inMemoryBearerToken) {
    headers['Authorization'] = `Bearer ${inMemoryBearerToken}`;
  }
  if (inMemoryGateToken) {
    headers['X-Competitions-Gate'] = inMemoryGateToken;
  }

  let res: Response;
  try {
    res = await fetch(`${CONFIGURED_API_BASE}${path}`, {
      ...options,
      headers,
      credentials: 'include',
      cache: 'no-store',
    });
  } catch {
    // Only fall back when network/server is truly unreachable on a relative path
    if (CONFIGURED_API_BASE === '/api/competitions') {
      useLocalFallback = true;
      return runLocalFallback<T>(path, options);
    }
    throw new CompetitionsApiError('تعذر الاتصال بخادم المسابقات حالياً.', 503);
  }

  const contentType = (res.headers.get('content-type') || '').toLowerCase();
  const isJsonResponse = contentType.includes('application/json');

  // If a static host (like GitHub Pages / Netlify / Vercel static) returns HTML 404/405 for /api/*,
  // seamlessly switch to the built-in browser store instead of failing with "تعذر قراءة استجابة الخادم".
  if (!isJsonResponse && (res.status === 404 || res.status === 405 || res.status === 501 || res.ok)) {
    if (CONFIGURED_API_BASE === '/api/competitions') {
      useLocalFallback = true;
      return runLocalFallback<T>(path, options);
    }
  }

  const text = await res.text();
  let data: Record<string, unknown> | null = null;
  if (text) {
    try {
      data = JSON.parse(text) as Record<string, unknown>;
    } catch {
      if (CONFIGURED_API_BASE === '/api/competitions' && (res.status === 404 || res.status === 405 || text.trimStart().startsWith('<'))) {
        useLocalFallback = true;
        return runLocalFallback<T>(path, options);
      }
      data = null;
    }
  }

  if (!data) {
    throw new CompetitionsApiError('تعذر الاتصال بخادم المسابقات حالياً. يرجى المحاولة مرة أخرى.', res.status || 502);
  }

  if (!res.ok || data.ok === false) {
    throw new CompetitionsApiError(
      String(data.error || 'حدث خطأ غير متوقع، يرجى المحاولة مرة أخرى.'),
      res.status,
      {
        gateLocked: Boolean(data.gateLocked),
        issues: data.issues as PublishValidationIssue[] | undefined,
        requiresConfirmation: Boolean(data.requiresConfirmation),
        answerChanged: Boolean(data.answerChanged),
        affectedAttemptsCount: typeof data.affectedAttemptsCount === 'number' ? data.affectedAttemptsCount : undefined,
      }
    );
  }
  return data as T;
}

export interface CompetitionMetaResponse {
  ok: true;
  adminConfigured: boolean;
  envAdminActive: boolean;
  supportWhatsAppNumber: string;
  supportWelcomeText: string;
}

export interface PublicSeriesPayload extends CompetitionSeries {
  competitions: PublicCompetitionSummary[];
}

export interface AdminCompetitionItem extends CompetitionPart {
  seriesTitle: string;
  questionCount: number;
  totalPoints: number;
  attemptCount: number;
}

export interface AdminSeriesItem extends CompetitionSeries {
  competitionCount: number;
}

export interface MyAttemptSummary {
  id: string;
  competitionId: string;
  competitionSlug: string;
  competitionTitle: string;
  seriesId: string;
  seriesTitle: string;
  score: number;
  totalPoints: number;
  percentage: number;
  exactPercentage?: number;
  stars?: number;
  correctCount: number;
  wrongCount: number;
  unansweredCount: number;
  startedAt: string;
  submittedAt: string | null;
  durationSeconds: number | null;
  source: 'website' | 'google_forms';
  status: 'in_progress' | 'completed' | 'imported' | 'recalculated';
  showCorrectAnswersAfterSubmit: boolean;
  antiCheatLocked?: boolean;
  antiCheatLockReason?: string;
}

export const competitionsApi = {
  getGateStatus: () => apiRequest<{ ok: true; unlocked: boolean }>('/gate/status'),

  verifyGate: async (password: string) => {
    const res = await apiRequest<{ ok: true; unlocked: boolean; gateToken: string }>(
      '/gate/verify',
      { method: 'POST', body: JSON.stringify({ password }) }
    );
    setCompetitionsGateToken(res.gateToken);
    return res;
  },

  lockGate: async () => {
    const res = await apiRequest<{ ok: true; unlocked: false }>('/gate/lock', {
      method: 'POST',
    });
    setCompetitionsGateToken(null);
    return res;
  },

  getVersion: () =>
    apiRequest<{ ok: true; version: number; updatedAt: string }>('/version'),

  getMeta: () => apiRequest<CompetitionMetaResponse>('/meta'),

  setupAdmin: async (payload: {
    fullName: string;
    phone: string;
    password: string;
    confirmPassword: string;
  }) => {
    const res = await apiRequest<{ ok: true; token: string; user: CompetitionUserPublic }>(
      '/auth/setup-admin',
      { method: 'POST', body: JSON.stringify(payload) }
    );
    setCompetitionsAuthToken(res.token);
    return res;
  },

  register: async (payload: {
    fullName: string;
    phone: string;
    email?: string;
    password: string;
    confirmPassword: string;
  }) => {
    const res = await apiRequest<{ ok: true; token: string; user: CompetitionUserPublic }>(
      '/auth/register',
      { method: 'POST', body: JSON.stringify(payload) }
    );
    setCompetitionsAuthToken(res.token);
    return res;
  },

  login: async (payload: { fullName: string; password: string }) => {
    const res = await apiRequest<{ ok: true; token: string; user: CompetitionUserPublic }>(
      '/auth/login',
      { method: 'POST', body: JSON.stringify(payload) }
    );
    setCompetitionsAuthToken(res.token);
    return res;
  },

  logout: async () => {
    const res = await apiRequest<{ ok: true }>('/auth/logout', { method: 'POST' });
    setCompetitionsAuthToken(null);
    return res;
  },

  me: () => apiRequest<{ ok: true; user: CompetitionUserPublic | null }>('/auth/me'),

  changePassword: (payload: {
    currentPassword: string;
    newPassword: string;
    confirmPassword: string;
  }) =>
    apiRequest<{ ok: true }>('/auth/change-password', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  submitSupport: (payload: {
    fullName: string;
    phone: string;
    type: SupportTicketType;
    message: string;
  }) =>
    apiRequest<{ ok: true; ticket: SupportTicket }>('/support', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  getPublicList: () => apiRequest<{ ok: true; series: PublicSeriesPayload[] }>('/public'),

  getBySlug: (slug: string) =>
    apiRequest<{
      ok: true;
      competition: PublicCompetitionSummary;
      attempts: Array<{
        id: string;
        status: string;
        score: number;
        totalPoints: number;
        percentage: number;
        exactPercentage: number;
        stars: number;
        submittedAt: string | null;
        startedAt: string;
        antiCheatLocked?: boolean;
        antiCheatLockReason?: string;
      }>;
      requiresAuth: boolean;
    }>(`/by-slug/${encodeURIComponent(slug)}`),

  startAttempt: (competitionId: string) =>
    apiRequest<{
      ok: true;
      attempt: {
        id: string;
        competitionId: string;
        startedAt: string;
        draftAnswers: Record<string, SubmittedAnswerValue>;
        status: string;
        timerMinutes: number | null;
        lastSavedAt: string;
      };
      competition: {
        id: string;
        title: string;
        slug: string;
        description: string;
        timerMinutes: number | null;
        showCorrectAnswersAfterSubmit: boolean;
        antiCheatEnabled?: boolean;
        aiAntiCheatEnabled?: boolean;
        antiCheatMaxViolations?: number;
      };
      questions: PublicCompetitionQuestion[];
    }>(`/${encodeURIComponent(competitionId)}/attempts/start`, { method: 'POST' }),

  saveDraft: (attemptId: string, draftAnswers: Record<string, SubmittedAnswerValue>) =>
    apiRequest<{ ok: true; lastSavedAt: string }>(
      `/attempts/${encodeURIComponent(attemptId)}/draft`,
      { method: 'PUT', body: JSON.stringify({ draftAnswers }) }
    ),

  reportAntiCheatViolation: (
    attemptId: string,
    payload: {
      violation: AntiCheatViolation;
      draftAnswers?: Record<string, SubmittedAnswerValue>;
      lockAttempt?: boolean;
      lockReason?: string;
    }
  ) =>
    apiRequest<{
      ok: true;
      locked: boolean;
      attempt?: CompetitionAttempt;
      showCorrectAnswersAfterSubmit?: boolean;
      violationsCount: number;
      aiCheatRiskScore: number;
    }>(`/attempts/${encodeURIComponent(attemptId)}/anticheat-violation`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  submitAttempt: (
    attemptId: string,
    answers: Record<string, SubmittedAnswerValue>,
    submissionToken: string,
    antiCheatMeta?: {
      violations?: AntiCheatViolation[];
      locked?: boolean;
      lockReason?: string;
    }
  ) =>
    apiRequest<{
      ok: true;
      alreadySubmitted: boolean;
      attempt: CompetitionAttempt;
      showCorrectAnswersAfterSubmit: boolean;
    }>(`/attempts/${encodeURIComponent(attemptId)}/submit`, {
      method: 'POST',
      body: JSON.stringify({
        answers,
        submissionToken,
        ...(antiCheatMeta ? { antiCheatMeta } : {}),
      }),
    }),

  getMyAttempts: () => apiRequest<{ ok: true; attempts: MyAttemptSummary[] }>('/my-attempts'),

  getAttemptDetail: (attemptId: string) =>
    apiRequest<{
      ok: true;
      attempt: CompetitionAttempt;
      competitionSlug: string;
      showCorrectAnswersAfterSubmit: boolean;
    }>(`/attempts/${encodeURIComponent(attemptId)}`),

  // ---- Admin APIs ----
  adminOverview: () =>
    apiRequest<{
      ok: true;
      stats: {
        seriesCount: number;
        competitionsCount: number;
        publishedCount: number;
        draftCount: number;
        unpublishedCount: number;
        archivedCount: number;
        participantsCount: number;
        attemptsCount: number;
        openTicketsCount: number;
        avgStars: number;
      };
    }>('/admin/overview'),

  adminListSeries: () => apiRequest<{ ok: true; series: AdminSeriesItem[] }>('/admin/series'),
  adminCreateSeries: (payload: { title: string; description: string; sortOrder?: number }) =>
    apiRequest<{ ok: true; series: CompetitionSeries }>('/admin/series', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  adminUpdateSeries: (
    id: string,
    payload: Partial<{ title: string; description: string; sortOrder: number; status: 'active' | 'archived' }>
  ) =>
    apiRequest<{ ok: true; series: CompetitionSeries }>(`/admin/series/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  adminDeleteSeries: (id: string) =>
    apiRequest<{ ok: true }>(`/admin/series/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  adminListCompetitions: () =>
    apiRequest<{ ok: true; competitions: AdminCompetitionItem[] }>('/admin/competitions'),
  adminUploadCover: (payload: { dataUrl: string; competitionHint?: string }) =>
    apiRequest<{ ok: true; coverImageUrl: string; mimeType: string }>('/admin/covers/upload', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  adminCreateCompetition: (payload: {
    seriesId: string;
    title: string;
    description: string;
    partNumber: number;
    slug: string;
    coverImageUrl?: string;
    maxAttempts: number;
    showCorrectAnswersAfterSubmit: boolean;
    timerMinutes: number | null;
    antiCheatEnabled?: boolean;
    aiAntiCheatEnabled?: boolean;
    antiCheatMaxViolations?: number;
  }) =>
    apiRequest<{ ok: true; competition: CompetitionPart }>('/admin/competitions', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  adminUpdateCompetition: (
    id: string,
    payload: Partial<{
      seriesId: string;
      title: string;
      description: string;
      partNumber: number;
      slug: string;
      coverImageUrl: string;
      maxAttempts: number;
      showCorrectAnswersAfterSubmit: boolean;
      timerMinutes: number | null;
      antiCheatEnabled: boolean;
      aiAntiCheatEnabled: boolean;
      antiCheatMaxViolations: number;
    }>
  ) =>
    apiRequest<{ ok: true; competition: CompetitionPart }>(
      `/admin/competitions/${encodeURIComponent(id)}`,
      { method: 'PUT', body: JSON.stringify(payload) }
    ),
  adminDuplicateCompetition: (id: string) =>
    apiRequest<{ ok: true; competition: CompetitionPart }>(
      `/admin/competitions/${encodeURIComponent(id)}/duplicate`,
      { method: 'POST' }
    ),
  adminPublishCompetition: (id: string) =>
    apiRequest<{ ok: true; competition: CompetitionPart }>(
      `/admin/competitions/${encodeURIComponent(id)}/publish`,
      { method: 'POST' }
    ),
  adminUnpublishCompetition: (id: string) =>
    apiRequest<{ ok: true; competition: CompetitionPart }>(
      `/admin/competitions/${encodeURIComponent(id)}/unpublish`,
      { method: 'POST' }
    ),
  adminArchiveCompetition: (id: string) =>
    apiRequest<{ ok: true; competition: CompetitionPart }>(
      `/admin/competitions/${encodeURIComponent(id)}/archive`,
      { method: 'POST' }
    ),
  adminPreviewCompetition: (id: string) =>
    apiRequest<{
      ok: true;
      competition: CompetitionPart & { seriesTitle: string; totalPoints: number };
      questions: PublicCompetitionQuestion[];
    }>(`/admin/competitions/${encodeURIComponent(id)}/preview`),
  adminDeleteCompetition: (id: string) =>
    apiRequest<{ ok: true }>(`/admin/competitions/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  adminListQuestions: (competitionId: string) =>
    apiRequest<{
      ok: true;
      competition: CompetitionPart;
      questions: CompetitionQuestion[];
      attemptCount: number;
    }>(`/admin/competitions/${encodeURIComponent(competitionId)}/questions`),
  adminCreateQuestion: (competitionId: string, payload: Record<string, unknown>) =>
    apiRequest<{ ok: true; question: CompetitionQuestion }>(
      `/admin/competitions/${encodeURIComponent(competitionId)}/questions`,
      { method: 'POST', body: JSON.stringify(payload) }
    ),
  adminUpdateQuestion: (id: string, payload: Record<string, unknown>) =>
    apiRequest<{ ok: true; question: CompetitionQuestion; recalculatedCount: number }>(
      `/admin/questions/${encodeURIComponent(id)}`,
      { method: 'PUT', body: JSON.stringify(payload) }
    ),
  adminDeleteQuestion: (id: string, opts?: { confirm?: boolean; recalculate?: boolean }) => {
    const qs = new URLSearchParams();
    if (opts?.confirm) qs.set('confirm', 'true');
    if (opts?.recalculate) qs.set('recalculate', 'true');
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return apiRequest<{ ok: true; recalculatedCount: number }>(
      `/admin/questions/${encodeURIComponent(id)}${suffix}`,
      { method: 'DELETE' }
    );
  },
  adminDuplicateQuestion: (id: string) =>
    apiRequest<{ ok: true; question: CompetitionQuestion }>(
      `/admin/questions/${encodeURIComponent(id)}/duplicate`,
      { method: 'POST' }
    ),
  adminReorderQuestions: (competitionId: string, orderedIds: string[]) =>
    apiRequest<{ ok: true; questions: CompetitionQuestion[] }>(
      `/admin/competitions/${encodeURIComponent(competitionId)}/questions/reorder`,
      { method: 'POST', body: JSON.stringify({ orderedIds }) }
    ),

  adminListAttempts: (params: Record<string, string>) => {
    const qs = new URLSearchParams(
      Object.entries(params).filter(([, v]) => v !== '' && v !== undefined)
    ).toString();
    return apiRequest<{ ok: true; attempts: CompetitionAttempt[] }>(
      `/admin/attempts${qs ? `?${qs}` : ''}`
    );
  },
  adminDeleteAttempt: (id: string, reason: string) =>
    apiRequest<{ ok: true }>(`/admin/attempts/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      body: JSON.stringify({ reason }),
    }),
  adminUnlockAttempt: (id: string, reason = '') =>
    apiRequest<{ ok: true; attempt: CompetitionAttempt }>(
      `/admin/attempts/${encodeURIComponent(id)}/unlock`,
      {
        method: 'POST',
        body: JSON.stringify({ reason }),
      }
    ),

  adminListUsers: (search = '') =>
    apiRequest<{ ok: true; users: CompetitionUserPublic[] }>(
      `/admin/users${search ? `?search=${encodeURIComponent(search)}` : ''}`
    ),
  adminCreateUser: (payload: {
    fullName: string;
    phone?: string;
    role: 'admin' | 'participant';
    password: string;
    confirmPassword: string;
  }) =>
    apiRequest<{ ok: true; user: CompetitionUserPublic }>('/admin/users', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  adminUpdateUser: (
    id: string,
    payload: {
      fullName: string;
      phone?: string;
      role?: 'admin' | 'participant';
      isActive?: boolean;
      newPassword?: string;
    }
  ) =>
    apiRequest<{ ok: true; user: CompetitionUserPublic }>(
      `/admin/users/${encodeURIComponent(id)}`,
      { method: 'PATCH', body: JSON.stringify(payload) }
    ),
  adminUpdateUserRole: (id: string, role: 'admin' | 'participant') =>
    apiRequest<{ ok: true; user: CompetitionUserPublic }>(
      `/admin/users/${encodeURIComponent(id)}/role`,
      { method: 'PATCH', body: JSON.stringify({ role }) }
    ),
  adminResetUserPassword: (id: string, newPassword: string) =>
    apiRequest<{ ok: true }>(`/admin/users/${encodeURIComponent(id)}/reset-password`, {
      method: 'POST',
      body: JSON.stringify({ newPassword }),
    }),
  adminToggleUserActive: (id: string) =>
    apiRequest<{ ok: true; user: CompetitionUserPublic }>(
      `/admin/users/${encodeURIComponent(id)}/toggle-active`,
      { method: 'PATCH' }
    ),
  adminDeleteUser: (id: string) =>
    apiRequest<{ ok: true }>(`/admin/users/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  adminListSupport: () => apiRequest<{ ok: true; tickets: SupportTicket[] }>('/admin/support'),
  adminUpdateSupport: (id: string, payload: { status?: SupportTicketStatus; adminNote?: string }) =>
    apiRequest<{ ok: true; ticket: SupportTicket }>(`/admin/support/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  adminGetSettings: () => apiRequest<{ ok: true; settings: CompetitionsSettings }>('/admin/settings'),
  adminUpdateSettings: (payload: CompetitionsSettings) =>
    apiRequest<{ ok: true; settings: CompetitionsSettings }>('/admin/settings', {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  adminListAuditLogs: () => apiRequest<{ ok: true; logs: AuditLogEntry[] }>('/admin/audit-logs'),
  adminListImports: () => apiRequest<{ ok: true; imports: ImportBatchRecord[] }>('/admin/imports'),

  adminImportQuestions: (payload: {
    competitionId: string;
    fileName: string;
    rows: Array<Record<string, unknown>>;
  }) =>
    apiRequest<{
      ok: true;
      batch: ImportBatchRecord;
      successCount: number;
      errors: Array<{ rowNumber: number; error: string }>;
    }>('/admin/imports/questions', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  adminImportGoogleForms: (payload: {
    fileName: string;
    mode: 'existing' | 'new_archived';
    competitionId?: string;
    seriesId?: string;
    newCompetitionTitle?: string;
    defaultTotalPoints: number;
    rows: Array<{
      fullName: string;
      phone: string;
      score: string;
      timestamp?: string;
      answers?: Array<{ label: string; value: string }>;
    }>;
  }) =>
    apiRequest<{
      ok: true;
      batch: ImportBatchRecord;
      competition: CompetitionPart;
      successCount: number;
      skippedCount: number;
      failedCount: number;
      issues: string[];
    }>('/admin/imports/google-forms', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  adminExtractGoogleFormUrl: (url: string) =>
    apiRequest<{ ok: true; result: SmartImportExtractionResult }>(
      '/admin/imports/google-form-url',
      { method: 'POST', body: JSON.stringify({ url }) }
    ),

  adminExtractPdf: (payload: { fileName: string; dataBase64: string; hint?: string }) =>
    apiRequest<{ ok: true; result: SmartImportExtractionResult }>(
      '/admin/imports/extract-pdf',
      { method: 'POST', body: JSON.stringify(payload) }
    ),

  adminExtractImages: (payload: {
    images: Array<{ dataBase64: string; mimeType?: string; name?: string }>;
    hint?: string;
  }) =>
    apiRequest<{ ok: true; result: SmartImportExtractionResult }>(
      '/admin/imports/extract-images',
      { method: 'POST', body: JSON.stringify(payload) }
    ),

  adminExtractWord: (payload: { fileName: string; dataBase64: string }) =>
    apiRequest<{ ok: true; result: SmartImportExtractionResult }>(
      '/admin/imports/extract-word',
      { method: 'POST', body: JSON.stringify(payload) }
    ),

  adminExtractPlainText: (payload: { text: string; sourceLabel?: string }) =>
    apiRequest<{ ok: true; result: SmartImportExtractionResult }>(
      '/admin/imports/extract-text',
      { method: 'POST', body: JSON.stringify(payload) }
    ),

  adminSmartSave: (payload: {
    sourceType: 'google_forms_url' | 'pdf_ai' | 'camera_ai' | 'word_doc' | 'plain_text';
    sourceLabel: string;
    mode: 'new' | 'existing';
    competitionId?: string;
    replaceExistingQuestions?: boolean;
    seriesId?: string;
    newSeriesTitle?: string;
    newCompetitionTitle?: string;
    newCompetitionDescription?: string;
    partNumber?: number;
    slug?: string;
    coverImageUrl?: string;
    maxAttempts?: number;
    timerMinutes?: number | null;
    showCorrectAnswersAfterSubmit?: boolean;
    publishImmediately?: boolean;
    questions: ExtractedQuestionDraft[];
  }) =>
    apiRequest<{
      ok: true;
      batch: ImportBatchRecord;
      competition: CompetitionPart;
      savedCount: number;
      published: boolean;
      publishIssues: PublishValidationIssue[];
    }>('/admin/imports/smart-save', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  /**
   * Secure file download helper that passes Authorization Bearer token when needed.
   */
  downloadAdminFile: async (path: string, fallbackFileName: string) => {
    if (isUsingLocalCompetitionsFallback()) {
      if (path.includes('questions-template')) {
        const XLSX = await import('xlsx');
        const rows = [
          {
            'النوع': 'mcq',
            'السؤال': 'في أي مدينة وُلد الرب يسوع المسيح؟',
            'الدرجة': 1,
            'خيار 1': 'الناصرة',
            'خيار 2': 'بيت لحم',
            'خيار 3': 'أورشليم',
            'خيار 4': 'كفر ناحوم',
            'الإجابة': '2',
            'الشرح': 'متى 2: 1',
          },
          {
            'النوع': 'true_false',
            'السؤال': 'إنجيل متى هو أول إنجيل في العهد الجديد',
            'الدرجة': 1,
            'خيار 1': '',
            'خيار 2': '',
            'خيار 3': '',
            'خيار 4': '',
            'الإجابة': 'صح',
            'الشرح': '',
          },
        ];
        const ws = XLSX.utils.json_to_sheet(rows);
        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, ws, 'الأسئلة');
        XLSX.writeFile(wb, fallbackFileName || 'competitions-questions-template.xlsx');
        return;
      }
      throw new CompetitionsApiError(
        'تصدير التقارير المتقدمة من الخادم غير متاح على الاستضافة الثابتة (GitHub Pages). شغّل الموقع على خادم Node لتفعيل التصدير الكامل.',
        501
      );
    }
    const headers: Record<string, string> = {
      'X-Requested-With': 'StAugustinosCompetitions',
    };
    if (inMemoryBearerToken) {
      headers['Authorization'] = `Bearer ${inMemoryBearerToken}`;
    }
    if (inMemoryGateToken) {
      headers['X-Competitions-Gate'] = inMemoryGateToken;
    }
    const res = await fetch(`/api/competitions${path}`, {
      headers,
      credentials: 'include',
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({ error: 'تعذر تحميل الملف.' }));
      throw new CompetitionsApiError(err.error || 'تعذر تحميل الملف.', res.status, {
        gateLocked: Boolean(err?.gateLocked),
      });
    }
    const blob = await res.blob();
    const disposition = res.headers.get('Content-Disposition') || '';
    const match = disposition.match(/filename="([^"]+)"/);
    const filename = match?.[1] || fallbackFileName;
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  },
};
