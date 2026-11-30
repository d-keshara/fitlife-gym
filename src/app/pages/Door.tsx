// The tablet at the entrance. Members scan their QR card; the screen answers
// with a big green (welcome), amber (grace: renew today) or red (stopped)
// card and a short sound. Works with the camera, a USB card scanner (types
// the number and Enter) or the keyboard.

import { useCallback, useEffect, useRef, useState } from 'react';
import { Icon } from '@demo/shell';
import { colomboNow } from '@demo/engine-membership';
import { clock, describeWindow, inAnyWindow, windowAt, type CheckInResult } from '@demo/engine-gym';
import { store } from '../../data/store.ts';
import { useModel } from '../model.tsx';
import { dateLabel, longDate, timeLabel } from '../format.ts';
import { Scanner } from '../parts/Scanner.tsx';
import { Brand } from '../parts/Brand.tsx';

interface Shown {
  result: CheckInResult;
  name: string;
  memberNo?: string;
  plan?: string;
  reason: string;
  until?: string;
}

export function Door({ onExit }: { onExit: () => void }) {
  const m = useModel();
  const [shown, setShown] = useState<Shown | null>(null);
  const [code, setCode] = useState('');
  const [now, setNow] = useState(colomboNow());
  const input = useRef<HTMLInputElement>(null);
  const hideTimer = useRef(0);
  const settings = m.doc.settings;

  useEffect(() => {
    const t = setInterval(() => setNow(colomboNow()), 15_000);
    return () => clearInterval(t);
  }, []);
  // keep the hidden input focused so a USB scanner always types into it
  useEffect(() => {
    const keep = () => { if (!document.querySelector('.ov')) input.current?.focus(); };
    keep();
    const t = setInterval(keep, 1500);
    return () => clearInterval(t);
  }, []);

  const scan = useCallback(async (raw: string) => {
    const r = await store.checkIn(raw.trim());
    const plan = r.status?.planId ? m.planById.get(r.status.planId)?.name : undefined;
    setShown({
      result: r.decision.result, name: r.member?.name ?? 'Unknown card', memberNo: r.member?.memberNo, plan,
      reason: r.decision.reason, until: r.status?.expiresOn,
    });
    beep(r.decision.result);
    clearTimeout(hideTimer.current);
    hideTimer.current = window.setTimeout(() => setShown(null), r.decision.result === 'allowed' ? 4000 : 7000);
  }, [m.planById]);

  const today = m.doc.checkins.filter(c => c.at.startsWith(now.date));
  const inside = today.filter(c => c.result !== 'denied').length;
  const recent = [...today].sort((a, b) => b.at.localeCompare(a.at)).slice(0, 7);
  const open = inAnyWindow(settings.open, now.date, now.time);
  const ladies = windowAt(settings.ladiesOnly, now.date, now.time);
  const samples = useSamples();

  return (
    <div className="door">
      <header className="door-top">
        <Brand />
        <span className={`door-open ${open ? 'on' : ''}`}><i />{open ? 'Open' : 'Closed'}</span>
        {ladies && <span className="door-ladies">Ladies-only hours until {clock(ladies.end)}</span>}
        <span className="sp" />
        <span className="door-clock"><b>{timeLabel(now.time)}</b>{longDate(now.date)}</span>
      </header>

      <main className="door-main">
        <section className={`door-card ${shown ? shown.result : 'idle'}`} aria-live="assertive">
          {shown ? <>
            <div className="door-icon"><Icon name={shown.result === 'allowed' ? 'check' : shown.result === 'grace' ? 'alert' : 'x'} size={54} /></div>
            <h1>{shown.result === 'allowed' ? `Welcome, ${shown.name.split(' ')[0]}!` : shown.result === 'grace' ? `Come in, ${shown.name.split(' ')[0]}` : shown.memberNo ? `Sorry, ${shown.name.split(' ')[0]}` : 'Card not recognised'}</h1>
            <p className="door-reason">{shown.reason}</p>
            {shown.memberNo && <p className="door-meta">{shown.name} · {shown.memberNo}{shown.plan ? ` · ${shown.plan}` : ''}{shown.until ? ` · until ${dateLabel(shown.until, true)}` : ''}</p>}
            {shown.result !== 'allowed' && <p className="door-help">Please see the front desk{shown.result === 'grace' ? ' to renew' : ''}.</p>}
          </> : <>
            <div className="door-icon"><Icon name="qr" size={54} /></div>
            <h1>Scan your FitLife card</h1>
            <p className="door-reason">Hold the QR code on your card or in the app up to the camera.</p>
            <p className="door-meta">{open ? `Open until ${clock(settings.open.find(w => inAnyWindow([w], now.date, now.time))?.end ?? '22:00')}` : 'The gym is closed now'} · {settings.ladiesOnly.map(describeWindow).join(' and ')} ladies only</p>
          </>}
        </section>

        <aside className="door-side">
          <Scanner onCode={scan} />
          <form onSubmit={e => { e.preventDefault(); if (code.trim()) { scan(code); setCode(''); } }} className="door-type">
            <input ref={input} value={code} onChange={e => setCode(e.target.value)} placeholder="Member number, e.g. FL-0123" aria-label="Member number" />
            <button type="submit">Check in</button>
          </form>
          <div className="door-stats"><b>{inside}</b><span>check-ins today</span></div>
          <div className="door-recent">
            {recent.map(c => {
              const mem = m.memberById.get(c.memberId);
              return <div key={c.id}><i className={`dot ${c.result}`} /><span>{mem?.name.split(' ')[0]} {mem?.name.split(' ')[1]?.[0]}.</span><em>{timeLabel(c.at.slice(11, 16))}</em></div>;
            })}
          </div>
          <div className="door-demo">
            <small>Demo: tap a sample card</small>
            <div>
              {samples.map(s => <button key={s.id} onClick={() => scan(s.memberNo)}>{s.label}<em>{s.memberNo}</em></button>)}
            </div>
          </div>
        </aside>
      </main>
    </div>
  );
}

/** A few members that show each kind of answer at the door right now. */
function useSamples() {
  const m = useModel();
  const pick = (label: string, test: (id: string) => boolean) => {
    const x = m.doc.members.find(mem => mem.status === 'active' && test(mem.id));
    return x ? [{ id: x.id + label, label, memberNo: x.memberNo }] : [];
  };
  const st = m.statusOf;
  const full = (id: string) => m.planById.get(st(id).planId ?? '')?.access === 'full';
  const now = colomboNow();
  const ladiesNow = !!windowAt(m.doc.settings.ladiesOnly, now.date, now.time);
  return [
    ...pick('Active member', id => st(id).state === 'active' && st(id).planId === 'annual'),
    ...pick('Expiring soon', id => st(id).state === 'expiring' && st(id).daysLeft > 0 && full(id)),
    ...pick('In grace', id => st(id).state === 'grace' && full(id)),
    ...pick('Expired', id => st(id).state === 'expired'),
    ...pick('Frozen', id => st(id).state === 'frozen'),
    ...pick('Off-peak plan', id => st(id).planId === 'offpeak' && (st(id).state === 'active' || st(id).state === 'expiring')),
    ...(ladiesNow ? pick('Man in ladies hours', id => m.memberById.get(id)!.gender === 'm' && st(id).state === 'active' && full(id)) : []),
  ];
}

let audio: AudioContext | null = null;
function beep(result: CheckInResult) {
  try {
    audio ??= new AudioContext();
    const notes = result === 'allowed' ? [880] : result === 'grace' ? [660, 660] : [300, 220];
    notes.forEach((f, i) => {
      const o = audio!.createOscillator();
      const g = audio!.createGain();
      o.frequency.value = f;
      o.type = 'sine';
      g.gain.setValueAtTime(0.0001, audio!.currentTime + i * 0.18);
      g.gain.exponentialRampToValueAtTime(0.25, audio!.currentTime + i * 0.18 + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, audio!.currentTime + i * 0.18 + 0.15);
      o.connect(g).connect(audio!.destination);
      o.start(audio!.currentTime + i * 0.18);
      o.stop(audio!.currentTime + i * 0.18 + 0.16);
    });
  } catch { /* no sound available */ }
}

