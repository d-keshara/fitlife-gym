import { useEffect, useState, type ReactNode } from 'react';
import { Empty, Page, Shell, ToastProvider, useHashRoute, useToast, type NavItem } from '@demo/shell';
import { renewalTargets } from '@demo/engine-gym';
import { ModelProvider, useModel } from './model.tsx';
import { Dashboard } from './pages/Dashboard.tsx';
import { Members } from './pages/Members.tsx';
import { Payments } from './pages/Payments.tsx';
import { Reminders } from './pages/Reminders.tsx';
import { Attendance } from './pages/Attendance.tsx';
import { Door } from './pages/Door.tsx';
import { Classes } from './pages/Classes.tsx';
import { Training } from './pages/Training.tsx';
import { TrainerView } from './pages/TrainerView.tsx';
import { MemberApp, readMember } from './pages/MemberApp.tsx';
import { PayPage } from './pages/PayPage.tsx';
import { Reports } from './pages/Reports.tsx';
import { Settings } from './pages/Settings.tsx';
import { store } from '../data/store.ts';
import { MemberDrawer } from './parts/MemberDrawer.tsx';
import { DemoBar } from './parts/DemoBar.tsx';
import { Brand } from './parts/Brand.tsx';
import { ViewBar } from './parts/ViewBar.tsx';
import { Login } from './pages/Login.tsx';
import { readSession, writeSession, type StaffSession } from './session.ts';

export function App() {
  return (
    <ToastProvider>
      <ModelProvider fallback={<div className="boot"><Brand /></div>}>
        <Staff />
      </ModelProvider>
    </ToastProvider>
  );
}

function Staff() {
  const m = useModel();
  const [route, go] = useHashRoute('/dashboard');
  const [openMember, setOpenMember] = useState<string | null>(null);
  const [session, setSession] = useState<StaffSession | null>(readSession);
  const page = route[0] ?? 'dashboard';
  const owner = session?.role === 'owner';

  useEffect(() => { if (!route[0]) go('/dashboard'); }, [route, go]);

  // the real system sends these from a 9 am scheduler; the demo sends today's when the app opens
  const toast = useToast();
  const afterNine = m.time >= '09:00';
  useEffect(() => {
    if (!afterNine || !session) return;
    store.runAutoReminders().then(sent => { if (sent.length) toast(`${sent.length} automatic WhatsApp reminders sent today`); });
  }, [toast, afterNine, session]);

  const due = renewalTargets(m.doc, m.today, m.doc.settings, 0).length;
  const nav: NavItem[] = [
    { id: 'dashboard', label: 'Dashboard', icon: 'grid' },
    { id: 'members', label: 'Members', icon: 'students' },
    { id: 'payments', label: 'Payments', icon: 'card' },
    { id: 'attendance', label: 'Attendance', icon: 'attendance' },
    { id: 'reminders', label: 'Reminders', icon: 'bell', badge: due },
    ...(owner ? [{ id: 'reports', label: 'Reports', icon: 'reports' } as NavItem] : []),
    { id: 'classes', label: 'Classes', icon: 'calendar' },
    { id: 'training', label: 'Training', icon: 'dumbbell' },
    ...(owner ? [{ id: 'settings', label: 'Settings', icon: 'settings' } as NavItem] : []),
  ];
  const open = (id: string) => setOpenMember(id);

  let body: ReactNode;
  switch (page) {
    case 'dashboard': body = <Dashboard openMember={open} go={go} />; break;
    case 'members': body = <Members openMember={open} start={route[1] === 'joins' ? 'joins' : null} />; break;
    case 'payments': body = <Payments openMember={open} />; break;
    case 'reminders': body = <Reminders openMember={open} />; break;
    case 'attendance': body = <Attendance openMember={open} />; break;
    case 'classes': body = <Classes openMember={open} />; break;
    case 'training': body = <Training openMember={open} />; break;
    case 'reports': body = owner ? <Reports /> : <OwnerOnly title="Reports" />; break;
    case 'settings': body = owner ? <Settings /> : <OwnerOnly title="Settings" />; break;
    default: body = <Soon title={nav.find(n => n.id === page)?.label ?? 'Not found'} />;
  }

  // full-screen views (door tablet, trainer phone, member app, pay link) run
  // outside the dashboard frame, under a bar with a way back and a hint
  if (page === 'door' || page === 'trainer' || page === 'me' || page === 'pay') {
    const home = { door: '/attendance', trainer: '/training', me: '/members', pay: '/payments' }[page];
    const signedMember = page === 'me' && !!readMember();
    const hint = {
      door: 'The tablet at the entrance. Tap a sample card on the right, or type a member number, to see who gets in.',
      trainer: 'A coach’s phone. Mark today’s sessions done, take class attendance, open a client, check earnings.',
      me: signedMember ? 'Try the QR card, Renew, booking a class and Progress. Sign out is under Account.' : 'What a member sees on their phone. Open one of the sample members below, no code needed.',
      pay: 'The page a member opens from a WhatsApp reminder link. Pick a method and pay; the dashboard updates live.',
    }[page];
    const view = page === 'door' ? <Door onExit={() => go(session ? home : '/login')} />
      : page === 'trainer' ? <TrainerView trainerId={route[1] ?? ''} onExit={() => go(session ? home : '/login')} />
      : page === 'me' ? <MemberApp tab={route[1]} go={go} />
      : <PayPage memberNo={route[1] ?? ''} />;
    return (
      <div className={`vw vw-${page}`}>
        <ViewBar kind={page} hint={hint} go={go} trainerId={route[1] && page === 'trainer' ? route[1] : m.doc.trainers[0]!.id}
          back={session ? 'Back to dashboard' : 'Back to sign-in'} onBack={() => go(session ? home : '/login')} />
        {view}
      </div>
    );
  }
  // everything else is the staff dashboard: pick a role first
  if (!session) return <Login onPick={pick => {
    if (pick.kind === 'staff') { writeSession(pick.session); setSession(pick.session); go(route[0] && route[0] !== 'login' ? `/${route.join('/')}` : '/dashboard'); }
    else go(pick.path);
  }} />;

  return (
    <Shell
      brand={<Brand />}
      nav={nav}
      active={page}
      onNavigate={id => go(`/${id}`)}
      user={owner
        ? { name: session.name, role: 'Owner · demo', initials: 'OW', color: '#0B4FC4' }
        : { name: session.name, role: 'Front desk · demo', initials: 'SH', color: '#1E3A66' }}
      onLogout={() => { writeSession(null); setSession(null); setOpenMember(null); go('/dashboard'); }}
      banner={<DemoBar />}
    >
      {body}
      {openMember && <MemberDrawer memberId={openMember} onClose={() => setOpenMember(null)} />}
    </Shell>
  );
}

function OwnerOnly({ title }: { title: string }) {
  return (
    <Page title={title}>
      <Empty icon="settings">Only the owner can open {title.toLowerCase()}. Sign out and choose Owner to see it.</Empty>
    </Page>
  );
}

function Soon({ title }: { title: string }) {
  return (
    <Page title={title}>
      <Empty icon="clock">This screen is being built in the next step of the FitLife demo.</Empty>
    </Page>
  );
}
