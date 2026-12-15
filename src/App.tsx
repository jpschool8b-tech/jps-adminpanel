import { useState } from 'react';
import { MotionConfig } from 'motion/react';
import { AdminLoginView } from './components/auth/AdminLoginView';
import { AdminShell } from './components/layout/AdminShell';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ThemeProvider } from './context/ThemeContext';
import { AboutUsView } from './modules/AboutUsView';
import { AnnouncementsEventsView } from './modules/AnnouncementsEventsView';
import { AttendanceView } from './modules/AttendanceView';
import { ClassesSubjectsView } from './modules/ClassesSubjectsView';
import { CommunicationView } from './modules/CommunicationView';
import { DashboardView } from './modules/DashboardView';
import { HomeworkView } from './modules/HomeworkView';
import { ParentsView } from './modules/ParentsView';
import { ParliamentView } from './modules/ParliamentView';
import { PinResetsView } from './modules/PinResetsView';
import { PromotionView } from './modules/PromotionView';
import { RollNumbersView } from './modules/RollNumbersView';
import { SettingsView } from './modules/SettingsView';
import { SickRoomView } from './modules/SickRoomView';
import { StudentAccountsView } from './modules/StudentAccountsView';
import { StudentsView } from './modules/StudentsView';
import { TeacherAccountsView } from './modules/TeacherAccountsView';
import { TeachersView } from './modules/TeachersView';
import { TimetableView } from './modules/TimetableView';
import { TransportView } from './modules/TransportView';
import type { AppRoute } from './types/erp';

function ProtectedErpRouter() {
  const { loading, isAuthorizedAdmin } = useAuth();
  const [activeRoute, setActiveRoute] = useState<AppRoute>('dashboard');
  const [searchHint, setSearchHint] = useState('');

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-erp-canvas">
        <div className="text-center">
          <div className="mx-auto h-8 w-8 animate-spin rounded-full border-2 border-erp-border border-t-erp-accent" />
          <p className="mt-3 text-sm font-medium text-erp-muted">
            Verifying Supabase session &amp; administrator role...
          </p>
        </div>
      </div>
    );
  }

  if (!isAuthorizedAdmin) {
    return <AdminLoginView />;
  }

  const handleNavigate = (route: AppRoute, hint = '') => {
    setActiveRoute(route);
    setSearchHint(hint);
  };

  const renderView = () => {
    switch (activeRoute) {
      case 'dashboard':
        return <DashboardView onNavigate={handleNavigate} />;
      case 'students':
        return <StudentsView initialSearch={searchHint} onNavigate={handleNavigate} />;
      case 'roll-numbers':
        return <RollNumbersView />;
      case 'student-accounts':
        return <StudentAccountsView onNavigate={handleNavigate} />;
      case 'teachers':
        return <TeachersView initialSearch={searchHint} />;
      case 'teacher-accounts':
        return <TeacherAccountsView onNavigate={handleNavigate} />;
      case 'classes':
        return <ClassesSubjectsView />;
      case 'attendance':
        return <AttendanceView />;
      case 'homework':
        return <HomeworkView />;
      case 'parents':
        return <ParentsView />;
      case 'communication':
        return <CommunicationView />;
      case 'pin-resets':
        return <PinResetsView />;
      case 'announcements':
        return <AnnouncementsEventsView />;
      case 'timetable':
        return <TimetableView />;
      case 'transport':
        return <TransportView />;
      case 'sick-room':
        return <SickRoomView />;
      case 'parliament':
        return <ParliamentView />;
      case 'promotion':
        return <PromotionView />;
      case 'settings':
        return <SettingsView />;
      case 'about-us':
        return <AboutUsView onNavigate={handleNavigate} />;
      default:
        return <DashboardView onNavigate={handleNavigate} />;
    }
  };

  return (
    <AdminShell activeRoute={activeRoute} onNavigate={handleNavigate}>
      {renderView()}
    </AdminShell>
  );
}

export default function App() {
  return (
    <MotionConfig reducedMotion="user">
      <ThemeProvider>
        <AuthProvider>
          <ProtectedErpRouter />
        </AuthProvider>
      </ThemeProvider>
    </MotionConfig>
  );
}
