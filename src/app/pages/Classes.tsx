// Group classes: the week as seven day lists (no overlapping calendar
// blocks), with how full each class is. Open a class to see who booked, mark
// attendance and book a member in.

import { useMemo, useState } from 'react';
import { Avatar, Button, Empty, Modal, Page, Pill, initialsOf, useToast } from '@demo/shell';
import { addDays, weekday } from '@demo/engine-membership';
import { activeBookings, classDates, minutes, slotOn, type ClassBooking, type GymClass } from '@demo/engine-gym';
import { store } from '../../data/store.ts';
import { useModel } from '../model.tsx';
import { avatarColor, dateLabel, timeLabel } from '../format.ts';
import { MemberPicker } from '../parts/dialogs.tsx';

const DAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
export const CLASS_COLOR: Record<string, string> = {
  'cl-zumba': '#DB2777', 'cl-crossfit': '#C2410C', 'cl-ladiesyoga': '#7C3AED', 'cl-ladiesstrength': '#9333EA',
  'cl-stretch': '#0891B2', 'cl-weekendyoga': '#0E9F6E',
};

export function Classes({ openMember }: { openMember: (id: string) => void }) {
  const m = useModel();
  const { doc, today } = m;
  const [week, setWeek] = useState(0);
  const [open, setOpen] = useState<{ classId: string; date: string } | null>(null);
  const monday = addDays(today, -((weekday(today) + 6) % 7) + week * 7);
  const days = Array.from({ length: 7 }, (_, i) => addDays(monday, i));

  const stats = useMemo(() => {
    const from = addDays(today, -28);
    const past = doc.bookings.filter(b => b.date >= from && b.date < today);
    const held = past.filter(b => b.status === 'attended' || b.status === 'noshow');
    const noShow = held.length ? Math.round(held.filter(b => b.status === 'noshow').length / held.length * 100) : 0;
    const occ = doc.classes.flatMap(c => classDates(c, monday, 7).map(date => ({ c, date })));
    const fills = occ.map(o => activeBookings(o.c.id, o.date, doc.bookings).length / o.c.capacity);
    const avgFill = fills.length ? Math.round(fills.reduce((a, b) => a + b, 0) / fills.length * 100) : 0;
    const byClass = doc.classes.map(c => ({ c, n: past.filter(b => b.classId === c.id && b.status === 'attended').length }))
      .sort((a, b) => b.n - a.n);
    return { sessions: occ.length, avgFill, noShow, top: byClass[0] };
  }, [doc, today, monday]);

  return (
    <Page className="classes" title="Classes" sub={<span className="date-chip">{dateLabel(days[0]!)} – {dateLabel(days[6]!, true)}</span>} actions={<>
      <div className="seg">
        <button className={week === -1 ? 'on' : ''} onClick={() => setWeek(-1)}>Last week</button>
        <button className={week === 0 ? 'on' : ''} onClick={() => setWeek(0)}>This week</button>
        <button className={week === 1 ? 'on' : ''} onClick={() => setWeek(1)}>Next week</button>
      </div>
    </>}>
      <section className="pay-kpis cls-kpis">
        <div><span>Classes this week</span><b>{stats.sessions}</b><em>{doc.classes.length} class types</em></div>
        <div><span>Average fill</span><b>{stats.avgFill}%</b><em>of places booked</em></div>
        <div><span>No-shows</span><b className={stats.noShow > 8 ? 'due' : ''}>{stats.noShow}%</b><em>last 4 weeks · 3 in 30 days blocks booking</em></div>
        <div><span>Most popular</span><b>{stats.top?.c.name}</b><em>{stats.top?.n} attended in 4 weeks</em></div>
      </section>

      <div className="week">
        {days.map(date => {
          const items = doc.classes
            .map(c => ({ c, slot: slotOn(c, date) }))
            .filter((x): x is { c: GymClass; slot: NonNullable<typeof x.slot> } => !!x.slot)
            .sort((a, b) => minutes(a.slot.start) - minutes(b.slot.start));
          return (
            <div key={date} className={`week-day${date === today ? ' today' : ''}`}>
              <h4><b>{DAY[weekday(date)]}</b> {dateLabel(date)}{date === today && <em>Today</em>}</h4>
              {items.map(({ c, slot }) => {
                const n = activeBookings(c.id, date, doc.bookings).length;
                const ended = date < today || (date === today && slot.end <= m.time);
                const live = date === today && slot.start <= m.time && m.time < slot.end;
                const trainer = m.trainerById.get(c.trainerId);
                return (
                  <button key={c.id} className={`cls-card${ended ? ' ended' : ''}${live ? ' live' : ''}`} style={{ borderLeftColor: CLASS_COLOR[c.id] }} onClick={() => setOpen({ classId: c.id, date })}>
                    <span className="t">{timeLabel(slot.start)}{live && <em>Now</em>}</span>
                    <b>{c.name}</b>
                    <small>{trainer?.name.split(' ')[0]} · {c.room}</small>
                    <span className="fill"><i style={{ width: `${Math.min(100, n / c.capacity * 100)}%`, background: CLASS_COLOR[c.id] }} /></span>
                    <small className="n">{n}/{c.capacity} booked{c.access === 'ladies' ? ' · Ladies' : c.access === 'daytime' ? ' · Off-peak OK' : ''}</small>
                  </button>
                );
              })}
              {!items.length && <p className="muted small">No classes</p>}
            </div>
          );
        })}
      </div>

      {open && <ClassDialog classId={open.classId} date={open.date} onClose={() => setOpen(null)} openMember={id => { setOpen(null); openMember(id); }} />}
    </Page>
  );
}

function ClassDialog({ classId, date, onClose, openMember }: { classId: string; date: string; onClose: () => void; openMember: (id: string) => void }) {
  const m = useModel();
  const toast = useToast();
  const [adding, setAdding] = useState(false);
  const c = m.classById.get(classId)!;
  const slot = slotOn(c, date)!;
  const trainer = m.trainerById.get(c.trainerId);
  const list = m.doc.bookings.filter(b => b.classId === classId && b.date === date)
    .sort((a, b) => (a.status === 'cancelled' ? 1 : 0) - (b.status === 'cancelled' ? 1 : 0) || a.bookedAt.localeCompare(b.bookedAt));
  const n = activeBookings(classId, date, m.doc.bookings).length;
  const started = date < m.today || (date === m.today && slot.start <= m.time);
  const label: Record<ClassBooking['status'], string> = { booked: 'Booked', attended: 'Came', noshow: 'No-show', cancelled: 'Cancelled' };
  const tone = (s: ClassBooking['status']) => (s === 'attended' ? 'paid' : s === 'noshow' ? 'due' : s === 'cancelled' ? 'mute' : 'info');

  return (
    <Modal wide title={`${c.name} · ${DAY[weekday(date)]} ${dateLabel(date)}, ${timeLabel(slot.start)}`} onClose={onClose} foot={<>
      <span className="muted small sp">{trainer?.name} · {c.room} · {n} of {c.capacity} places</span>
      {!started && <Button icon="plus" onClick={() => setAdding(true)} disabled={n >= c.capacity}>Book a member</Button>}
      <Button kind="ghost" onClick={onClose}>Close</Button>
    </>}>
      {started && list.some(b => b.status === 'booked') && (
        <div className="tools">
          <span className="muted small">Class has started: mark who came.</span>
          <Button className="sm" onClick={async () => {
            for (const b of list.filter(x => x.status === 'booked')) await store.markBooking(b.id, 'attended');
            toast('Everyone booked marked as came');
          }}>Mark all as came</Button>
        </div>
      )}
      <div className="plist roster">
        {list.map(b => {
          const x = m.memberById.get(b.memberId);
          return (
            <div key={b.id} className={b.status === 'cancelled' ? 'void' : ''}>
              <Avatar initials={initialsOf(x?.name ?? '?')} color={avatarColor(b.memberId)} size={28} />
              <button className="who-link" onClick={() => openMember(b.memberId)}>{x?.name}<small>{x?.memberNo}</small></button>
              <span className="end">
                <Pill tone={tone(b.status)}>{label[b.status]}</Pill>
                {started && b.status !== 'cancelled' && <>
                  <button className="link" onClick={() => store.markBooking(b.id, 'attended')}>Came</button>
                  <button className="link muted" onClick={() => store.markBooking(b.id, 'noshow')}>No-show</button>
                </>}
                {!started && b.status === 'booked' && <button className="link muted" onClick={async () => {
                  try { await store.cancelBooking(b.id); toast(`${x?.name.split(' ')[0]}'s booking cancelled`); }
                  catch (e) { toast((e as Error).message, 'err'); }
                }}>Cancel</button>}
              </span>
            </div>
          );
        })}
        {!list.length && <Empty>No bookings yet.</Empty>}
      </div>
      {adding && (
        <Modal title={`Book into ${c.name}`} onClose={() => setAdding(false)}>
          <p className="muted small">Same rules as the member app: an active plan, ladies-only classes for women, off-peak plans for daytime classes only.</p>
          <MemberPicker onPick={async x => {
            try {
              await store.bookClass({ classId, date, memberId: x.id });
              toast(`${x.name} booked. WhatsApp confirmation sent.`);
              setAdding(false);
            } catch (e) { toast((e as Error).message, 'err'); }
          }} />
        </Modal>
      )}
    </Modal>
  );
}

