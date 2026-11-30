import { formatLKR, monthLabel } from '@demo/engine-membership';
import type { MemberState, MembershipStatus } from '@demo/engine-gym';

export const lkr = (cents: number) => formatLKR(cents);
export const lkrShort = (cents: number) => formatLKR(cents, { symbol: false });
export const month = (period: string, style: 'long' | 'short' = 'short') => monthLabel(period, style);

export function dateLabel(date: string, withYear = false): string {
  const d = new Date(`${date.slice(0, 10)}T00:00:00Z`);
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', ...(withYear ? { year: 'numeric' } : {}), timeZone: 'UTC' });
}

export function longDate(date: string): string {
  return new Date(`${date}T00:00:00Z`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
}

export function timeLabel(hhmm: string): string {
  const [h, m] = hhmm.split(':').map(Number) as [number, number];
  const h12 = ((h + 11) % 12) + 1;
  return `${h12}:${String(m).padStart(2, '0')} ${h >= 12 ? 'pm' : 'am'}`;
}

export const stampLabel = (stamp: string) => `${dateLabel(stamp)}, ${timeLabel(stamp.slice(11, 16))}`;

/** "Today", "Yesterday" or "28 Nov". */
export function relDay(date: string, today: string): string {
  const diff = Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${date.slice(0, 10)}T00:00:00Z`)) / 86_400_000);
  return diff === 0 ? 'Today' : diff === 1 ? 'Yesterday' : dateLabel(date);
}

export const methodLabel: Record<string, string> = {
  cash: 'Cash', card: 'Card', bank: 'Bank transfer', online: 'Online', lankaqr: 'LankaQR',
};

export const stateLabel: Record<MemberState, string> = {
  none: 'No plan', upcoming: 'Starts soon', active: 'Active', expiring: 'Expiring', grace: 'Grace', expired: 'Expired', frozen: 'Frozen',
};

export const stateTone = (s: MemberState): 'paid' | 'due' | 'info' | 'mute' | 'warn' =>
  s === 'active' ? 'paid' : s === 'expiring' ? 'warn' : s === 'grace' || s === 'expired' ? 'due' : s === 'frozen' || s === 'upcoming' ? 'info' : 'mute';

/** Short status text for lists: "12 days left", "Ends today", "Expired 3 days ago". */
export function statusNote(s: MembershipStatus): string {
  if (s.state === 'none') return 'No membership';
  if (s.state === 'frozen') return `Frozen until ${dateLabel(s.frozenUntil!)}`;
  if (s.state === 'upcoming') return `Starts ${dateLabel(s.startsOn!)}`;
  const d = s.daysLeft;
  if (d === 0) return 'Ends today';
  if (d > 0) return `${d} day${d === 1 ? '' : 's'} left`;
  return `Expired ${-d} day${d === -1 ? '' : 's'} ago`;
}

const avatarColors = ['#0B4FC4', '#0E9F6E', '#7C3AED', '#C2410C', '#0891B2', '#DB2777', '#B45309', '#15803D', '#4F46E5', '#BE123C'];
export const avatarColor = (id: string) =>
  avatarColors[[...id].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7) % avatarColors.length]!;
