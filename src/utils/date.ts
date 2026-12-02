export function todayISO(): string {
  return toISODate(new Date());
}

export function toISODate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function parseISODate(iso: string): Date {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d);
}

export function addMonths(iso: string, months: number): string {
  const d = parseISODate(iso);
  d.setMonth(d.getMonth() + months);
  return toISODate(d);
}

export function daysBetween(fromISO: string, toISOStr: string): number {
  const from = parseISODate(fromISO);
  const to = parseISODate(toISOStr);
  const ms = to.getTime() - from.getTime();
  return Math.round(ms / (1000 * 60 * 60 * 24));
}

export function weekdayIndex(iso: string): number {
  return parseISODate(iso).getDay();
}

export const WEEKDAY_LABELS = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
];

export const WEEKDAY_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

// Display order Monday -> Sunday, values are JS getDay() indices
export const ORDERED_WEEKDAYS = [1, 2, 3, 4, 5, 6, 0];

export function formatDateLong(iso: string): string {
  const d = parseISODate(iso);
  return d.toLocaleDateString(undefined, {
    weekday: "long",
    month: "long",
    day: "numeric",
  });
}

export function formatDateShort(iso: string): string {
  const d = parseISODate(iso);
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

export function addDays(iso: string, days: number): string {
  const d = parseISODate(iso);
  d.setDate(d.getDate() + days);
  return toISODate(d);
}

/** Monday of the week containing this date. */
export function weekStart(iso: string): string {
  const wd = weekdayIndex(iso);
  const mondayOffset = wd === 0 ? -6 : 1 - wd;
  return addDays(iso, mondayOffset);
}

export function weekDates(mondayISO: string): string[] {
  return Array.from({ length: 7 }, (_, i) => addDays(mondayISO, i));
}

/** The 1st of the calendar month containing this date. */
export function monthStart(iso: string): string {
  const d = parseISODate(iso);
  d.setDate(1);
  return toISODate(d);
}

/** The 1st day of the calendar quarter (Jan/Apr/Jul/Oct 1) containing this date. */
export function quarterStart(iso: string): string {
  const d = parseISODate(iso);
  d.setMonth(Math.floor(d.getMonth() / 3) * 3, 1);
  return toISODate(d);
}

