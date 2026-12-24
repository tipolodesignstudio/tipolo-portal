// FF&E — furniture, fixtures & equipment, and the capital cost allowance (CCA) on them.
// Purchases arrive on their own from the expenses; the class decides how fast each is
// written off. The figures are worked out per class, as the tax form does (lib/cca.ts).
import * as React from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { ColumnDef } from "@tanstack/react-table";
import { Plus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Checkbox, Field, Select, Textarea } from "@/components/ui/fields";
import { Dialog } from "@/components/ui/dialog";
import { DataTable, EmptyState } from "@/components/ui/data-table";
import { useConfirm } from "@/components/ui/confirm";
import { cn } from "@/lib/utils";
import { date, localISO, money } from "@/lib/format";
import { CCA_CLASSES, addedYear, ccaFor, firstYearLabel, isClass, yearPortion, type CcaClass, type ClassYear } from "@/lib/cca";
import { businessStartQuery, claimsQuery, deleteFfe, ffeKeys, ffeQuery, saveBusinessStart, saveClaim, saveFfe, type FfeItem } from "@/lib/data/ffe";

const CLASSES = Object.entries(CCA_CLASSES).map(([code, c]) => ({ code, label: `${code} · ${c.name}` }));
const ClassOptions = () => <>{CLASSES.map((c) => <option key={c.code} value={c.code}>{c.label}</option>)}<option value="none">Not claimed through CCA</option></>;
const sum = <T,>(rows: T[], fn: (r: T) => number) => rows.reduce((s, r) => s + fn(r), 0);

export function FfeTab() {
  const qc = useQueryClient();
  const { data: items = [], isLoading, error } = useQuery(ffeQuery);
  const { data: claims = [] } = useQuery(claimsQuery);
  const { data: start = null } = useQuery(businessStartQuery);
  const [thisYear] = React.useState(() => new Date().getFullYear());
  const [year, setYear] = React.useState(thisYear);
  const [editing, setEditing] = React.useState<FfeItem | "new" | null>(null);

  const first = Math.min(thisYear, ...items.map((i) => addedYear(i, start)));
  const years = Array.from({ length: thisYear + 1 - first + 1 }, (_, k) => thisYear + 1 - k);   // next year too, to plan ahead
  const { classes, items: byItem } = React.useMemo(() => ccaFor(year, items, claims, start), [year, items, claims, start]);
  const shown = items.filter((i) => addedYear(i, start) <= year && !(i.sold && Number(i.sold.slice(0, 4)) < year));
  const counted = shown.filter((i) => isClass(i.cls));
  const writeOff = sum(classes, (c) => c.claimed + c.terminal);
  const recapture = sum(classes, (c) => c.recapture);
  const { days } = yearPortion(year, start);

  const run = async (f: () => Promise<unknown>) => {
    try { await f(); await qc.invalidateQueries({ queryKey: ffeKeys.all }); } catch (e) { toast.error((e as Error).message); }
  };

  const columns: ColumnDef<FfeItem, unknown>[] = [
    { id: "name", header: "Item", accessorFn: (i) => i.name, footer: "Total", cell: ({ row: { original: i } }) => <span className={cn(!isClass(i.cls) && "text-ink-faint")}>{i.name}{i.sold && <span className="ml-1.5 text-[0.75rem] text-ink-faint">sold {date(i.sold)}</span>}</span> },
    { id: "acquired", header: "Acquired", accessorFn: (i) => i.acquired, meta: { drop: 3, className: "w-28" }, cell: ({ getValue }) => <span className="whitespace-nowrap text-[0.8125rem]">{date(getValue() as string)}</span> },
    { id: "class", header: "CCA class", accessorFn: (i) => i.cls, meta: { drop: 6, className: "w-64" }, cell: ({ row: { original: i } }) => (
      <Select className="h-8 text-[0.8125rem]" value={i.cls} aria-label={`CCA class for ${i.name}`} onChange={(e) => run(() => saveFfe(i, { cca_class: e.target.value }))}><ClassOptions /></Select>
    ) },
    { id: "rule", header: "First year", accessorFn: firstYearLabel, meta: { drop: 1, className: "w-32" }, cell: ({ getValue }) => <span className="whitespace-nowrap text-[0.8125rem] text-ink-soft">{(getValue() as string) || "—"}</span> },
    { id: "cost", header: "Cost", accessorFn: (i) => i.cost, meta: { drop: 5, align: "right" }, footer: () => money(sum(counted, (i) => i.cost)), cell: ({ getValue }) => money(getValue() as number) },
    { id: "use", header: "Business use", accessorFn: (i) => i.businessPct, meta: { drop: 2, align: "right" }, cell: ({ getValue }) => `${getValue()}%` },
    { id: "cca", header: `CCA ${year}`, accessorFn: (i) => byItem.get(i.id)?.cca ?? 0, meta: { align: "right" }, footer: () => money(sum(classes, (c) => c.claimed)),
      cell: ({ row: { original: i }, getValue }) => isClass(i.cls) ? <strong className="font-medium">{money(getValue() as number)}</strong> : <span className="text-ink-faint">—</span> },
    { id: "left", header: "Left to claim", accessorFn: (i) => byItem.get(i.id)?.left ?? 0, meta: { drop: 4, align: "right" }, footer: () => money(sum(classes, (c) => c.closing)),
      cell: ({ row: { original: i }, getValue }) => isClass(i.cls) ? money(getValue() as number) : <span className="text-ink-faint">—</span> },
  ];

  if (error) return <EmptyState title="Couldn't load FF&E">{(error as Error).message}</EmptyState>;
  if (isLoading) return <div className="h-64 animate-pulse rounded-lg border border-border bg-card" />;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-3">
        <Select className="w-28" value={String(year)} aria-label="Year" onChange={(e) => setYear(Number(e.target.value))}>
          {years.map((y) => <option key={y}>{y}</option>)}
        </Select>
        <label className="flex items-center gap-2 text-[0.8125rem] text-ink-soft">Business started
          <Input key={start ?? ""} type="date" className="h-9 w-40" defaultValue={start ?? ""}
            onBlur={(e) => { const v = e.target.value || null; if (v !== start) run(() => saveBusinessStart(v)); }} />
        </label>
        <Button variant="outline" size="sm" className="ml-auto" onClick={() => setEditing("new")}><Plus />Add something you already owned</Button>
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        {[
          [`CCA for ${year}`, money(writeOff), days < 365 ? `prorated, ${days} of 365 days` : "the most you can claim, unless set lower"],
          ["Cost, business share", money(sum(counted, (i) => i.cost * i.businessPct / 100)), `${counted.length} item${counted.length === 1 ? "" : "s"}`],
          ["Left to claim", money(sum(classes, (c) => c.closing)), `from ${year + 1} on`],
        ].map(([k, v, d]) => (
          <div key={k} className="rounded-lg border border-border bg-card px-4 py-3">
            <div className="text-[0.75rem] font-medium text-ink-faint">{k}</div>
            <div className="mt-1 font-heading text-xl tabular-nums">{v}</div>
            <div className="text-[0.75rem] text-ink-soft">{d}</div>
          </div>
        ))}
      </div>
      {recapture > 0 && <p className="text-sm text-warn">{money(recapture)} of recapture in {year}: sold for more than was left in the class, so it's added to income.</p>}

      <DataTable fit name="ffe" dense data={shown} columns={columns} initialSort={[{ id: "acquired", desc: true }]} onRowClick={setEditing}
        empty={<EmptyState title={`No FF&E in ${year}`}>Expenses in Furniture, Fixtures &amp; Equipment show up here.</EmptyState>} />

      {classes.length > 0 && <ClassTable year={year} classes={classes} onClaim={(cls, v) => run(() => saveClaim(year, cls, v))} />}
      {editing && <FfeDialog item={editing === "new" ? null : editing} start={start} onClose={() => setEditing(null)} />}
    </div>
  );
}

/* the year's CCA by class, in the order of the tax form */
function ClassTable({ year, classes, onClaim }: { year: number; classes: ClassYear[]; onClaim: (cls: CcaClass, v: number | null) => void }) {
  // a narrow window keeps the claim itself in columns and puts the rest under the class name
  const wide = "@max-[56rem]:hidden", mid = "@max-[34rem]:hidden";
  const th = "px-3 py-2.5 text-right font-medium", td = "px-3 py-2 text-right tabular-nums";
  const commit = (c: ClassYear, el: HTMLInputElement) => {
    const raw = el.value.trim(), n = Math.max(0, Number(raw));
    const next = raw === "" || !Number.isFinite(n) || n >= c.max ? null : Math.round(n * 100) / 100;
    if ((next ?? c.max) !== c.claimed) onClaim(c.cls, next); else el.value = c.claimed.toFixed(2);
  };
  const sales = classes.some((c) => c.sales), ended = classes.some((c) => c.terminal);
  return (
    <div className="@container overflow-hidden rounded-lg border border-border bg-card">
      <table className="w-full text-sm">
        <thead><tr className="border-b border-border bg-bg/60 text-[0.75rem] font-medium text-ink-faint">
          <th className="px-4 py-2.5 text-left font-medium">Class</th><th className={cn(th, wide)}>Rate</th><th className={cn(th, wide)}>Start of {year}</th><th className={cn(th, wide)}>Added</th>
          {sales && <th className={cn(th, wide)}>Sold</th>}<th className={cn(th, mid)}>Most you can claim</th><th className={cn(th, "w-36")}>Claimed</th>
          {ended && <th className={cn(th, wide)}>Terminal loss</th>}<th className={cn(th, mid)}>End of {year}</th>
        </tr></thead>
        <tbody>
          {classes.map((c) => (
            <tr key={c.cls} className="border-b border-border/60 last:border-0">
              <td className="px-4 py-2">{c.cls} <span className="text-ink-soft">· {CCA_CLASSES[c.cls].name}</span>
                <div className="text-[0.75rem] text-ink-faint @min-[56rem]:hidden">
                  {Math.round(CCA_CLASSES[c.cls].rate * 100)}% · start {money(c.opening)} · added {money(c.additions)}{c.sales ? ` · sold ${money(c.sales)}` : ""}{c.terminal ? ` · terminal loss ${money(c.terminal)}` : ""}
                  <span className="@min-[34rem]:hidden"> · most {money(c.max)} · end {money(c.closing)}</span>
                </div></td>
              <td className={cn(td, wide)}>{Math.round(CCA_CLASSES[c.cls].rate * 100)}%</td>
              <td className={cn(td, wide)}>{money(c.opening)}</td><td className={cn(td, wide)}>{money(c.additions)}</td>
              {sales && <td className={cn(td, wide)}>{money(c.sales)}</td>}
              <td className={cn(td, mid)}>{money(c.max)}</td>
              <td className="px-3 py-1"><Input key={`${year}-${c.claimed}-${c.max}`} className={cn("h-8 text-right tabular-nums", c.claimed < c.max && "border-warn")} type="number" min="0" step="0.01"
                defaultValue={c.claimed.toFixed(2)} disabled={!c.max} aria-label={`Claimed for class ${c.cls}`} title="Claim less to keep more for later years. Clear it for the most."
                onBlur={(e) => commit(c, e.currentTarget)} onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()} /></td>
              {ended && <td className={cn(td, wide)}>{money(c.terminal)}</td>}
              <td className={cn(td, mid)}>{money(c.closing)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function FfeDialog({ item, start, onClose }: { item: FfeItem | null; start: string | null; onClose: () => void }) {
  const i = item;
  const qc = useQueryClient();
  const confirm = useConfirm();
  const bought = !!i?.expenseId;
  const [f, setF] = React.useState({
    name: i?.name ?? "", acquired: i?.acquired ?? start ?? localISO(), cost: i ? String(i.cost) : "", cls: i?.cls ?? "50",
    use: String(i?.businessPct ?? 100), inUse: i && i.inUse !== i.acquired ? i.inUse : "", owned: i ? i.ownedBefore : true,
    sold: i?.sold ?? "", proceeds: i?.sold ? String(i.proceeds) : "", notes: i?.notes ?? "",
  });
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState("");
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setF((x) => ({ ...x, [k]: e.target.value }));
  const done = async (msg: string) => { await qc.invalidateQueries({ queryKey: ffeKeys.all }); toast.success(msg); onClose(); };

  const save = async () => {
    const cost = Number(f.cost), use = Number(f.use);
    if (!bought && !f.name.trim()) return setError("Name the item.");
    if (!bought && !f.acquired) return setError("Enter the date.");
    if (!(cost > 0)) return setError("Enter what it's worth.");
    if (f.use.trim() === "" || !(use >= 0 && use <= 100)) return setError("Business use is 0 to 100%.");
    if (f.sold && f.sold < (f.inUse || f.acquired)) return setError("It can't be sold before it was in use.");
    setBusy(true); setError("");
    try {
      await saveFfe(i, {
        ...(bought ? {} : { name: f.name.trim(), acquired_date: f.acquired }),
        cost: bought && cost === i!.expenseTotal ? null : cost,      // follows the expense unless changed here
        cca_class: f.cls, business_pct: use, in_use_date: f.inUse || null, owned_before: f.owned,
        sold_date: f.sold || null, proceeds: f.sold ? Number(f.proceeds) || 0 : null, notes: f.notes.trim() || null,
      });
      await done("Saved");
    } catch (e) { setError((e as Error).message); setBusy(false); }
  };
  const remove = async () => {
    if (!i?.itemId || !(await confirm({ title: "Delete item", message: `Delete “${i.name}” and its CCA in every year?`, confirm: "Delete", danger: true }))) return;
    try { await deleteFfe(i.itemId); await done("Deleted"); } catch (e) { setError((e as Error).message); }
  };

  return (
    <Dialog open size="xl" onOpenChange={(v) => !v && onClose()} title={i ? i.name : "Add something you already owned"}
      footer={<>{!bought && i && <Button variant="ghost" className="mr-auto text-bad" onClick={remove}>Delete</Button>}
        {error && <div className="mr-auto text-sm text-bad">{error}</div>}
        <Button variant="ghost" onClick={onClose}>Cancel</Button><Button onClick={save} disabled={busy}>{busy ? "Saving…" : i ? "Save" : "Add"}</Button></>}>
      <div className="grid gap-4 sm:grid-cols-2">
        {!bought && <>
          <Field label="Item *" className="sm:col-span-2"><Input autoFocus value={f.name} onChange={set("name")} /></Field>
          <Field label="Brought into the business"><Input type="date" value={f.acquired} onChange={set("acquired")} /></Field>
        </>}
        <Field label={bought ? "Cost" : "Value on that date *"} hint={bought ? "From the expense, tax included. Leave out any GST you claim back." : "What it would have sold for, or what you paid if that's less."}>
          <Input type="number" min="0" step="0.01" value={f.cost} onChange={set("cost")} />
        </Field>
        <Field label="CCA class"><Select value={f.cls} onChange={set("cls")}><ClassOptions /></Select></Field>
        <Field label="Business use %"><Input type="number" min="0" max="100" step="1" value={f.use} onChange={set("use")} /></Field>
        <Field label="In use from" hint="If later than the date above or on the expense"><Input type="date" value={f.inUse} onChange={set("inUse")} /></Field>
        <Checkbox className="sm:col-span-2" label="I (or family) owned it before the business did: half-year rule" checked={f.owned} onChange={(e) => setF((x) => ({ ...x, owned: e.target.checked }))} />
        <Field label="Sold on"><Input type="date" value={f.sold} onChange={set("sold")} /></Field>
        <Field label="Sold for"><Input type="number" min="0" step="0.01" value={f.proceeds} onChange={set("proceeds")} disabled={!f.sold} /></Field>
        <Field label="Notes" className="sm:col-span-2"><Textarea rows={2} value={f.notes} onChange={set("notes")} /></Field>
      </div>
    </Dialog>
  );
}
