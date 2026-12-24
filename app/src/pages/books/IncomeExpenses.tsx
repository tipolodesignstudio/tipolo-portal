// Income & Expenses — the Income & Expense Tracker workbook as four tabs, plus FF&E (the
// write-off on equipment) and shared costs (payments only partly the business's), both portal only. Entries are made here; the workbook in Google
// Drive is rewritten to match (see sync.ts).
import { CHART } from "@/lib/chart";
import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import type { ColumnDef } from "@tanstack/react-table";
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { FileSpreadsheet, Plus, Receipt, RefreshCw, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/fields";
import { Dialog } from "@/components/ui/dialog";
import { DataTable, EmptyState } from "@/components/ui/data-table";
import { useConfirm } from "@/components/ui/confirm";
import { cn, rem } from "@/lib/utils";
import { Link } from "@tanstack/react-router";
import { date, hours, money, relTime } from "@/lib/format";
import {
  categoriesQuery, createFixedCost, deleteExpense, deleteFixedCost, deleteIncome, expensesQuery, fixedQuery, incomeQuery, labourCost, labourQuery, unratedMinutes,
  pickerProjectsQuery, updateFixedCost, type Expense, type ExpenseFilters, type FixedCost, type Income,
} from "@/lib/data/books";
import { drive, planImport, runImport, summarise, type ImportPlan } from "@/lib/books";
import { useBooksSync } from "./sync";
import { capitalIds, ffeQuery } from "@/lib/data/ffe";
import { FfeTab } from "./FfeTab";
import { ExpenseDialog, IncomeDialog, categoryLabel, openReceipt, receiptLink } from "./Dialogs";

type Taxed = { amount: number; gst: number; pst: number; hst: number };
const base = (r: Taxed) => (Number(r.amount) || 0) - (Number(r.gst) || 0) - (Number(r.pst) || 0) - (Number(r.hst) || 0);
const blank = (n: number) => (n ? money(n) : <span className="text-ink-faint">—</span>);
// Base · GST · PST · HST · Total
// a tax nobody paid in this list (often HST, in BC) leaves its column out
function taxColumns<T extends Taxed>(rows: T[]): ColumnDef<T, unknown>[] {
  const used = (k: "gst" | "pst" | "hst") => rows.some((r) => Number(r[k]));
  const num = (id: string, header: string, fn: (r: T) => number, show = blank, drop?: number): ColumnDef<T, unknown> =>
    ({ id, header, accessorFn: fn, meta: { align: "right", drop }, cell: ({ getValue }) => <span className="whitespace-nowrap tabular-nums">{show(getValue() as number)}</span> });
  return [
    num("base", "Amount", base, (n) => money(n), 5),
    ...(["gst", "pst", "hst"] as const).filter(used).map((k) => num(k, k.toUpperCase(), (r) => Number(r[k]) || 0, blank, k === "gst" ? 4 : 3)),
    num("amount", "Total", (r) => Number(r.amount) || 0, (n) => <strong className="font-medium">{money(n)}</strong>),
  ];
}
function TaxTotals({ rows }: { rows: Taxed[] }) {
  const t = (fn: (r: Taxed) => number) => rows.reduce((s, r) => s + fn(r), 0);
  const parts: [string, number][] = [["Amount", t(base)], ["GST", t((r) => Number(r.gst) || 0)], ["PST", t((r) => Number(r.pst) || 0)], ["HST", t((r) => Number(r.hst) || 0)]];
  return <>{parts.filter(([k, v]) => v || k === "Amount").map(([k, v]) => <span key={k}> · {k} {money(v)}</span>)}</>;
}

type Tab = "expenses" | "ffe" | "income" | "summary" | "fixed";
const TAB_KEY = "tipolo.books.tab";

export function IncomeExpenses() {
  const sync = useBooksSync();
  const [tab, setTab] = React.useState<Tab>(() => { try { const t = localStorage.getItem(TAB_KEY); return t && t !== "shared" ? (t as Tab) : "expenses"; } catch { return "expenses"; } });
  const [adding, setAdding] = React.useState(false);
  const [importing, setImporting] = React.useState<File | null>(null);
  const fileInput = React.useRef<HTMLInputElement>(null);
  const qcFixed = useQuery(fixedQuery);
  const { data: categories = [] } = useQuery(categoriesQuery);
  React.useEffect(() => { drive.loadGoogle().catch(() => {}); }, []);

  const choose = (t: Tab) => { setTab(t); try { localStorage.setItem(TAB_KEY, t); } catch { /* */ } };
  const addFixed = async () => { try { await createFixedCost({ item: "" }); sync.changed(); await qcFixed.refetch(); } catch (e) { toast.error((e as Error).message); } };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl">Income &amp; Expenses</h1>
          <p className="mt-1 text-sm text-ink-soft">The Income &amp; Expense Tracker. Entries made here are copied to the Excel file in Google Drive.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <SyncChip sync={sync} />
          <label>
            <input ref={fileInput} type="file" accept=".xlsx" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) setImporting(f); }} />
            <Button asChild variant="outline" size="sm"><span><FileSpreadsheet />Import from Excel</span></Button>
          </label>
          {tab !== "summary" && <Button onClick={() => (tab === "fixed" ? addFixed() : setAdding(true))}><Plus />{tab === "income" ? "New income" : tab === "fixed" ? "Add fixed cost" : "New expense"}</Button>}
        </div>
      </div>

      <div className="flex flex-wrap gap-1 border-b border-border">
        {([["expenses", "Expenses"], ["ffe", "FF&E (CCA)"], ["income", "Income"], ["summary", "Summary"], ["fixed", "Fixed costs"]] as [Tab, string][]).map(([id, label]) => (
          <button key={id} onClick={() => choose(id)} className={cn("-mb-px border-b-2 px-3 py-2 text-[0.84375rem]", tab === id ? "border-accent font-medium" : "border-transparent text-ink-soft hover:text-ink")}>{label}</button>
        ))}
      </div>

      {tab === "expenses" && <ExpensesTab onChanged={sync.changed} />}
      {tab === "ffe" && <FfeTab />}
      {tab === "income" && <IncomeTab onChanged={sync.changed} />}
      {tab === "summary" && <SummaryTab />}
      {tab === "fixed" && <FixedTab onChanged={sync.changed} />}

      {adding && tab === "expenses" && <ExpenseDialog onClose={() => setAdding(false)} onSaved={sync.changed} />}
      {adding && tab === "ffe" && <ExpenseDialog prefill={{ category_id: categories.find((c) => c.capital)?.id }} onClose={() => setAdding(false)} onSaved={sync.changed} />}
      {adding && tab === "income" && <IncomeDialog onClose={() => setAdding(false)} onSaved={sync.changed} />}
      {importing && <ImportDialog file={importing} onClose={() => setImporting(null)} onDone={sync.changed} />}
    </div>
  );
}

export function SyncChip({ sync }: { sync: ReturnType<typeof useBooksSync> }) {
  if (!sync.configured) return <span className="text-[0.78125rem] text-ink-faint">Excel sync is off</span>;
  if (!sync.state?.drive_tracker_file_id) {
    return <Link to="/settings" onClick={() => { try { localStorage.setItem("tipolo.settings.tab", "drive"); } catch { /* */ } }} className="text-[0.8125rem] text-accent hover:underline">Link Google Drive</Link>;
  }
  if (sync.syncing) return <Badge><RefreshCw className="mr-1 size-3 animate-spin" />Updating Excel…</Badge>;
  const when = sync.state.tracker_synced_at ? `synced ${relTime(sync.state.tracker_synced_at)}` : "never synced";
  const run = () => {
    const go = drive.connected() ? Promise.resolve("") : drive.connect();   // the popup must start in the click
    go.then(() => sync.syncNow()).then(() => toast.success("Excel file updated in Google Drive")).catch((e) => toast.error((e as Error).message));
  };
  return (
    <div className="flex items-center gap-2" title={when}>
      <Badge tone={sync.behind ? "amber" : "green"}>{sync.behind ? "Excel is behind" : "Excel up to date"}</Badge>
      <Button variant={sync.behind ? "outline" : "ghost"} size="sm" onClick={run}><RefreshCw />{sync.connected ? "Sync" : "Connect & sync"}</Button>
    </div>
  );
}

/* ---------------- Expenses ---------------- */

function ExpensesTab({ onChanged }: { onChanged: () => void }) {
  const [f, setF] = React.useState<ExpenseFilters>({ projectId: "", categoryId: "", billable: "", billed: "" });
  const { data: rows = [], isLoading, error } = useQuery({ ...expensesQuery(f), placeholderData: (p) => p });
  const { data: categories = [] } = useQuery(categoriesQuery);
  const { data: projects = [] } = useQuery(pickerProjectsQuery);
  const [editing, setEditing] = React.useState<Expense | null>(null);
  const confirm = useConfirm();

  const remove = async (e: Expense) => {
    if (!(await confirm({ title: "Delete expense", confirm: "Delete", danger: true,
      message: e.receipt_drive_id ? "Delete this expense? Its receipt stays in Google Drive." : "Delete this expense?" }))) return;
    try { await deleteExpense(e.id); toast.success("Deleted"); onChanged(); } catch (err) { toast.error((err as Error).message); }
  };
  const total = rows.reduce((s, e) => s + Number(e.amount || 0), 0);
  const unbilled = rows.filter((e) => e.billable && !e.invoice_id).reduce((s, e) => s + Number(e.amount || 0) * (1 + (Number(e.markup_pct) || 0) / 100), 0);

  const columns: ColumnDef<Expense, unknown>[] = [
    { id: "date", header: "Date", accessorFn: (e) => e.expense_date, meta: { drop: 10, className: "w-28" }, cell: ({ getValue }) => <span className="whitespace-nowrap text-[0.8125rem]">{date(getValue() as string)}</span> },
    {
      id: "desc", header: "Description", accessorFn: (e) => e.description ?? e.vendor ?? "", meta: { className: "sm:min-w-36" },
      cell: ({ row: { original: e } }) => (
        <div className="flex items-center gap-2">
          <span>{e.description || e.vendor || "—"}</span>
          {receiptLink(e) && <button title={e.receipt_name ?? "View receipt"} onClick={() => openReceipt(receiptLink(e))} className="text-ink-faint hover:text-accent"><Receipt className="size-3.5" /></button>}
        </div>
      ),
    },
    { id: "project", header: "Client / Project", meta: { drop: 8 }, accessorFn: (e) => e.project?.title ?? "", cell: ({ row: { original: e } }) => <span className="text-[0.8125rem] text-ink-soft">{e.project ? [e.project.number, e.project.title].filter(Boolean).join(" · ") : "—"}</span> },
    { id: "category", header: "Category", meta: { drop: 7 }, accessorFn: (e) => e.category?.name ?? "", cell: ({ getValue }) => <span className="text-[0.8125rem] text-ink-soft">{(getValue() as string) || "—"}</span> },
    { id: "code", header: "Code", accessorFn: (e) => e.category?.code ?? "", meta: { drop: 1, className: "w-16" }, cell: ({ getValue }) => <span className="text-[0.8125rem] tabular-nums text-ink-faint">{(getValue() as string) || "—"}</span> },
    { id: "method", header: "Payment", meta: { drop: 2 }, accessorFn: (e) => e.payment_method ?? "", cell: ({ getValue }) => <span className="text-[0.8125rem] text-ink-soft">{(getValue() as string) || "—"}</span> },
    ...taxColumns(rows),
    {
      id: "billing", header: "Billing", meta: { drop: 6 }, accessorFn: (e) => (e.billable ? (e.invoice_id ? 2 : 1) : 0), 
      cell: ({ row: { original: e } }) => e.billable ? <Badge tone={e.invoice_id ? "green" : "amber"}>{e.invoice_id ? "billed" : `billable${e.markup_pct ? ` +${e.markup_pct}%` : ""}`}</Badge> : <Badge>internal</Badge>,
    },
    { id: "del", header: "", enableSorting: false, meta: { drop: 9, className: "w-10" }, cell: ({ row: { original: e } }) => <button title="Delete" onClick={() => remove(e)} className="text-ink-faint hover:text-bad"><Trash2 className="size-3.5" /></button> },
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <Select className="w-52" value={f.projectId} onChange={(e) => setF((x) => ({ ...x, projectId: e.target.value }))}>
          <option value="">All projects</option><option value="none">No project (business)</option>
          {projects.map((p) => <option key={p.id} value={p.id}>{[p.number, p.title].filter(Boolean).join(" · ")}</option>)}
        </Select>
        <Select className="w-52" value={f.categoryId} onChange={(e) => setF((x) => ({ ...x, categoryId: e.target.value }))}>
          <option value="">All categories</option>{categories.map((c) => <option key={c.id} value={c.id}>{categoryLabel(c)}</option>)}
        </Select>
        <Select className="w-40" value={f.billable} onChange={(e) => setF((x) => ({ ...x, billable: e.target.value as ExpenseFilters["billable"] }))}>
          <option value="">Billable + not</option><option value="yes">Billable</option><option value="no">Not billable</option>
        </Select>
        <Select className="w-36" value={f.billed} onChange={(e) => setF((x) => ({ ...x, billed: e.target.value as ExpenseFilters["billed"] }))}>
          <option value="">Billed or not</option><option value="unbilled">Unbilled</option><option value="billed">Billed</option>
        </Select>
        <span className="ml-auto text-sm text-ink-soft">{rows.length} · <strong className="text-ink">{money(total)}</strong><TaxTotals rows={rows} />{unbilled > 0 && <> · <span className="text-warn">{money(unbilled)} unbilled</span></>}</span>
      </div>
      {error ? <EmptyState title="Couldn't load expenses">{(error as Error).message}</EmptyState>
        : isLoading ? <div className="h-64 animate-pulse rounded-lg border border-border bg-card" />
        : <DataTable fit name="expenses" dense data={rows} columns={columns} initialSort={[{ id: "date", desc: true }]} onRowClick={setEditing}
            empty={<EmptyState title="No expenses">Log a cost and attach its receipt. It's filed in Google Drive and added to the Excel tracker.</EmptyState>} />}
      {editing && <ExpenseDialog expense={editing} onClose={() => setEditing(null)} onSaved={onChanged} />}
    </div>
  );
}

/* ---------------- Income ---------------- */

function IncomeTab({ onChanged }: { onChanged: () => void }) {
  const { data: rows = [], isLoading, error } = useQuery(incomeQuery);
  const [editing, setEditing] = React.useState<Income | null>(null);
  const confirm = useConfirm();
  const remove = async (i: Income) => {
    if (!(await confirm({ title: "Delete income", confirm: "Delete", danger: true,
      message: i.invoice_id ? "Delete this payment? The invoice stays marked paid — reopen the invoice instead if the payment didn't happen." : "Delete this payment?" }))) return;
    try { await deleteIncome(i.id); toast.success("Deleted"); onChanged(); } catch (e) { toast.error((e as Error).message); }
  };
  const columns: ColumnDef<Income, unknown>[] = [
    { id: "date", header: "Date", accessorFn: (i) => i.income_date, meta: { drop: 10, className: "w-28" }, cell: ({ getValue }) => <span className="whitespace-nowrap text-[0.8125rem]">{date(getValue() as string)}</span> },
    { id: "client", header: "Client / Project", accessorFn: (i) => i.client?.name ?? "", cell: ({ row: { original: i } }) => (
      <div><div>{i.client?.name ?? i.project?.title ?? "—"}</div>{i.project && <div className="text-[0.75rem] text-ink-faint">{[i.project.number, i.project.title].filter(Boolean).join(" · ")}</div>}</div>) },
    { id: "desc", header: "Description", meta: { drop: 7 }, accessorFn: (i) => i.description ?? "", cell: ({ getValue }) => <span className="text-[0.8125rem] text-ink-soft">{(getValue() as string) || "—"}</span> },
    ...taxColumns(rows),
    { id: "method", header: "Payment", meta: { drop: 2 }, accessorFn: (i) => i.payment_method ?? "", cell: ({ getValue }) => <span className="text-[0.8125rem] text-ink-soft">{(getValue() as string) || "—"}</span> },
    { id: "invoice", header: "Invoice", accessorFn: (i) => i.invoice?.number ?? "", meta: { drop: 6, className: "w-28" }, cell: ({ getValue }) => <span className="tabular-nums text-[0.8125rem]">{(getValue() as string) || "—"}</span> },
    { id: "del", header: "", enableSorting: false, meta: { drop: 8, className: "w-10" }, cell: ({ row: { original: i } }) => <button title="Delete" onClick={() => remove(i)} className="text-ink-faint hover:text-bad"><Trash2 className="size-3.5" /></button> },
  ];
  const total = rows.reduce((s, i) => s + Number(i.amount || 0), 0);
  return (
    <div className="space-y-4">
      <p className="text-sm text-ink-soft">{rows.length} payment{rows.length === 1 ? "" : "s"} · <strong className="text-ink">{money(total)}</strong><TaxTotals rows={rows} /></p>
      {error ? <EmptyState title="Couldn't load income">{(error as Error).message}</EmptyState>
        : isLoading ? <div className="h-48 animate-pulse rounded-lg border border-border bg-card" />
        : <DataTable fit name="income" dense data={rows} columns={columns} initialSort={[{ id: "date", desc: true }]} onRowClick={setEditing}
            empty={<EmptyState title="No income yet">Marking an invoice paid adds it here on its own. Log anything else with New income.</EmptyState>} />}
      {editing && <IncomeDialog income={editing} onClose={() => setEditing(null)} onSaved={onChanged} />}
    </div>
  );
}

/* ---------------- Summary ---------------- */

const MONTH = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function SummaryTab() {
  const { data: everything = [] } = useQuery(expensesQuery({ projectId: "", categoryId: "", billable: "", billed: "" }));
  const { data: ffe, error: ffeError } = useQuery(ffeQuery);
  // FF&E is written off through CCA (its own tab), so buying it isn't an expense here
  const capital = capitalIds(ffe ?? []);
  const expenses = everything.filter((e) => !capital.has(e.id));
  const { data: income = [] } = useQuery(incomeQuery);
  const { data: categories = [] } = useQuery(categoriesQuery);
  const { data: time = [] } = useQuery(labourQuery);
  const years = [...new Set([...expenses.map((e) => e.expense_date), ...income.map((i) => i.income_date), ...time.map((t) => t.entry_date)].filter(Boolean).map((d) => d.slice(0, 4)))].sort().reverse();
  const [year, setYear] = React.useState(() => String(new Date().getFullYear()));
  const inYear = (d: string | null) => !year || (d ?? "").startsWith(year);
  const all = summarise(expenses, income, categories);
  const s = summarise(expenses.filter((e) => inYear(e.expense_date)), income.filter((i) => inYear(i.income_date)), categories);
  const lab = time.filter((t) => inYear(t.entry_date));
  const labour = labourCost(lab);
  const unrated = unratedMinutes(lab);
  const spent = s.expenses + labour;
  const net = s.income - spent;
  const monthly = MONTH.map((m, k) => {
    const key = `${year}-${String(k + 1).padStart(2, "0")}`;
    return {
      month: m,
      Income: income.filter((i) => i.income_date.startsWith(key)).reduce((a, i) => a + Number(i.amount || 0), 0),
      Expenses: expenses.filter((e) => e.expense_date.startsWith(key)).reduce((a, e) => a + Number(e.amount || 0), 0),
      Labour: labourCost(time.filter((t) => t.entry_date.startsWith(key))),
    };
  });
  const max = Math.max(1, labour, ...s.categories.map((c) => c.total));
  const bought = everything.filter((e) => capital.has(e.id) && inYear(e.expense_date)).reduce((a, e) => a + Number(e.amount || 0), 0);
  const ffeOnly = new Set(categories.filter((c) => c.capital).map((c) => c.id));

  if (ffeError) return <EmptyState title="Couldn't load the summary">{(ffeError as Error).message}</EmptyState>;
  if (!ffe) return <div className="h-64 animate-pulse rounded-lg border border-border bg-card" />;
  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between">
        <h2 className="text-lg">Financial summary</h2>
        <Select className="w-32" value={year} onChange={(e) => setYear(e.target.value)}>
          {(years.includes(year) ? years : [year, ...years]).map((y) => <option key={y} value={y}>{y}</option>)}
          <option value="">All time</option>
        </Select>
      </div>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
        {[
          ["Spent today", money(all.today), ""], ["Spent this month", money(all.month), ""],
          ["Income", money(s.income), year || "all time"], ["Expenses", money(spent), labour ? `incl. ${money(labour)} staff time` : year || "all time"],
          ["Net", money(net), "income − expenses"],
        ].map(([k, v, d], idx) => (
          <div key={k} className="rounded-lg border border-border bg-card px-4 py-3">
            <div className="text-[0.75rem] font-medium text-ink-faint">{k}</div>
            <div className={cn("mt-1 font-heading text-xl tabular-nums", idx === 4 && net < 0 && "text-bad")}>{v}</div>
            {d && <div className="text-[0.75rem] text-ink-soft">{d}</div>}
          </div>
        ))}
      </div>
      {year && (
        <div className="rounded-lg border border-border bg-card p-4">
          <div className="mb-2 text-[0.75rem] font-medium text-ink-faint">Income and expenses by month, {year}</div>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={monthly} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                <CartesianGrid vertical={false} stroke={CHART.grid} />
                <XAxis dataKey="month" tickLine={false} axisLine={false} tick={{ fill: "#8B8B93", fontSize: rem(12) }} />
                <YAxis tickLine={false} axisLine={false} width={68} tick={{ fill: "#8B8B93", fontSize: rem(12) }} tickFormatter={(v) => `$${Number(v).toLocaleString()}`} />
                <Tooltip formatter={(v) => money(Number(v))} cursor={{ fill: "rgba(0,0,0,0.04)" }} contentStyle={{ borderRadius: 8, border: "1px solid #E6E6E3", fontSize: rem(13) }} />
                <Legend iconType="circle" wrapperStyle={{ fontSize: rem(12) }} />
                <Bar dataKey="Income" fill={CHART.income} radius={[3, 3, 0, 0]} isAnimationActive={false} />
                <Bar dataKey="Expenses" stackId="out" fill={CHART.expenses} isAnimationActive={false} />
                <Bar dataKey="Labour" stackId="out" fill={CHART.labour} radius={[3, 3, 0, 0]} isAnimationActive={false} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      )}
      <div className="overflow-hidden rounded-lg border border-border bg-card">
        <table className="w-full text-sm">
          <thead><tr className="border-b border-border bg-bg/60 text-[0.75rem] font-medium text-ink-faint">
            <th className="px-4 py-2.5 text-left font-medium">Category</th><th className="w-32 px-4 py-2.5 text-right font-medium">Total</th><th className="w-[40%]" />
          </tr></thead>
          <tbody>
            {s.categories.filter((c) => c.total || !ffeOnly.has(c.id)).map((c) => (
              <tr key={c.id} className="border-b border-border/60 last:border-0">
                <td className="px-4 py-2">{categoryLabel(categories.find((x) => x.id === c.id) ?? c)}</td>
                <td className="px-4 py-2 text-right tabular-nums">{money(c.total)}</td>
                <td className="px-4 py-2"><div className="h-2 rounded-full bg-accent/70" style={{ width: `${(c.total / max) * 100}%` }} /></td>
              </tr>
            ))}
            {(labour > 0 || unrated > 0) && (
              <tr className="border-b border-border/60">
                <td className="px-4 py-2">Staff time <span className="text-[0.75rem] text-ink-faint">{hours(lab.reduce((a, t) => a + t.minutes, 0))} h at base rates{unrated ? ` · ${hours(unrated)} h with no base rate` : ""}</span></td>
                <td className="px-4 py-2 text-right tabular-nums">{money(labour)}</td>
                <td className="px-4 py-2"><div className="h-2 rounded-full bg-accent/40" style={{ width: `${(labour / max) * 100}%` }} /></td>
              </tr>
            )}
            {s.uncategorised > 0 && <tr><td className="px-4 py-2 text-ink-faint">Uncategorized</td><td className="px-4 py-2 text-right tabular-nums">{money(s.uncategorised)}</td><td /></tr>}
          </tbody>
          <tfoot><tr className="border-t border-border font-medium"><td className="px-4 py-2.5">Total</td><td className="px-4 py-2.5 text-right tabular-nums">{money(spent)}</td><td /></tr>
            {bought > 0 && <tr className="border-t border-border/60 text-ink-faint"><td className="px-4 py-2">FF&amp;E purchases, not in the total (see FF&amp;E tab)</td><td className="px-4 py-2 text-right tabular-nums">{money(bought)}</td><td /></tr>}
          </tfoot>
        </table>
      </div>
    </div>
  );
}

/* ---------------- Fixed costs ---------------- */

function FixedTab({ onChanged }: { onChanged: () => void }) {
  const { data: rows = [], isLoading, refetch } = useQuery(fixedQuery);
  const { data: categories = [] } = useQuery(categoriesQuery);
  const confirm = useConfirm();
  const total = rows.reduce((s, r) => s + (Number(r.annual_cost) || 0), 0);
  const commit = async (r: FixedCost, field: "item" | "category_id" | "annual_cost" | "notes", raw: string) => {
    const value = field === "annual_cost" ? (raw === "" ? 0 : Number(raw)) : field === "item" ? raw.trim() : raw.trim() || null;
    if (String(r[field] ?? "") === String(value ?? "")) return;
    try { await updateFixedCost(r.id, { [field]: value }); onChanged(); await refetch(); } catch (e) { toast.error((e as Error).message); }
  };
  const cell = "h-8 w-full rounded border border-transparent bg-transparent px-2 text-[0.8125rem] hover:border-border focus:border-accent/50 focus:bg-card focus:outline-none";
  if (isLoading) return <div className="h-48 animate-pulse rounded-lg border border-border bg-card" />;
  if (!rows.length) return <EmptyState title="No fixed costs">Add memberships, insurance, software, rent — anything the studio pays every year.</EmptyState>;
  return (
    <div className="space-y-3">
      <p className="text-sm text-ink-soft">What the studio spends in a year before any project. Changes save as you leave a field.</p>
      {/* in a narrow window each cost takes two lines: item and amount, then category and notes */}
      <div className="@container overflow-hidden rounded-lg border border-border bg-card">
        <table className="w-full text-sm @max-[50rem]:block">
          <thead className="@max-[50rem]:hidden"><tr className="border-b border-border bg-bg/60 text-[0.75rem] font-medium text-ink-faint">
            <th className="px-3 py-2.5 text-left font-medium">Cost item</th><th className="w-52 px-3 py-2.5 text-left font-medium">Category</th>
            <th className="w-32 px-3 py-2.5 text-right font-medium">Annual cost</th><th className="px-3 py-2.5 text-left font-medium">Notes</th><th className="w-10" />
          </tr></thead>
          <tbody className="@max-[50rem]:block">
            {rows.map((r) => (
              <tr key={r.id} className="border-b border-border/60 last:border-0 @max-[50rem]:grid @max-[50rem]:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_2rem] @max-[50rem]:py-1">
                <td className="px-1"><Input className={cell} defaultValue={r.item} placeholder="Cost item" onBlur={(e) => commit(r, "item", e.target.value)} onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()} /></td>
                <td className="px-1 @max-[50rem]:order-3">
                  <select className={cell} defaultValue={r.category_id ?? ""} onChange={(e) => commit(r, "category_id", e.target.value)}>
                    <option value="">—</option>{categories.map((c) => <option key={c.id} value={c.id}>{categoryLabel(c)}</option>)}
                  </select>
                </td>
                <td className="px-1"><Input className={cn(cell, "text-right tabular-nums")} type="number" step="0.01" min="0" defaultValue={r.annual_cost ?? ""} onBlur={(e) => commit(r, "annual_cost", e.target.value)} onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()} /></td>
                <td className="px-1 @max-[50rem]:order-4 @max-[50rem]:col-span-2"><Input className={cell} defaultValue={r.notes ?? ""} placeholder="Notes" onBlur={(e) => commit(r, "notes", e.target.value)} onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()} /></td>
                <td className="text-center @max-[50rem]:self-center"><button title="Delete" className="text-ink-faint hover:text-bad" onClick={async () => {
                  if (await confirm({ title: "Delete fixed cost", message: `Delete “${r.item || "this row"}”?`, confirm: "Delete", danger: true })) {
                    try { await deleteFixedCost(r.id); onChanged(); await refetch(); } catch (e) { toast.error((e as Error).message); }
                  }
                }}><Trash2 className="size-3.5" /></button></td>
              </tr>
            ))}
          </tbody>
          <tfoot className="@max-[50rem]:block"><tr className="border-t border-border font-medium @max-[50rem]:flex @max-[50rem]:flex-wrap">
            <td className="px-3 py-2.5" colSpan={2}>Total annual fixed costs</td>
            <td className="px-3 py-2.5 text-right tabular-nums">{money(total)}</td>
            <td className="px-3 py-2.5 text-[0.8125rem] font-normal text-ink-soft">{money(total / 12)} a month</td><td />
          </tr></tfoot>
        </table>
      </div>
    </div>
  );
}

/* ---------------- import ---------------- */

function ImportDialog({ file, onClose, onDone }: { file: File; onClose: () => void; onDone: () => void }) {
  const [plan, setPlan] = React.useState<ImportPlan | null>(null);
  const [error, setError] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  React.useEffect(() => {
    let live = true;
    file.arrayBuffer().then(planImport).then((p) => live && setPlan(p)).catch((e) => live && setError(`Couldn't read that workbook: ${(e as Error).message}`));
    return () => { live = false; };
  }, [file]);
  const n = plan ? plan.expenses.length + plan.income.length + plan.incomeUpdates.length + plan.fixed.length : 0;
  const go = async () => {
    if (!plan) return;
    setBusy(true);
    try {
      const r = await runImport(plan);
      toast.success(`Imported ${r.expenses} expenses, ${r.income} income, ${r.fixed} fixed costs`);
      onDone(); onClose();
    } catch (e) { setError((e as Error).message); setBusy(false); }
  };
  return (
    <Dialog open onOpenChange={(v) => !v && onClose()} title="Import from Excel"
      footer={<>{error && <div className="mr-auto text-sm text-bad">{error}</div>}
        <Button variant="ghost" onClick={onClose}>{n ? "Cancel" : "Close"}</Button>
        {n > 0 && <Button onClick={go} disabled={busy}>{busy ? "Importing…" : `Import ${n}`}</Button>}</>}>
      {!plan && !error && <p className="text-sm text-ink-faint">Reading {file.name}…</p>}
      {plan && (n === 0 ? <p className="text-sm">Everything in <strong>{file.name}</strong> is already in the portal.</p> : (
        <div className="space-y-3 text-sm">
          <p>From <strong>{file.name}</strong>:</p>
          <ul className="list-disc space-y-0.5 pl-5">
            {plan.expenses.length > 0 && <li>{plan.expenses.length} expense{plan.expenses.length === 1 ? "" : "s"}</li>}
            {plan.income.length > 0 && <li>{plan.income.length} income entr{plan.income.length === 1 ? "y" : "ies"}</li>}
            {plan.incomeUpdates.length > 0 && <li>{plan.incomeUpdates.length} paid-invoice descriptions, taken from the sheet</li>}
            {plan.fixed.length > 0 && <li>{plan.fixed.length} fixed cost{plan.fixed.length === 1 ? "" : "s"}</li>}
            {plan.newCategories.size > 0 && <li>new categories: {[...plan.newCategories].join(", ")}</li>}
          </ul>
          {plan.skipped > 0 && <p className="text-ink-faint">{plan.skipped} already in the portal — left alone.</p>}
          <p className="text-[0.78125rem] text-ink-faint">Receipts aren't in the workbook. Attach them to each expense afterwards.</p>
        </div>
      ))}
    </Dialog>
  );
}
