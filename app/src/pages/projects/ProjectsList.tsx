import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import type { ColumnDef, Table } from "@tanstack/react-table";
import { FileUp, HardDrive, LayoutTemplate, Plus, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { StatusBadge } from "@/components/ui/badge";
import { Select } from "@/components/ui/fields";
import { DataTable, EmptyState } from "@/components/ui/data-table";
import { date, hours, localISO, money, STATUS } from "@/lib/format";
import { cn } from "@/lib/utils";
import { PROJECT_STATUSES, projectsQuery, type ProjectRow } from "@/lib/data/projects";
import { proposalsQuery, type Proposal } from "@/lib/data/proposals";
import { NewProposalDialog } from "@/pages/proposals/NewProposalDialog";
import { ProjectTypeLabel, ProjectTypeSelect } from "@/components/ui/project-type";

/* Billed against budget, as a bar: how far through its fee a project is. */
export function BudgetBar({ billed, budget, className }: { billed: number; budget: number | null; className?: string }) {
  if (!budget) return <span className="text-[0.78125rem] text-ink-faint">{billed ? `${money(billed)} billed` : "No budget"}</span>;
  const pct = Math.min(100, (billed / budget) * 100);
  const over = billed > budget + 0.5;
  return (
    <div className={cn("min-w-32", className)}>
      <div className="flex justify-between text-[0.75rem] tabular-nums">
        <span className={over ? "text-bad" : "text-ink-soft"}>{money(billed)}</span>
        <span className="text-ink-faint">of {money(budget)}</span>
      </div>
      <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-bg-alt">
        <div className={cn("h-full rounded-full", over ? "bg-bad" : pct >= 80 ? "bg-warn" : "bg-ok")} style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

/* A proposal is listed with the projects until it's converted into one. From then on it's
   on the project's Proposals tab. */
type Row = ProjectRow & { proposal?: Proposal };
const PROPOSAL_STATUSES = ["draft", "sent", "accepted", "declined"];
const PROPOSAL_LABELS: Record<string, string> = { draft: "Draft", sent: "In with client", accepted: "Accepted, not a project yet", declined: "Declined" };
// from first draft to filed away
const STATUS_ORDER = ["draft", "sent", "accepted", "lead", "proposal", "active", "on_hold", "complete", "cancelled", "declined", "archived"];
const NO_ROLLUP: ProjectRow["rollup"] = {
  minutes: 0, billableMinutes: 0, unbilledValue: 0, billed: 0, paid: 0, budget: null, accrued: 0, timeValue: 0, expenseCost: 0,
  progress: { done: 0, total: 0, current: null, from: null }, owing: { amount: 0, count: 0, due: null, next: 0 }, phase: null,
};
const asRow = (p: Proposal) => ({
  id: p.id, number: p.number, title: p.title, client: p.client, scope: p.project_scope, status: p.status, due_date: null, rollup: NO_ROLLUP, proposal: p,
}) as unknown as Row;

function proposalRows(list: Proposal[], f: { search: string; status: string; scope: string }) {
  const term = f.search.trim().toLowerCase();
  return list.filter((p) => !p.converted_project_id
    && (!f.status || (f.status === "open" ? p.status !== "declined" : p.status === f.status))
    && (!f.scope || p.project_scope === f.scope)
    && (!term || `${p.number ?? ""} ${p.title}`.toLowerCase().includes(term))).map(asRow);
}

const OPEN = new Set(["lead", "proposal", "active", "on_hold"]);
const none = <span className="text-ink-faint">—</span>;

/* The phase it's in, and a bar of the phases (or tasks) done. */
function PhaseBar({ p }: { p: ProjectRow }) {
  const { done, total, current, from } = p.rollup.progress;
  if (!total) return none;
  const pct = (done / total) * 100;
  const finished = done === total;
  return (
    <div className="w-28" title={`${finished ? "" : `${current} · `}${done} of ${total} ${from === "tasks" ? "tasks" : "phases"} done`}>
      <div className="flex items-baseline justify-between gap-2 text-[0.78125rem]">
        <span className={cn("truncate", finished ? "text-ink-faint" : "text-ink")}>{finished ? "All done" : current}</span>
        <span className="shrink-0 tabular-nums text-[0.71875rem] text-ink-faint">{done}/{total}</span>
      </div>
      <div className="mt-1 flex h-1.5 gap-0.5">
        {total <= 12
          ? Array.from({ length: total }, (_, i) => (
              <span key={i} className={cn("h-full flex-1 rounded-full", i < done ? "bg-ok" : i === done ? "bg-ok/35" : "bg-bg-alt")} />
            ))
          : <span className="h-full flex-1 overflow-hidden rounded-full bg-bg-alt"><span className="block h-full rounded-full bg-ok" style={{ width: `${pct}%` }} /></span>}
      </div>
    </div>
  );
}

/* One budget line: spent against budget, as an amount, a % and a bar. */
function BudgetLine({ label, spent, budget, title }: { label: string; spent: number; budget: number; title: string }) {
  const pct = Math.min(100, (spent / budget) * 100);
  const over = spent > budget + 0.5;
  return (
    <div title={title}>
      <div className="flex items-baseline justify-between gap-2 text-[0.71875rem] tabular-nums">
        <span className="truncate text-ink-faint">{label}</span>
        <span className={cn("shrink-0", over ? "font-medium text-bad" : "text-ink-soft")}>{Math.round((spent / budget) * 100)}%</span>
      </div>
      <div className="mt-0.5 h-1.5 overflow-hidden rounded-full bg-bg-alt">
        <div className={cn("h-full rounded-full", over ? "bg-bad" : pct >= 80 ? "bg-warn" : "bg-ok")} style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

/* What the work done so far is worth against the budget: the current phase (time logged
   to it, against its fee) and the whole project (all time + expenses, against the budget). */
function HealthBar({ p }: { p: ProjectRow }) {
  const { accrued, budget, timeValue, expenseCost, minutes, phase } = p.rollup;
  const detail = `${money(timeValue)} of time (${hours(minutes)} h)${expenseCost ? ` + ${money(expenseCost)} expenses` : ""}`;
  const phaseLine = phase?.budget
    ? <BudgetLine label="Phase" spent={phase.accrued} budget={phase.budget} title={`${phase.label}: ${money(phase.accrued)} logged of its ${money(phase.budget)} fee`} />
    : null;
  if (!budget && !phaseLine) return <span className="text-[0.78125rem] text-ink-faint" title={detail}>{accrued ? `${money(accrued)} accrued` : "No budget"}</span>;
  return (
    <div className="min-w-28 space-y-1.5">
      {phaseLine}
      {budget
        ? <BudgetLine label={phaseLine ? "Overall" : money(accrued)} spent={accrued} budget={budget} title={`${detail}, against a ${money(budget)} budget`} />
        : <div className="text-[0.71875rem] text-ink-faint">No overall budget</div>}
    </div>
  );
}

const amount = (v: number | null, cls = "") => v == null ? none : <span className={cn("whitespace-nowrap tabular-nums", cls)}>{money(v)}</span>;

const columns: ColumnDef<Row, unknown>[] = [
  {
    id: "number", header: "No.", accessorFn: (p) => p.number ?? "", meta: { className: "w-16" },
    cell: ({ getValue }) => <span className="tabular-nums text-ink-faint">{(getValue() as string) || "—"}</span>,
    footer: "Total",
  },
  { id: "title", header: "Project", accessorFn: (p) => p.title, meta: { className: "min-w-36" }, cell: ({ getValue }) => <span className="font-medium">{getValue() as string}</span>,
    footer: ({ table }) => { return <span className="text-ink-soft">{counted(table.getCoreRowModel().rows.map((r) => r.original))}</span>; } },
  { id: "client", header: "Client", accessorFn: (p) => p.client?.name ?? "", cell: ({ getValue }) => (getValue() ? <span className="text-[0.8125rem] text-ink-soft">{getValue() as string}</span> : none) },
  { id: "scope", header: "Type", accessorFn: (p) => p.scope ?? "", meta: { className: "w-14" }, cell: ({ getValue }) => <ProjectTypeLabel iconOnly value={getValue() as string} /> },
  { id: "status", header: "Status", accessorFn: (p) => STATUS_ORDER.indexOf(p.status), meta: { className: "w-28" },
    cell: ({ row: { original: p } }) => <StatusBadge proposal={!!p.proposal} status={p.status} /> },
  {
    id: "phase", header: "Current phase", accessorFn: (p) => p.rollup.progress.total ? p.rollup.progress.done / p.rollup.progress.total : -1, meta: { className: "w-36" },
    cell: ({ row: { original: p } }) => <PhaseBar p={p} />,
    footer: ({ table }) => {
      const rows = all(table).filter((p) => p.rollup.progress.total);
      if (!rows.length) return null;
      const avg = rows.reduce((s, p) => s + p.rollup.progress.done / p.rollup.progress.total, 0) / rows.length;
      return <span className="whitespace-nowrap text-ink-soft" title={`Average across ${rows.length} project${rows.length === 1 ? "" : "s"} with phases or tasks`}>Avg {Math.round(avg * 100)}% done</span>;
    },
  },
  {
    id: "due", header: "Projected completion", accessorFn: (p) => p.due_date ?? "", meta: { className: "w-28 whitespace-normal" },
    cell: ({ row: { original: p } }) => {
      if (!p.due_date) return none;
      const late = OPEN.has(p.status) && p.due_date < localISO();
      return <span className={cn("whitespace-nowrap text-[0.8125rem]", late ? "text-bad" : "text-ink-soft")} title={late ? "Past the projected completion" : undefined}>{date(p.due_date)}</span>;
    },
  },
  {
    id: "health", header: "Budget health", accessorFn: (p) => p.rollup.budget ? p.rollup.accrued / p.rollup.budget : -1, meta: { className: "w-36" },
    cell: ({ row: { original: p } }) => p.proposal ? none : <HealthBar p={p} />,
    footer: ({ table }) => {
      const rows = all(table).filter((p) => p.rollup.budget);
      const accrued = rows.reduce((s, p) => s + p.rollup.accrued, 0), budget = rows.reduce((s, p) => s + (p.rollup.budget ?? 0), 0);
      if (!budget) return null;
      const pct = Math.round((accrued / budget) * 100);
      return <span className={cn("whitespace-nowrap tabular-nums", pct > 100 ? "text-bad" : "text-ink-soft")} title={`${money(accrued)} accrued of ${money(budget)} budgeted`}>{money(accrued)} · {pct}%</span>;
    },
  },
  {
    id: "budget", header: "Budget", accessorFn: (p) => p.proposal ? Number(p.proposal.subtotal) || 0 : p.rollup.budget ?? -1, meta: { align: "right", className: "w-24" },
    cell: ({ row: { original: p } }) => p.proposal ? <span title="The fee proposed, not in the total">{amount(Number(p.proposal.subtotal) || null, "text-ink-faint")}</span> : amount(p.rollup.budget),
    footer: ({ table }) => sumOf(table, (p) => p.rollup.budget),
  },
  {
    id: "invoiced", header: "Invoiced", accessorFn: (p) => p.rollup.billed, meta: { align: "right", className: "w-24" },
    cell: ({ row: { original: p } }) => p.rollup.billed ? <span title={`${money(p.rollup.paid)} paid`}>{amount(p.rollup.billed)}</span> : none,
    footer: ({ table }) => sumOf(table, (p) => p.rollup.billed),
  },
  {
    id: "variance", header: "Variance", accessorFn: (p) => p.rollup.budget == null ? null : p.rollup.budget - p.rollup.billed, meta: { align: "right", className: "w-24" },
    cell: ({ row: { original: p } }) => {
      if (p.rollup.budget == null) return none;
      const v = p.rollup.budget - p.rollup.billed;
      return <span title={v < -0.5 ? "Invoiced over budget" : "Budget not yet invoiced"}>{amount(v, v < -0.5 ? "text-bad" : "text-ink-soft")}</span>;
    },
    footer: ({ table }) => sumOf(table, (p) => p.rollup.budget == null ? null : p.rollup.budget - p.rollup.billed),
  },
  {
    id: "owing", header: "Amount owing", accessorFn: (p) => p.rollup.owing.amount, meta: { align: "right", className: "w-28" },
    cell: ({ row: { original: p } }) => {
      const { amount: owed, count, due } = p.rollup.owing;
      if (owed < 0.5) return none;
      return <span title={`${count} unpaid invoice${count === 1 ? "" : "s"}`}>{amount(owed, due && daysTo(due) < 0 ? "text-bad" : "")}</span>;
    },
    footer: ({ table }) => sumOf(table, (p) => p.rollup.owing.amount),
  },
  {
    id: "invoiceDue", header: "Invoice due", accessorFn: (p) => p.rollup.owing.due ?? "9999", meta: { align: "right", className: "w-32" },
    cell: ({ row: { original: p } }) => <NextDue p={p} />,
    footer: ({ table }) => {
      const rows = all(table).filter((p) => p.rollup.owing.due && daysTo(p.rollup.owing.due) < 0);
      if (!rows.length) return null;
      return <span className="whitespace-nowrap text-bad" title="Overdue first invoices">{money(rows.reduce((s, p) => s + p.rollup.owing.next, 0))} overdue</span>;
    },
  },
];

/* ---------- totals ---------- */
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;
const counted = (rows: Row[]) => {
  const proposals = rows.filter((p) => p.proposal).length;
  return [plural(rows.length - proposals, "project"), ...(proposals ? [plural(proposals, "proposal")] : [])].join(", ");
};
type T = Table<Row>;
// projects only: a proposed fee isn't work under way
const all = (t: T) => t.getCoreRowModel().rows.map((r) => r.original).filter((p) => !p.proposal);
const sumOf = (t: T, f: (p: ProjectRow) => number | null) => {
  const v = all(t).reduce((s, p) => s + (f(p) ?? 0), 0);
  return <span className="whitespace-nowrap tabular-nums">{money(v)}</span>;
};

const DAY = 86_400_000;
const SOON = 7;
const daysTo = (iso: string) => Math.round((new Date(iso + "T00:00:00").getTime() - new Date(localISO() + "T00:00:00").getTime()) / DAY);

/* The invoice that falls due first: its amount, and how it stands against its payment terms. */
function NextDue({ p }: { p: ProjectRow }) {
  const { next, due } = p.rollup.owing;
  if (!due || next < 0.5) return none;
  const days = daysTo(due);
  const [label, tone] = days < 0 ? [`${-days} day${days === -1 ? "" : "s"} overdue`, "text-bad font-medium"]
    : days === 0 ? ["Due today", "text-warn font-medium"]
    : days <= SOON ? [`Due in ${days} day${days === 1 ? "" : "s"}`, "text-warn"]
    : [`Due ${date(due)}`, "text-ink-faint"];
  return (
    <div title={`Due ${date(due)}`}>
      <div className={cn("tabular-nums", days < 0 && "text-bad")}>{money(next)}</div>
      <div className={cn("flex items-center justify-end gap-1 whitespace-nowrap text-[0.71875rem]", tone)}>
        {days <= SOON && <span className={cn("size-1.5 rounded-full", days < 0 ? "bg-bad" : "bg-warn")} />}{label}
      </div>
    </div>
  );
}

export function ProjectsList() {
  const navigate = useNavigate();
  const [f, setF] = React.useState({ search: "", status: "", scope: "" });
  const [search, setSearch] = React.useState("");
  React.useEffect(() => { const t = setTimeout(() => setF((x) => ({ ...x, search })), 220); return () => clearTimeout(t); }, [search]);
  const [creating, setCreating] = React.useState(false);
  const projects = useQuery({ ...projectsQuery(f), placeholderData: (p) => p });
  const proposals = useQuery(proposalsQuery(""));
  const isLoading = projects.isLoading || proposals.isLoading, error = projects.error ?? proposals.error;
  // newest number first, proposals among the projects
  const rows = React.useMemo(() => [...proposalRows(proposals.data ?? [], f), ...(projects.data ?? []) as Row[]]
    .sort((a, b) => (b.number ?? "").localeCompare(a.number ?? "")), [proposals.data, projects.data, f]);

  const unbilled = rows.reduce((s, p) => s + p.rollup.unbilledValue, 0);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl">Projects</h1>
          <p className="mt-1 text-sm text-ink-soft">
            {isLoading ? "Loading…" : counted(rows)}
            {unbilled > 0 && <> · <span className="text-warn">{money(unbilled)} of time not yet invoiced</span></>}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" asChild><Link to="/proposals/templates"><LayoutTemplate />Templates</Link></Button>
          <Button variant="outline" asChild><Link to="/proposals/import"><FileUp />Import PDF</Link></Button>
          <Button variant="outline" asChild><Link to="/proposals/from-drive"><HardDrive />From Drive</Link></Button>
          <Button onClick={() => setCreating(true)}><Plus />New proposal</Button>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative w-full max-w-xs">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-faint" />
          <Input className="pl-9" placeholder="Search title or number" value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
        <Select className="w-44" value={f.status} onChange={(e) => setF((x) => ({ ...x, status: e.target.value }))}>
          <option value="open">Open (not complete)</option>
          <option value="">All statuses</option>
          <optgroup label="Proposals">{PROPOSAL_STATUSES.map((s) => <option key={s} value={s}>{PROPOSAL_LABELS[s]}</option>)}</optgroup>
          <optgroup label="Projects">{PROJECT_STATUSES.map((s) => <option key={s} value={s}>{STATUS[s].label}</option>)}</optgroup>
        </Select>
        <ProjectTypeSelect className="w-44" all="All project types" value={f.scope} onChange={(v) => setF((x) => ({ ...x, scope: v }))} />
      </div>

      {error ? <EmptyState title="Couldn't load projects">{(error as Error).message}</EmptyState>
        : isLoading ? <div className="h-64 animate-pulse rounded-lg border border-border bg-card" />
        : <DataTable name="projects" dense data={rows} columns={columns}
            onRowClick={(p) => navigate({ to: p.proposal ? "/proposals/$id" : "/projects/$id", params: { id: p.id } })}
            empty={<EmptyState title="No projects here">Every project starts as a proposal. <button className="text-accent underline" onClick={() => setCreating(true)}>Write one</button> or <Link to="/proposals/import" className="text-accent underline">import a PDF</Link>.</EmptyState>} />}

      <NewProposalDialog open={creating} onOpenChange={setCreating} />
    </div>
  );
}
