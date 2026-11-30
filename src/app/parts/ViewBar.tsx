// Slim bar above the full-screen views (member app, trainer phone, door
// tablet, pay link). These run outside the dashboard, so the bar gives a way
// back, says which screen this is, and what to try on it.

import { Icon, type IconName } from '@demo/shell';

export type ViewKind = 'me' | 'trainer' | 'door' | 'pay';

const VIEWS: Record<ViewKind, { icon: IconName; color: string; title: string; path: string }> = {
  me: { icon: 'phone', color: '#E8590C', title: 'Member app', path: '/me' },
  trainer: { icon: 'dumbbell', color: '#0CA678', title: 'Trainer phone', path: '/trainer/' },
  door: { icon: 'door', color: '#12B5D6', title: 'Door tablet', path: '/door' },
  pay: { icon: 'card', color: '#0B4FC4', title: 'Pay-by-link page', path: '/pay/FL-0001' },
};

export function ViewBar({ kind, hint, back, onBack, go, trainerId }: {
  kind: ViewKind; hint: string; back: string; onBack: () => void; go: (p: string) => void; trainerId: string;
}) {
  const v = VIEWS[kind];
  return (
    <div className="vbar">
      <button className="vbar-back" onClick={onBack}><Icon name="left" size={15} />{back}</button>
      <span className="vbar-what">
        <i style={{ background: v.color }}><Icon name={v.icon} size={13} /></i>
        <b>{v.title}</b>
        <span>{hint}</span>
      </span>
      <span className="vbar-sw">
        <small>Other screens</small>
        {(Object.keys(VIEWS) as ViewKind[]).filter(k => k !== kind).map(k => (
          <button key={k} onClick={() => go(k === 'trainer' ? `/trainer/${trainerId}` : VIEWS[k].path)}>
            <Icon name={VIEWS[k].icon} size={13} />{VIEWS[k].title}
          </button>
        ))}
      </span>
    </div>
  );
}
