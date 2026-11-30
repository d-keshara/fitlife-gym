// All members with live status. Filters match the questions the desk asks
// all day: who is expiring, who is in grace, who owes, who is frozen.

import { useMemo, useState } from 'react';
import { Avatar, Button, Chips, Empty, Page, Pill, Search, initialsOf } from '@demo/shell';
import type { MemberState } from '@demo/engine-gym';
import { useModel } from '../model.tsx';
import { avatarColor, dateLabel, lkr, relDay, stateLabel, stateTone, statusNote } from '../format.ts';
import { JoinsDialog, NewMemberDialog, ReminderDialog } from '../parts/dialogs.tsx';

type Filter = 'all' | 'current' | 'expiring' | 'grace' | 'expired' | 'frozen' | 'owes';
type Sort = 'name' | 'expiry' | 'joined';

export function Members({ openMember, start = null }: { openMember: (id: string) => void; start?: 'joins' | null }) {
  const m = useModel();
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<Filter>('current');
  const [planId, setPlanId] = useState('all');
  const [gender, setGender] = useState<'all' | 'f' | 'm'>('all');
  const [sort, setSort] = useState<Sort>('name');
  const [dialog, setDialog] = useState<null | 'new' | 'joins' | 'remind'>(start);
  const joins = m.doc.joins.filter(j => j.status === 'new').length;

  const counts = useMemo(() => {
    const c: Record<Filter, number> = { all: 0, current: 0, expiring: 0, grace: 0, expired: 0, frozen: 0, owes: 0 };
    for (const x of m.doc.members) {
      const s = m.statusOf(x.id).state;
      c.all++;
      if (s === 'active' || s === 'expiring' || s === 'grace') c.current++;
      if (s === 'expiring' || s === 'grace' || s === 'expired' || s === 'frozen') c[s as Filter]++;
      if (m.owed(x.id) > 0) c.owes++;
    }
    return c;
  }, [m]);

  const rows = useMemo(() => {
    const s = q.trim().toLowerCase();
    const match = (state: MemberState, id: string) => {
      switch (filter) {
        case 'all': return true;
        case 'current': return state === 'active' || state === 'expiring' || state === 'grace';
        case 'owes': return m.owed(id) > 0;
        default: return state === filter;
      }
    };
    const list = m.doc.members.filter(x => {
      const st = m.statusOf(x.id);
      if (!match(st.state, x.id)) return false;
      if (planId !== 'all' && st.planId !== planId) return false;
      if (gender !== 'all' && x.gender !== gender) return false;
      return !s || x.name.toLowerCase().includes(s) || x.memberNo.toLowerCase().includes(s) || x.phone.replace(/\s/g, '').includes(s.replace(/\s/g, ''));
    });
    return list.sort((a, b) => {
      if (sort === 'expiry') return (m.statusOf(a.id).expiresOn ?? '9').localeCompare(m.statusOf(b.id).expiresOn ?? '9');
      if (sort === 'joined') return b.joinedOn.localeCompare(a.joinedOn);
      return a.name.localeCompare(b.name);
    });
  }, [m, q, filter, planId, gender, sort]);

  const remindable = rows.filter(x => {
    const st = m.statusOf(x.id).state;
    return st === 'expiring' || st === 'grace' || st === 'expired';
  });

  return (
    <Page className="members" title="Members" sub={<span className="muted">{counts.current} current · {counts.all} on record</span>} actions={<>
      {joins > 0 && <Button icon="admissions" onClick={() => setDialog('joins')}>{joins} online sign-up{joins === 1 ? '' : 's'}</Button>}
      <Button kind="fill" icon="plus" onClick={() => setDialog('new')}>New member</Button>
    </>}>
      <div className="tools">
        <Search value={q} onChange={setQ} placeholder="Name, phone or FL number" />
        <Chips value={filter} onChange={setFilter} options={([
          ['current', 'Current'], ['expiring', 'Expiring'], ['grace', 'Grace'], ['expired', 'Expired'], ['frozen', 'Frozen'], ['owes', 'Owes'], ['all', 'All'],
        ] as [Filter, string][]).map(([value, label]) => ({ value, label: <>{label} <i className="n">{counts[value]}</i></> }))} />
        <span className="sp" />
        <select className="sel" value={planId} onChange={e => setPlanId(e.target.value)}>
          <option value="all">All plans</option>
          {m.doc.plans.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
        <select className="sel" value={gender} onChange={e => setGender(e.target.value as 'all' | 'f' | 'm')}>
          <option value="all">Everyone</option><option value="f">Women</option><option value="m">Men</option>
        </select>
        <select className="sel" value={sort} onChange={e => setSort(e.target.value as Sort)}>
          <option value="name">Sort: name</option><option value="expiry">Sort: expiry</option><option value="joined">Sort: newest</option>
        </select>
        {remindable.length > 0 && <Button kind="wa" icon="whatsapp" onClick={() => setDialog('remind')}>Remind {remindable.length}</Button>}
      </div>

      <div className="tbl grow">
        <div className="tbl-scroll">
          <div className="tr h mem-row"><span>Member</span><span>Plan</span><span>Status</span><span>Expires</span><span>Last visit</span><span className="end">Owes</span></div>
          {rows.map(x => {
            const s = m.statusOf(x.id);
            const plan = s.planId ? m.planById.get(s.planId) : undefined;
            const owed = m.owed(x.id);
            const last = m.lastVisit.get(x.id);
            return (
              <div key={x.id} className="tr click mem-row" onClick={() => openMember(x.id)}>
                <span className="who"><Avatar initials={initialsOf(x.name)} color={avatarColor(x.id)} size={30} /><span><b>{x.name}</b><small>{x.memberNo} · {x.phone}</small></span></span>
                <span>{plan?.name ?? '–'}{plan?.access === 'offpeak' && <small>Weekdays 9–4</small>}</span>
                <span><Pill tone={stateTone(s.state)}>{stateLabel[s.state]}</Pill><small>{statusNote(s)}</small></span>
                <span>{s.expiresOn ? dateLabel(s.expiresOn, true) : '–'}</span>
                <span>{last ? relDay(last, m.today) : '–'}</span>
                <span className={`end ${owed ? 'owes' : 'muted'}`}>{owed ? lkr(owed) : '–'}</span>
              </div>
            );
          })}
          {!rows.length && <Empty icon="search">No members match these filters.</Empty>}
        </div>
      </div>

      {dialog === 'new' && <NewMemberDialog onClose={() => setDialog(null)} onCreated={openMember} />}
      {dialog === 'joins' && <JoinsDialog onClose={() => setDialog(null)} />}
      {dialog === 'remind' && <ReminderDialog memberIds={remindable.map(x => x.id)} onClose={() => setDialog(null)} />}
    </Page>
  );
}
