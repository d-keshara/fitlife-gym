// Everything about one member in a side panel: card + QR, status, renew,
// freeze, payments, visits, personal training, classes and body progress.

import { useState } from 'react';
import { Avatar, Button, Drawer, Pill, initialsOf, useToast } from '@demo/shell';
import { addDays } from '@demo/engine-membership';
import { effectiveTerms, freezeDaysUsed, ptUsage, slotOn } from '@demo/engine-gym';
import { store } from '../../data/store.ts';
import { useModel } from '../model.tsx';
import {
  avatarColor, dateLabel, lkr, methodLabel, relDay, stampLabel, stateLabel, stateTone, statusNote, timeLabel,
} from '../format.ts';
import { FreezeDialog, PayDialog, ReminderDialog, RenewDialog, VoidDialog } from './dialogs.tsx';
import { LineArea } from './charts.tsx';
import { QrCode } from './QrCode.tsx';

export function MemberDrawer({ memberId, onClose }: { memberId: string; onClose: () => void }) {
  const m = useModel();
  const toast = useToast();
  const [dialog, setDialog] = useState<null | 'renew' | 'pay' | 'freeze' | 'remind'>(null);
  const [voiding, setVoiding] = useState<string | null>(null);
  const member = m.memberById.get(memberId);
  if (!member) return null;

  const s = m.statusOf(member.id);
  const plan = s.planId ? m.planById.get(s.planId) : undefined;
  const owed = m.owed(member.id);
  const terms = effectiveTerms(member.id, m.doc.terms, m.doc.freezes).reverse();
  const freezes = m.doc.freezes.filter(f => f.memberId === member.id).sort((a, b) => b.from.localeCompare(a.from));
  const used = freezeDaysUsed(member.id, m.today, m.doc.freezes);
  const pays = m.doc.payments.filter(p => p.memberId === member.id).sort((a, b) => b.at.localeCompare(a.at));
  const visits = m.doc.checkins.filter(c => c.memberId === member.id).sort((a, b) => b.at.localeCompare(a.at));
  const monthVisits = visits.filter(v => v.result !== 'denied' && v.at >= addDays(m.today, -29)).length;
  const pt = m.doc.ptPurchases.filter(p => p.memberId === member.id).sort((a, b) => b.boughtOn.localeCompare(a.boughtOn));
  const nextPt = m.doc.ptSessions.filter(x => x.memberId === member.id && x.status === 'booked').sort((a, b) => a.at.localeCompare(b.at))[0];
  const classes = m.doc.bookings.filter(b => b.memberId === member.id && b.status === 'booked' && b.date >= m.today).sort((a, b) => a.date.localeCompare(b.date));
  const body = m.doc.bodyLogs.filter(b => b.memberId === member.id).sort((a, b) => a.date.localeCompare(b.date));
  const canFreeze = !!plan?.freezeDaysPerYear && (s.state === 'active' || s.state === 'expiring');

  return (
    <Drawer onClose={onClose}>
      <div className="md">
        <header className="md-h">
          <Avatar initials={initialsOf(member.name)} color={avatarColor(member.id)} size={48} />
          <div>
            <h2>{member.name}</h2>
            <p className="muted">{member.memberNo} · {member.gender === 'f' ? 'Female' : 'Male'} · joined {dateLabel(member.joinedOn, true)}</p>
          </div>
        </header>

        <div className="md-actions">
          <Button kind="fill" icon="refresh" onClick={() => setDialog('renew')}>Renew</Button>
          <Button icon="fees" disabled={!owed} onClick={() => setDialog('pay')}>Take payment</Button>
          <Button icon="clock" disabled={!canFreeze} title={canFreeze ? '' : 'Only 3, 6 and 12 month plans can be frozen'} onClick={() => setDialog('freeze')}>Freeze</Button>
          <Button kind="wa" icon="whatsapp" disabled={!s.expiresOn} onClick={() => setDialog('remind')}>Remind</Button>
        </div>

        <div className="md-grid">
          <div className="md-card id">
            <QrCode value={member.memberNo} size={84} dark="#0B1B33" />
            <div>
              <small>Door card</small>
              <b>{member.memberNo}</b>
              <small>{plan?.name ?? 'No plan'}{plan?.access === 'offpeak' ? ' · weekdays 9–4' : ''}</small>
            </div>
          </div>
          <div className="md-card">
            <small>Membership</small>
            <b><Pill tone={stateTone(s.state)}>{stateLabel[s.state]}</Pill></b>
            <small>{statusNote(s)}{s.expiresOn && s.state !== 'frozen' ? ` · until ${dateLabel(s.expiresOn, true)}` : ''}</small>
          </div>
          <div className="md-card">
            <small>Owes now</small>
            <b className={owed ? 'due' : 'paid'}>{owed ? lkr(owed) : 'Nothing'}</b>
            <small>{monthVisits} visits in the last 30 days</small>
          </div>
        </div>

        <section>
          <h3>Membership history</h3>
          <div className="plist">
            {terms.slice(0, 6).map(t => {
              const p = m.planById.get(t.term.planId);
              const b = m.bal.get(t.term.chargeId);
              const live = t.start <= m.today && m.today <= t.end;
              const shifted = t.end !== t.term.endsOn;
              return (
                <div key={t.term.id}>
                  <span className={`dot ${live ? 'on' : t.start > m.today ? 'next' : ''}`} />
                  <span>{p?.name}<small>{dateLabel(t.start, true)} – {dateLabel(t.end, true)}{shifted ? ' · moved by a freeze' : ''}{live ? ' · current' : t.start > m.today ? ' · next' : ''}</small></span>
                  <span className="end">{lkr(p?.price ?? 0)} {b && <Pill tone={b.status === 'paid' ? 'paid' : 'due'}>{b.status === 'paid' ? 'Paid' : 'Due'}</Pill>}</span>
                </div>
              );
            })}
            {!terms.length && <p className="muted small">No membership yet.</p>}
          </div>
          {(freezes.length > 0 || plan?.freezeDaysPerYear) && (
            <p className="muted small">Freezes: {plan?.freezeDaysPerYear ? `${used} of ${plan.freezeDaysPerYear} days used this year` : 'not allowed on this plan'}
              {freezes.map(f => <span key={f.id}> · {dateLabel(f.from)}–{dateLabel(f.to)} ({f.reason})
                {f.to >= m.today && <> <button className="link" onClick={async () => { await store.cancelFreeze(f.id, 'Front desk'); toast('Freeze ended. Unused days returned.'); }}>end now</button></>}
              </span>)}
            </p>
          )}
        </section>

        <section>
          <h3>Payments</h3>
          {pays.length ? (
            <div className="plist">
              {pays.slice(0, 6).map(p => (
                <div key={p.id} className={p.voidedAt ? 'void' : ''}>
                  <span><b>{lkr(p.amount)}</b><small>{stampLabel(p.at)} · {methodLabel[p.method]} · {p.allocations.map(a => m.bal.get(a.chargeId)?.charge.label).filter(Boolean).join(', ')}</small></span>
                  <span className="end">{p.voidedAt ? <Pill tone="mute">Void</Pill> : <><span className="muted small">{p.receiptNo}</span><button className="link muted" onClick={() => setVoiding(p.id)}>Void</button></>}</span>
                </div>
              ))}
            </div>
          ) : <p className="muted small">No payments yet.</p>}
        </section>

        <section>
          <h3>Visits</h3>
          <div className="visits">
            {visits.slice(0, 8).map(v => (
              <div key={v.id} className={v.result} title={v.reason}>
                <b>{relDay(v.at, m.today)}</b><span>{timeLabel(v.at.slice(11, 16))}</span>
                {v.result !== 'allowed' && <small>{v.result === 'grace' ? 'Grace' : 'Stopped'}</small>}
              </div>
            ))}
            {!visits.length && <p className="muted small">No visits yet.</p>}
          </div>
        </section>

        {(pt.length > 0 || classes.length > 0) && (
          <section>
            <h3>Training and classes</h3>
            <div className="plist">
              {pt.slice(0, 2).map(p => {
                const u = ptUsage(p, m.doc.ptSessions);
                const expired = p.expiresOn < m.today;
                return (
                  <div key={p.id}>
                    <span>PT with {m.trainerById.get(p.trainerId)?.name}<small>{p.sessions} sessions · {u.used} used · {u.booked} booked · valid to {dateLabel(p.expiresOn, true)}</small></span>
                    <span className="end">{expired ? <Pill tone="mute">Expired</Pill> : <Pill tone="info">{u.left} left</Pill>}</span>
                  </div>
                );
              })}
              {nextPt && <div><span>Next PT session<small>{relDay(nextPt.at, m.today)} at {timeLabel(nextPt.at.slice(11, 16))}</small></span></div>}
              {classes.slice(0, 3).map(b => {
                const c = m.classById.get(b.classId)!;
                const slot = slotOn(c, b.date);
                return <div key={b.id}><span>{c.name}<small>{relDay(b.date, m.today)}{slot ? ` at ${timeLabel(slot.start)}` : ''} · {c.room}</small></span><span className="end"><Pill tone="paid">Booked</Pill></span></div>;
              })}
            </div>
          </section>
        )}

        {body.length > 1 && (
          <section>
            <h3>Body progress <small className="muted">· shared with consent</small></h3>
            <div className="md-body">
              <LineArea points={body.map(b => ({ label: dateLabel(b.date), value: b.weightKg }))} color="#0E9F6E" unit="" lastLabel={`${body.at(-1)!.weightKg} kg`} />
            </div>
            <p className="muted small">{(body.at(-1)!.weightKg - body[0]!.weightKg).toFixed(1)} kg since {dateLabel(body[0]!.date, true)}
              {body.at(-1)!.bodyFatPct ? ` · body fat ${body[0]!.bodyFatPct}% → ${body.at(-1)!.bodyFatPct}%` : ''}</p>
          </section>
        )}

        <section>
          <h3>Contact</h3>
          <dl className="kv">
            <dt>Mobile</dt><dd><a href={`tel:${member.phone.replace(/\s/g, '')}`}>{member.phone}</a></dd>
            {member.emergency && <><dt>Emergency</dt><dd>{member.emergency.name} · {member.emergency.phone}</dd></>}
            {member.healthNote && <><dt>Health note</dt><dd className="warn-text">{member.healthNote}</dd></>}
          </dl>
        </section>
      </div>
      {dialog === 'renew' && <RenewDialog memberId={member.id} onClose={() => setDialog(null)} />}
      {dialog === 'pay' && <PayDialog memberId={member.id} onClose={() => setDialog(null)} />}
      {dialog === 'freeze' && <FreezeDialog memberId={member.id} onClose={() => setDialog(null)} />}
      {dialog === 'remind' && <ReminderDialog memberIds={[member.id]} onClose={() => setDialog(null)} />}
      {voiding && <VoidDialog paymentId={voiding} onClose={() => setVoiding(null)} />}
    </Drawer>
  );
}
