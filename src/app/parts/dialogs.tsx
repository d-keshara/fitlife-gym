// Dialogs used from several screens: renew, take payment, freeze, send
// reminders, add a member, approve online sign-ups and void a receipt.

import { useMemo, useState } from 'react';
import { Avatar, Button, Field, Icon, Modal, Pill, Segmented, WaBubble, initialsOf, useToast } from '@demo/shell';
import { addDays, rupees, type PayMethod } from '@demo/engine-membership';
import {
  freezeDaysUsed, membershipStatus, renewalStart, requestFreeze, termEndDate, type Member,
} from '@demo/engine-gym';
import { gymTemplates } from '@demo/notify';
import { niceDate } from '@demo/data';
import { store } from '../../data/store.ts';
import { useModel } from '../model.tsx';
import { avatarColor, dateLabel, lkr, methodLabel, stateLabel, stateTone, statusNote, timeLabel } from '../format.ts';

const METHODS: PayMethod[] = ['cash', 'card', 'lankaqr', 'bank'];
const DESK = 'Front desk';

/* ------------------------------------------------------------ member picker */

export function MemberPicker({ onPick }: { onPick: (m: Member) => void }) {
  const m = useModel();
  const [q, setQ] = useState('');
  const hits = useMemo(() => {
    const s = q.trim().toLowerCase();
    if (!s) return [];
    return m.doc.members.filter(x => x.name.toLowerCase().includes(s) || x.memberNo.toLowerCase().includes(s) || x.phone.replace(/\s/g, '').includes(s.replace(/\s/g, ''))).slice(0, 6);
  }, [q, m]);
  return (
    <Field label="Member">
      <input autoFocus value={q} onChange={e => setQ(e.target.value)} placeholder="Name, phone or FL number" />
      {hits.length > 0 && (
        <div className="picker">
          {hits.map(x => {
            const s = m.statusOf(x.id);
            return (
              <button key={x.id} onClick={() => onPick(x)}>
                <Avatar initials={initialsOf(x.name)} color={avatarColor(x.id)} size={26} />
                <span>{x.name}<small>{x.memberNo} · {statusNote(s)}</small></span>
                <Pill tone={stateTone(s.state)}>{stateLabel[s.state]}</Pill>
              </button>
            );
          })}
        </div>
      )}
    </Field>
  );
}

/* ------------------------------------------------------------ renew */

export function RenewDialog({ memberId, onClose }: { memberId?: string; onClose: () => void }) {
  const m = useModel();
  const toast = useToast();
  const [picked, setPicked] = useState<string | undefined>(memberId);
  const member = picked ? m.memberById.get(picked) : undefined;
  const status = picked ? m.statusOf(picked) : undefined;
  const plans = m.doc.plans.filter(p => p.active);
  const [planId, setPlanId] = useState(status?.planId && plans.some(p => p.id === status.planId) ? status.planId : 'monthly');
  const [method, setMethod] = useState<PayMethod>('cash');
  const [busy, setBusy] = useState(false);
  const plan = m.planById.get(planId)!;

  if (!member || !status) {
    return <Modal title="Renew a membership" onClose={onClose}><MemberPicker onPick={x => { setPicked(x.id); const s = m.statusOf(x.id); if (s.planId) setPlanId(s.planId); }} /></Modal>;
  }

  const start = renewalStart(status, m.today, m.doc.settings);
  const end = termEndDate(start, plan.months);
  const first = !m.doc.terms.some(t => t.memberId === member.id);
  const joining = first ? plan.joiningFee : 0;
  const total = plan.price + joining;

  async function save(pay: boolean) {
    setBusy(true);
    try {
      const r = await store.renewMembership({ memberId: member!.id, planId, pay: pay ? { method, receivedBy: DESK } : undefined });
      toast(pay
        ? <>Renewed to {dateLabel(r.term.endsOn, true)} · receipt <b>{r.payment!.receiptNo}</b> sent on WhatsApp</>
        : <>Renewed to {dateLabel(r.term.endsOn, true)} · {lkr(total)} added to the bill</>);
      onClose();
    } catch (e) { toast((e as Error).message, 'err'); setBusy(false); }
  }

  return (
    <Modal title={`Renew · ${member.name}`} onClose={onClose} foot={<>
      <Button kind="ghost" onClick={onClose}>Cancel</Button>
      <Button disabled={busy} onClick={() => save(false)}>Add to bill</Button>
      <Button kind="fill" icon="check" disabled={busy} onClick={() => save(true)}>Renew + receipt {lkr(total)}</Button>
    </>}>
      <p className="muted">{member.memberNo} · {stateLabel[status.state]} · {statusNote(status)}</p>
      <div className="plan-pick">
        {plans.map(p => (
          <button key={p.id} className={p.id === planId ? 'on' : ''} onClick={() => setPlanId(p.id)}>
            <b>{p.name}</b><span>{lkr(p.price)}</span>{p.access === 'offpeak' && <small>Weekdays 9 am – 4 pm</small>}
          </button>
        ))}
      </div>
      <dl className="kv">
        <dt>New term</dt><dd>{dateLabel(start, true)} – {dateLabel(end, true)}</dd>
        {start > m.today && <><dt>Why this start date</dt><dd className="muted">continues from the current expiry, no days lost</dd></>}
        {status.state === 'expired' && <><dt>Why this start date</dt><dd className="muted">lapsed over {m.doc.settings.graceDays} days, starts fresh today</dd></>}
        {joining > 0 && <><dt>Joining fee</dt><dd>{lkr(joining)}</dd></>}
        <dt><b>Total</b></dt><dd><b>{lkr(total)}</b></dd>
      </dl>
      <Field label="Paid by">
        <Segmented value={method} onChange={setMethod} options={METHODS.map(v => ({ value: v, label: methodLabel[v] }))} />
      </Field>
    </Modal>
  );
}

/* ------------------------------------------------------------ take payment */

export function PayDialog({ memberId, onClose }: { memberId: string; onClose: () => void }) {
  const m = useModel();
  const toast = useToast();
  const member = m.memberById.get(memberId)!;
  const open = m.chargesOf(memberId).filter(b => b.balance > 0);
  const [chosen, setChosen] = useState<Set<string>>(new Set(open.map(b => b.charge.id)));
  const [mode, setMode] = useState<'items' | 'amount'>('items');
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState<PayMethod>('cash');
  const [busy, setBusy] = useState(false);
  const owed = open.reduce((t, b) => t + b.balance, 0);
  const total = mode === 'items' ? open.filter(b => chosen.has(b.charge.id)).reduce((t, b) => t + b.balance, 0) : rupees(Number(amount) || 0);

  async function save() {
    setBusy(true);
    try {
      const p = await store.recordPayment(mode === 'items'
        ? { memberId, method, receivedBy: DESK, chargeIds: [...chosen] }
        : { memberId, method, receivedBy: DESK, amount: total });
      toast(<>Receipt <b>{p.receiptNo}</b> · {lkr(p.amount)} · WhatsApp receipt sent</>);
      onClose();
    } catch (e) { toast((e as Error).message, 'err'); setBusy(false); }
  }

  return (
    <Modal title={`Take payment · ${member.name}`} onClose={onClose} foot={<>
      <Button kind="ghost" onClick={onClose}>Cancel</Button>
      <Button kind="fill" icon="check" disabled={busy || total <= 0 || total > owed} onClick={save}>Record {lkr(total)}</Button>
    </>}>
      <p className="muted">{member.memberNo} · owes {lkr(owed)}</p>
      <Segmented value={mode} onChange={setMode} options={[{ value: 'items', label: 'Pick items' }, { value: 'amount', label: 'Part payment' }]} />
      {mode === 'items' ? (
        <div className="pick">
          {open.map(b => {
            const on = chosen.has(b.charge.id);
            return (
              <button key={b.charge.id} className={on ? 'on' : ''} onClick={() => setChosen(s => { const n = new Set(s); on ? n.delete(b.charge.id) : n.add(b.charge.id); return n; })}>
                <span className={`cb${on ? ' on' : ''}`}>{on && '✓'}</span>
                <span>{b.charge.label}<small>Due {dateLabel(b.charge.dueOn, true)}{b.paid ? ` · part paid ${lkr(b.paid)}` : ''}</small></span>
                <b>{lkr(b.balance)}</b>
              </button>
            );
          })}
          {!open.length && <p className="muted">Nothing owed.</p>}
        </div>
      ) : (
        <Field label="Amount received (LKR)" hint="Clears the oldest items first.">
          <input inputMode="decimal" value={amount} onChange={e => setAmount(e.target.value.replace(/[^\d.]/g, ''))} placeholder="e.g. 2000" />
        </Field>
      )}
      <Field label="Paid by">
        <Segmented value={method} onChange={setMethod} options={METHODS.map(v => ({ value: v, label: methodLabel[v] }))} />
      </Field>
    </Modal>
  );
}

/* ------------------------------------------------------------ freeze */

const REASONS = ['Travelling', 'Injury', 'Illness', 'Exams', 'Work trip'];

export function FreezeDialog({ memberId, onClose }: { memberId: string; onClose: () => void }) {
  const m = useModel();
  const toast = useToast();
  const member = m.memberById.get(memberId)!;
  const status = m.statusOf(memberId);
  const plan = status.planId ? m.planById.get(status.planId) : undefined;
  const [from, setFrom] = useState(addDays(m.today, 1));
  const [days, setDays] = useState(m.doc.settings.minFreezeDays);
  const [reason, setReason] = useState(REASONS[0]!);
  const [busy, setBusy] = useState(false);
  const allowance = plan?.freezeDaysPerYear ?? 0;
  const used = freezeDaysUsed(memberId, from, m.doc.freezes);
  const check = requestFreeze({
    memberId, from, days, reason, today: m.today, plans: m.doc.plans, terms: m.doc.terms, freezes: m.doc.freezes,
    settings: m.doc.settings, newId: () => 'preview',
  });
  const after = check.ok ? membershipStatus(memberId, m.today, m.doc.terms, [...m.doc.freezes, check.freeze], m.doc.settings) : undefined;

  return (
    <Modal title={`Freeze · ${member.name}`} onClose={onClose} foot={<>
      <Button kind="ghost" onClick={onClose}>Cancel</Button>
      <Button kind="fill" disabled={busy || !check.ok} onClick={async () => {
        setBusy(true);
        try {
          await store.freeze({ memberId, from, days, reason, actor: DESK });
          toast(`Frozen for ${days} days. New expiry ${dateLabel(after!.expiresOn!, true)}. Member told on WhatsApp.`);
          onClose();
        } catch (e) { toast((e as Error).message, 'err'); setBusy(false); }
      }}>Freeze {days} days</Button>
    </>}>
      <p className="muted">{plan?.name} plan · {allowance ? `${Math.max(allowance - used, 0)} of ${allowance} freeze days left this year` : 'this plan cannot be frozen'}</p>
      <div className="grid2">
        <Field label="From"><input type="date" value={from} min={m.today} onChange={e => setFrom(e.target.value)} /></Field>
        <Field label="Days"><input type="number" min={m.doc.settings.minFreezeDays} max={Math.max(allowance, 7)} value={days} onChange={e => setDays(Number(e.target.value) || 0)} /></Field>
      </div>
      <Field label="Reason">
        <div className="chips">{REASONS.map(r => <button key={r} className={`chip${r === reason ? ' on' : ''}`} onClick={() => setReason(r)}>{r}</button>)}</div>
      </Field>
      {check.ok
        ? <dl className="kv"><dt>Frozen</dt><dd>{dateLabel(from, true)} – {dateLabel(addDays(from, days - 1), true)}</dd><dt>Expiry moves</dt><dd>{dateLabel(status.expiresOn!, true)} → <b>{dateLabel(after!.expiresOn!, true)}</b></dd></dl>
        : <p className="warn-note"><Icon name="alert" size={14} />{check.reason}</p>}
    </Modal>
  );
}

/* ------------------------------------------------------------ reminders */

export function ReminderDialog({ memberIds, onClose }: { memberIds: string[]; onClose: () => void }) {
  const m = useModel();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const targets = memberIds.map(id => ({ member: m.memberById.get(id)!, s: m.statusOf(id) })).filter(t => t.member && t.s.expiresOn);
  const first = targets[0];
  const plan = first?.s.planId ? m.planById.get(first.s.planId) : undefined;
  const preview = first && (first.s.daysLeft >= 0
    ? gymTemplates.renewal_due(m.doc.settings.brand, { name: first.member.name, memberNo: first.member.memberNo, plan: plan?.name ?? '', until: niceDate(first.s.expiresOn!), days: first.s.daysLeft })
    : gymTemplates.expired(m.doc.settings.brand, { name: first.member.name, memberNo: first.member.memberNo, on: niceDate(first.s.expiresOn!) }));
  return (
    <Modal title="Send renewal reminders" onClose={onClose} foot={<>
      <Button kind="ghost" onClick={onClose}>Cancel</Button>
      <Button kind="wa" icon="whatsapp" disabled={busy || !targets.length} onClick={async () => {
        setBusy(true);
        const sent = await store.sendRenewalReminders(targets.map(t => t.member.id));
        toast(`${sent.length} WhatsApp reminders sent (demo preview)`);
        onClose();
      }}>Send {targets.length} on WhatsApp</Button>
    </>}>
      <p className="muted">Each member gets one message with their own plan and date, and a link to renew online.</p>
      {preview && <WaBubble from={m.doc.settings.brand.name} to={first!.member.phone} body={preview} time={timeLabel(m.time)} />}
      <p className="muted small">Real system: a WhatsApp utility message (about LKR 0.70 each), SMS if the number has no WhatsApp. Automatic reminders go {m.doc.settings.reminderDays.join(' and ')} days before expiry.</p>
    </Modal>
  );
}

/* ------------------------------------------------------------ new member */

export function NewMemberDialog({ onClose, onCreated }: { onClose: () => void; onCreated?: (id: string) => void }) {
  const m = useModel();
  const toast = useToast();
  const [f, setF] = useState({ name: '', gender: 'f' as 'f' | 'm', phone: '', eName: '', ePhone: '', health: '', planId: 'monthly' });
  const [method, setMethod] = useState<PayMethod>('cash');
  const [busy, setBusy] = useState(false);
  const plan = m.planById.get(f.planId)!;
  const ok = f.name.trim().length > 2 && f.phone.replace(/\D/g, '').length >= 9;
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });

  return (
    <Modal title="New member" onClose={onClose} wide foot={<>
      <Button kind="ghost" onClick={onClose}>Cancel</Button>
      <Button kind="fill" icon="check" disabled={busy || !ok} onClick={async () => {
        setBusy(true);
        const member = await store.saveMember({
          id: '', memberNo: '', name: f.name.trim(), gender: f.gender, phone: f.phone.trim(), joinedOn: m.today, status: 'active',
          emergency: f.eName ? { name: f.eName, phone: f.ePhone } : undefined, healthNote: f.health || undefined,
        });
        const r = await store.renewMembership({ memberId: member.id, planId: f.planId, pay: { method, receivedBy: DESK } });
        toast(<>Welcome {member.name.split(' ')[0]}! {member.memberNo} · receipt <b>{r.payment!.receiptNo}</b></>);
        onCreated?.(member.id);
        onClose();
      }}>Add and take {lkr(plan.price + plan.joiningFee)}</Button>
    </>}>
      <div className="grid2">
        <Field label="Full name"><input value={f.name} onChange={set('name')} placeholder="e.g. Nimali Perera" /></Field>
        <Field label="Mobile (WhatsApp)"><input value={f.phone} onChange={set('phone')} placeholder="07X XXX XXXX" inputMode="tel" /></Field>
        <Field label="Gender"><Segmented value={f.gender} onChange={g => setF({ ...f, gender: g })} options={[{ value: 'f', label: 'Female' }, { value: 'm', label: 'Male' }]} /></Field>
        <Field label="Plan">
          <select value={f.planId} onChange={set('planId')}>{m.doc.plans.filter(p => p.active).map(p => <option key={p.id} value={p.id}>{p.name} · {lkr(p.price)}</option>)}</select>
        </Field>
        <Field label="Emergency contact"><input value={f.eName} onChange={set('eName')} placeholder="Name (relation)" /></Field>
        <Field label="Emergency phone"><input value={f.ePhone} onChange={set('ePhone')} inputMode="tel" /></Field>
      </div>
      <Field label="Health notes (optional, private)"><input value={f.health} onChange={set('health')} placeholder="Injuries, conditions the trainers should know" /></Field>
      <dl className="kv">
        <dt>{plan.name}</dt><dd>{lkr(plan.price)} · {dateLabel(m.today, true)} – {dateLabel(termEndDate(m.today, plan.months), true)}</dd>
        {plan.joiningFee > 0 && <><dt>Joining fee</dt><dd>{lkr(plan.joiningFee)}</dd></>}
      </dl>
      <Field label="Paid by"><Segmented value={method} onChange={setMethod} options={METHODS.map(v => ({ value: v, label: methodLabel[v] }))} /></Field>
    </Modal>
  );
}

/* ------------------------------------------------------------ online sign-ups */

export function JoinsDialog({ onClose }: { onClose: () => void }) {
  const m = useModel();
  const toast = useToast();
  const joins = m.doc.joins.filter(j => j.status === 'new');
  const [method, setMethod] = useState<PayMethod>('cash');
  return (
    <Modal title={`Online sign-ups · ${joins.length} waiting`} onClose={onClose} wide foot={<Button kind="ghost" onClick={onClose}>Done</Button>}>
      <p className="muted">They signed up on the website. Check their NIC at the desk, take the first payment and approve.</p>
      <Field label="Paid by"><Segmented value={method} onChange={setMethod} options={METHODS.map(v => ({ value: v, label: methodLabel[v] }))} /></Field>
      <div className="plist">
        {joins.map(j => {
          const plan = m.planById.get(j.planId)!;
          return (
            <div key={j.id}>
              <Avatar initials={initialsOf(j.name)} color={avatarColor(j.id)} size={32} />
              <span>{j.name}<small>{j.phone} · {plan.name} {lkr(plan.price + plan.joiningFee)} · signed up {dateLabel(j.submittedAt)} {timeLabel(j.submittedAt.slice(11, 16))}{j.healthNote ? ` · ${j.healthNote}` : ''}</small></span>
              <span className="end">
                <button className="link muted" onClick={async () => { await store.rejectJoin(j.id, DESK); toast(`${j.name}'s sign-up rejected`); }}>Reject</button>
                <Button kind="fill" className="sm" onClick={async () => {
                  const mem = await store.approveJoin(j.id, DESK, { method, receivedBy: DESK });
                  toast(<>{mem.name} is now {mem.memberNo}. Welcome message sent.</>);
                }}>Approve + receipt</Button>
              </span>
            </div>
          );
        })}
        {!joins.length && <p className="muted">No sign-ups waiting.</p>}
      </div>
    </Modal>
  );
}

/* ------------------------------------------------------------ void */

export function VoidDialog({ paymentId, onClose }: { paymentId: string; onClose: () => void }) {
  const m = useModel();
  const toast = useToast();
  const p = m.doc.payments.find(x => x.id === paymentId)!;
  const [reason, setReason] = useState('');
  return (
    <Modal title={`Void receipt ${p.receiptNo}`} onClose={onClose} foot={<>
      <Button kind="ghost" onClick={onClose}>Keep it</Button>
      <Button kind="danger" disabled={reason.trim().length < 4} onClick={async () => {
        await store.voidPayment(p.id, reason.trim(), 'Owner');
        toast(`Receipt ${p.receiptNo} voided. The items are due again.`);
        onClose();
      }}>Void receipt</Button>
    </>}>
      <p className="muted"><Icon name="alert" size={14} /> Receipts are never deleted. Voiding keeps the record, marks it void and puts the items back to due. It's written to the audit log.</p>
      <Field label="Reason"><input value={reason} onChange={e => setReason(e.target.value)} placeholder="e.g. entered for the wrong member" /></Field>
    </Modal>
  );
}
