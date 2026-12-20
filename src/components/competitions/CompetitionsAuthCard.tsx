import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Eye,
  EyeOff,
  Lock,
  LogIn,
  Mail,
  Phone,
  ShieldCheck,
  User,
  UserPlus,
  X,
} from 'lucide-react';
import type { CompetitionUserPublic } from '../../types/competitions';
import { competitionsApi } from '../../utils/competitionsApi';
import {
  getSavedCompetitionAccounts,
  removeSavedCompetitionAccount,
  saveCompetitionAccount,
  type SavedCompetitionAccount,
} from '../../utils/competitionsShared';

interface CompetitionsAuthCardProps {
  adminConfigured: boolean;
  allowAdminSetup?: boolean;
  onAuthenticated: (user: CompetitionUserPublic) => void;
  onClose?: () => void;
  initialMode?: 'login' | 'register' | 'setup_admin';
  heading?: string;
}

export const CompetitionsAuthCard: React.FC<CompetitionsAuthCardProps> = ({
  adminConfigured,
  allowAdminSetup = false,
  onAuthenticated,
  onClose,
  initialMode = 'login',
  heading,
}) => {
  const canShowAdminSetup = allowAdminSetup && !adminConfigured;
  const effectiveInitialMode =
    initialMode === 'setup_admin' && !canShowAdminSetup ? 'login' : initialMode;

  const [savedAccounts, setSavedAccounts] = useState<SavedCompetitionAccount[]>(() =>
    getSavedCompetitionAccounts()
  );
  const [mode, setMode] = useState<'login' | 'register' | 'setup_admin'>(effectiveInitialMode);
  const [fullName, setFullName] = useState(() =>
    effectiveInitialMode === 'login' ? getSavedCompetitionAccounts()[0]?.fullName || '' : ''
  );
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const passwordInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (mode === 'setup_admin' && !canShowAdminSetup) {
      setMode('login');
    }
  }, [canShowAdminSetup, mode]);

  const switchMode = (next: 'login' | 'register' | 'setup_admin') => {
    if (next === 'setup_admin' && !canShowAdminSetup) return;
    setMode(next);
    setError('');
    if (next === 'login' && !fullName.trim() && savedAccounts[0]?.fullName) {
      setFullName(savedAccounts[0].fullName);
    }
  };

  const handleSelectSavedAccount = (name: string) => {
    setFullName(name);
    setError('');
    window.setTimeout(() => {
      passwordInputRef.current?.focus();
    }, 30);
  };

  const handleRemoveSavedAccount = (name: string, e: React.MouseEvent) => {
    e.stopPropagation();
    const updated = removeSavedCompetitionAccount(name);
    setSavedAccounts(updated);
    if (fullName === name) {
      setFullName(updated[0]?.fullName || '');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setError('');
    setSubmitting(true);
    try {
      if (mode === 'login') {
        const res = await competitionsApi.login({ fullName, password });
        setSavedAccounts(saveCompetitionAccount(res.user.fullName));
        onAuthenticated(res.user);
      } else if (mode === 'register') {
        const res = await competitionsApi.register({
          fullName,
          phone,
          email: email.trim() || undefined,
          password,
          confirmPassword,
        });
        setSavedAccounts(saveCompetitionAccount(res.user.fullName));
        onAuthenticated(res.user);
      } else {
        const res = await competitionsApi.setupAdmin({
          fullName,
          phone,
          password,
          confirmPassword,
        });
        setSavedAccounts(saveCompetitionAccount(res.user.fullName));
        onAuthenticated(res.user);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر إتمام العملية، يرجى المحاولة مرة أخرى.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="w-full max-w-md mx-auto bg-white dark:bg-slate-900 border border-amber-200/80 dark:border-slate-800 rounded-2xl shadow-lg p-4 sm:p-6 space-y-4 sm:space-y-5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-base sm:text-lg font-bold text-[#0E2A47] dark:text-slate-100 leading-snug">
            {heading ||
              (mode === 'login'
                ? 'تسجيل دخول المسابقات'
                : mode === 'register'
                ? 'إنشاء حساب مشارك جديد'
                : 'تفعيل حساب الأدمن الرئيسي (للمرة الأولى)')}
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">
            {mode === 'login'
              ? 'أدخل الاسم الثلاثي (أو اسم الأدمن) وكلمة المرور للوصول إلى المسابقات وحسابك'
              : mode === 'register'
              ? 'سجّل الاسم الثلاثي ورقم التليفون وكلمة المرور وسيتم حفظ حسابك لتسهيل الدخول لاحقاً'
              : 'إعداد حساب الأدمن الرئيسي (جرجس سمير) — يُعفى حساب الأدمن من شرط الاسم الثلاثي'}
          </p>
        </div>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق"
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        )}
      </div>

      <div
        role="tablist"
        aria-label="خيارات حساب المسابقات"
        className={`grid ${canShowAdminSetup ? 'grid-cols-3' : 'grid-cols-2'} gap-1 p-1 bg-[#FCF9F2] dark:bg-slate-950 border border-amber-200/80 dark:border-slate-800 rounded-xl`}
      >
        <button
          type="button"
          role="tab"
          aria-selected={mode === 'login'}
          onClick={() => switchMode('login')}
          className={`inline-flex items-center justify-center gap-1.5 py-2 px-2 text-xs font-bold rounded-lg transition-all cursor-pointer whitespace-nowrap ${
            mode === 'login'
              ? 'bg-gradient-to-l from-[#0E2A47] to-[#1E3A8A] text-white shadow-sm'
              : 'text-slate-600 dark:text-slate-300 hover:text-[#0E2A47] dark:hover:text-white'
          }`}
        >
          <LogIn className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span>دخول</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={mode === 'register'}
          onClick={() => switchMode('register')}
          className={`inline-flex items-center justify-center gap-1.5 py-2 px-2 text-xs font-bold rounded-lg transition-all cursor-pointer whitespace-nowrap ${
            mode === 'register'
              ? 'bg-gradient-to-l from-[#0E2A47] to-[#1E3A8A] text-white shadow-sm'
              : 'text-slate-600 dark:text-slate-300 hover:text-[#0E2A47] dark:hover:text-white'
          }`}
        >
          <UserPlus className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span>حساب جديد</span>
        </button>

        {canShowAdminSetup && (
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'setup_admin'}
            onClick={() => switchMode('setup_admin')}
            className={`inline-flex items-center justify-center gap-1 py-2 px-1.5 text-[11px] font-bold rounded-lg transition-all cursor-pointer whitespace-nowrap ${
              mode === 'setup_admin'
                ? 'bg-gradient-to-l from-[#C99B3B] to-[#B68627] text-[#0E2A47] shadow-sm'
                : 'text-slate-600 dark:text-slate-300 hover:text-[#0E2A47] dark:hover:text-white'
            }`}
          >
            <ShieldCheck className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>تفعيل الأدمن</span>
          </button>
        )}
      </div>

      {/* Saved accounts quick-select on this device (names only, never passwords) */}
      {mode === 'login' && savedAccounts.length > 0 && (
        <div
          data-testid="saved-accounts-box"
          className="rounded-xl bg-[#FCF9F2] dark:bg-slate-950 border border-amber-200/70 dark:border-slate-800 p-3 space-y-2"
        >
          <div className="text-[11px] font-bold text-[#8B6514] dark:text-[#F2D17B]">
            حسابات محفوظة على هذا الجهاز (اضغط لاختيار حسابك):
          </div>
          <div className="flex flex-wrap gap-1.5">
            {savedAccounts.map((acc) => {
              const selected = fullName.trim() === acc.fullName.trim();
              return (
                <div
                  key={acc.fullName}
                  className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-xs font-bold transition-colors ${
                    selected
                      ? 'bg-[#0E2A47] text-white border-[#0E2A47]'
                      : 'bg-white dark:bg-slate-900 text-[#0E2A47] dark:text-slate-100 border-amber-200 dark:border-slate-700 hover:border-[#C99B3B]'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => handleSelectSavedAccount(acc.fullName)}
                    data-testid={`saved-account-chip-${acc.fullName}`}
                    className="inline-flex items-center gap-1 cursor-pointer max-w-[190px] truncate"
                  >
                    <User className="w-3 h-3 shrink-0" aria-hidden="true" />
                    <span className="truncate">{acc.fullName}</span>
                  </button>
                  <button
                    type="button"
                    onClick={(e) => handleRemoveSavedAccount(acc.fullName, e)}
                    aria-label={`إزالة ${acc.fullName} من الحسابات المحفوظة`}
                    title="إزالة من الجهاز"
                    className="p-0.5 opacity-70 hover:opacity-100 cursor-pointer shrink-0"
                  >
                    <X className="w-3 h-3" aria-hidden="true" />
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}

      <form onSubmit={handleSubmit} method="post" autoComplete="on" className="space-y-3.5" noValidate>
        <div>
          <label htmlFor="comp-auth-name" className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
            {mode === 'setup_admin' ? (
              <>
                اسم الأدمن <span className="font-normal text-slate-400">(يُعفى من شرط الاسم الثلاثي)</span>
              </>
            ) : mode === 'login' ? (
              'الاسم الثلاثي أو اسم الأدمن'
            ) : (
              'الاسم الثلاثي'
            )}
          </label>
          <div className="relative">
            <User className="w-4 h-4 text-slate-400 absolute top-1/2 -translate-y-1/2 start-3.5 pointer-events-none" aria-hidden="true" />
            <input
              id="comp-auth-name"
              name="username"
              data-testid="comp-auth-name-input"
              type="text"
              autoComplete={mode === 'login' ? 'username' : 'name'}
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder={mode === 'setup_admin' ? 'جرجس سمير' : 'مثال: مينا عادل فوزي'}
              required
              className="w-full ps-10 pe-3.5 py-2.5 text-sm bg-[#FCF9F2]/60 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#1E3A8A]"
            />
          </div>
        </div>

        {(mode === 'register' || mode === 'setup_admin') && (
          <div>
            <label htmlFor="comp-auth-phone" className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
              رقم التليفون
            </label>
            <div className="relative">
              <Phone className="w-4 h-4 text-slate-400 absolute top-1/2 -translate-y-1/2 start-3.5 pointer-events-none" aria-hidden="true" />
              <input
                id="comp-auth-phone"
                name="tel"
                data-testid="comp-auth-phone-input"
                type="tel"
                dir="ltr"
                autoComplete="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="01XXXXXXXXX / +2499XXXXXXXX"
                required
                className="w-full ps-10 pe-3.5 py-2.5 text-sm text-left font-mono bg-[#FCF9F2]/60 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#1E3A8A]"
              />
            </div>
          </div>
        )}

        {mode === 'register' && (
          <div>
            <label htmlFor="comp-auth-email" className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
              البريد الإلكتروني <span className="font-normal text-slate-400">(اختياري)</span>
            </label>
            <div className="relative">
              <Mail className="w-4 h-4 text-slate-400 absolute top-1/2 -translate-y-1/2 start-3.5 pointer-events-none" aria-hidden="true" />
              <input
                id="comp-auth-email"
                name="email"
                type="email"
                dir="ltr"
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="name@example.com"
                className="w-full ps-10 pe-3.5 py-2.5 text-sm text-left bg-[#FCF9F2]/60 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#1E3A8A]"
              />
            </div>
          </div>
        )}

        <div>
          <label htmlFor="comp-auth-pw" className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
            كلمة المرور
          </label>
          <div className="relative">
            <Lock className="w-4 h-4 text-slate-400 absolute top-1/2 -translate-y-1/2 start-3.5 pointer-events-none" aria-hidden="true" />
            <input
              ref={passwordInputRef}
              id="comp-auth-pw"
              name="password"
              data-testid="comp-auth-password-input"
              type={showPw ? 'text' : 'password'}
              autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={
                mode === 'login'
                  ? 'أدخل كلمة المرور'
                  : mode === 'setup_admin'
                  ? '8 أحرف على الأقل'
                  : '6 أحرف على الأقل'
              }
              required
              className="w-full ps-10 pe-10 py-2.5 text-sm bg-[#FCF9F2]/60 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#1E3A8A]"
            />
            <button
              type="button"
              onClick={() => setShowPw((v) => !v)}
              aria-label={showPw ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'}
              className="absolute top-1/2 -translate-y-1/2 end-3 p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
            >
              {showPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            </button>
          </div>
        </div>

        {(mode === 'register' || mode === 'setup_admin') && (
          <div>
            <label htmlFor="comp-auth-confirm" className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
              تأكيد كلمة المرور
            </label>
            <div className="relative">
              <Lock className="w-4 h-4 text-slate-400 absolute top-1/2 -translate-y-1/2 start-3.5 pointer-events-none" aria-hidden="true" />
              <input
                id="comp-auth-confirm"
                name="confirm-password"
                type={showPw ? 'text' : 'password'}
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="أعد كتابة كلمة المرور"
                required
                className="w-full ps-10 pe-3.5 py-2.5 text-sm bg-[#FCF9F2]/60 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#1E3A8A]"
              />
            </div>
          </div>
        )}

        {error && (
          <div role="alert" className="p-3 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs font-bold text-red-700 dark:text-red-300 flex items-start gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
            <span>{error}</span>
          </div>
        )}

        <button
          type="submit"
          disabled={submitting}
          className={`w-full py-3 px-4 rounded-xl text-sm font-bold shadow-md transition-all cursor-pointer disabled:opacity-60 ${
            mode === 'register' || mode === 'setup_admin'
              ? 'bg-gradient-to-l from-[#C99B3B] to-[#B68627] text-[#0E2A47] hover:brightness-105'
              : 'bg-gradient-to-l from-[#0E2A47] to-[#1E3A8A] text-white hover:brightness-110'
          }`}
        >
          {submitting
            ? 'جاري التنفيذ...'
            : mode === 'login'
            ? 'تسجيل الدخول'
            : mode === 'register'
            ? 'إنشاء الحساب والبدء'
            : 'تفعيل حساب الأدمن الرئيسي'}
        </button>

        {mode === 'register' && (
          <p className="text-[11px] text-center text-slate-500 dark:text-slate-400">
            بعد التسجيل سيُحفظ حسابك تلقائياً لتسهيل دخولك في المرات القادمة
          </p>
        )}
      </form>
    </div>
  );
};
