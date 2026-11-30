// FitLife Club brand and the gym's rules. Contact details are demo
// placeholders shared with the other Oreveon demos.

import type { GymConfig } from '@demo/data';
import { rupees } from '@demo/engine-membership';
import type { GymClass, Plan, PtPackage, Trainer } from '@demo/engine-gym';

export const STORE_KEY = 'fitlife.demo';
export const STORE_VERSION = 5;

const MON_SAT = [1, 2, 3, 4, 5, 6];

export const gym: GymConfig = {
  brand: { name: 'FitLife Club', short: 'FitLife', site: 'fitlife.oreveon.com', phone: '070 000 0000' },
  receiptPrefix: 'FL',
  memberPrefix: 'FL',
  address: 'No. 00 Demo Road, New Town, Anuradhapura',
  open: [{ days: MON_SAT, start: '05:00', end: '22:00' }, { days: [0], start: '06:00', end: '12:00' }],
  ladiesOnly: [{ days: MON_SAT, start: '09:30', end: '11:30' }, { days: MON_SAT, start: '15:00', end: '17:00' }],
  offPeak: [{ days: [1, 2, 3, 4, 5], start: '09:00', end: '16:00' }],
  graceDays: 5,
  expiringDays: 7,
  minFreezeDays: 7,
  bookAheadDays: 7,
  cancelCutoffMin: 120,
  noShowLimit: 3,
  noShowWindowDays: 30,
  noShowBlockDays: 7,
  reminderDays: [7, 1],
  autoReminders: true,
};

export const plans: Plan[] = [
  { id: 'monthly', name: 'Monthly', months: 1, price: rupees(4500), joiningFee: rupees(2500), access: 'full', freezeDaysPerYear: 0, active: true },
  { id: 'quarter', name: '3 months', months: 3, price: rupees(12000), joiningFee: rupees(2500), access: 'full', freezeDaysPerYear: 14, active: true },
  { id: 'half', name: '6 months', months: 6, price: rupees(22000), joiningFee: rupees(2500), access: 'full', freezeDaysPerYear: 30, active: true },
  { id: 'annual', name: 'Annual', months: 12, price: rupees(40000), joiningFee: 0, access: 'full', freezeDaysPerYear: 30, active: true },
  { id: 'offpeak', name: 'Off-peak', months: 1, price: rupees(3000), joiningFee: rupees(2500), access: 'offpeak', freezeDaysPerYear: 0, active: true },
];

export const trainers: Trainer[] = [
  { id: 'tr-nadeesha', name: 'Nadeesha Rathnayake', gender: 'f', phone: '071 000 0201', specialities: ['Yoga', 'Zumba', 'Mobility'], commissionPct: 50 },
  { id: 'tr-ishara', name: 'Ishara Weerasekara', gender: 'f', phone: '071 000 0202', specialities: ['Strength', 'Ladies training', 'Weight loss'], commissionPct: 50 },
  { id: 'tr-ruwan', name: 'Ruwan Jayasinghe', gender: 'm', phone: '071 000 0203', specialities: ['CrossFit', 'Strength', 'Sports conditioning'], commissionPct: 50 },
  { id: 'tr-chamara', name: 'Chamara Dissanayake', gender: 'm', phone: '071 000 0204', specialities: ['Bodybuilding', 'Weight loss', 'Rehab'], commissionPct: 50 },
];

export const ptPackages: PtPackage[] = [
  { id: 'pt-1', name: 'Single session', sessions: 1, price: rupees(2000), validDays: 14 },
  { id: 'pt-8', name: '8 sessions', sessions: 8, price: rupees(14000), validDays: 42 },
  { id: 'pt-12', name: '12 sessions', sessions: 12, price: rupees(19500), validDays: 56 },
];

export const classes: GymClass[] = [
  { id: 'cl-zumba', name: 'Zumba', trainerId: 'tr-nadeesha', room: 'Studio', capacity: 20, access: 'all',
    slots: [1, 3, 5].map(day => ({ day, start: '18:30', end: '19:30' })) },
  { id: 'cl-crossfit', name: 'CrossFit', trainerId: 'tr-ruwan', room: 'Functional zone', capacity: 16, access: 'all',
    slots: [2, 4, 6].map(day => ({ day, start: '18:00', end: '19:00' })) },
  { id: 'cl-ladiesyoga', name: 'Ladies yoga', trainerId: 'tr-nadeesha', room: 'Studio', capacity: 20, access: 'ladies',
    slots: [2, 4].map(day => ({ day, start: '10:00', end: '11:00' })) },
  { id: 'cl-ladiesstrength', name: 'Ladies strength', trainerId: 'tr-ishara', room: 'Functional zone', capacity: 14, access: 'ladies',
    slots: [1, 3].map(day => ({ day, start: '15:30', end: '16:30' })) },
  { id: 'cl-stretch', name: 'Midday stretch', trainerId: 'tr-ishara', room: 'Studio', capacity: 20, access: 'daytime',
    slots: [{ day: 3, start: '12:00', end: '13:00' }, { day: 5, start: '12:00', end: '13:00' }] },
  { id: 'cl-weekendyoga', name: 'Weekend yoga', trainerId: 'tr-nadeesha', room: 'Studio', capacity: 20, access: 'all',
    slots: [{ day: 6, start: '07:00', end: '08:00' }] },
];

export const contact = {
  desk: '025 000 0000',
  whatsapp: '070 000 0000',
  whatsappIntl: '94700000000',
  maker: { name: 'D. Kezara', site: 'https://www.oreveon.com' },
};
