// Shared read model for all screens: the store snapshot plus lookups most
// pages need (each member's status, balances, maps by id). Rebuilt on every
// store change, so every screen stays live across tabs.

import { createContext, useContext, useMemo, type ReactNode } from 'react';
import type { GymDoc } from '@demo/data';
import { colomboNow, periodOf, type Cents } from '@demo/engine-membership';
import {
  chargeBalances, membershipStatus,
  type ChargeBalance, type GymClass, type Member, type MembershipStatus, type Plan, type Trainer,
} from '@demo/engine-gym';
import { useSnapshot } from '@demo/shell';
import { store } from '../data/store.ts';

export interface Model {
  doc: GymDoc;
  today: string;
  time: string;
  period: string;
  status: Map<string, MembershipStatus>;
  statusOf: (memberId: string) => MembershipStatus;
  memberById: Map<string, Member>;
  planById: Map<string, Plan>;
  trainerById: Map<string, Trainer>;
  classById: Map<string, GymClass>;
  bal: Map<string, ChargeBalance>;
  chargesOf: (memberId: string) => ChargeBalance[];
  owed: (memberId: string) => Cents;
  lastVisit: Map<string, string>;
}

const Ctx = createContext<Model | null>(null);
const load = () => store.snapshot();
const subscribe = (fn: () => void) => store.subscribe(fn);

export function ModelProvider({ children, fallback }: { children: ReactNode; fallback?: ReactNode }) {
  const doc = useSnapshot(load, subscribe);
  const model = useMemo(() => (doc ? build(doc) : null), [doc]);
  if (!model) return <>{fallback}</>;
  return <Ctx.Provider value={model}>{children}</Ctx.Provider>;
}

export function useModel(): Model {
  const m = useContext(Ctx);
  if (!m) throw new Error('ModelProvider missing');
  return m;
}

function build(doc: GymDoc): Model {
  const now = colomboNow();
  const today = now.date;
  const termsBy = group(doc.terms, t => t.memberId);
  const freezesBy = group(doc.freezes, f => f.memberId);
  const status = new Map(doc.members.map(m => [m.id, membershipStatus(m.id, today, termsBy.get(m.id) ?? [], freezesBy.get(m.id) ?? [], doc.settings)]));
  const bal = chargeBalances(doc.charges, doc.payments, today);
  const balBy = group([...bal.values()], b => b.charge.memberId);
  const lastVisit = new Map<string, string>();
  for (const c of doc.checkins) if (c.result !== 'denied') lastVisit.set(c.memberId, c.at); // sorted oldest first
  return {
    doc, today, time: now.time, period: periodOf(today), status,
    statusOf: id => status.get(id) ?? { state: 'none', daysLeft: 0 },
    memberById: new Map(doc.members.map(m => [m.id, m])),
    planById: new Map(doc.plans.map(p => [p.id, p])),
    trainerById: new Map(doc.trainers.map(t => [t.id, t])),
    classById: new Map(doc.classes.map(c => [c.id, c])),
    bal,
    chargesOf: id => (balBy.get(id) ?? []).sort((a, b) => a.charge.dueOn.localeCompare(b.charge.dueOn)),
    owed: id => (balBy.get(id) ?? []).reduce((t, b) => t + b.balance, 0),
    lastVisit,
  };
}

function group<T>(list: T[], key: (x: T) => string): Map<string, T[]> {
  const out = new Map<string, T[]>();
  for (const x of list) {
    const k = key(x);
    const l = out.get(k);
    if (l) l.push(x);
    else out.set(k, [x]);
  }
  return out;
}
