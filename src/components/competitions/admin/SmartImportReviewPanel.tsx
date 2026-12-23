import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Plus,
  Rocket,
  Save,
  Trash2,
  X,
} from 'lucide-react';
import type {
  CompetitionQuestionType,
  ExtractedQuestionDraft,
  SmartImportExtractionResult,
} from '../../../types/competitions';
import {
  competitionsApi,
  type AdminCompetitionItem,
  type AdminSeriesItem,
} from '../../../utils/competitionsApi';
import {
  buildCompetitionSlug,
  QUESTION_TYPE_LABELS,
} from '../../../utils/competitionsShared';
import { CompetitionCoverPicker } from './CompetitionCoverPicker';

interface SmartImportReviewPanelProps {
  extraction: SmartImportExtractionResult;
  seriesList: AdminSeriesItem[];
  competitionsList: AdminCompetitionItem[];
  onSaved: (info: {
    competitionId: string;
    competitionTitle: string;
    competitionSlug: string;
    savedCount: number;
    published: boolean;
    publishIssues: string[];
  }) => void;
  onCancel: () => void;
}

function makeTempId(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

export const SmartImportReviewPanel: React.FC<SmartImportReviewPanelProps> = ({
  extraction,
  seriesList,
  competitionsList,
  onSaved,
  onCancel,
}) => {
  const [questions, setQuestions] = useState<ExtractedQuestionDraft[]>(extraction.questions);
  const [mode, setMode] = useState<'new' | 'existing'>('new');
  const [seriesChoice, setSeriesChoice] = useState<string>(seriesList[0]?.id || '__new__');
  const [newSeriesTitle, setNewSeriesTitle] = useState('');
  const [newTitle, setNewTitle] = useState(extraction.suggestedTitle || 'مسابقة مستوردة');
  const [newDescription, setNewDescription] = useState(extraction.suggestedDescription || '');
  const [partNumber, setPartNumber] = useState<number>(() => {
    const sid = seriesList[0]?.id;
    const inSeries = sid ? competitionsList.filter((c) => c.seriesId === sid) : [];
    return inSeries.length > 0 ? Math.max(...inSeries.map((c) => c.partNumber || 0)) + 1 : 1;
  });
  const [customSlug, setCustomSlug] = useState('');
  const [coverImageUrl, setCoverImageUrl] = useState('');
  const [timerMinutes, setTimerMinutes] = useState('');
  const [maxAttempts, setMaxAttempts] = useState(1);
  const [showCorrectAnswers, setShowCorrectAnswers] = useState(true);
  const [existingCompId, setExistingCompId] = useState(competitionsList[0]?.id || '');
  const [replaceExisting, setReplaceExisting] = useState(false);

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const selectedSeriesTitle =
    seriesChoice === '__new__'
      ? newSeriesTitle.trim()
      : seriesList.find((s) => s.id === seriesChoice)?.title || '';

  const slugPreview = useMemo(
    () =>
      buildCompetitionSlug({
        seriesTitle: selectedSeriesTitle,
        title: newTitle,
        partNumber,
        customSlug: customSlug.trim() || undefined,
      }),
    [selectedSeriesTitle, newTitle, partNumber, customSlug]
  );

  const totalPoints = useMemo(
    () => questions.reduce((sum, q) => sum + (Number(q.points) || 1), 0),
    [questions]
  );

  const reviewPendingCount = useMemo(
    () =>
      questions.filter((q) => {
        if (q.type === 'true_false') return typeof q.correctBoolean !== 'boolean';
        if (q.type === 'text') return !String(q.correctText ?? '').trim();
        if (q.type === 'mcq') {
          return (q.options || []).length < 2 || (q.correctOptionIds || []).length === 0;
        }
        return (q.choices || []).length < 2 || (q.rows || []).length === 0;
      }).length,
    [questions]
  );

  const updateQuestion = (tempId: string, updater: (q: ExtractedQuestionDraft) => ExtractedQuestionDraft) => {
    setQuestions((prev) => prev.map((q) => (q.tempId === tempId ? updater(q) : q)));
  };

  const changeQuestionType = (tempId: string, nextType: CompetitionQuestionType) => {
    updateQuestion(tempId, (q) => {
      if (q.type === nextType) return q;
      if (nextType === 'true_false') {
        return {
          tempId: q.tempId,
          type: 'true_false',
          text: q.text,
          points: q.points || 1,
          explanation: q.explanation,
          correctBoolean: true,
          needsAnswerReview: false,
        };
      }
      if (nextType === 'text') {
        return {
          tempId: q.tempId,
          type: 'text',
          text: q.text,
          points: q.points || 1,
          explanation: q.explanation,
          correctText: '',
          acceptedAnswers: [],
          needsAnswerReview: true,
        };
      }
      if (nextType === 'table_matching') {
        const ch1 = { id: 'ch-1', text: 'الاختيار 1' };
        const ch2 = { id: 'ch-2', text: 'الاختيار 2' };
        return {
          tempId: q.tempId,
          type: 'table_matching',
          text: q.text,
          points: Math.max(2, q.points || 2),
          explanation: q.explanation,
          choices: [ch1, ch2],
          rows: [{ id: 'rw-1', prompt: 'العبارة 1', correctChoiceId: ch1.id }],
          partialCredit: true,
          needsAnswerReview: true,
        };
      }
      return {
        tempId: q.tempId,
        type: 'mcq',
        text: q.text,
        points: q.points || 1,
        explanation: q.explanation,
        allowMultiple: false,
        options: [
          { id: 'opt-1', text: 'الخيار الأول' },
          { id: 'opt-2', text: 'الخيار الثاني' },
          { id: 'opt-3', text: 'الخيار الثالث' },
        ],
        correctOptionIds: [],
        needsAnswerReview: true,
      };
    });
  };

  const handleAddManualQuestion = (type: CompetitionQuestionType) => {
    const tempId = makeTempId('q');
    if (type === 'true_false') {
      setQuestions((prev) => [
        ...prev,
        {
          tempId,
          type: 'true_false',
          text: '',
          points: 1,
          correctBoolean: true,
          needsAnswerReview: false,
        },
      ]);
      return;
    }
    if (type === 'text') {
      setQuestions((prev) => [
        ...prev,
        {
          tempId,
          type: 'text',
          text: '',
          points: 1,
          correctText: '',
          acceptedAnswers: [],
          needsAnswerReview: true,
        },
      ]);
      return;
    }
    if (type === 'table_matching') {
      setQuestions((prev) => [
        ...prev,
        {
          tempId,
          type: 'table_matching',
          text: '',
          points: 2,
          choices: [
            { id: 'ch-1', text: 'المقابل 1' },
            { id: 'ch-2', text: 'المقابل 2' },
          ],
          rows: [
            { id: 'rw-1', prompt: 'الصف 1', correctChoiceId: 'ch-1' },
            { id: 'rw-2', prompt: 'الصف 2', correctChoiceId: 'ch-2' },
          ],
          partialCredit: true,
          needsAnswerReview: false,
        },
      ]);
      return;
    }
    setQuestions((prev) => [
      ...prev,
      {
        tempId,
        type: 'mcq',
        text: '',
        points: 1,
        allowMultiple: false,
        options: [
          { id: 'opt-1', text: '' },
          { id: 'opt-2', text: '' },
          { id: 'opt-3', text: '' },
          { id: 'opt-4', text: '' },
        ],
        correctOptionIds: [],
        needsAnswerReview: true,
      },
    ]);
  };

  const handleSave = async (publishImmediately: boolean) => {
    setError('');
    const validQuestions = questions.filter((q) => q.text.trim().length > 0);
    if (validQuestions.length === 0) {
      setError('يجب وجود سؤال واحد على الأقل بنص واضح قبل الحفظ.');
      return;
    }
    if (mode === 'new') {
      if (!newTitle.trim()) {
        setError('يرجى إدخال عنوان المسابقة الجديدة.');
        return;
      }
      if (seriesChoice === '__new__' && !newSeriesTitle.trim()) {
        setError('يرجى كتابة اسم السلسلة الجديدة أو اختيار سلسلة موجودة.');
        return;
      }
    } else if (!existingCompId) {
      setError('يرجى اختيار المسابقة الموجودة.');
      return;
    }

    setSaving(true);
    try {
      const res = await competitionsApi.adminSmartSave({
        sourceType: extraction.sourceType,
        sourceLabel: extraction.sourceLabel,
        mode,
        competitionId: mode === 'existing' ? existingCompId : undefined,
        replaceExistingQuestions: mode === 'existing' ? replaceExisting : false,
        seriesId: mode === 'new' && seriesChoice !== '__new__' ? seriesChoice : undefined,
        newSeriesTitle: mode === 'new' && seriesChoice === '__new__' ? newSeriesTitle.trim() : undefined,
        newCompetitionTitle: mode === 'new' ? newTitle.trim() : undefined,
        newCompetitionDescription: mode === 'new' ? newDescription.trim() : undefined,
        partNumber: mode === 'new' ? Number(partNumber) || 1 : undefined,
        slug: mode === 'new' ? customSlug.trim() || undefined : undefined,
        coverImageUrl: mode === 'new' ? coverImageUrl || undefined : undefined,
        maxAttempts: mode === 'new' ? Number(maxAttempts) || 1 : undefined,
        timerMinutes:
          mode === 'new' && timerMinutes.trim() ? Number(timerMinutes) : null,
        showCorrectAnswersAfterSubmit: showCorrectAnswers,
        publishImmediately,
        questions: validQuestions,
      });

      onSaved({
        competitionId: res.competition.id,
        competitionTitle: res.competition.title,
        competitionSlug: res.competition.slug,
        savedCount: res.savedCount,
        published: res.published,
        publishIssues: res.publishIssues.map((i) => i.message),
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر حفظ الأسئلة.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      data-testid="smart-import-review-panel"
      className="bg-white dark:bg-slate-900 border-2 border-[#C99B3B]/70 dark:border-amber-600/50 rounded-2xl p-4 sm:p-6 space-y-5 shadow-md"
    >
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-amber-200/80 dark:border-slate-800 pb-4">
        <div className="space-y-1 min-w-0">
          <h3 className="text-base sm:text-lg font-bold text-[#0E2A47] dark:text-amber-100">
            مراجعة وتعديل الأسئلة المستخرجة ({questions.length} سؤال · {totalPoints} درجة)
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 break-words">
            المصدر: {extraction.sourceLabel}
          </p>
        </div>
        <button
          type="button"
          onClick={onCancel}
          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
        >
          <X className="w-4 h-4" aria-hidden="true" />
          <span>إلغاء</span>
        </button>
      </div>

      {/* Extraction warnings */}
      {extraction.warnings.length > 0 && (
        <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300/80 dark:border-amber-800 text-xs text-[#8B6514] dark:text-amber-200 space-y-1">
          <div className="font-bold flex items-center gap-1.5">
            <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>ملاحظات مهمة قبل الحفظ:</span>
          </div>
          <ul className="list-disc list-inside space-y-0.5 ps-1">
            {extraction.warnings.map((w, i) => (
              <li key={i}>{w}</li>
            ))}
          </ul>
        </div>
      )}

      {reviewPendingCount > 0 && (
        <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 text-xs font-bold text-rose-800 dark:text-rose-200">
          يوجد {reviewPendingCount} سؤال يحتاج تحديد الإجابة الصحيحة أو استكمال الخيارات قبل النشر.
          يمكنك الحفظ كمسودة الآن أو استكمال الإجابات والنشر فوراً.
        </div>
      )}

      {/* Destination Settings */}
      <div className="p-4 rounded-xl bg-[#FCF9F2] dark:bg-slate-950 border border-amber-200/80 dark:border-slate-800 space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setMode('new')}
            className={`px-3.5 py-2 rounded-xl text-xs font-bold cursor-pointer border ${
              mode === 'new'
                ? 'bg-[#0E2A47] text-white border-[#0E2A47]'
                : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-300 dark:border-slate-700'
            }`}
          >
            إنشاء مسابقة جديدة
          </button>
          <button
            type="button"
            onClick={() => setMode('existing')}
            disabled={competitionsList.length === 0}
            className={`px-3.5 py-2 rounded-xl text-xs font-bold cursor-pointer border disabled:opacity-50 ${
              mode === 'existing'
                ? 'bg-[#0E2A47] text-white border-[#0E2A47]'
                : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-300 dark:border-slate-700'
            }`}
          >
            إضافة إلى مسابقة موجودة
          </button>
        </div>

        {mode === 'new' ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 pt-1">
            <div>
              <label className="block text-[11px] font-bold mb-1">السلسلة</label>
              <select
                value={seriesChoice}
                onChange={(e) => {
                  const val = e.target.value;
                  setSeriesChoice(val);
                  if (val !== '__new__') {
                    const inSeries = competitionsList.filter((c) => c.seriesId === val);
                    setPartNumber(
                      inSeries.length > 0 ? Math.max(...inSeries.map((c) => c.partNumber || 0)) + 1 : 1
                    );
                  }
                }}
                className="w-full px-3 py-2 text-xs bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg"
              >
                {seriesList.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.title}
                  </option>
                ))}
                <option value="__new__">+ إنشاء سلسلة جديدة</option>
              </select>
            </div>

            {seriesChoice === '__new__' && (
              <div>
                <label className="block text-[11px] font-bold mb-1">اسم السلسلة الجديدة *</label>
                <input
                  type="text"
                  value={newSeriesTitle}
                  onChange={(e) => setNewSeriesTitle(e.target.value)}
                  placeholder="مثال: إنجيل لوقا"
                  className="w-full px-3 py-2 text-xs bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>
            )}

            <div>
              <label className="block text-[11px] font-bold mb-1">عنوان المسابقة *</label>
              <input
                type="text"
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                className="w-full px-3 py-2 text-xs bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-[11px] font-bold mb-1">رقم الجزء</label>
              <input
                type="number"
                min={1}
                value={partNumber}
                onChange={(e) => setPartNumber(Math.max(1, Number(e.target.value) || 1))}
                className="w-full px-3 py-2 text-xs font-mono bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-[11px] font-bold mb-1">الرابط المختصر (اختياري)</label>
              <input
                type="text"
                dir="ltr"
                value={customSlug}
                onChange={(e) => setCustomSlug(e.target.value)}
                placeholder={slugPreview}
                className="w-full px-3 py-2 text-xs font-mono text-left bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-[11px] font-bold mb-1">المؤقت بالدقائق (اختياري)</label>
              <input
                type="number"
                min={1}
                value={timerMinutes}
                onChange={(e) => setTimerMinutes(e.target.value)}
                placeholder="بدون مؤقت"
                className="w-full px-3 py-2 text-xs font-mono bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-[11px] font-bold mb-1">عدد المحاولات</label>
              <input
                type="number"
                min={1}
                max={20}
                value={maxAttempts}
                onChange={(e) => setMaxAttempts(Math.max(1, Number(e.target.value) || 1))}
                className="w-full px-3 py-2 text-xs font-mono bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg"
              />
            </div>

            <div className="sm:col-span-2 lg:col-span-3">
              <label className="block text-[11px] font-bold mb-1">وصف المسابقة (اختياري)</label>
              <input
                type="text"
                value={newDescription}
                onChange={(e) => setNewDescription(e.target.value)}
                placeholder="مثال: مسابقة الأصحاحات من 1 إلى 5..."
                className="w-full px-3 py-2 text-xs bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg"
              />
            </div>

            <div className="sm:col-span-2 lg:col-span-3">
              <CompetitionCoverPicker
                value={coverImageUrl}
                onChange={setCoverImageUrl}
                previewTitle={newTitle}
                previewSeriesTitle={selectedSeriesTitle}
                previewPartNumber={partNumber}
                previewDescription={newDescription}
                competitionHint={customSlug || slugPreview}
              />
            </div>

            <div className="sm:col-span-2 lg:col-span-3 flex flex-wrap items-center justify-between gap-2 text-[11px]">
              <label className="flex items-center gap-2 font-bold cursor-pointer">
                <input
                  type="checkbox"
                  checked={showCorrectAnswers}
                  onChange={(e) => setShowCorrectAnswers(e.target.checked)}
                  className="w-4 h-4 accent-[#0E2A47]"
                />
                <span>إظهار الإجابات الصحيحة للمشارك بعد التسليم</span>
              </label>
              <span dir="ltr" className="font-mono text-[#1E3A8A] dark:text-[#F2D17B]">
                /competitions/{slugPreview}#competition/{slugPreview}
              </span>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
            <div>
              <label className="block text-[11px] font-bold mb-1">اختر المسابقة</label>
              <select
                value={existingCompId}
                onChange={(e) => setExistingCompId(e.target.value)}
                className="w-full px-3 py-2 text-xs bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg"
              >
                {competitionsList.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.seriesTitle} — {c.title} ({c.questionCount} سؤال)
                  </option>
                ))}
              </select>
            </div>
            <label className="flex items-center gap-2 text-xs font-bold cursor-pointer pt-4">
              <input
                type="checkbox"
                checked={replaceExisting}
                onChange={(e) => setReplaceExisting(e.target.checked)}
                className="w-4 h-4 accent-red-600"
              />
              <span>استبدال الأسئلة الحالية بالكامل (فقط للمسودات بلا محاولات)</span>
            </label>
          </div>
        )}
      </div>

      {/* Questions List */}
      <div className="space-y-4">
        {questions.map((q, idx) => {
          const missingKey =
            (q.type === 'true_false' && typeof q.correctBoolean !== 'boolean') ||
            (q.type === 'text' && !String(q.correctText ?? '').trim()) ||
            (q.type === 'mcq' && ((q.options || []).length < 2 || (q.correctOptionIds || []).length === 0)) ||
            (q.type === 'table_matching' && ((q.choices || []).length < 2 || (q.rows || []).length === 0));

          return (
            <div
              key={q.tempId}
              className={`p-4 rounded-xl border space-y-3 ${
                missingKey
                  ? 'bg-amber-50/40 dark:bg-amber-950/20 border-amber-400 dark:border-amber-700'
                  : 'bg-[#FCF9F2]/60 dark:bg-slate-950 border-slate-200 dark:border-slate-800'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="px-2 py-0.5 rounded-md bg-[#0E2A47] text-[#F2D17B] font-mono text-xs font-bold">
                    س{idx + 1}
                  </span>
                  <select
                    value={q.type}
                    onChange={(e) => changeQuestionType(q.tempId, e.target.value as CompetitionQuestionType)}
                    className="px-2.5 py-1 text-xs font-bold bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg"
                  >
                    {(Object.keys(QUESTION_TYPE_LABELS) as CompetitionQuestionType[]).map((t) => (
                      <option key={t} value={t}>
                        {QUESTION_TYPE_LABELS[t]}
                      </option>
                    ))}
                  </select>
                  <label className="inline-flex items-center gap-1 text-[11px] font-bold">
                    <span>الدرجة:</span>
                    <input
                      type="number"
                      min={0.5}
                      step={0.5}
                      value={q.points}
                      onChange={(e) =>
                        updateQuestion(q.tempId, (curr) => ({
                          ...curr,
                          points: Math.max(0.5, Number(e.target.value) || 1),
                        }))
                      }
                      className="w-16 px-2 py-1 text-xs font-mono bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg"
                    />
                  </label>
                  {missingKey && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-200/90 dark:bg-amber-900 text-[#7A5509] dark:text-amber-100 text-[10px] font-bold">
                      <AlertTriangle className="w-3 h-3" aria-hidden="true" />
                      حدد الإجابة الصحيحة
                    </span>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => setQuestions((prev) => prev.filter((item) => item.tempId !== q.tempId))}
                  aria-label={`حذف السؤال ${idx + 1}`}
                  className="p-1.5 rounded-lg text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>

              <textarea
                rows={2}
                value={q.text}
                onChange={(e) => updateQuestion(q.tempId, (curr) => ({ ...curr, text: e.target.value }))}
                placeholder="اكتب نص السؤال..."
                className="w-full px-3 py-2 text-sm font-bold bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl"
              />

              {/* Type-specific controls */}
              {q.type === 'text' && (
                <div className="space-y-2">
                  <div>
                    <label className="block text-[11px] font-bold mb-1">الإجابة الصحيحة النموذجية</label>
                    <input
                      type="text"
                      value={q.correctText || ''}
                      onChange={(e) =>
                        updateQuestion(q.tempId, (curr) => ({
                          ...curr,
                          correctText: e.target.value,
                          needsAnswerReview: !e.target.value.trim(),
                          warning: undefined,
                        }))
                      }
                      placeholder="اكتب الإجابة الصحيحة..."
                      className="w-full px-3 py-2 text-xs bg-white dark:bg-slate-900 border border-emerald-300 dark:border-emerald-800 rounded-xl"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold mb-1">
                      إجابات بديلة مقبولة (اختياري — افصل بفاصلة ، أو |)
                    </label>
                    <input
                      type="text"
                      value={(q.acceptedAnswers || []).join(' | ')}
                      onChange={(e) =>
                        updateQuestion(q.tempId, (curr) => ({
                          ...curr,
                          acceptedAnswers: e.target.value
                            .split(/[|،,]/)
                            .map((s) => s.trim())
                            .filter(Boolean),
                        }))
                      }
                      placeholder="مثال: بيت لحم اليهودية | مدينة داود"
                      className="w-full px-3 py-1.5 text-xs bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg"
                    />
                  </div>
                </div>
              )}

              {q.type === 'true_false' && (
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      updateQuestion(q.tempId, (curr) => ({
                        ...curr,
                        correctBoolean: true,
                        needsAnswerReview: false,
                        warning: undefined,
                      }))
                    }
                    className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold border cursor-pointer ${
                      q.correctBoolean === true
                        ? 'bg-emerald-700 text-white border-emerald-700'
                        : 'bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-700'
                    }`}
                  >
                    {q.correctBoolean === true && <Check className="w-3.5 h-3.5" aria-hidden="true" />}
                    <span>الإجابة: صح</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      updateQuestion(q.tempId, (curr) => ({
                        ...curr,
                        correctBoolean: false,
                        needsAnswerReview: false,
                        warning: undefined,
                      }))
                    }
                    className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold border cursor-pointer ${
                      q.correctBoolean === false
                        ? 'bg-red-700 text-white border-red-700'
                        : 'bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-700'
                    }`}
                  >
                    {q.correctBoolean === false && <Check className="w-3.5 h-3.5" aria-hidden="true" />}
                    <span>الإجابة: خطأ</span>
                  </button>
                </div>
              )}

              {q.type === 'mcq' && (
                <div className="space-y-2">
                  <label className="inline-flex items-center gap-1.5 text-[11px] font-bold text-slate-600 dark:text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={Boolean(q.allowMultiple)}
                      onChange={(e) =>
                        updateQuestion(q.tempId, (curr) => ({
                          ...curr,
                          allowMultiple: e.target.checked,
                          correctOptionIds: e.target.checked
                            ? curr.correctOptionIds || []
                            : (curr.correctOptionIds || []).slice(0, 1),
                        }))
                      }
                      className="w-3.5 h-3.5 accent-[#0E2A47]"
                    />
                    <span>السماح بأكثر من إجابة صحيحة</span>
                  </label>

                  {(q.options || []).map((opt, oIdx) => {
                    const checked = (q.correctOptionIds || []).includes(opt.id);
                    return (
                      <div key={opt.id} className="flex items-center gap-2">
                        <input
                          type={q.allowMultiple ? 'checkbox' : 'radio'}
                          name={`correct-${q.tempId}`}
                          checked={checked}
                          onChange={() =>
                            updateQuestion(q.tempId, (curr) => {
                              const existing = curr.correctOptionIds || [];
                              const nextIds = curr.allowMultiple
                                ? existing.includes(opt.id)
                                  ? existing.filter((id) => id !== opt.id)
                                  : [...existing, opt.id]
                                : [opt.id];
                              return {
                                ...curr,
                                correctOptionIds: nextIds,
                                needsAnswerReview: nextIds.length === 0,
                                warning: nextIds.length === 0 ? curr.warning : undefined,
                              };
                            })
                          }
                          aria-label={`تحديد الخيار ${oIdx + 1} كإجابة صحيحة`}
                          className="w-4 h-4 accent-emerald-700 shrink-0 cursor-pointer"
                        />
                        <input
                          type="text"
                          value={opt.text}
                          onChange={(e) =>
                            updateQuestion(q.tempId, (curr) => ({
                              ...curr,
                              options: (curr.options || []).map((o) =>
                                o.id === opt.id ? { ...o, text: e.target.value } : o
                              ),
                            }))
                          }
                          placeholder={`خيار ${oIdx + 1}`}
                          className={`flex-1 px-3 py-1.5 text-xs rounded-lg border ${
                            checked
                              ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-400 font-bold'
                              : 'bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-700'
                          }`}
                        />
                        <button
                          type="button"
                          onClick={() =>
                            updateQuestion(q.tempId, (curr) => ({
                              ...curr,
                              options: (curr.options || []).filter((o) => o.id !== opt.id),
                              correctOptionIds: (curr.correctOptionIds || []).filter((id) => id !== opt.id),
                            }))
                          }
                          aria-label="حذف الخيار"
                          className="p-1 text-slate-400 hover:text-red-600 cursor-pointer"
                        >
                          <X className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    );
                  })}

                  <button
                    type="button"
                    onClick={() =>
                      updateQuestion(q.tempId, (curr) => {
                        const list = curr.options || [];
                        return {
                          ...curr,
                          options: [...list, { id: `opt-${Date.now()}-${list.length}`, text: '' }],
                        };
                      })
                    }
                    className="inline-flex items-center gap-1 text-[11px] font-bold text-[#1E3A8A] dark:text-[#F2D17B] hover:underline cursor-pointer"
                  >
                    <Plus className="w-3 h-3" aria-hidden="true" /> إضافة خيار
                  </button>
                </div>
              )}

              {q.type === 'table_matching' && (
                <div className="space-y-3">
                  <div className="space-y-1.5">
                    <div className="text-[11px] font-bold text-slate-600 dark:text-slate-300">
                      قائمة الإجابات (العمود الثاني):
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {(q.choices || []).map((ch, cIdx) => (
                        <div key={ch.id} className="flex items-center gap-1 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2 py-1">
                          <input
                            type="text"
                            value={ch.text}
                            onChange={(e) =>
                              updateQuestion(q.tempId, (curr) => ({
                                ...curr,
                                choices: (curr.choices || []).map((c) =>
                                  c.id === ch.id ? { ...c, text: e.target.value } : c
                                ),
                              }))
                            }
                            placeholder={`إجابة ${cIdx + 1}`}
                            className="w-32 text-xs bg-transparent focus:outline-none"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              updateQuestion(q.tempId, (curr) => ({
                                ...curr,
                                choices: (curr.choices || []).filter((c) => c.id !== ch.id),
                              }))
                            }
                            className="text-slate-400 hover:text-red-600 cursor-pointer"
                          >
                            <X className="w-3 h-3" aria-hidden="true" />
                          </button>
                        </div>
                      ))}
                      <button
                        type="button"
                        onClick={() =>
                          updateQuestion(q.tempId, (curr) => ({
                            ...curr,
                            choices: [...(curr.choices || []), { id: `ch-${Date.now()}`, text: '' }],
                          }))
                        }
                        className="px-2.5 py-1 rounded-lg border border-dashed border-amber-400 text-[11px] font-bold text-[#8B6514] dark:text-[#F2D17B] cursor-pointer"
                      >
                        + إجابة
                      </button>
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <div className="text-[11px] font-bold text-slate-600 dark:text-slate-300">
                      الصفوف (العمود الأول) والإجابة الصحيحة لكل صف:
                    </div>
                    {(q.rows || []).map((rw, rIdx) => (
                      <div key={rw.id} className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                        <input
                          type="text"
                          value={rw.prompt}
                          onChange={(e) =>
                            updateQuestion(q.tempId, (curr) => ({
                              ...curr,
                              rows: (curr.rows || []).map((r) =>
                                r.id === rw.id ? { ...r, prompt: e.target.value } : r
                              ),
                            }))
                          }
                          placeholder={`عبارة ${rIdx + 1}`}
                          className="flex-1 px-2.5 py-1.5 text-xs bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg"
                        />
                        <select
                          value={rw.correctChoiceId}
                          onChange={(e) =>
                            updateQuestion(q.tempId, (curr) => ({
                              ...curr,
                              rows: (curr.rows || []).map((r) =>
                                r.id === rw.id ? { ...r, correctChoiceId: e.target.value } : r
                              ),
                              needsAnswerReview: false,
                            }))
                          }
                          className="px-2.5 py-1.5 text-xs bg-white dark:bg-slate-900 border border-emerald-400 rounded-lg"
                        >
                          {(q.choices || []).map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.text || '—'}
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          onClick={() =>
                            updateQuestion(q.tempId, (curr) => ({
                              ...curr,
                              rows: (curr.rows || []).filter((r) => r.id !== rw.id),
                            }))
                          }
                          className="p-1 text-slate-400 hover:text-red-600 cursor-pointer self-end sm:self-center"
                        >
                          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    ))}
                    <button
                      type="button"
                      onClick={() =>
                        updateQuestion(q.tempId, (curr) => ({
                          ...curr,
                          rows: [
                            ...(curr.rows || []),
                            {
                              id: `rw-${Date.now()}`,
                              prompt: '',
                              correctChoiceId: curr.choices?.[0]?.id || '',
                            },
                          ],
                        }))
                      }
                      className="inline-flex items-center gap-1 text-[11px] font-bold text-[#1E3A8A] dark:text-[#F2D17B] hover:underline cursor-pointer"
                    >
                      <Plus className="w-3 h-3" aria-hidden="true" /> إضافة صف
                    </button>
                  </div>
                </div>
              )}

              <input
                type="text"
                value={q.explanation || ''}
                onChange={(e) => updateQuestion(q.tempId, (curr) => ({ ...curr, explanation: e.target.value }))}
                placeholder="شرح الإجابة أو الشاهد الكتابي (اختياري)"
                className="w-full px-3 py-1.5 text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg"
              />
              {q.warning && (
                <p className="text-[11px] font-semibold text-amber-800 dark:text-amber-300">
                  تنبيه: {q.warning}
                </p>
              )}
            </div>
          );
        })}
      </div>

      {/* Quick add manual question right inside review */}
      <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-amber-200/70 dark:border-slate-800">
        <span className="text-xs font-bold text-slate-600 dark:text-slate-300">إضافة سؤال يدوي:</span>
        <button
          type="button"
          onClick={() => handleAddManualQuestion('mcq')}
          className="px-3 py-1.5 rounded-lg border border-amber-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-bold cursor-pointer"
        >
          + اختيار من متعدد
        </button>
        <button
          type="button"
          onClick={() => handleAddManualQuestion('true_false')}
          className="px-3 py-1.5 rounded-lg border border-amber-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-bold cursor-pointer"
        >
          + صح أو خطأ
        </button>
        <button
          type="button"
          onClick={() => handleAddManualQuestion('table_matching')}
          className="px-3 py-1.5 rounded-lg border border-amber-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-bold cursor-pointer"
        >
          + توصيل / جدول
        </button>
        <button
          type="button"
          onClick={() => handleAddManualQuestion('text')}
          className="px-3 py-1.5 rounded-lg border border-amber-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-bold cursor-pointer"
        >
          + إجابة كتابية
        </button>
      </div>

      {error && (
        <p
          role="alert"
          className="p-3 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs font-bold text-red-700 dark:text-red-300"
        >
          {error}
        </p>
      )}

      {/* Save & Publish Actions */}
      <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-amber-200/80 dark:border-slate-800">
        <button
          type="button"
          disabled={saving}
          onClick={() => handleSave(false)}
          data-testid="smart-import-save-draft-btn"
          className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-gradient-to-l from-[#0E2A47] to-[#1E3A8A] text-white text-xs font-bold cursor-pointer disabled:opacity-60"
        >
          <Save className="w-4 h-4" aria-hidden="true" />
          <span>{saving ? 'جاري الحفظ...' : 'حفظ كمسودة للمراجعة'}</span>
        </button>
        <button
          type="button"
          disabled={saving}
          onClick={() => handleSave(true)}
          data-testid="smart-import-publish-btn"
          className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold cursor-pointer disabled:opacity-60"
        >
          <Rocket className="w-4 h-4" aria-hidden="true" />
          <span>{saving ? 'جاري النشر...' : 'حفظ ونشر فوراً للجميع'}</span>
        </button>
      </div>
    </div>
  );
};
