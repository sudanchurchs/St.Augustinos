import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  isAllowedGoogleFormUrl,
  normalizeExtractedQuestions,
  parseGoogleFormHtml,
} from './competitionsSmartImport.ts';
import {
  broadcastCompetitionsUpdate,
  getCompetitionsSyncState,
} from './competitionsEvents.ts';

describe('isAllowedGoogleFormUrl', () => {
  it('accepts valid HTTPS Google Forms URLs', () => {
    assert.ok(isAllowedGoogleFormUrl('https://docs.google.com/forms/d/e/1FAIpQLScAbc123/viewform'));
    assert.ok(isAllowedGoogleFormUrl('https://forms.gle/abc123XYZ'));
  });

  it('rejects non-HTTPS, local, SSRF, or non-Forms URLs', () => {
    assert.equal(isAllowedGoogleFormUrl('http://docs.google.com/forms/d/e/123/viewform'), null);
    assert.equal(isAllowedGoogleFormUrl('https://localhost/forms/d/e/123/viewform'), null);
    assert.equal(isAllowedGoogleFormUrl('https://127.0.0.1/forms/d/e/123/viewform'), null);
    assert.equal(isAllowedGoogleFormUrl('https://evil.com/forms/d/e/123/viewform'), null);
    assert.equal(isAllowedGoogleFormUrl('https://docs.google.com/spreadsheets/d/abc/edit'), null);
    assert.equal(isAllowedGoogleFormUrl('https://user:pass@docs.google.com/forms/d/e/123/viewform'), null);
    assert.equal(isAllowedGoogleFormUrl('not a url'), null);
  });
});

describe('parseGoogleFormHtml', () => {
  it('extracts MCQ, checkboxes, true/false, table matching, and skips participant metadata fields', () => {
    const mockPayload = [
      null,
      [
        'وصف تجريبي لمسابقة متى',
        [
          // Metadata fields (should be skipped)
          [1, 'الاسم الثلاثي', null, 0, [[101, null, 1]]],
          [2, 'رقم التليفون', null, 0, [[102, null, 1]]],
          // MCQ single choice
          [3, 'في أي مدينة وُلد المسيح؟', null, 2, [[201, [['بيت لحم'], ['الناصرة'], ['أورشليم']], 1]]],
          // Checkboxes multi-select
          [4, 'اختر من التلاميذ', null, 4, [[202, [['بطرس'], ['يوحنا'], ['بيلاطس']], 1]]],
          // True/False auto-detection
          [5, 'وُلد المسيح في أورشليم', null, 2, [[203, [['صح'], ['خطأ']], 1]]],
          // Multiple-choice grid (table matching)
          [
            6,
            'طابق الحدث بالمكان',
            null,
            7,
            [
              [301, [['الأردن'], ['بيت لحم']], 1, ['الميلاد']],
              [302, [['الأردن'], ['بيت لحم']], 1, ['المعمودية']],
            ],
          ],
          // Open text question (kept as review stub)
          [7, 'اذكر آية من الموعظة على الجبل', null, 1, [[401, null, 0]]],
        ],
        null,
        null,
        null,
        null,
        null,
        null,
        'مسابقة إنجيل متى - ج1',
      ],
    ];
    const html = `<html><head><title>x</title></head><body><script>var FB_PUBLIC_LOAD_DATA_ = ${JSON.stringify(
      mockPayload
    )};</script></body></html>`;

    const res = parseGoogleFormHtml(html, 'https://docs.google.com/forms/d/e/demo/viewform');
    assert.equal(res.sourceType, 'google_forms_url');
    assert.equal(res.suggestedTitle, 'مسابقة إنجيل متى - ج1');
    assert.equal(res.suggestedDescription, 'وصف تجريبي لمسابقة متى');
    assert.equal(res.questions.length, 5);

    assert.equal(res.questions[0].type, 'mcq');
    assert.equal(res.questions[0].allowMultiple, false);
    assert.deepEqual(
      res.questions[0].options?.map((o) => o.text),
      ['بيت لحم', 'الناصرة', 'أورشليم']
    );
    assert.equal(res.questions[0].needsAnswerReview, true);

    assert.equal(res.questions[1].type, 'mcq');
    assert.equal(res.questions[1].allowMultiple, true);

    assert.equal(res.questions[2].type, 'true_false');
    assert.equal(res.questions[2].needsAnswerReview, true);

    assert.equal(res.questions[3].type, 'table_matching');
    assert.deepEqual(
      res.questions[3].choices?.map((c) => c.text),
      ['الأردن', 'بيت لحم']
    );
    assert.equal(res.questions[3].rows?.length, 2);

    assert.equal(res.questions[4].needsAnswerReview, true);
    assert.ok(res.warnings.length >= 1);
  });
});

describe('normalizeExtractedQuestions', () => {
  it('normalizes MCQ, true/false, and table matching drafts accurately', () => {
    const normalized = normalizeExtractedQuestions([
      {
        type: 'mcq',
        text: 'من هو كاتب إنجيل متى؟',
        points: 2,
        options: [
          { id: 'opt1', text: 'متى الرسول' },
          { id: 'opt2', text: 'مرقس الرسول' },
        ],
        correctOptionIds: ['opt1'],
      },
      {
        type: 'true_false',
        text: 'إنجيل متى هو أول إنجيل في العهد الجديد',
        points: 1,
        correctBoolean: true,
      },
      {
        type: 'true_false',
        text: 'سؤال صح وخطأ بدون إجابة ظاهرة',
        points: 1,
      },
      {
        type: 'table_matching',
        text: 'وصّل كل إصحاح بالموضوع',
        points: 4,
        choices: [
          { id: 'c1', text: 'التطويبات' },
          { id: 'c2', text: 'الميلاد' },
        ],
        rows: [
          { id: 'r1', prompt: 'أصحاح 2', correctChoiceId: 'c2' },
          { id: 'r2', prompt: 'أصحاح 5', correctChoiceId: 'c1' },
        ],
      },
    ]);

    assert.equal(normalized.length, 4);
    assert.equal(normalized[0].needsAnswerReview, false);
    assert.deepEqual(normalized[0].correctOptionIds, ['opt1']);
    assert.equal(normalized[1].needsAnswerReview, false);
    assert.equal(normalized[1].correctBoolean, true);
    assert.equal(normalized[2].needsAnswerReview, true);
    assert.equal(normalized[3].needsAnswerReview, false);
    assert.equal(normalized[3].rows?.[0].correctChoiceId, 'c2');
  });
});

describe('competitionsEvents sync state', () => {
  it('increments monotonic version when broadcastCompetitionsUpdate is called', () => {
    const before = getCompetitionsSyncState();
    const after = broadcastCompetitionsUpdate();
    assert.ok(after.version > before.version);
    assert.equal(getCompetitionsSyncState().version, after.version);
  });
});

describe('parsePlainTextQuestions', () => {
  it('parses Arabic MCQ, True/False, and answer markers from extracted PDF/camera text', async () => {
    const { parsePlainTextQuestions } = await import('../src/utils/smartImportShared.ts');
    const sample = `
1. في أي مدينة وُلد الرب يسوع المسيح؟
أ) الناصرة
* ب) بيت لحم
ج) أورشليم
د) كفر ناحوم

2. إنجيل متى هو أول إنجيل في العهد الجديد (صح / خطأ)
الإجابة: صح
`;
    const res = parsePlainTextQuestions(sample, 'pdf_ai', 'matthew.pdf');
    assert.equal(res.questions.length, 2);
    assert.equal(res.questions[0].type, 'mcq');
    assert.equal(res.questions[0].options?.length, 4);
    assert.deepEqual(res.questions[0].correctOptionIds, ['opt-2']);
    assert.equal(res.questions[0].needsAnswerReview, false);

    assert.equal(res.questions[1].type, 'true_false');
    assert.equal(res.questions[1].correctBoolean, true);
    assert.equal(res.questions[1].needsAnswerReview, false);
  });
});

describe('validateCountryPhone', () => {
  it('validates Egypt (+20) exact 10 digits and Sudan (+249) exact 9 digits', async () => {
    const { validateCountryPhone } = await import('../src/utils/competitionsShared.ts');

    // Egypt
    const egOk = validateCountryPhone('EG', '1012345678', 'رقم التليفون');
    assert.equal(egOk.ok, true);
    if (egOk.ok) assert.equal(egOk.fullNumber, '+201012345678');

    const egShort = validateCountryPhone('EG', '101234567', 'رقم التليفون');
    assert.equal(egShort.ok, false);
    if (!egShort.ok) assert.ok(egShort.error.includes('ناقص'));

    const egLong = validateCountryPhone('EG', '01012345678', 'رقم التليفون');
    assert.equal(egLong.ok, false);
    if (!egLong.ok) assert.ok(egLong.error.includes('زايد'));

    // Sudan (Arabic digits supported too!)
    const sdOk = validateCountryPhone('SD', '٩١٢٣٤٥٦٧٨', 'رقم التليفون');
    assert.equal(sdOk.ok, true);
    if (sdOk.ok) assert.equal(sdOk.fullNumber, '+249912345678');

    const sdShort = validateCountryPhone('SD', '91234567', 'رقم التليفون');
    assert.equal(sdShort.ok, false);
    if (!sdShort.ok) assert.ok(sdShort.error.includes('ناقص'));

    const sdLong = validateCountryPhone('SD', '0912345678', 'رقم التليفون');
    assert.equal(sdLong.ok, false);
    if (!sdLong.ok) assert.ok(sdLong.error.includes('زايد'));
  });
});

