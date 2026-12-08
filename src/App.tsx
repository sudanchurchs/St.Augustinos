import React, { Suspense, lazy } from 'react';
import { AppShell } from './components/AppShell';
import { LoginScreen } from './components/LoginScreen';
import { AppProvider, useApp } from './context/AppContext';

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

const ViewLoadingFallback: React.FC = () => (
  <div
    role="status"
    aria-label="جاري تحميل اللوحة"
    className="bg-white dark:bg-slate-900 border border-amber-200/70 dark:border-slate-800 rounded-2xl p-8 text-center text-xs font-semibold text-slate-500 dark:text-slate-400"
  >
    جاري تحميل اللوحة...
  </div>
);

const MainRouter: React.FC = () => {
  const { currentUser, activeTab, allowedTabs } = useApp();

  if (!currentUser) {
    return <LoginScreen />;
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

export default function App() {
  return (
    <AppProvider>
      <MainRouter />
    </AppProvider>
  );
}
