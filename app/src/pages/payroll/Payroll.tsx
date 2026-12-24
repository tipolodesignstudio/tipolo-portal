// Payroll, for admins: pay the approved hours of each pay period, and what follows from it —
// wage statements, the month's CRA remittance and the year's T4 figures.
import * as React from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { ColumnDef } from "@tanstack/react-table";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field, Select } from "@/components/ui/fields";
import { Dialog } from "@/components/ui/dialog";
import { DataTable, EmptyState } from "@/components/ui/data-table";
import { useConfirm } from "@/components/ui/confirm";
import { date, localISO, money } from "@/lib/format";
import {
  addDays, calculatePay, deductionsOf, employerOf, nextPeriod, periodOf, periodsBetween, remittanceDue, remittanceOf, round2, taxOf, type Period,
} from "@/lib/payroll";
import {
  deleteRemittance, employeesQuery, payItemsQuery, payrollKeys, ratesOn, ratesQuery, recordPayRun, remittancesQuery, runsQuery, saveRemittance, timesheetsQuery, undoPayRun,
  usePayrollRole, yearToDate, type Employee, type PayItem, type PayRun, type RateYear, type Remittance, type RunItem, type Timesheet,
} from "@/lib/data/payroll";
import { Loading, Notice, Stat, Tabs, hoursLabel, monthLabel, periodLabel, runPeriod } from "./ui";
import { RatesTab } from "./Rates";
import { StatementDialog } from "./Statements";

type Data = { employees: Employee[]; sheets: Timesheet[]; runs: PayRun[]; items: PayItem[]; rates: RateYear[]; remittances: Remittance[] };
type Tab = "pay" | "remit" | "t4" | "rates";
const sum = <T,>(rows: T[], fn: (r: T) => number) => round2(rows.reduce((s, r) => s + Number(fn(r)), 0));
const right = { align: "right" as const };

export function Payroll() {
  const { admin, isLoading, error } = usePayrollRole();
  if (error) return <EmptyState title="Couldn't load payroll">{(error as Error).message}</EmptyState>;
  if (isLoading) return <Loading />;
  return admin ? <PayrollPage /> : <EmptyState title="Payroll is for admins">Your own hours and wage statements are under Employees.</EmptyState>;
}

function PayrollPage() {
  const [tab, setTab] = React.useState<Tab>("pay");
  const q = [useQuery(employeesQuery), useQuery(timesheetsQuery), useQuery(runsQuery), useQuery(payItemsQuery), useQuery(ratesQuery), useQuery(remittancesQuery)] as const;
  const failed = q.find((x) => x.error)?.error;
  const [employees, sheets, runs, items, rates, remittances] = q;
  const data = employees.data && sheets.data && runs.data && items.data && rates.data && remittances.data
    ? { employees: employees.data, sheets: sheets.data, runs: runs.data, items: items.data, rates: rates.data, remittances: remittances.data } : null;
  return (
    <div className="space-y-5">
      <div><h1 className="text-2xl">Payroll</h1><p className="mt-1 text-sm text-ink-soft">Paid on the 15th and the last day of each month. The portal works out and records the pay; you send the money yourself.</p></div>
      <Tabs value={tab} onChange={setTab} options={[["pay", "Pay runs"], ["remit", "CRA remittances"], ["t4", "T4 totals"], ["rates", "Rates"]]} />
      {failed ? <EmptyState title="Couldn't load payroll">{(failed as Error).message}</EmptyState>
        : !data ? <Loading />
        : tab === "pay" ? <PayRuns data={data} /> : tab === "remit" ? <Remittances data={data} /> : tab === "t4" ? <T4 data={data} /> : <RatesTab rates={data.rates} />}
    </div>
  );
}

/* ---------------- pay runs ---------------- */

function PayRuns({ data }: { data: Data }) {
  const [open, setOpen] = React.useState<PayRun | null>(null);
  const columns: ColumnDef<PayRun, unknown>[] = [
    { id: "paid", header: "Payday", accessorFn: (r) => r.pay_date, cell: ({ getValue }) => date(getValue() as string) },
    { id: "period", header: "Pay period", meta: { drop: 5 }, accessorFn: (r) => r.period_start, cell: ({ row: { original: r } }) => <span className="text-ink-soft">{runPeriod(r)}</span> },
    ...([["hours", "Hours", (i) => i.hours, hoursLabel, 2], ["gross", "Gross", (i) => i.gross, money, 4], ["ded", "Deductions", deductionsOf, money, 3], ["net", "Net pay", (i) => i.net, money], ["er", "Employer CPP and EI", employerOf, money, 1]] as
      [string, string, (i: PayItem) => number, (n: number) => string, number?][]).map(([id, header, fn, show, drop]): ColumnDef<PayRun, unknown> => ({
        id, header, meta: { ...right, drop }, accessorFn: (r) => sum(data.items.filter((i) => i.run_id === r.id), fn), cell: ({ getValue }) => show(getValue() as number) })),
  ];
  return (
    <div className="space-y-6">
      {data.employees.length
        // a new run starts the next one afresh
        ? <NextRun key={data.runs[0]?.id ?? "first"} data={data} />
        : <EmptyState title="No employees yet">Add one under Employees, then approve their hours to pay them.</EmptyState>}
      <div className="space-y-3">
        <h2 className="text-lg">Past pay runs</h2>
        <DataTable fit name="pay-runs" dense data={data.runs} columns={columns} initialSort={[{ id: "paid", desc: true }]} onRowClick={setOpen}
          empty={<EmptyState title="No pay runs yet">Each one appears here with its wage statements.</EmptyState>} />
      </div>
      {open && <RunDialog run={open} data={data} onClose={() => setOpen(null)} />}
    </div>
  );
}

function NextRun({ data }: { data: Data }) {
  const { employees, sheets, runs, items, rates, remittances } = data;
  const qc = useQueryClient();
  const confirm = useConfirm();
  const today = localISO();
  const unpaid = sheets.filter((t) => t.status === "approved" && !t.pay_item_id);

  // every period not yet passed by a pay run, up to the current one
  const earliest = employees.map((e) => e.start_date).sort()[0];
  const from = runs[0] ? nextPeriod({ start: runs[0].period_start, end: runs[0].period_end }).start : earliest;
  const choices = periodsBetween(from, from > today ? from : today);
  const firstOwed = unpaid.map((t) => periodOf(t.work_date).start).sort()[0];
  const [start, setStart] = React.useState((choices.find((p) => p.start === firstOwed) ?? choices.at(-1)!).start);
  const period: Period = periodOf(start);
  const [payDate, setPayDate] = React.useState(period.end);
  const [extras, setExtras] = React.useState<Record<string, { amount: string; note: string }>>({});
  const [busy, setBusy] = React.useState(false);

  const inForce = ratesOn(rates, payDate);
  const waiting = sheets.filter((t) => t.status === "submitted" && t.work_date <= period.end);
  const late = unpaid.filter((t) => t.work_date < period.start);
  const latest = addDays(period.end, 8);        // BC: wages are due within 8 days of the period's end
  const lastPaid = runs.map((r) => r.pay_date).sort().at(-1);

  const lines = !inForce ? [] : employees
    .filter((e) => e.start_date <= period.end)
    .map((e) => {
      const entries = unpaid.filter((t) => t.employee_id === e.id && t.work_date <= period.end);
      const x = extras[e.id];
      const pay = calculatePay({ hours: sum(entries, (t) => t.hours), other: Number(x?.amount) || 0 }, e, yearToDate(items, e.id, payDate), inForce.rates);
      return { employee: e, entries, note: x?.note.trim() ?? "", pay };
    })
    .filter((l) => l.entries.length || !l.employee.end_date || l.employee.end_date >= period.start);
  const paying = lines.filter((l) => l.pay.gross > 0);
  const problem = !payDate || payDate < period.end || payDate > latest ? `Choose a payday from ${date(period.end)} to ${date(latest)}. BC wages are due within 8 days of the period's end.`
    : lastPaid && payDate < lastPaid ? `The last payday was ${date(lastPaid)}, so this one can't be earlier.`
    : !inForce ? `There are no ${payDate.slice(0, 4)} tax rates yet. Add them under Rates before paying anyone.`
    : remittances.some((r) => r.month === payDate.slice(0, 7)) ? `The CRA remittance for ${monthLabel(payDate.slice(0, 7))} is marked paid. Unmark it to add another payday.`
    : Object.values(extras).some((x) => Number(x.amount) < 0) ? "Other pay can't be negative."
    : paying.some((l) => l.pay.other && !l.note) ? "Say what the other pay is for. It's printed on the wage statement." : "";

  const record = async () => {
    if (!(await confirm({
      title: `Record payday, ${date(payDate)}`, confirm: "Record pay run",
      message: <>Send {paying.map((l, k) => <React.Fragment key={l.employee.id}>{k > 0 && ", "}<strong>{money(l.pay.net)}</strong> to {l.employee.full_name}</React.Fragment>)} from the business account.
        {waiting.length > 0 && ` ${hoursLabel(sum(waiting, (t) => t.hours))} still waiting for approval won't be included.`} Recording this locks the hours it pays.</>,
    }))) return;
    setBusy(true);
    try {
      await recordPayRun(period, payDate, paying.map((l): RunItem => ({
        ...l.pay, employee_id: l.employee.id, timesheet_ids: l.entries.map((t) => t.id), other_note: l.pay.other ? l.note : null, ei_insurable: l.employee.ei_insurable,
      })));
      toast.success("Pay run recorded");
      await qc.invalidateQueries({ queryKey: payrollKeys.all });
    } catch (e) {
      toast.error((e as Error).message); setBusy(false);
      qc.invalidateQueries({ queryKey: payrollKeys.all });
    }
  };

  const edit = (id: string, patch: Partial<{ amount: string; note: string }>) => setExtras((x) => ({ ...x, [id]: { ...(x[id] ?? { amount: "", note: "" }), ...patch } }));
  const columns: ColumnDef<(typeof lines)[number], unknown>[] = [
    { id: "name", header: "Employee", accessorFn: (l) => l.employee.full_name, footer: "Total" },
    { id: "hours", header: "Hours", accessorFn: (l) => l.pay.hours, meta: { ...right, drop: 7 }, footer: () => hoursLabel(sum(lines, (l) => l.pay.hours)), cell: ({ getValue }) => hoursLabel(getValue() as number) },
    { id: "regular", header: "Wages", accessorFn: (l) => l.pay.regular, meta: { ...right, drop: 1 }, footer: () => money(sum(lines, (l) => l.pay.regular)), cell: ({ getValue }) => money(getValue() as number) },
    { id: "vacation", header: "Vacation pay", accessorFn: (l) => l.pay.vacation, meta: { ...right, drop: 2 }, footer: () => money(sum(lines, (l) => l.pay.vacation)), cell: ({ getValue }) => money(getValue() as number) },
    { id: "gross", header: "Gross", accessorFn: (l) => l.pay.gross, meta: { ...right, drop: 8 }, footer: () => money(sum(lines, (l) => l.pay.gross)), cell: ({ getValue }) => money(getValue() as number) },
    { id: "fed", header: "Federal tax", accessorFn: (l) => round2(l.pay.federal_tax + l.pay.extra_tax), meta: { ...right, drop: 6 }, footer: () => money(sum(lines, (l) => l.pay.federal_tax + l.pay.extra_tax)), cell: ({ getValue }) => money(getValue() as number) },
    { id: "bc", header: "BC tax", accessorFn: (l) => l.pay.bc_tax, meta: { ...right, drop: 5 }, footer: () => money(sum(lines, (l) => l.pay.bc_tax)), cell: ({ getValue }) => money(getValue() as number) },
    { id: "cpp", header: "CPP", accessorFn: (l) => round2(l.pay.cpp + l.pay.cpp2), meta: { ...right, drop: 4 }, footer: () => money(sum(lines, (l) => l.pay.cpp + l.pay.cpp2)), cell: ({ getValue }) => money(getValue() as number) },
    { id: "ei", header: "EI", accessorFn: (l) => l.pay.ei, meta: { ...right, drop: 3 }, footer: () => money(sum(lines, (l) => l.pay.ei)), cell: ({ row: { original: l } }) => (l.employee.ei_insurable ? money(l.pay.ei) : <span className="text-ink-faint">Off</span>) },
    { id: "net", header: "Net pay", accessorFn: (l) => l.pay.net, meta: right, footer: () => money(sum(lines, (l) => l.pay.net)), cell: ({ getValue }) => <strong className="font-medium">{money(getValue() as number)}</strong> },
  ];

  return (
    <div className="space-y-4">
      <h2 className="text-lg">Next pay run</h2>
      <div className="flex flex-wrap items-end gap-4">
        <Field label="Pay period"><Select className="w-52" value={start} onChange={(e) => { setStart(e.target.value); setPayDate(periodOf(e.target.value).end); }}>
          {choices.map((p) => <option key={p.start} value={p.start}>{periodLabel(p)}</option>)}
        </Select></Field>
        <Field label="Payday"><Input type="date" className="w-44" min={period.end} max={latest} value={payDate} onChange={(e) => setPayDate(e.target.value)} /></Field>
        <Button className="ml-auto" disabled={busy || !!problem || !paying.length} onClick={record}>{busy ? "Recording…" : `Record pay run, ${money(sum(paying, (l) => l.pay.net))}`}</Button>
      </div>
      {problem && <Notice>{problem}</Notice>}
      {period.end > today && <Notice>This period runs to {date(period.end)}, so more hours may still come in.</Notice>}
      {waiting.length > 0 && <Notice>{hoursLabel(sum(waiting, (t) => t.hours))} up to {date(period.end)} are waiting for approval and aren't counted here. Approve them under Employees.</Notice>}
      {late.length > 0 && <Notice>Includes {hoursLabel(sum(late, (t) => t.hours))} worked before {date(period.start)} that weren't paid earlier.</Notice>}
      <DataTable fit name="next-pay-run" dense data={lines} columns={columns} empty={<EmptyState title="Nobody to pay for this period" />} />
      {lines.map((l) => (
        <div key={l.employee.id} className="flex flex-wrap items-center gap-2 text-[0.8125rem] text-ink-soft">
          <span>Other pay for {l.employee.full_name}, such as statutory holiday or overtime pay</span>
          <Input type="number" min="0" step="0.01" className="h-8 w-28 text-right" aria-label={`Other pay for ${l.employee.full_name}`} placeholder="0.00" value={extras[l.employee.id]?.amount ?? ""} onChange={(e) => edit(l.employee.id, { amount: e.target.value })} />
          {l.pay.other > 0 && <Input className="h-8 w-80" aria-label="What it's for" placeholder="What it's for, with hours and rate" value={extras[l.employee.id]?.note ?? ""} onChange={(e) => edit(l.employee.id, { note: e.target.value })} />}
        </div>
      ))}
      {paying.length > 0 && <p className="text-[0.8125rem] text-ink-soft">Tipolo also owes {money(sum(paying, (l) => employerOf(l.pay)))} in employer CPP and EI. With the deductions, {money(sum(paying, (l) => remittanceOf(l.pay)))} from this payday goes to the CRA by {date(remittanceDue(payDate.slice(0, 7)))}. Rates: {inForce?.source ?? "source not noted"}.</p>}
    </div>
  );
}

function RunDialog({ run, data, onClose }: { run: PayRun; data: Data; onClose: () => void }) {
  const qc = useQueryClient();
  const confirm = useConfirm();
  const [statement, setStatement] = React.useState<PayItem | null>(null);
  const items = data.items.filter((i) => i.run_id === run.id);
  const employee = (id: string) => data.employees.find((e) => e.id === id)!;
  const undo = async () => {
    if (!(await confirm({ title: "Undo pay run", confirm: "Undo pay run", danger: true, message: `Delete the ${date(run.pay_date)} pay run and its wage statements? Its hours go back to approved. Money already sent isn't affected.` }))) return;
    try { await undoPayRun(run.id); await qc.invalidateQueries({ queryKey: payrollKeys.all }); toast.success("Pay run undone"); onClose(); }
    catch (e) { toast.error((e as Error).message); }
  };
  if (statement) return <StatementDialog item={statement} items={data.items} employee={employee(statement.employee_id)} onClose={() => setStatement(null)} />;
  return (
    <Dialog open wide onOpenChange={(v) => !v && onClose()} title={`Payday, ${date(run.pay_date)}`} description={runPeriod(run)}
      footer={<>{run.id === data.runs[0]?.id && <Button variant="ghost" className="mr-auto text-bad" onClick={undo}>Undo pay run</Button>}<Button variant="ghost" onClick={onClose}>Close</Button></>}>
      <ul className="divide-y divide-border">
        {items.map((i) => (
          <li key={i.id} className="flex items-center gap-4 py-3">
            <div className="min-w-0 flex-1"><div>{employee(i.employee_id).full_name}</div>
              <div className="text-[0.8125rem] text-ink-soft">{hoursLabel(i.hours)} · gross {money(i.gross)} · deductions {money(deductionsOf(i))}</div></div>
            <strong className="font-medium tabular-nums">{money(i.net)}</strong>
            <Button size="sm" variant="outline" onClick={() => setStatement(i)}>Wage statement</Button>
          </li>
        ))}
      </ul>
    </Dialog>
  );
}

/* ---------------- CRA remittances ---------------- */

type Month = { month: string; items: PayItem[]; paid: Remittance | undefined };
function Remittances({ data }: { data: Data }) {
  const qc = useQueryClient();
  const confirm = useConfirm();
  const [paying, setPaying] = React.useState<Month | null>(null);
  const today = localISO();
  const first = data.items.map((i) => i.run.pay_date.slice(0, 7)).sort()[0];
  const months: Month[] = first ? [...new Set([...periodsBetween(`${first}-01`, today).map((p) => p.start.slice(0, 7)), ...data.items.map((i) => i.run.pay_date.slice(0, 7))])]
    .map((month) => ({ month, items: data.items.filter((i) => i.run.pay_date.startsWith(month)), paid: data.remittances.find((r) => r.month === month) })) : [];
  const unmark = async (m: Month) => {
    if (!(await confirm({ title: "Unmark as sent", confirm: "Unmark", message: `Mark ${monthLabel(m.month)} as not sent to the CRA yet? This only changes the portal's record.` }))) return;
    try { await deleteRemittance(m.month); await qc.invalidateQueries({ queryKey: payrollKeys.all }); } catch (e) { toast.error((e as Error).message); }
  };
  const col = (id: string, header: string, fn: (i: PayItem) => number, drop?: number, strong = false): ColumnDef<Month, unknown> => ({
    id, header, meta: { ...right, drop, moved: strong }, accessorFn: (m) => sum(m.items, fn), cell: ({ getValue }) => (strong ? <strong className="font-medium">{money(getValue() as number)}</strong> : money(getValue() as number)) });
  const columns: ColumnDef<Month, unknown>[] = [
    { id: "month", header: "Paydays in", accessorFn: (m) => m.month, cell: ({ row: { original: m }, table }) => <>
      {monthLabel(m.month)}{!table.getColumn("total")?.getIsVisible() && <div className="text-[0.75rem] text-ink-faint">{money(sum(m.items, remittanceOf))} owed</div>}</> },
    col("tax", "Income tax", taxOf, 5), col("cpp", "Employee CPP", (i) => i.cpp + i.cpp2, 4), col("cpper", "Employer CPP", (i) => i.cpp_employer + i.cpp2_employer, 2),
    col("ei", "Employee EI", (i) => i.ei, 3), col("eier", "Employer EI", (i) => i.ei_employer, 1), col("total", "Owed to the CRA", remittanceOf, 7, true),
    { id: "due", header: "Due", meta: { drop: 6 }, accessorFn: (m) => remittanceDue(m.month), cell: ({ getValue }) => <span className="whitespace-nowrap">{date(getValue() as string)}</span> },
    { id: "status", header: "Status", accessorFn: (m) => (m.paid ? 2 : remittanceDue(m.month) < today ? 0 : 1), cell: ({ row: { original: m } }) => {
      if (m.paid) {
        const off = round2(sum(m.items, remittanceOf) - Number(m.paid.amount));
        return <button title={m.paid.confirmation ? `Confirmation ${m.paid.confirmation}. Click to unmark.` : "Click to unmark"} onClick={() => unmark(m)}><Badge tone={off ? "amber" : "green"}>{off ? `Sent ${money(m.paid.amount)}` : `Sent ${date(m.paid.paid_date)}`}</Badge></button>;
      }
      if (m.month === today.slice(0, 7)) return <Badge>Month not over</Badge>;
      return <div className="flex flex-wrap items-center gap-2">{remittanceDue(m.month) < today ? <Badge tone="red">Overdue</Badge> : <Badge tone="amber">To send</Badge>}<Button size="sm" variant="outline" onClick={() => setPaying(m)}>Mark as sent</Button></div>;
    } },
  ];
  return (
    <div className="space-y-4">
      <p className="max-w-3xl text-sm text-ink-soft">Tax, CPP and EI from a month's paydays, plus the employer's share, are due by the 15th of the next month. A month with nothing owing still needs a nil remittance report. Send both through the CRA's My Business Account, then mark them here.</p>
      <DataTable fit name="remittances" dense data={months} columns={columns} initialSort={[{ id: "month", desc: true }]} empty={<EmptyState title="Nothing to send yet">Months show up here after the first pay run.</EmptyState>} />
      {paying && <RemitDialog month={paying} onClose={() => setPaying(null)} />}
    </div>
  );
}

function RemitDialog({ month: m, onClose }: { month: Month; onClose: () => void }) {
  const qc = useQueryClient();
  const owed = sum(m.items, remittanceOf);
  const [f, setF] = React.useState({ amount: owed.toFixed(2), paid: localISO(), confirmation: "" });
  const [error, setError] = React.useState("");
  const save = async () => {
    const amount = Number(f.amount);
    if (f.amount.trim() === "" || !(amount >= 0) || !f.paid) return setError("Enter the amount and date.");
    try { await saveRemittance({ month: m.month, amount, paid_date: f.paid, confirmation: f.confirmation.trim() || null }); await qc.invalidateQueries({ queryKey: payrollKeys.all }); toast.success("Marked as sent"); onClose(); }
    catch (e) { setError((e as Error).message); }
  };
  return (
    <Dialog open onOpenChange={(v) => !v && onClose()} title={`${monthLabel(m.month)} remittance`} description={owed ? `${money(owed)} owed to the CRA` : "Nothing owed: a nil remittance report"}
      footer={<>{error && <div className="mr-auto text-sm text-bad">{error}</div>}<Button variant="ghost" onClick={onClose}>Cancel</Button><Button onClick={save}>Mark as sent</Button></>}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Amount sent"><Input type="number" min="0" step="0.01" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} /></Field>
        <Field label="Sent on"><Input type="date" value={f.paid} onChange={(e) => setF({ ...f, paid: e.target.value })} /></Field>
        <Field label="Confirmation number" className="sm:col-span-2"><Input value={f.confirmation} onChange={(e) => setF({ ...f, confirmation: e.target.value })} /></Field>
      </div>
    </Dialog>
  );
}

/* ---------------- T4 ---------------- */

function T4({ data }: { data: Data }) {
  const years = [...new Set(data.items.map((i) => i.run.pay_date.slice(0, 4)))].sort().reverse();
  const [picked, setYear] = React.useState("");
  const year = picked || years[0];
  if (!year) return <EmptyState title="No T4 figures yet">They add up here from each pay run.</EmptyState>;
  const items = data.items.filter((i) => i.run.pay_date.startsWith(year));
  const rows = data.employees.map((employee) => ({ employee, items: items.filter((i) => i.employee_id === employee.id) })).filter((r) => r.items.length);
  type Row = (typeof rows)[number];
  // the CRA wants an unused box left blank, except 24 and 26, which show 0
  const box = (id: string, header: string, fn: (i: PayItem) => number, drop: number, zero = false): ColumnDef<Row, unknown> => ({
    id, header, meta: { ...right, drop }, accessorFn: (r) => sum(r.items, fn), footer: () => money(sum(items, fn)),
    cell: ({ getValue }) => (getValue() || zero ? money(getValue() as number) : <span className="text-ink-faint">blank</span>) });
  const columns: ColumnDef<Row, unknown>[] = [
    { id: "name", header: "Employee", accessorFn: (r) => r.employee.full_name, footer: "T4 Summary" },
    box("14", "14 Employment income", (i) => i.gross, 9), box("16", "16 CPP", (i) => i.cpp, 6), box("16a", "16A CPP2", (i) => i.cpp2, 1), box("18", "18 EI", (i) => i.ei, 5), box("22", "22 Income tax", taxOf, 7),
    box("24", "24 Insurable earnings", (i) => i.insurable, 3, true), box("26", "26 Pensionable earnings", (i) => i.pensionable, 2, true),
    { id: "28", header: "28 Exempt", meta: { drop: 4 }, accessorFn: (r) => (r.items.every((i) => !i.ei_insurable) ? "X under EI" : ""), cell: ({ getValue }) => (getValue() as string) || <span className="text-ink-faint">blank</span> },
  ];
  const owed = sum(items, remittanceOf), sent = sum(data.remittances.filter((r) => r.month.startsWith(year)), (r) => r.amount);
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-3">
        <Select className="w-28" aria-label="Year" value={year} onChange={(e) => setYear(e.target.value)}>{years.map((y) => <option key={y}>{y}</option>)}</Select>
        <span className="text-sm text-ink-soft">By payday, the way the CRA counts a year. Slips and the T4 Summary are due by the end of February {Number(year) + 1}. Box 10 is BC.</span>
      </div>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Employer CPP" value={money(sum(items, (i) => i.cpp_employer + i.cpp2_employer))} note="for the T4 Summary" />
        <Stat label="Employer EI" value={money(sum(items, (i) => i.ei_employer))} note="for the T4 Summary" />
        <Stat label="Owed to the CRA for the year" value={money(owed)} note="deductions plus the employer's share" />
        <Stat label="Sent to the CRA" value={money(sent)} note={owed === sent ? "matches what's owed" : `${money(Math.abs(owed - sent))} ${owed > sent ? "still to send" : "more than owed"}`} />
      </div>
      <DataTable fit name="t4" dense data={rows} columns={columns} />
    </div>
  );
}
