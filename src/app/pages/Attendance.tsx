// Who came in, when the gym is busy, and who has stopped coming (the members
// most likely to quit). Manual check-in for members who forgot their card.

import { useMemo, useState } from 'react';
import { Avatar, Button, Card, Chips, Columns, Empty, Modal, Page, Pill, Search, initialsOf, useToast } from '@demo/shell';
import { addDays, colomboNow, weekday } from '@demo/engine-membership';
import { checkinsByHour, isCurrent, type CheckInResult } from '@demo/engine-gym';
import { store } from '../../data/store.ts';
import { useModel } from '../model.tsx';
import { avatarColor, dateLabel, relDay, timeLabel } from '../format.ts';
import { HourBars } from '../parts/charts.tsx';
import { MemberPicker } from '../parts/dialogs.tsx';

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export function Attendance({ openMember }: { openMember: (id: string) => void }) {
  const m = useModel();
  const toast = useToast();
  const { doc, today } = m;
  const [filter, setFilter] = useState<'all' | CheckInResult>('all');
  const [q, setQ] = useState('');
  const [manual, setManual] = useState(false);

  const d = useMemo(() => {
    const todayAll = doc.checkins.filter(c => c.at.startsWith(today)).sort((a, b) => b.at.localeCompare(a.at));
    const allowed = todayAll.filter(c => c.result !== 'denied');
    const sameDays = [7, 14, 21, 28].map(n => addDays(today, -n));
    const usual = Array.from({ length: 24 }, (_, h) => sameDays.reduce((s, day) => s + checkinsByHour(doc.checkins, day)[h]!, 0) / sameDays.length);
    const todayHours = checkinsByHour(doc.checkins, today);
    const nowHour = Number(m.time.slice(0, 2));
    const usualSoFar = usual.slice(0, nowHour).reduce((a, b) => a + b, 0) + usual[nowHour]! * Number(m.time.slice(3, 5)) / 60;
    const daily = Array.from({ length: 28 }, (_, i) => {
      const day = addDays(today, i - 27);
      return { day, n: doc.checkins.filter(c => c.at.startsWith(day) && c.result !== 'denied').length };
    });
    const weekFrom = addDays(today, -6);
    const weekVisits = doc.checkins.filter(c => c.result !== 'denied' && c.at.slice(0, 10) >= weekFrom);
    const uniqueWeek = new Set(weekVisits.map(c => c.memberId)).size;
    const current = doc.members.filter(x => x.status === 'active' && isCurrent(m.statusOf(x.id)));
    const avg = Math.round(daily.slice(-28).reduce((t, x) => t + x.n, 0) / 4 / Math.max(1, current.length) * 10) / 10;
    // busiest hour over the last 4 weeks
    const allHours = checkinsByHour(doc.checkins, addDays(today, -28), addDays(today, -1));
    const peak = allHours.indexOf(Math.max(...allHours));
    // current members who haven't come for 14+ days: the ones to call
    const quiet = current
      .map(x => ({ x, last: m.lastVisit.get(x.id) }))
      .filter(r => !r.last || r.last.slice(0, 10) < addDays(today, -14))
      .filter(r => r.x.joinedOn < addDays(today, -14))
      .sort((a, b) => (a.last ?? '').localeCompare(b.last ?? ''));
    return { todayAll, allowed, usual, todayHours, nowHour, usualSoFar, daily, uniqueWeek, current, avg, peak, quiet };
  }, [doc, today, m]);

  const vs = d.usualSoFar > 3 ? Math.round((d.allowed.length / d.usualSoFar - 1) * 100) : null;
  const feed = d.todayAll.filter(c => filter === 'all' || c.result === filter).filter(c => {
    const s = q.trim().toLowerCase();
    const x = m.memberById.get(c.memberId);
    return !s || !!x && (x.name.toLowerCase().includes(s) || x.memberNo.toLowerCase().includes(s));
  });
  const counts = { all: d.todayAll.length, allowed: d.todayAll.filter(c => c.result === 'allowed').length, grace: d.todayAll.filter(c => c.result === 'grace').length, denied: d.todayAll.filter(c => c.result === 'denied').length };
  const wd = DAYS[weekday(today)];

  return (
    <Page className="attendance" title="Attendance" sub={<span className="date-chip">{dateLabel(today, true)}</span>} actions={<>
      <Button icon="user" onClick={() => setManual(true)}>Manual check-in</Button>
      <Button kind="fill" icon="door" onClick={() => window.open('#/door', '_blank')}>Open door screen</Button>
    </>}>
      <section className="pay-kpis">
        <div><span>Check-ins today</span><b>{d.allowed.length}</b><em className={vs === null ? '' : vs >= 0 ? 'up' : 'down'}>{vs === null ? `about ${Math.round(d.usual.reduce((a, b) => a + b, 0))} on a usual ${wd}` : `${vs >= 0 ? '▲' : '▼'} ${Math.abs(vs)}% vs a usual ${wd} so far`}</em></div>
        <div><span>Stopped at the door today</span><b className={counts.denied ? 'due' : ''}>{counts.denied}</b><em>{counts.grace} let in on grace</em></div>
        <div><span>Different members this week</span><b>{d.uniqueWeek}</b><em>of {d.current.length} current members</em></div>
        <div><span>Visits per member</span><b>{d.avg}</b><em>per week, last 4 weeks</em></div>
        <div><span>Busiest hour</span><b>{timeLabel(`${String(d.peak).padStart(2, '0')}:00`)}</b><em>average over 4 weeks</em></div>
      </section>

      <div className="att-grid">
        <div className="att-left">
          <Card title="Busy hours" extra={<small><i className="sw blue" /> today <i className="sw grey" /> usual {wd}</small>} className="fill">
            <HourBars usual={d.usual} today={d.todayHours} nowHour={d.nowHour} />
          </Card>
          <Card title="Check-ins per day" extra={<small>last 4 weeks · {dateLabel(d.daily[0]!.day)} – today</small>} className="fill">
            <Columns height={140} color="#0B4FC4" data={d.daily.map(x => ({ label: String(Number(x.day.slice(8))), value: x.n, highlight: x.day === today }))} />
          </Card>
        </div>

        <Card title="Today at the door" extra={<Chips value={filter} onChange={setFilter} options={([
          ['all', 'All'], ['allowed', 'In'], ['grace', 'Grace'], ['denied', 'Stopped'],
        ] as ['all' | CheckInResult, string][]).map(([value, label]) => ({ value, label: <>{label} <i className="n">{counts[value]}</i></> }))} />} className="fill">
          <Search value={q} onChange={setQ} placeholder="Find a member in today's list" />
          <div className="att-feed">
            {feed.map(c => {
              const x = m.memberById.get(c.memberId);
              return (
                <button key={c.id} onClick={() => x && openMember(x.id)}>
                  <em>{timeLabel(c.at.slice(11, 16))}</em>
                  <i className={`dot ${c.result}`} />
                  <span><b>{x?.name}</b><small>{c.reason}</small></span>
                  <Pill tone={c.result === 'allowed' ? 'paid' : c.result === 'grace' ? 'warn' : 'due'}>{c.result === 'allowed' ? 'In' : c.result === 'grace' ? 'Grace' : 'Stopped'}</Pill>
                </button>
              );
            })}
            {!feed.length && <Empty icon="door">{d.todayAll.length ? 'Nobody matches.' : 'No check-ins yet today.'}</Empty>}
          </div>
        </Card>

        <Card title="Not seen lately" extra={<small>{d.quiet.length} current member{d.quiet.length === 1 ? '' : 's'}, 14+ days</small>} className="fill">
          <p className="muted small">Members who still have a plan but stopped coming are the ones most likely not to renew. A friendly call now helps.</p>
          <div className="att-feed quiet">
            {d.quiet.slice(0, 40).map(({ x, last }) => (
              <button key={x.id} onClick={() => openMember(x.id)}>
                <Avatar initials={initialsOf(x.name)} color={avatarColor(x.id)} size={28} />
                <span><b>{x.name}</b><small>{last ? `Last visit ${relDay(last, today)} (${Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${last.slice(0, 10)}T00:00:00Z`)) / 86_400_000)} days)` : x.joinedOn < addDays(today, -28) ? 'No visits in the last 4 weeks' : 'No visits since joining'}</small></span>
                <a className="link" href={`tel:${x.phone.replace(/\s/g, '')}`} onClick={e => e.stopPropagation()}>Call</a>
              </button>
            ))}
            {!d.quiet.length && <Empty>Every current member came in the last two weeks.</Empty>}
          </div>
        </Card>
      </div>

      {manual && (
        <Modal title="Manual check-in" onClose={() => setManual(false)}>
          <p className="muted">For a member who forgot their card. The same door rules apply.</p>
          <MemberPicker onPick={async x => {
            const r = await store.checkIn(x.memberNo, colomboNow().stamp);
            toast(`${x.name}: ${r.decision.reason}`, r.decision.result === 'denied' ? 'err' : 'ok');
            setManual(false);
          }} />
        </Modal>
      )}
    </Page>
  );
}
