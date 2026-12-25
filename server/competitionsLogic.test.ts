import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { describe, it } from 'node:test';
import type { CompetitionPart, CompetitionQuestion } from '../src/types/competitions.ts';
import {
  buildCompetitionSlug,
  computeExactPercentage,
  computeStarRating,
  getCompetitionSlugAliases,
  gradeAttempt,
  hasCorrectAnswerChanged,
  hashPassword,
  isValidSlug,
  normalizeAndValidateCompetitionPhone,
  normalizeCompetitionName,
  parseGoogleFormScore,
  parseQuestionsTemplateRows,
  recalculateAttemptAgainstQuestions,
  sanitizeQuestionForParticipant,
  sanitizeSlug,
  validateCompetitionForPublish,
  validateCompetitionAdminName,
  validateTripartiteCompetitionName,
  verifyPassword,
} from './competitionsLogic.ts';
import { verifyCompetitionsGatePassword } from './competitionsDb.ts';

function makeCompetition(overrides: Partial<CompetitionPart> = {}): CompetitionPart {
  return {
    id: 'comp_1',
    seriesId: 'series_1',
    title: 'إنجيل متى — الجزء الأول',
    partNumber: 1,
    description: 'اختبار الأصحاحات 1 إلى 7',
    slug: 'matthew-part-1',
    status: 'draft',
    maxAttempts: 1,
    showCorrectAnswersAfterSubmit: true,
    timerMinutes: null,
    publishedAt: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

function makeSampleQuestions(): CompetitionQuestion[] {
  const now = '2026-01-01T00:00:00.000Z';
  return [
    {
      id: 'q1',
      competitionId: 'comp_1',
      type: 'mcq',
      text: 'في أي مدينة وُلد الرب يسوع؟',
      points: 2,
      sortOrder: 1,
      allowMultiple: false,
      options: [
        { id: 'a', text: 'بيت لحم' },
        { id: 'b', text: 'الناصرة' },
      ],
      correctOptionIds: ['a'],
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'q2',
      competitionId: 'comp_1',
      type: 'true_false',
      text: 'التطويبات موجودة في إنجيل متى أصحاح 5.',
      points: 2,
      sortOrder: 2,
      correctBoolean: true,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'q3',
      competitionId: 'comp_1',
      type: 'table_matching',
      text: 'صل كل شخصية بدورها',
      points: 4,
      sortOrder: 3,
      partialCredit: true,
      choices: [
        { id: 'c1', text: 'السابق للرب' },
        { id: 'c2', text: 'أم الرب' },
      ],
      rows: [
        { id: 'r1', prompt: 'يوحنا المعمدان', correctChoiceId: 'c1' },
        { id: 'r2', prompt: 'العذراء مريم', correctChoiceId: 'c2' },
      ],
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'q4',
      competitionId: 'comp_1',
      type: 'mcq',
      text: 'اختر جميع الهدايا الصحيحة من المجوس',
      points: 2,
      sortOrder: 4,
      allowMultiple: true,
      options: [
        { id: 'm1', text: 'ذهب' },
        { id: 'm2', text: 'لبان' },
        { id: 'm3', text: 'فضة' },
      ],
      correctOptionIds: ['m1', 'm2'],
      createdAt: now,
      updatedAt: now,
    },
  ];
}

describe('Competitions exact star rating rules', () => {
  it('assigns 5 stars strictly only at exact 100%', () => {
    assert.equal(computeStarRating(100), 5);
    assert.equal(computeStarRating(99.99), 4);
    assert.equal(computeStarRating(99.9), 4);
    assert.equal(computeStarRating(99.5), 4);
  });

  it('checks exact lower boundaries without rounding up', () => {
    assert.equal(computeStarRating(90), 4);
    assert.equal(computeStarRating(89.99), 3);
    assert.equal(computeStarRating(85), 3);
    assert.equal(computeStarRating(84.99), 2);
    assert.equal(computeStarRating(80), 2);
    assert.equal(computeStarRating(79.99), 1);
    assert.equal(computeStarRating(0), 1);
  });

  it('computes unrounded exact percentage safely', () => {
    const pct = computeExactPercentage(199, 200);
    assert.equal(pct, 99.5);
    assert.equal(computeStarRating(pct), 4);
    assert.equal(computeExactPercentage(0, 0), 0);
  });
});

describe('Phone normalization & password hashing', () => {
  it('normalizes Egyptian and Sudanese phones including Arabic digits', () => {
    const eg = normalizeAndValidateCompetitionPhone('٠١٠١٢٣٤٥٦٧٨');
    assert.equal(eg.ok, true);
    if (eg.ok) assert.equal(eg.canonical, '201012345678');

    const sd = normalizeAndValidateCompetitionPhone('+249912345678');
    assert.equal(sd.ok, true);
    if (sd.ok) assert.equal(sd.canonical, '249912345678');

    const bad = normalizeAndValidateCompetitionPhone('123');
    assert.equal(bad.ok, false);
  });

  it('hashes passwords securely with scrypt and verifies accurately', () => {
    const hash = hashPassword('MyStrongP@ss1');
    assert.ok(hash.includes(':'));
    assert.equal(verifyPassword('MyStrongP@ss1', hash), true);
    assert.equal(verifyPassword('WrongPassword', hash), false);
  });

  it('verifies synced GitHub Pages client SHA-256 hashes safely and rejects invalid inputs', () => {
    const localSalt = 'local_abc123def';
    const localHex = crypto.createHash('sha256').update(`${localSalt}:Pass1234`).digest('hex');
    assert.equal(verifyPassword('Pass1234', `${localSalt}:${localHex}`), true);
    assert.equal(verifyPassword('Wrong123', `${localSalt}:${localHex}`), false);

    const adminSalt = 'st_aug_admin_salt_v1_4c7e1';
    const adminHex = crypto.createHash('sha256').update(`${adminSalt}:AdminPass1`).digest('hex');
    assert.equal(verifyPassword('AdminPass1', `${adminSalt}:${adminHex}`), true);
    assert.equal(verifyPassword('WrongAdmin', `${adminSalt}:${adminHex}`), false);

    assert.equal(verifyPassword('Pass1234', 'local_bad:nothex'), false);
    assert.equal(verifyPassword('Pass1234', 'plainpassword'), false);
  });
});

describe('Slug & Publish Validation', () => {
  it('sanitizes and validates slugs cleanly', () => {
    assert.equal(sanitizeSlug('Matthew Part 1!'), 'matthew-part-1');
    assert.equal(isValidSlug('matthew-1'), true);
    assert.equal(isValidSlug('luke-1'), true);
    assert.equal(isValidSlug('matthew-part-1'), true);
    assert.equal(isValidSlug(''), false);
    assert.equal(isValidSlug('has space'), false);
  });

  it('builds dedicated name+part slugs for Arabic/English biblical books and custom names', () => {
    assert.equal(
      buildCompetitionSlug({ seriesTitle: 'إنجيل متى', title: 'إنجيل متى - الجزء الأول (ج1)', partNumber: 1 }),
      'matthew-1'
    );
    assert.equal(
      buildCompetitionSlug({ seriesTitle: 'إنجيل لوقا', title: 'لوقا 1', partNumber: 1 }),
      'luke-1'
    );
    assert.equal(
      buildCompetitionSlug({ seriesTitle: 'إنجيل مرقس', title: 'الجزء الثاني', partNumber: 2 }),
      'mark-2'
    );
    assert.equal(
      buildCompetitionSlug({ seriesTitle: 'إنجيل يوحنا', title: 'الأصحاحات 1 إلى 5', partNumber: 3 }),
      'john-3'
    );
    assert.equal(
      buildCompetitionSlug({ title: 'Matthew 1', partNumber: 1 }),
      'matthew-1'
    );
    assert.equal(
      buildCompetitionSlug({ title: 'Luke Part 2', partNumber: 2 }),
      'luke-2'
    );
    assert.equal(
      buildCompetitionSlug({ seriesTitle: 'رسالة كورنثوس الأولى', title: 'الجزء الأول', partNumber: 1 }),
      '1-corinthians-1'
    );
    const customArabic = buildCompetitionSlug({
      seriesTitle: 'مسابقة الصوم الكبير',
      title: 'الجزء الثاني',
      partNumber: 2,
    });
    assert.ok(customArabic.endsWith('-2'));
    assert.ok(customArabic.includes('الصوم'));
    assert.equal(isValidSlug(customArabic), true);

    assert.equal(
      buildCompetitionSlug({ seriesTitle: 'إنجيل متى', title: 'إنجيل متى ج1', partNumber: 1, customSlug: 'Matthew 1!' }),
      'matthew-1'
    );
    assert.equal(
      buildCompetitionSlug({ seriesTitle: 'إنجيل لوقا', title: 'إنجيل لوقا ج1', partNumber: 1, customSlug: 'لوقا 1' }),
      'luke-1'
    );
    assert.deepEqual(
      getCompetitionSlugAliases('matthew-part-1').sort(),
      ['matthew-1', 'matthew-part-1']
    );
  });

  it('blocks publishing empty competition or missing answers', () => {
    const comp = makeCompetition();
    assert.ok(validateCompetitionForPublish(comp, []).length > 0);

    const qs = makeSampleQuestions();
    assert.equal(validateCompetitionForPublish(comp, qs).length, 0);

    const broken = [...qs];
    broken[0] = { ...broken[0], correctOptionIds: [] };
    assert.ok(validateCompetitionForPublish(comp, broken).length > 0);
  });
});

describe('Security sanitization, grading & recalculation', () => {
  it('strips correct answers before sending questions to participant', () => {
    const qs = makeSampleQuestions();
    for (const q of qs) {
      const pub = sanitizeQuestionForParticipant(q) as unknown as Record<string, unknown>;
      assert.equal('correctOptionIds' in pub, false);
      assert.equal('correctBoolean' in pub, false);
      assert.equal('explanation' in pub, false);
      if (q.type === 'table_matching') {
        const rows = pub.rows as Array<Record<string, unknown>>;
        for (const r of rows) {
          assert.equal('correctChoiceId' in r, false);
        }
      }
    }
  });

  it('grades MCQ, multi-select, True/False, and Table Matching partial credit', () => {
    const qs = makeSampleQuestions(); // total = 10 pts
    const result = gradeAttempt(qs, {
      q1: { type: 'mcq', selectedOptionIds: ['a'] }, // 2/2
      q2: { type: 'true_false', selectedBoolean: true }, // 2/2
      q3: { type: 'table_matching', rowSelections: { r1: 'c1', r2: 'c1' } }, // 2/4 partial
      q4: { type: 'mcq', selectedOptionIds: ['m1', 'm2'] }, // 2/2
    });
    assert.equal(result.score, 8);
    assert.equal(result.totalPoints, 10);
    assert.equal(result.exactPercentage, 80);
    assert.equal(result.stars, 2);

    // Perfect score => 5 stars
    const perfect = gradeAttempt(qs, {
      q1: { type: 'mcq', selectedOptionIds: ['a'] },
      q2: { type: 'true_false', selectedBoolean: true },
      q3: { type: 'table_matching', rowSelections: { r1: 'c1', r2: 'c2' } },
      q4: { type: 'mcq', selectedOptionIds: ['m1', 'm2'] },
    });
    assert.equal(perfect.score, 10);
    assert.equal(perfect.stars, 5);
  });

  it('detects answer key changes and recalculates attempts accurately', () => {
    const qs = makeSampleQuestions();
    const oldQ2 = qs[1];
    const newQ2: CompetitionQuestion = { ...oldQ2, correctBoolean: false };
    assert.equal(hasCorrectAnswerChanged(oldQ2, newQ2), true);
    assert.equal(hasCorrectAnswerChanged(oldQ2, { ...oldQ2, text: 'نص محدث فقط' }), false);

    const graded = gradeAttempt(qs, {
      q1: { type: 'mcq', selectedOptionIds: ['a'] },
      q2: { type: 'true_false', selectedBoolean: true },
      q3: { type: 'table_matching', rowSelections: { r1: 'c1', r2: 'c2' } },
      q4: { type: 'mcq', selectedOptionIds: ['m1', 'm2'] },
    });
    const fakeAttempt = {
      id: 'att_1',
      userId: 'u1',
      userFullName: 'مينا',
      userPhone: '201012345678',
      competitionId: 'comp_1',
      competitionTitle: 'جزء 1',
      seriesId: 'series_1',
      seriesTitle: 'متى',
      score: graded.score,
      totalPoints: graded.totalPoints,
      percentage: graded.percentage,
      exactPercentage: graded.exactPercentage,
      stars: graded.stars,
      correctCount: graded.correctCount,
      wrongCount: graded.wrongCount,
      unansweredCount: graded.unansweredCount,
      startedAt: '2026-01-01T00:00:00.000Z',
      submittedAt: '2026-01-01T00:05:00.000Z',
      durationSeconds: 300,
      source: 'website' as const,
      status: 'completed' as const,
      draftAnswers: {
        q1: { type: 'mcq' as const, selectedOptionIds: ['a'] },
        q2: { type: 'true_false' as const, selectedBoolean: true },
        q3: { type: 'table_matching' as const, rowSelections: { r1: 'c1', r2: 'c2' } },
        q4: { type: 'mcq' as const, selectedOptionIds: ['m1', 'm2'] },
      },
      answers: graded.answers,
      lastSavedAt: '2026-01-01T00:05:00.000Z',
    };

    const updatedQs = qs.map((q) => (q.id === 'q2' ? newQ2 : q));
    const recalc = recalculateAttemptAgainstQuestions(fakeAttempt, updatedQs, '2026-01-02T00:00:00.000Z');
    assert.equal(recalc.score, 8);
    assert.equal(recalc.stars, 2);
    assert.equal(recalc.status, 'recalculated');
  });
});

describe('Google Forms score & questions template parsers', () => {
  it('parses Google Forms scores like "8 / 10" and plain numbers', () => {
    assert.deepEqual(parseGoogleFormScore('8 / 10'), { score: 8, totalPoints: 10 });
    assert.deepEqual(parseGoogleFormScore('٩.٥ / ١٠'), { score: 9.5, totalPoints: 10 });
    assert.deepEqual(parseGoogleFormScore('7'), { score: 7, totalPoints: null });
  });

  it('parses valid Excel template rows and flags errors cleanly', () => {
    const res = parseQuestionsTemplateRows([
      {
        'نوع السؤال': 'صح أو خطأ',
        'نص السؤال': 'سؤال تجريبي',
        'الدرجة': '2',
        'الإجابة الصحيحة': 'صح',
      },
      {
        'نوع السؤال': 'اختيار من متعدد',
        'نص السؤال': '',
        'الدرجة': '1',
      },
    ]);
    assert.equal(res.parsed.length, 1);
    assert.equal(res.errors.length, 1);
    assert.equal(res.parsed[0].question.type, 'true_false');
    assert.equal(res.parsed[0].question.correctBoolean, true);
  });
});

describe('Competitions portal access gate', () => {
  it('rejects empty/wrong passcodes, accepts default passcode, and honors env override', () => {
    const prev = process.env.COMPETITIONS_ACCESS_PASSWORD;
    try {
      delete process.env.COMPETITIONS_ACCESS_PASSWORD;
      assert.equal(verifyCompetitionsGatePassword(''), false);
      assert.equal(verifyCompetitionsGatePassword('   '), false);
      assert.equal(verifyCompetitionsGatePassword('0000000000'), false);
      assert.equal(verifyCompetitionsGatePassword('1508700023'), true);
      assert.equal(verifyCompetitionsGatePassword(' 1508700023 '), true);

      process.env.COMPETITIONS_ACCESS_PASSWORD = 'custom-override-pass';
      assert.equal(verifyCompetitionsGatePassword('1508700023'), false);
      assert.equal(verifyCompetitionsGatePassword('custom-override-pass'), true);
    } finally {
      if (prev === undefined) {
        delete process.env.COMPETITIONS_ACCESS_PASSWORD;
      } else {
        process.env.COMPETITIONS_ACCESS_PASSWORD = prev;
      }
    }
  });
});

describe('Tripartite name normalization & login validation', () => {
  it('normalizes Arabic hamza, ta marbuta, alif maqsura, diacritics, and whitespace', () => {
    assert.equal(
      normalizeCompetitionName('  أَحْمَد   عَلِيّ  مُصْطَفَى  '),
      normalizeCompetitionName('احمد علي مصطفي')
    );
    assert.equal(
      normalizeCompetitionName('مريم عزيزة فؤاد'),
      normalizeCompetitionName('مريم عزيزه فؤاد')
    );
  });

  it('requires at least 3 valid name parts for tripartite accounts', () => {
    assert.equal(validateTripartiteCompetitionName('').ok, false);
    assert.equal(validateTripartiteCompetitionName('مينا').ok, false);
    assert.equal(validateTripartiteCompetitionName('مينا عادل').ok, false);
    assert.equal(validateTripartiteCompetitionName('مينا ع فوزي').ok, false);
    const ok = validateTripartiteCompetitionName('  مينا   عادل  فوزي ');
    assert.equal(ok.ok, true);
    if (ok.ok) {
      assert.equal(ok.clean, 'مينا عادل فوزي');
      assert.equal(ok.normalized, 'مينا عادل فوزي');
    }
  });

  it('exempts admin account names from the tripartite requirement', () => {
    assert.equal(validateCompetitionAdminName('').ok, false);
    assert.equal(validateCompetitionAdminName('ا').ok, false);
    const twoWord = validateCompetitionAdminName('  جرجس   سمير  ');
    assert.equal(twoWord.ok, true);
    if (twoWord.ok) {
      assert.equal(twoWord.clean, 'جرجس سمير');
      assert.equal(twoWord.normalized, 'جرجس سمير');
    }
    const oneWord = validateCompetitionAdminName('الأدمن');
    assert.equal(oneWord.ok, true);
    const threeWord = validateCompetitionAdminName('جرجس سمير ادور');
    assert.equal(threeWord.ok, true);
  });
});

describe('Written answer (text) question support', () => {
  it('validates, sanitizes without leaking answer, grades Arabic variants, and parses templates', () => {
    const qText: CompetitionQuestion = {
      id: 'q-txt',
      competitionId: 'c-1',
      type: 'text',
      text: 'في أي مدينة وُلد الرب يسوع؟',
      points: 2,
      sortOrder: 1,
      correctText: 'بيت لحم',
      acceptedAnswers: ['بيت لحم اليهودية', 'مدينة داود'],
      textPlaceholder: 'اكتب اسم المدينة',
      createdAt: '2026-12-01T00:00:00.000Z',
      updatedAt: '2026-12-01T00:00:00.000Z',
    };

    assert.equal(
      validateCompetitionForPublish({ title: 'مسابقة', slug: 'matthew-1' }, [qText]).length,
      0
    );
    const badText = { ...qText, correctText: '   ' };
    assert.equal(
      validateCompetitionForPublish({ title: 'مسابقة', slug: 'matthew-1' }, [badText]).length > 0,
      true
    );

    const sanitized = sanitizeQuestionForParticipant(qText);
    assert.equal('correctText' in sanitized, false);
    assert.equal('acceptedAnswers' in sanitized, false);
    assert.equal(sanitized.textPlaceholder, 'اكتب اسم المدينة');

    const rightPrimary = gradeAttempt([qText], { 'q-txt': { type: 'text', textAnswer: 'بَيتُ لَحمٍ!' } });
    assert.equal(rightPrimary.score, 2);
    assert.equal(rightPrimary.correctCount, 1);
    assert.equal(rightPrimary.wrongCount, 0);

    const rightAlt = gradeAttempt([qText], { 'q-txt': { type: 'text', textAnswer: 'بيت لحم اليهوديه' } });
    assert.equal(rightAlt.score, 2);
    assert.equal(rightAlt.correctCount, 1);

    const wrong = gradeAttempt([qText], { 'q-txt': { type: 'text', textAnswer: 'الناصرة' } });
    assert.equal(wrong.score, 0);
    assert.equal(wrong.correctCount, 0);
    assert.equal(wrong.wrongCount, 1);
    assert.equal(wrong.unansweredCount, 0);

    const blank = gradeAttempt([qText], { 'q-txt': { type: 'text', textAnswer: '   ' } });
    assert.equal(blank.score, 0);
    assert.equal(blank.wrongCount, 1);
    assert.equal(blank.unansweredCount, 1);

    const tpl = parseQuestionsTemplateRows([
      {
        'نوع السؤال': 'إجابة كتابية',
        'نص السؤال': 'ما اسم التلميذ المحبوب؟',
        'الإجابة الصحيحة': 'يوحنا | يوحنا الحبيب',
        'الدرجة': '1',
      },
    ]);
    assert.equal(tpl.errors.length, 0);
    assert.equal(tpl.parsed.length, 1);
    assert.equal(tpl.parsed[0].question.type, 'text');
    assert.equal(tpl.parsed[0].question.correctText, 'يوحنا');
    assert.deepEqual(tpl.parsed[0].question.acceptedAnswers, ['يوحنا الحبيب']);
  });
});

describe('Question image sizing propagation', () => {
  it('preserves imageUrl, width, height, and fit in participant view and graded snapshots', () => {
    const qImg: CompetitionQuestion = {
      id: 'q-img',
      competitionId: 'c-1',
      type: 'true_false',
      text: 'هل تعبر هذه الصورة عن مثل الابن الضال؟',
      points: 2,
      sortOrder: 1,
      correctBoolean: true,
      imageUrl: 'https://example.com/prodigal.jpg',
      imageWidthPercent: 55,
      imageMaxHeightPx: 260,
      imageFit: 'cover',
      createdAt: '2026-12-01T00:00:00.000Z',
      updatedAt: '2026-12-01T00:00:00.000Z',
    };

    const sanitized = sanitizeQuestionForParticipant(qImg);
    assert.equal(sanitized.imageUrl, 'https://example.com/prodigal.jpg');
    assert.equal(sanitized.imageWidthPercent, 55);
    assert.equal(sanitized.imageMaxHeightPx, 260);
    assert.equal(sanitized.imageFit, 'cover');
    assert.equal('correctBoolean' in sanitized, false);

    const graded = gradeAttempt([qImg], { 'q-img': { type: 'true_false', selectedBoolean: true } });
    assert.equal(graded.answers[0].snapshot.imageUrl, 'https://example.com/prodigal.jpg');
    assert.equal(graded.answers[0].snapshot.imageWidthPercent, 55);
    assert.equal(graded.answers[0].snapshot.imageMaxHeightPx, 260);
    assert.equal(graded.answers[0].snapshot.imageFit, 'cover');
  });
});


