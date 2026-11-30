// The owner's overview, matching the Business Management System ad: four
// KPIs, member growth, payments, busy hours, recent members, who to remind,
// and the live door feed. Everything is computed from the store for today.

import { useMemo, useState } from 'react';
import { Avatar, Button, Card, Donut, Legend, Page, Pill, Search, initialsOf } from '@demo/shell';
import { addDays, periodOf, weekday } from '@demo/engine-membership';
import {
  chargeBalances, checkinsByHour, dashboardKpis, memberGrowth, paymentsSplit, renewalTargets,
} from '@demo/engine-gym';
import { useModel } from '../model.tsx';
import { avatarColor, dateLabel, lkr, lkrShort, longDate, month, relDay, stateLabel, stateTone, statusNote, timeLabel } from '../format.ts';
import { HourBars, LineArea, Spark } from '../parts/charts.tsx';
import { NewMemberDialog, ReminderDialog, RenewDialog } from '../parts/dialogs.tsx';

export function Dashboard({ openMember, go }: { openMember: (id: string) => void; go: (p: string) => void }) {
  const m = useModel();
  const [dialog, setDialog] = useState<null | 'renew' | 'new' | 'remind'>(null);
  const [q, setQ] = useState('');
  const { doc, today } = m;
  const settings = doc.settings;

  const d = useMemo(() => {
    const k = dashboardKpis(doc, today, settings);
    const growth = memberGrowth(doc, today, settings, 6);
    const prev = growth.at(-2)?.members ?? 0;
    const split = paymentsSplit(doc, today);
    // paid share of each month's charges, for the sparkline
    const paidSpark = growth.map(g => {
      const due = chargeBalances(doc.charges.filter(c => periodOf(c.dueOn) === g.period && c.dueOn <= today), doc.payments, today);
      const all = [...due.values()];
      const total = all.reduce((t, b) => t + b.charge.amount, 0);
      return total ? Math.round(all.reduce((t, b) => t + b.paid, 0) / total * 100) : 100;
    });
    const renewSpark = Array.from({ length: 6 }, (_, i) => {
      const from = addDays(today, -7 * (6 - i)), to = addDays(from, 6);
      return doc.terms.filter(t => t.endsOn >= from && t.endsOn <= to).length;
    });
    const dayCounts = Array.from({ length: 14 }, (_, i) => {
      const day = addDays(today, i - 13);
      return doc.checkins.filter(c => c.at.startsWith(day) && c.result !== 'denied').length;
    });
    // usual = average of the same weekday over the last four weeks
    const sameDays = [7, 14, 21, 28].map(n => addDays(today, -n));
    const usual = Array.from({ length: 24 }, (_, h) => sameDays.reduce((s, day) => s + checkinsByHour(doc.checkins, day)[h]!, 0) / sameDays.length);
    const todayHours = checkinsByHour(doc.checkins, today);
    const nowHour = Number(m.time.slice(0, 2));
    const usualSoFar = usual.slice(0, nowHour).reduce((a, b) => a + b, 0) + usual[nowHour]! * Number(m.time.slice(3, 5)) / 60;
    const vsUsual = usualSoFar > 3 ? Math.round((k.checkinsToday / usualSoFar - 1) * 100) : null;
    const targets = renewalTargets(doc, today, settings, 0);
    const recent = [...doc.members].filter(x => x.status === 'active').sort((a, b) => b.joinedOn.localeCompare(a.joinedOn) || b.memberNo.localeCompare(a.memberNo)).slice(0, 5);
    const door = [...doc.checkins].sort((a, b) => b.at.localeCompare(a.at)).slice(0, 6);
    return { k, growth, prev, split, paidSpark, renewSpark, dayCounts, usual, todayHours, nowHour, vsUsual, targets, recent, door };
  }, [doc, today, settings, m.time]);

  const paidPct = d.split.total ? Math.round(d.split.paid / d.split.total * 100) : 100;
  const growthPct = d.prev ? Math.round((d.k.active / d.prev - 1) * 100) : 0;
  const expiringWeek = d.targets.filter(t => t.status.state === 'expiring').length;
  const inGrace = d.targets.filter(t => t.status.state === 'grace').length;
  const hits = q.trim().length > 1 ? doc.members.filter(x => {
    const s = q.trim().toLowerCase();
    return x.name.toLowerCase().includes(s) || x.memberNo.toLowerCase().includes(s) || x.phone.replace(/\s/g, '').includes(s.replace(/\s/g, ''));
  }).slice(0, 6) : [];
  const wd = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][weekday(today)];

  return (
    <Page className="dash" title="Membership overview" sub={<span className="date-chip">{longDate(today)}</span>} actions={<>
      <div className="dash-search">
        <Search value={q} onChange={setQ} placeholder="Search name, phone or FL number" />
        {hits.length > 0 && (
          <div className="picker pop">
            {hits.map(x => {
              const s = m.statusOf(x.id);
              return (
                <button key={x.id} onClick={() => { setQ(''); openMember(x.id); }}>
                  <Avatar initials={initialsOf(x.name)} color={avatarColor(x.id)} size={26} />
                  <span>{x.name}<small>{x.memberNo} · {statusNote(s)}</small></span>
                  <Pill tone={stateTone(s.state)}>{stateLabel[s.state]}</Pill>
                </button>
              );
            })}
          </div>
        )}
      </div>
      <Button icon="plus" onClick={() => setDialog('new')}>New member</Button>
      <Button kind="fill" icon="refresh" onClick={() => setDialog('renew')}>Renew + receipt</Button>
    </>}>
      <section className="kpis">
        <button className="kpi" onClick={() => go('/members')}>
          <div><span>Active members</span><b>{d.k.active}</b><em className={growthPct >= 0 ? 'up' : 'down'}>{growthPct >= 0 ? '▲' : '▼'} {Math.abs(growthPct)}% vs {month(d.growth.at(-2)?.period ?? m.period)}<i> · {d.k.frozen} frozen</i></em></div>
          <Spark values={d.growth.map(g => g.members)} color="#0B4FC4" />
        </button>
        <button className="kpi" onClick={() => go('/payments')}>
          <div><span>Paid this month</span><b>{paidPct}%</b><em className="up">{lkr(d.split.paid)} collected</em></div>
          <Spark values={d.paidSpark} color="#16A34A" />
        </button>
        <button className="kpi" onClick={() => go('/reminders')}>
          <div><span>Renewals due</span><b>{d.targets.length}</b><em className="down">{expiringWeek} this week · {inGrace} in grace</em></div>
          <Spark values={d.renewSpark} color="#DC2626" />
        </button>
        <button className="kpi" onClick={() => go('/attendance')}>
          <div><span>Check-ins today</span><b>{d.k.checkinsToday}</b>
            <em className={d.vsUsual === null || d.vsUsual >= 0 ? 'up' : 'down'}>{d.vsUsual === null ? `Opens 5 am · about ${Math.round(d.usual.reduce((a, b) => a + b, 0))} on a ${wd}` : `${d.vsUsual >= 0 ? '▲' : '▼'} ${Math.abs(d.vsUsual)}% vs a usual ${wd}`}</em></div>
          <Spark values={d.dayCounts} color="#12B5D6" />
        </button>
      </section>

      <section className="dash-row2">
        <Card title="Member growth" extra={<small>{month(d.growth[0]!.period)} – {month(d.growth.at(-1)!.period)}</small>} className="fill">
          <LineArea points={d.growth.map(g => ({ label: month(g.period), value: g.members }))} lastLabel={`${d.k.active} members`} />
        </Card>
        <Card title="Payments" extra={<small>{month(m.period, 'long')}</small>} className="fill">
          <div className="pay-donut">
            <Donut size={128} parts={[
              { value: d.split.paid, color: '#16A34A', label: 'Paid' },
              { value: d.split.due, color: '#FCA5A5', label: 'Due' },
            ]} label={<span><b>{paidPct}%</b>collected</span>} />
            <Legend items={[
              { label: 'Paid', color: '#16A34A', value: lkrShort(d.split.paid) },
              { label: 'Due', color: '#FCA5A5', value: lkrShort(d.split.due) },
              { label: 'Online / LankaQR', color: '#0B4FC4', value: `${d.split.onlinePct}%` },
            ]} />
          </div>
        </Card>
        <Card title="Busy hours" extra={<small><i className="sw blue" /> today <i className="sw grey" /> usual {wd}</small>} className="fill">
          <HourBars usual={d.usual} today={d.todayHours} nowHour={d.nowHour} />
        </Card>
      </section>

      <section className="dash-row3">
        <Card title="Recent members" extra={<button className="link" onClick={() => go('/members')}>View all</button>} className="fill">
          <div className="mini-tbl">
            <div className="h"><span>Member</span><span>Plan</span><span>Joined</span><span>Expires</span><span>Status</span></div>
            {d.recent.map(x => {
              const s = m.statusOf(x.id);
              const owes = m.owed(x.id) > 0;
              return (
                <button key={x.id} onClick={() => openMember(x.id)}>
                  <span className="who"><Avatar initials={initialsOf(x.name)} color={avatarColor(x.id)} size={24} /><b>{x.name}</b><small>{x.memberNo}</small></span>
                  <span>{s.planId ? m.planById.get(s.planId)?.name : '–'}</span>
                  <span>{relDay(x.joinedOn, today)}</span>
                  <span>{s.expiresOn ? dateLabel(s.expiresOn, true) : '–'}</span>
                  <span><Pill tone={owes ? 'due' : 'paid'}>{owes ? 'Due' : 'Paid'}</Pill></span>
                </button>
              );
            })}
          </div>
        </Card>
        <Card title="Renewals due" extra={<button className="link" onClick={() => go('/reminders')}>All {d.targets.length}</button>} className="fill">
          <div className="due-list">
            {d.targets.slice(0, 4).map(({ member: x, status: s }) => (
              <button key={x.id} onClick={() => openMember(x.id)}>
                <span><b>{x.name}</b><small>{m.planById.get(s.planId ?? '')?.name} · {s.daysLeft >= 0 ? `ends ${s.daysLeft === 0 ? 'today' : dateLabel(s.expiresOn!)}` : `ended ${dateLabel(s.expiresOn!)}`}</small></span>
                <Pill tone={s.state === 'grace' ? 'due' : 'warn'}>{s.state === 'grace' ? 'Grace' : s.daysLeft === 0 ? 'Today' : `${s.daysLeft} day${s.daysLeft === 1 ? '' : 's'}`}</Pill>
              </button>
            ))}
          </div>
          <Button kind="wa" icon="whatsapp" className="wide" disabled={!d.targets.length} onClick={() => setDialog('remind')}>Send {d.targets.length} WhatsApp reminders</Button>
        </Card>
        <Card title="Door, live" extra={<small>Main entrance</small>} className="fill">
          <div className="door-feed">
            {d.door.map(c => {
              const x = m.memberById.get(c.memberId);
              return (
                <button key={c.id} onClick={() => x && openMember(x.id)}>
                  <i className={`dot ${c.result}`} />
                  <span><b>{x?.name ?? 'Unknown card'}</b><small>{c.reason}</small></span>
                  <em>{c.at.startsWith(today) ? timeLabel(c.at.slice(11, 16)) : relDay(c.at, today)}</em>
                </button>
              );
            })}
          </div>
        </Card>
      </section>

      {dialog === 'renew' && <RenewDialog onClose={() => setDialog(null)} />}
      {dialog === 'new' && <NewMemberDialog onClose={() => setDialog(null)} onCreated={openMember} />}
      {dialog === 'remind' && <ReminderDialog memberIds={d.targets.map(t => t.member.id)} onClose={() => setDialog(null)} />}
    </Page>
  );
}
