// The vehicle log's arithmetic: the business share of the car, and which weeks still need an
// answer. Mileage and Shared costs both use this, so they always agree.
import { localISO } from "@/lib/format";
import { weekDays, weekStartOf } from "@/lib/data/time";

export type Reading = { read_on: string; km: number; note: string | null };
type TripKm = { trip_date: string; km: number };
export type Kilometres = {
  business: number; driven: number | null; share: number | null;   // both over `from` to `to`
  from: Reading | null; to: Reading | null;
  later: number;                                                    // business km logged after the last reading
};

/* A year runs from the last reading before it (normally December 31) or its first reading, to
   its last one. Only trips between the two count, so both sides cover the same days. */
export function kilometresIn(year: number, trips: TripKm[], readings: Reading[]): Kilometres {
  const sorted = [...readings].sort((a, b) => a.read_on.localeCompare(b.read_on));
  const inYear = sorted.filter((r) => r.read_on.startsWith(String(year)));
  const before = sorted.filter((r) => r.read_on < `${year}-01-01`).at(-1);
  const from = before ?? inYear[0] ?? null, to = inYear.at(-1) ?? null;
  const sum = (test: (d: string) => boolean) => Math.round(trips.filter((t) => test(t.trip_date)).reduce((s, t) => s + Number(t.km || 0), 0) * 10) / 10;
  // the day of last year's closing reading belongs to last year
  const business = from && to ? sum((d) => (before ? d > from.read_on : d >= from.read_on) && d <= to.read_on) : sum((d) => d.startsWith(String(year)));
  const driven = from && to && Number(to.km) > Number(from.km) ? Math.round((Number(to.km) - Number(from.km)) * 10) / 10 : null;
  return { business, driven, share: driven ? Math.min(1, business / driven) : null, from, to, later: to ? sum((d) => d > to.read_on && d.startsWith(String(year))) : 0 };
}

export type Week = { start: string; end: string; friday: string };
/* Weeks with no trip and no "no business driving", newest first, from the first odometer
   reading on. This week joins the list on Friday. */
export function openWeeks(trips: { trip_date: string }[], readings: Reading[], none: string[], now = new Date()): Week[] {
  const first = readings.map((r) => r.read_on).sort()[0];
  if (!first) return [];
  const answered = new Set([...none, ...trips.map((t) => localISO(weekStartOf(new Date(`${t.trip_date}T00:00:00`))))]);
  const out: Week[] = [];
  const at = weekStartOf(now);
  if (now.getDay() < 5) at.setDate(at.getDate() - 7);
  for (; ; at.setDate(at.getDate() - 7)) {
    const days = weekDays(localISO(at));
    if (days[6] < first) return out;
    if (!answered.has(days[0])) out.push({ start: days[0], end: days[6], friday: days[5] });
  }
}

/* A reading is asked for once a month, and at the year's end. */
export const readingDue = (readings: Reading[], today = localISO()) => {
  const last = readings.map((r) => r.read_on).sort().at(-1);
  return !last || last.slice(0, 7) < today.slice(0, 7) || (today.endsWith("12-31") && last < today);
};
