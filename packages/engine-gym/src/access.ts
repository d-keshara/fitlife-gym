// The door rule: one function decides whether a member may come in right now
// and gives a short reason that the kiosk and the owner can show.

import { weekday } from '@demo/engine-membership';
import { clock, inAnyWindow, nextOpening, splitStamp, windowAt } from './time.ts';
import type { CheckInResult, GymSettings, Member, MembershipStatus, Plan, Stamp, TimeWindow } from './types.ts';

const DAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** "Mon-Fri 9:00 am - 4:00 pm" for consecutive days. */
export function describeWindow(w: TimeWindow): string {
  const days = [...w.days].sort((a, b) => a - b);
  const run = days.every((d, i) => i === 0 || d === days[i - 1]! + 1);
  const label = run && days.length > 2 ? `${DAY[days[0]!]}-${DAY[days.at(-1)!]}` : days.map(d => DAY[d]).join(', ');
  return `${label} ${clock(w.start)} - ${clock(w.end)}`;
}

const MONTH = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const day = (d: string) => `${Number(d.slice(8))} ${MONTH[Number(d.slice(5, 7)) - 1]}`;

export interface DoorDecision {
  result: CheckInResult;
  reason: string;
}

export function canEnter(
  { member, status, plan, at, settings }: {
    member: Member; status: MembershipStatus; plan?: Plan; at: Stamp; settings: GymSettings;
  },
): DoorDecision {
  const { date, time } = splitStamp(at);
  const deny = (reason: string): DoorDecision => ({ result: 'denied', reason });

  if (!inAnyWindow(settings.open, date, time)) {
    const next = nextOpening(settings.open, date, time);
    const when = next ? (next.date === date ? `today at ${clock(next.start)}` : `${DAY[weekday(next.date)]} at ${clock(next.start)}`) : 'later';
    return deny(`Closed now. Opens ${when}.`);
  }
  if (member.status === 'pending') return deny('Online sign-up not approved yet. Please see the front desk.');
  if (member.status === 'left') return deny('This membership was closed.');

  switch (status.state) {
    case 'none': return deny('No membership yet. Please see the front desk.');
    case 'upcoming': return deny(`Membership starts on ${day(status.startsOn!)}.`);
    case 'frozen': return deny(`Membership frozen until ${day(status.frozenUntil!)}.`);
    case 'expired': return deny(`Membership expired on ${day(status.expiresOn!)}. Please renew.`);
    default: break;
  }

  const ladies = windowAt(settings.ladiesOnly, date, time);
  if (ladies && member.gender === 'm') return deny(`Ladies-only hours until ${clock(ladies.end)}.`);

  if (plan?.access === 'offpeak' && !inAnyWindow(settings.offPeak, date, time)) {
    return deny(`Off-peak plan: ${settings.offPeak.map(describeWindow).join(' and ')}.`);
  }

  if (status.state === 'grace') {
    const ago = -status.daysLeft;
    return { result: 'grace', reason: `Expired ${ago} day${ago === 1 ? '' : 's'} ago. Please renew today.` };
  }
  if (status.state === 'expiring') {
    const left = status.daysLeft;
    return { result: 'allowed', reason: left === 0 ? 'Last day of membership. Renew today.' : `${left} day${left === 1 ? '' : 's'} left. Renew soon.` };
  }
  return { result: 'allowed', reason: `Welcome! Valid until ${day(status.expiresOn!)}.` };
}
