export type CompetitionRole = 'admin' | 'participant';

export type CompetitionStatus = 'draft' | 'published' | 'unpublished' | 'archived';

export type CompetitionSeriesStatus = 'active' | 'archived';

/**
 * Active question types supported across the competitions system.
 * 'essay' is reserved in the schema for future manually-graded long essays.
 */
export type CompetitionQuestionType = 'mcq' | 'true_false' | 'table_matching' | 'text';

export type FutureQuestionType = CompetitionQuestionType | 'essay';

export type AttemptSource = 'website' | 'google_forms';

export type AttemptStatus = 'in_progress' | 'completed' | 'imported' | 'recalculated';

export type SupportTicketType =
  | 'forgot_password'
  | 'login_issue'
  | 'site_error'
  | 'question_error'
  | 'other';

export type SupportTicketStatus = 'new' | 'in_progress' | 'resolved';

export interface CompetitionUser {
  id: string;
  fullName: string;
  phone: string; // canonical normalized phone (used as primary login identifier)
  rawPhone: string;
  email?: string;
  passwordHash: string; // scrypt salt:hash (never sent to client)
  role: CompetitionRole;
  isPrimaryAdmin?: boolean;
  isActive: boolean;
  isImportedPlaceholder?: boolean; // true until a user registers with this phone number
  createdAt: string;
  updatedAt: string;
}

export interface CompetitionUserPublic {
  id: string;
  fullName: string;
  phone: string;
  rawPhone: string;
  email?: string;
  role: CompetitionRole;
  isPrimaryAdmin?: boolean;
  isActive: boolean;
  isImportedPlaceholder?: boolean;
  createdAt: string;
  attemptCount?: number;
}

export interface CompetitionSeries {
  id: string;
  title: string;
  description: string;
  sortOrder: number;
  status: CompetitionSeriesStatus;
  createdAt: string;
  updatedAt: string;
}

export interface CompetitionPart {
  id: string;
  seriesId: string;
  title: string;
  partNumber: number;
  description: string;
  slug: string;
  status: CompetitionStatus;
  maxAttempts: number; // default 1
  showCorrectAnswersAfterSubmit: boolean; // default true
  timerMinutes: number | null; // null = no timer
  publishedAt: string | null;
  createdAt: string;
  updatedAt: string;
  isImportedArchive?: boolean;
  coverImageUrl?: string;
  // Anti-cheating controls (configurable per competition)
  antiCheatEnabled?: boolean;
  aiAntiCheatEnabled?: boolean;
  antiCheatMaxViolations?: number; // default 1 (immediate lock on violation)
}

export interface McqOption {
  id: string;
  text: string;
}

export interface TableMatchingChoice {
  id: string;
  text: string;
}

export interface TableMatchingRow {
  id: string;
  prompt: string;
  correctChoiceId: string;
}

export interface CompetitionQuestion {
  id: string;
  competitionId: string;
  type: CompetitionQuestionType;
  text: string;
  points: number;
  sortOrder: number;
  explanation?: string;
  imageUrl?: string;
  imageWidthPercent?: number; // 20..100, default 70
  imageMaxHeightPx?: number; // 120..900, default 360
  imageFit?: 'contain' | 'cover'; // default 'contain'
  // For MCQ:
  allowMultiple?: boolean;
  options?: McqOption[];
  correctOptionIds?: string[];
  // For True / False:
  correctBoolean?: boolean;
  // For Table / Matching:
  choices?: TableMatchingChoice[];
  rows?: TableMatchingRow[];
  partialCredit?: boolean; // true = points split evenly per row; false = all-or-nothing
  // For Written / Text Answer:
  correctText?: string;
  acceptedAnswers?: string[];
  textPlaceholder?: string;
  createdAt: string;
  updatedAt: string;
}

/**
 * Sanitized question sent to participants during an active attempt or preview without answers.
 */
export interface PublicCompetitionQuestion {
  id: string;
  competitionId: string;
  type: CompetitionQuestionType;
  text: string;
  points: number;
  sortOrder: number;
  imageUrl?: string;
  imageWidthPercent?: number;
  imageMaxHeightPx?: number;
  imageFit?: 'contain' | 'cover';
  allowMultiple?: boolean;
  options?: McqOption[];
  choices?: TableMatchingChoice[];
  rows?: Array<{ id: string; prompt: string }>;
  partialCredit?: boolean;
  textPlaceholder?: string;
}

export type SubmittedAnswerValue =
  | { type: 'mcq'; selectedOptionIds: string[] }
  | { type: 'true_false'; selectedBoolean: boolean | null }
  | { type: 'table_matching'; rowSelections: Record<string, string> }
  | { type: 'text'; textAnswer: string };

export interface QuestionSnapshot {
  questionId: string;
  type: CompetitionQuestionType;
  text: string;
  points: number;
  sortOrder: number;
  explanation?: string;
  imageUrl?: string;
  imageWidthPercent?: number;
  imageMaxHeightPx?: number;
  imageFit?: 'contain' | 'cover';
  allowMultiple?: boolean;
  options?: McqOption[];
  correctOptionIds?: string[];
  correctBoolean?: boolean;
  choices?: TableMatchingChoice[];
  rows?: TableMatchingRow[];
  partialCredit?: boolean;
  correctText?: string;
  acceptedAnswers?: string[];
  textPlaceholder?: string;
}

export interface AttemptAnswerRecord {
  questionId: string;
  answer: SubmittedAnswerValue | null;
  earnedPoints: number;
  maxPoints: number;
  isCorrect: boolean;
  isPartiallyCorrect?: boolean;
  snapshot: QuestionSnapshot;
  // For imported Google Forms rows when question breakdown exists
  importedLabel?: string;
  importedResponse?: string;
}

export interface CompetitionAttempt {
  id: string;
  userId: string;
  userFullName: string;
  userPhone: string;
  competitionId: string;
  competitionTitle: string;
  seriesId: string;
  seriesTitle: string;
  score: number;
  totalPoints: number;
  percentage: number;
  exactPercentage?: number;
  stars?: number; // 1 to 5 computed from exact unrounded percentage
  correctCount: number;
  wrongCount: number;
  unansweredCount: number;
  startedAt: string;
  submittedAt: string | null;
  durationSeconds: number | null;
  source: AttemptSource;
  status: AttemptStatus;
  draftAnswers: Record<string, SubmittedAnswerValue>;
  answers: AttemptAnswerRecord[];
  lastSavedAt: string;
  recalculatedAt?: string;
  importBatchId?: string;
  submissionToken?: string;
  // Anti-cheating & AI anomaly tracking
  antiCheatLocked?: boolean;
  antiCheatLockedAt?: string | null;
  antiCheatLockReason?: string;
  antiCheatViolations?: AntiCheatViolation[];
  aiCheatRiskScore?: number; // 0..100
  aiCheatRiskLevel?: AntiCheatRiskLevel;
  aiCheatFlags?: string[];
}

export type AntiCheatViolationType =
  | 'tab_hidden'
  | 'window_blur'
  | 'page_leave'
  | 'copy_attempt'
  | 'paste_attempt'
  | 'cut_attempt'
  | 'context_menu'
  | 'shortcut_blocked'
  | 'split_screen_resize'
  | 'ai_extension_detected'
  | 'rapid_paste_burst'
  | 'synthetic_input'
  | 'suspicious_speed'
  | 'fullscreen_exit';

export type AntiCheatRiskLevel = 'low' | 'medium' | 'high' | 'critical';

export interface AntiCheatViolation {
  id: string;
  type: AntiCheatViolationType;
  label: string;
  detail?: string;
  timestamp: string;
  questionIndex?: number;
  severity: AntiCheatRiskLevel;
  source: 'general' | 'ai';
}

export interface SupportTicket {
  id: string;
  userId?: string;
  fullName: string;
  phone: string;
  type: SupportTicketType;
  message: string;
  status: SupportTicketStatus;
  adminNote?: string;
  createdAt: string;
  updatedAt: string;
}

export interface AuditLogEntry {
  id: string;
  actorId: string;
  actorName: string;
  actorRole: CompetitionRole;
  action: string;
  entityType:
    | 'series'
    | 'competition'
    | 'question'
    | 'attempt'
    | 'user'
    | 'support'
    | 'import'
    | 'export'
    | 'settings';
  entityId: string;
  entityTitle: string;
  details: string;
  createdAt: string;
}

export interface ImportBatchRecord {
  id: string;
  source:
    | 'google_forms_results'
    | 'questions_template'
    | 'google_forms_url'
    | 'pdf_ai'
    | 'camera_ai'
    | 'word_doc'
    | 'plain_text';
  fileName: string;
  competitionId: string;
  competitionTitle: string;
  successCount: number;
  failedCount: number;
  skippedCount: number;
  importedByName: string;
  createdAt: string;
  notes?: string;
}

export interface ExtractedQuestionDraft {
  tempId: string;
  type: CompetitionQuestionType;
  text: string;
  points: number;
  explanation?: string;
  allowMultiple?: boolean;
  options?: McqOption[];
  correctOptionIds?: string[];
  correctBoolean?: boolean;
  choices?: TableMatchingChoice[];
  rows?: TableMatchingRow[];
  partialCredit?: boolean;
  correctText?: string;
  acceptedAnswers?: string[];
  textPlaceholder?: string;
  needsAnswerReview?: boolean;
  warning?: string;
}

export interface SmartImportExtractionResult {
  sourceType: 'google_forms_url' | 'pdf_ai' | 'camera_ai' | 'word_doc' | 'plain_text';
  sourceLabel: string;
  suggestedTitle: string;
  suggestedDescription: string;
  questions: ExtractedQuestionDraft[];
  warnings: string[];
}

export interface CompetitionsSettings {
  supportWhatsAppNumber: string; // empty string => hide WhatsApp button, show internal form only
  supportWelcomeText: string;
}

export interface CompetitionsDatabase {
  version: number;
  updatedAt?: string;
  adminClaimed: boolean;
  series: CompetitionSeries[];
  competitions: CompetitionPart[];
  questions: CompetitionQuestion[];
  users: CompetitionUser[];
  attempts: CompetitionAttempt[];
  supportTickets: SupportTicket[];
  auditLogs: AuditLogEntry[];
  imports: ImportBatchRecord[];
  settings: CompetitionsSettings;
  settingsUpdatedAt?: string;
  deletedIds?: Record<string, string>;
}

export interface CompetitionSessionRecord {
  tokenHash: string;
  userId: string;
  role: CompetitionRole;
  createdAt: string;
  expiresAt: string;
}

export interface PublishValidationIssue {
  questionId?: string;
  questionIndex?: number;
  message: string;
}

export interface PublicCompetitionSummary extends CompetitionPart {
  seriesTitle: string;
  questionCount: number;
  totalPoints: number;
  userAttemptsCount: number;
  userBestScore: number | null;
  userBestPercentage: number | null;
  userBestExactPercentage: number | null;
  userBestStars: number | null;
  userLastAttemptId: string | null;
  userHasInProgress: boolean;
  userCanStart: boolean;
  userStatus: 'not_started' | 'in_progress' | 'completed';
}
