import React, { useEffect, useRef, useState } from 'react';
import { ArrowRight, Eye, EyeOff, Lock, ShieldCheck, Trophy, X } from 'lucide-react';
import { FAMILY_SHORT_NAME } from '../../data/seedData';
import { competitionsApi, CompetitionsApiError } from '../../utils/competitionsApi';

interface CompetitionsGateFormProps {
  onUnlocked: () => void;
  onCancel?: () => void;
  cancelLabel?: string;
  autoFocus?: boolean;
}

const CompetitionsGateForm: React.FC<CompetitionsGateFormProps> = ({
  onUnlocked,
  onCancel,
  cancelLabel = 'إلغاء',
  autoFocus = true,
}) => {
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (autoFocus) {
      const t = window.setTimeout(() => inputRef.current?.focus(), 60);
      return () => window.clearTimeout(t);
    }
  }, [autoFocus]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    const trimmed = password.trim();
    if (!trimmed) {
      setError('يرجى إدخال كلمة مرور لوحة المسابقات.');
      return;
    }
    setSubmitting(true);
    setError('');
    try {
      await competitionsApi.verifyGate(trimmed);
      setPassword('');
      onUnlocked();
    } catch (err) {
      if (err instanceof CompetitionsApiError) {
        setError(err.message);
      } else {
        setError('تعذر التحقق من كلمة المرور حالياً. يرجى المحاولة مرة أخرى.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-4">
      <div>
        <label
          htmlFor="competitions-gate-password"
          className="block text-sm font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
        >
          كلمة مرور الدخول
        </label>
        <div className="relative">
          <Lock
            className="w-4 h-4 text-slate-400 absolute top-1/2 -translate-y-1/2 start-3.5 pointer-events-none"
            aria-hidden="true"
          />
          <input
            ref={inputRef}
            id="competitions-gate-password"
            data-testid="competitions-gate-password-input"
            type={showPassword ? 'text' : 'password'}
            inputMode="numeric"
            autoComplete="off"
            value={password}
            onChange={(e) => {
              setPassword(e.target.value);
              if (error) setError('');
            }}
            placeholder="أدخل كلمة مرور المسابقات"
            className="w-full ps-10 pe-10 py-2.5 text-sm font-mono tracking-wider bg-[#FCF9F2]/70 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl text-slate-900 dark:text-slate-100 placeholder:font-sans placeholder:tracking-normal placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#C99B3B] focus:border-[#C99B3B]"
          />
          <button
            type="button"
            onClick={() => setShowPassword((s) => !s)}
            aria-label={showPassword ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'}
            className="absolute top-1/2 -translate-y-1/2 end-3 p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
          >
            {showPassword ? (
              <EyeOff className="w-4 h-4" aria-hidden="true" />
            ) : (
              <Eye className="w-4 h-4" aria-hidden="true" />
            )}
          </button>
        </div>
      </div>

      {error && (
        <p
          role="alert"
          data-testid="competitions-gate-error"
          className="px-3.5 py-2.5 text-xs font-semibold text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 rounded-xl"
        >
          {error}
        </p>
      )}

      <div className="flex items-center gap-2.5 pt-1">
        <button
          type="submit"
          disabled={submitting}
          data-testid="competitions-gate-submit-btn"
          className="flex-1 inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-gradient-to-l from-[#0E2A47] to-[#1E3A8A] hover:brightness-110 text-white text-sm font-bold shadow-md shadow-indigo-900/15 transition-all cursor-pointer disabled:opacity-60"
        >
          <ShieldCheck className="w-4 h-4 text-[#F2D17B] shrink-0" aria-hidden="true" />
          <span>{submitting ? 'جاري التحقق...' : 'دخول إلى لوحة المسابقات'}</span>
        </button>

        {onCancel && (
          <button
            type="button"
            onClick={onCancel}
            className="px-4 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 text-sm font-bold transition-colors cursor-pointer"
          >
            {cancelLabel}
          </button>
        )}
      </div>
    </form>
  );
};

interface CompetitionsGateModalProps {
  open: boolean;
  onClose: () => void;
  onUnlocked: () => void;
}

export const CompetitionsGateModal: React.FC<CompetitionsGateModalProps> = ({
  open,
  onClose,
  onUnlocked,
}) => {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      data-testid="competitions-gate-modal"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/65 backdrop-blur-xs overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="competitions-gate-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-amber-300/80 dark:border-slate-700 rounded-2xl shadow-2xl overflow-hidden">
        <div className="bg-gradient-to-l from-[#0E2A47] to-[#1E3A8A] text-white px-5 py-4 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-amber-400/20 border border-amber-300/40 flex items-center justify-center shrink-0">
              <Trophy className="w-5 h-5 text-[#F2D17B]" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h2
                id="competitions-gate-modal-title"
                className="text-base font-bold leading-snug truncate"
              >
                بوابة لوحة المسابقات
              </h2>
              <p className="text-[11px] text-amber-200/90 truncate">
                {FAMILY_SHORT_NAME}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق نافذة كلمة المرور"
            className="p-1.5 rounded-lg text-blue-100 hover:bg-white/15 transition-colors cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        <div className="p-5 sm:p-6 space-y-4">
          <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
            أدخل كلمة مرور المسابقات للمتابعة. لن تُفتح أي لوحة أو صفحة مسابقات بدون التحقق من كلمة
            المرور الصحيحة.
          </p>
          <CompetitionsGateForm onUnlocked={onUnlocked} onCancel={onClose} cancelLabel="رجوع" />
        </div>
      </div>
    </div>
  );
};

interface CompetitionsGateCardProps {
  onUnlocked: () => void;
  onBackHome?: () => void;
  isolatedMode?: boolean;
}

export const CompetitionsGateCard: React.FC<CompetitionsGateCardProps> = ({
  onUnlocked,
  onBackHome,
  isolatedMode = false,
}) => {
  return (
    <div
      data-testid="competitions-gate-card"
      className="min-h-[100dvh] bg-[#FCF9F2] dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col items-center justify-center p-4 sm:p-6"
    >
      <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-amber-300/80 dark:border-slate-800 rounded-2xl shadow-xl overflow-hidden">
        <div className="bg-gradient-to-br from-[#0E2A47] via-[#153963] to-[#1E3A8A] text-white px-6 py-6 text-center space-y-3">
          <div className="mx-auto w-14 h-14 rounded-2xl bg-amber-400/20 border border-amber-300/40 flex items-center justify-center shadow-inner">
            <Lock className="w-7 h-7 text-[#F2D17B]" aria-hidden="true" />
          </div>
          <div className="space-y-1">
            <h1 className="text-lg font-bold">لوحة المسابقات محمية</h1>
            <p className="text-xs text-amber-100/90 leading-relaxed">
              يرجى إدخال كلمة المرور المخصصة لفتح لوحة مسابقات {FAMILY_SHORT_NAME}
            </p>
          </div>
        </div>

        <div className="p-6 space-y-5">
          <CompetitionsGateForm onUnlocked={onUnlocked} />

          {!isolatedMode && onBackHome && (
            <div className="pt-3 border-t border-amber-200/70 dark:border-slate-800 text-center">
              <button
                type="button"
                onClick={onBackHome}
                data-testid="competitions-gate-back-home-btn"
                className="inline-flex items-center gap-1.5 text-xs font-bold text-[#0E2A47] dark:text-amber-300 hover:underline cursor-pointer"
              >
                <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                <span>العودة إلى صفحة تسجيل الدخول</span>
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
