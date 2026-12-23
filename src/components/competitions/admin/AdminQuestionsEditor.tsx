import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowRight,
  ArrowUp,
  Copy,
  Edit3,
  GripVertical,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import type {
  CompetitionPart,
  CompetitionQuestion,
  CompetitionQuestionType,
  McqOption,
  TableMatchingChoice,
  TableMatchingRow,
} from '../../../types/competitions';
import { competitionsApi, CompetitionsApiError } from '../../../utils/competitionsApi';
import {
  clampQuestionImageMaxHeight,
  clampQuestionImageWidth,
  DEFAULT_QUESTION_IMAGE_MAX_HEIGHT_PX,
  DEFAULT_QUESTION_IMAGE_WIDTH_PERCENT,
  normalizeQuestionImageFit,
  QUESTION_TYPE_LABELS,
} from '../../../utils/competitionsShared';
import { QuestionImageBlock } from '../QuestionImageBlock';
import { QuestionImageEditorField } from './QuestionImageEditorField';

interface AdminQuestionsEditorProps {
  competitionId: string;
  onBack: () => void;
}

interface QuestionDraft {
  id?: string;
  type: CompetitionQuestionType;
  text: string;
  points: number;
  explanation: string;
  imageUrl: string;
  imageWidthPercent: number;
  imageMaxHeightPx: number;
  imageFit: 'contain' | 'cover';
  allowMultiple: boolean;
  options: McqOption[];
  correctOptionIds: string[];
  correctBoolean: boolean;
  choices: TableMatchingChoice[];
  rows: TableMatchingRow[];
  partialCredit: boolean;
  correctText: string;
  acceptedAnswers: string[];
  textPlaceholder: string;
}

function makeUid(prefix: string): string {
  return `${prefix}_${Math.random().toString(36).slice(2, 9)}`;
}

function createEmptyDraft(type: CompetitionQuestionType = 'mcq'): QuestionDraft {
  const o1 = makeUid('opt');
  const o2 = makeUid('opt');
  const c1 = makeUid('ch');
  const c2 = makeUid('ch');
  return {
    type,
    text: '',
    points: 1,
    explanation: '',
    imageUrl: '',
    imageWidthPercent: DEFAULT_QUESTION_IMAGE_WIDTH_PERCENT,
    imageMaxHeightPx: DEFAULT_QUESTION_IMAGE_MAX_HEIGHT_PX,
    imageFit: 'contain',
    allowMultiple: false,
    options: [
      { id: o1, text: '' },
      { id: o2, text: '' },
    ],
    correctOptionIds: [o1],
    correctBoolean: true,
    choices: [
      { id: c1, text: '' },
      { id: c2, text: '' },
    ],
    rows: [{ id: makeUid('row'), prompt: '', correctChoiceId: c1 }],
    partialCredit: true,
    correctText: '',
    acceptedAnswers: [],
    textPlaceholder: '',
  };
}

function questionToDraft(q: CompetitionQuestion): QuestionDraft {
  return {
    id: q.id,
    type: q.type,
    text: q.text,
    points: q.points,
    explanation: q.explanation || '',
    imageUrl: q.imageUrl || '',
    imageWidthPercent: clampQuestionImageWidth(q.imageWidthPercent),
    imageMaxHeightPx: clampQuestionImageMaxHeight(q.imageMaxHeightPx),
    imageFit: normalizeQuestionImageFit(q.imageFit),
    allowMultiple: Boolean(q.allowMultiple),
    options: q.options?.length ? q.options.map((o) => ({ ...o })) : createEmptyDraft('mcq').options,
    correctOptionIds: q.correctOptionIds ? [...q.correctOptionIds] : [],
    correctBoolean: typeof q.correctBoolean === 'boolean' ? q.correctBoolean : true,
    choices: q.choices?.length ? q.choices.map((c) => ({ ...c })) : createEmptyDraft('table_matching').choices,
    rows: q.rows?.length ? q.rows.map((r) => ({ ...r })) : createEmptyDraft('table_matching').rows,
    partialCredit: q.partialCredit !== false,
    correctText: q.correctText || '',
    acceptedAnswers: Array.isArray(q.acceptedAnswers) ? [...q.acceptedAnswers] : [],
    textPlaceholder: q.textPlaceholder || '',
  };
}

function buildPayload(draft: QuestionDraft): Record<string, unknown> {
  const base: Record<string, unknown> = {
    type: draft.type,
    text: draft.text.trim(),
    points: Number(draft.points) || 1,
    explanation: draft.explanation.trim() || undefined,
    imageUrl: draft.imageUrl.trim() || undefined,
    imageWidthPercent: draft.imageUrl.trim() ? clampQuestionImageWidth(draft.imageWidthPercent) : undefined,
    imageMaxHeightPx: draft.imageUrl.trim() ? clampQuestionImageMaxHeight(draft.imageMaxHeightPx) : undefined,
    imageFit: draft.imageUrl.trim() ? normalizeQuestionImageFit(draft.imageFit) : undefined,
  };
  if (draft.type === 'mcq') {
    base.allowMultiple = draft.allowMultiple;
    base.options = draft.options.map((o) => ({ id: o.id, text: o.text.trim() }));
    base.correctOptionIds = draft.correctOptionIds.filter((id) =>
      draft.options.some((o) => o.id === id)
    );
  } else if (draft.type === 'true_false') {
    base.correctBoolean = draft.correctBoolean;
  } else if (draft.type === 'text') {
    base.correctText = draft.correctText.trim();
    base.acceptedAnswers = draft.acceptedAnswers.map((a) => a.trim()).filter(Boolean);
    base.textPlaceholder = draft.textPlaceholder.trim() || undefined;
  } else {
    base.choices = draft.choices.map((c) => ({ id: c.id, text: c.text.trim() }));
    base.rows = draft.rows.map((r) => ({
      id: r.id,
      prompt: r.prompt.trim(),
      correctChoiceId: r.correctChoiceId,
    }));
    base.partialCredit = draft.partialCredit;
  }
  return base;
}

export const AdminQuestionsEditor: React.FC<AdminQuestionsEditorProps> = ({
  competitionId,
  onBack,
}) => {
  const [competition, setCompetition] = useState<CompetitionPart | null>(null);
  const [questions, setQuestions] = useState<CompetitionQuestion[]>([]);
  const [attemptCount, setAttemptCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState<{ tone: 'ok' | 'err'; text: string } | null>(null);
  const [draft, setDraft] = useState<QuestionDraft | null>(null);
  const [dragIdx, setDragIdx] = useState<number | null>(null);

  // Warning modal when modifying/deleting a question that already has attempts
  const [confirmEditModal, setConfirmEditModal] = useState<{
    kind: 'save' | 'delete';
    questionId?: string;
    payload?: Record<string, unknown>;
    affectedAttemptsCount: number;
    message: string;
  } | null>(null);

  const loadQuestions = useCallback(async () => {
    setLoading(true);
    try {
      const res = await competitionsApi.adminListQuestions(competitionId);
      setCompetition(res.competition);
      setQuestions(res.questions);
      setAttemptCount(res.attemptCount);
    } catch (err) {
      setFeedback({
        tone: 'err',
        text: err instanceof Error ? err.message : 'تعذر تحميل الأسئلة.',
      });
    } finally {
      setLoading(false);
    }
  }, [competitionId]);

  useEffect(() => {
    loadQuestions();
  }, [loadQuestions]);

  const handleSaveDraft = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft) return;
    setFeedback(null);
    const payload = buildPayload(draft);
    try {
      if (draft.id) {
        await competitionsApi.adminUpdateQuestion(draft.id, payload);
        setFeedback({ tone: 'ok', text: 'تم تحديث السؤال بنجاح.' });
      } else {
        await competitionsApi.adminCreateQuestion(competitionId, payload);
        setFeedback({ tone: 'ok', text: 'تمت إضافة السؤال بنجاح.' });
      }
      setDraft(null);
      loadQuestions();
    } catch (err) {
      if (err instanceof CompetitionsApiError && err.requiresConfirmation && draft.id) {
        setConfirmEditModal({
          kind: 'save',
          questionId: draft.id,
          payload,
          affectedAttemptsCount: err.affectedAttemptsCount ?? attemptCount,
          message: err.message,
        });
        return;
      }
      setFeedback({
        tone: 'err',
        text: err instanceof Error ? err.message : 'تعذر حفظ السؤال.',
      });
    }
  };

  const handleDeleteQuestion = async (id: string) => {
    setFeedback(null);
    try {
      await competitionsApi.adminDeleteQuestion(id);
      setFeedback({ tone: 'ok', text: 'تم حذف السؤال.' });
      loadQuestions();
    } catch (err) {
      if (err instanceof CompetitionsApiError && err.requiresConfirmation) {
        setConfirmEditModal({
          kind: 'delete',
          questionId: id,
          affectedAttemptsCount: err.affectedAttemptsCount ?? attemptCount,
          message: err.message,
        });
        return;
      }
      setFeedback({
        tone: 'err',
        text: err instanceof Error ? err.message : 'تعذر حذف السؤال.',
      });
    }
  };

  const executeConfirmedChange = async (recalculate: boolean) => {
    const questionId = confirmEditModal?.questionId;
    if (!confirmEditModal || typeof questionId !== 'string') return;
    const modal = confirmEditModal;
    setConfirmEditModal(null);
    try {
      if (modal.kind === 'save' && modal.payload) {
        const res = await competitionsApi.adminUpdateQuestion(questionId, {
          ...modal.payload,
          confirmPublishedEdit: true,
          recalculateAttempts: recalculate,
        });
        setFeedback({
          tone: 'ok',
          text: recalculate
            ? `تم تحديث السؤال وإعادة تصحيح ${res.recalculatedCount} محاولة سابقة.`
            : 'تم تحديث السؤال مع الإبقاء على الدرجات السابقة كما هي.',
        });
        setDraft(null);
      } else if (modal.kind === 'delete') {
        await competitionsApi.adminDeleteQuestion(questionId, {
          confirm: true,
          recalculate,
        });
        setFeedback({
          tone: 'ok',
          text: recalculate
            ? 'تم حذف السؤال وإعادة حساب المحاولات السابقة.'
            : 'تم حذف السؤال مع الاحتفاظ بالدرجات السابقة.',
        });
      }
      loadQuestions();
    } catch (err) {
      setFeedback({
        tone: 'err',
        text: err instanceof Error ? err.message : 'تعذر تنفيذ التعديل.',
      });
    }
  };

  const persistReorder = async (ordered: CompetitionQuestion[]) => {
    setQuestions(ordered);
    try {
      await competitionsApi.adminReorderQuestions(
        competitionId,
        ordered.map((q) => q.id)
      );
      setFeedback({ tone: 'ok', text: 'تم حفظ الترتيب الجديد للأسئلة.' });
    } catch (err) {
      setFeedback({
        tone: 'err',
        text: err instanceof Error ? err.message : 'تعذر حفظ الترتيب.',
      });
      loadQuestions();
    }
  };

  const moveItem = (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= questions.length) return;
    const next = [...questions];
    const [item] = next.splice(idx, 1);
    next.splice(target, 0, item);
    persistReorder(next);
  };

  const handleDrop = (targetIdx: number) => {
    if (dragIdx === null || dragIdx === targetIdx) {
      setDragIdx(null);
      return;
    }
    const next = [...questions];
    const [item] = next.splice(dragIdx, 1);
    next.splice(targetIdx, 0, item);
    setDragIdx(null);
    persistReorder(next);
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 text-xs font-bold text-[#0E2A47] dark:text-amber-200 hover:underline cursor-pointer"
          >
            <ArrowRight className="w-4 h-4" />
            <span>العودة للسلاسل والأجزاء</span>
          </button>
          <h2 className="text-lg font-bold text-[#0E2A47] dark:text-slate-100">
            أسئلة: {competition?.title || '...'}
          </h2>
          {attemptCount > 0 && (
            <p className="text-xs font-semibold text-amber-700 dark:text-amber-300">
              تنبيه: توجد {attemptCount} محاولة سابقة على هذه المسابقة — عند تعديل إجابة صحيحة سيُعرض عليك خيار إعادة الحساب أو الإبقاء على الدرجات السابقة.
            </p>
          )}
        </div>

        <button
          type="button"
          data-testid="admin-add-question-btn"
          onClick={() => setDraft(createEmptyDraft('mcq'))}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-gradient-to-l from-[#C99B3B] to-[#D9AE4E] text-[#0E2A47] text-xs font-bold cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          <span>إضافة سؤال جديد</span>
        </button>
      </div>

      {feedback && (
        <div
          role="alert"
          className={`p-3 rounded-xl text-xs font-bold flex items-center justify-between gap-2 ${
            feedback.tone === 'ok'
              ? 'bg-emerald-50 text-emerald-800 border border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-200 dark:border-emerald-900'
              : 'bg-red-50 text-red-800 border border-red-200 dark:bg-red-950/40 dark:text-red-200 dark:border-red-900'
          }`}
        >
          <span>{feedback.text}</span>
          <button type="button" onClick={() => setFeedback(null)} className="cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {loading ? (
        <div className="bg-white dark:bg-slate-900 rounded-2xl p-8 text-center text-xs text-slate-500">
          جاري تحميل الأسئلة...
        </div>
      ) : questions.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 border border-dashed border-amber-300 dark:border-slate-700 rounded-2xl p-10 text-center text-sm font-semibold text-slate-500">
          لا توجد أسئلة بعد. أضف أول سؤال أو استورد الأسئلة من قالب Excel.
        </div>
      ) : (
        <div className="space-y-3">
          {questions.map((q, idx) => (
            <div
              key={q.id}
              draggable
              onDragStart={() => setDragIdx(idx)}
              onDragOver={(e) => e.preventDefault()}
              onDrop={() => handleDrop(idx)}
              data-testid={`admin-question-row-${idx}`}
              className="bg-white dark:bg-slate-900 border border-amber-200/80 dark:border-slate-800 rounded-2xl p-4 space-y-2 shadow-xs"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-2.5 min-w-0">
                  <GripVertical
                    className="w-4 h-4 text-slate-400 shrink-0 mt-1 cursor-grab"
                    aria-hidden="true"
                  />
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2 text-[11px] font-bold">
                      <span className="text-[#1E3A8A] dark:text-[#F2D17B]">
                        #{idx + 1} · {QUESTION_TYPE_LABELS[q.type]}
                      </span>
                      <span className="px-2 py-0.5 rounded bg-amber-100 dark:bg-amber-950/50 text-[#8B6514] dark:text-[#F2D17B]">
                        {q.points} درجة
                      </span>
                      {q.allowMultiple && (
                        <span className="px-2 py-0.5 rounded bg-blue-100 dark:bg-blue-950/50 text-blue-800 dark:text-blue-300">
                          متعدد الاختيارات
                        </span>
                      )}
                    </div>
                    <p className="text-sm font-bold text-[#0E2A47] dark:text-slate-100">{q.text}</p>
                    {q.imageUrl && (
                      <div className="pt-2 max-w-md">
                        <QuestionImageBlock
                          imageUrl={q.imageUrl}
                          imageWidthPercent={q.imageWidthPercent}
                          imageMaxHeightPx={Math.min(200, clampQuestionImageMaxHeight(q.imageMaxHeightPx))}
                          imageFit={q.imageFit}
                        />
                        <div className="text-[10px] text-slate-400 mt-1 font-mono">
                          صورة مرفقة · العرض {clampQuestionImageWidth(q.imageWidthPercent)}% · أقصى ارتفاع {clampQuestionImageMaxHeight(q.imageMaxHeightPx)}px
                        </div>
                      </div>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    disabled={idx === 0}
                    onClick={() => moveItem(idx, -1)}
                    aria-label="تحريك لأعلى"
                    className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-30 cursor-pointer"
                  >
                    <ArrowUp className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    disabled={idx === questions.length - 1}
                    onClick={() => moveItem(idx, 1)}
                    aria-label="تحريك لأسفل"
                    className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-30 cursor-pointer"
                  >
                    <ArrowDown className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    data-testid={`admin-edit-question-${idx}`}
                    onClick={() => setDraft(questionToDraft(q))}
                    aria-label="تعديل السؤال"
                    className="p-1.5 rounded-lg text-[#0E2A47] dark:text-amber-200 hover:bg-amber-50 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    <Edit3 className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        await competitionsApi.adminDuplicateQuestion(q.id);
                        setFeedback({ tone: 'ok', text: 'تم نسخ السؤال.' });
                        loadQuestions();
                      } catch (err) {
                        setFeedback({
                          tone: 'err',
                          text: err instanceof Error ? err.message : 'تعذر نسخ السؤال.',
                        });
                      }
                    }}
                    aria-label="نسخ السؤال"
                    className="p-1.5 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    <Copy className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDeleteQuestion(q.id)}
                    aria-label="حذف السؤال"
                    className="p-1.5 rounded-lg text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {q.type === 'mcq' && q.options && (
                <div className="flex flex-wrap gap-2 ps-6 pt-1">
                  {q.options.map((opt) => {
                    const isRight = q.correctOptionIds?.includes(opt.id);
                    return (
                      <span
                        key={opt.id}
                        className={`px-2.5 py-1 rounded-lg text-xs ${
                          isRight
                            ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300 font-bold border border-emerald-300'
                            : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                        }`}
                      >
                        {isRight ? '✓ ' : ''}
                        {opt.text}
                      </span>
                    );
                  })}
                </div>
              )}

              {q.type === 'true_false' && (
                <div className="ps-6 text-xs font-bold text-emerald-700 dark:text-emerald-300">
                  الإجابة الصحيحة: {q.correctBoolean ? 'صح' : 'خطأ'}
                </div>
              )}

              {q.type === 'table_matching' && q.rows && (
                <div className="ps-6 text-xs text-slate-600 dark:text-slate-400">
                  {q.rows.map((r) => {
                    const ch = q.choices?.find((c) => c.id === r.correctChoiceId)?.text || '—';
                    return `${r.prompt} → ${ch}`;
                  }).join(' | ')}
                </div>
              )}

              {q.type === 'text' && (
                <div className="ps-6 space-y-1 text-xs">
                  <div className="font-bold text-emerald-700 dark:text-emerald-300">
                    الإجابة الصحيحة: {q.correctText || '—'}
                  </div>
                  {q.acceptedAnswers && q.acceptedAnswers.length > 0 && (
                    <div className="text-[11px] text-slate-600 dark:text-slate-400">
                      إجابات بديلة مقبولة: {q.acceptedAnswers.join(' · ')}
                    </div>
                  )}
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {/* QUESTION EDITOR MODAL */}
      {draft && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/65 overflow-y-auto"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleSaveDraft}
            className="w-full max-w-2xl my-auto bg-white dark:bg-slate-900 border border-amber-200 dark:border-slate-700 rounded-2xl p-5 sm:p-6 space-y-4 shadow-2xl max-h-[92dvh] overflow-y-auto"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-[#0E2A47] dark:text-slate-100">
                {draft.id ? 'تعديل السؤال' : 'إضافة سؤال جديد'}
              </h3>
              <button type="button" onClick={() => setDraft(null)} className="p-1 cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="sm:col-span-2">
                <label className="block text-xs font-bold mb-1">نوع السؤال</label>
                <select
                  value={draft.type}
                  onChange={(e) => {
                    const nextType = e.target.value as CompetitionQuestionType;
                    setDraft((prev) =>
                      prev
                        ? {
                            ...createEmptyDraft(nextType),
                            id: prev.id,
                            text: prev.text,
                            points: prev.points,
                            explanation: prev.explanation,
                            imageUrl: prev.imageUrl,
                          }
                        : null
                    );
                  }}
                  className="w-full px-3 py-2 text-sm bg-[#FCF9F2]/60 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl"
                >
                  <option value="mcq">اختيار من متعدد (MCQ)</option>
                  <option value="true_false">صح أو خطأ</option>
                  <option value="table_matching">جدول / توصيل</option>
                  <option value="text">سؤال بإجابة كتابية</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-bold mb-1">الدرجة</label>
                <input
                  type="number"
                  min={0.5}
                  step="0.5"
                  value={draft.points}
                  onChange={(e) => setDraft({ ...draft, points: Number(e.target.value) })}
                  className="w-full px-3 py-2 text-sm font-mono bg-[#FCF9F2]/60 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold mb-1">نص السؤال</label>
              <textarea
                rows={2}
                required
                value={draft.text}
                onChange={(e) => setDraft({ ...draft, text: e.target.value })}
                placeholder="اكتب نص السؤال بوضوح..."
                className="w-full px-3 py-2 text-sm bg-[#FCF9F2]/60 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl"
              />
            </div>

            {/* MCQ Config */}
            {draft.type === 'mcq' && (
              <div className="space-y-3 p-4 rounded-xl bg-[#FCF9F2]/70 dark:bg-slate-950 border border-amber-200/70 dark:border-slate-800">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="flex items-center gap-2 text-xs font-bold cursor-pointer">
                    <input
                      type="checkbox"
                      checked={draft.allowMultiple}
                      onChange={(e) =>
                        setDraft({
                          ...draft,
                          allowMultiple: e.target.checked,
                          correctOptionIds: e.target.checked
                            ? draft.correctOptionIds
                            : draft.correctOptionIds.slice(0, 1),
                        })
                      }
                      className="w-4 h-4 accent-[#0E2A47]"
                    />
                    <span>السماح بأكثر من إجابة صحيحة</span>
                  </label>
                  <button
                    type="button"
                    onClick={() =>
                      setDraft({
                        ...draft,
                        options: [...draft.options, { id: makeUid('opt'), text: '' }],
                      })
                    }
                    className="inline-flex items-center gap-1 text-xs font-bold text-[#1E3A8A] dark:text-[#F2D17B] cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" /> إضافة اختيار
                  </button>
                </div>

                {draft.options.map((opt, i) => {
                  const isRight = draft.correctOptionIds.includes(opt.id);
                  return (
                    <div key={opt.id} className="flex items-center gap-2">
                      <input
                        type={draft.allowMultiple ? 'checkbox' : 'radio'}
                        name="mcq-correct"
                        checked={isRight}
                        aria-label={`تحديد الاختيار ${i + 1} كإجابة صحيحة`}
                        onChange={() => {
                          if (draft.allowMultiple) {
                            const next = isRight
                              ? draft.correctOptionIds.filter((id) => id !== opt.id)
                              : [...draft.correctOptionIds, opt.id];
                            setDraft({ ...draft, correctOptionIds: next });
                          } else {
                            setDraft({ ...draft, correctOptionIds: [opt.id] });
                          }
                        }}
                        className="w-4 h-4 accent-emerald-600 shrink-0 cursor-pointer"
                      />
                      <input
                        type="text"
                        required
                        value={opt.text}
                        onChange={(e) =>
                          setDraft({
                            ...draft,
                            options: draft.options.map((item) =>
                              item.id === opt.id ? { ...item, text: e.target.value } : item
                            ),
                          })
                        }
                        placeholder={`الاختيار ${i + 1}`}
                        className="flex-1 px-3 py-2 text-sm bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl"
                      />
                      {draft.options.length > 2 && (
                        <button
                          type="button"
                          onClick={() =>
                            setDraft({
                              ...draft,
                              options: draft.options.filter((item) => item.id !== opt.id),
                              correctOptionIds: draft.correctOptionIds.filter((id) => id !== opt.id),
                            })
                          }
                          className="p-1.5 text-red-500 cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            {/* True/False Config */}
            {draft.type === 'true_false' && (
              <div className="p-4 rounded-xl bg-[#FCF9F2]/70 dark:bg-slate-950 border border-amber-200/70 dark:border-slate-800 space-y-2">
                <div className="text-xs font-bold">حدد الإجابة الصحيحة:</div>
                <div className="grid grid-cols-2 gap-3">
                  {[
                    { label: 'صح', val: true },
                    { label: 'خطأ', val: false },
                  ].map((opt) => (
                    <button
                      key={String(opt.val)}
                      type="button"
                      onClick={() => setDraft({ ...draft, correctBoolean: opt.val })}
                      className={`py-2.5 rounded-xl border text-sm font-bold cursor-pointer ${
                        draft.correctBoolean === opt.val
                          ? 'bg-emerald-700 text-white border-emerald-700'
                          : 'bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-700'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Table/Matching Config */}
            {draft.type === 'table_matching' && (
              <div className="space-y-4 p-4 rounded-xl bg-[#FCF9F2]/70 dark:bg-slate-950 border border-amber-200/70 dark:border-slate-800">
                <label className="flex items-center gap-2 text-xs font-bold cursor-pointer">
                  <input
                    type="checkbox"
                    checked={draft.partialCredit}
                    onChange={(e) => setDraft({ ...draft, partialCredit: e.target.checked })}
                    className="w-4 h-4 accent-[#0E2A47]"
                  />
                  <span>منح درجات جزئية لكل صف صحيح</span>
                </label>

                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold">قائمة الاختيارات (الأعمدة / الإجابات)</span>
                    <button
                      type="button"
                      onClick={() =>
                        setDraft({
                          ...draft,
                          choices: [...draft.choices, { id: makeUid('ch'), text: '' }],
                        })
                      }
                      className="text-xs font-bold text-[#1E3A8A] dark:text-[#F2D17B] cursor-pointer"
                    >
                      + اختيار
                    </button>
                  </div>
                  {draft.choices.map((ch, idx) => (
                    <div key={ch.id} className="flex items-center gap-2">
                      <input
                        type="text"
                        required
                        value={ch.text}
                        onChange={(e) =>
                          setDraft({
                            ...draft,
                            choices: draft.choices.map((item) =>
                              item.id === ch.id ? { ...item, text: e.target.value } : item
                            ),
                          })
                        }
                        placeholder={`الاختيار ${idx + 1}`}
                        className="flex-1 px-3 py-1.5 text-sm bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg"
                      />
                      {draft.choices.length > 2 && (
                        <button
                          type="button"
                          onClick={() =>
                            setDraft({
                              ...draft,
                              choices: draft.choices.filter((item) => item.id !== ch.id),
                            })
                          }
                          className="p-1 text-red-500 cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>

                <div className="space-y-2 pt-2 border-t border-amber-200/70 dark:border-slate-800">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold">الصفوف وإجابتها الصحيحة</span>
                    <button
                      type="button"
                      onClick={() =>
                        setDraft({
                          ...draft,
                          rows: [
                            ...draft.rows,
                            {
                              id: makeUid('row'),
                              prompt: '',
                              correctChoiceId: draft.choices[0]?.id || '',
                            },
                          ],
                        })
                      }
                      className="text-xs font-bold text-[#1E3A8A] dark:text-[#F2D17B] cursor-pointer"
                    >
                      + صف
                    </button>
                  </div>
                  {draft.rows.map((row, idx) => (
                    <div key={row.id} className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
                      <input
                        type="text"
                        required
                        value={row.prompt}
                        onChange={(e) =>
                          setDraft({
                            ...draft,
                            rows: draft.rows.map((item) =>
                              item.id === row.id ? { ...item, prompt: e.target.value } : item
                            ),
                          })
                        }
                        placeholder={`العبارة ${idx + 1}`}
                        className="sm:col-span-6 px-3 py-1.5 text-sm bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg"
                      />
                      <select
                        value={row.correctChoiceId}
                        onChange={(e) =>
                          setDraft({
                            ...draft,
                            rows: draft.rows.map((item) =>
                              item.id === row.id ? { ...item, correctChoiceId: e.target.value } : item
                            ),
                          })
                        }
                        className="sm:col-span-5 px-2.5 py-1.5 text-xs bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg"
                      >
                        {draft.choices.map((ch) => (
                          <option key={ch.id} value={ch.id}>
                            {ch.text || 'بدون نص'}
                          </option>
                        ))}
                      </select>
                      {draft.rows.length > 1 && (
                        <button
                          type="button"
                          onClick={() =>
                            setDraft({
                              ...draft,
                              rows: draft.rows.filter((item) => item.id !== row.id),
                            })
                          }
                          className="sm:col-span-1 p-1 text-red-500 justify-self-end cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Written / Text Answer Config */}
            {draft.type === 'text' && (
              <div className="space-y-3 p-4 rounded-xl bg-[#FCF9F2]/70 dark:bg-slate-950 border border-amber-200/70 dark:border-slate-800">
                <div>
                  <label className="block text-xs font-bold mb-1">
                    الإجابة الصحيحة النموذجية *
                  </label>
                  <input
                    type="text"
                    required
                    data-testid="question-correct-text-input"
                    value={draft.correctText}
                    onChange={(e) => setDraft({ ...draft, correctText: e.target.value })}
                    placeholder="مثال: بيت لحم"
                    className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-900 border border-emerald-300 dark:border-emerald-800 rounded-xl"
                  />
                  <p className="text-[11px] text-slate-500 mt-1">
                    التصحيح التلقائي يتجاهل التشكيل والمسافات الزائدة وعلامات الترقيم والفروق البسيطة مثل (أ/إ/آ/ا وة/ه وى/ي).
                  </p>
                </div>

                <div className="space-y-2 pt-2 border-t border-amber-200/70 dark:border-slate-800">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold">إجابات بديلة مقبولة (اختياري)</span>
                    <button
                      type="button"
                      data-testid="add-alt-answer-btn"
                      onClick={() =>
                        setDraft({
                          ...draft,
                          acceptedAnswers: [...draft.acceptedAnswers, ''],
                        })
                      }
                      className="inline-flex items-center gap-1 text-xs font-bold text-[#1E3A8A] dark:text-[#F2D17B] cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" /> إضافة إجابة بديلة
                    </button>
                  </div>
                  {draft.acceptedAnswers.length === 0 ? (
                    <p className="text-[11px] text-slate-400">
                      يمكنك إضافة صياغات أخرى مقبولة لنفس الإجابة (مثال: «بيت لحم اليهودية»).
                    </p>
                  ) : (
                    draft.acceptedAnswers.map((alt, i) => (
                      <div key={i} className="flex items-center gap-2">
                        <input
                          type="text"
                          value={alt}
                          onChange={(e) =>
                            setDraft({
                              ...draft,
                              acceptedAnswers: draft.acceptedAnswers.map((item, idx) =>
                                idx === i ? e.target.value : item
                              ),
                            })
                          }
                          placeholder={`إجابة بديلة ${i + 1}`}
                          className="flex-1 px-3 py-1.5 text-sm bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            setDraft({
                              ...draft,
                              acceptedAnswers: draft.acceptedAnswers.filter((_, idx) => idx !== i),
                            })
                          }
                          aria-label={`حذف الإجابة البديلة ${i + 1}`}
                          className="p-1.5 text-red-500 cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    ))
                  )}
                </div>

                <div>
                  <label className="block text-xs font-bold mb-1">
                    نص تلميحي داخل خانة الإجابة (اختياري)
                  </label>
                  <input
                    type="text"
                    value={draft.textPlaceholder}
                    onChange={(e) => setDraft({ ...draft, textPlaceholder: e.target.value })}
                    placeholder="مثال: اكتب اسم المدينة هنا..."
                    className="w-full px-3 py-1.5 text-sm bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg"
                  />
                </div>
              </div>
            )}

            <div>
              <label className="block text-xs font-bold mb-1">شرح الإجابة (اختياري)</label>
              <input
                type="text"
                value={draft.explanation}
                onChange={(e) => setDraft({ ...draft, explanation: e.target.value })}
                placeholder="الشاهد أو الشرح المختصر بعد التسليم"
                className="w-full px-3 py-2 text-sm bg-[#FCF9F2]/60 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl"
              />
            </div>

            <QuestionImageEditorField
              imageUrl={draft.imageUrl}
              imageWidthPercent={draft.imageWidthPercent}
              imageMaxHeightPx={draft.imageMaxHeightPx}
              imageFit={draft.imageFit}
              onChange={(nextImg) =>
                setDraft((prev) => (prev ? { ...prev, ...nextImg } : prev))
              }
            />

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setDraft(null)}
                className="px-4 py-2 text-xs font-bold rounded-xl border border-slate-300 cursor-pointer"
              >
                إلغاء
              </button>
              <button
                type="submit"
                data-testid="admin-save-question-btn"
                className="px-5 py-2 text-xs font-bold rounded-xl bg-gradient-to-l from-[#0E2A47] to-[#1E3A8A] text-white cursor-pointer"
              >
                حفظ السؤال
              </button>
            </div>
          </form>
        </div>
      )}

      {/* PUBLISHED EDIT WARNING MODAL */}
      {confirmEditModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-amber-300 dark:border-amber-800 rounded-2xl p-6 space-y-4 shadow-2xl">
            <div className="flex items-start gap-3">
              <AlertTriangle className="w-6 h-6 text-amber-500 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <h3 className="text-base font-bold text-[#0E2A47] dark:text-slate-100">
                  تنبيه: المسابقة تحتوي على محاولات سابقة ({confirmEditModal.affectedAttemptsCount})
                </h3>
                <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                  {confirmEditModal.message} اختر كيف تريد التعامل مع النتائج السابقة المسجلة:
                </p>
              </div>
            </div>
            <div className="flex flex-col gap-2">
              <button
                type="button"
                data-testid="confirm-recalculate-btn"
                onClick={() => executeConfirmedChange(true)}
                className="w-full py-2.5 px-4 rounded-xl bg-gradient-to-l from-[#0E2A47] to-[#1E3A8A] text-white text-xs font-bold cursor-pointer"
              >
                تطبيق التعديل وإعادة حساب النتائج السابقة
              </button>
              <button
                type="button"
                data-testid="confirm-keep-old-btn"
                onClick={() => executeConfirmedChange(false)}
                className="w-full py-2.5 px-4 rounded-xl bg-amber-100 dark:bg-amber-950/50 text-[#0E2A47] dark:text-[#F2D17B] border border-amber-300 text-xs font-bold cursor-pointer"
              >
                تطبيق التعديل مع الإبقاء على الدرجات السابقة
              </button>
              <button
                type="button"
                onClick={() => setConfirmEditModal(null)}
                className="w-full py-2 px-4 rounded-xl border border-slate-300 text-xs font-bold cursor-pointer"
              >
                إلغاء
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
