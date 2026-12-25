import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCallUrl,
  buildWhatsAppUrl,
  canDeleteCompetitionUser,
  canEditCompetitionUser,
  canResetCompetitionUserPassword,
  canToggleCompetitionUserActive,
  clampQuestionImageMaxHeight,
  clampQuestionImageWidth,
  computeAttemptSummaryStats,
  computeStarRating,
  DEFAULT_QUESTION_IMAGE_MAX_HEIGHT_PX,
  DEFAULT_QUESTION_IMAGE_WIDTH_PERCENT,
  isPrimaryAdminUserRecord,
  isSafeQuestionImageUrl,
  isWrittenAnswerCorrect,
  normalizeQuestionImageFit,
  normalizeWrittenAnswerForCompare,
  QUESTION_TYPE_LABELS,
  resolvePrimaryAdminId,
} from './competitionsShared';
import type { CompetitionAttempt, QuestionSnapshot } from '../types/competitions';

function makeSnapshot(id: string, type: QuestionSnapshot['type'] = 'true_false'): QuestionSnapshot {
  return {
    questionId: id,
    type,
    text: `سؤال ${id}`,
    points: 1,
    sortOrder: 1,
    correctBoolean: true,
    correctText: type === 'text' ? 'بيت لحم' : undefined,
  };
}

function makeAttemptWith20Questions(correctCount: number, unansweredCount = 0): CompetitionAttempt {
  const answers = Array.from({ length: 20 }, (_, i) => {
    const id = `q${i + 1}`;
    if (i < correctCount) {
      return {
        questionId: id,
        answer: { type: 'true_false' as const, selectedBoolean: true },
        earnedPoints: 1,
        maxPoints: 1,
        isCorrect: true,
        snapshot: makeSnapshot(id),
      };
    }
    if (i < correctCount + unansweredCount) {
      return {
        questionId: id,
        answer: null,
        earnedPoints: 0,
        maxPoints: 1,
        isCorrect: false,
        snapshot: makeSnapshot(id),
      };
    }
    return {
      questionId: id,
      answer: { type: 'true_false' as const, selectedBoolean: false },
      earnedPoints: 0,
      maxPoints: 1,
      isCorrect: false,
      snapshot: makeSnapshot(id),
    };
  });

  const wrongCount = 20 - correctCount;
  const pct = (correctCount / 20) * 100;
  return {
    id: 'att-1',
    userId: 'u-1',
    userFullName: 'مينا جرجس سمير',
    userPhone: '+201012345678',
    competitionId: 'c-1',
    competitionTitle: 'إنجيل متى - الجزء 1',
    seriesId: 's-1',
    seriesTitle: 'إنجيل متى',
    score: correctCount,
    totalPoints: 20,
    percentage: Math.round(pct),
    exactPercentage: pct,
    stars: computeStarRating(pct),
    correctCount,
    wrongCount,
    unansweredCount,
    startedAt: '2026-12-20T10:00:00.000Z',
    submittedAt: '2026-12-20T10:12:00.000Z',
    durationSeconds: 720,
    source: 'website',
    status: 'completed',
    draftAnswers: {},
    answers,
    lastSavedAt: '2026-12-20T10:12:00.000Z',
  };
}

test('computeAttemptSummaryStats matches 20-question star thresholds accurately', () => {
  const s20 = computeAttemptSummaryStats(makeAttemptWith20Questions(20));
  assert.equal(s20.correctCount, 20);
  assert.equal(s20.wrongCount, 0);
  assert.equal(s20.totalQuestions, 20);
  assert.equal(s20.exactPercentage, 100);
  assert.equal(s20.stars, 5);

  const s19 = computeAttemptSummaryStats(makeAttemptWith20Questions(19));
  assert.equal(s19.correctCount, 19);
  assert.equal(s19.wrongCount, 1);
  assert.equal(s19.exactPercentage, 95);
  assert.equal(s19.stars, 4);

  const s17 = computeAttemptSummaryStats(makeAttemptWith20Questions(17));
  assert.equal(s17.exactPercentage, 85);
  assert.equal(s17.stars, 3);

  const s16 = computeAttemptSummaryStats(makeAttemptWith20Questions(16));
  assert.equal(s16.exactPercentage, 80);
  assert.equal(s16.stars, 2);

  const s15 = computeAttemptSummaryStats(makeAttemptWith20Questions(15));
  assert.equal(s15.exactPercentage, 75);
  assert.equal(s15.stars, 1);
});

test('computeAttemptSummaryStats reconciles unanswered questions for both server and legacy fallback', () => {
  const detailed = makeAttemptWith20Questions(17, 2);
  const stats = computeAttemptSummaryStats(detailed);
  assert.equal(stats.totalQuestions, 20);
  assert.equal(stats.correctCount, 17);
  assert.equal(stats.wrongCount, 3);
  assert.equal(stats.wrongAnsweredCount, 1);
  assert.equal(stats.unansweredCount, 2);

  // Legacy local fallback record without detailed breakdown (wrongCount excludes unanswered)
  const legacyLocal = {
    score: 17,
    totalPoints: 20,
    percentage: 85,
    correctCount: 17,
    wrongCount: 1,
    unansweredCount: 2,
    answers: [],
  };
  const legacyStats = computeAttemptSummaryStats(legacyLocal);
  assert.equal(legacyStats.totalQuestions, 20);
  assert.equal(legacyStats.correctCount, 17);
  assert.equal(legacyStats.wrongCount, 3);
  assert.equal(legacyStats.unansweredCount, 2);
  assert.equal(legacyStats.stars, 3);
});

test('computeAttemptSummaryStats counts written text answers properly', () => {
  const stats = computeAttemptSummaryStats({
    score: 1,
    totalPoints: 2,
    percentage: 50,
    answers: [
      {
        questionId: 't1',
        answer: { type: 'text', textAnswer: 'بيت لحم' },
        earnedPoints: 1,
        maxPoints: 1,
        isCorrect: true,
        snapshot: makeSnapshot('t1', 'text'),
      },
      {
        questionId: 't2',
        answer: { type: 'text', textAnswer: '   ' },
        earnedPoints: 0,
        maxPoints: 1,
        isCorrect: false,
        snapshot: makeSnapshot('t2', 'text'),
      },
    ],
  });
  assert.equal(stats.totalQuestions, 2);
  assert.equal(stats.correctCount, 1);
  assert.equal(stats.wrongCount, 1);
  assert.equal(stats.unansweredCount, 1);
  assert.equal(stats.wrongAnsweredCount, 0);
});

test('normalizeWrittenAnswerForCompare and isWrittenAnswerCorrect handle Arabic variants and alternatives', () => {
  assert.equal(QUESTION_TYPE_LABELS.text, 'إجابة كتابية');
  assert.equal(normalizeWrittenAnswerForCompare('  بَيتُ  لَحْمٍ! '), 'بيت لحم');
  assert.equal(isWrittenAnswerCorrect('بيت لحم', 'بيت لحم'), true);
  assert.equal(isWrittenAnswerCorrect('بَيتُ لَحمٍ.', 'بيت لحم'), true);
  assert.equal(isWrittenAnswerCorrect('اليهوديه', 'اليهودية'), true);
  assert.equal(isWrittenAnswerCorrect('أبراهيم', 'إبراهيم'), true);
  assert.equal(isWrittenAnswerCorrect('موسي', 'موسى'), true);
  assert.equal(isWrittenAnswerCorrect('١٢', '12'), true);
  assert.equal(isWrittenAnswerCorrect('بيت لحم اليهودية', 'بيت لحم', ['بيت لحم اليهودية', 'مدينة داود']), true);
  assert.equal(isWrittenAnswerCorrect('الناصرة', 'بيت لحم', ['بيت لحم اليهودية']), false);
  assert.equal(isWrittenAnswerCorrect('   ', 'بيت لحم'), false);
  assert.equal(isWrittenAnswerCorrect('بيت لحم', ''), false);
});

test('question image sizing clamps and safe URL check behave strictly', () => {
  assert.equal(clampQuestionImageWidth(undefined), DEFAULT_QUESTION_IMAGE_WIDTH_PERCENT);
  assert.equal(clampQuestionImageWidth(5), 20);
  assert.equal(clampQuestionImageWidth(65.4), 65);
  assert.equal(clampQuestionImageWidth(200), 100);

  assert.equal(clampQuestionImageMaxHeight(undefined), DEFAULT_QUESTION_IMAGE_MAX_HEIGHT_PX);
  assert.equal(clampQuestionImageMaxHeight(40), 120);
  assert.equal(clampQuestionImageMaxHeight(350), 350);
  assert.equal(clampQuestionImageMaxHeight(5000), 900);

  assert.equal(normalizeQuestionImageFit('cover'), 'cover');
  assert.equal(normalizeQuestionImageFit('contain'), 'contain');
  assert.equal(normalizeQuestionImageFit('fill'), 'contain');

  assert.equal(isSafeQuestionImageUrl('https://example.com/photo.png'), true);
  assert.equal(isSafeQuestionImageUrl('data:image/webp;base64,AAAA'), true);
  assert.equal(isSafeQuestionImageUrl('/assets/photo.jpg'), true);
  assert.equal(isSafeQuestionImageUrl('javascript:alert(1)'), false);
  assert.equal(isSafeQuestionImageUrl('//evil.com/x.png'), false);
  assert.equal(isSafeQuestionImageUrl(''), false);
});

test('competition user RBAC helpers enforce strict primary-admin vs secondary-admin rules', () => {
  const primaryAdmin = { id: 'adm-primary', role: 'admin' as const, isPrimaryAdmin: true };
  const adminA = { id: 'adm-a', role: 'admin' as const, isPrimaryAdmin: false };
  const adminB = { id: 'adm-b', role: 'admin' as const, isPrimaryAdmin: false };
  const participant = { id: 'usr-1', role: 'participant' as const, isPrimaryAdmin: false };

  // Deletion rules
  assert.equal(canDeleteCompetitionUser(primaryAdmin, primaryAdmin), false);
  assert.equal(canDeleteCompetitionUser(primaryAdmin, adminA), true);
  assert.equal(canDeleteCompetitionUser(primaryAdmin, participant), true);

  assert.equal(canDeleteCompetitionUser(adminA, primaryAdmin), false);
  assert.equal(canDeleteCompetitionUser(adminA, adminA), false);
  assert.equal(canDeleteCompetitionUser(adminA, adminB), false);
  assert.equal(canDeleteCompetitionUser(adminA, participant), true);

  assert.equal(canDeleteCompetitionUser(participant, participant), false);
  assert.equal(canDeleteCompetitionUser(participant, adminA), false);
  assert.equal(canDeleteCompetitionUser(null, participant), false);

  // Password reset rules
  assert.equal(canResetCompetitionUserPassword(primaryAdmin, primaryAdmin), true);
  assert.equal(canResetCompetitionUserPassword(primaryAdmin, adminA), true);
  assert.equal(canResetCompetitionUserPassword(primaryAdmin, participant), true);

  assert.equal(canResetCompetitionUserPassword(adminA, primaryAdmin), false);
  assert.equal(canResetCompetitionUserPassword(adminA, adminB), false);
  assert.equal(canResetCompetitionUserPassword(adminA, adminA), true);
  assert.equal(canResetCompetitionUserPassword(adminA, participant), true);
  assert.equal(canResetCompetitionUserPassword(participant, participant), false);

  // Toggle-active rules
  assert.equal(canToggleCompetitionUserActive(primaryAdmin, primaryAdmin), false);
  assert.equal(canToggleCompetitionUserActive(primaryAdmin, adminA), true);
  assert.equal(canToggleCompetitionUserActive(primaryAdmin, participant), true);
  assert.equal(canToggleCompetitionUserActive(adminA, primaryAdmin), false);
  assert.equal(canToggleCompetitionUserActive(adminA, adminB), false);
  assert.equal(canToggleCompetitionUserActive(adminA, adminA), false);
  assert.equal(canToggleCompetitionUserActive(adminA, participant), true);

  // Edit RBAC: primary admin only
  assert.equal(canEditCompetitionUser(primaryAdmin, primaryAdmin), true);
  assert.equal(canEditCompetitionUser(primaryAdmin, adminA), true);
  assert.equal(canEditCompetitionUser(primaryAdmin, participant), true);
  assert.equal(canEditCompetitionUser(adminA, participant), false);
  assert.equal(canEditCompetitionUser(adminA, adminB), false);
  assert.equal(canEditCompetitionUser(participant, participant), false);
});

test('single primary admin rule protects only جرجس سمير without phone and allows deleting 01000000001 duplicate', () => {
  const realPrimary = {
    id: 'usr-adm-primary',
    fullName: 'جرجس سمير',
    phone: 'admin-primary-gerges',
    rawPhone: '',
    role: 'admin' as const,
    isPrimaryAdmin: true,
  };
  const dup010 = {
    id: 'u-primary',
    fullName: 'جرجس سمير',
    phone: '201000000001',
    rawPhone: '01000000001',
    role: 'admin' as const,
    isPrimaryAdmin: true,
  };
  const dupOther = {
    id: 'usr-dup-2',
    fullName: 'جرجس سمير',
    phone: '201234567890',
    rawPhone: '01234567890',
    role: 'admin' as const,
    isPrimaryAdmin: true,
  };
  const gergesParticipant = {
    id: 'usr-part',
    fullName: 'جرجس سمير فواد',
    phone: '201508700023',
    rawPhone: '+201508700023',
    role: 'participant' as const,
    isPrimaryAdmin: false,
  };

  assert.equal(isPrimaryAdminUserRecord(realPrimary), true);
  assert.equal(isPrimaryAdminUserRecord(dup010), false);
  assert.equal(isPrimaryAdminUserRecord(dupOther), false);
  assert.equal(isPrimaryAdminUserRecord(gergesParticipant), false);
  assert.equal(
    resolvePrimaryAdminId([dup010, dupOther, gergesParticipant, realPrimary]),
    'usr-adm-primary'
  );
  // Real primary can delete the duplicate 01000000001 account once normalized
  assert.equal(
    canDeleteCompetitionUser(
      { ...realPrimary, isPrimaryAdmin: true },
      { ...dup010, isPrimaryAdmin: false }
    ),
    true
  );
});

test('buildCallUrl and buildWhatsAppUrl format Egypt/Sudan numbers safely and block placeholders', () => {
  assert.equal(buildCallUrl('01012345678'), 'tel:+201012345678');
  assert.equal(buildWhatsAppUrl('01012345678'), 'https://wa.me/201012345678');
  assert.equal(buildCallUrl('0912345678'), 'tel:+249912345678');
  assert.equal(
    buildWhatsAppUrl('+201288651567', '201288651567', 'سلام ونعمة'),
    'https://wa.me/201288651567?text=%D8%B3%D9%84%D8%A7%D9%85%20%D9%88%D9%86%D8%B9%D9%85%D8%A9'
  );
  assert.equal(buildCallUrl('', 'admin-primary-gerges'), null);
  assert.equal(buildWhatsAppUrl('', 'nophone-123'), null);
  assert.equal(buildWhatsAppUrl('javascript:alert(1)'), null);
});
