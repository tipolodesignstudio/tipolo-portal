// Shared costs — the full rent, car and insurance payments, card fees included. Nothing here
// counts in the totals; the business share is added to Expenses and linked back.
import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import type { ColumnDef } from "@tanstack/react-table";
import { Lock, LockOpen, Plus } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Checkbox, Field, Select, Textarea } from "@/components/ui/fields";
import { Dialog } from "@/components/ui/dialog";
import { DataTable, EmptyState } from "@/components/ui/data-table";
import { useConfirm } from "@/components/ui/confirm";
import { cn } from "@/lib/utils";
import { drive } from "@/lib/books";
import { date, money } from "@/lib/format";
import { booksStateQuery, categoriesQuery } from "@/lib/data/books";
import { vehicleLogQuery } from "@/lib/data/trips";
import { kilometresIn, openWeeks, type Kilometres } from "@/lib/vehicle";
import {
  costTotal, costYear, changedByHand, deleteSharedCost, lockCarYear, lockedCarYearsQuery, resetCarShare, saveSharedCost, shareDate, shareNote, shareOf, sharePct, sharedCostsQuery,
  type SharedCost,
} from "@/lib/data/shared";
import { SyncChip } from "./IncomeExpenses";
import { useBooksSync } from "./sync";
import { ExpenseDialog, listOr, useMethod } from "./Dialogs";

const RULES = { home: "Home", vehicle: "Vehicle", none: "Not claimed" } as const;
type Rule = keyof typeof RULES;
const sum = <T,>(rows: T[], fn: (r: T) => number) => rows.reduce((s, r) => s + fn(r), 0);
const dueLabel = (due: string) => due.length === 7
  ? new Date(`${due}-01T00:00:00`).toLocaleDateString("en-CA", { month: "short", year: "numeric" }) : date(due);
// what still has to go in Expenses, or null if it can't be known yet
const missing = (c: SharedCost, km: Kilometres | undefined) => {
  const share = c.confirmed ? shareOf(c, km) : null;
  return share == null ? null : Math.round((share - c.inExpenses) * 100) / 100;
};

export function SharedCosts() {
  const sync = useBooksSync();
  const [adding, setAdding] = React.useState(false);
  React.useEffect(() => { drive.loadGoogle().catch(() => {}); }, []);
  const { data: costs = [], isLoading, error } = useQuery(sharedCostsQuery);
  const { data: log, error: kmError } = useQuery(vehicleLogQuery);
  const { data: categories = [] } = useQuery(categoriesQuery);
  const [thisYear] = React.useState(() => new Date().getFullYear());
  const [year, setYear] = React.useState(thisYear);
  const confirm = useConfirm();
  const [busy, setBusy] = React.useState(false);
  const [editing, setEditing] = React.useState<SharedCost | null>(null);
  const [posting, setPosting] = React.useState<SharedCost | null>(null);

  const km = React.useMemo(() => (log ? kilometresIn(year, log.trips, log.readings) : undefined), [log, year]);
  const years = [...new Set([thisYear, ...costs.map(costYear)])].sort((a, b) => b - a);
  const shown = costs.filter((c) => costYear(c) === year);
  const confirmed = shown.filter((c) => c.confirmed);
  const { data: lockedYears = [] } = useQuery(lockedCarYearsQuery);
  const locked = lockedYears.includes(year);
  const waiting = confirmed.filter((c) => shareOf(c, km) == null);
  const vehiclePct = sharePct({ share_rule: "vehicle", share_pct: null }, km);

  // the car's share goes in Expenses by itself; what's left to do here is undo a change made
  // by hand, or lock a year so nothing changes it again
  const open = log ? openWeeks(log.trips, log.readings, log.none).filter((w) => w.end >= `${year}-01-01` && w.start <= `${year}-12-31`).length : 0;
  const run = async (what: () => Promise<void>, msg: string) => {
    setBusy(true);
    try { await what(); toast.success(msg); } catch (e) { toast.error((e as Error).message); }
    sync.changed(); setBusy(false);
  };
  const reset = async (c: SharedCost) => {
    if (await confirm({ title: "Use the automatic share", confirm: "Use automatic", message: `Set ${c.cost} in Expenses from ${money(c.inExpenses)} to ${money(shareOf(c, km))}? It then follows the kilometres again.` }))
      await run(() => resetCarShare(c.id), "Expenses updated");
  };
  const lock = async () => {
    const car = confirmed.filter((c) => c.share_rule === "vehicle");
    if (await confirm(locked
      ? { title: `Unlock ${year}`, confirm: "Unlock", message: `The car share in Expenses for ${year} is ${money(sum(car, (c) => c.inExpenses))}. Once unlocked it follows the kilometres again, which come to ${money(sum(car, (c) => (changedByHand(c) ? c.inExpenses : shareOf(c, km) ?? c.inExpenses)))} now.` }
      : { title: `Lock ${year}`, confirm: "Lock", message: `Keep the car share in Expenses for ${year} at ${money(sum(car, (c) => c.inExpenses))}, whatever changes in Mileage or here? Lock a year once its tax return is filed. You can unlock it again.` }))
      await run(() => lockCarYear(year, !locked), locked ? `${year} unlocked` : `${year} locked`);
  };

  const right = { align: "right" as const };
  const columns: ColumnDef<SharedCost, unknown>[] = [
    { id: "charged", header: "Charged", accessorFn: (c) => c.charged_date ?? `9999${c.due}`, meta: { drop: 8, className: "w-28" }, footer: "Confirmed", cell: ({ row: { original: c } }) => c.charged_date ? <span className="whitespace-nowrap text-[0.8125rem]">{date(c.charged_date)}</span> : <Badge tone="amber">expected</Badge> },
    { id: "cost", header: "Cost", accessorFn: (c) => c.cost, meta: { className: "sm:min-w-32" }, cell: ({ row: { original: c } }) => <div><div>{c.cost}</div><div className="text-[0.75rem] text-ink-faint">{c.payee}</div></div> },
    { id: "due", header: "Due / period", meta: { drop: 4 }, accessorFn: (c) => c.due ?? "", cell: ({ getValue }) => <span className="whitespace-nowrap text-[0.8125rem] text-ink-soft">{getValue() ? dueLabel(getValue() as string) : "—"}</span> },
    { id: "source", header: "Payment", meta: { drop: 3 }, accessorFn: (c) => c.source ?? "", cell: ({ getValue }) => <span className="text-[0.8125rem] text-ink-soft">{(getValue() as string) || "—"}</span> },
    { id: "base", header: "Amount", accessorFn: (c) => Number(c.base_amount), meta: { ...right, drop: 2 }, footer: () => money(sum(confirmed, (c) => Number(c.base_amount))), cell: ({ getValue }) => money(getValue() as number) },
    { id: "fee", header: "Card fee", accessorFn: (c) => Number(c.fee), meta: { ...right, drop: 1 }, footer: () => money(sum(confirmed, (c) => Number(c.fee))), cell: ({ getValue }) => getValue() ? money(getValue() as number) : <span className="text-ink-faint">—</span> },
    { id: "total", header: "Total", accessorFn: costTotal, meta: right, footer: () => money(sum(confirmed, costTotal)), cell: ({ getValue }) => <strong className="font-medium">{money(getValue() as number)}</strong> },
    { id: "rule", header: "Share", meta: { drop: 5 }, accessorFn: (c) => c.share_rule, cell: ({ row: { original: c } }) => {
      const pct = sharePct(c, km);
      return <span className="whitespace-nowrap text-[0.8125rem] text-ink-soft">{RULES[c.share_rule as Rule]}{c.share_rule !== "none" && pct != null && ` ${Math.round(pct * 10) / 10}%`}</span>;
    } },
    { id: "share", header: "Tipolo's share", accessorFn: (c) => (c.confirmed ? shareOf(c, km) ?? -1 : -2), meta: { ...right, drop: 6 }, footer: () => money(sum(confirmed, (c) => shareOf(c, km) ?? 0)),
      cell: ({ row: { original: c } }) => {
        if (!c.confirmed) return <span className="text-ink-faint">—</span>;
        const share = shareOf(c, km);
        return share == null ? <span className="whitespace-nowrap text-[0.8125rem] text-warn">needs kilometres</span> : money(share);
      } },
    { id: "books", header: "In Expenses", accessorFn: (c) => c.inExpenses, meta: { ...right, drop: 7 }, footer: () => money(sum(shown, (c) => c.inExpenses)),
      cell: ({ row: { original: c } }) => {
        const left = missing(c, km);
        if (c.share_rule === "vehicle") {
          const hand = changedByHand(c);
          return <div className="flex flex-col items-end gap-1">
            {hand && <Badge tone="amber" title="It no longer follows the kilometres">by hand</Badge>}
            <span className={cn(!c.inExpenses && "text-ink-faint")}>{c.inExpenses ? money(c.inExpenses) : "—"}</span>
            {hand && !locked && left != null && <Button size="sm" variant="outline" disabled={busy} onClick={(e) => { e.stopPropagation(); reset(c); }}>Use automatic</Button>}
          </div>;
        }
        return <div className="flex items-center justify-end gap-2">
          {c.inExpenses || !left ? <span className={cn(!!left && "text-warn", !c.inExpenses && "text-ink-faint")}>{c.inExpenses ? money(c.inExpenses) : "—"}</span> : null}
          {left != null && left > 0 && <Button size="sm" variant="outline" onClick={(e) => { e.stopPropagation(); setPosting(c); }}>Add {money(left)}</Button>}
        </div>;
      } },
  ];

  if (error || kmError) return <EmptyState title="Couldn't load shared costs">{((error ?? kmError) as Error).message}</EmptyState>;
  if (isLoading) return <div className="h-64 animate-pulse rounded-lg border border-border bg-card" />;

  const prefill = posting && {
    description: `${posting.cost}: business share`, amount: missing(posting, km)!,
    expense_date: shareDate(posting), shared_cost_id: posting.id,
    category_id: posting.share_rule === "home" ? categories.find((c) => c.code === "6-7010")?.id : undefined,
    notes: shareNote(posting, km),
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl">Shared costs</h1>
          <p className="mt-1 text-sm text-ink-soft">Full payments, for the record. They don't count in any total or in the Excel file; only the share under In Expenses does.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <SyncChip sync={sync} />
          <Button onClick={() => setAdding(true)}><Plus />New shared cost</Button>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
        <Select className="w-28" value={String(year)} aria-label="Year" onChange={(e) => setYear(Number(e.target.value))}>{years.map((y) => <option key={y}>{y}</option>)}</Select>
        <span className="text-[0.8125rem] text-ink-soft">
          {vehiclePct == null ? "The vehicle share needs two odometer readings. "
            : <>Vehicle share <strong className="font-medium text-ink">{Math.round(vehiclePct * 10) / 10}%</strong>: {km!.business.toLocaleString("en-CA")} business km of {km!.driven!.toLocaleString("en-CA")} driven. </>}
          <Link to="/mileage" className="text-accent hover:underline">From Mileage</Link>
        </span>
        <Button size="sm" variant="ghost" className="ml-auto" disabled={busy} onClick={lock}>{locked ? <LockOpen /> : <Lock />}{locked ? `Unlock ${year}` : `Lock ${year}`}</Button>
        <p className="w-full text-[0.75rem] text-ink-faint">
          {locked ? `${year} is locked, so the car share in Expenses stays as it is.` : "The car share in Expenses updates by itself when a trip, an odometer reading or a car payment changes."}
          {!locked && open > 0 && <span className="text-warn"> {open} {open === 1 ? "week has" : "weeks have"} no answer on Mileage yet, so it may be too low.</span>}
        </p>
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        {[
          ["Paid in full", money(sum(confirmed, costTotal)), `${confirmed.length} confirmed, ${shown.length - confirmed.length} expected`],
          ["Tipolo's share", money(sum(confirmed, (c) => shareOf(c, km) ?? 0)), waiting.length ? `${waiting.length} car payments need kilometres` : "of confirmed payments"],
          ["In Expenses", money(sum(shown, (c) => c.inExpenses)), "already in the books"],
        ].map(([k, v, d]) => (
          <div key={k} className="rounded-lg border border-border bg-card px-4 py-3">
            <div className="text-[0.75rem] font-medium text-ink-faint">{k}</div>
            <div className="mt-1 font-heading text-xl tabular-nums">{v}</div>
            <div className="text-[0.75rem] text-ink-soft">{d}</div>
          </div>
        ))}
      </div>

      <DataTable fit name="shared-costs" dense data={shown} columns={columns} initialSort={[{ id: "charged", desc: true }]} onRowClick={setEditing}
        empty={<EmptyState title={`No shared costs in ${year}`}>Record rent, car and other payments that are only partly the business's.</EmptyState>} />

      {(adding || editing) && <SharedDialog key={editing?.id ?? "new"} cost={editing} onClose={() => { setEditing(null); setAdding(false); }} />}
      {prefill && <ExpenseDialog prefill={prefill} onClose={() => setPosting(null)} onSaved={sync.changed} />}
    </div>
  );
}

function SharedDialog({ cost: c, onClose }: { cost: SharedCost | null; onClose: () => void }) {
  const sync = useBooksSync();
  const confirm = useConfirm();
  const { data: books } = useQuery(booksStateQuery);
  const method = useMethod(listOr(books?.expense_payment_methods), c?.source);
  const [f, setF] = React.useState({
    payee: c?.payee ?? "", cost: c?.cost ?? "", charged: c?.charged_date ?? "", due: c?.due ?? "", base: c ? String(c.base_amount) : "", fee: c && Number(c.fee) ? String(c.fee) : "",
    confirmed: c?.confirmed ?? true, rule: (c?.share_rule ?? "home") as Rule, pct: String(c?.share_pct ?? 25), notes: c?.notes ?? "",
  });
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState("");
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setF((x) => ({ ...x, [k]: e.target.value }));
  const done = async (msg: string) => { sync.changed(); toast.success(msg); onClose(); };

  const save = async () => {
    const base = Number(f.base), fee = Number(f.fee) || 0, pct = Number(f.pct), due = f.due.trim();
    if (!f.cost.trim() || !f.payee.trim()) return setError("Enter the cost and who was paid.");
    if (!(base > 0) || fee < 0) return setError("Enter the amount.");
    if (due && !/^\d{4}-(0[1-9]|1[0-2])(-(0[1-9]|[12]\d|3[01]))?$/.test(due)) return setError("Write the due date as 2026-12-01, or 2026-12 for a month.");
    if (f.confirmed && !f.charged) return setError("Enter the date it was charged, or untick Confirmed.");
    if (!f.charged && !due) return setError("Enter when it's due.");
    if (f.rule === "home" && (f.pct.trim() === "" || !(pct >= 0 && pct <= 100))) return setError("The share is 0 to 100%.");
    setBusy(true); setError("");
    try {
      await saveSharedCost(c?.id, {
        payee: f.payee.trim(), cost: f.cost.trim(), charged_date: f.charged || null, due: due || null, base_amount: base, fee,
        source: method.value || null, confirmed: f.confirmed, share_rule: f.rule, share_pct: f.rule === "home" ? pct : null, notes: f.notes.trim() || null,
      });
      await done("Saved");
    } catch (e) { setError((e as Error).message); setBusy(false); }
  };
  const remove = async () => {
    if (!c || !(await confirm({ title: "Delete payment", message: c.inExpenses ? "Delete this payment? Its share stays in Expenses." : "Delete this payment?", confirm: "Delete", danger: true }))) return;
    try { await deleteSharedCost(c.id); await done("Deleted"); } catch (e) { setError((e as Error).message); }
  };

  return (
    <Dialog open size="xl" onOpenChange={(v) => !v && onClose()} title={c ? `${c.cost}, ${c.payee}` : "New shared cost"}
      footer={<>{c && <Button variant="ghost" className="mr-auto text-bad" onClick={remove}>Delete</Button>}
        {error && <div className="mr-auto text-sm text-bad">{error}</div>}
        <Button variant="ghost" onClick={onClose}>Cancel</Button><Button onClick={save} disabled={busy}>{busy ? "Saving…" : c ? "Save" : "Add"}</Button></>}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Cost *"><Input autoFocus={!c} value={f.cost} onChange={set("cost")} placeholder="Rent" /></Field>
        <Field label="Paid to *"><Input value={f.payee} onChange={set("payee")} /></Field>
        <Field label="Amount *" hint="Before the card fee"><Input type="number" min="0" step="0.01" value={f.base} onChange={set("base")} /></Field>
        <Field label="Card fee" hint="What Chexy added, if it was paid by card"><Input type="number" min="0" step="0.01" value={f.fee} onChange={set("fee")} /></Field>
        <Field label="Charged on"><Input type="date" value={f.charged} onChange={set("charged")} /></Field>
        <Field label="Due date or month" hint="2026-12-01, or 2026-12"><Input value={f.due} onChange={set("due")} /></Field>
        <Field label="Business share"><Select value={f.rule} onChange={set("rule")}>
          <option value="home">Home: a set percentage</option><option value="vehicle">Vehicle: from the kilometres</option><option value="none">Not claimed</option>
        </Select></Field>
        {f.rule === "home" && <Field label="Share %"><Input type="number" min="0" max="100" step="1" value={f.pct} onChange={set("pct")} /></Field>}
        {method.field}
        <Checkbox className="sm:col-span-2" label="Confirmed on a statement" checked={f.confirmed} onChange={(e) => setF((x) => ({ ...x, confirmed: e.target.checked }))} />
        <Field label="Notes" className="sm:col-span-2"><Textarea rows={2} value={f.notes} onChange={set("notes")} /></Field>
      </div>
    </Dialog>
  );
}
