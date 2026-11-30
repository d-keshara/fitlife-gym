// Demo sign-in: pick a role, no password. Owner and front desk open the
// dashboard (only the owner sees reports and settings); trainer, member and
// door tablet open their own full-screen views.

import { useState } from 'react';
import { Icon, type IconName } from '@demo/shell';
import { useModel } from '../model.tsx';
import type { StaffSession } from '../session.ts';
import { Brand } from '../parts/Brand.tsx';

export type LoginPick = { kind: 'staff'; session: StaffSession } | { kind: 'view'; path: string };

export function Login({ onPick }: { onPick: (p: LoginPick) => void }) {
  const m = useModel();
  const [trainer, setTrainer] = useState(m.doc.trainers[0]!.id);
  const t = m.trainerById.get(trainer)!;
  const row = (icon: IconName, color: string, title: string, note: string, go: () => void) => (
    <button onClick={go}>
      <span className="ri" style={{ background: color }}><Icon name={icon} /></span>
      <span><b>{title}</b><small>{note}</small></span>
      <Icon name="arrow" />
    </button>
  );

  return (
    <div className="login">
      <div className="login-box">
        <Brand dark />
        <h1>Sign in to FitLife</h1>
        <p>A demo of a gym management system. Sample data resets every day. Pick a role: no password needed.</p>
        <div className="roles">
          {row('grid', '#0B4FC4', 'Owner', 'Everything, including reports, prices, hours and settings',
            () => onPick({ kind: 'staff', session: { role: 'owner', name: 'Gym owner' } }))}
          {row('students', '#1E3A66', 'Front desk · Shanika', 'Members, payments, renewals, door and classes',
            () => onPick({ kind: 'staff', session: { role: 'desk', name: 'Shanika' } }))}
          <div className="role-t">
            {row('dumbbell', '#0CA678', `Trainer · ${t.name}`, 'Today’s sessions and classes, clients, earnings (phone view)',
              () => onPick({ kind: 'view', path: `/trainer/${t.id}` }))}
            <div className="role-pick">
              {m.doc.trainers.map(x => (
                <button key={x.id} className={x.id === trainer ? 'on' : ''} onClick={() => setTrainer(x.id)}>{x.name.split(' ')[0]}</button>
              ))}
            </div>
          </div>
          {row('phone', '#E8590C', 'Member app', 'Card with QR, renew online, book classes, progress',
            () => onPick({ kind: 'view', path: '/me' }))}
          {row('door', '#12B5D6', 'Door tablet', 'Full-screen check-in at the entrance',
            () => onPick({ kind: 'view', path: '/door' }))}
        </div>
        <div className="login-foot">
          <a href="../">Public website</a><a href="../join.html">Join form</a><a href="#/pay/FL-0001">Pay-by-link page</a>
        </div>
      </div>
    </div>
  );
}
