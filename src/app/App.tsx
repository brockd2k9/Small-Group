import { useEffect, type ReactNode } from 'react';
import { useRoute, navigate } from './router';
import { useSettings } from './context';
import { applyTheme } from './Boot';
import { Shell } from './Shell';
import { Dashboard } from '../pages/Dashboard';
import { StudentsPage } from '../pages/students/StudentsPage';
import { StudentProfile } from '../pages/students/StudentProfile';
import { GroupsPage } from '../pages/groups/GroupsPage';
import { GroupDetail } from '../pages/groups/GroupDetail';
import { StationsPage } from '../pages/stations/StationsPage';
import { SchedulesPage } from '../pages/builder/SchedulesPage';
import { NewSchedule } from '../pages/builder/NewSchedule';
import { ScheduleBuilder } from '../pages/builder/ScheduleBuilder';
import { WeeklyPlanner } from '../pages/planner/WeeklyPlanner';
import { LivePage } from '../pages/live/LivePage';
import { ClassroomDisplay } from '../pages/live/ClassroomDisplay';
import { HistoryPage } from '../pages/history/HistoryPage';
import { RecordParticipation } from '../pages/history/RecordParticipation';
import { ReportsPage } from '../pages/reports/ReportsPage';
import { SettingsPage } from '../pages/settings/SettingsPage';
import { HelpPage } from '../pages/help/HelpPage';
import { Onboarding } from '../pages/onboarding/Onboarding';
import { NotFound } from '../pages/NotFound';

export function App() {
  const route = useRoute();
  const { settings } = useSettings();

  useEffect(() => {
    applyTheme(settings.theme);
    if (settings.theme !== 'system') return;
    const m = window.matchMedia('(prefers-color-scheme: dark)');
    const on = () => applyTheme('system');
    m.addEventListener('change', on);
    return () => m.removeEventListener('change', on);
  }, [settings.theme]);

  useEffect(() => {
    if (!route.path.length) navigate('/dashboard', { replace: true });
  }, [route.path.length]);

  useEffect(() => {
    document.getElementById('main')?.scrollTo({ top: 0 });
  }, [route.path.join('/')]);

  if (!settings.onboardingComplete) return <Onboarding />;

  const [section, id] = route.path;
  if (section === 'display') return <ClassroomDisplay />;

  let active: string = section ?? 'dashboard';
  let page: ReactNode;
  const q = route.query;

  switch (section) {
    case undefined:
    case 'dashboard':
      page = <Dashboard />;
      break;
    case 'students':
      page = id ? <StudentProfile key={id} id={id} /> : <StudentsPage query={q} />;
      break;
    case 'groups':
      page = id ? <GroupDetail key={id} id={id} /> : <GroupsPage query={q} />;
      break;
    case 'stations':
      page = <StationsPage query={q} />;
      break;
    case 'builder':
      if (id === 'new') page = <NewSchedule key={q.toString()} query={q} />;
      else if (id) page = <ScheduleBuilder key={id} id={id} step={q.get('step') ?? undefined} />;
      else page = <SchedulesPage />;
      break;
    case 'planner':
      page = <WeeklyPlanner query={q} />;
      break;
    case 'live':
      page = <LivePage query={q} />;
      break;
    case 'history':
      active = 'history';
      page = id === 'record' ? <RecordParticipation key={q.toString()} query={q} /> : <HistoryPage query={q} />;
      break;
    case 'reports':
      page = <ReportsPage query={q} />;
      break;
    case 'settings':
      page = <SettingsPage tab={q.get('tab') ?? undefined} />;
      break;
    case 'help':
      page = <HelpPage />;
      break;
    default:
      page = <NotFound />;
  }

  return (
    <Shell active={active} key="shell">
      {page}
    </Shell>
  );
}

