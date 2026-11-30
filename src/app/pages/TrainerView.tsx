// The trainer's phone: today's PT sessions and classes, their clients with
// body progress, and what they earned this month. Runs without the
// dashboard frame so it fits a phone.

import { useState } from 'react';
import { Avatar, Button, Field, Icon, Pill, initialsOf, useToast } from '@demo/shell';
import { addDays, addMonths } from '@demo/engine-membership';
import { activeBookings, ptCommission, ptUsage, slotOn } from '@demo/engine-gym';
import { store } from '../../data/store.ts';
import { useModel } from '../model.tsx';
import { avatarColor, dateLabel, lkr, longDate, month, relDay, timeLabel } from '../format.ts';
import { LineArea } from '../parts/charts.tsx';
import { Brand } from '../parts/Brand.tsx';

type Tab = 'today' | 'clients' | 'earnings';

export function TrainerView({ trainerId, onExit }: { trainerId: string; onExit: () => void }) {
  const m = useModel();
  const toast = useToast();
  const [tab, setTab] = useState<Tab>('today');
  const [client, setClient] = useState<string | null>(null);
  const [rosterOf, setRosterOf] = useState<string | null>(null);
  const t = m.trainerById.get(trainerId);
  if (!t) return <div className="tv"><p className="muted" style={{ padding: 20 }}>Trainer not found. <button className="link" onClick={onExit}>Back</button></p></div>;
  const { doc, today } = m;

  const sessions = doc.ptSessions.filter(s => s.trainerId === t.id && s.at.startsWith(today) && s.status !== 'cancelled').sort((a, b) => a.at.localeCompare(b.at));
  const classes = doc.classes.filter(c => c.trainerId === t.id && slotOn(c, today)).sort((a, b) => slotOn(a, today)!.start.localeCompare(slotOn(b, today)!.start));
  const purchases = doc.ptPurchases.filter(p => p.trainerId === t.id && p.expiresOn >= addDays(today, -14));
  const clients = [...new Set(purchases.map(p => p.memberId))].map(id => m.memberById.get(id)!).sort((a, b) => a.name.localeCompare(b.name));
  const earn = (period: string) => ptCommission(period, { trainers: [t], purchases: doc.ptPurchases, sessions: doc.ptSessions })[0]!;
  const thisMonth = earn(m.period);
  const lastMonth = earn(addMonths(m.period, -1));
  const doneThisMonth = doc.ptSessions.filter(s => s.trainerId === t.id && s.status === 'done' && s.at.startsWith(m.period)).sort((a, b) => b.at.localeCompare(a.at));

  return (
    <div className="tv">
      <header className="tv-top">
        <Brand />
      </header>
      <section className="tv-me">
        <Avatar initials={initialsOf(t.name)} color={avatarColor(t.id)} size={44} />
        <div><b>Hi {t.name.split(' ')[0]}</b><small>{longDate(today)}</small></div>
      </section>
      <nav className="tv-tabs">
        {(['today', 'clients', 'earnings'] as Tab[]).map(x => (
          <button key={x} className={tab === x ? 'on' : ''} onClick={() => { setTab(x); setClient(null); }}>{x === 'today' ? 'Today' : x === 'clients' ? 'Clients' : 'Earnings'}</button>
        ))}
      </nav>

      <main className="tv-body">
        {tab === 'today' && <>
          <h3>Personal training <span>{sessions.length}</span></h3>
          {sessions.map(s => {
            const x = m.memberById.get(s.memberId)!;
            const p = doc.ptPurchases.find(z => z.id === s.purchaseId)!;
            const u = ptUsage(p, doc.ptSessions);
            const due = s.at <= `${today}T${m.time}`;
            return (
              <div key={s.id} className="tv-card">
                <div className="tv-row">
                  <span className="tv-time">{timeLabel(s.at.slice(11, 16))}</span>
                  <button className="tv-who" onClick={() => { setTab('clients'); setClient(x.id); }}><b>{x.name}</b><small>Session {u.used + (s.status === 'booked' ? 1 : 0)} of {p.sessions}{x.healthNote ? ` · ${x.healthNote}` : ''}</small></button>
                </div>
                {s.status === 'booked'
                  ? <div className="tv-acts">
                    <Button kind="fill" disabled={!due} onClick={async () => { await store.setPtStatus(s.id, 'done'); toast('Session marked done'); }}>Done</Button>
                    <Button disabled={!due} onClick={async () => { await store.setPtStatus(s.id, 'noshow'); toast('Marked as no-show'); }}>No-show</Button>
                  </div>
                  : <Pill tone={s.status === 'done' ? 'paid' : 'due'}>{s.status === 'done' ? 'Done' : 'No-show'}</Pill>}
              </div>
            );
          })}
          {!sessions.length && <p className="muted small">No PT sessions today.</p>}

          <h3>Classes <span>{classes.length}</span></h3>
          {classes.map(c => {
            const slot = slotOn(c, today)!;
            const list = doc.bookings.filter(b => b.classId === c.id && b.date === today && b.status !== 'cancelled');
            const started = slot.start <= m.time;
            const open = rosterOf === c.id;
            return (
              <div key={c.id} className="tv-card">
                <div className="tv-row">
                  <span className="tv-time">{timeLabel(slot.start)}</span>
                  <button className="tv-who" onClick={() => setRosterOf(open ? null : c.id)}><b>{c.name}</b><small>{activeBookings(c.id, today, doc.bookings).length}/{c.capacity} booked · {c.room}</small></button>
                  <Icon name={open ? 'left' : 'right'} size={16} />
                </div>
                {open && (
                  <div className="tv-roster">
                    {list.map(b => {
                      const x = m.memberById.get(b.memberId)!;
                      return (
                        <div key={b.id}>
                          <span>{x.name}</span>
                          {started
                            ? <span className="tv-mark">
                              <button className={b.status === 'attended' ? 'on ok' : ''} onClick={() => store.markBooking(b.id, 'attended')}>Came</button>
                              <button className={b.status === 'noshow' ? 'on bad' : ''} onClick={() => store.markBooking(b.id, 'noshow')}>No-show</button>
                            </span>
                            : <small className="muted">booked</small>}
                        </div>
                      );
                    })}
                    {!list.length && <small className="muted">No bookings.</small>}
                  </div>
                )}
              </div>
            );
          })}
          {!classes.length && <p className="muted small">No classes today.</p>}
        </>}

        {tab === 'clients' && !client && <>
          <h3>My PT clients <span>{clients.length}</span></h3>
          {clients.map(x => {
            const p = purchases.filter(z => z.memberId === x.id).sort((a, b) => b.boughtOn.localeCompare(a.boughtOn))[0]!;
            const u = ptUsage(p, doc.ptSessions);
            const last = doc.bodyLogs.filter(b => b.memberId === x.id).sort((a, b) => b.date.localeCompare(a.date))[0];
            return (
              <button key={x.id} className="tv-card tv-client" onClick={() => setClient(x.id)}>
                <Avatar initials={initialsOf(x.name)} color={avatarColor(x.id)} size={34} />
                <span><b>{x.name}</b><small>{u.left} sessions left · to {dateLabel(p.expiresOn)}{last ? ` · ${last.weightKg} kg on ${dateLabel(last.date)}` : ''}</small></span>
                <Icon name="right" size={16} />
              </button>
            );
          })}
        </>}

        {tab === 'clients' && client && <ClientCard memberId={client} trainerId={t.id} onBack={() => setClient(null)} />}

        {tab === 'earnings' && <>
          <div className="tv-earn">
            <div><small>{month(m.period, 'long')} so far</small><b>{lkr(thisMonth.commission)}</b><span>{thisMonth.sessions} sessions done</span></div>
            <div><small>{month(addMonths(m.period, -1), 'long')}</small><b>{lkr(lastMonth.commission)}</b><span>{lastMonth.sessions} sessions</span></div>
          </div>
          <p className="muted small">You earn {t.commissionPct}% of each completed session's value. Paid with salary at the end of the month.</p>
          <h3>Completed this month</h3>
          {doneThisMonth.map(s => (
            <div key={s.id} className="tv-line"><span>{relDay(s.at, today)} · {timeLabel(s.at.slice(11, 16))}</span><b>{m.memberById.get(s.memberId)?.name}</b></div>
          ))}
          {!doneThisMonth.length && <p className="muted small">None yet.</p>}
        </>}
      </main>
    </div>
  );
}

function ClientCard({ memberId, trainerId, onBack }: { memberId: string; trainerId: string; onBack: () => void }) {
  const m = useModel();
  const toast = useToast();
  const x = m.memberById.get(memberId)!;
  const logs = m.doc.bodyLogs.filter(b => b.memberId === memberId).sort((a, b) => a.date.localeCompare(b.date));
  const last = logs.at(-1);
  const [f, setF] = useState({ weight: last ? String(last.weightKg) : '', fat: last?.bodyFatPct ? String(last.bodyFatPct) : '', waist: last?.waistCm ? String(last.waistCm) : '', note: '' });
  const [busy, setBusy] = useState(false);
  const s = m.statusOf(memberId);

  return (
    <div className="tv-clientcard">
      <button className="link" onClick={onBack}>← All clients</button>
      <header>
        <Avatar initials={initialsOf(x.name)} color={avatarColor(x.id)} size={44} />
        <div><b>{x.name}</b><small>{x.memberNo} · membership {s.state === 'active' || s.state === 'expiring' ? `until ${dateLabel(s.expiresOn!)}` : s.state}</small></div>
      </header>
      {x.healthNote && <p className="warn-note"><Icon name="alert" size={14} />{x.healthNote}</p>}
      {x.bodyConsent ? <>
        {logs.length > 1 && <div className="tv-chart"><LineArea points={logs.map(l => ({ label: dateLabel(l.date), value: l.weightKg }))} color="#0E9F6E" lastLabel={`${last!.weightKg} kg`} /></div>}
        {logs.length > 0 && <p className="muted small">{logs.length} check-ins · {(last!.weightKg - logs[0]!.weightKg).toFixed(1)} kg since {dateLabel(logs[0]!.date)}</p>}
        <h3>Add today's measurements</h3>
        <div className="grid2">
          <Field label="Weight (kg)"><input inputMode="decimal" value={f.weight} onChange={e => setF({ ...f, weight: e.target.value })} /></Field>
          <Field label="Body fat (%)"><input inputMode="decimal" value={f.fat} onChange={e => setF({ ...f, fat: e.target.value })} /></Field>
          <Field label="Waist (cm)"><input inputMode="decimal" value={f.waist} onChange={e => setF({ ...f, waist: e.target.value })} /></Field>
          <Field label="Note"><input value={f.note} onChange={e => setF({ ...f, note: e.target.value })} placeholder="e.g. new squat best" /></Field>
        </div>
        <Button kind="fill" disabled={busy || !(Number(f.weight) > 20)} onClick={async () => {
          setBusy(true);
          await store.addBodyLog({
            memberId, date: m.today, weightKg: Number(f.weight), bodyFatPct: Number(f.fat) || undefined, waistCm: Number(f.waist) || undefined,
            note: f.note || undefined, enteredBy: trainerId,
          });
          toast('Measurements saved. The member sees them in the app.');
          setBusy(false);
        }}>Save</Button>
      </> : <div className="tv-consent">
        <p>Body measurements are private. Ask {x.name.split(' ')[0]} first, then switch this on.</p>
        <Button kind="fill" onClick={async () => { await store.saveMember({ ...x, bodyConsent: true }); toast('Consent recorded'); }}>Member agreed to tracking</Button>
      </div>}
    </div>
  );
}
