import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BarChart3,
  Cake,
  CalendarDays,
  CheckCircle2,
  ClipboardCheck,
  Database,
  HeartHandshake,
  LogOut,
  Menu,
  Moon,
  ShieldCheck,
  Sun,
  Table2,
  UserCheck,
  UserX,
  X,
} from 'lucide-react';
import { useApp, useToasts } from '../context/AppContext';
import { FAMILY_BRAND_NAME, FAMILY_LOGO_PATH, FAMILY_SHORT_NAME } from '../data/seedData';
import type { TabId } from '../types/app';
import { getCurrentEgyptTime, getPendingServantRegistrations } from '../utils/augustineLogic';
import { NewMemberWhatsAppModal } from './NewMemberWhatsAppModal';

interface AppShellProps {
  children: React.ReactNode;
}

const LiveEgyptClock: React.FC<{ todayUTC: string }> = React.memo(({ todayUTC }) => {
  const [timeStr, setTimeStr] = useState<string>(() => getCurrentEgyptTime());

  useEffect(() => {
    const tick = () => {
      if (document.visibilityState === 'visible') {
        setTimeStr(getCurrentEgyptTime());
      }
    };
    const id = window.setInterval(tick, 1000);
    document.addEventListener('visibilitychange', tick);
    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', tick);
    };
  }, []);

  return (
    <div className="flex items-center gap-2 sm:gap-3 shrink-0 text-xs text-slate-600 dark:text-slate-400 whitespace-nowrap">
      <span className="hidden md:inline">التاريخ والوقت (مصر):</span>
      <span
        data-testid="live-egypt-date"
        className="font-mono tabular-nums font-bold text-[#0E2A47] dark:text-amber-300"
      >
        {todayUTC}
      </span>
      <span className="text-amber-400" aria-hidden="true">
        ·
      </span>
      <span
        data-testid="live-egypt-time"
        className="font-mono tabular-nums font-bold text-emerald-700 dark:text-emerald-400"
      >
        {timeStr}
      </span>
    </div>
  );
});
LiveEgyptClock.displayName = 'LiveEgyptClock';

const ToastStack: React.FC = React.memo(() => {
  const { toasts, dismissToast } = useToasts();
  if (toasts.length === 0) return null;

  return (
    <div
      aria-live="polite"
      className="fixed bottom-[calc(1rem+env(safe-area-inset-bottom))] inset-x-3 sm:inset-x-auto sm:end-4 z-50 flex flex-col gap-2 sm:max-w-sm no-print pointer-events-none"
    >
      {toasts.map((toast) => (
        <div
          key={toast.id}
          role="status"
          className={`pointer-events-auto flex items-center justify-between gap-3 px-4 py-3 rounded-xl shadow-lg border text-xs font-semibold transition-colors ${
            toast.tone === 'success'
              ? 'bg-emerald-700 text-white border-emerald-600'
              : toast.tone === 'error'
              ? 'bg-red-700 text-white border-red-600'
              : toast.tone === 'warning'
              ? 'bg-amber-600 text-white border-amber-500'
              : 'bg-[#0E2A47] text-white border-[#1E3A8A]'
          }`}
        >
          <span className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>{toast.text}</span>
          </span>
          <button
            type="button"
            onClick={() => dismissToast(toast.id)}
            aria-label="إغلاق الإشعار"
            className="p-0.5 hover:bg-white/15 rounded cursor-pointer"
          >
            <X className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
      ))}
    </div>
  );
});
ToastStack.displayName = 'ToastStack';

const TAB_META: Record<
  TabId,
  { label: string; icon: React.ComponentType<{ className?: string }> }
> = {
  admin_analytics: { label: 'الإحصائيات والملاحظات', icon: BarChart3 },
  attendance: { label: 'تسجيل الحضور', icon: ClipboardCheck },
  today_attendance: { label: 'حضور اليوم', icon: UserCheck },
  visitation: { label: 'الافتقاد والمتابعة', icon: HeartHandshake },
  absence_tracking: { label: 'متابعة الغياب', icon: UserX },
  birthdays: { label: 'أعياد الميلاد', icon: Cake },
  attendance_by_date: { label: 'سجل الحضور بالتاريخ', icon: CalendarDays },
  attendance_archive: { label: 'بيانات سجل الحضور', icon: Table2 },
  master_database: { label: 'قاعدة البيانات', icon: Database },
  servants_manager: { label: 'الخدام المسجلين', icon: ShieldCheck },
};

export const AppShell: React.FC<AppShellProps> = ({ children }) => {
  const {
    currentUser,
    users,
    allowedTabs,
    activeTab,
    setActiveTab,
    logout,
    theme,
    toggleTheme,
    todayUTC,
    confidentialNotes,
  } = useApp();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const desktopSidebarRef = useRef<HTMLElement | null>(null);
  const mobileDrawerOverlayRef = useRef<HTMLDivElement | null>(null);
  const mainScrollRef = useRef<HTMLDivElement | null>(null);

  // Strict scroll isolation:
  // 1) Lock background page scroll completely while mobile sidebar drawer is open.
  // 2) Intercept non-passive wheel events inside both desktop sidebar and mobile drawer
  //    so touchpad/wheel scrolling inside the sidebar NEVER chains to the page behind/beside it.
  useEffect(() => {
    if (!mobileMenuOpen) return;
    const prevBodyOverflow = document.body.style.overflow;
    const prevMainOverflow = mainScrollRef.current?.style.overflow ?? '';
    document.body.style.overflow = 'hidden';
    if (mainScrollRef.current) {
      mainScrollRef.current.style.overflow = 'hidden';
    }
    return () => {
      document.body.style.overflow = prevBodyOverflow;
      if (mainScrollRef.current) {
        mainScrollRef.current.style.overflow = prevMainOverflow;
      }
    };
  }, [mobileMenuOpen]);

  useEffect(() => {
    const attachIsolatedWheel = (container: HTMLElement | null) => {
      if (!container) return () => {};
      const handleWheel = (e: WheelEvent) => {
        const nav = container.querySelector<HTMLElement>('[data-sidebar-scroll="true"]');
        if (!nav || !nav.contains(e.target as Node)) {
          // Pointer is over sidebar header/footer/backdrop -> never scroll background page
          e.preventDefault();
          e.stopPropagation();
          return;
        }
        const canScrollUp = nav.scrollTop > 0;
        const canScrollDown = nav.scrollTop + nav.clientHeight < nav.scrollHeight - 1;
        if ((e.deltaY < 0 && !canScrollUp) || (e.deltaY > 0 && !canScrollDown)) {
          // Nav reached its top/bottom edge or has no overflow -> stop scroll chaining completely
          e.preventDefault();
        }
        e.stopPropagation();
      };
      container.addEventListener('wheel', handleWheel, { passive: false });
      return () => container.removeEventListener('wheel', handleWheel);
    };

    const detachDesktop = attachIsolatedWheel(desktopSidebarRef.current);
    const detachMobile = mobileMenuOpen
      ? attachIsolatedWheel(mobileDrawerOverlayRef.current)
      : () => {};

    return () => {
      detachDesktop();
      detachMobile();
    };
  }, [mobileMenuOpen]);

  const pendingRegistrationsCount = useMemo(
    () => (currentUser?.role === 'admin' ? getPendingServantRegistrations(users).length : 0),
    [currentUser?.role, users]
  );

  const unreviewedNotesCount = useMemo(
    () =>
      currentUser?.role === 'admin'
        ? confidentialNotes.filter((n) => !n.reviewedByAdmin).length
        : 0,
    [currentUser?.role, confidentialNotes]
  );

  if (!currentUser) return null;

  const analyticsBadgeCount = unreviewedNotesCount + pendingRegistrationsCount;

  const handleNavClick = (tab: TabId) => {
    setActiveTab(tab);
    setMobileMenuOpen(false);
    // Reset both desktop scroll pane and mobile document scroll cleanly to top on tab switch
    mainScrollRef.current?.scrollTo({ top: 0 });
    window.scrollTo({ top: 0 });
  };

  const SidebarContent = (
    <div className="flex flex-col h-full bg-gradient-to-b from-[#0E2A47] via-[#123359] to-[#0E2A47] text-white overscroll-contain">
      {/* Brand Emblem */}
      <div className="p-5 border-b border-white/10 flex items-center gap-3 shrink-0">
        <div className="p-0.5 rounded-full bg-gradient-to-tr from-[#C99B3B] to-[#F5D37D] shrink-0 shadow">
          <img
            src={FAMILY_LOGO_PATH}
            alt={FAMILY_SHORT_NAME}
            referrerPolicy="no-referrer"
            className="w-11 h-11 rounded-full object-cover bg-white"
          />
        </div>
        <div className="min-w-0">
          <p className="text-sm font-bold text-white leading-snug truncate">
            {FAMILY_SHORT_NAME}
          </p>
          <p className="text-[11px] text-[#F2D17B] truncate">
            للشباب الجامعي والخريجين
          </p>
        </div>
      </div>

      {/* Navigation Links (strictly isolated scroll region) */}
      <nav
        aria-label="القائمة الرئيسية"
        data-sidebar-scroll="true"
        className="flex-1 p-3 space-y-1.5 overflow-y-auto overscroll-contain"
      >
        {allowedTabs.map((tabId) => {
          const meta = TAB_META[tabId];
          const Icon = meta.icon;
          const isActive = activeTab === tabId;

          return (
            <button
              key={tabId}
              type="button"
              onClick={() => handleNavClick(tabId)}
              aria-current={isActive ? 'page' : undefined}
              className={`w-full flex items-center justify-between gap-2.5 px-3.5 py-2.5 text-sm font-semibold rounded-xl transition-colors whitespace-nowrap cursor-pointer ${
                isActive
                  ? 'bg-gradient-to-l from-[#C99B3B] to-[#D9AE4E] text-[#0E2A47] shadow-md shadow-black/20'
                  : 'text-blue-100/90 hover:bg-white/10 hover:text-white'
              }`}
            >
              <span className="flex items-center gap-2.5 min-w-0 truncate">
                <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span className="truncate">{meta.label}</span>
              </span>
              {tabId === 'admin_analytics' && analyticsBadgeCount > 0 && (
                <span
                  className={`text-xs font-mono tabular-nums font-bold px-1.5 py-0.5 rounded-md ${
                    isActive
                      ? 'bg-[#0E2A47] text-[#F5D37D]'
                      : 'bg-amber-400/20 text-[#F5D37D]'
                  }`}
                >
                  {analyticsBadgeCount}
                </span>
              )}
              {tabId === 'servants_manager' && pendingRegistrationsCount > 0 && (
                <span
                  data-testid="pending-servants-nav-badge"
                  className={`text-xs font-mono tabular-nums font-bold px-1.5 py-0.5 rounded-md ${
                    isActive
                      ? 'bg-[#0E2A47] text-[#F5D37D]'
                      : 'bg-rose-500 text-white'
                  }`}
                >
                  {pendingRegistrationsCount}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {/* Current User Footer */}
      <div className="p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] border-t border-white/10 bg-black/15 space-y-3 shrink-0">
        <div>
          <p className="text-sm font-bold text-white truncate">{currentUser.fullName}</p>
          <p className="text-xs text-blue-200/85 mt-0.5">
            {currentUser.role === 'admin'
              ? 'مسؤول الأسرة'
              : currentUser.gender === 'male'
              ? 'خادم · قطاع الشباب'
              : 'خادمة · قطاع الشابات'}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={toggleTheme}
            aria-label={theme === 'light' ? 'الوضع الليلي' : 'الوضع النهاري'}
            className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg bg-white/10 hover:bg-white/15 text-blue-50 transition-colors cursor-pointer whitespace-nowrap"
          >
            {theme === 'light' ? (
              <>
                <Moon className="w-3.5 h-3.5 text-[#F2D17B]" aria-hidden="true" />
                <span>الليلي</span>
              </>
            ) : (
              <>
                <Sun className="w-3.5 h-3.5 text-[#F2D17B]" aria-hidden="true" />
                <span>النهاري</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={logout}
            aria-label="تسجيل الخروج"
            className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg bg-red-500/20 hover:bg-red-500/30 text-red-200 transition-colors cursor-pointer whitespace-nowrap"
          >
            <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
            <span>خروج</span>
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-[100dvh] lg:h-[100dvh] lg:overflow-hidden flex bg-[#FCF9F2] dark:bg-slate-950 text-slate-900 dark:text-slate-100 print:h-auto print:overflow-visible">
      {/* Desktop Sidebar (independent scroll container) */}
      <aside
        ref={desktopSidebarRef}
        data-testid="desktop-sidebar"
        className="hidden lg:block w-[272px] shrink-0 lg:h-[100dvh] overflow-hidden overscroll-contain no-print shadow-xl shadow-slate-900/10"
      >
        {SidebarContent}
      </aside>

      {/* Mobile Slide-Over Sidebar (scroll completely isolated from background page) */}
      {mobileMenuOpen && (
        <div
          ref={mobileDrawerOverlayRef}
          data-testid="mobile-sidebar-drawer"
          className="fixed inset-0 z-50 lg:hidden flex h-[100dvh] no-print overscroll-contain"
          role="dialog"
          aria-modal="true"
          aria-label="القائمة الجانبية"
        >
          <div
            className="fixed inset-0 bg-slate-950/65 touch-none"
            onClick={() => setMobileMenuOpen(false)}
          />
          <div className="relative z-10 w-72 max-w-[85vw] h-full shadow-2xl overscroll-contain">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(false)}
              aria-label="إغلاق القائمة"
              className="absolute top-4 end-3 z-20 p-1.5 text-blue-100 hover:bg-white/10 rounded-lg cursor-pointer"
            >
              <X className="w-5 h-5" aria-hidden="true" />
            </button>
            {SidebarContent}
          </div>
        </div>
      )}

      {/* Main Content (native full-page scroll on mobile so dynamic browser bars never clip bottom items; independent scroll pane on desktop) */}
      <div
        ref={mainScrollRef}
        data-testid="main-scroll-container"
        className="flex-1 min-w-0 flex flex-col min-h-[100dvh] lg:h-[100dvh] lg:overflow-y-auto overscroll-contain print:h-auto print:overflow-visible"
      >
        <header className="sticky top-0 z-30 h-15 px-4 sm:px-6 bg-white dark:bg-slate-900 border-b border-amber-200/70 dark:border-slate-800 flex items-center justify-between gap-4 no-print">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="فتح القائمة"
              className="lg:hidden p-2 -ms-2 text-[#0E2A47] dark:text-slate-200 hover:bg-amber-50 dark:hover:bg-slate-800 rounded-lg"
            >
              <Menu className="w-5 h-5" aria-hidden="true" />
            </button>

            <img
              src={FAMILY_LOGO_PATH}
              alt={FAMILY_SHORT_NAME}
              referrerPolicy="no-referrer"
              className="lg:hidden w-8 h-8 rounded-full object-cover border border-[#C99B3B] bg-white shrink-0"
            />

            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="hidden sm:inline text-slate-500 dark:text-slate-400 whitespace-nowrap">
                {FAMILY_SHORT_NAME}
              </span>
              <span className="hidden sm:inline text-amber-400" aria-hidden="true">
                /
              </span>
              <h1 className="font-bold text-[#0E2A47] dark:text-slate-100 truncate">
                {allowedTabs.length === 0 ? 'بانتظار تفعيل الصلاحيات' : TAB_META[activeTab]?.label}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            <LiveEgyptClock todayUTC={todayUTC} />
          </div>
        </header>

        {/* Printable Report Header (hidden on screen, visible on print) */}
        <div className="hidden print-only p-6 border-b-2 border-[#0E2A47] mb-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-4">
              <img
                src={FAMILY_LOGO_PATH}
                alt={FAMILY_BRAND_NAME}
                referrerPolicy="no-referrer"
                className="w-16 h-16 rounded-full object-cover border-2 border-[#C99B3B]"
              />
              <div>
                <h2 className="text-xl font-bold text-[#0E2A47]">{FAMILY_BRAND_NAME}</h2>
                <p className="text-xs text-slate-600 mt-1">
                  تقرير رسمي · تاريخ الطباعة (توقيت مصر):{' '}
                  <span className="font-mono">{todayUTC}</span>
                </p>
              </div>
            </div>
          </div>
        </div>

        <main className="flex-1 px-3.5 pt-4 pb-[calc(6rem+env(safe-area-inset-bottom))] sm:px-6 sm:pt-6 sm:pb-16 lg:p-8 lg:pb-12 max-w-[1440px] w-full mx-auto">
          {children}
        </main>
      </div>

      {/* Isolated Toast Notifications & New-Member WhatsApp Modal (zero AppShell re-renders) */}
      <ToastStack />
      <NewMemberWhatsAppModal />
    </div>
  );
};
