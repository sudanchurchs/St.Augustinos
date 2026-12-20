import React, { useRef, useState } from 'react';
import { ImagePlus, Loader2, Trash2, UploadCloud } from 'lucide-react';
import { competitionsApi } from '../../../utils/competitionsApi';
import {
  COMPETITION_PREVIEW_SITE_NAME,
  formatCompetitionPreviewTitle,
} from '../../../utils/competitionsShared';

interface CompetitionCoverPickerProps {
  value: string;
  onChange: (nextUrl: string) => void;
  previewTitle?: string;
  previewSeriesTitle?: string;
  previewPartNumber?: number;
  previewDescription?: string;
  competitionHint?: string;
}

const ACCEPTED_MIME = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/webp']);
const MAX_SOURCE_BYTES = 12 * 1024 * 1024; // 12 MB before client-side compression
const MAX_DIMENSION = 1600;

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('تعذر قراءة ملف الصورة.'));
    reader.readAsDataURL(file);
  });
}

async function optimizeImageForUpload(file: File): Promise<string> {
  const rawDataUrl = await readFileAsDataUrl(file);
  // Keep small PNG/WebP files crisp without re-encoding
  if (file.size <= 650 * 1024 && (file.type === 'image/png' || file.type === 'image/webp')) {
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

    ctx.fillStyle = '#0E2A47';
    ctx.fillRect(0, 0, targetW, targetH);
    ctx.drawImage(img, 0, 0, targetW, targetH);

    return canvas.toDataURL('image/jpeg', 0.86);
  } catch {
    return rawDataUrl;
  }
}

export const CompetitionCoverPicker: React.FC<CompetitionCoverPickerProps> = ({
  value,
  onChange,
  previewTitle,
  previewSeriesTitle,
  previewPartNumber,
  previewDescription,
  competitionHint,
}) => {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState('');

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setError('');
    if (!ACCEPTED_MIME.has(file.type.toLowerCase())) {
      setError('يرجى اختيار صورة بصيغة JPG أو PNG أو WebP فقط.');
      return;
    }
    if (file.size > MAX_SOURCE_BYTES) {
      setError('حجم الصورة كبير جداً. يرجى اختيار صورة أقل من 12 ميجابايت.');
      return;
    }

    setUploading(true);
    try {
      const dataUrl = await optimizeImageForUpload(file);
      const res = await competitionsApi.adminUploadCover({
        dataUrl,
        competitionHint,
      });
      onChange(res.coverImageUrl);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر رفع صورة المسابقة.');
    } finally {
      setUploading(false);
    }
  };

  const displayHost =
    typeof window !== 'undefined' && window.location?.host
      ? window.location.host
      : 'st-augustinos';
  const cardTitle = formatCompetitionPreviewTitle({
    title: previewTitle,
    seriesTitle: previewSeriesTitle,
    partNumber: previewPartNumber,
  });
  const cardDesc =
    previewDescription?.trim() || COMPETITION_PREVIEW_SITE_NAME;

  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label className="text-xs font-bold text-[#0E2A47] dark:text-slate-100">
          صورة المسابقة (تظهر كمعاينة للرابط عند المشاركة)
        </label>
        <div className="flex items-center gap-1.5">
          <input
            ref={inputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            data-testid="competition-cover-file-input"
            onChange={handleFileChange}
            className="hidden"
          />
          <button
            type="button"
            disabled={uploading}
            data-testid="competition-cover-upload-btn"
            onClick={() => inputRef.current?.click()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0E2A47] hover:bg-[#1E3A8A] text-white text-[11px] font-bold transition-colors cursor-pointer disabled:opacity-60"
          >
            {uploading ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                <span>جاري رفع الصورة...</span>
              </>
            ) : (
              <>
                <ImagePlus className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{value ? 'تغيير الصورة' : 'اختيار صورة المسابقة'}</span>
              </>
            )}
          </button>
          {value && !uploading && (
            <button
              type="button"
              data-testid="competition-cover-remove-btn"
              onClick={() => {
                setError('');
                onChange('');
              }}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50/70 dark:bg-red-950/40 text-red-700 dark:text-red-300 text-[11px] font-bold hover:bg-red-100 dark:hover:bg-red-950/70 transition-colors cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
              <span>حذف</span>
            </button>
          )}
        </div>
      </div>

      {error && (
        <div
          role="alert"
          data-testid="competition-cover-error"
          className="px-3 py-2 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-[11px] font-bold text-red-700 dark:text-red-300"
        >
          {error}
        </div>
      )}

      {value ? (
        <div
          data-testid="competition-cover-preview-card"
          className="rounded-xl border border-amber-200/90 dark:border-slate-700 bg-[#FCF9F2]/80 dark:bg-slate-950 overflow-hidden shadow-xs"
        >
          <div className="px-3 py-1.5 bg-amber-100/60 dark:bg-slate-900 border-b border-amber-200/70 dark:border-slate-800 text-[10px] font-bold text-[#8B6514] dark:text-[#F2D17B]">
            معاينة شكل الرابط عند المشاركة (واتساب / تليجرام / فيسبوك)
          </div>
          <div className="aspect-[16/9] w-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
            <img
              src={value}
              alt={cardTitle}
              className="w-full h-full object-cover"
            />
          </div>
          <div className="p-3 space-y-0.5">
            <div dir="ltr" className="text-[10px] font-mono text-slate-500 dark:text-slate-400 truncate text-right">
              {displayHost}
            </div>
            <div className="text-xs font-bold text-[#0E2A47] dark:text-slate-100 leading-snug">
              {cardTitle}
            </div>
            <div className="text-[11px] text-slate-600 dark:text-slate-400 line-clamp-2">
              {cardDesc}
            </div>
          </div>
        </div>
      ) : (
        <button
          type="button"
          disabled={uploading}
          onClick={() => inputRef.current?.click()}
          className="w-full rounded-xl border-2 border-dashed border-amber-300/80 dark:border-slate-700 bg-[#FCF9F2]/50 dark:bg-slate-950/60 px-4 py-5 flex flex-col items-center justify-center gap-1.5 text-center hover:border-[#C99B3B] hover:bg-amber-50/50 dark:hover:bg-slate-900 transition-colors cursor-pointer disabled:opacity-60"
        >
          <UploadCloud className="w-6 h-6 text-[#C99B3B]" aria-hidden="true" />
          <span className="text-xs font-bold text-[#0E2A47] dark:text-slate-200">
            اضغط لرفع صورة غلاف المسابقة (اختياري)
          </span>
          <span className="text-[11px] text-slate-500 dark:text-slate-400">
            تظهر الصورة عند مشاركة الرابط (مقاس أفقي 16:9 مفضّل · JPG أو PNG أو WebP)
          </span>
        </button>
      )}
    </div>
  );
};
