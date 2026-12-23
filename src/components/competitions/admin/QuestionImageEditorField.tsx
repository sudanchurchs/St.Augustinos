import React, { useRef, useState } from 'react';
import { ImagePlus, Trash2, UploadCloud } from 'lucide-react';
import {
  clampQuestionImageMaxHeight,
  clampQuestionImageWidth,
  DEFAULT_QUESTION_IMAGE_MAX_HEIGHT_PX,
  DEFAULT_QUESTION_IMAGE_WIDTH_PERCENT,
  isSafeQuestionImageUrl,
  normalizeQuestionImageFit,
} from '../../../utils/competitionsShared';
import { QuestionImageBlock } from '../QuestionImageBlock';

interface QuestionImageEditorFieldProps {
  imageUrl: string;
  imageWidthPercent: number;
  imageMaxHeightPx: number;
  imageFit: 'contain' | 'cover';
  onChange: (next: {
    imageUrl: string;
    imageWidthPercent: number;
    imageMaxHeightPx: number;
    imageFit: 'contain' | 'cover';
  }) => void;
}

const ACCEPTED_MIME = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/webp', 'image/gif']);
const MAX_SOURCE_BYTES = 10 * 1024 * 1024;
const MAX_DIMENSION = 1100;

const WIDTH_PRESETS: Array<{ label: string; value: number }> = [
  { label: 'صغير (35%)', value: 35 },
  { label: 'متوسط (60%)', value: 60 },
  { label: 'كبير (85%)', value: 85 },
  { label: 'كامل (100%)', value: 100 },
];

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('تعذر قراءة ملف الصورة.'));
    reader.readAsDataURL(file);
  });
}

async function compressQuestionImage(file: File): Promise<string> {
  const rawDataUrl = await readFileAsDataUrl(file);
  if (file.type === 'image/gif' && file.size <= 350 * 1024) {
    return rawDataUrl;
  }
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('تعذر معالجة الصورة المختارة.'));
      el.src = rawDataUrl;
    });
    const w = img.naturalWidth || img.width;
    const h = img.naturalHeight || img.height;
    if (!w || !h) return rawDataUrl;
    const scale = Math.min(1, MAX_DIMENSION / Math.max(w, h));
    const targetW = Math.max(1, Math.round(w * scale));
    const targetH = Math.max(1, Math.round(h * scale));
    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) return rawDataUrl;
    ctx.drawImage(img, 0, 0, targetW, targetH);
    const hasAlpha = file.type === 'image/png' || file.type === 'image/webp';
    const webp = canvas.toDataURL('image/webp', 0.8);
    if (webp.startsWith('data:image/webp')) {
      return webp.length < rawDataUrl.length || !hasAlpha ? webp : rawDataUrl;
    }
    return canvas.toDataURL('image/jpeg', 0.8);
  } catch {
    return rawDataUrl;
  }
}

export const QuestionImageEditorField: React.FC<QuestionImageEditorFieldProps> = ({
  imageUrl,
  imageWidthPercent,
  imageMaxHeightPx,
  imageFit,
  onChange,
}) => {
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState('');

  const safeWidth = clampQuestionImageWidth(imageWidthPercent);
  const safeHeight = clampQuestionImageMaxHeight(imageMaxHeightPx);
  const safeFit = normalizeQuestionImageFit(imageFit);
  const hasValidImage = isSafeQuestionImageUrl(imageUrl);

  const handleFilePick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError('');
    if (!ACCEPTED_MIME.has(file.type.toLowerCase())) {
      setError('يرجى اختيار صورة بصيغة JPG أو PNG أو WebP أو GIF فقط.');
      return;
    }
    if (file.size > MAX_SOURCE_BYTES) {
      setError('حجم الصورة كبير جداً. يرجى اختيار صورة أقل من 10 ميجابايت.');
      return;
    }
    setUploading(true);
    try {
      const dataUrl = await compressQuestionImage(file);
      onChange({
        imageUrl: dataUrl,
        imageWidthPercent: safeWidth,
        imageMaxHeightPx: safeHeight,
        imageFit: safeFit,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحميل الصورة.');
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="p-4 rounded-xl bg-[#FCF9F2]/70 dark:bg-slate-950 border border-amber-200/70 dark:border-slate-800 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-xs font-bold text-[#0E2A47] dark:text-slate-100">
          <ImagePlus className="w-4 h-4 text-[#C99B3B]" aria-hidden="true" />
          <span>صورة مع السؤال (اختياري)</span>
        </div>
        <div className="flex items-center gap-2">
          <input
            ref={fileRef}
            type="file"
            accept="image/jpeg,image/png,image/webp,image/gif"
            onChange={handleFilePick}
            className="hidden"
          />
          <button
            type="button"
            disabled={uploading}
            data-testid="question-image-upload-btn"
            onClick={() => fileRef.current?.click()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0E2A47] hover:bg-[#1E3A8A] text-white text-[11px] font-bold cursor-pointer disabled:opacity-60"
          >
            <UploadCloud className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{uploading ? 'جاري الضغط...' : 'رفع صورة من الجهاز'}</span>
          </button>
          {imageUrl && (
            <button
              type="button"
              data-testid="question-image-remove-btn"
              onClick={() =>
                onChange({
                  imageUrl: '',
                  imageWidthPercent: DEFAULT_QUESTION_IMAGE_WIDTH_PERCENT,
                  imageMaxHeightPx: DEFAULT_QUESTION_IMAGE_MAX_HEIGHT_PX,
                  imageFit: 'contain',
                })
              }
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 text-[11px] font-bold cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
              <span>حذف</span>
            </button>
          )}
        </div>
      </div>

      <input
        type="text"
        dir="ltr"
        data-testid="question-image-url-input"
        value={imageUrl.startsWith('data:') ? '' : imageUrl}
        onChange={(e) => {
          setError('');
          onChange({
            imageUrl: e.target.value,
            imageWidthPercent: safeWidth,
            imageMaxHeightPx: safeHeight,
            imageFit: safeFit,
          });
        }}
        placeholder={
          imageUrl.startsWith('data:')
            ? '✓ تم رفع صورة من الجهاز (أو الصق رابط صورة خارجي لاستبدالها)'
            : 'أو الصق رابط صورة مباشر (https://...)'
        }
        className="w-full px-3 py-2 text-xs text-left bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl"
      />

      {error && (
        <p className="text-[11px] font-bold text-rose-600 dark:text-rose-400">{error}</p>
      )}

      {imageUrl && !hasValidImage && (
        <p className="text-[11px] font-bold text-amber-700 dark:text-amber-300">
          يرجى إدخال رابط صورة صحيح يبدأ بـ https:// أو رفع صورة من الجهاز.
        </p>
      )}

      {hasValidImage && (
        <div className="space-y-3 pt-2 border-t border-amber-200/60 dark:border-slate-800">
          {/* Width Presets */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-[11px] font-bold text-slate-700 dark:text-slate-300">
              <span>عرض الصورة بالنسبة للسؤال</span>
              <span className="font-mono text-[#1E3A8A] dark:text-[#F2D17B]">{safeWidth}%</span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {WIDTH_PRESETS.map((preset) => (
                <button
                  key={preset.value}
                  type="button"
                  data-testid={`question-img-preset-${preset.value}`}
                  onClick={() =>
                    onChange({
                      imageUrl,
                      imageWidthPercent: preset.value,
                      imageMaxHeightPx: safeHeight,
                      imageFit: safeFit,
                    })
                  }
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border cursor-pointer transition-colors ${
                    safeWidth === preset.value
                      ? 'bg-[#0E2A47] text-[#F2D17B] border-[#0E2A47]'
                      : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-300 dark:border-slate-700 hover:border-[#C99B3B]'
                  }`}
                >
                  {preset.label}
                </button>
              ))}
            </div>
            <input
              type="range"
              min={20}
              max={100}
              step={5}
              data-testid="question-image-width-slider"
              value={safeWidth}
              onChange={(e) =>
                onChange({
                  imageUrl,
                  imageWidthPercent: Number(e.target.value),
                  imageMaxHeightPx: safeHeight,
                  imageFit: safeFit,
                })
              }
              className="w-full accent-[#0E2A47] cursor-pointer"
            />
          </div>

          {/* Height & Fit */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <div className="flex items-center justify-between text-[11px] font-bold text-slate-700 dark:text-slate-300">
                <span>أقصى ارتفاع للصورة</span>
                <span className="font-mono text-[#1E3A8A] dark:text-[#F2D17B]">{safeHeight}px</span>
              </div>
              <input
                type="range"
                min={120}
                max={700}
                step={20}
                data-testid="question-image-height-slider"
                value={safeHeight}
                onChange={(e) =>
                  onChange({
                    imageUrl,
                    imageWidthPercent: safeWidth,
                    imageMaxHeightPx: Number(e.target.value),
                    imageFit: safeFit,
                  })
                }
                className="w-full accent-[#0E2A47] cursor-pointer"
              />
            </div>

            <div className="space-y-1">
              <div className="text-[11px] font-bold text-slate-700 dark:text-slate-300">
                طريقة العرض
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() =>
                    onChange({
                      imageUrl,
                      imageWidthPercent: safeWidth,
                      imageMaxHeightPx: safeHeight,
                      imageFit: 'contain',
                    })
                  }
                  className={`py-1.5 px-2 rounded-lg text-[11px] font-bold border cursor-pointer ${
                    safeFit === 'contain'
                      ? 'bg-[#0E2A47] text-white border-[#0E2A47]'
                      : 'bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-700'
                  }`}
                >
                  عرض كامل (بدون قص)
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onChange({
                      imageUrl,
                      imageWidthPercent: safeWidth,
                      imageMaxHeightPx: safeHeight,
                      imageFit: 'cover',
                    })
                  }
                  className={`py-1.5 px-2 rounded-lg text-[11px] font-bold border cursor-pointer ${
                    safeFit === 'cover'
                      ? 'bg-[#0E2A47] text-white border-[#0E2A47]'
                      : 'bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-700'
                  }`}
                >
                  ملء الإطار
                </button>
              </div>
            </div>
          </div>

          {/* Live Preview */}
          <div className="space-y-1.5 pt-2">
            <div className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
              معاينة حية كما ستظهر للمتسابق:
            </div>
            <div className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-dashed border-amber-300 dark:border-slate-700">
              <QuestionImageBlock
                imageUrl={imageUrl}
                imageWidthPercent={safeWidth}
                imageMaxHeightPx={safeHeight}
                imageFit={safeFit}
                allowZoom={false}
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
