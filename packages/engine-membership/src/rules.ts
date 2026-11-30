// Access and reminder rules: who can open a lesson, who should get a fee
// reminder today, and exam ranks.

import { addDays, daysBetween } from './period.ts';
import type { DateKey, Exam, FeeBalance, Lesson, Result, Settings } from './types.ts';

export type LessonAccess =
  | { open: true; reason: 'paid' | 'grace' | 'free-card' }
  | { open: false; reason: 'unpaid' | 'not-enrolled' };

/**
 * A lesson belongs to a month. The student can open it if that month's fee
 * for the class is paid, they're on a free card, or the fee is still inside
 * the grace days after its due date.
 */
export function lessonAccess(
  lesson: Lesson,
  {
    studentId, enrolled, freeCard, balancesForStudent, today, settings,
  }: {
    studentId: string;
    enrolled: boolean;
    freeCard: boolean;
    balancesForStudent: FeeBalance[];
    today: DateKey;
    settings: Settings;
  },
): LessonAccess {
  if (!enrolled) return { open: false, reason: 'not-enrolled' };
  if (freeCard) return { open: true, reason: 'free-card' };
  const b = balancesForStudent.find(
    x => x.fee.studentId === studentId && x.fee.classId === lesson.classId && x.fee.period === lesson.period,
  );
  // no fee row yet (e.g. this month not generated) counts as unpaid
  if (!b) return { open: false, reason: 'unpaid' };
  if (b.status === 'paid') return { open: true, reason: 'paid' };
  if (today <= addDays(b.fee.dueOn, settings.graceDays)) return { open: true, reason: 'grace' };
  return { open: false, reason: 'unpaid' };
}

export interface ReminderTarget {
  studentId: string;
  fees: FeeBalance[];
  total: number;
}

/**
 * Students with money past due who haven't been reminded in the last
 * `settings.reminderEveryDays` days. `lastReminded` maps studentId -> date.
 */
export function reminderTargets(
  all: Iterable<FeeBalance>,
  { today, settings, lastReminded }: { today: DateKey; settings: Settings; lastReminded: Map<string, DateKey> },
): ReminderTarget[] {
  const byStudent = new Map<string, FeeBalance[]>();
  for (const b of all) {
    if (b.balance === 0 || today <= b.fee.dueOn) continue;
    const list = byStudent.get(b.fee.studentId) ?? [];
    list.push(b);
    byStudent.set(b.fee.studentId, list);
  }
  const out: ReminderTarget[] = [];
  for (const [studentId, fees] of byStudent) {
    const last = lastReminded.get(studentId);
    if (last && daysBetween(last, today) < settings.reminderEveryDays) continue;
    fees.sort((a, b) => a.fee.period.localeCompare(b.fee.period));
    out.push({ studentId, fees, total: fees.reduce((t, b) => t + b.balance, 0) });
  }
  return out.sort((a, b) => b.total - a.total);
}

export interface Ranked extends Result {
  rank: number;
  pct: number;
}

/** Standard competition ranking (1, 2, 2, 4). */
export function rankResults(exam: Exam, results: Result[]): Ranked[] {
  const sorted = results.filter(r => r.examId === exam.id).sort((a, b) => b.marks - a.marks);
  return sorted.map((r, i) => {
    const first = sorted.findIndex(x => x.marks === r.marks);
    return { ...r, rank: (first === -1 ? i : first) + 1, pct: Math.round((r.marks / exam.maxMarks) * 100) };
  });
}
