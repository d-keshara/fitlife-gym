// Personal training: trainers, sessions, packages and commission. Trainers
// earn their share on completed sessions only, so no-shows and unused
// sessions never cost the gym.

import { useMemo, useState } from 'react';
import { Avatar, Button, Card, Field, Modal, Page, Pill, Segmented, initialsOf, useToast } from '@demo/shell';
import { addDays, type PayMethod } from '@demo/engine-membership';
import { chargeBalances, ptCommission, ptUsage, sessionValue, type PtStatus } from '@demo/engine-gym';
import { store } from '../../data/store.ts';
import { useModel } from '../model.tsx';
import { avatarColor, dateLabel, lkr, methodLabel, relDay, timeLabel } from '../format.ts';
import { MemberPicker } from '../parts/dialogs.tsx';

const STATUS: Record<PtStatus, { label: string; tone: 'paid' | 'due' | 'info' | 'mute' }> = {
  booked: { label: 'Booked', tone: 'info' }, done: { label: 'Done', tone: 'paid' }, noshow: { label: 'No-show', tone: 'due' }, cancelled: { label: 'Cancelled', tone: 'mute' },
};
const SLOTS = ['06:00', '07:00', '08:00', '16:00', '17:00', '18:00', '19:00', '20:00'];

export function Training({ openMember }: { openMember: (id: string) => void }) {
  const m = useModel();
  const { doc, today } = m;
  const [range, setRange] = useState<'today' | 'week'>('today');
  const [sell, setSell] = useState(false);
  const [booking, setBooking] = useState<string | null>(null);

  const d = useMemo(() => {
    const commission = ptCommission(m.period, { trainers: doc.trainers, purchases: doc.ptPurchases, sessions: doc.ptSessions });
    const active = doc.ptPurchases.filter(p => p.expiresOn >= today && ptUsage(p, doc.ptSessions).left + ptUsage(p, doc.ptSessions).booked > 0);
    const weekEnd = addDays(today, 6);
    const weekSessions = doc.ptSessions.filter(s => s.at.slice(0, 10) >= today && s.at.slice(0, 10) <= weekEnd && s.status !== 'cancelled');
    const income = doc.payments.filter(p => !p.voidedAt && p.at.startsWith(m.period))
      .flatMap(p => p.allocations).filter(a => m.bal.get(a.chargeId)?.charge.kind === 'pt').reduce((t, a) => t + a.amount, 0);
    return { commission, active, weekSessions, income };
  }, [doc, today, m]);

  const sessions = doc.ptSessions
    .filter(s => (range === 'today' ? s.at.startsWith(today) : s.at.slice(0, 10) >= today && s.at.slice(0, 10) <= addDays(today, 6)))
    .sort((a, b) => a.at.localeCompare(b.at));
  const totalCommission = d.commission.reduce((t, c) => t + c.commission, 0);

  return (
    <Page className="training" title="Personal training" actions={<Button kind="fill" icon="plus" onClick={() => setSell(true)}>Sell a package</Button>}>
      <section className="pay-kpis cls-kpis">
        <div><span>Active PT clients</span><b>{new Set(d.active.map(p => p.memberId)).size}</b><em>{d.active.length} packages running</em></div>
        <div><span>Sessions next 7 days</span><b>{d.weekSessions.length}</b><em>{sessions.filter(s => s.at.startsWith(today)).length} today</em></div>
        <div><span>PT income this month</span><b>{lkr(d.income)}</b><em>packages paid</em></div>
        <div><span>Commission this month</span><b>{lkr(totalCommission)}</b><em>{d.commission.reduce((t, c) => t + c.sessions, 0)} sessions done</em></div>
      </section>

      <section className="trainers">
        {doc.trainers.map(t => {
          const c = d.commission.find(x => x.trainer.id === t.id)!;
          const todayN = doc.ptSessions.filter(s => s.trainerId === t.id && s.at.startsWith(today) && s.status !== 'cancelled').length;
          const clients = new Set(d.active.filter(p => p.trainerId === t.id).map(p => p.memberId)).size;
          const classes = doc.classes.filter(k => k.trainerId === t.id).map(k => k.name);
          return (
            <div key={t.id} className="trainer">
              <header>
                <Avatar initials={initialsOf(t.name)} color={avatarColor(t.id)} size={38} />
                <div><b>{t.name}</b><small>{t.specialities.join(' · ')}</small></div>
              </header>
              <dl>
                <div><dt>Today</dt><dd>{todayN} sessions</dd></div>
                <div><dt>Clients</dt><dd>{clients}</dd></div>
                <div><dt>Commission</dt><dd>{lkr(c.commission)}</dd></div>
              </dl>
              <small className="muted">{classes.length ? `Teaches ${classes.join(', ')}` : 'No group classes'}</small>
              <a className="link" href={`#/trainer/${t.id}`} target="_blank" rel="noreferrer">Open trainer's phone view →</a>
            </div>
          );
        })}
      </section>

      <div className="pt-grid">
        <Card title="Sessions" extra={<Segmented value={range} onChange={setRange} options={[{ value: 'today', label: 'Today' }, { value: 'week', label: 'Next 7 days' }]} />} className="fill">
          <div className="att-feed pt-feed">
            {sessions.map(s => {
              const x = m.memberById.get(s.memberId);
              const p = doc.ptPurchases.find(z => z.id === s.purchaseId)!;
              const u = ptUsage(p, doc.ptSessions);
              return (
                <div key={s.id} className="pt-row">
                  <em>{range === 'week' ? `${relDay(s.at, today)} ` : ''}{timeLabel(s.at.slice(11, 16))}</em>
                  <button className="who-link" onClick={() => openMember(s.memberId)}>{x?.name}<small>with {m.trainerById.get(s.trainerId)?.name.split(' ')[0]} · {u.used}/{p.sessions} used</small></button>
                  <Pill tone={STATUS[s.status].tone}>{STATUS[s.status].label}</Pill>
                  <span className="acts">
                    {s.status === 'booked' && s.at <= `${today}T${m.time}` && <>
                      <button className="link" onClick={() => store.setPtStatus(s.id, 'done')}>Done</button>
                      <button className="link muted" onClick={() => store.setPtStatus(s.id, 'noshow')}>No-show</button>
                    </>}
                    {s.status === 'booked' && s.at > `${today}T${m.time}` && <button className="link muted" onClick={() => store.setPtStatus(s.id, 'cancelled')}>Cancel</button>}
                  </span>
                </div>
              );
            })}
            {!sessions.length && <p className="muted small">No sessions {range === 'today' ? 'today' : 'this week'}.</p>}
          </div>
        </Card>

        <Card title="Packages running" extra={<small>{d.active.length}</small>} className="fill">
          <div className="att-feed pt-feed">
            {[...d.active].sort((a, b) => a.expiresOn.localeCompare(b.expiresOn)).map(p => {
              const x = m.memberById.get(p.memberId);
              const u = ptUsage(p, doc.ptSessions);
              const paid = chargeBalances(doc.charges.filter(c => c.id === p.chargeId), doc.payments, today).get(p.chargeId)?.status === 'paid';
              return (
                <div key={p.id} className="pt-row pkg">
                  <button className="who-link" onClick={() => openMember(p.memberId)}>{x?.name}<small>{p.sessions} session{p.sessions === 1 ? '' : 's'} with {m.trainerById.get(p.trainerId)?.name.split(' ')[0]} · to {dateLabel(p.expiresOn)}</small></button>
                  <span className="meter-mini" title={`${u.used} used, ${u.booked} booked, ${u.left} left`}>
                    <i className="u" style={{ width: `${u.used / p.sessions * 100}%` }} /><i className="b" style={{ width: `${u.booked / p.sessions * 100}%` }} />
                  </span>
                  <span className="muted small">{u.left} left</span>
                  {!paid && <Pill tone="due">Unpaid</Pill>}
                  <button className="link" disabled={u.left === 0} onClick={() => setBooking(p.id)}>Book</button>
                </div>
              );
            })}
          </div>
        </Card>

        <Card title={`Commission · ${dateLabel(`${m.period}-01`).split(' ')[1]}`} className="fill">
          <div className="mini-tbl comm">
            <div className="h"><span>Trainer</span><span>Sessions</span><span>Value</span><span>Share</span></div>
            {d.commission.map(c => (
              <div key={c.trainer.id} className="r"><span><b>{c.trainer.name}</b></span><span>{c.sessions}</span><span>{lkr(c.value)}</span><span><b>{lkr(c.commission)}</b></span></div>
            ))}
            <div className="r tot"><span><b>Total</b></span><span>{d.commission.reduce((t, c) => t + c.sessions, 0)}</span><span>{lkr(d.commission.reduce((t, c) => t + c.value, 0))}</span><span><b>{lkr(totalCommission)}</b></span></div>
          </div>
          <p className="muted small">Each trainer earns {doc.trainers[0]?.commissionPct}% of the session value (package price ÷ sessions) for every completed session. No-shows and expired sessions earn nothing.</p>
        </Card>
      </div>

      {sell && <SellDialog onClose={() => setSell(false)} />}
      {booking && <BookPtDialog purchaseId={booking} onClose={() => setBooking(null)} />}
    </Page>
  );
}

function SellDialog({ onClose }: { onClose: () => void }) {
  const m = useModel();
  const toast = useToast();
  const [memberId, setMemberId] = useState<string | null>(null);
  const [trainerId, setTrainerId] = useState(m.doc.trainers[0]!.id);
  const [packageId, setPackageId] = useState('pt-8');
  const [method, setMethod] = useState<PayMethod>('cash');
  const [busy, setBusy] = useState(false);
  const member = memberId ? m.memberById.get(memberId) : undefined;
  const pkg = m.doc.ptPackages.find(p => p.id === packageId)!;
  return (
    <Modal title="Sell a PT package" onClose={onClose} foot={<>
      <Button kind="ghost" onClick={onClose}>Cancel</Button>
      <Button kind="fill" icon="check" disabled={!member || busy} onClick={async () => {
        setBusy(true);
        const { charge } = await store.buyPt({ memberId: member!.id, trainerId, packageId });
        const p = await store.recordPayment({ memberId: member!.id, method, receivedBy: 'Front desk', chargeIds: [charge.id] });
        toast(<>{pkg.name} sold to {member!.name.split(' ')[0]} · receipt <b>{p.receiptNo}</b></>);
        onClose();
      }}>Sell for {lkr(pkg.price)}</Button>
    </>}>
      {member ? <p><b>{member.name}</b> <span className="muted">{member.memberNo}</span> <button className="link" onClick={() => setMemberId(null)}>change</button></p>
        : <MemberPicker onPick={x => setMemberId(x.id)} />}
      <Field label="Trainer">
        <select value={trainerId} onChange={e => setTrainerId(e.target.value)}>
          {m.doc.trainers.map(t => <option key={t.id} value={t.id}>{t.name} · {t.specialities.slice(0, 2).join(', ')}</option>)}
        </select>
      </Field>
      <div className="plan-pick">
        {m.doc.ptPackages.map(p => (
          <button key={p.id} className={p.id === packageId ? 'on' : ''} onClick={() => setPackageId(p.id)}>
            <b>{p.name}</b><span>{lkr(p.price)}</span><small>{lkr(sessionValue({ ...p, id: '', memberId: '', trainerId: '', packageId: p.id, boughtOn: '', expiresOn: '', chargeId: '' }))} a session · {p.validDays} days</small>
          </button>
        ))}
      </div>
      <Field label="Paid by"><Segmented value={method} onChange={setMethod} options={(['cash', 'card', 'lankaqr', 'bank'] as PayMethod[]).map(v => ({ value: v, label: methodLabel[v] }))} /></Field>
    </Modal>
  );
}

export function BookPtDialog({ purchaseId, onClose }: { purchaseId: string; onClose: () => void }) {
  const m = useModel();
  const toast = useToast();
  const p = m.doc.ptPurchases.find(x => x.id === purchaseId)!;
  const [date, setDate] = useState(addDays(m.today, 1));
  const busy = new Set(m.doc.ptSessions.filter(s => s.trainerId === p.trainerId && s.at.startsWith(date) && s.status !== 'cancelled').map(s => s.at.slice(11, 16)));
  const free = SLOTS.filter(t => !busy.has(t) && (date > m.today || t > m.time));
  const [time, setTime] = useState(free[0] ?? '');
  const member = m.memberById.get(p.memberId)!;
  const trainer = m.trainerById.get(p.trainerId)!;
  return (
    <Modal title={`Book PT · ${member.name}`} onClose={onClose} foot={<>
      <Button kind="ghost" onClick={onClose}>Cancel</Button>
      <Button kind="fill" disabled={!free.includes(time)} onClick={async () => {
        try {
          await store.bookPt({ purchaseId, at: `${date}T${time}` });
          toast(`Booked with ${trainer.name.split(' ')[0]} on ${dateLabel(date)} at ${timeLabel(time)}. Reminder sent.`);
          onClose();
        } catch (e) { toast((e as Error).message, 'err'); }
      }}>Book session</Button>
    </>}>
      <p className="muted">{trainer.name} · package valid to {dateLabel(p.expiresOn, true)}</p>
      <Field label="Date"><input type="date" value={date} min={m.today} max={p.expiresOn} onChange={e => setDate(e.target.value)} /></Field>
      <Field label={`${trainer.name.split(' ')[0]}'s free times`}>
        <div className="chips">
          {SLOTS.map(t => <button key={t} className={`chip${t === time ? ' on' : ''}`} disabled={!free.includes(t)} onClick={() => setTime(t)}>{timeLabel(t)}</button>)}
        </div>
      </Field>
    </Modal>
  );
}
