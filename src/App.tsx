import React, { Suspense, lazy, useCallback, useEffect, useState } from 'react';
import { AppShell } from './components/AppShell';
import { LoginScreen } from './components/LoginScreen';
import { AppProvider, useApp } from './context/AppContext';

const CompetitionsPortal = lazy(() =>
  import('./components/competitions/CompetitionsPortal').then((m) => ({
    default: m.CompetitionsPortal,
  }))
);

const AbsenceTrackingView = lazy(() =>
  import('./components/AbsenceTrackingView').then((m) => ({ default: m.AbsenceTrackingView }))
);
const AdminAnalyticsNotesView = lazy(() =>
  import('./components/AdminAnalyticsNotesView').then((m) => ({
    default: m.AdminAnalyticsNotesView,
  }))
);
const AttendanceArchiveView = lazy(() =>
  import('./components/AttendanceArchiveView').then((m) => ({
    default: m.AttendanceArchiveView,
  }))
);
const AttendanceByDateView = lazy(() =>
  import('./components/AttendanceByDateView').then((m) => ({
    default: m.AttendanceByDateView,
  }))
);
const AttendanceView = lazy(() =>
  import('./components/AttendanceView').then((m) => ({ default: m.AttendanceView }))
);
const BirthdaysView = lazy(() =>
  import('./components/BirthdaysView').then((m) => ({ default: m.BirthdaysView }))
);
const MasterDatabaseView = lazy(() =>
  import('./components/MasterDatabaseView').then((m) => ({ default: m.MasterDatabaseView }))
);
const ServantsManagerView = lazy(() =>
  import('./components/ServantsManagerView').then((m) => ({ default: m.ServantsManagerView }))
);
const VisitationView = lazy(() =>
  import('./components/VisitationView').then((m) => ({ default: m.VisitationView }))
);

function isCompetitionsPath(pathname: string): boolean {
  return pathname === '/competitions' || pathname.startsWith('/competitions/');
}

function isIsolatedCompetitionHash(hash: string): boolean {
  return /^#competition(?:s)?(?:\/|$)/i.test(hash.trim());
}

function isPortalCompetitionHash(hash: string): boolean {
  return /^#portal\/competition(?:s)?(?:\/|$)/i.test(hash.trim());
}

function parseIsolatedCompetitionSubPath(hash: string): string {
  const cleaned = hash
    .trim()
    .replace(/^#competition(?:s)?/i, '')
    .replace(/^\/+|\/+$/g, '');
  if (!cleaned) return '/competitions';
  return `/competitions/${cleaned}`;
}

function parsePortalCompetitionSubPath(hash: string): string {
  const cleaned = hash
    .trim()
    .replace(/^#portal\/competition(?:s)?/i, '')
    .replace(/^\/+|\/+$/g, '');
  if (!cleaned) return '/competitions';
  return `/competitions/${cleaned}`;
}

function toIsolatedCompetitionHash(to: string): string {
  const clean = to.replace(/\/+$/, '') || '/competitions';
  if (clean === '/competitions') return '#competition';
  if (clean.startsWith('/competitions/')) {
    return `#competition/${clean.slice('/competitions/'.length)}`;
  }
  return '#competition';
}

function toPortalCompetitionHash(to: string): string {
  const clean = to.replace(/\/+$/, '') || '/competitions';
  if (clean === '/competitions') return '#portal/competitions';
  if (clean.startsWith('/competitions/')) {
    return `#portal/competitions/${clean.slice('/competitions/'.length)}`;
  }
  return '';
}

const USE_HASH_PORTAL_ROUTING = (() => {
  if (typeof window === 'undefined') return false;
  if (window.location.hostname.toLowerCase().endsWith('.github.io')) return true;
  const p = window.location.pathname || '/';
  // Non-root static subpaths (e.g. /St.Augustinos/) must keep pathname intact to avoid 404 & broken relative assets
  if (!isCompetitionsPath(p) && p !== '/' && p !== '/index.html') return true;
  return false;
})();

const ViewLoadingFallback: React.FC = () => (
  <div
    role="status"
    aria-label="جاري تحميل اللوحة"
    className="bg-white dark:bg-slate-900 border border-amber-200/70 dark:border-slate-800 rounded-2xl p-8 text-center text-xs font-semibold text-slate-500 dark:text-slate-400"
  >
    جاري تحميل اللوحة...
  </div>
);

interface MainRouterProps {
  onOpenCompetitions: () => void;
}

const MainRouter: React.FC<MainRouterProps> = ({ onOpenCompetitions }) => {
  const { currentUser, activeTab, allowedTabs } = useApp();

  if (!currentUser) {
    return <LoginScreen onOpenCompetitions={onOpenCompetitions} />;
  }

  if (allowedTabs.length === 0) {
    return (
      <AppShell>
        <div className="bg-white dark:bg-slate-900 border border-amber-200 dark:border-slate-800 rounded-2xl p-10 text-center space-y-2 shadow-sm">
          <h2 className="text-lg font-bold text-[#0E2A47] dark:text-slate-100">
            لا توجد صلاحيات مفعّلة لهذا الحساب حالياً
          </h2>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            يرجى التواصل مع مسؤول الأسرة لتفعيل صلاحيات الداشبورد المطلوبة لحسابك.
          </p>
        </div>
      </AppShell>
    );
  }

  const effectiveTab = allowedTabs.includes(activeTab) ? activeTab : allowedTabs[0];
  const isAdmin = currentUser.role === 'admin';
  const canAccessAttendance =
    isAdmin ||
    currentUser.canTakeAttendance ||
    Boolean(currentUser.canTakeAttendanceAllGenders) ||
    Boolean(currentUser.canAddMembers) ||
    Boolean(currentUser.canEditMembers) ||
    Boolean(currentUser.canReviewIssuesInAttendance);
  const canAccessTodayAttendance = isAdmin || Boolean(currentUser.canViewTodayAttendance);
  const canAccessVisitation = isAdmin || currentUser.canDoVisitation;
  const canAccessAbsenceTracking = isAdmin || Boolean(currentUser.canViewAbsenceTracking);
  const canAccessBirthdays = isAdmin || Boolean(currentUser.canViewBirthdays);
  const canAccessAttendanceByDate = isAdmin || Boolean(currentUser.canViewAttendanceByDate);
  const canAccessAttendanceArchive = isAdmin || Boolean(currentUser.canViewAttendanceArchive);
  const canAccessMasterDatabase =
    isAdmin ||
    Boolean(currentUser.canViewMasterDatabase) ||
    Boolean(currentUser.canEditMembersInDatabase) ||
    Boolean(currentUser.canReviewIssuesInDatabase);

  return (
    <AppShell>
      <Suspense fallback={<ViewLoadingFallback />}>
        {effectiveTab === 'admin_analytics' && isAdmin && <AdminAnalyticsNotesView />}
        {effectiveTab === 'attendance' && canAccessAttendance && (
          <AttendanceView mode="register" />
        )}
        {effectiveTab === 'today_attendance' && canAccessTodayAttendance && (
          <AttendanceView mode="today" />
        )}
        {effectiveTab === 'visitation' && canAccessVisitation && <VisitationView />}
        {effectiveTab === 'absence_tracking' && canAccessAbsenceTracking && (
          <AbsenceTrackingView />
        )}
        {effectiveTab === 'birthdays' && canAccessBirthdays && <BirthdaysView />}
        {effectiveTab === 'attendance_by_date' && canAccessAttendanceByDate && (
          <AttendanceByDateView />
        )}
        {effectiveTab === 'attendance_archive' && canAccessAttendanceArchive && (
          <AttendanceArchiveView />
        )}
        {effectiveTab === 'master_database' && canAccessMasterDatabase && (
          <MasterDatabaseView />
        )}
        {effectiveTab === 'servants_manager' && isAdmin && <ServantsManagerView />}
      </Suspense>
    </AppShell>
  );
};

const RootApp: React.FC = () => {
  const { theme, toggleTheme } = useApp();
  const [locationState, setLocationState] = useState<{ pathname: string; hash: string }>(() => ({
    pathname: typeof window !== 'undefined' ? window.location.pathname : '/',
    hash: typeof window !== 'undefined' ? window.location.hash : '',
  }));

  useEffect(() => {
    const syncLocation = () => {
      setLocationState({
        pathname: window.location.pathname,
        hash: window.location.hash,
      });
    };
    window.addEventListener('popstate', syncLocation);
    window.addEventListener('hashchange', syncLocation);
    return () => {
      window.removeEventListener('popstate', syncLocation);
      window.removeEventListener('hashchange', syncLocation);
    };
  }, []);

  const isolatedMode = isIsolatedCompetitionHash(locationState.hash);
  const portalHashMode = isPortalCompetitionHash(locationState.hash);

  const navigate = useCallback(
    (to: string) => {
      if (typeof window === 'undefined') return;

      if (isolatedMode) {
        const nextHash = toIsolatedCompetitionHash(to);
        const targetUrl = `${window.location.pathname}${window.location.search}${nextHash}`;
        if (window.location.hash !== nextHash) {
          window.history.pushState({}, '', targetUrl);
        }
        setLocationState({ pathname: window.location.pathname, hash: nextHash });
        window.scrollTo({ top: 0 });
        return;
      }

      if (USE_HASH_PORTAL_ROUTING || portalHashMode) {
        const cleanTo = to.replace(/\/+$/, '') || '/';
        if (cleanTo === '/') {
          const targetUrl = `${window.location.pathname}${window.location.search}`;
          if (window.location.hash) {
            window.history.pushState({}, '', targetUrl);
          }
          setLocationState({ pathname: window.location.pathname, hash: '' });
          window.scrollTo({ top: 0 });
          return;
        }
        const nextHash = toPortalCompetitionHash(cleanTo);
        const targetUrl = `${window.location.pathname}${window.location.search}${nextHash}`;
        if (window.location.hash !== nextHash) {
          window.history.pushState({}, '', targetUrl);
        }
        setLocationState({ pathname: window.location.pathname, hash: nextHash });
        window.scrollTo({ top: 0 });
        return;
      }

      if (window.location.pathname !== to || window.location.hash) {
        window.history.pushState({}, '', to);
      }
      setLocationState({ pathname: to, hash: '' });
      window.scrollTo({ top: 0 });
    },
    [isolatedMode, portalHashMode]
  );

  if (isolatedMode || portalHashMode || isCompetitionsPath(locationState.pathname)) {
    const effectivePathname = isolatedMode
      ? parseIsolatedCompetitionSubPath(locationState.hash)
      : portalHashMode
      ? parsePortalCompetitionSubPath(locationState.hash)
      : locationState.pathname;

    return (
      <Suspense fallback={<div className="min-h-[100dvh] bg-[#FCF9F2] dark:bg-slate-950 flex items-center justify-center p-6"><ViewLoadingFallback /></div>}>
        <CompetitionsPortal
          pathname={effectivePathname}
          isolatedMode={isolatedMode}
          onNavigate={navigate}
          onBackHome={() => navigate(isolatedMode ? '/competitions' : '/')}
          theme={theme}
          toggleTheme={toggleTheme}
        />
      </Suspense>
    );
  }

  return <MainRouter onOpenCompetitions={() => navigate('/competitions')} />;
};

export default function App() {
  return (
    <AppProvider>
      <RootApp />
    </AppProvider>
  );
}
