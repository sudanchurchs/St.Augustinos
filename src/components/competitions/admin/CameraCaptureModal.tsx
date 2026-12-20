import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Camera, RefreshCcw, Trash2, Upload, X, Check } from 'lucide-react';

export interface CapturedQuizImage {
  id: string;
  name: string;
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp';
  dataBase64: string;
}

interface CameraCaptureModalProps {
  open: boolean;
  onClose: () => void;
  onConfirm: (images: CapturedQuizImage[]) => void;
  maxImages?: number;
}

async function compressImageFileToJpeg(file: File): Promise<CapturedQuizImage> {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('تعذر قراءة الصورة.'));
    reader.readAsDataURL(file);
  });

  return compressDataUrlToJpeg(dataUrl, file.name || `photo-${Date.now()}.jpg`);
}

function compressDataUrlToJpeg(dataUrl: string, name: string): Promise<CapturedQuizImage> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const maxDim = 1600;
      let width = img.naturalWidth || img.width;
      let height = img.naturalHeight || img.height;
      if (width > maxDim || height > maxDim) {
        const scale = maxDim / Math.max(width, height);
        width = Math.round(width * scale);
        height = Math.round(height * scale);
      }
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        reject(new Error('تعذر تجهيز الصورة.'));
        return;
      }
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, width, height);
      ctx.drawImage(img, 0, 0, width, height);
      const jpegUrl = canvas.toDataURL('image/jpeg', 0.84);
      resolve({
        id: `cam_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        name,
        mimeType: 'image/jpeg',
        dataBase64: jpegUrl,
      });
    };
    img.onerror = () => reject(new Error('تعذر معالجة الصورة المختارة.'));
    img.src = dataUrl;
  });
}

export const CameraCaptureModal: React.FC<CameraCaptureModalProps> = ({
  open,
  onClose,
  onConfirm,
  maxImages = 10,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [cameraError, setCameraError] = useState('');
  const [captured, setCaptured] = useState<CapturedQuizImage[]>([]);
  const [starting, setStarting] = useState(false);

  const stopStream = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  }, []);

  const startCamera = useCallback(
    async (mode: 'environment' | 'user') => {
      stopStream();
      setCameraError('');
      if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
        setCameraError(
          'الكاميرا المباشرة غير متاحة في هذا المتصفح أو الجهاز. يمكنك استخدام زر «التقاط/اختيار من الجهاز» أدناه.'
        );
        return;
      }
      setStarting(true);
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: mode },
            width: { ideal: 1600 },
            height: { ideal: 1200 },
          },
          audio: false,
        });
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => {});
        }
      } catch {
        setCameraError(
          'تعذر تشغيل الكاميرا المباشرة (تأكد من السماح بإذن الكاميرا). يمكنك استخدام زر «التقاط/اختيار صورة من الجهاز» أدناه مباشرة.'
        );
      } finally {
        setStarting(false);
      }
    },
    [stopStream]
  );

  useEffect(() => {
    if (!open) {
      stopStream();
      return;
    }
    setCaptured([]);
    startCamera(facingMode);
    return () => stopStream();
  }, [open, facingMode, startCamera, stopStream]);

  if (!open) return null;

  const handleSnap = () => {
    const video = videoRef.current;
    if (!video || !video.videoWidth || !video.videoHeight) return;
    if (captured.length >= maxImages) return;
    const maxDim = 1600;
    let w = video.videoWidth;
    let h = video.videoHeight;
    if (w > maxDim || h > maxDim) {
      const scale = maxDim / Math.max(w, h);
      w = Math.round(w * scale);
      h = Math.round(h * scale);
    }
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, w, h);
    const dataBase64 = canvas.toDataURL('image/jpeg', 0.85);
    setCaptured((prev) => [
      ...prev,
      {
        id: `cam_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        name: `صفحة-${prev.length + 1}.jpg`,
        mimeType: 'image/jpeg',
        dataBase64,
      },
    ]);
  };

  const handleFallbackFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (files.length === 0) return;
    const remaining = Math.max(0, maxImages - captured.length);
    const slice = files.slice(0, remaining);
    const next: CapturedQuizImage[] = [];
    for (const f of slice) {
      try {
        next.push(await compressImageFileToJpeg(f));
      } catch {
        // skip unreadable file
      }
    }
    if (next.length > 0) {
      setCaptured((prev) => [...prev, ...next]);
    }
  };

  const handleDone = () => {
    stopStream();
    onConfirm(captured);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-950/85 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="camera-modal-title"
      data-testid="camera-capture-modal"
    >
      <div className="w-full max-w-2xl bg-slate-900 border border-amber-400/40 rounded-2xl overflow-hidden shadow-2xl flex flex-col max-h-[92dvh] text-white">
        {/* Header */}
        <div className="px-4 py-3 bg-[#0E2A47] flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <Camera className="w-5 h-5 text-[#F2D17B] shrink-0" aria-hidden="true" />
            <h2 id="camera-modal-title" className="text-sm font-bold truncate">
              تصوير صفحات الأسئلة ({captured.length}/{maxImages})
            </h2>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setFacingMode((m) => (m === 'environment' ? 'user' : 'environment'))}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-[11px] font-bold cursor-pointer"
              title="تبديل الكاميرا"
            >
              <RefreshCcw className="w-3.5 h-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">تبديل</span>
            </button>
            <button
              type="button"
              onClick={() => {
                stopStream();
                onClose();
              }}
              aria-label="إغلاق الكاميرا"
              className="p-1.5 rounded-lg hover:bg-white/15 cursor-pointer"
            >
              <X className="w-5 h-5" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Camera viewport */}
        <div className="relative flex-1 min-h-[260px] bg-black flex items-center justify-center overflow-hidden">
          {!cameraError ? (
            <video
              ref={videoRef}
              playsInline
              muted
              autoPlay
              className="w-full h-full max-h-[48dvh] object-contain"
            />
          ) : (
            <div className="p-6 text-center space-y-3 max-w-sm">
              <Camera className="w-10 h-10 text-amber-300/80 mx-auto" aria-hidden="true" />
              <p className="text-xs text-slate-200 leading-relaxed">{cameraError}</p>
            </div>
          )}
          {starting && !cameraError && (
            <div className="absolute inset-0 flex items-center justify-center bg-black/50 text-xs font-bold">
              جاري تشغيل الكاميرا...
            </div>
          )}
        </div>

        {/* Captured thumbnails strip */}
        {captured.length > 0 && (
          <div className="px-4 py-2.5 bg-slate-950 border-t border-slate-800 flex items-center gap-2 overflow-x-auto shrink-0">
            {captured.map((img, idx) => (
              <div key={img.id} className="relative shrink-0 group">
                <img
                  src={img.dataBase64}
                  alt={`صفحة ${idx + 1}`}
                  className="w-16 h-16 object-cover rounded-lg border border-amber-300/60"
                />
                <span className="absolute bottom-0.5 start-0.5 px-1 rounded bg-black/75 text-[10px] font-mono">
                  {idx + 1}
                </span>
                <button
                  type="button"
                  onClick={() => setCaptured((prev) => prev.filter((p) => p.id !== img.id))}
                  aria-label={`حذف الصورة ${idx + 1}`}
                  className="absolute -top-1.5 -end-1.5 w-5 h-5 rounded-full bg-red-600 text-white flex items-center justify-center cursor-pointer"
                >
                  <Trash2 className="w-3 h-3" aria-hidden="true" />
                </button>
              </div>
            ))}
          </div>
        )}

        {/* Controls */}
        <div className="px-4 py-3 bg-slate-900 border-t border-slate-800 flex flex-wrap items-center justify-between gap-2 shrink-0">
          <label className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-bold cursor-pointer">
            <Upload className="w-4 h-4 text-[#F2D17B]" aria-hidden="true" />
            <span>التقاط / اختيار من الجهاز</span>
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp,image/*"
              capture="environment"
              multiple
              className="hidden"
              onChange={handleFallbackFiles}
            />
          </label>

          <div className="flex items-center gap-2">
            {!cameraError && (
              <button
                type="button"
                disabled={captured.length >= maxImages || starting}
                onClick={handleSnap}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#C99B3B] hover:bg-[#D9AE4E] text-[#0E2A47] text-xs font-bold cursor-pointer disabled:opacity-50"
              >
                <Camera className="w-4 h-4" aria-hidden="true" />
                <span>التقاط صورة</span>
              </button>
            )}

            <button
              type="button"
              disabled={captured.length === 0}
              onClick={handleDone}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer disabled:opacity-40"
            >
              <Check className="w-4 h-4" aria-hidden="true" />
              <span>استخدام ({captured.length})</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export { compressImageFileToJpeg };
