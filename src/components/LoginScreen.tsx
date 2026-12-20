import React, { useState } from 'react';
import {
  CheckCircle2,
  Eye,
  EyeOff,
  Lock,
  LogIn,
  Moon,
  Sun,
  Trophy,
  User,
  UserPlus,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { FAMILY_BRAND_NAME, FAMILY_LOGO_PATH, FAMILY_SHORT_NAME } from '../data/seedData';
import type { Gender } from '../types/app';
import { competitionsApi } from '../utils/competitionsApi';
import {
  validateCountryPhone,
  type PhoneCountryCode,
} from '../utils/competitionsShared';
import { CountryPhoneInput } from './common/CountryPhoneInput';
import { CompetitionsGateModal } from './competitions/CompetitionsGate';

type AuthMode = 'login' | 'register';

interface LoginScreenProps {
  onOpenCompetitions?: () => void;
}

export const LoginScreen: React.FC<LoginScreenProps> = ({ onOpenCompetitions }) => {
  const { login, registerServant, theme, toggleTheme } = useApp();

  const [mode, setMode] = useState<AuthMode>('login');

  // Login form state
  const [loginName, setLoginName] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [showLoginPassword, setShowLoginPassword] = useState(false);
  const [loginError, setLoginError] = useState('');
  const [loginSubmitting, setLoginSubmitting] = useState(false);

  // Servant registration form state
  const [regName, setRegName] = useState('');
  const [regPhoneCountry, setRegPhoneCountry] = useState<PhoneCountryCode>('EG');
  const [regPhone, setRegPhone] = useState('');
  const [regWhatsappSame, setRegWhatsappSame] = useState(false);
  const [regWhatsappCountry, setRegWhatsappCountry] = useState<PhoneCountryCode>('EG');
  const [regWhatsappDigits, setRegWhatsappDigits] = useState('');
  const [regGender, setRegGender] = useState<Gender>('male');
  const [regPassword, setRegPassword] = useState('');
  const [showRegPassword, setShowRegPassword] = useState(false);
  const [regError, setRegError] = useState('');
  const [registeredSuccessName, setRegisteredSuccessName] = useState<string | null>(null);
  const [compGateOpen, setCompGateOpen] = useState(false);
  const [checkingCompGate, setCheckingCompGate] = useState(false);

  const handleOpenCompetitionsClick = async () => {
    if (!onOpenCompetitions || checkingCompGate) return;
    setCheckingCompGate(true);
    try {
      await competitionsApi.lockGate().catch(() => {});
    } finally {
      setCheckingCompGate(false);
      setCompGateOpen(true);
    }
  };

  const switchMode = (next: AuthMode) => {
    setMode(next);
    setLoginError('');
    setRegError('');
    if (next === 'login') {
      setRegisteredSuccessName(null);
    }
  };

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loginSubmitting) return;
    setLoginSubmitting(true);
    try {
      const res = await login(loginName, loginPassword);
      if (!res.ok) {
        setLoginError(res.error);
      } else {
        setLoginError('');
      }
    } finally {
      setLoginSubmitting(false);
    }
  };

  const handleRegisterSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const phoneCheck = validateCountryPhone(regPhoneCountry, regPhone, 'رقم التليفون');
    if (!phoneCheck.ok) {
      setRegError(phoneCheck.error);
      return;
    }
    const waCheck = regWhatsappSame
      ? phoneCheck
      : validateCountryPhone(regWhatsappCountry, regWhatsappDigits, 'رقم الواتساب');
    if (!waCheck.ok) {
      setRegError(waCheck.error);
      return;
    }
    const res = registerServant({
      fullName: regName,
      phone: phoneCheck.fullNumber,
      gender: regGender,
      password: regPassword,
    });
    if (!res.ok) {
      setRegError(res.error);
      return;
    }
    const savedName = regName.trim();
    setRegError('');
    setRegisteredSuccessName(savedName);
    setRegName('');
    setRegPhone('');
    setRegWhatsappDigits('');
    setRegWhatsappSame(false);
    setRegPassword('');
    setRegGender('male');
  };

  const handleGoToLogin = () => {
    if (registeredSuccessName) {
      setLoginName(registeredSuccessName);
    }
    setLoginPassword('');
    setLoginError('');
    setRegisteredSuccessName(null);
    setMode('login');
  };

  return (
    <div className="min-h-[100dvh] pb-[env(safe-area-inset-bottom)] bg-[#FCF9F2] dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col">
      {/* Top Bar */}
      <header className="px-5 sm:px-6 py-3 bg-white dark:bg-slate-900 border-b border-amber-200/70 dark:border-slate-800 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          <img
            src={FAMILY_LOGO_PATH}
            alt={FAMILY_SHORT_NAME}
            referrerPolicy="no-referrer"
            className="w-10 h-10 rounded-full object-cover border-2 border-[#C99B3B] bg-white shrink-0"
          />
          <span className="font-bold text-sm sm:text-base text-[#0E2A47] dark:text-amber-100 truncate">
            {FAMILY_BRAND_NAME}
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {onOpenCompetitions && (
            <button
              type="button"
              onClick={handleOpenCompetitionsClick}
              disabled={checkingCompGate}
              data-testid="login-header-competitions-btn"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-gradient-to-l from-[#C99B3B] to-[#D9AE4E] hover:brightness-105 text-[#0E2A47] text-xs font-bold shadow-sm transition-all cursor-pointer whitespace-nowrap disabled:opacity-70"
            >
              <Trophy className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>المسابقات</span>
            </button>
          )}
          <button
            type="button"
            onClick={toggleTheme}
            aria-label={theme === 'light' ? 'الوضع الليلي' : 'الوضع النهاري'}
            className="inline-flex items-center justify-center p-2 rounded-lg border border-amber-200 dark:border-slate-700 text-[#0E2A47] dark:text-amber-200 hover:bg-amber-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            {theme === 'light' ? (
              <Moon className="w-4 h-4" aria-hidden="true" />
            ) : (
              <Sun className="w-4 h-4" aria-hidden="true" />
            )}
          </button>
        </div>
      </header>

      {/* Unified Split-Screen Layout (side-by-side on md+, stacked neatly on small phones) */}
      <main className="flex-1 grid grid-cols-1 md:grid-cols-12">
        {/* Right Brand Panel — ONLY Family Logo & Title, Centered Cleanly */}
        <section className="md:col-span-5 relative overflow-hidden bg-gradient-to-br from-[#0E2A47] via-[#153963] to-[#1E3A8A] text-white p-8 sm:p-10 lg:p-12 flex flex-col items-center justify-center text-center">
          <div className="relative z-10 flex flex-col items-center justify-center space-y-6 max-w-sm">
            <div className="p-2 rounded-full bg-gradient-to-tr from-[#C99B3B] via-[#F2D17B] to-[#C99B3B] shadow-2xl">
              <img
                src={FAMILY_LOGO_PATH}
                alt={FAMILY_BRAND_NAME}
                referrerPolicy="no-referrer"
                className="w-36 h-36 sm:w-44 sm:h-44 rounded-full object-cover bg-white"
              />
            </div>

            <h1 className="text-2xl sm:text-3xl font-bold leading-snug text-balance text-white">
              {FAMILY_BRAND_NAME}
            </h1>
          </div>
        </section>

        {/* Left Form Card Side */}
        <section className="md:col-span-7 flex items-center justify-center p-5 sm:p-8 lg:p-14">
          <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-amber-200/80 dark:border-slate-800 rounded-2xl shadow-lg shadow-slate-900/5 p-6 sm:p-8 space-y-6">
            {/* Mode Switch Buttons */}
            <div
              role="tablist"
              aria-label="وضع الدخول أو التسجيل"
              className="grid grid-cols-2 gap-1.5 p-1.5 bg-[#FCF9F2] dark:bg-slate-950 border border-amber-200/80 dark:border-slate-800 rounded-xl"
            >
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'login'}
                onClick={() => switchMode('login')}
                className={`inline-flex items-center justify-center gap-2 py-2.5 px-3 text-sm font-bold rounded-lg transition-all cursor-pointer ${
                  mode === 'login'
                    ? 'bg-gradient-to-l from-[#0E2A47] to-[#1E3A8A] text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-300 hover:text-[#0E2A47] dark:hover:text-white'
                }`}
              >
                <LogIn className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>تسجيل دخول</span>
              </button>

              <button
                type="button"
                role="tab"
                aria-selected={mode === 'register'}
                onClick={() => switchMode('register')}
                className={`inline-flex items-center justify-center gap-2 py-2.5 px-3 text-sm font-bold rounded-lg transition-all cursor-pointer ${
                  mode === 'register'
                    ? 'bg-gradient-to-l from-[#0E2A47] to-[#1E3A8A] text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-300 hover:text-[#0E2A47] dark:hover:text-white'
                }`}
              >
                <UserPlus className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>تسجيل عضوية</span>
              </button>
            </div>

            {/* LOGIN FORM */}
            {mode === 'login' && (
              <div className="space-y-5">
                <div>
                  <h2 className="text-xl font-bold text-[#0E2A47] dark:text-slate-100">
                    تسجيل دخول الخدام والمسؤولين
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                    أدخل الاسم الثلاثي وكلمة المرور للوصول إلى حسابك
                  </p>
                </div>

                <form onSubmit={handleLoginSubmit} noValidate className="space-y-4">
                  <div>
                    <label
                      htmlFor="login-fullname"
                      className="block text-sm font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
                    >
                      الاسم الثلاثي
                    </label>
                    <div className="relative">
                      <User
                        className="w-4 h-4 text-slate-400 absolute top-1/2 -translate-y-1/2 start-3.5 pointer-events-none"
                        aria-hidden="true"
                      />
                      <input
                        id="login-fullname"
                        type="text"
                        value={loginName}
                        onChange={(e) => {
                          setLoginName(e.target.value);
                          if (loginError) setLoginError('');
                        }}
                        placeholder="أدخل الاسم الثلاثي"
                        className="w-full ps-10 pe-3.5 py-2.5 text-sm bg-[#FCF9F2]/60 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#1E3A8A] focus:border-[#1E3A8A]"
                      />
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor="login-password"
                      className="block text-sm font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
                    >
                      كلمة المرور
                    </label>
                    <div className="relative">
                      <Lock
                        className="w-4 h-4 text-slate-400 absolute top-1/2 -translate-y-1/2 start-3.5 pointer-events-none"
                        aria-hidden="true"
                      />
                      <input
                        id="login-password"
                        type={showLoginPassword ? 'text' : 'password'}
                        value={loginPassword}
                        onChange={(e) => {
                          setLoginPassword(e.target.value);
                          if (loginError) setLoginError('');
                        }}
                        placeholder="أدخل كلمة المرور"
                        className="w-full ps-10 pe-10 py-2.5 text-sm bg-[#FCF9F2]/60 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#1E3A8A] focus:border-[#1E3A8A]"
                      />
                      <button
                        type="button"
                        onClick={() => setShowLoginPassword((s) => !s)}
                        aria-label={showLoginPassword ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'}
                        className="absolute top-1/2 -translate-y-1/2 end-3 p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                      >
                        {showLoginPassword ? (
                          <EyeOff className="w-4 h-4" aria-hidden="true" />
                        ) : (
                          <Eye className="w-4 h-4" aria-hidden="true" />
                        )}
                      </button>
                    </div>
                  </div>

                  {loginError && (
                    <p
                      role="alert"
                      className="px-3.5 py-2.5 text-xs font-semibold text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 rounded-xl"
                    >
                      {loginError}
                    </p>
                  )}

                  <button
                    type="submit"
                    disabled={loginSubmitting}
                    className="w-full py-3 px-4 bg-gradient-to-l from-[#0E2A47] to-[#1E3A8A] hover:brightness-110 text-white text-sm font-bold rounded-xl shadow-md shadow-indigo-900/15 transition-all cursor-pointer disabled:opacity-60"
                  >
                    {loginSubmitting ? 'جاري التحقق من البيانات...' : 'تسجيل دخول'}
                  </button>
                </form>
              </div>
            )}

            {/* REGISTRATION FORM OR PENDING APPROVAL CONFIRMATION */}
            {mode === 'register' &&
              (registeredSuccessName ? (
                <div
                  role="status"
                  className="py-6 px-4 text-center space-y-5 bg-amber-50/90 dark:bg-amber-950/30 border border-amber-300 dark:border-amber-800 rounded-2xl"
                >
                  <div className="mx-auto w-14 h-14 rounded-full bg-emerald-600 text-white flex items-center justify-center shadow-md">
                    <CheckCircle2 className="w-8 h-8" aria-hidden="true" />
                  </div>
                  <div className="space-y-1.5">
                    <h2 className="text-xl font-bold text-[#0E2A47] dark:text-amber-200">
                      تم إرسال طلب التسجيل بنجاح
                    </h2>
                    <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                      تم إرسال طلب تسجيلك باسم{' '}
                      <strong className="font-bold">{registeredSuccessName}</strong> إلى مسؤولي
                      الأسرة للمراجعة والاعتماد. بمجرد قبول تسجيلك ستتمكن من تسجيل الدخول بالاسم
                      الثلاثي وكلمة المرور وتفعيل صلاحياتك.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleGoToLogin}
                    className="w-full py-3 px-4 bg-gradient-to-l from-[#0E2A47] to-[#1E3A8A] hover:brightness-110 text-white text-sm font-bold rounded-xl shadow-md transition-all cursor-pointer"
                  >
                    الانتقال إلى صفحة تسجيل الدخول
                  </button>
                </div>
              ) : (
                <div className="space-y-5">
                  <div>
                    <h2 className="text-xl font-bold text-[#0E2A47] dark:text-slate-100">
                      تسجيل عضوية خادم جديد
                    </h2>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                      سجّل بياناتك كخادم في الأسرة للانضمام إلى المنصة
                    </p>
                  </div>

                  <form onSubmit={handleRegisterSubmit} noValidate className="space-y-4">
                    <div>
                      <label
                        htmlFor="reg-fullname"
                        className="block text-sm font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
                      >
                        الاسم الثلاثي
                      </label>
                      <div className="relative">
                        <User
                          className="w-4 h-4 text-slate-400 absolute top-1/2 -translate-y-1/2 start-3.5 pointer-events-none"
                          aria-hidden="true"
                        />
                        <input
                          id="reg-fullname"
                          type="text"
                          value={regName}
                          onChange={(e) => {
                            setRegName(e.target.value);
                            if (regError) setRegError('');
                          }}
                          placeholder="أدخل الاسم الثلاثي كاملاً"
                          className="w-full ps-10 pe-3.5 py-2.5 text-sm bg-[#FCF9F2]/60 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#1E3A8A] focus:border-[#1E3A8A]"
                        />
                      </div>
                    </div>

                    <div className="space-y-3.5">
                      <CountryPhoneInput
                        id="reg-phone"
                        label="رقم التليفون"
                        fieldLabel="رقم التليفون"
                        country={regPhoneCountry}
                        digits={regPhone}
                        onCountryChange={(nextCountry) => {
                          setRegPhoneCountry(nextCountry);
                          if (regWhatsappSame) {
                            setRegWhatsappCountry(nextCountry);
                          }
                          if (regError) setRegError('');
                        }}
                        onDigitsChange={(nextDigits) => {
                          setRegPhone(nextDigits);
                          if (regWhatsappSame) {
                            setRegWhatsappDigits(nextDigits);
                          }
                          if (regError) setRegError('');
                        }}
                        testIdPrefix="login-reg-phone"
                      />

                      <div className="space-y-2">
                        <label className="inline-flex items-center gap-2 text-xs font-bold text-[#0E2A47] dark:text-[#F2D17B] cursor-pointer select-none">
                          <input
                            type="checkbox"
                            data-testid="login-reg-whatsapp-same-checkbox"
                            checked={regWhatsappSame}
                            onChange={(e) => {
                              const checked = e.target.checked;
                              setRegWhatsappSame(checked);
                              if (checked) {
                                setRegWhatsappCountry(regPhoneCountry);
                                setRegWhatsappDigits(regPhone);
                              }
                              if (regError) setRegError('');
                            }}
                            className="w-4 h-4 rounded border-amber-300 accent-[#0E2A47] cursor-pointer"
                          />
                          <span>الرقم عليه واتساب</span>
                        </label>

                        <CountryPhoneInput
                          id="reg-whatsapp"
                          label="رقم الواتساب"
                          fieldLabel="رقم الواتساب"
                          country={regWhatsappSame ? regPhoneCountry : regWhatsappCountry}
                          digits={regWhatsappSame ? regPhone : regWhatsappDigits}
                          disabled={regWhatsappSame}
                          onCountryChange={(nextCountry) => {
                            setRegWhatsappCountry(nextCountry);
                            if (regError) setRegError('');
                          }}
                          onDigitsChange={(nextDigits) => {
                            setRegWhatsappDigits(nextDigits);
                            if (regError) setRegError('');
                          }}
                          testIdPrefix="login-reg-whatsapp"
                        />
                      </div>
                    </div>

                    <div>
                      <span className="block text-sm font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                        النوع
                      </span>
                      <div className="grid grid-cols-2 gap-2.5">
                        <button
                          type="button"
                          aria-pressed={regGender === 'male'}
                          onClick={() => setRegGender('male')}
                          className={`py-2.5 px-3 text-sm font-bold rounded-xl border transition-all cursor-pointer ${
                            regGender === 'male'
                              ? 'bg-[#0E2A47] text-white border-[#0E2A47] shadow-xs'
                              : 'bg-[#FCF9F2]/60 dark:bg-slate-950 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700 hover:border-[#1E3A8A]'
                          }`}
                        >
                          ذكر
                        </button>
                        <button
                          type="button"
                          aria-pressed={regGender === 'female'}
                          onClick={() => setRegGender('female')}
                          className={`py-2.5 px-3 text-sm font-bold rounded-xl border transition-all cursor-pointer ${
                            regGender === 'female'
                              ? 'bg-[#0E2A47] text-white border-[#0E2A47] shadow-xs'
                              : 'bg-[#FCF9F2]/60 dark:bg-slate-950 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700 hover:border-[#1E3A8A]'
                          }`}
                        >
                          أنثى
                        </button>
                      </div>
                    </div>

                    <div>
                      <label
                        htmlFor="reg-password"
                        className="block text-sm font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
                      >
                        كلمة المرور
                      </label>
                      <div className="relative">
                        <Lock
                          className="w-4 h-4 text-slate-400 absolute top-1/2 -translate-y-1/2 start-3.5 pointer-events-none"
                          aria-hidden="true"
                        />
                        <input
                          id="reg-password"
                          type={showRegPassword ? 'text' : 'password'}
                          value={regPassword}
                          onChange={(e) => {
                            setRegPassword(e.target.value);
                            if (regError) setRegError('');
                          }}
                          placeholder="اختر كلمة مرور لحسابك"
                          className="w-full ps-10 pe-10 py-2.5 text-sm bg-[#FCF9F2]/60 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#1E3A8A] focus:border-[#1E3A8A]"
                        />
                        <button
                          type="button"
                          onClick={() => setShowRegPassword((s) => !s)}
                          aria-label={showRegPassword ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'}
                          className="absolute top-1/2 -translate-y-1/2 end-3 p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                        >
                          {showRegPassword ? (
                            <EyeOff className="w-4 h-4" aria-hidden="true" />
                          ) : (
                            <Eye className="w-4 h-4" aria-hidden="true" />
                          )}
                        </button>
                      </div>
                    </div>

                    {regError && (
                      <p
                        role="alert"
                        className="px-3.5 py-2.5 text-xs font-semibold text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 rounded-xl"
                      >
                        {regError}
                      </p>
                    )}

                    <button
                      type="submit"
                      className="w-full py-3 px-4 bg-gradient-to-l from-[#C99B3B] to-[#B68627] hover:brightness-105 text-[#0E2A47] text-sm font-bold rounded-xl shadow-md transition-all cursor-pointer"
                    >
                      إنشاء حساب خادم
                    </button>
                  </form>
                </div>
              ))}

          </div>
        </section>
      </main>

      {onOpenCompetitions && (
        <CompetitionsGateModal
          open={compGateOpen}
          onClose={() => setCompGateOpen(false)}
          onUnlocked={() => {
            setCompGateOpen(false);
            onOpenCompetitions();
          }}
        />
      )}
    </div>
  );
};
