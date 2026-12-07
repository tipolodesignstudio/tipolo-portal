// Mileage — the trip log. Vehicle costs (gas, insurance, lease) are entered as expenses at
// what they cost; this page works out how much of them is business:
// business km (the trips) ÷ km driven in the year (odometer, start to end).
import * as React from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { ColumnDef } from "@tanstack/react-table";
import { Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Checkbox, Segmented, Select } from "@/components/ui/fields";
import { useAuth } from "@/lib/auth";
import { Dialog } from "@/components/ui/dialog";
import { DataTable, EmptyState } from "@/components/ui/data-table";
import { useConfirm } from "@/components/ui/confirm";
import { date, money } from "@/lib/format";
import { StaffAvatar, useStaff } from "@/lib/staff";
import { booksKeys, categoriesQuery } from "@/lib/data/books";
import {
  deleteTrip, firstTripYearQuery, odometerQuery, saveOdometer, setVehicleCategory, tripKeys, tripsQuery, vehicleCostsQuery, type Trip,
} from "@/lib/data/trips";
import { TripDialog } from "./TripDialog";

const km = (n: number) => `${n.toLocaleString("en-CA", { maximumFractionDigits: 1 })} km`;
const place = (s: string | null) => (s ?? "").split(",")[0];
const WHO_KEY = "tipolo.mileage.who";

export function Mileage() {
  const [thisYear] = React.useState(() => new Date().getFullYear());
  const [year, setYear] = React.useState(thisYear);
  const { data: first } = useQuery(firstTripYearQuery);
  const years = Array.from({ length: thisYear - Math.min(first ?? thisYear, thisYear - 1) + 1 }, (_, i) => thisYear - i);
  const { data: all = [], isLoading, error } = useQuery({ ...tripsQuery(year), placeholderData: (p) => p });
  // the list: my trips or everyone's; the totals above stay with the whole vehicle log
  const { session } = useAuth();
  const me = session?.user.id;
  const [who, setWho] = React.useState<"mine" | "all">(() => { try { return localStorage.getItem(WHO_KEY) === "all" ? "all" : "mine"; } catch { return "mine"; } });
  const pick = (v: "mine" | "all") => { setWho(v); try { localStorage.setItem(WHO_KEY, v); } catch { /* */ } };
  const trips = who === "mine" ? all.filter((t) => t.created_by === me) : all;
  const [editing, setEditing] = React.useState<Trip | null>(null);
  const [adding, setAdding] = React.useState(false);
  const staff = useStaff();
  const confirm = useConfirm();
  const qc = useQueryClient();

  const business = all.reduce((s, t) => s + Number(t.km || 0), 0);

  const remove = async (t: Trip) => {
    if (!(await confirm({ title: "Delete trip", message: "Delete this trip?", confirm: "Delete", danger: true }))) return;
    try { await deleteTrip(t.id); await qc.invalidateQueries({ queryKey: tripKeys.all }); toast.success("Deleted"); }
    catch (err) { toast.error((err as Error).message); }
  };

  const columns: ColumnDef<Trip, unknown>[] = [
    { id: "date", header: "Date", accessorFn: (t) => t.trip_date, meta: { className: "w-28" }, cell: ({ getValue }) => <span className="whitespace-nowrap text-[13px]">{date(getValue() as string)}</span> },
    { id: "who", header: "", enableSorting: false, meta: { className: "w-8" }, cell: ({ row: { original: t } }) => {
      const p = t.created_by ? staff.get(t.created_by) : undefined;
      return p ? <span title={p.name}><StaffAvatar person={p} /></span> : null;
    } },
    { id: "desc", header: "Purpose", accessorFn: (t) => t.description ?? "", cell: ({ getValue }) => <span>{(getValue() as string) || "—"}</span> },
    { id: "route", header: "Route", accessorFn: (t) => `${t.trip_from ?? ""} ${t.trip_to ?? ""}`, cell: ({ row: { original: t } }) => (
      <span className="text-[13px] text-ink-soft" title={[t.trip_from, t.trip_to].filter(Boolean).join(" → ")}>
        {t.trip_from || t.trip_to ? `${place(t.trip_from) || "?"} → ${place(t.trip_to) || "?"}${t.round_trip ? " ↺" : ""}` : "—"}
      </span>
    ) },
    { id: "project", header: "Client / Project", accessorFn: (t) => t.project?.title ?? "", cell: ({ row: { original: t } }) => <span className="text-[13px] text-ink-soft">{t.project ? [t.project.number, t.project.title].filter(Boolean).join(" · ") : "—"}</span> },
    { id: "km", header: "Distance", accessorFn: (t) => Number(t.km), meta: { align: "right" }, cell: ({ getValue }) => <span className="whitespace-nowrap tabular-nums">{km(getValue() as number)}</span> },
    { id: "del", header: "", enableSorting: false, meta: { className: "w-10" }, cell: ({ row: { original: t } }) => <button title="Delete" onClick={(e) => { e.stopPropagation(); remove(t); }} className="text-ink-faint hover:text-bad"><Trash2 className="size-3.5" /></button> },
  ];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl">Mileage</h1>
          <p className="mt-1 text-sm text-ink-soft">Business trips, for the business share of vehicle costs. The costs themselves are entered as expenses.</p>
        </div>
        <div className="flex items-center gap-2">
          <Select className="w-24" value={String(year)} onChange={(e) => setYear(Number(e.target.value))}>
            {years.map((y) => <option key={y}>{y}</option>)}
          </Select>
          <Button onClick={() => setAdding(true)}><Plus />Log trip</Button>
        </div>
      </div>

      <Share year={year} business={business} trips={all.length} />

      <Segmented value={who} onChange={pick} options={[{ value: "mine", label: "Me" }, { value: "all", label: "Team" }]} />

      {error ? <EmptyState title="Couldn't load trips">{(error as Error).message}</EmptyState>
        : isLoading ? <div className="h-64 animate-pulse rounded-lg border border-border bg-card" />
        : <DataTable name="trips" dense data={trips} columns={columns} initialSort={[{ id: "date", desc: true }]} onRowClick={setEditing}
            empty={<EmptyState title={who === "mine" ? `No trips of yours in ${year}` : `No trips in ${year}`}>Log each business drive: where, why and how far.</EmptyState>} />}

      {(adding || editing) && <TripDialog trip={editing ?? undefined} onClose={() => { setAdding(false); setEditing(null); }} />}
    </div>
  );
}

/* business km ÷ km driven → the share of vehicle costs that's business */
function Share({ year, business, trips }: { year: number; business: number; trips: number }) {
  const qc = useQueryClient();
  const { data: odo } = useQuery(odometerQuery(year));
  const { data: categories = [] } = useQuery(categoriesQuery);
  const vehicle = categories.filter((c) => c.vehicle);
  const { data: costs = [] } = useQuery(vehicleCostsQuery(year, vehicle.map((c) => c.id)));
  const [picking, setPicking] = React.useState(false);

  const start = odo?.start_km != null ? Number(odo.start_km) : null;
  const end = odo?.end_km != null ? Number(odo.end_km) : null;
  const driven = start != null && end != null && end > start ? end - start : null;
  const pct = driven ? Math.min(1, business / driven) : null;
  // before tax: the GST/PST/HST on them is handled with the other taxes
  const spent = vehicle.length ? costs.reduce((s, c) => s + Number(c.amount || 0) - Number(c.gst || 0) - Number(c.pst || 0) - Number(c.hst || 0), 0) : null;

  const saveReading = async (k: "start_km" | "end_km", v: string) => {
    const next = v.trim() === "" ? null : Math.max(0, Number(v));
    if (next === (k === "start_km" ? start : end)) return;
    try { await saveOdometer(year, { [k]: next }); await qc.invalidateQueries({ queryKey: tripKeys.odometer(year) }); }
    catch (e) { toast.error((e as Error).message); }
  };

  const stat = "text-[12px] font-medium uppercase tracking-wide text-ink-faint";
  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
      <Card className="p-4">
        <div className={stat}>Business km</div>
        <div className="mt-1 text-2xl tabular-nums">{km(business)}</div>
        <div className="mt-1 text-[12.5px] text-ink-faint">{trips} {trips === 1 ? "trip" : "trips"} in {year}</div>
      </Card>
      <Card className="p-4">
        <div className={stat}>Odometer</div>
        <div className="mt-2 grid grid-cols-2 gap-2" key={`${year}-${start}-${end}`}>
          <label className="text-[12px] text-ink-faint">Jan 1
            <Input className="mt-0.5 h-8 text-right tabular-nums" type="number" min="0" step="1" defaultValue={start ?? ""} onBlur={(e) => saveReading("start_km", e.target.value)} onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()} />
          </label>
          <label className="text-[12px] text-ink-faint">Dec 31
            <Input className="mt-0.5 h-8 text-right tabular-nums" type="number" min="0" step="1" defaultValue={end ?? ""} onBlur={(e) => saveReading("end_km", e.target.value)} onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()} />
          </label>
        </div>
        <div className="mt-1.5 text-[12.5px] text-ink-faint">{driven ? `${km(driven)} driven` : "Readings at the start and end of the year"}</div>
      </Card>
      <Card className="p-4">
        <div className={stat}>Business use</div>
        <div className="mt-1 text-2xl tabular-nums">{pct != null ? `${(pct * 100).toFixed(1)}%` : "—"}</div>
        <div className="mt-1 text-[12.5px] text-ink-faint">{pct != null ? `${km(business)} of ${km(driven!)}` : "Needs both odometer readings"}</div>
      </Card>
      <Card className="p-4">
        <div className="flex items-center justify-between">
          <div className={stat}>Vehicle costs</div>
          <button className="text-[12.5px] text-accent hover:underline" onClick={() => setPicking(true)}>Categories</button>
        </div>
        {spent == null ? (
          <div className="mt-2 text-[13px] text-ink-soft">Pick the expense categories that hold vehicle costs.</div>
        ) : <>
          <div className="mt-1 text-2xl tabular-nums">{pct != null ? money(spent * pct) : money(spent)}</div>
          <div className="mt-1 text-[12.5px] text-ink-faint" title={vehicle.map((c) => c.name).join(", ")}>
            {pct != null ? `Business share of ${money(spent)}` : `Spent in ${year}, before tax`}
          </div>
        </>}
      </Card>
      {picking && <VehicleCategories onClose={() => setPicking(false)} onChanged={() => qc.invalidateQueries({ queryKey: booksKeys.categories })} />}
    </div>
  );
}

function VehicleCategories({ onClose, onChanged }: { onClose: () => void; onChanged: () => void }) {
  const { data: categories = [] } = useQuery(categoriesQuery);
  const toggle = async (id: string, v: boolean) => {
    try { await setVehicleCategory(id, v); onChanged(); } catch (e) { toast.error((e as Error).message); }
  };
  return (
    <Dialog open onOpenChange={(v) => !v && onClose()} title="Vehicle cost categories"
      footer={<Button onClick={onClose}>Done</Button>}>
      <p className="mb-3 text-[13px] text-ink-soft">Expenses in these categories are the vehicle costs the business share applies to.</p>
      <div className="grid max-h-[60vh] gap-1.5 overflow-y-auto sm:grid-cols-2">
        {categories.map((c) => (
          <Checkbox key={c.id} checked={!!c.vehicle} onChange={(e) => toggle(c.id, e.target.checked)}
            label={<span>{c.name}{c.code && <span className="ml-1.5 text-[12px] tabular-nums text-ink-faint">{c.code}</span>}</span>} />
        ))}
      </div>
    </Dialog>
  );
}
