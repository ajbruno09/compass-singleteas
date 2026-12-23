// Times in the app always follow Indian time, whatever the phone's own clock says.
const fmt = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hour12: false });
export function istMinutes(d: Date = new Date()): number {
  const parts = fmt.formatToParts(d);
  const h = Number(parts.find((p) => p.type === 'hour')?.value ?? 0) % 24;
  const m = Number(parts.find((p) => p.type === 'minute')?.value ?? 0);
  return h * 60 + m;
}
export const toMinutes = (hhmm: string) => { const [h, m] = hhmm.split(':').map(Number); return h * 60 + (m || 0); };
export const clock12 = (hhmm: string) => {
  const [h0, m] = hhmm.split(':').map(Number);
  const h = h0 % 24;
  const ap = h >= 12 ? 'pm' : 'am';
  return `${((h + 11) % 12) + 1}:${String(m || 0).padStart(2, '0')} ${ap}`;
};
export const timeOf = (iso: string | null | undefined) =>
  iso ? new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', hour: 'numeric', minute: '2-digit', hour12: true }).format(new Date(iso)) : '';
export const dayLabel = (isoDate: string) =>
  new Intl.DateTimeFormat('en-IN', { weekday: 'short', day: 'numeric', month: 'short' }).format(new Date(isoDate + 'T00:00:00'));

export interface Reminders { indent_open?: string; indent_due?: string; indent_grace?: number }
export type WindowState = 'early' | 'open' | 'late';
export function windowState(r: Reminders, now: Date = new Date()): WindowState {
  const open = toMinutes(r.indent_open ?? '21:00');
  let due = toMinutes(r.indent_due ?? '23:00');
  if (due <= open) due += 1440; // closes after midnight
  let t = istMinutes(now);
  if (t < 180) t += 1440; // the business day ends at 3 am, so after midnight still counts as the same evening
  if (t < open) return 'early';
  if (t <= due) return 'open';
  return 'late';
}

// The indent for a date is due at 17:00 the day before, has an hour of grace, then is sealed. Same rule as the server.
export function dueTime(forDate: string, r: Reminders): number {
  const [h, m] = (r.indent_due ?? '23:00').split(':').map(Number);
  let mins = h * 60 + (m || 0);
  if (mins <= toMinutes(r.indent_open ?? '21:00')) mins += 1440; // closes after midnight
  return Date.parse(`${forDate}T00:00:00+05:30`) - 86400000 + mins * 60000;
}
export const sealTime = (forDate: string, r: Reminders): number => dueTime(forDate, r) + (r.indent_grace ?? 0) * 60000;
export function isSealed(i: { for_date: string; status: string; reopen_until?: string | null }, r: Reminders, now: number = Date.now()): boolean {
  if (i.reopen_until && now < Date.parse(i.reopen_until)) return false;
  return i.status === 'locked' || now >= sealTime(i.for_date, r);
}
