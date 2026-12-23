import * as React from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Dialog } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Checkbox, Field, Select, Textarea } from "@/components/ui/fields";
import { AddressInput } from "@/components/ui/address-input";
import { settingsQuery } from "@/lib/data/settings";
import { pickerProjectsQuery } from "@/lib/data/books";
import { saveTrip, tripKeys, type Trip } from "@/lib/data/trips";
import { drivingKm } from "@/lib/route";
import { localISO } from "@/lib/format";

type Place = { text: string; at?: { lat: number; lon: number } };
const num = (v: string) => Number(v) || 0;

// start: what a new trip begins with, such as a usual trip being repeated
export function TripDialog({ trip, start, onClose, onSaved }: { trip?: Trip; start?: Partial<Trip>; onClose: () => void; onSaved?: () => void }) {
  const t = trip;
  const qc = useQueryClient();
  const { data: projects = [] } = useQuery(pickerProjectsQuery);
  const { data: settings } = useQuery(settingsQuery);
  const geoKey = (settings as { geoapify_key?: string | null } | undefined)?.geoapify_key?.trim() || "";
  const home = (settings as { address?: string | null } | undefined)?.address ?? "";

  const [f, setF] = React.useState({ trip_date: t?.trip_date ?? start?.trip_date ?? localISO(), project_id: t?.project_id ?? start?.project_id ?? "", description: t?.description ?? start?.description ?? "" });
  // a new trip starts from the studio
  const [fromState, setFrom] = React.useState<Place | null>(t ? { text: t.trip_from ?? "" } : start?.trip_from ? { text: start.trip_from } : null);
  const from: Place = fromState ?? { text: home };
  const [to, setTo] = React.useState<Place>({ text: t?.trip_to ?? start?.trip_to ?? "" });
  const [round, setRound] = React.useState(t?.round_trip ?? start?.round_trip ?? false);
  const [km, setKm] = React.useState(t ? String(Number(t.km)) : start?.km ? String(Number(start.km)) : "");
  const [oneWay, setOneWay] = React.useState<number | null>(null);
  const [routing, setRouting] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState("");

  // by road, rounded up to the whole km, doubled for a round trip
  const route = async (a = from, b = to, r = round) => {
    if (!geoKey || !a.text.trim() || !b.text.trim()) return;
    setRouting(true); setError("");
    try { const d = await drivingKm(a, b, geoKey); setOneWay(d); setKm(String(Math.ceil(d * (r ? 2 : 1)))); }
    catch (err) { setError((err as Error).message); }
    finally { setRouting(false); }
  };
  const placePick = (set: (p: Place) => void, other: Place, which: "from" | "to") => (a: { street: string; city: string }, pt: { full: string; lat: number; lon: number }) => {
    const p: Place = { text: pt.full || [a.street, a.city].filter(Boolean).join(", "), at: Number.isFinite(pt.lat) && Number.isFinite(pt.lon) ? { lat: pt.lat, lon: pt.lon } : undefined };
    set(p);
    if (other.text.trim()) route(which === "from" ? p : other, which === "from" ? other : p);
  };

  const save = async () => {
    if (!(num(km) > 0)) return setError("Enter the distance.");
    setBusy(true); setError("");
    try {
      await saveTrip(t?.id, {
        trip_date: f.trip_date, project_id: f.project_id || null, description: f.description.trim() || null,
        trip_from: from.text.trim() || null, trip_to: to.text.trim() || null, round_trip: round, km: Math.ceil(num(km)),
      });
      await qc.invalidateQueries({ queryKey: tripKeys.all });
      toast.success(t ? "Trip saved" : "Trip logged");
      onSaved?.(); onClose();
    } catch (err) { setError((err as Error).message); setBusy(false); }
  };

  return (
    <Dialog open size="xl" onOpenChange={(v) => !v && onClose()} title={t ? "Edit trip" : "Log a trip"}
      footer={<>{error && <div className="mr-auto text-sm text-bad">{error}</div>}
        <Button variant="ghost" onClick={onClose}>Cancel</Button>
        <Button onClick={save} disabled={busy}>{busy ? "Saving…" : t ? "Save" : "Log trip"}</Button></>}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Date"><Input type="date" value={f.trip_date} onChange={(e) => setF((x) => ({ ...x, trip_date: e.target.value }))} /></Field>
        <Field label="Client / Project">
          <Select value={f.project_id} onChange={(e) => setF((x) => ({ ...x, project_id: e.target.value }))}>
            <option value="">N/A (business errand)</option>
            {projects.map((p) => <option key={p.id} value={p.id}>{[p.number, p.title].filter(Boolean).join(" · ")}</option>)}
          </Select>
        </Field>
        <Field label="Purpose" className="sm:col-span-2">
          <Textarea autoFocus rows={2} value={f.description} onChange={(e) => setF((x) => ({ ...x, description: e.target.value }))} placeholder="Site visit" />
        </Field>
        <div className="grid gap-4 sm:col-span-2 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
          <Field label="From">
            <AddressInput value={from.text} placeholder="Start typing a place" onChange={(v) => setFrom({ text: v })} onPick={placePick(setFrom, to, "from")} />
          </Field>
          <Field label="To">
            <AddressInput value={to.text} placeholder="Start typing a place" onChange={(v) => setTo({ text: v })} onPick={placePick(setTo, from, "to")} />
          </Field>
          <div className="flex items-center gap-3 pb-1.5">
            <Checkbox label="Round trip" checked={round} onChange={(ev) => {
              const r = ev.target.checked; setRound(r);
              if (oneWay != null) setKm(String(Math.ceil(oneWay * (r ? 2 : 1))));
              else if (num(km)) setKm(String(Math.ceil(num(km) * (r ? 2 : 0.5))));
            }} />
            <Button type="button" variant="outline" size="sm" disabled={!geoKey || routing || !from.text.trim() || !to.text.trim()}
              title={geoKey ? undefined : "Add the address lookup key in Settings to work out distances"} onClick={() => route()}>
              {routing ? "Working…" : "Get distance"}
            </Button>
          </div>
        </div>
        <Field label="Distance (km) *">
          <Input type="number" step="1" min="0" value={km} onChange={(e) => setKm(e.target.value)} onBlur={() => num(km) && setKm(String(Math.ceil(num(km))))} />
        </Field>
      </div>
    </Dialog>
  );
}
