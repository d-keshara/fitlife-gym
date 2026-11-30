// Renewal reminders: who to remind now, what the system will send on its own
// this week, everything already sent, and whether reminders bring renewals.

import { useMemo, useState } from 'react';
import { Avatar, Button, Card, Empty, Modal, Page, Pill, Segmented, WaBubble, initialsOf, useSelection, useToast } from '@demo/shell';
import { addDays } from '@demo/engine-membership';
import { renewalTargets } from '@demo/engine-gym';
import { store } from '../../data/store.ts';
import { useModel } from '../model.tsx';
import { avatarColor, dateLabel, relDay, stateLabel, stateTone, statusNote, timeLabel } from '../format.ts';
import { ReminderDialog } from '../parts/dialogs.tsx';

type Tab = 'now' | 'upcoming' | 'sent';
const TEMPLATE_LABEL: Record<string, string> = {
  renewal_due: 'Renewal due', expired: 'Expired', gym_receipt: 'Receipt', gym_welcome: 'Welcome', freeze_confirmed: 'Freeze',
  class_booked: 'Class booked', pt_reminder: 'PT reminder', join_received: 'Sign-up received',
};
const DAY_CHOICES = [14, 7, 3, 1, 0];

export function Reminders({ openMember }: { openMember: (id: string) => void }) {
  const m = useModel();
  const toast = useToast();
  const [tab, setTab] = useState<Tab>('now');
  const [sending, setSending] = useState<string[] | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [kind, setKind] = useState<'reminders' | 'all'>('reminders');
  const sel = useSelection<string>();
  const { doc, today } = m;
  const settings = doc.settings;

  // soonest first: about to expire, then in grace, then lapsed (most recent first)
  const targets = useMemo(() => {
    const rank = { expiring: 0, grace: 1, expired: 2 } as Record<string, number>;
    return renewalTargets(doc, today, settings, 30).sort((a, b) =>
      (rank[a.status.state] ?? 3) - (rank[b.status.state] ?? 3)
      || (a.status.state === 'expiring' ? a.status.daysLeft - b.status.daysLeft : b.status.daysLeft - a.status.daysLeft));
  }, [doc, today, settings]);
  const lastReminded = useMemo(() => {
    const map = new Map<string, string>();
    for (const msg of doc.messages) {
      if ((msg.template === 'renewal_due' || msg.template === 'expired') && msg.memberId && !map.has(msg.memberId)) map.set(msg.memberId, msg.at);
    }
    return map;
  }, [doc.messages]);

  // what the automatic reminders will send on each of the next 7 days
  const upcoming = useMemo(() => {
    const days: { date: string; rows: { id: string; days: number }[] }[] = [];
    // today's 9 am run has already gone out once it's past 9
    for (let i = m.time >= '09:00' ? 1 : 0; i < 7; i++) {
      const date = addDays(today, i);
      const rows: { id: string; days: number }[] = [];
      for (const x of doc.members) {
        const s = m.statusOf(x.id);
        if (x.status !== 'active' || !s.expiresOn || s.state === 'frozen' || s.state === 'expired' || s.state === 'grace') continue;
        const left = s.daysLeft - i;
        if (settings.reminderDays.includes(left)) rows.push({ id: x.id, days: left });
      }
      days.push({ date, rows });
    }
    return days;
  }, [doc, today, settings, m]);

  const reminders = doc.messages.filter(x => x.template === 'renewal_due' || x.template === 'expired');
  const thisMonth = reminders.filter(x => x.at.startsWith(m.period));
  // a reminder "worked" if the member has a term that starts on or after the reminder day
  const recent = reminders.filter(x => x.at >= addDays(today, -30) && x.at < addDays(today, -3));
  const remindedMembers = [...new Set(recent.map(x => x.memberId!))];
  const renewed = remindedMembers.filter(id => doc.terms.some(t => t.memberId === id && t.startsOn >= (recent.find(r => r.memberId === id)!.at.slice(0, 10))));
  const rate = remindedMembers.length ? Math.round(renewed.length / remindedMembers.length * 100) : 0;
  const outbox = kind === 'reminders' ? reminders : doc.messages;

  const allIds = targets.map(t => t.member.id);
  const allOn = allIds.length > 0 && allIds.every(id => sel.has(id));

  return (
    <Page className="reminders" title="Reminders" actions={
      <Button kind="wa" icon="whatsapp" disabled={!targets.length} onClick={() => setSending(sel.size ? sel.ids : allIds)}>
        {sel.size ? `Send ${sel.size} selected` : `Send all ${targets.length}`}
      </Button>
    }>
      <section className="rem-top">
        <Card title="Automatic reminders" extra={
          <button className={`switch${settings.autoReminders ? ' on' : ''}`} role="switch" aria-checked={settings.autoReminders}
            onClick={async () => { await store.updateSettings({ autoReminders: !settings.autoReminders }); toast(settings.autoReminders ? 'Automatic reminders paused' : 'Automatic reminders on'); }}>
            <i />
          </button>
        }>
          <p className="muted small">{settings.autoReminders ? 'The system sends a WhatsApp reminder at 9 am on these days before a membership ends:' : 'Paused. Turn on to send reminders by themselves at 9 am.'}</p>
          <div className="chips">
            {DAY_CHOICES.map(dd => {
              const on = settings.reminderDays.includes(dd);
              return (
                <button key={dd} className={`chip${on ? ' on' : ''}`} disabled={!settings.autoReminders} onClick={async () => {
                  const next = on ? settings.reminderDays.filter(x => x !== dd) : [...settings.reminderDays, dd].sort((a, b) => b - a);
                  if (!next.length) { toast('Keep at least one reminder day', 'err'); return; }
                  await store.updateSettings({ reminderDays: next });
                }}>{dd === 0 ? 'On the day' : `${dd} day${dd === 1 ? '' : 's'} before`}</button>
              );
            })}
          </div>
        </Card>
        <div className="rem-stats">
          <div><span>To remind now</span><b>{targets.length}</b><em>{targets.filter(t => t.status.state === 'expiring').length} expiring · {targets.filter(t => t.status.state === 'grace').length} in grace · {targets.filter(t => t.status.state === 'expired').length} lapsed</em></div>
          <div><span>Reminders sent this month</span><b>{thisMonth.length}</b><em>about LKR {Math.round(thisMonth.length * 0.7)} in WhatsApp fees</em></div>
          <div><span>Renewed after a reminder</span><b className="up">{rate}%</b><em>{renewed.length} of {remindedMembers.length} members, last 30 days</em></div>
        </div>
      </section>

      <div className="tools">
        <Segmented value={tab} onChange={setTab} options={[
          { value: 'now', label: <>To remind now <i className="n">{targets.length}</i></> },
          { value: 'upcoming', label: <>Coming up <i className="n">{upcoming.reduce((t, d) => t + d.rows.length, 0)}</i></> },
          { value: 'sent', label: 'Sent' },
        ]} />
        {tab === 'sent' && <Segmented value={kind} onChange={setKind} options={[{ value: 'reminders', label: 'Reminders' }, { value: 'all', label: 'All messages' }]} />}
      </div>

      <div className="tbl grow">
        <div className="tbl-scroll">
          {tab === 'now' && <>
            <div className="tr h remind-row">
              <button className={`cb${allOn ? ' on' : ''}`} onClick={() => sel.setAll(allIds, !allOn)} aria-label="Select all">{allOn && '✓'}</button>
              <span>Member</span><span>Plan</span><span>Status</span><span>Last reminded</span><span />
            </div>
            {targets.map(({ member: x, status: s }) => {
              const last = lastReminded.get(x.id);
              return (
                <div key={x.id} className={`tr remind-row${sel.has(x.id) ? ' sel' : ''}`}>
                  <button className={`cb${sel.has(x.id) ? ' on' : ''}`} onClick={() => sel.toggle(x.id)} aria-label={`Select ${x.name}`}>{sel.has(x.id) && '✓'}</button>
                  <button className="who" onClick={() => openMember(x.id)}><Avatar initials={initialsOf(x.name)} color={avatarColor(x.id)} size={30} /><span><b>{x.name}</b><small>{x.memberNo} · {x.phone}</small></span></button>
                  <span>{m.planById.get(s.planId ?? '')?.name}</span>
                  <span><Pill tone={stateTone(s.state)}>{stateLabel[s.state]}</Pill><small>{statusNote(s)}</small></span>
                  <span>{last ? <>{relDay(last, today)}<small>{timeLabel(last.slice(11, 16))}</small></> : <span className="muted">Not yet</span>}</span>
                  <span className="end"><Button kind="line" className="sm" icon="whatsapp" onClick={() => setSending([x.id])}>Remind</Button></span>
                </div>
              );
            })}
            {!targets.length && <Empty>Nobody to remind right now.</Empty>}
          </>}

          {tab === 'upcoming' && upcoming.map(dd => (
            <div key={dd.date} className="up-day">
              <h4>{relDay(dd.date, today) === dateLabel(dd.date) ? dateLabel(dd.date) : `${relDay(dd.date, today)}, ${dateLabel(dd.date)}`}<span className="muted"> · {dd.rows.length} at 9 am</span></h4>
              <div className="up-list">
                {dd.rows.map(r => {
                  const x = m.memberById.get(r.id)!;
                  return <button key={r.id} onClick={() => openMember(r.id)}><b>{x.name}</b><small>{r.days === 0 ? 'ends that day' : `${r.days} day${r.days === 1 ? '' : 's'} before expiry`}</small></button>;
                })}
                {!dd.rows.length && <span className="muted small">Nothing scheduled.</span>}
              </div>
            </div>
          ))}

          {tab === 'sent' && <>
            <div className="tr h sent-row"><span>Sent</span><span>To</span><span>Message</span><span>Type</span></div>
            {outbox.slice(0, 200).map(x => {
              const mem = x.memberId ? m.memberById.get(x.memberId) : undefined;
              return (
                <div key={x.id} className="tr click sent-row" onClick={() => setPreview(x.id)}>
                  <span>{relDay(x.at, today)}<small>{timeLabel(x.at.slice(11, 16))}</small></span>
                  <span><b>{mem?.name ?? x.to}</b><small>{x.to}</small></span>
                  <span className="ellipsis muted">{x.body}</span>
                  <span><Pill tone={x.template === 'expired' ? 'due' : x.template === 'renewal_due' ? 'warn' : 'info'}>{TEMPLATE_LABEL[x.template] ?? x.template}</Pill></span>
                </div>
              );
            })}
            {!outbox.length && <Empty>No messages yet.</Empty>}
          </>}
        </div>
      </div>

      {sending && <ReminderDialog memberIds={sending} onClose={() => { setSending(null); sel.clear(); }} />}
      {preview && (() => {
        const x = doc.messages.find(z => z.id === preview)!;
        return (
          <Modal title="WhatsApp message" onClose={() => setPreview(null)}>
            <WaBubble from={settings.brand.name} to={x.to} body={x.body} time={timeLabel(x.at.slice(11, 16))} />
            <p className="muted small">Sent {relDay(x.at, today)} at {timeLabel(x.at.slice(11, 16))}. Demo preview: nothing was really sent.</p>
          </Modal>
        );
      })()}
    </Page>
  );
}
