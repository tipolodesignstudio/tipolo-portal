// The weekly check: every week needs a trip, or a "no business driving". Weeks stay here
// until they're answered, so a missed one is never lost.
import * as React from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Plus, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { date, localISO } from "@/lib/format";
import { deleteTrip, markNoDriving, saveTrip, tripKeys, unmarkNoDriving, type Trip } from "@/lib/data/trips";
import type { Week } from "@/lib/vehicle";

const SHOWN = 4;
const weekLabel = (w: Week) => `${date(w.start).replace(/, \d{4}$/, "")} to ${date(w.end)}`;

/* The places driven to most, each with its latest trip to copy. */
function usualTrips(trips: Trip[]) {
  const by = new Map<string, { n: number; last: Trip }>();
  for (const t of trips) {
    if (!t.trip_to) continue;
    const hit = by.get(t.trip_to);
    by.set(t.trip_to, { n: (hit?.n ?? 0) + 1, last: !hit || t.trip_date >= hit.last.trip_date ? t : hit.last });
  }
  return [...by.values()].filter((x) => x.n > 1).sort((a, b) => b.n - a.n).slice(0, 2).map((x) => x.last);
}

export function Weeks({ weeks, trips, hints, onAdd }: { weeks: Week[]; trips: Trip[]; hints: { date: string; text: string }[]; onAdd: (start: Partial<Trip>) => void }) {
  const qc = useQueryClient();
  const [all, setAll] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const usual = usualTrips(trips);
  const today = localISO();
  const refresh = () => qc.invalidateQueries({ queryKey: tripKeys.all });
  const act = async (run: () => Promise<void>) => {
    setBusy(true);
    try { await run(); await refresh(); } catch (e) { toast.error((e as Error).message); }
    setBusy(false);
  };
  const undo = (run: () => Promise<unknown>) => ({ action: { label: "Undo", onClick: () => act(async () => { await run(); }) } });

  const none = (w: Week) => act(async () => { await markNoDriving(w.start); toast.success("No business driving that week", undo(() => unmarkNoDriving(w.start))); });
  const repeat = (w: Week, t: Trip) => {
    const copy = { project_id: t.project_id, description: t.description, trip_from: t.trip_from, trip_to: t.trip_to, round_trip: t.round_trip, km: Number(t.km) };
    const day = w.friday <= today ? w.friday : today;
    // one tap while the week is fresh; an older one opens first, so its date and purpose get checked
    if (Date.parse(today) - Date.parse(w.friday) > 7 * 864e5) return onAdd({ ...copy, trip_date: day });
    act(async () => { const added = await saveTrip(undefined, { ...copy, trip_date: day }); toast.success(`Trip logged for ${date(day)}`, undo(() => deleteTrip(added.id))); });
  };

  return (
    <section className="rounded-lg border border-border bg-card">
      <div className="border-b border-border px-4 py-3">
        <h2 className="text-base">Any business driving?</h2>
        <p className="text-[0.8125rem] text-ink-soft">{weeks.length === 1 ? "One week has" : `${weeks.length} weeks have`} no trip yet. Add only trips you can confirm.</p>
      </div>
      <ul className="divide-y divide-border">
        {(all ? weeks : weeks.slice(0, SHOWN)).map((w) => {
          const seen = hints.filter((h) => h.date >= w.start && h.date <= w.end);
          return (
            <li key={w.start} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-2.5">
              <div className="min-w-52 flex-1"><div className="text-[0.84375rem]">{weekLabel(w)}</div>
                {seen.length > 0 && <div className="text-[0.75rem] text-ink-faint">In the books: {seen.map((h) => `${h.text}, ${date(h.date)}`).join("; ")}</div>}</div>
              <div className="flex flex-wrap gap-1.5">
                {usual.map((t) => <Button key={t.id} size="sm" variant="outline" disabled={busy} title={[t.description, `${Number(t.km)} km`].filter(Boolean).join(", ")} onClick={() => repeat(w, t)}><RotateCcw />{t.trip_to!.split(",")[0]}</Button>)}
                <Button size="sm" variant="outline" disabled={busy} onClick={() => onAdd({ trip_date: w.friday <= today ? w.friday : today })}><Plus />{usual.length ? "Another trip" : "Add trip"}</Button>
                <Button size="sm" variant="ghost" disabled={busy} onClick={() => none(w)}>None</Button>
              </div>
            </li>
          );
        })}
      </ul>
      {weeks.length > SHOWN && <button className="w-full border-t border-border px-4 py-2 text-left text-[0.8125rem] text-accent hover:underline" onClick={() => setAll(!all)}>{all ? "Show fewer" : `Show all ${weeks.length} weeks`}</button>}
    </section>
  );
}
