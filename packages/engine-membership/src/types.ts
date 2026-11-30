// Domain types for the membership & fees engine. Shared by every app that
// bills people monthly (classes, gyms, societies). Money is always integer
// cents; a Period is a billing month written "YYYY-MM".

export type Cents = number;
export type Period = string; // "2026-11"
export type DateKey = string; // "2026-11-29"
export type Stamp = string; // "2026-11-29T14:05" (Asia/Colombo wall time)

export type Concession = 'full' | 'half' | 'free';
export type PayMethod = 'cash' | 'card' | 'bank' | 'online' | 'lankaqr';
export type Medium = 'sinhala' | 'english' | 'tamil';

export interface Slot {
  day: number; // 0 = Sunday
  start: string; // "15:30"
  end: string;
}

export interface Teacher {
  id: string;
  name: string;
  phone: string;
  subjects: string[];
  bio?: string;
}

export interface Klass {
  id: string;
  code: string; // printed on class cards, e.g. "PHY27"
  subject: string;
  title: string;
  teacherId: string;
  batch: string; // "2027 A/L", "Grade 10"
  medium: Medium;
  hall: string;
  slots: Slot[];
  monthlyFee: Cents;
  teacherSharePct: number; // 0-100, the teacher's part of collected fees
  capacity: number;
  active: boolean;
}

export interface Guardian {
  name: string;
  relation: string;
  phone: string;
}

export interface Student {
  id: string;
  indexNo: string; // "PL-0142"
  name: string;
  gender: 'f' | 'm';
  school: string;
  grade: string;
  phone: string;
  guardian: Guardian;
  photo?: string;
  status: 'active' | 'left';
  joinedOn: DateKey;
}

export interface Enrollment {
  id: string;
  studentId: string;
  classId: string;
  fromPeriod: Period;
  toPeriod?: Period; // last billed month when the student leaves the class
  concession: Concession;
}

export interface Fee {
  id: string;
  studentId: string;
  classId: string;
  enrollmentId: string;
  period: Period;
  amount: Cents; // after concession
  dueOn: DateKey;
}

export interface Allocation {
  feeId: string;
  amount: Cents;
}

export interface Payment {
  id: string;
  receiptNo: string;
  studentId: string;
  amount: Cents;
  method: PayMethod;
  receivedBy: string; // staff name, or "Online" for gateway payments
  at: Stamp;
  allocations: Allocation[];
  note?: string;
  voidedAt?: Stamp;
  voidReason?: string;
}

export type FeeStatus = 'paid' | 'part' | 'due' | 'overdue';

export interface FeeBalance {
  fee: Fee;
  paid: Cents;
  balance: Cents;
  status: FeeStatus;
}

export interface Settings {
  dueDay: number; // fees for a month are due on this day of that month
  graceDays: number; // lessons stay open this many days after the due date
  reminderEveryDays: number;
  halfCardRounding: Cents; // half-card fees round up to this step
}

export interface Session {
  id: string;
  classId: string;
  date: DateKey;
  topic: string;
}

export interface Attendance {
  sessionId: string;
  studentId: string;
  at: Stamp;
  method: 'qr' | 'manual';
}

export interface Lesson {
  id: string;
  classId: string;
  period: Period; // the month whose fee unlocks it
  title: string;
  kind: 'recording' | 'notes' | 'paper';
  minutes?: number;
  postedOn: DateKey;
}

export interface Exam {
  id: string;
  classId: string;
  title: string;
  date: DateKey;
  maxMarks: number;
  published: boolean;
}

export interface Result {
  examId: string;
  studentId: string;
  marks: number;
}
