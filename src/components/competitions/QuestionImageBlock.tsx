import React, { useState } from 'react';
import { Maximize2, X } from 'lucide-react';
import {
  clampQuestionImageMaxHeight,
  clampQuestionImageWidth,
  isSafeQuestionImageUrl,
  normalizeQuestionImageFit,
} from '../../utils/competitionsShared';

interface QuestionImageBlockProps {
  imageUrl?: string | null;
  imageWidthPercent?: number | null;
  imageMaxHeightPx?: number | null;
  imageFit?: 'contain' | 'cover' | null;
  alt?: string;
  allowZoom?: boolean;
  className?: string;
}

export const QuestionImageBlock: React.FC<QuestionImageBlockProps> = ({
  imageUrl,
  imageWidthPercent,
  imageMaxHeightPx,
  imageFit,
  alt = 'صورة توضيحية للسؤال',
  allowZoom = true,
  className = '',
}) => {
  const [zoomOpen, setZoomOpen] = useState(false);

  if (!isSafeQuestionImageUrl(imageUrl)) return null;
  const src = String(imageUrl).trim();
  const widthPct = clampQuestionImageWidth(imageWidthPercent);
  const maxHeightPx = clampQuestionImageMaxHeight(imageMaxHeightPx);
  const fit = normalizeQuestionImageFit(imageFit);

  return (
    <>
      <div className={`w-full flex justify-center ${className}`}>
        <div
          style={{ width: `${widthPct}%`, maxWidth: '100%' }}
          className="relative group rounded-xl overflow-hidden border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950/60"
        >
          <img
            src={src}
            alt={alt}
            data-testid="question-image-render"
            style={{ maxHeight: `${maxHeightPx}px` }}
            onClick={() => {
              if (allowZoom) setZoomOpen(true);
            }}
            className={`w-full h-auto block mx-auto select-none ${
              fit === 'cover' ? 'object-cover' : 'object-contain'
            } ${allowZoom ? 'cursor-zoom-in' : ''}`}
            draggable={false}
          />
          {allowZoom && (
            <button
              type="button"
              onClick={() => setZoomOpen(true)}
              aria-label="تكبير الصورة"
              title="تكبير الصورة"
              className="absolute bottom-2 end-2 p-1.5 rounded-lg bg-[#0E2A47]/80 hover:bg-[#0E2A47] text-white opacity-85 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity cursor-pointer"
            >
              <Maximize2 className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      {zoomOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="معاينة الصورة بحجم كبير"
          className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-slate-950/85"
          onClick={() => setZoomOpen(false)}
        >
          <button
            type="button"
            onClick={() => setZoomOpen(false)}
            aria-label="إغلاق معاينة الصورة"
            className="fixed top-4 end-4 p-2 rounded-full bg-white/15 hover:bg-white/25 text-white cursor-pointer"
          >
            <X className="w-6 h-6" aria-hidden="true" />
          </button>
          <img
            src={src}
            alt={alt}
            draggable={false}
            onClick={(e) => e.stopPropagation()}
            className="max-w-[94vw] max-h-[88dvh] object-contain rounded-xl shadow-2xl bg-slate-900 select-none"
          />
        </div>
      )}
    </>
  );
};
