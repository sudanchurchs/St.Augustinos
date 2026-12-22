import React, { useCallback, useEffect, useState } from 'react';
import * as XLSX from 'xlsx';
import {
  AlignRight,
  Camera,
  CheckCircle2,
  Download,
  FileCode2,
  FileSpreadsheet,
  FileText,
  History,
  ImagePlus,
  Link2,
  Loader2,
  PenSquare,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type {
  ImportBatchRecord,
  SmartImportExtractionResult,
} from '../../../types/competitions';
import {
  competitionsApi,
  type AdminCompetitionItem,
  type AdminSeriesItem,
} from '../../../utils/competitionsApi';
import { formatArabicDateTime } from '../../../utils/competitionsShared';
import {
  CameraCaptureModal,
  compressImageFileToJpeg,
  type CapturedQuizImage,
} from './CameraCaptureModal';
import { SmartImportReviewPanel } from './SmartImportReviewPanel';

interface AdminImportTabProps {
  seriesList: AdminSeriesItem[];
  competitionsList: AdminCompetitionItem[];
  onImported: () => void;
  onGoToManual?: () => void;
  onEditQuestions?: (competitionId: string) => void;
}

type ImportModeTab = 'word' | 'plain_text' | 'google_url' | 'pdf' | 'camera' | 'excel' | 'manual';

const SOURCE_LABELS: Record<ImportBatchRecord['source'], string> = {
  google_forms_results: 'نتائج Google Forms (Excel/CSV)',
  questions_template: 'قالب أسئلة Excel',
  google_forms_url: 'استخراج من رابط Google Forms',
  pdf_ai: 'استخراج من ملف PDF',
  camera_ai: 'استخراج من الكاميرا / صور الأسئلة',
  word_doc: 'استخراج من ملف Word (.docx)',
  plain_text: 'استخراج من نص مباشر (Plain Text)',
};

function fileToBase64DataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('تعذر قراءة الملف المختار.'));
    reader.readAsDataURL(file);
  });
}

export const AdminImportTab: React.FC<AdminImportTabProps> = ({
  seriesList,
  competitionsList,
  onImported,
  onGoToManual,
  onEditQuestions,
}) => {
  const [sourceTab, setSourceTab] = useState<ImportModeTab>('google_url');
  const [importsHistory, setImportsHistory] = useState<ImportBatchRecord[]>([]);
  const [feedback, setFeedback] = useState<{
    tone: 'ok' | 'err';
    text: string;
    details?: string[];
    actionCompId?: string;
    actionLabel?: string;
  } | null>(null);

  // Active extracted questions waiting for admin review
  const [extraction, setExtraction] = useState<SmartImportExtractionResult | null>(null);

  // 1) Google Forms URL extraction
  const [gfUrl, setGfUrl] = useState('');
  const [gfUrlLoading, setGfUrlLoading] = useState(false);

  // 2) PDF extraction
  const [pdfHint, setPdfHint] = useState('');
  const [pdfFileName, setPdfFileName] = useState('');
  const [pdfBase64, setPdfBase64] = useState('');
  const [pdfLoading, setPdfLoading] = useState(false);

  // 3) Camera / Images extraction
  const [cameraModalOpen, setCameraModalOpen] = useState(false);
  const [selectedImages, setSelectedImages] = useState<CapturedQuizImage[]>([]);
  const [imagesHint, setImagesHint] = useState('');
  const [imagesLoading, setImagesLoading] = useState(false);

  // 3b) Word (.docx) extraction
  const [wordFileName, setWordFileName] = useState('');
  const [wordBase64, setWordBase64] = useState('');
  const [wordLoading, setWordLoading] = useState(false);

  // 3c) Plain Text (paste or .txt/.md file) extraction
  const [plainText, setPlainText] = useState('');
  const [plainTextFileName, setPlainTextFileName] = useState('');
  const [plainTextLoading, setPlainTextLoading] = useState(false);

  // 4) Excel Template & Google Forms Results CSV State
  const draftCompetitions = competitionsList.filter((c) => c.status === 'draft');
  const [targetDraftId, setTargetDraftId] = useState(draftCompetitions[0]?.id || '');
  const [uploadingQuestions, setUploadingQuestions] = useState(false);

  const [gfFileName, setGfFileName] = useState('');
  const [gfHeaders, setGfHeaders] = useState<string[]>([]);
  const [gfRawRows, setGfRawRows] = useState<Array<Record<string, unknown>>>([]);
  const [colName, setColName] = useState('');
  const [colPhone, setColPhone] = useState('');
  const [colScore, setColScore] = useState('');
  const [colTimestamp, setColTimestamp] = useState('');
  const [gfMode, setGfMode] = useState<'existing' | 'new_archived'>('new_archived');
  const [gfExistingCompId, setGfExistingCompId] = useState(competitionsList[0]?.id || '');
  const [gfSeriesId, setGfSeriesId] = useState(seriesList[0]?.id || '');
  const [gfNewTitle, setGfNewTitle] = useState('');
  const [gfDefaultTotal, setGfDefaultTotal] = useState(10);
  const [gfSubmitting, setGfSubmitting] = useState(false);

  useEffect(() => {
    if (!targetDraftId && draftCompetitions[0]?.id) {
      setTargetDraftId(draftCompetitions[0].id);
    }
    if (!gfSeriesId && seriesList[0]?.id) {
      setGfSeriesId(seriesList[0].id);
    }
    if (!gfExistingCompId && competitionsList[0]?.id) {
      setGfExistingCompId(competitionsList[0].id);
    }
  }, [draftCompetitions, seriesList, competitionsList, targetDraftId, gfSeriesId, gfExistingCompId]);

  const loadHistory = useCallback(async () => {
    try {
      const res = await competitionsApi.adminListImports();
      setImportsHistory(res.imports);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    loadHistory();
  }, [loadHistory]);

  // --- Handlers: Google Forms URL ---
  const handleExtractGoogleFormUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!gfUrl.trim() || gfUrlLoading) return;
    setFeedback(null);
    setGfUrlLoading(true);
    try {
      const res = await competitionsApi.adminExtractGoogleFormUrl(gfUrl.trim());
      setExtraction(res.result);
      setFeedback({
        tone: 'ok',
        text: `تم استخراج ${res.result.questions.length} سؤال من Google Forms بنجاح! راجعها وحدد الإجابات الصحيحة ثم احفظ.`,
      });
    } catch (err) {
      setFeedback({
        tone: 'err',
        text: err instanceof Error ? err.message : 'تعذر قراءة رابط Google Forms.',
      });
    } finally {
      setGfUrlLoading(false);
    }
  };

  // --- Handlers: PDF ---
  const handlePickPdf = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.type !== 'application/pdf' && !file.name.toLowerCase().endsWith('.pdf')) {
      setFeedback({ tone: 'err', text: 'يرجى اختيار ملف بصيغة PDF فقط.' });
      return;
    }
    if (file.size > 12 * 1024 * 1024) {
      setFeedback({ tone: 'err', text: 'حجم ملف PDF يتجاوز 12 ميجابايت. يرجى ضغط الملف أو تقسيمه.' });
      return;
    }
    setFeedback(null);
    try {
      const b64 = await fileToBase64DataUrl(file);
      setPdfFileName(file.name);
      setPdfBase64(b64);
    } catch (err) {
      setFeedback({ tone: 'err', text: err instanceof Error ? err.message : 'تعذر قراءة ملف PDF.' });
    }
  };

  const handleExtractPdf = async () => {
    if (!pdfBase64 || pdfLoading) return;
    setFeedback(null);
    setPdfLoading(true);
    try {
      const res = await competitionsApi.adminExtractPdf({
        fileName: pdfFileName || 'competition.pdf',
        dataBase64: pdfBase64,
        hint: pdfHint.trim() || undefined,
      });
      setExtraction(res.result);
      setFeedback({
        tone: 'ok',
        text: `تم استخراج ${res.result.questions.length} سؤال من ملف PDF بنجاح! راجع الأسئلة قبل الحفظ أو النشر.`,
      });
    } catch (err) {
      setFeedback({
        tone: 'err',
        text: err instanceof Error ? err.message : 'تعذر تحليل ملف PDF.',
      });
    } finally {
      setPdfLoading(false);
    }
  };

  // --- Handlers: Camera / Images ---
  const handlePickImagesFromDevice = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (files.length === 0) return;
    setFeedback(null);
    const remaining = Math.max(0, 10 - selectedImages.length);
    const slice = files.slice(0, remaining);
    const added: CapturedQuizImage[] = [];
    for (const f of slice) {
      try {
        added.push(await compressImageFileToJpeg(f));
      } catch {
        // skip
      }
    }
    if (added.length > 0) {
      setSelectedImages((prev) => [...prev, ...added]);
    }
  };

  const handleExtractImages = async () => {
    if (selectedImages.length === 0 || imagesLoading) return;
    setFeedback(null);
    setImagesLoading(true);
    try {
      const res = await competitionsApi.adminExtractImages({
        images: selectedImages.map((img) => ({
          dataBase64: img.dataBase64,
          mimeType: img.mimeType,
          name: img.name,
        })),
        hint: imagesHint.trim() || undefined,
      });
      setExtraction(res.result);
      setFeedback({
        tone: 'ok',
        text: `تم استخراج ${res.result.questions.length} سؤال من ${selectedImages.length} صورة بنجاح! راجعها ثم احفظ أو انشر فوراً.`,
      });
    } catch (err) {
      setFeedback({
        tone: 'err',
        text: err instanceof Error ? err.message : 'تعذر قراءة الأسئلة من الصور.',
      });
    } finally {
      setImagesLoading(false);
    }
  };

  // --- Handlers: Word (.docx) ---
  const handlePickWord = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const lower = file.name.toLowerCase();
    if (lower.endsWith('.doc') && !lower.endsWith('.docx')) {
      setFeedback({
        tone: 'err',
        text: 'هذا الملف بصيغة Word القديمة (.doc). افتحه في Word أو Google Docs واحفظه بصيغة (.docx) ثم ارفعه هنا.',
      });
      return;
    }
    if (!lower.endsWith('.docx') && !file.type.includes('wordprocessingml')) {
      setFeedback({ tone: 'err', text: 'يرجى اختيار ملف Word بصيغة (.docx) فقط.' });
      return;
    }
    if (file.size > 12 * 1024 * 1024) {
      setFeedback({ tone: 'err', text: 'حجم ملف Word يتجاوز 12 ميجابايت. يرجى تقسيم الملف أو تقليل حجم الصور داخله.' });
      return;
    }
    setFeedback(null);
    try {
      const b64 = await fileToBase64DataUrl(file);
      setWordFileName(file.name);
      setWordBase64(b64);
    } catch (err) {
      setFeedback({ tone: 'err', text: err instanceof Error ? err.message : 'تعذر قراءة ملف Word.' });
    }
  };

  const handleExtractWord = async () => {
    if (!wordBase64 || wordLoading) return;
    setFeedback(null);
    setWordLoading(true);
    try {
      const res = await competitionsApi.adminExtractWord({
        fileName: wordFileName || 'competition.docx',
        dataBase64: wordBase64,
      });
      setExtraction(res.result);
      const answeredCount = res.result.questions.filter((q) => !q.needsAnswerReview).length;
      setFeedback({
        tone: 'ok',
        text:
          answeredCount > 0
            ? `تم استخراج ${res.result.questions.length} سؤال من ملف Word بدقة عالية (مع اكتشاف الإجابة الصحيحة لـ ${answeredCount} سؤال وتجاهل العناوين). راجع ثم احفظ أو انشر فوراً.`
            : `تم استخراج ${res.result.questions.length} سؤال من ملف Word بدقة عالية مع تجاهل العناوين. راجع الأسئلة وحدد الإجابات الصحيحة ثم احفظ.`,
      });
    } catch (err) {
      setFeedback({
        tone: 'err',
        text: err instanceof Error ? err.message : 'تعذر استخراج الأسئلة من ملف Word.',
      });
    } finally {
      setWordLoading(false);
    }
  };

  // --- Handlers: Plain Text (.txt / .md / direct paste) ---
  const handlePickPlainTextFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) {
      setFeedback({ tone: 'err', text: 'حجم الملف النصي كبير جداً (الحد الأقصى 2 ميجابايت).' });
      return;
    }
    setFeedback(null);
    try {
      const textContent = await file.text();
      setPlainText(textContent);
      setPlainTextFileName(file.name);
    } catch (err) {
      setFeedback({ tone: 'err', text: err instanceof Error ? err.message : 'تعذر قراءة الملف النصي.' });
    }
  };

  const handleExtractPlainText = async () => {
    if (!plainText.trim() || plainTextLoading) return;
    setFeedback(null);
    setPlainTextLoading(true);
    try {
      const res = await competitionsApi.adminExtractPlainText({
        text: plainText,
        sourceLabel: plainTextFileName || 'نص مباشر (Plain Text)',
      });
      setExtraction(res.result);
      const answeredCount = res.result.questions.filter((q) => !q.needsAnswerReview).length;
      setFeedback({
        tone: 'ok',
        text:
          answeredCount > 0
            ? `تم استخراج ${res.result.questions.length} سؤال من النص بدقة عالية (مع اكتشاف الإجابة الصحيحة لـ ${answeredCount} سؤال وتجاهل العناوين). راجع ثم احفظ أو انشر فوراً.`
            : `تم استخراج ${res.result.questions.length} سؤال من النص بدقة عالية مع تجاهل العناوين. راجع الأسئلة وحدد الإجابات الصحيحة ثم احفظ.`,
      });
    } catch (err) {
      setFeedback({
        tone: 'err',
        text: err instanceof Error ? err.message : 'تعذر استخراج الأسئلة من النص.',
      });
    } finally {
      setPlainTextLoading(false);
    }
  };

  // --- Handlers: Excel & Google Forms CSV ---
  const parseSpreadsheet = async (file: File): Promise<Array<Record<string, unknown>>> => {
    const buf = await file.arrayBuffer();
    const wb = XLSX.read(buf, { type: 'array' });
    const firstSheet = wb.SheetNames[0];
    if (!firstSheet) return [];
    const ws = wb.Sheets[firstSheet];
    return XLSX.utils.sheet_to_json<Record<string, unknown>>(ws, { defval: '' });
  };

  const handleDownloadTemplate = async () => {
    setFeedback(null);
    try {
      await competitionsApi.downloadAdminFile(
        '/admin/export/questions-template',
        'competitions-questions-template.xlsx'
      );
      setFeedback({ tone: 'ok', text: 'تم تحميل قالب الأسئلة الجاهز بصيغة Excel.' });
    } catch (err) {
      setFeedback({
        tone: 'err',
        text: err instanceof Error ? err.message : 'تعذر تحميل القالب.',
      });
    }
  };

  const handleUploadQuestionsFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!targetDraftId) {
      setFeedback({ tone: 'err', text: 'اختر مسابقة في حالة مسودة أولاً لاستيراد الأسئلة إليها.' });
      return;
    }
    setUploadingQuestions(true);
    setFeedback(null);
    try {
      const rows = await parseSpreadsheet(file);
      if (rows.length === 0) {
        setFeedback({ tone: 'err', text: 'الملف فارغ أو لا يحتوي على صفوف.' });
        return;
      }
      const res = await competitionsApi.adminImportQuestions({
        competitionId: targetDraftId,
        fileName: file.name,
        rows,
      });
      setFeedback({
        tone: res.errors.length > 0 && res.successCount === 0 ? 'err' : 'ok',
        text: `تم استيراد ${res.successCount} سؤال بنجاح${res.errors.length ? `، وتعذر استيراد ${res.errors.length} صف.` : '.'}`,
        details: res.errors.map((er) => `صف ${er.rowNumber}: ${er.error}`),
      });
      loadHistory();
      onImported();
    } catch (err) {
      setFeedback({
        tone: 'err',
        text: err instanceof Error ? err.message : 'تعذر قراءة ملف الأسئلة.',
      });
    } finally {
      setUploadingQuestions(false);
    }
  };

  const handleLoadGoogleFormsFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setFeedback(null);
    try {
      const rows = await parseSpreadsheet(file);
      if (rows.length === 0) {
        setFeedback({ tone: 'err', text: 'ملف Google Forms فارغ.' });
        return;
      }
      const headers = Object.keys(rows[0]);
      setGfFileName(file.name);
      setGfHeaders(headers);
      setGfRawRows(rows);
      setColName(headers.find((h) => /اسم|name/i.test(h)) || '');
      setColPhone(headers.find((h) => /تليفون|هاتف|رقم|موبايل|phone/i.test(h)) || '');
      setColScore(headers.find((h) => /score|درجة|نتيجة/i.test(h)) || '');
      setColTimestamp(headers.find((h) => /timestamp|طابع|تاريخ|وقت/i.test(h)) || '');
    } catch (err) {
      setFeedback({
        tone: 'err',
        text: err instanceof Error ? err.message : 'تعذر قراءة الملف.',
      });
    }
  };

  const handleSubmitGoogleForms = async () => {
    if (!colName || !colPhone || !colScore) {
      setFeedback({ tone: 'err', text: 'حدد أعمدة الاسم ورقم التليفون والدرجة أولاً.' });
      return;
    }
    if (gfMode === 'new_archived' && (!gfSeriesId || !gfNewTitle.trim())) {
      setFeedback({ tone: 'err', text: 'اختر السلسلة وأدخل عنوان المسابقة المؤرشفة الجديدة.' });
      return;
    }
    setGfSubmitting(true);
    setFeedback(null);
    try {
      const mappedSet = new Set([colName, colPhone, colScore, colTimestamp].filter(Boolean));
      const answerCols = gfHeaders.filter((h) => !mappedSet.has(h));
      const mappedRows = gfRawRows.map((row) => ({
        fullName: String(row[colName] ?? '').trim(),
        phone: String(row[colPhone] ?? '').trim(),
        score: String(row[colScore] ?? '').trim(),
        timestamp: colTimestamp ? String(row[colTimestamp] ?? '').trim() : undefined,
        answers: answerCols.map((label) => ({
          label,
          value: String(row[label] ?? '').trim(),
        })),
      }));

      const res = await competitionsApi.adminImportGoogleForms({
        fileName: gfFileName,
        mode: gfMode,
        competitionId: gfMode === 'existing' ? gfExistingCompId : undefined,
        seriesId: gfMode === 'new_archived' ? gfSeriesId : undefined,
        newCompetitionTitle: gfMode === 'new_archived' ? gfNewTitle.trim() : undefined,
        defaultTotalPoints: Number(gfDefaultTotal) || 10,
        rows: mappedRows,
      });

      setFeedback({
        tone: 'ok',
        text: `تم استيراد ${res.successCount} نتيجة بنجاح (مكرر متخطى: ${res.skippedCount}، فشل: ${res.failedCount}).`,
        details: res.issues.slice(0, 15),
      });
      setGfRawRows([]);
      setGfHeaders([]);
      setGfFileName('');
      loadHistory();
      onImported();
    } catch (err) {
      setFeedback({
        tone: 'err',
        text: err instanceof Error ? err.message : 'تعذر استيراد نتائج Google Forms.',
      });
    } finally {
      setGfSubmitting(false);
    }
  };

  const sourceTabs: Array<{
    id: ImportModeTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    { id: 'google_url', label: 'رابط Google Forms', icon: Link2 },
    { id: 'word', label: 'ملف Word (.docx)', icon: FileCode2 },
    { id: 'plain_text', label: 'نص مباشر (Text)', icon: AlignRight },
    { id: 'pdf', label: 'ملف PDF', icon: FileText },
    { id: 'camera', label: 'الكاميرا والصور', icon: Camera },
    { id: 'excel', label: 'Excel / ردود قديمة', icon: FileSpreadsheet },
    { id: 'manual', label: 'إضافة يدوية', icon: PenSquare },
  ];

  return (
    <div className="space-y-6">
      {/* Feedback Banner */}
      {feedback && (
        <div
          role="alert"
          data-testid="admin-import-feedback"
          className={`p-4 rounded-2xl border text-xs font-bold space-y-2 ${
            feedback.tone === 'ok'
              ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-900 text-emerald-800 dark:text-emerald-200'
              : 'bg-red-50 dark:bg-red-950/40 border-red-200 dark:border-red-900 text-red-800 dark:text-red-200'
          }`}
        >
          <div className="flex items-start justify-between gap-2">
            <span className="flex items-center gap-2 leading-relaxed">
              {feedback.tone === 'ok' && <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />}
              <span>{feedback.text}</span>
            </span>
            <button type="button" onClick={() => setFeedback(null)} className="cursor-pointer shrink-0">
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
          {feedback.details && feedback.details.length > 0 && (
            <ul className="list-disc list-inside space-y-0.5 font-normal ps-2">
              {feedback.details.map((d, i) => (
                <li key={i}>{d}</li>
              ))}
            </ul>
          )}
          {feedback.actionCompId && onEditQuestions && (
            <button
              type="button"
              onClick={() => onEditQuestions(feedback.actionCompId!)}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#0E2A47] text-white text-xs font-bold cursor-pointer mt-1"
            >
              <PenSquare className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{feedback.actionLabel || 'فتح محرر الأسئلة'}</span>
            </button>
          )}
        </div>
      )}

      {/* Source Tabs */}
      <section className="bg-white dark:bg-slate-900 border border-amber-200/80 dark:border-slate-800 rounded-2xl p-4 sm:p-5 space-y-4 shadow-sm">
        <div className="space-y-1">
          <h2 className="text-base sm:text-lg font-bold text-[#0E2A47] dark:text-slate-100 flex items-center gap-2">
            <Sparkles className="w-5 h-5 text-[#C99B3B] shrink-0" aria-hidden="true" />
            <span>إضافة واستيراد المسابقات الذكي</span>
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            اختر مصدر المسابقة: رابط Google Forms، ملف Word (.docx)، نص مباشر (Plain Text)، ملف PDF، تصوير بالكاميرا، ملف Excel، أو الإضافة اليدوية.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2" role="tablist" aria-label="مصادر إضافة المسابقات">
          {sourceTabs.map((t) => {
            const Icon = t.icon;
            const active = sourceTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={active}
                data-testid={`import-source-tab-${t.id}`}
                onClick={() => setSourceTab(t.id)}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl text-xs font-bold border transition-all cursor-pointer whitespace-nowrap ${
                  active
                    ? 'bg-[#0E2A47] text-white border-[#0E2A47] shadow-sm'
                    : 'bg-[#FCF9F2]/70 dark:bg-slate-950 text-slate-700 dark:text-slate-200 border-amber-200/80 dark:border-slate-700 hover:border-[#C99B3B]'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>

        {/* 1) Google Forms URL */}
        {sourceTab === 'google_url' && (
          <form onSubmit={handleExtractGoogleFormUrl} className="space-y-3 pt-2 border-t border-amber-100 dark:border-slate-800">
            <div className="space-y-1">
              <h3 className="text-sm font-bold text-[#0E2A47] dark:text-amber-100">
                سحب الأسئلة تلقائياً من رابط Google Forms
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                الصق رابط أي مسابقة Google Forms عامة (يبدأ بـ <span dir="ltr" className="font-mono">docs.google.com/forms/...</span> أو <span dir="ltr" className="font-mono">forms.gle/...</span>) وسيتم استخراج كل الأسئلة (اختياري، صح وغلط، توصيل/جدول) للمراجعة وتحديد الإجابات الصحيحة.
              </p>
            </div>
            <div className="flex flex-col sm:flex-row gap-2.5">
              <input
                type="text"
                inputMode="url"
                dir="ltr"
                required
                data-testid="gf-url-input"
                value={gfUrl}
                onChange={(e) => setGfUrl(e.target.value)}
                placeholder="https://docs.google.com/forms/d/e/.../viewform"
                className="flex-1 px-3.5 py-2.5 text-sm font-mono text-left bg-[#FCF9F2]/70 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#1E3A8A]"
              />
              <button
                type="submit"
                disabled={gfUrlLoading || !gfUrl.trim()}
                data-testid="gf-url-extract-btn"
                className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-gradient-to-l from-[#0E2A47] to-[#1E3A8A] text-white text-xs font-bold cursor-pointer disabled:opacity-60 whitespace-nowrap"
              >
                {gfUrlLoading ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                    <span>جاري السحب...</span>
                  </>
                ) : (
                  <>
                    <Link2 className="w-4 h-4" aria-hidden="true" />
                    <span>استخراج الأسئلة</span>
                  </>
                )}
              </button>
            </div>
          </form>
        )}

        {/* 1b) Word (.docx) Upload */}
        {sourceTab === 'word' && (
          <div className="space-y-4 pt-2 border-t border-amber-100 dark:border-slate-800">
            <div className="space-y-1">
              <h3 className="text-sm font-bold text-[#0E2A47] dark:text-amber-100">
                استخراج الأسئلة بدقة عالية من ملف Word (.docx)
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                يركّز تلقائياً على <strong>الأسئلة والاختيارات والإجابات فقط</strong> ويتجاهل العناوين والترويسات والتعليمات وبيانات المتسابقين. يتعرف على الأسئلة المرقّمة، الاختياري (أ، ب، ج، د)، صح وغلط، الجداول، الترقيم التلقائي في Word، والإجابات المميّزة بالتظليل أو اللون أو الخط العريض أو جدول «نموذج الإجابة».
              </p>
            </div>

            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
              <label className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-5 rounded-xl border-2 border-dashed border-[#C99B3B]/70 bg-[#FCF9F2]/70 dark:bg-slate-950 hover:bg-amber-50/70 dark:hover:bg-slate-800 text-xs font-bold text-[#0E2A47] dark:text-[#F2D17B] cursor-pointer transition-colors">
                <FileCode2 className="w-5 h-5 shrink-0" aria-hidden="true" />
                <span className="truncate">
                  {wordFileName ? `الملف المحدد: ${wordFileName}` : 'اضغط لاختيار ملف Word (.docx) للأسئلة'}
                </span>
                <input
                  type="file"
                  accept=".docx,.doc,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                  data-testid="word-file-input"
                  className="hidden"
                  onChange={handlePickWord}
                />
              </label>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={!wordBase64 || wordLoading}
                data-testid="word-extract-btn"
                onClick={handleExtractWord}
                className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-gradient-to-l from-[#0E2A47] to-[#1E3A8A] text-white text-xs font-bold cursor-pointer disabled:opacity-60"
              >
                {wordLoading ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                    <span>جاري تحليل ملف Word واستخراج الأسئلة...</span>
                  </>
                ) : (
                  <>
                    <Sparkles className="w-4 h-4 text-[#F2D17B]" aria-hidden="true" />
                    <span>استخراج الأسئلة من ملف Word</span>
                  </>
                )}
              </button>
              {wordFileName && !wordLoading && (
                <button
                  type="button"
                  onClick={() => {
                    setWordFileName('');
                    setWordBase64('');
                  }}
                  className="px-3 py-2 text-xs font-bold text-slate-600 dark:text-slate-300 cursor-pointer"
                >
                  مسح الملف
                </button>
              )}
            </div>
          </div>
        )}

        {/* 1c) Plain Text Paste or .txt/.md Upload */}
        {sourceTab === 'plain_text' && (
          <div className="space-y-4 pt-2 border-t border-amber-100 dark:border-slate-800">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="space-y-1">
                <h3 className="text-sm font-bold text-[#0E2A47] dark:text-amber-100">
                  استخراج الأسئلة بدقة عالية من نص مباشر (Plain Text)
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                  الصق الأسئلة مباشرةً أو ارفع ملف نصي (<span dir="ltr" className="font-mono">.txt / .md</span>). سيتم تجاهل العناوين والمقدمات والتعليمات والتركيز فقط على <strong>الأسئلة والاختيارات والإجابات</strong> (بما في ذلك الاختيارات في سطر واحد وعلامة ✓ أو سطر «الإجابة:» أو قسم «نموذج الإجابة» في النهاية).
                </p>
              </div>
              <label className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-amber-100/90 dark:bg-amber-950/50 border border-amber-300 dark:border-amber-800 text-[#0E2A47] dark:text-[#F2D17B] text-xs font-bold cursor-pointer shrink-0">
                <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{plainTextFileName ? plainTextFileName : 'رفع ملف نصي (.txt)'}</span>
                <input
                  type="file"
                  accept=".txt,.md,text/plain,text/markdown"
                  data-testid="plain-text-file-input"
                  className="hidden"
                  onChange={handlePickPlainTextFile}
                />
              </label>
            </div>

            <textarea
              rows={9}
              data-testid="plain-text-input"
              value={plainText}
              onChange={(e) => setPlainText(e.target.value)}
              placeholder={`الصق نص المسابقة هنا مباشرةً، مثال:\n1. في أي مدينة وُلد الرب يسوع المسيح؟\nأ) الناصرة\nب) بيت لحم ✓\nج) أورشليم\nد) أريحا\n\n2. كان داود نبياً وملكاً على إسرائيل (صح / خطأ)\nالإجابة: صح`}
              className="w-full p-3.5 text-sm leading-relaxed bg-[#FCF9F2]/70 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#1E3A8A]"
            />

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={!plainText.trim() || plainTextLoading}
                  data-testid="plain-text-extract-btn"
                  onClick={handleExtractPlainText}
                  className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-gradient-to-l from-[#0E2A47] to-[#1E3A8A] text-white text-xs font-bold cursor-pointer disabled:opacity-60"
                >
                  {plainTextLoading ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                      <span>جاري استخراج الأسئلة...</span>
                    </>
                  ) : (
                    <>
                      <Sparkles className="w-4 h-4 text-[#F2D17B]" aria-hidden="true" />
                      <span>استخراج الأسئلة من النص</span>
                    </>
                  )}
                </button>
                {plainText && !plainTextLoading && (
                  <button
                    type="button"
                    onClick={() => {
                      setPlainText('');
                      setPlainTextFileName('');
                    }}
                    className="px-3 py-2 text-xs font-bold text-slate-600 dark:text-slate-300 cursor-pointer"
                  >
                    مسح النص
                  </button>
                )}
              </div>
              {plainText.trim() && (
                <span className="text-[11px] text-slate-500 font-mono">
                  {plainText.split(/\r?\n/).filter((l) => l.trim()).length} سطر
                </span>
              )}
            </div>
          </div>
        )}

        {/* 2) PDF Upload */}
        {sourceTab === 'pdf' && (
          <div className="space-y-4 pt-2 border-t border-amber-100 dark:border-slate-800">
            <div className="space-y-1">
              <h3 className="text-sm font-bold text-[#0E2A47] dark:text-amber-100">
                استخراج الأسئلة من ملف PDF
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                ارفع أي ملف PDF يحتوي على أسئلة مسابقة (بالعربية أو الإنجليزية — صح وغلط، اختياري، توصيل/جدول). إذا كان نموذج الإجابة داخل الملف سيُلتقط تلقائياً. الحد الأقصى 12 ميجابايت.
              </p>
            </div>

            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
              <label className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-4 rounded-xl border-2 border-dashed border-[#C99B3B]/70 bg-[#FCF9F2]/70 dark:bg-slate-950 hover:bg-amber-50/70 dark:hover:bg-slate-800 text-xs font-bold text-[#0E2A47] dark:text-[#F2D17B] cursor-pointer transition-colors">
                <FileText className="w-5 h-5 shrink-0" aria-hidden="true" />
                <span className="truncate">
                  {pdfFileName ? `الملف المحدد: ${pdfFileName}` : 'اضغط لاختيار ملف PDF للأسئلة'}
                </span>
                <input
                  type="file"
                  accept="application/pdf,.pdf"
                  data-testid="pdf-file-input"
                  className="hidden"
                  onChange={handlePickPdf}
                />
              </label>
            </div>

            <input
              type="text"
              value={pdfHint}
              onChange={(e) => setPdfHint(e.target.value)}
              placeholder="ملاحظة اختيارية (مثلاً: الإجابات في الصفحة الأخيرة أو أضف فقط أسئلة الجزء الثاني)"
              className="w-full px-3.5 py-2 text-xs bg-[#FCF9F2]/70 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl"
            />

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={!pdfBase64 || pdfLoading}
                data-testid="pdf-extract-btn"
                onClick={handleExtractPdf}
                className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-gradient-to-l from-[#0E2A47] to-[#1E3A8A] text-white text-xs font-bold cursor-pointer disabled:opacity-60"
              >
                {pdfLoading ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                    <span>جاري قراءة واستخراج الأسئلة...</span>
                  </>
                ) : (
                  <>
                    <Sparkles className="w-4 h-4 text-[#F2D17B]" aria-hidden="true" />
                    <span>استخراج الأسئلة من PDF</span>
                  </>
                )}
              </button>
              {pdfFileName && !pdfLoading && (
                <button
                  type="button"
                  onClick={() => {
                    setPdfFileName('');
                    setPdfBase64('');
                  }}
                  className="px-3 py-2 text-xs font-bold text-slate-600 dark:text-slate-300 cursor-pointer"
                >
                  مسح الملف
                </button>
              )}
            </div>
          </div>
        )}

        {/* 3) Camera & Photos */}
        {sourceTab === 'camera' && (
          <div className="space-y-4 pt-2 border-t border-amber-100 dark:border-slate-800">
            <div className="space-y-1">
              <h3 className="text-sm font-bold text-[#0E2A47] dark:text-amber-100">
                تصوير الأسئلة بالكاميرا أو رفع صور صفحات الأسئلة
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                افتح الكاميرا وصوّر صفحة أو أكثر (حتى 10 صور) من أوراق الأسئلة المطبوعة أو المكتوبة بخط اليد — سيتم التعرف على أسئلة صح وغلط، اختياري، توصيل/جدول، وأي نوع آخر وتنزيلها للمراجعة والحفظ.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                data-testid="open-camera-capture-btn"
                onClick={() => setCameraModalOpen(true)}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-gradient-to-l from-[#C99B3B] to-[#D9AE4E] text-[#0E2A47] text-xs font-bold cursor-pointer shadow-sm"
              >
                <Camera className="w-4 h-4" aria-hidden="true" />
                <span>فتح الكاميرا وتصوير الأسئلة</span>
              </button>

              <label className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-white dark:bg-slate-950 border border-amber-300 dark:border-slate-700 text-[#0E2A47] dark:text-slate-100 text-xs font-bold cursor-pointer hover:bg-amber-50/70">
                <ImagePlus className="w-4 h-4 text-[#C99B3B]" aria-hidden="true" />
                <span>اختيار صور من الجهاز</span>
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp,image/*"
                  capture="environment"
                  multiple
                  data-testid="camera-file-input"
                  className="hidden"
                  onChange={handlePickImagesFromDevice}
                />
              </label>
            </div>

            {selectedImages.length > 0 && (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center gap-2.5">
                  {selectedImages.map((img, idx) => (
                    <div key={img.id} className="relative group">
                      <img
                        src={img.dataBase64}
                        alt={`صفحة ${idx + 1}`}
                        className="w-20 h-20 object-cover rounded-xl border border-amber-300 dark:border-slate-700 shadow-xs"
                      />
                      <span className="absolute bottom-1 start-1 px-1.5 py-0.5 rounded bg-black/70 text-white text-[10px] font-mono">
                        {idx + 1}
                      </span>
                      <button
                        type="button"
                        onClick={() => setSelectedImages((prev) => prev.filter((p) => p.id !== img.id))}
                        aria-label={`حذف الصورة ${idx + 1}`}
                        className="absolute -top-1.5 -end-1.5 w-5 h-5 rounded-full bg-red-600 text-white flex items-center justify-center cursor-pointer"
                      >
                        <Trash2 className="w-3 h-3" aria-hidden="true" />
                      </button>
                    </div>
                  ))}
                </div>

                <input
                  type="text"
                  value={imagesHint}
                  onChange={(e) => setImagesHint(e.target.value)}
                  placeholder="ملاحظة اختيارية (مثلاً: الدوائر حول الإجابات الصحيحة أو استخرج فقط الأسئلة المرقّمة)"
                  className="w-full px-3.5 py-2 text-xs bg-[#FCF9F2]/70 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl"
                />

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={imagesLoading}
                    data-testid="images-extract-btn"
                    onClick={handleExtractImages}
                    className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-gradient-to-l from-[#0E2A47] to-[#1E3A8A] text-white text-xs font-bold cursor-pointer disabled:opacity-60"
                  >
                    {imagesLoading ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                        <span>جاري تحليل الصور واستخراج الأسئلة...</span>
                      </>
                    ) : (
                      <>
                        <Sparkles className="w-4 h-4 text-[#F2D17B]" aria-hidden="true" />
                        <span>استخراج الأسئلة من ({selectedImages.length}) صورة</span>
                      </>
                    )}
                  </button>
                  {!imagesLoading && (
                    <button
                      type="button"
                      onClick={() => setSelectedImages([])}
                      className="px-3 py-2 text-xs font-bold text-slate-600 dark:text-slate-300 cursor-pointer"
                    >
                      مسح الصور
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        )}

        {/* 4) Excel Template & Google Forms Results CSV */}
        {sourceTab === 'excel' && (
          <div className="space-y-6 pt-2 border-t border-amber-100 dark:border-slate-800">
            {/* Questions Template */}
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-bold text-[#0E2A47] dark:text-amber-100">
                    استيراد أسئلة من قالب Excel (للمسودات فقط)
                  </h3>
                  <p className="text-xs text-slate-500">
                    نزّل القالب المعتمد، املأه بالأسئلة، ثم ارفعه إلى مسابقة في حالة مسودة.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleDownloadTemplate}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-amber-100 dark:bg-amber-950/50 text-[#0E2A47] dark:text-[#F2D17B] border border-amber-300 text-xs font-bold cursor-pointer"
                >
                  <Download className="w-4 h-4" aria-hidden="true" />
                  <span>تحميل قالب الأسئلة (.xlsx)</span>
                </button>
              </div>
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
                <select
                  value={targetDraftId}
                  onChange={(e) => setTargetDraftId(e.target.value)}
                  className="flex-1 px-3 py-2.5 text-xs bg-[#FCF9F2]/70 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl"
                >
                  {draftCompetitions.length === 0 && (
                    <option value="">لا توجد مسودات متاحة حالياً</option>
                  )}
                  {draftCompetitions.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.seriesTitle} — {c.title}
                    </option>
                  ))}
                </select>
                <label className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-gradient-to-l from-[#0E2A47] to-[#1E3A8A] text-white text-xs font-bold cursor-pointer whitespace-nowrap">
                  <Upload className="w-4 h-4" aria-hidden="true" />
                  <span>{uploadingQuestions ? 'جاري الرفع...' : 'رفع ملف الأسئلة'}</span>
                  <input
                    type="file"
                    accept=".xlsx,.xls,.csv"
                    className="hidden"
                    disabled={uploadingQuestions || draftCompetitions.length === 0}
                    onChange={handleUploadQuestionsFile}
                  />
                </label>
              </div>
            </div>

            {/* Google Forms Old Results CSV/Excel */}
            <div className="pt-4 border-t border-amber-100 dark:border-slate-800 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-bold text-[#0E2A47] dark:text-amber-100">
                    استيراد نتائج Google Forms القديمة (CSV / Excel)
                  </h3>
                  <p className="text-xs text-slate-500">
                    ارفع ملف الردود والدرجات، طابق الأعمدة، ثم عاين الصفوف قبل الاستيراد للأرشيف.
                  </p>
                </div>
                <label className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold cursor-pointer">
                  <FileSpreadsheet className="w-4 h-4" aria-hidden="true" />
                  <span>اختيار ملف CSV / Excel</span>
                  <input
                    type="file"
                    accept=".csv,.xlsx,.xls"
                    data-testid="gf-file-input"
                    className="hidden"
                    onChange={handleLoadGoogleFormsFile}
                  />
                </label>
              </div>

              {gfHeaders.length > 0 && (
                <div className="space-y-4 p-4 rounded-xl bg-[#FCF9F2]/70 dark:bg-slate-950 border border-amber-200/80 dark:border-slate-800">
                  <div className="text-xs font-bold text-[#0E2A47] dark:text-amber-200">
                    الملف: {gfFileName} ({gfRawRows.length} صف)
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                    <div>
                      <label className="block text-[11px] font-bold mb-1">عمود الاسم *</label>
                      <select value={colName} onChange={(e) => setColName(e.target.value)} className="w-full px-2.5 py-2 text-xs bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg">
                        <option value="">— اختر العمود —</option>
                        {gfHeaders.map((h) => <option key={h} value={h}>{h}</option>)}
                      </select>
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold mb-1">عمود رقم التليفون *</label>
                      <select value={colPhone} onChange={(e) => setColPhone(e.target.value)} className="w-full px-2.5 py-2 text-xs bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg">
                        <option value="">— اختر العمود —</option>
                        {gfHeaders.map((h) => <option key={h} value={h}>{h}</option>)}
                      </select>
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold mb-1">عمود الدرجة (Score) *</label>
                      <select value={colScore} onChange={(e) => setColScore(e.target.value)} className="w-full px-2.5 py-2 text-xs bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg">
                        <option value="">— اختر العمود —</option>
                        {gfHeaders.map((h) => <option key={h} value={h}>{h}</option>)}
                      </select>
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold mb-1">عمود التاريخ (اختياري)</label>
                      <select value={colTimestamp} onChange={(e) => setColTimestamp(e.target.value)} className="w-full px-2.5 py-2 text-xs bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg">
                        <option value="">— بدون —</option>
                        {gfHeaders.map((h) => <option key={h} value={h}>{h}</option>)}
                      </select>
                    </div>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-amber-200/70 dark:border-slate-800">
                    <div>
                      <label className="block text-[11px] font-bold mb-1">وجهة الاستيراد</label>
                      <select value={gfMode} onChange={(e) => setGfMode(e.target.value as 'existing' | 'new_archived')} className="w-full px-2.5 py-2 text-xs bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg">
                        <option value="new_archived">إنشاء مسابقة مؤرشفة جديدة</option>
                        <option value="existing">إضافة إلى مسابقة موجودة</option>
                      </select>
                    </div>
                    {gfMode === 'new_archived' ? (
                      <>
                        <div>
                          <label className="block text-[11px] font-bold mb-1">السلسلة</label>
                          <select value={gfSeriesId} onChange={(e) => setGfSeriesId(e.target.value)} className="w-full px-2.5 py-2 text-xs bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg">
                            {seriesList.map((s) => <option key={s.id} value={s.id}>{s.title}</option>)}
                          </select>
                        </div>
                        <div>
                          <label className="block text-[11px] font-bold mb-1">عنوان المسابقة المؤرشفة</label>
                          <input type="text" value={gfNewTitle} onChange={(e) => setGfNewTitle(e.target.value)} placeholder="مثال: مسابقة متى القديمة" className="w-full px-2.5 py-2 text-xs bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg" />
                        </div>
                      </>
                    ) : (
                      <div className="sm:col-span-2">
                        <label className="block text-[11px] font-bold mb-1">المسابقة الموجودة</label>
                        <select value={gfExistingCompId} onChange={(e) => setGfExistingCompId(e.target.value)} className="w-full px-2.5 py-2 text-xs bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg">
                          {competitionsList.map((c) => <option key={c.id} value={c.id}>{c.seriesTitle} — {c.title}</option>)}
                        </select>
                      </div>
                    )}
                    <div>
                      <label className="block text-[11px] font-bold mb-1">الدرجة الكلية الافتراضية</label>
                      <input type="number" min={1} value={gfDefaultTotal} onChange={(e) => setGfDefaultTotal(Number(e.target.value))} className="w-full px-2.5 py-2 text-xs font-mono bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg" />
                    </div>
                  </div>
                  <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900">
                    <table className="w-full text-[11px] border-collapse">
                      <thead className="bg-slate-100 dark:bg-slate-800">
                        <tr>
                          <th className="p-2 text-start">الاسم</th>
                          <th className="p-2 text-start">التليفون</th>
                          <th className="p-2 text-start">الدرجة</th>
                          <th className="p-2 text-start">التاريخ</th>
                        </tr>
                      </thead>
                      <tbody>
                        {gfRawRows.slice(0, 3).map((r, i) => (
                          <tr key={i} className="border-t border-slate-200 dark:border-slate-800">
                            <td className="p-2">{colName ? String(r[colName] ?? '') : '—'}</td>
                            <td className="p-2 font-mono">{colPhone ? String(r[colPhone] ?? '') : '—'}</td>
                            <td className="p-2 font-mono">{colScore ? String(r[colScore] ?? '') : '—'}</td>
                            <td className="p-2">{colTimestamp ? String(r[colTimestamp] ?? '') : '—'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <div className="flex justify-end gap-2">
                    <button type="button" onClick={() => { setGfHeaders([]); setGfRawRows([]); }} className="px-4 py-2 text-xs font-bold rounded-xl border border-slate-300 cursor-pointer">
                      إلغاء
                    </button>
                    <button
                      type="button"
                      disabled={gfSubmitting}
                      data-testid="gf-submit-import-btn"
                      onClick={handleSubmitGoogleForms}
                      className="px-5 py-2 text-xs font-bold rounded-xl bg-gradient-to-l from-[#0E2A47] to-[#1E3A8A] text-white cursor-pointer disabled:opacity-60"
                    >
                      {gfSubmitting ? 'جاري الاستيراد...' : 'تنفيذ الاستيراد الآن'}
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {/* 5) Manual Creation Shortcut */}
        {sourceTab === 'manual' && (
          <div className="space-y-4 pt-2 border-t border-amber-100 dark:border-slate-800">
            <div className="space-y-1">
              <h3 className="text-sm font-bold text-[#0E2A47] dark:text-amber-100">
                الإضافة اليدوية للمسابقات والأسئلة
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                يمكنك إنشاء سلسلة ومسابقات جديدة وإضافة أسئلة اختيار من متعدد أو صح وغلط أو جدول توصيل يدوياً بالكامل، كما يمكنك فتح محرر الأسئلة لأي مسابقة قائمة لتعديلها أو نشرها فوراً.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              {onGoToManual && (
                <button
                  type="button"
                  onClick={onGoToManual}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-gradient-to-l from-[#0E2A47] to-[#1E3A8A] text-white text-xs font-bold cursor-pointer"
                >
                  <PenSquare className="w-4 h-4 text-[#F2D17B]" aria-hidden="true" />
                  <span>فتح إدارة السلاسل والأجزاء (إضافة يدوية)</span>
                </button>
              )}
              <button
                type="button"
                onClick={() =>
                  setExtraction({
                    sourceType: 'pdf_ai',
                    sourceLabel: 'إنشاء يدوي مباشر',
                    suggestedTitle: '',
                    suggestedDescription: '',
                    questions: [
                      {
                        tempId: `manual_${Date.now()}`,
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
                    ],
                    warnings: [],
                  })
                }
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#FCF9F2] dark:bg-slate-950 border border-amber-300 dark:border-slate-700 text-[#0E2A47] dark:text-[#F2D17B] text-xs font-bold cursor-pointer"
              >
                <Sparkles className="w-4 h-4" aria-hidden="true" />
                <span>إنشاء مسابقة كاملة من هنا دفعة واحدة</span>
              </button>
            </div>
          </div>
        )}
      </section>

      {/* Shared Interactive Review Workbench */}
      {extraction && (
        <SmartImportReviewPanel
          extraction={extraction}
          seriesList={seriesList}
          competitionsList={competitionsList}
          onCancel={() => setExtraction(null)}
          onSaved={(info) => {
            setExtraction(null);
            setPdfFileName('');
            setPdfBase64('');
            setWordFileName('');
            setWordBase64('');
            setPlainText('');
            setPlainTextFileName('');
            setSelectedImages([]);
            setGfUrl('');
            setFeedback({
              tone: 'ok',
              text: info.published
                ? `تم حفظ ونشر «${info.competitionTitle}» (${info.savedCount} سؤال) ومزامنتها فوراً مع جميع المشاركين! الرابط: #competition/${info.competitionSlug}`
                : info.publishIssues.length > 0
                ? `تم حفظ «${info.competitionTitle}» (${info.savedCount} سؤال) كمسودة لأن بعض الأسئلة تحتاج مراجعة قبل النشر.`
                : `تم حفظ «${info.competitionTitle}» (${info.savedCount} سؤال) كمسودة بنجاح.`,
              details: info.publishIssues.length > 0 ? info.publishIssues : undefined,
              actionCompId: info.competitionId,
              actionLabel: 'فتح الأسئلة في المحرر',
            });
            loadHistory();
            onImported();
          }}
        />
      )}

      {/* Import History */}
      <section className="bg-white dark:bg-slate-900 border border-amber-200/80 dark:border-slate-800 rounded-2xl p-5 space-y-3 shadow-sm">
        <h3 className="flex items-center gap-2 text-sm font-bold text-[#0E2A47] dark:text-slate-100">
          <History className="w-4 h-4 text-[#C99B3B]" aria-hidden="true" />
          <span>سجل عمليات الاستيراد السابقة</span>
        </h3>
        {importsHistory.length === 0 ? (
          <p className="text-xs text-slate-500">لا توجد عمليات استيراد مسجلة بعد.</p>
        ) : (
          <div className="space-y-2">
            {importsHistory.map((imp) => (
              <div
                key={imp.id}
                className="p-3 rounded-xl bg-[#FCF9F2]/70 dark:bg-slate-950 border border-amber-200/60 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs"
              >
                <div className="min-w-0">
                  <div className="font-bold break-words">
                    {imp.fileName} — {imp.competitionTitle}
                  </div>
                  <div className="text-[11px] text-slate-500">
                    {SOURCE_LABELS[imp.source] || imp.source} · بواسطة {imp.importedByName} · {formatArabicDateTime(imp.createdAt)}
                  </div>
                </div>
                <div className="font-mono text-[11px] font-bold shrink-0">
                  نجاح: {imp.successCount} | متخطى: {imp.skippedCount} | أخطاء: {imp.failedCount}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Camera Capture Modal */}
      <CameraCaptureModal
        open={cameraModalOpen}
        onClose={() => setCameraModalOpen(false)}
        onConfirm={(imgs) => {
          setSelectedImages((prev) => [...prev, ...imgs].slice(0, 10));
        }}
      />
    </div>
  );
};
