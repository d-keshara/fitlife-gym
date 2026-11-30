// The member's phone app: door card with QR, days left, renew and pay online,
// class booking, personal training, body progress, receipts and freeze.

import { useMemo, useState, type ReactNode } from 'react';
import { Avatar, Button, Icon, Pill, initialsOf, useToast } from '@demo/shell';
import { addDays, weekday } from '@demo/engine-membership';
import {
  activeBookings, canBookClass, canCancel, minutes, ptUsage, renewalStart, slotOn, termEndDate,
} from '@demo/engine-gym';
import { store } from '../../data/store.ts';
import { useModel } from '../model.tsx';
import { avatarColor, dateLabel, lkr, methodLabel, relDay, stateLabel, stateTone, statusNote, timeLabel } from '../format.ts';
import { Brand } from '../parts/Brand.tsx';
import { QrCode } from '../parts/QrCode.tsx';
import { Checkout } from '../parts/Checkout.tsx';
import { LineArea } from '../parts/charts.tsx';
import { FreezeDialog } from '../parts/dialogs.tsx';
import { ReceiptDialog } from '../parts/Receipt.tsx';
import { BookPtDialog } from './Training.tsx';
import { CLASS_COLOR } from './Classes.tsx';

const KEY = 'fitlife.member';
export const readMember = () => { try { return localStorage.getItem(KEY); } catch { return null; } };
const writeMember = (id: string | null) => { try { if (id) localStorage.setItem(KEY, id); else localStorage.removeItem(KEY); } catch { /* ignore */ } };

type Tab = 'home' | 'classes' | 'training' | 'progress' | 'account';
const DAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export function MemberApp({ tab, go }: { tab?: string; go: (p: string) => void }) {
  const m = useModel();
  const [memberId, setMemberId] = useState<string | null>(() => {
    const id = readMember();
    return id && m.memberById.has(id) ? id : null;
  });
  if (!memberId) return <SignIn onIn={id => { writeMember(id); setMemberId(id); go('/me/home'); }} />;
  return <App memberId={memberId} tab={(tab as Tab) || 'home'} go={go} onOut={() => { writeMember(null); setMemberId(null); go('/me'); }} />;
}

/* ------------------------------------------------------------ sign in */

function SignIn({ onIn }: { onIn: (id: string) => void }) {
  const m = useModel();
  const toast = useToast();
  const [code, setCode] = useState('');
  const st = m.statusOf;
  const pick = (test: (id: string) => boolean) => m.doc.members.find(x => x.status === 'active' && test(x.id));
  const demos = [
    { label: 'Has a trainer and progress', x: pick(id => st(id).state === 'active' && m.doc.ptPurchases.some(p => p.memberId === id && p.expiresOn >= m.today) && m.doc.bodyLogs.filter(b => b.memberId === id).length > 2) },
    { label: 'Membership ends this week', x: pick(id => st(id).state === 'expiring' && m.planById.get(st(id).planId ?? '')?.access === 'full') },
    { label: 'Expired, needs to renew', x: pick(id => st(id).state === 'grace' || st(id).state === 'expired') },
  ].filter(d => d.x);
  return (
    <div className="ma ma-in">
      <div className="ma-in-box">
        <Brand dark />
        <h1>Member app</h1>
        <p className="muted">Sign in with your mobile number or FL number. We send a one-time code by SMS.</p>
        <form onSubmit={e => {
          e.preventDefault();
          const s = code.replace(/\s/g, '').toUpperCase();
          const x = m.doc.members.find(y => y.memberNo.toUpperCase() === s || y.phone.replace(/\s/g, '') === s);
          if (x) { toast('Demo: code accepted without SMS'); onIn(x.id); } else toast('No member with that number', 'err');
        }}>
          <input value={code} onChange={e => setCode(e.target.value)} placeholder="07X XXX XXXX or FL-0123" inputMode="text" />
          <button type="submit">Send code</button>
        </form>
        <p className="ma-or">Demo: open as a sample member</p>
        <div className="ma-demos">
          {demos.map(d => (
            <button key={d.x!.id} onClick={() => onIn(d.x!.id)}>
              <Avatar initials={initialsOf(d.x!.name)} color={avatarColor(d.x!.id)} size={36} />
              <span><b>{d.x!.name}</b><small>{d.label}</small></span>
              <Icon name="arrow" size={16} />
            </button>
          ))}
        </div>
        <p className="muted small">Not a member? <a href="../#join">Join online</a></p>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------ app */

function App({ memberId, tab, go, onOut }: { memberId: string; tab: Tab; go: (p: string) => void; onOut: () => void }) {
  const m = useModel();
  const member = m.memberById.get(memberId)!;
  const tabs: [Tab, string, 'home' | 'calendar' | 'dumbbell' | 'reports' | 'user'][] = [
    ['home', 'Home', 'home'], ['classes', 'Classes', 'calendar'], ['training', 'Training', 'dumbbell'], ['progress', 'Progress', 'reports'], ['account', 'Account', 'user'],
  ];
  let body: ReactNode;
  switch (tab) {
    case 'classes': body = <ClassesTab memberId={memberId} />; break;
    case 'training': body = <TrainingTab memberId={memberId} />; break;
    case 'progress': body = <ProgressTab memberId={memberId} />; break;
    case 'account': body = <AccountTab memberId={memberId} onOut={onOut} />; break;
    default: body = <HomeTab memberId={memberId} go={go} />;
  }
  return (
    <div className="ma">
      <header className="ma-top">
        <Brand />
        <span className="ma-hi">{member.name.split(' ')[0]}</span>
      </header>
      <main className="ma-body">{body}</main>
      <nav className="ma-nav">
        {tabs.map(([id, label, icon]) => (
          <button key={id} className={tab === id ? 'on' : ''} onClick={() => go(`/me/${id}`)}><Icon name={icon} size={20} /><span>{label}</span></button>
        ))}
      </nav>
    </div>
  );
}

/* ------------------------------------------------------------ home */

function HomeTab({ memberId, go }: { memberId: string; go: (p: string) => void }) {
  const m = useModel();
  const member = m.memberById.get(memberId)!;
  const s = m.statusOf(memberId);
  const plan = s.planId ? m.planById.get(s.planId) : undefined;
  const owed = m.owed(memberId);
  const [renewing, setRenewing] = useState(false);
  const [paying, setPaying] = useState(false);
  const nextClass = m.doc.bookings.filter(b => b.memberId === memberId && b.status === 'booked' && b.date >= m.today)
    .sort((a, b) => a.date.localeCompare(b.date) || minutes(slotOn(m.classById.get(a.classId)!, a.date)?.start ?? '0:0') - minutes(slotOn(m.classById.get(b.classId)!, b.date)?.start ?? '0:0'))[0];
  const nextPt = m.doc.ptSessions.filter(x => x.memberId === memberId && x.status === 'booked' && x.at >= `${m.today}T${m.time}`).sort((a, b) => a.at.localeCompare(b.at))[0];
  const visits = m.doc.checkins.filter(c => c.memberId === memberId && c.result !== 'denied' && c.at >= addDays(m.today, -29)).length;
  const total = s.startsOn && s.expiresOn ? Math.max(1, (Date.parse(s.expiresOn) - Date.parse(s.startsOn)) / 86_400_000) : 1;
  const left = Math.max(0, Math.min(1, s.daysLeft / total));
  const needsRenew = s.state === 'expiring' || s.state === 'grace' || s.state === 'expired';

  return <>
    <section className={`ma-card ${s.state}`}>
      <div className="ma-card-top">
        <div>
          <small>FitLife Club · member card</small>
          <b>{member.name}</b>
          <span>{member.memberNo} · {plan?.name ?? 'No plan'}{plan?.access === 'offpeak' ? ' (weekdays 9–4)' : ''}</span>
        </div>
        <Pill tone={stateTone(s.state)}>{stateLabel[s.state]}</Pill>
      </div>
      <div className="ma-qr"><QrCode value={member.memberNo} size={170} dark="#0B1B33" /></div>
      <p className="ma-qr-note">Show this at the door</p>
      <div className="ma-left">
        <span><b>{s.state === 'frozen' ? 'Frozen' : s.daysLeft >= 0 ? `${s.daysLeft} days left` : 'Expired'}</b>{s.expiresOn && <> · {s.daysLeft >= 0 ? 'until' : 'ended'} {dateLabel(s.expiresOn, true)}</>}</span>
        <i><em style={{ width: `${left * 100}%` }} /></i>
      </div>
    </section>

    {owed > 0 && (
      <button className="ma-alert due" onClick={() => setPaying(true)}>
        <Icon name="card" /><span><b>{lkr(owed)} to pay</b><small>Tap to pay online with card or LankaQR</small></span><Icon name="right" size={16} />
      </button>
    )}
    {needsRenew && owed === 0 && (
      <button className="ma-alert" onClick={() => setRenewing(true)}>
        <Icon name="refresh" /><span><b>{s.state === 'expiring' ? `Renew before ${dateLabel(s.expiresOn!)}` : 'Renew your membership'}</b><small>{statusNote(s)} · pay online in a minute</small></span><Icon name="right" size={16} />
      </button>
    )}

    <section className="ma-sec">
      <h3>Coming up</h3>
      {nextClass && (() => {
        const c = m.classById.get(nextClass.classId)!;
        return <button className="ma-row" onClick={() => go('/me/classes')}><i style={{ background: CLASS_COLOR[c.id] }} /><span><b>{c.name}</b><small>{relDay(nextClass.date, m.today)} at {timeLabel(slotOn(c, nextClass.date)!.start)} · {c.room}</small></span></button>;
      })()}
      {nextPt && <button className="ma-row" onClick={() => go('/me/training')}><i style={{ background: '#0B4FC4' }} /><span><b>PT with {m.trainerById.get(nextPt.trainerId)?.name.split(' ')[0]}</b><small>{relDay(nextPt.at, m.today)} at {timeLabel(nextPt.at.slice(11, 16))}</small></span></button>}
      {!nextClass && !nextPt && <button className="ma-row" onClick={() => go('/me/classes')}><i style={{ background: '#CBD5E1' }} /><span><b>Nothing booked</b><small>Book Zumba, CrossFit or yoga</small></span></button>}
    </section>

    <section className="ma-stats">
      <div><b>{visits}</b><small>visits in 30 days</small></div>
      <div><b>{m.doc.bookings.filter(b => b.memberId === memberId && b.status === 'attended').length}</b><small>classes attended</small></div>
      <div><b>{dateLabel(member.joinedOn, true).split(' ').slice(1).join(' ')}</b><small>member since</small></div>
    </section>

    {renewing && <RenewSheet memberId={memberId} onClose={() => setRenewing(false)} />}
    {paying && <PayOwed memberId={memberId} onClose={() => setPaying(false)} />}
  </>;
}

export function RenewSheet({ memberId, onClose }: { memberId: string; onClose: () => void }) {
  const m = useModel();
  const toast = useToast();
  const s = m.statusOf(memberId);
  const plans = m.doc.plans.filter(p => p.active);
  const [planId, setPlanId] = useState(s.planId && plans.some(p => p.id === s.planId) ? s.planId : 'monthly');
  const [checkout, setCheckout] = useState(false);
  const plan = m.planById.get(planId)!;
  const start = renewalStart(s, m.today, m.doc.settings);
  const end = termEndDate(start, plan.months);
  const first = !m.doc.terms.some(t => t.memberId === memberId);
  const amount = plan.price + (first ? plan.joiningFee : 0);
  return (
    <div className="co-ov" onMouseDown={e => e.target === e.currentTarget && onClose()}>
      <div className="co">
        <header><b className="ink">Renew membership</b><button onClick={onClose} aria-label="Close"><Icon name="x" /></button></header>
        <div className="ma-plans">
          {plans.map(p => (
            <button key={p.id} className={p.id === planId ? 'on' : ''} onClick={() => setPlanId(p.id)}>
              <b>{p.name}</b><span>{lkr(p.price)}</span>{p.months > 1 && <small>{lkr(Math.round(p.price / p.months / 100) * 100)} a month</small>}{p.access === 'offpeak' && <small>Weekdays 9 am – 4 pm</small>}
            </button>
          ))}
        </div>
        <p className="co-note" style={{ textAlign: 'left' }}>{dateLabel(start, true)} – {dateLabel(end, true)}{start > m.today ? ' · starts after your current plan, no days lost' : ''}</p>
        <button className="co-pay" onClick={() => setCheckout(true)}>Continue to pay {lkr(amount)}</button>
      </div>
      {checkout && (
        <Checkout amount={amount} what={`${plan.name} membership`} onClose={() => setCheckout(false)}
          onPay={async method => {
            const r = await store.renewMembership({ memberId, planId, pay: { method, receivedBy: 'Online (PayHere)' } });
            return { receiptNo: r.payment!.receiptNo };
          }}
          onPaid={no => { toast(`Renewed to ${dateLabel(end, true)}. Receipt ${no} sent on WhatsApp.`); onClose(); }} />
      )}
    </div>
  );
}

function PayOwed({ memberId, onClose }: { memberId: string; onClose: () => void }) {
  const m = useModel();
  const toast = useToast();
  const open = m.chargesOf(memberId).filter(b => b.balance > 0);
  const total = open.reduce((t, b) => t + b.balance, 0);
  return (
    <Checkout amount={total} what={open.map(b => b.charge.label.split(' (')[0]).join(', ')} onClose={onClose}
      onPay={async method => {
        const p = await store.recordPayment({ memberId, method, receivedBy: 'Online (PayHere)', chargeIds: open.map(b => b.charge.id) });
        return { receiptNo: p.receiptNo };
      }}
      onPaid={no => { toast(`Paid. Receipt ${no} sent on WhatsApp.`); onClose(); }} />
  );
}

/* ------------------------------------------------------------ classes */

function ClassesTab({ memberId }: { memberId: string }) {
  const m = useModel();
  const toast = useToast();
  const [day, setDay] = useState(m.today);
  const member = m.memberById.get(memberId)!;
  const s = m.statusOf(memberId);
  const plan = s.planId ? m.planById.get(s.planId) : undefined;
  const now = `${m.today}T${m.time}`;
  const days = Array.from({ length: 7 }, (_, i) => addDays(m.today, i));
  const list = m.doc.classes.map(c => ({ c, slot: slotOn(c, day) })).filter(x => x.slot).sort((a, b) => minutes(a.slot!.start) - minutes(b.slot!.start));
  const mine = m.doc.bookings.filter(b => b.memberId === memberId && b.status === 'booked' && b.date >= m.today).sort((a, b) => a.date.localeCompare(b.date));

  return <>
    <div className="ma-days">
      {days.map(d => (
        <button key={d} className={d === day ? 'on' : ''} onClick={() => setDay(d)}>
          <small>{d === m.today ? 'Today' : DAY[weekday(d)]}</small><b>{Number(d.slice(8))}</b>
          {mine.some(b => b.date === d) && <i />}
        </button>
      ))}
    </div>
    <section className="ma-sec">
      {list.map(({ c, slot }) => {
        const booking = mine.find(b => b.classId === c.id && b.date === day);
        const n = activeBookings(c.id, day, m.doc.bookings).length;
        const check = canBookClass({ cls: c, date: day, member, status: s, plan, bookings: m.doc.bookings, now, settings: m.doc.settings });
        const trainer = m.trainerById.get(c.trainerId);
        return (
          <div key={c.id} className="ma-class" style={{ borderLeftColor: CLASS_COLOR[c.id] }}>
            <div>
              <small>{timeLabel(slot!.start)} – {timeLabel(slot!.end)}</small>
              <b>{c.name}</b>
              <span>{trainer?.name.split(' ')[0]} · {c.room} · {c.capacity - n} place{c.capacity - n === 1 ? '' : 's'} left</span>
              {!booking && !check.ok && <em>{check.reason}</em>}
            </div>
            {booking
              ? <Button className="sm" onClick={async () => {
                const can = canCancel(booking, c, now, m.doc.settings);
                if (!can.ok) { toast(can.reason, 'err'); return; }
                await store.cancelBooking(booking.id); toast(`${c.name} cancelled`);
              }}>Booked · cancel</Button>
              : <Button kind="fill" className="sm" disabled={!check.ok} onClick={async () => {
                try { await store.bookClass({ classId: c.id, date: day, memberId }); toast(`Booked ${c.name}. See you there!`); }
                catch (e) { toast((e as Error).message, 'err'); }
              }}>Book</Button>}
          </div>
        );
      })}
      {!list.length && <p className="muted small">No classes on this day.</p>}
    </section>
    {mine.length > 0 && (
      <section className="ma-sec">
        <h3>My bookings</h3>
        {mine.map(b => {
          const c = m.classById.get(b.classId)!;
          return <div key={b.id} className="ma-row"><i style={{ background: CLASS_COLOR[c.id] }} /><span><b>{c.name}</b><small>{relDay(b.date, m.today)} at {timeLabel(slotOn(c, b.date)!.start)}</small></span></div>;
        })}
        <p className="muted small">Cancel at least 2 hours before. Three missed classes in 30 days pause booking for a week.</p>
      </section>
    )}
  </>;
}

/* ------------------------------------------------------------ training */

function TrainingTab({ memberId }: { memberId: string }) {
  const m = useModel();
  const toast = useToast();
  const [book, setBook] = useState<string | null>(null);
  const [buy, setBuy] = useState<{ trainerId: string; packageId: string } | null>(null);
  const [trainerId, setTrainerId] = useState(m.doc.trainers[0]!.id);
  const purchases = m.doc.ptPurchases.filter(p => p.memberId === memberId).sort((a, b) => b.boughtOn.localeCompare(a.boughtOn));
  const active = purchases.filter(p => p.expiresOn >= m.today);
  const upcoming = m.doc.ptSessions.filter(s => s.memberId === memberId && s.status === 'booked' && s.at >= `${m.today}T${m.time}`).sort((a, b) => a.at.localeCompare(b.at));

  return <>
    {active.map(p => {
      const u = ptUsage(p, m.doc.ptSessions);
      const t = m.trainerById.get(p.trainerId)!;
      return (
        <section key={p.id} className="ma-pt">
          <header><Avatar initials={initialsOf(t.name)} color={avatarColor(t.id)} size={40} /><div><b>{t.name}</b><small>{t.specialities.join(' · ')}</small></div></header>
          <div className="ma-pt-n"><b>{u.left}</b><span>left to book{u.booked ? ` · ${u.booked} booked` : ''} · {u.used} done of {p.sessions}<small>use by {dateLabel(p.expiresOn, true)}</small></span></div>
          <Button kind="fill" disabled={u.left === 0} onClick={() => setBook(p.id)}>Book a session</Button>
        </section>
      );
    })}
    {upcoming.length > 0 && (
      <section className="ma-sec">
        <h3>Booked sessions</h3>
        {upcoming.map(x => (
          <div key={x.id} className="ma-row">
            <i style={{ background: '#0B4FC4' }} />
            <span><b>{relDay(x.at, m.today)} at {timeLabel(x.at.slice(11, 16))}</b><small>with {m.trainerById.get(x.trainerId)?.name}</small></span>
            <button className="link muted" onClick={async () => {
              if (Date.parse(`${x.at}:00Z`) - Date.parse(`${m.today}T${m.time}:00Z`) < 2 * 3600_000) { toast('Cancel at least 2 hours before', 'err'); return; }
              await store.setPtStatus(x.id, 'cancelled'); toast('Session cancelled. The session goes back to your package.');
            }}>Cancel</button>
          </div>
        ))}
      </section>
    )}
    <section className="ma-sec">
      <h3>{active.length ? 'Buy more sessions' : 'Train with a coach'}</h3>
      <div className="ma-trainers">
        {m.doc.trainers.map(t => (
          <button key={t.id} className={t.id === trainerId ? 'on' : ''} onClick={() => setTrainerId(t.id)}>
            <Avatar initials={initialsOf(t.name)} color={avatarColor(t.id)} size={34} /><b>{t.name.split(' ')[0]}</b><small>{t.specialities[0]}</small>
          </button>
        ))}
      </div>
      {m.doc.ptPackages.map(p => (
        <div key={p.id} className="ma-row">
          <span><b>{p.name}</b><small>{lkr(p.price)} · use within {p.validDays} days</small></span>
          <Button className="sm" onClick={() => setBuy({ trainerId, packageId: p.id })}>Buy</Button>
        </div>
      ))}
    </section>
    {book && <BookPtDialog purchaseId={book} onClose={() => setBook(null)} />}
    {buy && (() => {
      const pkg = m.doc.ptPackages.find(p => p.id === buy.packageId)!;
      const t = m.trainerById.get(buy.trainerId)!;
      return (
        <Checkout amount={pkg.price} what={`PT ${pkg.name} with ${t.name.split(' ')[0]}`} onClose={() => setBuy(null)}
          onPay={async method => {
            const { charge } = await store.buyPt({ memberId, trainerId: buy.trainerId, packageId: buy.packageId });
            const pay = await store.recordPayment({ memberId, method, receivedBy: 'Online (PayHere)', chargeIds: [charge.id] });
            return { receiptNo: pay.receiptNo };
          }}
          onPaid={no => { toast(`${pkg.name} with ${t.name.split(' ')[0]} added. Receipt ${no}.`); setBuy(null); }} />
      );
    })()}
  </>;
}

/* ------------------------------------------------------------ progress */

function ProgressTab({ memberId }: { memberId: string }) {
  const m = useModel();
  const toast = useToast();
  const member = m.memberById.get(memberId)!;
  const logs = m.doc.bodyLogs.filter(b => b.memberId === memberId).sort((a, b) => a.date.localeCompare(b.date));
  const weeks = useMemo(() => Array.from({ length: 4 }, (_, i) => {
    const from = addDays(m.today, -7 * (4 - i) + 1), to = addDays(from, 6);
    return m.doc.checkins.filter(c => c.memberId === memberId && c.result !== 'denied' && c.at.slice(0, 10) >= from && c.at.slice(0, 10) <= to).length;
  }), [m, memberId]);
  const first = logs[0], last = logs.at(-1);

  return <>
    <section className="ma-sec">
      <h3>Visits per week</h3>
      <div className="ma-weeks">
        {weeks.map((n, i) => <div key={i}><i style={{ height: `${Math.min(100, n / 6 * 100)}%` }} /><b>{n}</b><small>{i === 3 ? 'This week' : `${3 - i} wk ago`}</small></div>)}
      </div>
      <p className="muted small">{weeks[3]! >= 3 ? 'Great consistency. Keep it up!' : 'Aim for 3 visits a week for steady progress.'}</p>
    </section>
    {member.bodyConsent ? (
      logs.length ? (
        <section className="ma-sec">
          <h3>Weight</h3>
          {logs.length > 1 && <div className="ma-chart"><LineArea points={logs.map(l => ({ label: dateLabel(l.date), value: l.weightKg }))} color="#0E9F6E" lastLabel={`${last!.weightKg} kg`} /></div>}
          <div className="ma-body-stats">
            <div><small>Weight</small><b>{last!.weightKg} kg</b><em className={last!.weightKg <= first!.weightKg ? 'up' : ''}>{(last!.weightKg - first!.weightKg).toFixed(1)} kg</em></div>
            {last!.bodyFatPct && <div><small>Body fat</small><b>{last!.bodyFatPct}%</b><em className="up">{(last!.bodyFatPct - (first!.bodyFatPct ?? last!.bodyFatPct)).toFixed(1)}%</em></div>}
            {last!.waistCm && <div><small>Waist</small><b>{last!.waistCm} cm</b><em className="up">{last!.waistCm - (first!.waistCm ?? last!.waistCm)} cm</em></div>}
          </div>
          <p className="muted small">Measured by your trainer · last check {relDay(last!.date, m.today)}. Only you and your trainer see this.</p>
        </section>
      ) : <section className="ma-sec"><p className="muted">No measurements yet. Your trainer adds them at your check-ins.</p></section>
    ) : (
      <section className="ma-sec">
        <h3>Body progress</h3>
        <p className="muted">Let your trainer record your weight and measurements so you can see your progress here. Private: only you and your trainer see it.</p>
        <Button kind="fill" onClick={async () => { await store.saveMember({ ...member, bodyConsent: true }); toast('Thanks! Your trainer can now add measurements.'); }}>Allow progress tracking</Button>
      </section>
    )}
  </>;
}

/* ------------------------------------------------------------ account */

function AccountTab({ memberId, onOut }: { memberId: string; onOut: () => void }) {
  const m = useModel();
  const member = m.memberById.get(memberId)!;
  const s = m.statusOf(memberId);
  const plan = s.planId ? m.planById.get(s.planId) : undefined;
  const [receipt, setReceipt] = useState<string | null>(null);
  const [freeze, setFreeze] = useState(false);
  const pays = m.doc.payments.filter(p => p.memberId === memberId && !p.voidedAt).sort((a, b) => b.at.localeCompare(a.at));
  const visits = m.doc.checkins.filter(c => c.memberId === memberId).sort((a, b) => b.at.localeCompare(a.at)).slice(0, 8);
  const canFreeze = !!plan?.freezeDaysPerYear && (s.state === 'active' || s.state === 'expiring');
  return <>
    <section className="ma-sec ma-profile">
      <Avatar initials={initialsOf(member.name)} color={avatarColor(member.id)} size={52} />
      <div><b>{member.name}</b><small>{member.memberNo} · {member.phone}</small>{member.emergency && <small>Emergency: {member.emergency.name}</small>}</div>
    </section>
    <section className="ma-sec">
      <h3>Membership</h3>
      <div className="ma-row"><span><b>{plan?.name ?? 'No plan'}</b><small>{statusNote(s)}{s.expiresOn ? ` · until ${dateLabel(s.expiresOn, true)}` : ''}</small></span><Pill tone={stateTone(s.state)}>{stateLabel[s.state]}</Pill></div>
      <Button disabled={!canFreeze} onClick={() => setFreeze(true)}>{canFreeze ? 'Freeze my membership (travel, injury)' : 'Freezing: 3, 6 and 12 month plans only'}</Button>
    </section>
    <section className="ma-sec">
      <h3>Receipts</h3>
      {pays.slice(0, 6).map(p => (
        <button key={p.id} className="ma-row" onClick={() => setReceipt(p.id)}>
          <span><b>{lkr(p.amount)}</b><small>{dateLabel(p.at, true)} · {methodLabel[p.method]} · {p.receiptNo}</small></span><Icon name="right" size={16} />
        </button>
      ))}
      {!pays.length && <p className="muted small">No payments yet.</p>}
    </section>
    <section className="ma-sec">
      <h3>Recent visits</h3>
      {visits.map(v => <div key={v.id} className="ma-row"><i className={`dot ${v.result}`} /><span><b>{relDay(v.at, m.today)}, {timeLabel(v.at.slice(11, 16))}</b><small>{v.reason}</small></span></div>)}
    </section>
    <Button kind="ghost" onClick={onOut}>Sign out</Button>
    {receipt && <ReceiptDialog paymentId={receipt} onClose={() => setReceipt(null)} />}
    {freeze && <FreezeDialog memberId={memberId} onClose={() => setFreeze(false)} />}
  </>;
}
