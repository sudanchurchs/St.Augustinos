import React from 'react';
import { AbsenceTrackingView } from './components/AbsenceTrackingView';
import { AdminAnalyticsNotesView } from './components/AdminAnalyticsNotesView';
import { AppShell } from './components/AppShell';
import { AttendanceArchiveView } from './components/AttendanceArchiveView';
import { AttendanceByDateView } from './components/AttendanceByDateView';
import { AttendanceView } from './components/AttendanceView';
import { LoginScreen } from './components/LoginScreen';
import { MasterDatabaseView } from './components/MasterDatabaseView';
import { ServantsManagerView } from './components/ServantsManagerView';
import { VisitationView } from './components/VisitationView';
import { AppProvider, useApp } from './context/AppContext';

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
            يرجى التواصل مع مسؤول الأسرة لتفعيل صلاحية الحضور أو الافتقاد لحسابك.
          </p>
        </div>
      </AppShell>
    );
  }

  const effectiveTab = allowedTabs.includes(activeTab) ? activeTab : allowedTabs[0];
  const canAccessAttendance = currentUser.role === 'admin' || currentUser.canTakeAttendance;
  const canAccessVisitation = currentUser.role === 'admin' || currentUser.canDoVisitation;

  return (
    <AppShell>
      {effectiveTab === 'admin_analytics' && currentUser.role === 'admin' && (
        <AdminAnalyticsNotesView />
      )}
      {effectiveTab === 'attendance' && canAccessAttendance && (
        <AttendanceView mode="register" />
      )}
      {effectiveTab === 'today_attendance' && canAccessAttendance && (
        <AttendanceView mode="today" />
      )}
      {effectiveTab === 'visitation' && canAccessVisitation && <VisitationView />}
      {effectiveTab === 'absence_tracking' && canAccessVisitation && <AbsenceTrackingView />}
      {effectiveTab === 'attendance_by_date' && currentUser.role === 'admin' && (
        <AttendanceByDateView />
      )}
      {effectiveTab === 'attendance_archive' && currentUser.role === 'admin' && (
        <AttendanceArchiveView />
      )}
      {effectiveTab === 'master_database' && currentUser.role === 'admin' && (
        <MasterDatabaseView />
      )}
      {effectiveTab === 'servants_manager' && currentUser.role === 'admin' && (
        <ServantsManagerView />
      )}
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
