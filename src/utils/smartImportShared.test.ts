import assert from 'node:assert/strict';
import test from 'node:test';
import JSZip from 'jszip';
import { parsePlainTextQuestions } from './smartImportShared.ts';
import { extractQuestionsFromWordBytes } from './wordDocxExtractor.ts';

test('Plain text: strips church headers, titles, instructions, metadata, page numbers and keeps ONLY questions & answers', () => {
  const noisyQuiz = `
بسم الأب والابن والروح القدس الإله الواحد آمين
أسرة القديس أغسطينوس للشباب الجامعي والخريجين
مسابقة إنجيل متى - الجزء الأول
الأصحاحات من 1 إلى 7
====================================
الاسم الثلاثي:
رقم التليفون:
الكلية:
تعليمات هامة: أجب عن جميع الأسئلة الآتية بدقة.
------------------------------------
أولاً: اختر الإجابة الصحيحة
١. في أي مدينة وُلد الرب يسوع المسيح؟ (2 درجة)
أ) الناصرة
ب) بيت لحم ✓
ج) أورشليم
د) أريحا
الشاهد: متى 2: 1

٢. من هو الذي عمّد الرب يسوع؟
أ) بطرس   ب) يوحنا المعمدان   ج) أندراوس   د) بولس
الإجابة: ب

3. أين أمضى الرب يسوع أربعين يوماً صائماً؟ أ) الجليل ب) البرية ج) أريحا د) بيت عنيا

صفحة 1 من 2

ثانياً: ضع علامة صح أو خطأ
1. جاء المجوس من المشرق ساجدين للطفل يسوع (صح / خطأ)
2. رفض هيرودس الملك سماع خبر ميلاد الملك الجديد

انتهت الأسئلة - مع تمنياتنا لكم بالتوفيق
صلوا من أجلنا

نموذج الإجابة:
3- ب
`;

  const res = parsePlainTextQuestions(noisyQuiz, 'plain_text', 'matthew-part1.txt');
  assert.equal(res.sourceType, 'plain_text');
  assert.equal(res.suggestedTitle, 'مسابقة إنجيل متى - الجزء الأول');

  // MUST have strictly 5 real questions — ZERO titles, headers, instructions, or metadata!
  assert.equal(res.questions.length, 5, `Expected 5 questions, got ${res.questions.length}: ${res.questions.map((q) => q.text).join(' | ')}`);

  // Ensure no heading/banner leaked into any question text
  const forbidden = ['بسم الأب', 'أسرة القديس', 'مسابقة إنجيل متى', 'الأصحاحات', 'تعليمات', 'أولاً', 'ثانياً', 'الاسم', 'رقم التليفون', 'صفحة 1', 'انتهت الأسئلة', 'صلوا من أجلنا', 'نموذج الإجابة'];
  for (const q of res.questions) {
    for (const f of forbidden) {
      assert.equal(q.text.includes(f), false, `Forbidden heading leaked into question: "${q.text}"`);
    }
  }

  // Q1: Arabic digits, points=2, marker ✓ on option 2, verse in explanation
  assert.equal(res.questions[0].type, 'mcq');
  assert.equal(res.questions[0].points, 2);
  assert.equal(res.questions[0].options?.length, 4);
  assert.deepEqual(res.questions[0].correctOptionIds, ['opt-2']);
  assert.equal(res.questions[0].options?.[1].text, 'بيت لحم');
  assert.equal(res.questions[0].explanation, 'متى 2: 1');

  // Q2: inline options on one line + answer line
  assert.equal(res.questions[1].type, 'mcq');
  assert.equal(res.questions[1].options?.length, 4);
  assert.deepEqual(res.questions[1].correctOptionIds, ['opt-2']);

  // Q3: stem + inline options on same line + answer from bottom answer key section
  assert.equal(res.questions[2].type, 'mcq');
  assert.equal(res.questions[2].text, 'أين أمضى الرب يسوع أربعين يوماً صائماً؟');
  assert.equal(res.questions[2].options?.length, 4);
  assert.deepEqual(res.questions[2].correctOptionIds, ['opt-2']);

  // Q4 & Q5: True/False detected from inline marker and section header
  assert.equal(res.questions[3].type, 'true_false');
  assert.equal(res.questions[3].text.includes('صح / خطأ'), false);
  assert.equal(res.questions[4].type, 'true_false');
});

test('Plain text: handles multiple answer keys in bottom section across compact line', () => {
  const txt = `
اختبار قصير في سفر التكوين

1. في كم يوم خلق الله السماء والأرض؟
أ) 5 أيام
ب) 6 أيام
ج) 7 أيام

2. من هو أول إنسان خلقه الله؟
أ) نوح
ب) آدم
ج) إبراهيم

3. كان هابيل راعياً للغنم (صح / خطأ)

الإجابات الصحيحة:
1- ب | 2- آدم | 3- صح
`;
  const res = parsePlainTextQuestions(txt, 'plain_text', 'genesis.txt');
  assert.equal(res.questions.length, 3);
  assert.deepEqual(res.questions[0].correctOptionIds, ['opt-2']);
  assert.deepEqual(res.questions[1].correctOptionIds, ['opt-2']);
  assert.equal(res.questions[2].type, 'true_false');
  assert.equal(res.questions[2].correctBoolean, true);
  assert.equal(res.questions[2].needsAnswerReview, false);
});

test('Plain text: rejects empty or heading-only input cleanly without fabricating fake questions', () => {
  const onlyTitles = `
مسابقة القديس أغسطينوس
الجزء الثاني - الأصحاح 3
أولاً: اختر الإجابة الصحيحة
الاسم:
التاريخ:
`;
  assert.throws(() => parsePlainTextQuestions(onlyTitles, 'plain_text', 'empty.txt'));
});

test('Word .docx: skips Word Heading/Title styles, reads auto-numbering, highlighted/colored answers, and tables', async () => {
  const zip = new JSZip();

  const stylesXml = `<?xml version="1.0" encoding="UTF-8"?>
  <w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
    <w:style w:type="paragraph" w:styleId="CustomTitle"><w:name w:val="Title"/></w:style>
    <w:style w:type="paragraph" w:styleId="SecHead"><w:name w:val="heading 1"/></w:style>
  </w:styles>`;

  const numberingXml = `<?xml version="1.0" encoding="UTF-8"?>
  <w:numbering xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
    <w:abstractNum w:abstractNumId="1">
      <w:lvl w:ilvl="0"><w:numFmt w:val="decimal"/><w:lvlText w:val="%1."/></w:lvl>
    </w:abstractNum>
    <w:num w:numId="10"><w:abstractNumId w:val="1"/></w:num>
  </w:numbering>`;

  const documentXml = `<?xml version="1.0" encoding="UTF-8"?>
  <w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
    <w:body>
      <w:p><w:pPr><w:pStyle w:val="CustomTitle"/></w:pPr><w:r><w:t>مسابقة رسائل بولس الرسول</w:t></w:r></w:p>
      <w:p><w:pPr><w:pStyle w:val="SecHead"/></w:pPr><w:r><w:t>أولاً: أسئلة اختيار من متعدد</w:t></w:r></w:p>

      <w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="10"/></w:numPr></w:pPr><w:r><w:t>أين وُلد القديس بولس الرسول؟</w:t></w:r></w:p>
      <w:p><w:r><w:t>أ) أورشليم</w:t></w:r></w:p>
      <w:p><w:r><w:rPr><w:highlight w:val="yellow"/></w:rPr><w:t>ب) طرسوس</w:t></w:r></w:p>
      <w:p><w:r><w:t>ج) أنطاكية</w:t></w:r></w:p>
      <w:p><w:r><w:t>د) الإسكندرية</w:t></w:r></w:p>

      <w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="10"/></w:numPr></w:pPr><w:r><w:t>ما عدد رسائل بولس الرسول؟</w:t></w:r></w:p>
      <w:p><w:r><w:t>أ) 10 رسائل</w:t></w:r></w:p>
      <w:p><w:r><w:t>ب) 12 رسالة</w:t></w:r></w:p>
      <w:p><w:r><w:rPr><w:color w:val="008000"/><w:b/></w:rPr><w:t>ج) 14 رسالة</w:t></w:r></w:p>

      <w:p><w:r><w:t>3. كان بولس من سبط يهوذا (صح / خطأ)</w:t></w:r></w:p>
      <w:p><w:r><w:t>الإجابة: خطأ</w:t></w:r></w:p>

      <w:tbl>
        <w:tr>
          <w:tc><w:p><w:r><w:t>الشخصية</w:t></w:r></w:p></w:tc>
          <w:tc><w:p><w:r><w:t>العمل</w:t></w:r></w:p></w:tc>
        </w:tr>
        <w:tr>
          <w:tc><w:p><w:r><w:t>موسى</w:t></w:r></w:p></w:tc>
          <w:tc><w:p><w:r><w:t>استلم الشريعة</w:t></w:r></w:p></w:tc>
        </w:tr>
        <w:tr>
          <w:tc><w:p><w:r><w:t>نوح</w:t></w:r></w:p></w:tc>
          <w:tc><w:p><w:r><w:t>بنى الفلك</w:t></w:r></w:p></w:tc>
        </w:tr>
      </w:tbl>
    </w:body>
  </w:document>`;

  zip.file('word/styles.xml', stylesXml);
  zip.file('word/numbering.xml', numberingXml);
  zip.file('word/document.xml', documentXml);

  const bytes = await zip.generateAsync({ type: 'uint8array' });
  const res = await extractQuestionsFromWordBytes(bytes, 'paul-epistles.docx');

  assert.equal(res.sourceType, 'word_doc');
  assert.equal(res.suggestedTitle, 'مسابقة رسائل بولس الرسول');
  assert.equal(res.questions.length, 4);

  // Q1: highlight auto-detected as correct answer (طرسوس)
  assert.equal(res.questions[0].type, 'mcq');
  assert.equal(res.questions[0].text, 'أين وُلد القديس بولس الرسول؟');
  assert.deepEqual(res.questions[0].correctOptionIds, ['opt-2']);
  assert.equal(res.questions[0].needsAnswerReview, false);

  // Q2: green colored + bold auto-detected as correct answer (14 رسالة)
  assert.equal(res.questions[1].type, 'mcq');
  assert.equal(res.questions[1].text, 'ما عدد رسائل بولس الرسول؟');
  assert.deepEqual(res.questions[1].correctOptionIds, ['opt-3']);
  assert.equal(res.questions[1].needsAnswerReview, false);

  // Q3: True/False with inline answer خطأ
  assert.equal(res.questions[2].type, 'true_false');
  assert.equal(res.questions[2].correctBoolean, false);
  assert.equal(res.questions[2].needsAnswerReview, false);

  // Q4: 2-column matching table
  assert.equal(res.questions[3].type, 'table_matching');
  assert.equal(res.questions[3].rows?.length, 2);
  assert.equal(res.questions[3].choices?.length, 2);
});

test('Word .docx: rejects legacy .doc binary with clear Arabic message', async () => {
  const oleBytes = new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
  await assert.rejects(
    () => extractQuestionsFromWordBytes(oleBytes, 'old-quiz.doc'),
    /\.docx/
  );
});
