// Mileage — the vehicle log: trips, odometer readings and the weekly check. The car's payments
// (lease, insurance, gas, servicing) are in Shared costs; this page works out how much of them
// is business: business km (the trips) ÷ km driven (the odometer).
import * as React from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { ColumnDef } from "@tanstack/react-table";
import { Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Checkbox, Segmented, Select } from "@/components/ui/fields";
import { useAuth } from "@/lib/auth";
import { Dialog } from "@/components/ui/dialog";
import { DataTable, EmptyState } from "@/components/ui/data-table";
import { useConfirm } from "@/components/ui/confirm";
import { date, localISO, money } from "@/lib/format";
import { StaffAvatar, useStaff } from "@/lib/staff";
import { booksKeys, categoriesQuery } from "@/lib/data/books";
import { deleteTrip, directCostsQuery, firstTripYearQuery, setVehicleCategory, tripsQuery, vehicleLogQuery, type Trip } from "@/lib/data/trips";
import { costTotal, costYear, sharedCostsQuery, shareOf } from "@/lib/data/shared";
import { settingsQuery } from "@/lib/data/settings";
import { kilometresIn, openWeeks, readingDue, type Reading } from "@/lib/vehicle";
import { cn } from "@/lib/utils";
import { PrintDialog } from "@/components/ui/print-dialog";
import { useCarChanged } from "@/pages/books/sync";
import { ReadingsDialog } from "./Readings";
import { Weeks } from "./Weeks";
import { enteredLater, vehicleReportHtml } from "./report";
import { TripDialog } from "./TripDialog";

type Log = { trips: Trip[]; readings: Reading[]; none: string[] };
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
  const [adding, setAdding] = React.useState<Partial<Trip> | null>(null);
  const { data: log, error: logError } = useQuery(vehicleLogQuery);
  const { data: costs = [] } = useQuery(sharedCostsQuery);
  const { data: categories = [] } = useQuery(categoriesQuery);
  const { data: direct = [] } = useQuery(directCostsQuery(categories.filter((c) => c.vehicle).map((c) => c.id)));
  const staff = useStaff();
  const confirm = useConfirm();
  const carChanged = useCarChanged();

  const weeks = React.useMemo(() => (log ? openWeeks(log.trips, log.readings, log.none) : []), [log]);
  // parking, gas and servicing dates, to jog the memory about an unanswered week
  const hints = [...direct.map((e) => ({ date: e.expense_date, text: e.description ?? "" })),
    ...costs.filter((c) => c.share_rule === "vehicle" && c.charged_date && /gas|fuel|servic|repair/i.test(c.cost)).map((c) => ({ date: c.charged_date!, text: `${c.cost}, ${c.payee}` }))].filter((h) => h.text);

  const remove = async (t: Trip) => {
    if (!(await confirm({ title: "Delete trip", message: "Delete this trip?", confirm: "Delete", danger: true }))) return;
    try { await deleteTrip(t.id); await carChanged(); toast.success("Deleted"); }
    catch (err) { toast.error((err as Error).message); }
  };

  const columns: ColumnDef<Trip, unknown>[] = [
    { id: "date", header: "Date", accessorFn: (t) => t.trip_date, meta: { className: "w-28" }, cell: ({ getValue }) => <span className="whitespace-nowrap text-[0.8125rem]">{date(getValue() as string)}</span> },
    { id: "who", header: "", enableSorting: false, meta: { drop: 1, className: "w-8" }, cell: ({ row: { original: t } }) => {
      const p = t.created_by ? staff.get(t.created_by) : undefined;
      return p ? <span title={p.name}><StaffAvatar person={p} /></span> : null;
    } },
    { id: "desc", header: "Purpose", accessorFn: (t) => t.description ?? "", cell: ({ row: { original: t } }) => <div>{t.description || "—"}{enteredLater(t) && <div className="text-[0.75rem] text-ink-faint">Entered {date(enteredLater(t))}</div>}</div> },
    { id: "route", header: "Route", accessorFn: (t) => `${t.trip_from ?? ""} ${t.trip_to ?? ""}`, meta: { drop: 3 }, cell: ({ row: { original: t } }) => (
      <span className="text-[0.8125rem] text-ink-soft" title={[t.trip_from, t.trip_to].filter(Boolean).join(" → ")}>
        {t.trip_from || t.trip_to ? `${place(t.trip_from) || "?"} → ${place(t.trip_to) || "?"}${t.round_trip ? " ↺" : ""}` : "—"}
      </span>
    ) },
    { id: "project", header: "Client / Project", accessorFn: (t) => t.project?.title ?? "", meta: { drop: 2 }, cell: ({ row: { original: t } }) => <span className="text-[0.8125rem] text-ink-soft">{t.project ? [t.project.number, t.project.title].filter(Boolean).join(" · ") : "—"}</span> },
    { id: "km", header: "Distance", accessorFn: (t) => Number(t.km), meta: { align: "right" }, cell: ({ getValue }) => <span className="whitespace-nowrap tabular-nums">{km(getValue() as number)}</span> },
    { id: "del", header: "", enableSorting: false, meta: { drop: 4, className: "w-10" }, cell: ({ row: { original: t } }) => <button title="Delete" onClick={(e) => { e.stopPropagation(); remove(t); }} className="text-ink-faint hover:text-bad"><Trash2 className="size-3.5" /></button> },
  ];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl">Mileage</h1>
          <p className="mt-1 text-sm text-ink-soft">Business trips and odometer readings, for the business share of the car. Its costs are in Shared costs.</p>
        </div>
        <div className="flex items-center gap-2">
          <Select className="w-24" value={String(year)} onChange={(e) => setYear(Number(e.target.value))}>
            {years.map((y) => <option key={y}>{y}</option>)}
          </Select>
          <Button onClick={() => setAdding({})}><Plus />Log trip</Button>
        </div>
      </div>

      {logError ? <EmptyState title="Couldn't load the vehicle log">{(logError as Error).message}</EmptyState> : log && <Share year={year} log={log} />}
      {weeks.length > 0 && <Weeks weeks={weeks} trips={log!.trips} hints={hints} onAdd={setAdding} />}

      <Segmented value={who} onChange={pick} options={[{ value: "mine", label: "Me" }, { value: "all", label: "Team" }]} />

      {error ? <EmptyState title="Couldn't load trips">{(error as Error).message}</EmptyState>
        : isLoading ? <div className="h-64 animate-pulse rounded-lg border border-border bg-card" />
        : <DataTable fit name="trips" dense data={trips} columns={columns} initialSort={[{ id: "date", desc: true }]} onRowClick={setEditing}
            empty={<EmptyState title={who === "mine" ? `No trips of yours in ${year}` : `No trips in ${year}`}>Log each business drive: where, why and how far.</EmptyState>} />}

      {(adding || editing) && <TripDialog trip={editing ?? undefined} start={adding ?? undefined} onClose={() => { setAdding(null); setEditing(null); }} />}
    </div>
  );
}

/* the odometer, the business share, and what it comes to in car costs */
function Share({ year, log }: { year: number; log: Log }) {
  const qc = useQueryClient();
  const { data: categories = [] } = useQuery(categoriesQuery);
  const { data: settings } = useQuery(settingsQuery);
  const { data: costs = [] } = useQuery(sharedCostsQuery);
  const vehicle = categories.filter((c) => c.vehicle);
  const { data: directAll = [] } = useQuery(directCostsQuery(vehicle.map((c) => c.id)));
  const [open, setOpen] = React.useState<"categories" | "readings" | "report" | null>(null);

  const k = kilometresIn(year, log.trips, log.readings);
  const paid = costs.filter((c) => c.share_rule === "vehicle" && c.confirmed && costYear(c) === year);
  const total = (rows: number[]) => Math.round(rows.reduce((s, n) => s + n * 100, 0)) / 100;
  const shared = total(paid.map(costTotal)), share = total(paid.map((c) => shareOf(c, k) ?? 0));
  const direct = total(directAll.filter((e) => e.expense_date.startsWith(String(year))).map((e) => Number(e.amount)));
  const last = log.readings.at(-1);
  const due = localISO().startsWith(String(year)) && readingDue(log.readings);

  const stat = "text-[0.75rem] font-medium uppercase tracking-wide text-ink-faint";
  const link = "text-[0.78125rem] text-accent hover:underline";
  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
      <Card className="p-4">
        <div className={stat}>Business km</div>
        <div className="mt-1 text-2xl tabular-nums">{km(k.business)}</div>
        <div className="mt-1 text-[0.78125rem] text-ink-faint">{k.from && k.to ? `${date(k.from.read_on)} to ${date(k.to.read_on)}` : `Logged in ${year}`}{k.later > 0 && `, plus ${km(k.later)} since`}</div>
      </Card>
      <Card className="p-4">
        <div className="flex items-center justify-between"><div className={stat}>Odometer</div><button className={link} onClick={() => setOpen("readings")}>Add reading</button></div>
        <div className="mt-1 text-2xl tabular-nums">{last ? km(Number(last.km)) : "—"}</div>
        <div className={cn("mt-1 text-[0.78125rem]", due ? "text-warn" : "text-ink-faint")}>{last ? `Read ${date(last.read_on)}` : "No readings yet"}{due && ". This month's is due"}</div>
      </Card>
      <Card className="p-4">
        <div className="flex items-center justify-between"><div className={stat}>Business use</div><button className={link} onClick={() => setOpen("report")}>Report</button></div>
        <div className="mt-1 text-2xl tabular-nums">{k.share != null ? `${(k.share * 100).toFixed(1)}%` : "—"}</div>
        <div className="mt-1 text-[0.78125rem] text-ink-faint">{k.driven != null ? `${km(k.business)} of ${km(k.driven)}` : "Needs two odometer readings"}</div>
      </Card>
      <Card className="p-4">
        <div className="flex items-center justify-between"><div className={stat}>Car costs to claim</div><button className={link} onClick={() => setOpen("categories")}>Categories</button></div>
        <div className="mt-1 text-2xl tabular-nums">{money(share + direct)}</div>
        <div className="mt-1 text-[0.78125rem] text-ink-faint">{k.share != null ? `${money(share)} of ${money(shared)} shared` : `Share of ${money(shared)} not known yet`}, and {money(direct)} parking in full</div>
      </Card>
      {open === "categories" && <VehicleCategories onClose={() => setOpen(null)} onChanged={() => qc.invalidateQueries({ queryKey: booksKeys.categories })} />}
      {open === "readings" && <ReadingsDialog readings={log.readings} onClose={() => setOpen(null)} />}
      {open === "report" && <PrintDialog title={`Vehicle log, ${year}`} onClose={() => setOpen(null)}
        html={vehicleReportHtml({ year, trips: log.trips.filter((t) => t.trip_date.startsWith(String(year))), readings: log.readings, km: k, costs: { shared, share, direct }, business: settings?.business_name ?? null })} />}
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
      <p className="mb-3 text-[0.8125rem] text-ink-soft">Expenses in these categories, such as business parking, count in full. Costs that are only partly business go in Shared costs.</p>
      <div className="grid max-h-[60vh] gap-1.5 overflow-y-auto sm:grid-cols-2">
        {categories.map((c) => (
          <Checkbox key={c.id} checked={!!c.vehicle} onChange={(e) => toggle(c.id, e.target.checked)}
            label={<span>{c.name}{c.code && <span className="ml-1.5 text-[0.75rem] tabular-nums text-ink-faint">{c.code}</span>}</span>} />
        ))}
      </div>
    </Dialog>
  );
}
