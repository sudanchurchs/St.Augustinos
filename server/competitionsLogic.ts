import crypto from 'node:crypto';
import type {
  AttemptAnswerRecord,
  CompetitionAttempt,
  CompetitionPart,
  CompetitionQuestion,
  PublicCompetitionQuestion,
  PublishValidationIssue,
  QuestionSnapshot,
  SubmittedAnswerValue,
} from '../src/types/competitions.ts';
import {
  buildCompetitionSlug,
  computeExactPercentage,
  computeStarRating,
  getCompetitionSlugAliases,
  getEncouragingMessageByStars,
  isWrittenAnswerCorrect,
} from '../src/utils/competitionsShared.ts';

export {
  buildCompetitionSlug,
  computeExactPercentage,
  computeStarRating,
  getCompetitionSlugAliases,
  getEncouragingMessageByStars,
};

/**
 * Normalizes Arabic & Persian digits to ASCII digits.
 */
export function normalizeDigits(value: string): string {
  return String(value ?? '')
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0));
}

/**
 * Normalizes Arabic & Latin names for unambiguous login matching:
 * strips bidi marks & diacritics, unifies أ/إ/آ/ٱ -> ا, ة -> ه, ى -> ي, collapses spaces, lowercases.
 */
export function normalizeCompetitionName(value: string): string {
  return String(value ?? '')
    .replace(/[\u200B-\u200F\u202A-\u202E\u2066-\u2069]/g, '')
    .replace(/\u00A0/g, ' ')
    .replace(/[\u064B-\u065F\u0670]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

/**
 * Validates that a user provided a tripartite full name (at least 3 space-separated parts).
 */
export function validateTripartiteCompetitionName(
  rawName: string
): { ok: true; clean: string; normalized: string } | { ok: false; error: string } {
  const clean = String(rawName ?? '')
    .replace(/[\u200B-\u200F\u202A-\u202E\u2066-\u2069]/g, '')
    .replace(/\u00A0/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!clean) {
    return { ok: false, error: 'يرجى إدخال الاسم الثلاثي كاملاً.' };
  }
  const parts = clean.split(' ').filter((p) => p.length > 0);
  if (parts.length < 3) {
    return { ok: false, error: 'يرجى إدخال الاسم الثلاثي كاملاً (3 أسماء على الأقل).' };
  }
  if (parts.some((p) => p.length < 2)) {
    return { ok: false, error: 'يرجى التأكد من كتابة كل جزء من الاسم الثلاثي بشكل صحيح.' };
  }
  return { ok: true, clean, normalized: normalizeCompetitionName(clean) };
}

/**
 * Validates an admin account name. Admins are explicitly exempt from the
 * tripartite (3-part) name rule required for participant accounts.
 */
export function validateCompetitionAdminName(
  rawName: string
): { ok: true; clean: string; normalized: string } | { ok: false; error: string } {
  const clean = String(rawName ?? '')
    .replace(/[\u200B-\u200F\u202A-\u202E\u2066-\u2069]/g, '')
    .replace(/\u00A0/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!clean) {
    return { ok: false, error: 'يرجى إدخال اسم حساب الأدمن.' };
  }
  if (clean.length < 2) {
    return { ok: false, error: 'يرجى كتابة اسم واضح لحساب الأدمن (حرفين على الأقل).' };
  }
  return { ok: true, clean, normalized: normalizeCompetitionName(clean) };
}

/**
 * Normalizes and validates phone numbers (supports Egypt +20/01... and Sudan +249/09... and general 8-15 digit numbers).
 * Returns canonical digits string used as unique login identifier.
 */
export function normalizeAndValidateCompetitionPhone(
  rawPhone: string
): { ok: true; canonical: string; display: string } | { ok: false; error: string } {
  const cleaned = normalizeDigits(rawPhone).replace(/[\u200B-\u200F\u202A-\u202E\u2066-\u2069]/g, '').trim();
  if (!cleaned) {
    return { ok: false, error: 'يرجى إدخال رقم التليفون' };
  }
  const hasPlus = cleaned.startsWith('+');
  const digits = cleaned.replace(/\D/g, '');
  if (!digits) {
    return { ok: false, error: 'رقم التليفون يجب أن يحتوي على أرقام صحيحة' };
  }

  // Sudan (+249 / 00249 / 249 / 09xxxxxxxx)
  if (digits.startsWith('00249')) {
    const local = digits.slice(5).replace(/^0/, '');
    if (local.length !== 9) {
      return { ok: false, error: `رقم الهاتف السوداني غير صحيح — يجب إدخال 9 أرقام بعد +249 (المدخل ${local.length})` };
    }
    return { ok: true, canonical: `249${local}`, display: `+249${local}` };
  }
  if (digits.startsWith('249')) {
    const local = digits.slice(3).replace(/^0/, '');
    if (local.length !== 9) {
      return { ok: false, error: `رقم الهاتف السوداني غير صحيح — يجب إدخال 9 أرقام بعد +249 (المدخل ${local.length})` };
    }
    return { ok: true, canonical: `249${local}`, display: `+249${local}` };
  }
  if (digits.length === 10 && digits.startsWith('09')) {
    const local = digits.slice(1);
    return { ok: true, canonical: `249${local}`, display: `+249${local}` };
  }

  // Egypt (+20 / 0020 / 20 / 01xxxxxxxxx)
  if (digits.startsWith('0020')) {
    const local = digits.slice(4).replace(/^0/, '');
    if (local.length !== 10) {
      return { ok: false, error: `رقم الهاتف المصري غير صحيح — يجب إدخال 10 أرقام بعد +20 (المدخل ${local.length})` };
    }
    return { ok: true, canonical: `20${local}`, display: `+20${local}` };
  }
  if (digits.startsWith('20') && (hasPlus || digits.length >= 11)) {
    const local = digits.slice(2).replace(/^0/, '');
    if (local.length !== 10) {
      return { ok: false, error: `رقم الهاتف المصري غير صحيح — يجب إدخال 10 أرقام بعد +20 (المدخل ${local.length})` };
    }
    return { ok: true, canonical: `20${local}`, display: `+20${local}` };
  }
  if (digits.startsWith('01')) {
    if (digits.length !== 11) {
      return { ok: false, error: `رقم الهاتف المصري يجب أن يتكون من 11 رقماً (المدخل ${digits.length})` };
    }
    const local = digits.slice(1);
    return { ok: true, canonical: `20${local}`, display: `+20${local}` };
  }
  if (digits.length === 10 && digits.startsWith('1')) {
    return { ok: true, canonical: `20${digits}`, display: `+20${digits}` };
  }

  // Fallback for other international numbers (e.g. Gulf/Europe)
  if (digits.length < 8 || digits.length > 15) {
    return { ok: false, error: 'رقم التليفون غير صحيح — يرجى التأكد من عدد الأرقام (مثال: 01XXXXXXXXX أو +2499XXXXXXXX)' };
  }
  return { ok: true, canonical: digits, display: hasPlus ? `+${digits}` : digits };
}

/**
 * Generates a clean URL slug from an input string.
 */
export function sanitizeSlug(raw: string): string {
  const normalized = normalizeDigits(raw)
    .toLowerCase()
    .trim()
    .replace(/['"`]/g, '')
    .replace(/[^\p{L}\p{N}\s-]/gu, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '');
  return normalized;
}

export function isValidSlug(slug: string): boolean {
  const clean = slug.trim();
  if (clean.length < 2 || clean.length > 80) return false;
  if (clean === 'admin' || clean === 'account' || clean === 'login' || clean === 'support') return false;
  return /^[a-z0-9\u0600-\u06FF]+(?:-[a-z0-9\u0600-\u06FF]+)*$/i.test(clean);
}

/**
 * Hashes a password using scrypt with a unique random 16-byte salt.
 */
export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

/**
 * Verifies a password against a stored `salt:hash` using timingSafeEqual.
 */
export function verifyPassword(password: string, storedHash: string): boolean {
  if (!password || !storedHash || !storedHash.includes(':')) return false;
  const idx = storedHash.indexOf(':');
  if (idx <= 0) return false;
  const salt = storedHash.slice(0, idx);
  const expectedHex = storedHash.slice(idx + 1);
  if (!salt || !expectedHex || expectedHex.includes(':')) return false;
  try {
    // Support accounts synced from the static GitHub Pages client store (local_*/st_aug_*:sha256hex)
    if (
      (salt.startsWith('local_') || salt.startsWith('st_aug_')) &&
      /^[0-9a-f]{64}$/i.test(expectedHex)
    ) {
      const derived = crypto.createHash('sha256').update(`${salt}:${password}`).digest();
      const expected = Buffer.from(expectedHex, 'hex');
      if (derived.length !== expected.length) return false;
      return crypto.timingSafeEqual(derived, expected);
    }
    const derived = crypto.scryptSync(password, salt, 64);
    const expected = Buffer.from(expectedHex, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

export function hashSessionToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export function generateSessionToken(): string {
  return crypto.randomBytes(32).toString('hex');
}

export function createEntityId(prefix: string): string {
  return `${prefix}-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;
}

/**
 * Validates that a competition is complete and ready to publish.
 */
export function validateCompetitionForPublish(
  competition: Pick<CompetitionPart, 'title' | 'slug'>,
  questions: CompetitionQuestion[]
): PublishValidationIssue[] {
  const issues: PublishValidationIssue[] = [];

  if (!competition.title || !competition.title.trim()) {
    issues.push({ message: 'يجب إدخال عنوان المسابقة قبل النشر.' });
  }

  if (!competition.slug || !isValidSlug(competition.slug)) {
    issues.push({ message: 'الرابط المختصر (Slug) غير صالح أو محجوز. يرجى اختيار رابط واضح مثل matthew-1 أو luke-1.' });
  }

  if (!questions || questions.length === 0) {
    issues.push({ message: 'لا يمكن نشر مسابقة فارغة — أضف سؤالاً واحداً على الأقل.' });
    return issues;
  }

  const ordered = [...questions].sort((a, b) => a.sortOrder - b.sortOrder);

  ordered.forEach((q, index) => {
    const qLabel = `السؤال ${index + 1}`;
    if (!q.text || !q.text.trim()) {
      issues.push({ questionId: q.id, questionIndex: index + 1, message: `${qLabel}: نص السؤال فارغ.` });
    }
    if (!Number.isFinite(q.points) || q.points <= 0) {
      issues.push({ questionId: q.id, questionIndex: index + 1, message: `${qLabel}: يجب أن تكون درجة السؤال أكبر من صفر.` });
    }

    if (q.type === 'mcq') {
      const options = q.options ?? [];
      if (options.length < 2) {
        issues.push({ questionId: q.id, questionIndex: index + 1, message: `${qLabel}: سؤال الاختيار من متعدد يحتاج اختيارين على الأقل.` });
      }
      if (options.some((o) => !o.text || !o.text.trim())) {
        issues.push({ questionId: q.id, questionIndex: index + 1, message: `${qLabel}: توجد اختيارات فارغة.` });
      }
      const validIds = new Set(options.map((o) => o.id));
      const correctIds = (q.correctOptionIds ?? []).filter((id) => validIds.has(id));
      if (correctIds.length === 0) {
        issues.push({ questionId: q.id, questionIndex: index + 1, message: `${qLabel}: لم يتم تحديد الإجابة الصحيحة.` });
      }
    } else if (q.type === 'true_false') {
      if (typeof q.correctBoolean !== 'boolean') {
        issues.push({ questionId: q.id, questionIndex: index + 1, message: `${qLabel}: يجب تحديد الإجابة الصحيحة (صح أو خطأ).` });
      }
    } else if (q.type === 'table_matching') {
      const choices = q.choices ?? [];
      const rows = q.rows ?? [];
      if (choices.length < 2) {
        issues.push({ questionId: q.id, questionIndex: index + 1, message: `${qLabel}: سؤال الجدول/التوصيل يحتاج اختيارين على الأقل في القائمة.` });
      }
      if (choices.some((c) => !c.text || !c.text.trim())) {
        issues.push({ questionId: q.id, questionIndex: index + 1, message: `${qLabel}: توجد اختيارات فارغة في قائمة سؤال الجدول.` });
      }
      if (rows.length === 0) {
        issues.push({ questionId: q.id, questionIndex: index + 1, message: `${qLabel}: يجب إضافة صف واحد على الأقل في سؤال الجدول.` });
      }
      const validChoiceIds = new Set(choices.map((c) => c.id));
      rows.forEach((r, rIdx) => {
        if (!r.prompt || !r.prompt.trim()) {
          issues.push({ questionId: q.id, questionIndex: index + 1, message: `${qLabel} (الصف ${rIdx + 1}): نص الصف فارغ.` });
        }
        if (!r.correctChoiceId || !validChoiceIds.has(r.correctChoiceId)) {
          issues.push({ questionId: q.id, questionIndex: index + 1, message: `${qLabel} (الصف ${rIdx + 1}): لم يتم تحديد الإجابة الصحيحة.` });
        }
      });
    } else if (q.type === 'text') {
      if (!q.correctText || !q.correctText.trim()) {
        issues.push({ questionId: q.id, questionIndex: index + 1, message: `${qLabel}: يجب كتابة الإجابة الصحيحة النموذجية للسؤال الكتابي.` });
      }
    }
  });

  return issues;
}

/**
 * Strips all correct-answer fields and explanations before sending questions to a participant during quiz play.
 */
export function sanitizeQuestionForParticipant(q: CompetitionQuestion): PublicCompetitionQuestion {
  const base: PublicCompetitionQuestion = {
    id: q.id,
    competitionId: q.competitionId,
    type: q.type,
    text: q.text,
    points: q.points,
    sortOrder: q.sortOrder,
    imageUrl: q.imageUrl,
    imageWidthPercent: q.imageUrl ? q.imageWidthPercent : undefined,
    imageMaxHeightPx: q.imageUrl ? q.imageMaxHeightPx : undefined,
    imageFit: q.imageUrl ? q.imageFit : undefined,
  };
  if (q.type === 'mcq') {
    base.allowMultiple = Boolean(q.allowMultiple);
    base.options = (q.options ?? []).map((o) => ({ id: o.id, text: o.text }));
  } else if (q.type === 'table_matching') {
    base.partialCredit = q.partialCredit !== false;
    base.choices = (q.choices ?? []).map((c) => ({ id: c.id, text: c.text }));
    base.rows = (q.rows ?? []).map((r) => ({ id: r.id, prompt: r.prompt }));
  } else if (q.type === 'text') {
    if (q.textPlaceholder) base.textPlaceholder = q.textPlaceholder;
  }
  return base;
}

/**
 * Builds an immutable snapshot of a question at grading time.
 */
export function buildQuestionSnapshot(q: CompetitionQuestion): QuestionSnapshot {
  return {
    questionId: q.id,
    type: q.type,
    text: q.text,
    points: q.points,
    sortOrder: q.sortOrder,
    explanation: q.explanation,
    imageUrl: q.imageUrl,
    imageWidthPercent: q.imageUrl ? q.imageWidthPercent : undefined,
    imageMaxHeightPx: q.imageUrl ? q.imageMaxHeightPx : undefined,
    imageFit: q.imageUrl ? q.imageFit : undefined,
    allowMultiple: q.allowMultiple,
    options: q.options ? q.options.map((o) => ({ ...o })) : undefined,
    correctOptionIds: q.correctOptionIds ? [...q.correctOptionIds] : undefined,
    correctBoolean: q.correctBoolean,
    choices: q.choices ? q.choices.map((c) => ({ ...c })) : undefined,
    rows: q.rows ? q.rows.map((r) => ({ ...r })) : undefined,
    partialCredit: q.partialCredit,
    correctText: q.correctText,
    acceptedAnswers: q.acceptedAnswers ? [...q.acceptedAnswers] : undefined,
    textPlaceholder: q.textPlaceholder,
  };
}

function roundPoints(value: number): number {
  return Math.round(value * 100) / 100;
}

export function isAnswerProvided(answer: SubmittedAnswerValue | null | undefined): boolean {
  if (!answer) return false;
  if (answer.type === 'mcq') {
    return Array.isArray(answer.selectedOptionIds) && answer.selectedOptionIds.length > 0;
  }
  if (answer.type === 'true_false') {
    return typeof answer.selectedBoolean === 'boolean';
  }
  if (answer.type === 'table_matching') {
    if (!answer.rowSelections || typeof answer.rowSelections !== 'object') return false;
    return Object.values(answer.rowSelections).some((v) => Boolean(v));
  }
  if (answer.type === 'text') {
    return String(answer.textAnswer ?? '').trim().length > 0;
  }
  return false;
}

/**
 * Grades a single question purely on the server.
 */
export function gradeSingleQuestion(
  question: CompetitionQuestion,
  rawAnswer: SubmittedAnswerValue | null | undefined
): { earnedPoints: number; maxPoints: number; isCorrect: boolean; isPartiallyCorrect: boolean; answered: boolean } {
  const maxPoints = roundPoints(Math.max(0, Number(question.points) || 0));
  const answered = isAnswerProvided(rawAnswer);

  if (!answered || !rawAnswer) {
    return { earnedPoints: 0, maxPoints, isCorrect: false, isPartiallyCorrect: false, answered: false };
  }

  if (question.type === 'mcq' && rawAnswer.type === 'mcq') {
    const expected = Array.from(new Set(question.correctOptionIds ?? [])).sort();
    const selected = Array.from(new Set(rawAnswer.selectedOptionIds ?? [])).sort();
    const exactMatch =
      expected.length > 0 &&
      expected.length === selected.length &&
      expected.every((val, i) => val === selected[i]);
    return {
      earnedPoints: exactMatch ? maxPoints : 0,
      maxPoints,
      isCorrect: exactMatch,
      isPartiallyCorrect: false,
      answered: true,
    };
  }

  if (question.type === 'true_false' && rawAnswer.type === 'true_false') {
    const isCorrect =
      typeof question.correctBoolean === 'boolean' &&
      typeof rawAnswer.selectedBoolean === 'boolean' &&
      rawAnswer.selectedBoolean === question.correctBoolean;
    return {
      earnedPoints: isCorrect ? maxPoints : 0,
      maxPoints,
      isCorrect,
      isPartiallyCorrect: false,
      answered: true,
    };
  }

  if (question.type === 'table_matching' && rawAnswer.type === 'table_matching') {
    const rows = question.rows ?? [];
    if (rows.length === 0) {
      return { earnedPoints: 0, maxPoints, isCorrect: false, isPartiallyCorrect: false, answered: true };
    }
    const selections = rawAnswer.rowSelections ?? {};
    let correctRows = 0;
    for (const row of rows) {
      if (selections[row.id] && selections[row.id] === row.correctChoiceId) {
        correctRows += 1;
      }
    }
    const allCorrect = correctRows === rows.length;
    const partialCredit = question.partialCredit !== false;
    const earnedPoints = partialCredit
      ? roundPoints((correctRows / rows.length) * maxPoints)
      : allCorrect
      ? maxPoints
      : 0;
    return {
      earnedPoints,
      maxPoints,
      isCorrect: allCorrect,
      isPartiallyCorrect: partialCredit && correctRows > 0 && !allCorrect,
      answered: true,
    };
  }

  if (question.type === 'text' && rawAnswer.type === 'text') {
    const isCorrect = isWrittenAnswerCorrect(
      rawAnswer.textAnswer,
      question.correctText,
      question.acceptedAnswers
    );
    return {
      earnedPoints: isCorrect ? maxPoints : 0,
      maxPoints,
      isCorrect,
      isPartiallyCorrect: false,
      answered: true,
    };
  }

  return { earnedPoints: 0, maxPoints, isCorrect: false, isPartiallyCorrect: false, answered: true };
}

/**
 * Grades an entire set of questions and answers.
 */
export function gradeAttempt(
  questions: CompetitionQuestion[],
  answerMap: Record<string, SubmittedAnswerValue | undefined>
): {
  score: number;
  totalPoints: number;
  percentage: number;
  exactPercentage: number;
  stars: 1 | 2 | 3 | 4 | 5;
  correctCount: number;
  wrongCount: number;
  unansweredCount: number;
  answers: AttemptAnswerRecord[];
} {
  const ordered = [...questions].sort((a, b) => a.sortOrder - b.sortOrder);
  let score = 0;
  let totalPoints = 0;
  let correctCount = 0;
  let wrongCount = 0;
  let unansweredCount = 0;
  const answers: AttemptAnswerRecord[] = [];

  for (const q of ordered) {
    const submitted = answerMap[q.id] ?? null;
    const graded = gradeSingleQuestion(q, submitted);
    score += graded.earnedPoints;
    totalPoints += graded.maxPoints;
    if (!graded.answered) {
      unansweredCount += 1;
      wrongCount += 1;
    } else if (graded.isCorrect) {
      correctCount += 1;
    } else {
      wrongCount += 1;
    }

    answers.push({
      questionId: q.id,
      answer: submitted,
      earnedPoints: graded.earnedPoints,
      maxPoints: graded.maxPoints,
      isCorrect: graded.isCorrect,
      isPartiallyCorrect: graded.isPartiallyCorrect,
      snapshot: buildQuestionSnapshot(q),
    });
  }

  const roundedScore = roundPoints(score);
  const roundedTotal = roundPoints(totalPoints);
  const exactPercentage = computeExactPercentage(roundedScore, roundedTotal);
  const percentage = Math.round(exactPercentage);
  const stars = computeStarRating(exactPercentage);

  return {
    score: roundedScore,
    totalPoints: roundedTotal,
    percentage,
    exactPercentage,
    stars,
    correctCount,
    wrongCount,
    unansweredCount,
    answers,
  };
}

/**
 * Recalculates an existing completed/recalculated website attempt against updated questions.
 * Preserves the participant's submitted answers and updates scores and snapshot metadata.
 */
export function recalculateAttemptAgainstQuestions(
  attempt: CompetitionAttempt,
  currentQuestions: CompetitionQuestion[],
  nowIso: string
): CompetitionAttempt {
  if (attempt.source !== 'website' || attempt.status === 'in_progress') {
    return attempt;
  }
  const answerMap: Record<string, SubmittedAnswerValue | undefined> = { ...attempt.draftAnswers };
  for (const rec of attempt.answers) {
    if (rec.answer && !answerMap[rec.questionId]) {
      answerMap[rec.questionId] = rec.answer;
    }
  }
  const graded = gradeAttempt(currentQuestions, answerMap);
  return {
    ...attempt,
    score: graded.score,
    totalPoints: graded.totalPoints,
    percentage: graded.percentage,
    exactPercentage: graded.exactPercentage,
    stars: graded.stars,
    correctCount: graded.correctCount,
    wrongCount: graded.wrongCount,
    unansweredCount: graded.unansweredCount,
    answers: graded.answers,
    status: 'recalculated',
    recalculatedAt: nowIso,
  };
}

/**
 * Returns whether two questions differ in a way that affects grading or displayed correct answers.
 */
export function hasCorrectAnswerChanged(
  prev: CompetitionQuestion,
  next: Partial<CompetitionQuestion>
): boolean {
  if (next.points !== undefined && Number(next.points) !== Number(prev.points)) return true;
  if (next.type !== undefined && next.type !== prev.type) return true;
  if (prev.type === 'mcq') {
    if (next.correctOptionIds !== undefined) {
      const a = [...(prev.correctOptionIds ?? [])].sort().join('|');
      const b = [...(next.correctOptionIds ?? [])].sort().join('|');
      if (a !== b) return true;
    }
    if (next.allowMultiple !== undefined && Boolean(next.allowMultiple) !== Boolean(prev.allowMultiple)) {
      return true;
    }
  } else if (prev.type === 'true_false') {
    if (next.correctBoolean !== undefined && next.correctBoolean !== prev.correctBoolean) return true;
  } else if (prev.type === 'table_matching') {
    if (next.partialCredit !== undefined && Boolean(next.partialCredit) !== Boolean(prev.partialCredit)) {
      return true;
    }
    if (next.rows !== undefined) {
      const a = (prev.rows ?? []).map((r) => `${r.id}:${r.correctChoiceId}`).sort().join('|');
      const b = (next.rows ?? []).map((r) => `${r.id}:${r.correctChoiceId}`).sort().join('|');
      if (a !== b) return true;
    }
  } else if (prev.type === 'text') {
    if (next.correctText !== undefined && String(next.correctText).trim() !== String(prev.correctText ?? '').trim()) {
      return true;
    }
    if (next.acceptedAnswers !== undefined) {
      const a = (prev.acceptedAnswers ?? []).map((x) => x.trim()).sort().join('|');
      const b = (next.acceptedAnswers ?? []).map((x) => x.trim()).sort().join('|');
      if (a !== b) return true;
    }
  }
  return false;
}

export function getEncouragingMessage(percentage: number): { title: string; body: string } {
  if (percentage >= 90) {
    return {
      title: 'ممتاز ومبارك! أداء استثنائي 🌟',
      body: 'واضح اجتهادك وعمق دراستك للكلمة. استمر في النمو والخدمة المباركة.',
    };
  }
  if (percentage >= 75) {
    return {
      title: 'أحسنت جداً! نتيجة رائعة ✨',
      body: 'إجابتك متميزة ومبشرة. راجع الأسئلة التي فاتتك لتصل للدرجة الكاملة في الجزء القادم.',
    };
  }
  if (percentage >= 50) {
    return {
      title: 'بداية طيبة! استمر في المحاولة 💪',
      body: 'مجهود جميل في دراسة الكتاب المقدس. قراءة بسيطة إضافية وستحقق نتيجة أعلى بكثير.',
    };
  }
  return {
    title: 'شكراً لمشاركتك! الفرصة أمامك دائماً 🙏',
    body: 'الأهم هو المثابرة ومحبة الكلمة. راجع الأصحاحات وشارك في الأجزاء القادمة بثقة أكبر.',
  };
}

export function formatDurationArabic(seconds: number | null): string {
  if (seconds === null || !Number.isFinite(seconds) || seconds < 0) return '—';
  const total = Math.round(seconds);
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  if (mins === 0) return `${secs} ثانية`;
  if (secs === 0) return `${mins} دقيقة`;
  return `${mins} د ${secs} ث`;
}

/**
 * Parses a Google Forms score cell like "8 / 10", "8/10", "8", or "80%".
 */
export function parseGoogleFormScore(rawScore: string): { score: number; totalPoints: number | null } {
  const cleaned = normalizeDigits(String(rawScore ?? '')).trim();
  if (!cleaned) return { score: 0, totalPoints: null };
  const slashMatch = cleaned.match(/^(\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?)$/);
  if (slashMatch) {
    return {
      score: Number(slashMatch[1]),
      totalPoints: Number(slashMatch[2]),
    };
  }
  const pctMatch = cleaned.match(/^(\d+(?:\.\d+)?)\s*%$/);
  if (pctMatch) {
    return { score: Number(pctMatch[1]), totalPoints: 100 };
  }
  const numMatch = cleaned.match(/(\d+(?:\.\d+)?)/);
  if (numMatch) {
    return { score: Number(numMatch[1]), totalPoints: null };
  }
  return { score: 0, totalPoints: null };
}

/**
 * Parses rows from the question import Excel/CSV template into CompetitionQuestion drafts.
 * Expected Arabic columns: نوع السؤال، نص السؤال، الاختيارات، الإجابة الصحيحة، الدرجة، الشرح (اختياري)
 */
export interface ParsedTemplateQuestionRow {
  ok: true;
  question: Omit<CompetitionQuestion, 'id' | 'competitionId' | 'sortOrder' | 'createdAt' | 'updatedAt'>;
}
export interface FailedTemplateQuestionRow {
  ok: false;
  rowNumber: number;
  error: string;
}

export function parseQuestionsTemplateRows(
  rows: Array<Record<string, unknown>>
): { parsed: ParsedTemplateQuestionRow[]; errors: FailedTemplateQuestionRow[] } {
  const parsed: ParsedTemplateQuestionRow[] = [];
  const errors: FailedTemplateQuestionRow[] = [];

  rows.forEach((rawRow, idx) => {
    const rowNumber = idx + 2; // Excel row (1 = header)
    const getVal = (...keys: string[]): string => {
      for (const k of keys) {
        for (const [rk, rv] of Object.entries(rawRow)) {
          if (rk.trim().toLowerCase() === k.toLowerCase()) {
            return String(rv ?? '').trim();
          }
        }
      }
      return '';
    };

    const rawType = getVal('نوع السؤال', 'النوع', 'type').toLowerCase();
    const text = getVal('نص السؤال', 'السؤال', 'question', 'text');
    const rawOptions = getVal('الاختيارات', 'options');
    const rawCorrect = getVal('الإجابة الصحيحة', 'الاجابة الصحيحة', 'correct', 'answer');
    const rawPoints = normalizeDigits(getVal('الدرجة', 'points', 'score') || '1');
    const explanation = getVal('الشرح', 'explanation') || undefined;

    if (!text && !rawType) {
      return; // skip completely blank row
    }
    if (!text) {
      errors.push({ ok: false, rowNumber, error: 'نص السؤال فارغ' });
      return;
    }
    const points = Number(rawPoints);
    if (!Number.isFinite(points) || points <= 0) {
      errors.push({ ok: false, rowNumber, error: `الدرجة غير صالحة (${rawPoints})` });
      return;
    }

    if (
      rawType.includes('صح') ||
      rawType.includes('خطأ') ||
      rawType === 'true_false' ||
      rawType === 'tf'
    ) {
      const lc = rawCorrect.toLowerCase();
      const isTrue = ['صح', 'صحيح', 'true', '1', 'نعم', 'yes'].includes(lc);
      const isFalse = ['خطأ', 'خطا', 'غلط', 'false', '0', 'لا', 'no'].includes(lc);
      if (!isTrue && !isFalse) {
        errors.push({ ok: false, rowNumber, error: 'إجابة صح/خطأ غير واضحة (اكتب: صح أو خطأ)' });
        return;
      }
      parsed.push({
        ok: true,
        question: {
          type: 'true_false',
          text,
          points,
          correctBoolean: isTrue,
          explanation,
        },
      });
      return;
    }

    if (
      rawType.includes('كتاب') ||
      rawType.includes('مقالي') ||
      rawType.includes('نص') ||
      rawType === 'text' ||
      rawType === 'short_text'
    ) {
      const parts = rawCorrect
        .split(/[|؛]/)
        .map((s) => s.trim())
        .filter(Boolean);
      if (parts.length === 0) {
        errors.push({ ok: false, rowNumber, error: 'السؤال الكتابي يحتاج إجابة صحيحة نموذجية واحدة على الأقل' });
        return;
      }
      parsed.push({
        ok: true,
        question: {
          type: 'text',
          text,
          points,
          correctText: parts[0],
          acceptedAnswers: parts.slice(1).length > 0 ? parts.slice(1) : undefined,
          explanation,
        },
      });
      return;
    }

    if (
      rawType.includes('جدول') ||
      rawType.includes('توصيل') ||
      rawType.includes('matching') ||
      rawType.includes('table')
    ) {
      // Expected format:
      // Choices separated by | or ؛
      // Rows formatted as "prompt=>correctChoice" separated by | or line breaks
      const choiceParts = rawOptions
        .split(/[|؛\n]/)
        .map((s) => s.trim())
        .filter(Boolean);
      const rowPairs = rawCorrect
        .split(/[|؛\n]/)
        .map((s) => s.trim())
        .filter(Boolean);
      if (choiceParts.length < 2 || rowPairs.length === 0) {
        errors.push({
          ok: false,
          rowNumber,
          error: 'تنسيق سؤال الجدول غير مكتمل (الاختيارات مفصولة بـ | والصفوف بصيغة العنصر=>الإجابة مفصولة بـ |)',
        });
        return;
      }
      const choices = choiceParts.map((label, cIdx) => ({
        id: `ch-${cIdx + 1}-${crypto.randomBytes(2).toString('hex')}`,
        text: label,
      }));
      const matchRows = [];
      for (const pair of rowPairs) {
        const sepIdx = pair.indexOf('=>');
        if (sepIdx === -1) {
          errors.push({
            ok: false,
            rowNumber,
            error: `صف التوصيل «${pair}» يجب أن يحتوي على => بين العمود الأول والإجابة`,
          });
          return;
        }
        const prompt = pair.slice(0, sepIdx).trim();
        const ans = pair.slice(sepIdx + 2).trim();
        const foundChoice = choices.find((c) => c.text.trim() === ans);
        if (!prompt || !foundChoice) {
          errors.push({
            ok: false,
            rowNumber,
            error: `تعذر مطابقة إجابة الصف «${prompt}» مع قائمة الاختيارات`,
          });
          return;
        }
        matchRows.push({
          id: `rw-${matchRows.length + 1}-${crypto.randomBytes(2).toString('hex')}`,
          prompt,
          correctChoiceId: foundChoice.id,
        });
      }
      parsed.push({
        ok: true,
        question: {
          type: 'table_matching',
          text,
          points,
          choices,
          rows: matchRows,
          partialCredit: true,
          explanation,
        },
      });
      return;
    }

    // Default: Multiple Choice
    const optLabels = rawOptions
      .split(/[|؛\n]/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (optLabels.length < 2) {
      errors.push({ ok: false, rowNumber, error: 'سؤال الاختيار يحتاج اختيارين على الأقل مفصولين بعلامة |' });
      return;
    }
    const options = optLabels.map((label, oIdx) => ({
      id: `opt-${oIdx + 1}-${crypto.randomBytes(2).toString('hex')}`,
      text: label,
    }));
    const correctTokens = rawCorrect
      .split(/[|؛,]/)
      .map((s) => s.trim())
      .filter(Boolean);
    const matchedIds: string[] = [];
    for (const token of correctTokens) {
      const byText = options.find((o) => o.text.trim() === token);
      if (byText) {
        matchedIds.push(byText.id);
        continue;
      }
      const asNum = Number(normalizeDigits(token));
      if (Number.isInteger(asNum) && asNum >= 1 && asNum <= options.length) {
        matchedIds.push(options[asNum - 1].id);
      }
    }
    const uniqueCorrect = Array.from(new Set(matchedIds));
    if (uniqueCorrect.length === 0) {
      errors.push({
        ok: false,
        rowNumber,
        error: `تعذر تحديد الإجابة الصحيحة «${rawCorrect}» من بين الاختيارات`,
      });
      return;
    }
    parsed.push({
      ok: true,
      question: {
        type: 'mcq',
        text,
        points,
        allowMultiple: uniqueCorrect.length > 1,
        options,
        correctOptionIds: uniqueCorrect,
        explanation,
      },
    });
  });

  return { parsed, errors };
}

/**
 * Validates an optional WhatsApp phone number for support settings.
 */
export function sanitizeWhatsAppNumber(raw: string): string {
  const digits = normalizeDigits(raw).replace(/\D/g, '');
  if (digits.length < 8 || digits.length > 15) return '';
  return digits;
}
