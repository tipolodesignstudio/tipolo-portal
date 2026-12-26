// Dashboard: where the studio stands. Money owed and waiting to be billed, the proposal
// pipeline (draft and sent) kept apart from approved and active work, this week's hours, the fiscal year's income against expenses, and how each active
// project is doing against its budget.
import { CHART } from "@/lib/chart";
import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Bar, BarChart, BarStack, CartesianGrid, DefaultLegendContent, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { AlertTriangle, ArrowRight } from "lucide-react";
import { useAuth } from "@/lib/auth";
import { cn, rem } from "@/lib/utils";
import { hours, localISO, money } from "@/lib/format";
import { fiscalYear } from "@/lib/fiscal";
import { Card, CardTitle } from "@/components/ui/card";
import { StatusBadge } from "@/components/ui/badge";
import { projectsQuery } from "@/lib/data/projects";
import { effectiveStatus, invoicesQuery } from "@/lib/data/invoices";
import { proposalsQuery } from "@/lib/data/proposals";
import { pipelineProjectsQuery } from "@/lib/data/pipeline";
import { groupOf, openTasksQuery, type Task } from "@/lib/data/tasks";
import { QuickAdd, TaskDialog, TaskRow } from "@/components/tasks/TaskList";
import { expensesQuery, incomeQuery, labourCost, labourQuery, ownersQuery } from "@/lib/data/books";
import { capitalIds, ffeQuery } from "@/lib/data/ffe";
import { weekStartOf, weekQuery } from "@/lib/data/time";
import { BudgetBar } from "@/pages/projects/ProjectsList";

const MONTH = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const NO_FILTER = { projectId: "", categoryId: "", billable: "", billed: "" } as const;

const RECEIVABLE = "Accounts receivable";
const GHOST = { fill: CHART.income, fillOpacity: 0.16, stroke: CHART.income, strokeOpacity: 0.55, strokeDasharray: "3 3" } as const;
const GhostDot = () => <circle cx={16} cy={16} r={14} {...GHOST} strokeWidth={3} strokeDasharray="6 5" />;

function Stat({ label, value, sub, to, tone, colour }: { label: string; value: React.ReactNode; sub?: React.ReactNode; to?: string; tone?: "bad" | "warn"; colour?: string }) {
  const body = (
    <Card className={cn("h-full py-4 transition-shadow", to && "group-hover:shadow-md", colour && "border-l-4")} style={colour ? { borderLeftColor: colour } : undefined}>
      <div className="text-[0.75rem] font-medium text-ink-faint">{label}</div>
      <div className={cn("mt-1 font-heading text-2xl tabular-nums", tone === "bad" && "text-bad", tone === "warn" && "text-warn")} style={colour && !tone ? { color: colour } : undefined}>{value}</div>
      {sub && <div className="mt-0.5 text-[0.78125rem] text-ink-soft">{sub}</div>}
    </Card>
  );
  return to ? <Link to={to} className="group block">{body}</Link> : body;
}

export function Home() {
  const { session } = useAuth();
  const [now] = React.useState(() => new Date());
  const today = localISO(now);
  const fy = fiscalYear(now);
  const weekStart = localISO(weekStartOf(now));

  const projects = useQuery(projectsQuery({ search: "", status: "open" }));
  const invoices = useQuery(invoicesQuery(""));
  const proposals = useQuery(proposalsQuery(""));
  const allProjects = useQuery(pipelineProjectsQuery);
  const tasks = useQuery(openTasksQuery);
  const [task, setTask] = React.useState<Task | null>(null);
  const income = useQuery(incomeQuery);
  const expenses = useQuery(expensesQuery({ ...NO_FILTER }));
  const ffe = useQuery(ffeQuery);
  const labour = useQuery(labourQuery);
  const owners = useQuery(ownersQuery);
  const week = useQuery(weekQuery(weekStart, { projectId: "", billable: "", billed: "", mine: false }, session?.user.id));

  const inv = invoices.data ?? [];
  const sent = inv.filter((i) => i.status === "sent");
  const overdue = sent.filter((i) => effectiveStatus(i) === "overdue");
  const sum = <T,>(l: T[], f: (x: T) => unknown) => l.reduce((s, x) => s + (Number(f(x)) || 0), 0);
  const unbilled = sum(projects.data ?? [], (p) => p.rollup.unbilledValue);
  const open = (proposals.data ?? []).filter((p) => p.status === "draft" || p.status === "sent")
    .sort((a, b) => (a.status === b.status ? (b.updated_at ?? "").localeCompare(a.updated_at ?? "") : a.status === "sent" ? -1 : 1));
  // approved: accepted but not yet a project, plus the projects under way
  const approved = (proposals.data ?? []).filter((p) => p.status === "accepted" && !p.converted_project_id);
  const quoted = new Map((proposals.data ?? []).filter((p) => p.converted_project_id).map((p) => [p.converted_project_id!, Number(p.subtotal) || 0]));
  const decided = (proposals.data ?? []).filter((p) => p.status === "accepted" || p.status === "declined");
  const won = decided.filter((p) => p.status === "accepted").length;
  const inc = (income.data ?? []).filter((i) => fy.has(i.income_date));
  // FF&E is written off through CCA (Income & Expenses → FF&E), so it isn't counted here
  const capital = capitalIds(ffe.data ?? []);
  const exp = (ffe.data ? expenses.data ?? [] : []).filter((e) => fy.has(e.expense_date) && !capital.has(e.id));
  const weekMin = sum(week.data ?? [], (e) => e.minutes);
  const weekBillable = sum((week.data ?? []).filter((e) => e.billable), (e) => e.minutes);
  const incomeYear = sum(inc, (i) => i.amount);
  // staff only: the owner's hours aren't a cost here
  const lab = (owners.data ? labour.data ?? [] : []).filter((e) => fy.has(e.entry_date) && !owners.data!.includes(e.created_by ?? ""));
  const labourYear = labourCost(lab);
  const expenseYear = sum(exp, (e) => e.amount) + labourYear;

  // unpaid invoices sit in the month they were issued; ones from an earlier fiscal
  // year are carried into September, so the ghosted bars always add up to "Owed to the studio"
  const owedMonth = (i: (typeof sent)[number]) => {
    const month = (i.issue_date ?? i.sent_date ?? today).slice(0, 7);
    return month < fy.months[0] ? fy.months[0] : month > today.slice(0, 7) ? today.slice(0, 7) : month;
  };
  const monthly = fy.months.filter((key) => key <= today.slice(0, 7)).map((key) => {
    return { month: MONTH[Number(key.slice(5)) - 1], [RECEIVABLE]: sum(sent.filter((i) => owedMonth(i) === key), (i) => i.total) || undefined, Income: sum(inc.filter((i) => i.income_date.startsWith(key)), (i) => i.amount), Expenses: sum(exp.filter((e) => e.expense_date.startsWith(key)), (e) => e.amount), "Staff labour": labourCost(lab.filter((e) => e.entry_date.startsWith(key))) };
  });

  const active = (projects.data ?? []).filter((p) => p.status === "active" || p.status === "lead" || p.status === "on_hold")
    .sort((a, b) => (b.updated_at ?? "").localeCompare(a.updated_at ?? ""));
  // pending: sent and waiting on the client
  const pending = open.filter((p) => p.status === "sent");
  const drafts = open.length - pending.length;
  // approved: won work this fiscal year — accepted proposals not yet a project, projects under way,
  // and projects completed in it (a completed project is still approved work)
  const work = (allProjects.data ?? []).filter((p) => p.status !== "cancelled" && (p.status !== "complete" || fy.has(p.closed_at ?? p.updated_at)));
  const doneThisYear = work.filter((p) => p.status === "complete").length;
  const approvedValue = sum(approved, (p) => p.subtotal) + sum(work, (p) => p.budget ?? quoted.get(p.id) ?? 0);

  // mine (or no one's), due within the week or overdue
  const myTasks = (tasks.data ?? []).filter((t) => (!t.assigned_to || t.assigned_to === session?.user.id) && ["Overdue", "Today", "This week"].includes(groupOf(t.due_date, today)));
  const handle = session?.user.email?.split("@")[0] ?? "";
  const first = handle ? handle[0].toUpperCase() + handle.slice(1) : "";
  const err = [projects, invoices, proposals, allProjects, income, expenses, ffe, labour, owners].find((q) => q.error)?.error as Error | undefined;
  const shortDate = (iso: string) => new Date(iso + "T00:00:00").toLocaleDateString("en-CA", { month: "short", day: "numeric" });

  return (
    <div className="space-y-6">
      <header>
        <div className="text-sm text-ink-faint">{now.toLocaleDateString("en-CA", { weekday: "long", month: "long", day: "numeric" })}</div>
        <h1 className="mt-1 text-2xl">Good to see you{first ? `, ${first}` : ""}</h1>
      </header>

      {err && <div className="rounded-md bg-bad-bg px-4 py-3 text-sm text-bad">Couldn't load everything: {err.message}</div>}

      {overdue.length > 0 && (
        <Link to="/invoices" className="flex items-center gap-2 rounded-md bg-bad-bg px-4 py-3 text-sm text-bad hover:underline">
          <AlertTriangle className="size-4" />
          {overdue.length} invoice{overdue.length === 1 ? " is" : "s are"} overdue — {money(sum(overdue, (i) => i.total))} past due.
          <ArrowRight className="ml-auto size-4" />
        </Link>
      )}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
        <Stat label="Owed to the studio" value={money(sum(sent, (i) => i.total))} sub={`${sent.length} invoice${sent.length === 1 ? "" : "s"} sent, unpaid`} to="/invoices" tone={overdue.length ? "bad" : undefined} />
        <Stat label="Not yet invoiced" value={money(unbilled)} sub="billable time on open projects" to="/projects" tone={unbilled > 0 ? "warn" : undefined} />
        <Stat label="Proposal pipeline" value={money(sum(pending, (p) => p.subtotal))} sub={`${pending.length} pending${drafts ? ` · ${drafts} draft${drafts === 1 ? "" : "s"}` : ""}${decided.length ? ` · ${Math.round((won / decided.length) * 100)}% won` : ""}`} to="/pipeline" />
        <Stat label={`Approved ${fy.label}`} value={money(approvedValue)} sub={[`${work.length - doneThisYear} active`, doneThisYear && `${doneThisYear} completed`, approved.length && `${approved.length} not started`].filter(Boolean).join(" · ")} to="/projects" />
        <Stat label="Hours this week" value={hours(weekMin)} sub={weekMin ? `${Math.round((weekBillable / weekMin) * 100)}% billable` : "nothing logged yet"} to="/timesheets" />
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_17.5rem]">
        <Card>
          <div className="flex items-baseline justify-between">
            <CardTitle>Income and expenses, {fy.span}</CardTitle>
            <Link to="/expenses" className="text-[0.78125rem] text-accent hover:underline">Income &amp; Expenses</Link>
          </div>
          <div className="mt-3 h-60">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={monthly} margin={{ top: 4, right: 4, left: 0, bottom: 0 }}>
                <CartesianGrid vertical={false} stroke={CHART.grid} />
                <XAxis dataKey="month" tickLine={false} axisLine={false} tick={{ fill: "#8B8B93", fontSize: rem(12) }} />
                <YAxis tickLine={false} axisLine={false} width={68} tick={{ fill: "#8B8B93", fontSize: rem(12) }} tickFormatter={(v) => `$${Number(v).toLocaleString()}`} />
                <Tooltip formatter={(v) => money(Number(v))} cursor={{ fill: "rgba(0,0,0,0.04)" }} contentStyle={{ borderRadius: 8, border: "1px solid #E6E6E3", fontSize: rem(13) }} />
                <Legend iconType="circle" itemSorter={null} wrapperStyle={{ fontSize: rem(12) }} content={(p) => (
                  <DefaultLegendContent {...p} payload={p.payload?.map((e) => (e.value === RECEIVABLE ? { ...e, legendIcon: <GhostDot /> } : e))} />
                )} />
                <BarStack stackId="in" radius={[3, 3, 0, 0]}>
                  <Bar dataKey="Income" fill={CHART.income} isAnimationActive={false} />
                  <Bar dataKey={RECEIVABLE} {...GHOST} isAnimationActive={false} />
                </BarStack>
                <Bar dataKey="Expenses" stackId="out" fill={CHART.expenses} isAnimationActive={false} />
                <Bar dataKey="Staff labour" stackId="out" fill={CHART.labour} radius={[3, 3, 0, 0]} isAnimationActive={false} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>
        <div className="grid gap-4">
          <Stat label={`Income ${fy.label}`} value={money(incomeYear)} to="/expenses" colour={CHART.income} />
          <Stat label={`Expenses ${fy.label}`} value={money(expenseYear)} sub={labourYear ? `incl. ${money(labourYear)} staff labour` : undefined} to="/expenses" colour={CHART.expenses} />
          <Stat label="Net" value={money(incomeYear - expenseYear)} sub="income − expenses" colour={incomeYear < expenseYear ? "#B42318" : CHART.income} />
        </div>
      </div>

      <div className="grid items-start gap-6 xl:grid-cols-2 [&>*]:min-w-0">
      <Card className="p-0">
        <div className="flex items-baseline justify-between px-5 pt-5">
          <CardTitle>My tasks</CardTitle>
          <Link to="/tasks" className="text-[0.78125rem] text-accent hover:underline">All tasks</Link>
        </div>
        <QuickAdd className="px-5 pb-3 pt-3" />
        {myTasks.length ? (
          <ul className="divide-y divide-border/70 border-t border-border/70 [&>li]:px-5">
            {myTasks.slice(0, 8).map((t) => <TaskRow key={t.id} task={t} onOpen={setTask} />)}
          </ul>
        ) : <p className="border-t border-border/70 px-5 py-3 text-sm text-ink-faint">Nothing due this week.</p>}
        {myTasks.length > 8 && <Link to="/tasks" className="block border-t border-border/70 px-5 py-2.5 text-[0.78125rem] text-ink-faint hover:text-ink">{myTasks.length - 8} more</Link>}
      </Card>

      <Card className="p-0">
        <div className="flex items-baseline justify-between px-5 pt-5">
          <CardTitle>Proposal pipeline</CardTitle>
          <Link to="/pipeline" className="text-[0.78125rem] text-accent hover:underline">Pipeline</Link>
        </div>
        {open.length ? (
          <ul className="mt-3 divide-y divide-border/70 border-t border-border/70">
            {open.map((p) => (
              <li key={p.id}>
                <Link to="/proposals/$id" params={{ id: p.id }} className="grid grid-cols-[3.5rem_1fr_auto] items-center gap-4 px-5 py-3 text-sm hover:bg-bg/60 sm:grid-cols-[3.5rem_1fr_6.875rem_5.625rem]">
                  <span className="tabular-nums text-ink-faint">{p.number}</span>
                  <span className="min-w-0">
                    <span className="block truncate font-medium">{p.title}</span>
                    <span className={cn("block truncate text-[0.75rem]", p.status === "sent" && p.valid_until && p.valid_until < today ? "text-bad" : "text-ink-faint")}>
                      {p.client?.name}{p.status === "sent" && p.valid_until ? ` · valid to ${shortDate(p.valid_until)}` : ""}{p.status === "sent" && p.valid_until && p.valid_until < today ? " (lapsed)" : ""}
                    </span>
                  </span>
                  <span className="hidden text-right tabular-nums text-ink-soft sm:block">{p.subtotal ? money(p.subtotal) : "—"}</span>
                  <span className="justify-self-end"><StatusBadge proposal status={p.status} /></span>
                </Link>
              </li>
            ))}
          </ul>
        ) : <p className="px-5 pb-5 pt-2 text-sm text-ink-faint">No proposals out.</p>}
      </Card>
      </div>
      {task && <TaskDialog task={task} onClose={() => setTask(null)} />}

      <Card className="p-0">
        <div className="flex items-baseline justify-between px-5 pt-5">
          <CardTitle>Approved &amp; active projects</CardTitle>
          <Link to="/projects" className="text-[0.78125rem] text-accent hover:underline">All projects</Link>
        </div>
        {active.length || approved.length ? (
          <ul className="mt-3 divide-y divide-border/70 border-t border-border/70">
            {approved.map((p) => (
              <li key={p.id}>
                <Link to="/proposals/$id" params={{ id: p.id }} className="grid grid-cols-[3.5rem_1fr_auto] items-center gap-4 px-5 py-3 text-sm hover:bg-bg/60 sm:grid-cols-[3.5rem_1fr_13.75rem_4.375rem_5.625rem]">
                  <span className="tabular-nums text-ink-faint">{p.number}</span>
                  <span className="min-w-0">
                    <span className="block truncate font-medium">{p.title}</span>
                    <span className="block truncate text-[0.75rem] text-ink-faint">{p.client?.name} · approved, not a project yet</span>
                  </span>
                  <span className="hidden text-right tabular-nums text-ink-soft sm:block">{p.subtotal ? money(p.subtotal) : ""}</span>
                  <span className="hidden sm:block" />
                  <span className="justify-self-end"><StatusBadge proposal status={p.status} /></span>
                </Link>
              </li>
            ))}
            {active.map((p) => (
              <li key={p.id}>
                <Link to="/projects/$id" params={{ id: p.id }} className="grid grid-cols-[3.5rem_1fr_auto] items-center gap-4 px-5 py-3 text-sm hover:bg-bg/60 sm:grid-cols-[3.5rem_1fr_13.75rem_4.375rem_5.625rem]">
                  <span className="tabular-nums text-ink-faint">{p.number}</span>
                  <span className="min-w-0">
                    <span className="block truncate font-medium">{p.title}</span>
                    <span className={cn("block truncate text-[0.75rem]", p.due_date && p.due_date < today ? "text-bad" : "text-ink-faint")}>
                      {p.client?.name}{p.due_date ? ` · due ${shortDate(p.due_date)}` : ""}{p.due_date && p.due_date < today ? " (past)" : ""}
                    </span>
                  </span>
                  <BudgetBar className="hidden sm:block" billed={p.rollup.billed} budget={p.rollup.budget} />
                  <span className="hidden text-right tabular-nums text-ink-soft sm:block">{hours(p.rollup.minutes)} h</span>
                  <span className="justify-self-end"><StatusBadge status={p.status} /></span>
                </Link>
              </li>
            ))}
          </ul>
        ) : <p className="px-5 pb-5 pt-2 text-sm text-ink-faint">No approved or active projects.</p>}
      </Card>
    </div>
  );
}
