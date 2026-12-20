import React, { Suspense, lazy, useCallback, useEffect, useState } from 'react';
import {
  ArrowRight,
  Lock,
  LogIn,
  LogOut,
  Moon,
  ShieldCheck,
  Sun,
  Trophy,
  User,
} from 'lucide-react';
import { FAMILY_SHORT_NAME } from '../../data/seedData';
import type { CompetitionUserPublic } from '../../types/competitions';
import {
  competitionsApi,
  CompetitionsApiError,
  type CompetitionMetaResponse,
} from '../../utils/competitionsApi';
import { useCompetitionsSync } from '../../hooks/useCompetitionsSync';
import { CompetitionsAccountView } from './CompetitionsAccountView';
import { CompetitionsAuthCard } from './CompetitionsAuthCard';
import { CompetitionsGateCard } from './CompetitionsGate';
import { CompetitionsHubView } from './CompetitionsHubView';
import { CompetitionPlayView } from './CompetitionPlayView';
import { SupportWidget } from './SupportWidget';

const CompetitionsAdminView = lazy(() =>
  import('./admin/CompetitionsAdminView').then((m) => ({
    default: m.CompetitionsAdminView,
  }))
);

// Resolve logo path cleanly on both GitHub Pages (/St.Augustinos/) and nested Express routes (/competitions/:slug).
function resolveCompetitionsLogoPath(): string {
  if (typeof window !== 'undefined' && /^\/competitions(\/|$)/.test(window.location.pathname)) {
    return '/assets/aistudio/IMG_20261128_195447_1e944f14.png';
  }
  const base = (import.meta.env?.BASE_URL || './').replace(/\/?$/, '/');
  return `${base}assets/aistudio/IMG_20261128_195447_1e944f14.png`;
}

interface CompetitionsPortalProps {
  pathname: string;
  isolatedMode?: boolean;
  onNavigate: (to: string) => void;
  onBackHome: () => void;
  theme: 'light' | 'dark';
  toggleTheme: () => void;
}

type CompRoute =
  | { view: 'hub' }
  | { view: 'account' }
  | { view: 'admin' }
  | { view: 'play'; slug: string };

function parseCompetitionsRoute(pathname: string): CompRoute {
  const clean = pathname.replace(/\/+$/, '') || '/competitions';
  if (clean === '/competitions') return { view: 'hub' };
  const sub = clean.slice('/competitions/'.length);
  if (!sub) return { view: 'hub' };
  if (sub === 'account') return { view: 'account' };
  if (sub === 'admin') return { view: 'admin' };
  return { view: 'play', slug: decodeURIComponent(sub) };
}

export const CompetitionsPortal: React.FC<CompetitionsPortalProps> = ({
  pathname,
  isolatedMode = false,
  onNavigate,
  onBackHome,
  theme,
  toggleTheme,
}) => {
  const route = parseCompetitionsRoute(pathname);
  const [user, setUser] = useState<CompetitionUserPublic | null>(null);
  const [meta, setMeta] = useState<CompetitionMetaResponse>({
    ok: true,
    adminConfigured: true,
    envAdminActive: false,
    supportWhatsAppNumber: '',
    supportWelcomeText: '',
  });
  const requiresGate = !isolatedMode && route.view !== 'play';
  const [gateState, setGateState] = useState<'checking' | 'locked' | 'unlocked'>(() =>
    requiresGate ? 'checking' : 'unlocked'
  );
  const [bootLoading, setBootLoading] = useState(true);
  const [browseAsGuest, setBrowseAsGuest] = useState(false);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authInitialMode, setAuthInitialMode] = useState<'login' | 'register' | 'setup_admin'>(
    'login'
  );
  const [refreshTick, setRefreshTick] = useState(0);

  const loadBootstrap = useCallback(async () => {
    setBootLoading(true);
    try {
      const [metaRes, meRes] = await Promise.all([
        competitionsApi.getMeta(),
        competitionsApi.me().catch((err) => {
          if (requiresGate && err instanceof CompetitionsApiError && err.gateLocked) {
            throw err;
          }
          return { ok: true as const, user: null };
        }),
      ]);
      setMeta(metaRes);
      setUser(meRes.user);
      setGateState('unlocked');
    } catch (err) {
      if (requiresGate && err instanceof CompetitionsApiError && (err.gateLocked || err.status === 401)) {
        setUser(null);
        setGateState('locked');
      }
    } finally {
      setBootLoading(false);
    }
  }, [requiresGate]);

  useEffect(() => {
    let active = true;
    (async () => {
      // Isolated participant links (#competition, #competition/<slug>) and direct play links
      // NEVER ask for the dashboard gate password — participants go straight to Login / Register.
      if (!requiresGate) {
        if (!active) return;
        setGateState('unlocked');
        await loadBootstrap();
        return;
      }
      try {
        const gateRes = await competitionsApi.getGateStatus();
        if (!active) return;
        if (!gateRes.unlocked) {
          setGateState('locked');
          setBootLoading(false);
          return;
        }
        setGateState('unlocked');
        await loadBootstrap();
      } catch {
        if (!active) return;
        setGateState('locked');
        setBootLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [loadBootstrap, requiresGate]);

  const handleLiveSyncUpdate = useCallback(() => {
    setRefreshTick((t) => t + 1);
    competitionsApi.getMeta().then(setMeta).catch(() => {});
  }, []);

  useCompetitionsSync(gateState === 'unlocked', handleLiveSyncUpdate);

  const handleGateUnlocked = useCallback(async () => {
    setGateState('unlocked');
    await loadBootstrap();
  }, [loadBootstrap]);

  const handleLockGate = useCallback(async () => {
    await competitionsApi.lockGate().catch(() => {});
    setUser(null);
    setAuthModalOpen(false);
    setGateState('locked');
    if (!isolatedMode) {
      onBackHome();
    }
  }, [isolatedMode, onBackHome]);

  const openAuthModal = useCallback((mode: 'login' | 'register' | 'setup_admin' = 'login') => {
    setAuthInitialMode(mode);
    setAuthModalOpen(true);
  }, []);

  const handleAuthenticated = useCallback(
    async (authedUser: CompetitionUserPublic) => {
      setUser(authedUser);
      setAuthModalOpen(false);
      setRefreshTick((t) => t + 1);
      if (authedUser.role === 'admin' && (route.view === 'hub' || route.view === 'account')) {
        onNavigate('/competitions/admin');
      }
      // Refresh meta so adminConfigured reflects first-run admin claim immediately
      competitionsApi
        .getMeta()
        .then(setMeta)
        .catch((err) => {
          if (err instanceof CompetitionsApiError && err.gateLocked) {
            setGateState('locked');
          }
        });
    },
    [onNavigate, route.view]
  );

  const handleLogout = useCallback(async () => {
    await competitionsApi.logout().catch(() => {});
    setUser(null);
    setRefreshTick((t) => t + 1);
    if (route.view === 'admin' || route.view === 'account') {
      onNavigate('/competitions');
    }
  }, [onNavigate, route.view]);

  if (gateState === 'checking') {
    return (
      <div className="min-h-[100dvh] bg-[#FCF9F2] dark:bg-slate-950 flex items-center justify-center p-6">
        <div
          role="status"
          className="bg-white dark:bg-slate-900 border border-amber-200/70 dark:border-slate-800 rounded-2xl p-8 text-center text-xs font-semibold text-slate-500 dark:text-slate-400"
        >
          جاري التحقق من صلاحية الدخول...
        </div>
      </div>
    );
  }

  if (gateState === 'locked') {
    return (
      <CompetitionsGateCard
        onUnlocked={handleGateUnlocked}
        onBackHome={isolatedMode ? undefined : onBackHome}
        isolatedMode={isolatedMode}
      />
    );
  }

  return (
    <div className="min-h-[100dvh] bg-[#FCF9F2] dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col">
      {/* Unified Competitions Header */}
      <header className="sticky top-0 z-30 bg-white/95 dark:bg-slate-900/95 backdrop-blur-sm border-b border-amber-200/80 dark:border-slate-800 shadow-xs">
        <div className="max-w-7xl mx-auto px-3.5 sm:px-6 py-2.5 flex items-center justify-between gap-2 sm:gap-4">
          {/* Brand + Back Home (Back Home hidden in isolated #competition mode) */}
          <div className="flex items-center gap-2 sm:gap-3 min-w-0">
            {!isolatedMode && (
              <button
                type="button"
                onClick={handleLockGate}
                title="العودة إلى الرئيسية"
                data-testid="competitions-back-home-btn"
                className="inline-flex items-center gap-1 px-2 sm:px-2.5 py-1.5 rounded-lg border border-amber-200 dark:border-slate-700 text-[#0E2A47] dark:text-slate-200 hover:bg-amber-50 dark:hover:bg-slate-800 text-xs font-bold transition-colors cursor-pointer shrink-0"
              >
                <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                <span className="hidden sm:inline">الرئيسية</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => onNavigate('/competitions')}
              className="flex items-center gap-2.5 min-w-0 cursor-pointer text-start"
            >
              <img
                src={resolveCompetitionsLogoPath()}
                alt={FAMILY_SHORT_NAME}
                referrerPolicy="no-referrer"
                className="w-9 h-9 rounded-full object-cover border-2 border-[#C99B3B] bg-white shrink-0"
              />
              <div className="min-w-0 hidden sm:block">
                <span className="flex items-center gap-1 font-bold text-sm text-[#0E2A47] dark:text-amber-100 whitespace-nowrap">
                  <Trophy className="w-3.5 h-3.5 text-[#C99B3B] shrink-0" aria-hidden="true" />
                  <span>مسابقات أغسطينوس</span>
                </span>
                <span className="block text-[11px] text-slate-500 dark:text-slate-400 truncate">
                  {FAMILY_SHORT_NAME}
                </span>
              </div>
            </button>
          </div>

          {/* Right Action Controls */}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            {!isolatedMode && (
              <button
                type="button"
                onClick={handleLockGate}
                title="قفل بوابة المسابقات"
                aria-label="قفل بوابة المسابقات"
                data-testid="competitions-lock-btn"
                className="inline-flex items-center gap-1 p-2 sm:px-2.5 sm:py-1.5 rounded-lg border border-amber-200 dark:border-slate-700 text-[#0E2A47] dark:text-amber-200 hover:bg-amber-50 dark:hover:bg-slate-800 text-xs font-bold transition-colors cursor-pointer"
              >
                <Lock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span className="hidden md:inline">قفل</span>
              </button>
            )}
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={theme === 'light' ? 'الوضع الليلي' : 'الوضع النهاري'}
              className="p-2 rounded-lg border border-amber-200 dark:border-slate-700 text-[#0E2A47] dark:text-amber-200 hover:bg-amber-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            >
              {theme === 'light' ? (
                <Moon className="w-4 h-4" aria-hidden="true" />
              ) : (
                <Sun className="w-4 h-4" aria-hidden="true" />
              )}
            </button>

            {user ? (
              <div className="flex items-center gap-1.5">
                {user.role === 'admin' && (
                  <button
                    type="button"
                    onClick={() => onNavigate('/competitions/admin')}
                    data-testid="competitions-nav-admin"
                    className={`inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer whitespace-nowrap ${
                      route.view === 'admin'
                        ? 'bg-[#C99B3B] text-[#0E2A47] shadow-xs'
                        : 'bg-amber-50 dark:bg-amber-950/40 text-[#0E2A47] dark:text-[#F2D17B] border border-amber-300/80 dark:border-amber-800 hover:bg-amber-100'
                    }`}
                  >
                    <ShieldCheck className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span className="hidden md:inline">لوحة التحكم</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => onNavigate('/competitions/account')}
                  data-testid="competitions-nav-account"
                  className={`inline-flex items-center gap-1.5 px-2 sm:px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer whitespace-nowrap shrink-0 ${
                    route.view === 'account'
                      ? 'bg-[#0E2A47] text-white'
                      : 'bg-slate-100 dark:bg-slate-800 text-[#0E2A47] dark:text-slate-100 hover:bg-slate-200 dark:hover:bg-slate-700'
                  }`}
                >
                  <User className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span className="max-w-[78px] sm:max-w-[140px] truncate">{user.fullName}</span>
                </button>
                <button
                  type="button"
                  onClick={handleLogout}
                  title="تسجيل الخروج"
                  aria-label="تسجيل الخروج"
                  className="p-2 rounded-lg text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 border border-transparent hover:border-red-200 dark:hover:border-red-900 cursor-pointer"
                >
                  <LogOut className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => openAuthModal('login')}
                data-testid="competitions-header-login-btn"
                className="inline-flex items-center gap-1.5 px-2.5 sm:px-4 py-1.5 rounded-lg bg-gradient-to-l from-[#0E2A47] to-[#1E3A8A] hover:brightness-110 text-white text-xs font-bold shadow-sm transition-all cursor-pointer whitespace-nowrap"
              >
                <LogIn className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span className="sm:hidden">دخول</span>
                <span className="hidden sm:inline">دخول / تسجيل</span>
              </button>
            )}
          </div>
        </div>

        {/* Clean sub-navigation bar */}
        <nav
          aria-label="تنقل المسابقات"
          className="border-t border-amber-100 dark:border-slate-800/80 bg-[#FCF9F2]/70 dark:bg-slate-950/50"
        >
          <div className="max-w-7xl mx-auto px-3.5 sm:px-6 flex items-center gap-1 overflow-x-auto no-scrollbar py-1.5">
            <button
              type="button"
              onClick={() => onNavigate('/competitions')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap transition-colors cursor-pointer ${
                route.view === 'hub' || route.view === 'play'
                  ? 'bg-[#0E2A47] text-white'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-amber-100/70 dark:hover:bg-slate-800'
              }`}
            >
              جميع المسابقات
            </button>
            <button
              type="button"
              onClick={() => onNavigate('/competitions/account')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap transition-colors cursor-pointer ${
                route.view === 'account'
                  ? 'bg-[#0E2A47] text-white'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-amber-100/70 dark:hover:bg-slate-800'
              }`}
            >
              حسابي ونتائجي
            </button>
            {user?.role === 'admin' && (
              <button
                type="button"
                onClick={() => onNavigate('/competitions/admin')}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap transition-colors cursor-pointer ${
                  route.view === 'admin'
                    ? 'bg-[#C99B3B] text-[#0E2A47]'
                    : 'text-[#8B6514] dark:text-[#F2D17B] hover:bg-amber-100/70 dark:hover:bg-slate-800'
                }`}
              >
                لوحة تحكم المسؤول
              </button>
            )}
          </div>
        </nav>
      </header>

      {/* Main View Content */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-3.5 sm:px-6 pt-5 pb-[calc(5.5rem+env(safe-area-inset-bottom))] sm:pt-7 sm:pb-24">
        {bootLoading ? (
          <div className="bg-white dark:bg-slate-900 border border-amber-200/70 dark:border-slate-800 rounded-2xl p-10 text-center text-sm font-semibold text-slate-500 dark:text-slate-400">
            جاري تحميل نظام المسابقات...
          </div>
        ) : route.view === 'hub' ? (
          isolatedMode && !user && !browseAsGuest ? (
            <div className="max-w-lg mx-auto space-y-5 py-2 sm:py-6" data-testid="isolated-auth-entry">
              <div className="text-center space-y-2">
                <h1 className="text-2xl sm:text-3xl font-bold text-[#0E2A47] dark:text-amber-100">
                  مسابقات {FAMILY_SHORT_NAME}
                </h1>
                <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                  سجّل دخولك أو أنشئ حساباً جديداً للبدء في المسابقات ومتابعة نتائجك
                </p>
              </div>
              <CompetitionsAuthCard
                adminConfigured={meta.adminConfigured}
                initialMode="login"
                onAuthenticated={handleAuthenticated}
              />
              <div className="text-center">
                <button
                  type="button"
                  onClick={() => setBrowseAsGuest(true)}
                  className="text-xs font-bold text-[#1E3A8A] dark:text-[#F2D17B] hover:underline cursor-pointer"
                >
                  تصفح المسابقات المتاحة أولاً
                </button>
              </div>
            </div>
          ) : (
            <CompetitionsHubView
              user={user}
              refreshTick={refreshTick}
              adminConfigured={meta.adminConfigured}
              onOpenCompetition={(slug) => onNavigate(`/competitions/${encodeURIComponent(slug)}`)}
              onRequestAuth={openAuthModal}
            />
          )
        ) : route.view === 'play' ? (
          <CompetitionPlayView
            slug={route.slug}
            user={user}
            refreshTick={refreshTick}
            adminConfigured={meta.adminConfigured}
            onBackToHub={() => onNavigate('/competitions')}
            onGoToAccount={() => onNavigate('/competitions/account')}
            onAuthenticated={handleAuthenticated}
          />
        ) : route.view === 'account' ? (
          <CompetitionsAccountView
            user={user}
            refreshTick={refreshTick}
            adminConfigured={meta.adminConfigured}
            onAuthenticated={handleAuthenticated}
            onOpenCompetition={(slug) => onNavigate(`/competitions/${encodeURIComponent(slug)}`)}
            onBackToHub={() => onNavigate('/competitions')}
          />
        ) : user?.role === 'admin' ? (
          <Suspense
            fallback={
              <div className="bg-white dark:bg-slate-900 border border-amber-200/70 dark:border-slate-800 rounded-2xl p-10 text-center text-sm font-semibold text-slate-500">
                جاري تحميل لوحة التحكم...
              </div>
            }
          >
            <CompetitionsAdminView
              currentUser={user}
              refreshTick={refreshTick}
              onMetaChanged={() => {
                setRefreshTick((t) => t + 1);
                competitionsApi.getMeta().then(setMeta).catch(() => {});
              }}
              onOpenPublicCompetition={(slug) =>
                onNavigate(`/competitions/${encodeURIComponent(slug)}`)
              }
            />
          </Suspense>
        ) : (
          <div className="max-w-lg mx-auto space-y-4">
            <div className="bg-white dark:bg-slate-900 border border-amber-200 dark:border-slate-800 rounded-2xl p-6 text-center space-y-2 shadow-sm">
              <ShieldCheck className="w-10 h-10 text-[#C99B3B] mx-auto" aria-hidden="true" />
              <h2 className="text-lg font-bold text-[#0E2A47] dark:text-slate-100">
                لوحة تحكم مسؤول المسابقات
              </h2>
              <p className="text-xs text-slate-600 dark:text-slate-400">
                {user
                  ? 'حسابك الحالي ليس لديه صلاحية مسؤول المسابقات. يرجى تسجيل الخروج والدخول بحساب المسؤول.'
                  : !meta.adminConfigured
                  ? 'لم يتم تعيين حساب مسؤول بعد. يمكنك الآن تفعيل حساب المسؤول الأول بكلمة مرور قوية.'
                  : 'هذه الصفحة مخصصة لمسؤول المسابقات فقط. سجّل الدخول بحساب المسؤول للمتابعة.'}
              </p>
            </div>
            {!user && (
              <CompetitionsAuthCard
                adminConfigured={meta.adminConfigured}
                allowAdminSetup={!meta.adminConfigured}
                initialMode={!meta.adminConfigured ? 'setup_admin' : 'login'}
                onAuthenticated={handleAuthenticated}
              />
            )}
          </div>
        )}
      </main>

      {/* Auth Modal Overlay */}
      {authModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/65 overflow-y-auto"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md my-auto">
            <CompetitionsAuthCard
              adminConfigured={meta.adminConfigured}
              initialMode={authInitialMode}
              onAuthenticated={handleAuthenticated}
              onClose={() => setAuthModalOpen(false)}
            />
          </div>
        </div>
      )}

      {/* Floating Support Button */}
      <SupportWidget
        currentUser={user}
        whatsAppNumber={meta.supportWhatsAppNumber}
        welcomeText={meta.supportWelcomeText}
      />
    </div>
  );
};
