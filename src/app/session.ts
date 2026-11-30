// Demo sign-in for the gym system: one tap per role, kept in this browser.
// A real client build uses Supabase Auth (email for staff, phone OTP for members).

export type StaffSession = { role: 'owner' | 'desk'; name: string };

const KEY = 'fitlife.staff';

export function readSession(): StaffSession | null {
  try { return JSON.parse(localStorage.getItem(KEY) ?? 'null'); } catch { return null; }
}

export function writeSession(s: StaffSession | null) {
  try {
    if (s) localStorage.setItem(KEY, JSON.stringify(s));
    else localStorage.removeItem(KEY);
  } catch { /* ignore */ }
}
