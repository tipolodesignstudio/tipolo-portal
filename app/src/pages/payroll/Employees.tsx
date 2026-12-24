// Employees. An admin approves timesheets and keeps each person's profile; an employee logs
// their own hours and reads their own wage statements.
import * as React from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { ColumnDef } from "@tanstack/react-table";
import { Check, Plus, Undo2 } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Checkbox, Field, Segmented, Select, Textarea } from "@/components/ui/fields";
import { Dialog } from "@/components/ui/dialog";
import { DataTable, EmptyState } from "@/components/ui/data-table";
import { useConfirm } from "@/components/ui/confirm";
import { useAuth } from "@/lib/auth";
import { date, localISO, money, parseDuration } from "@/lib/format";
import { periodOf } from "@/lib/payroll";
import { staffQuery } from "@/lib/data/books";
import {
  deleteTimesheet, employeesQuery, payItemsQuery, payrollKeys, reviewTimesheets, saveEmployee, saveTimesheet, timesheetsQuery, usePayrollRole,
  type Employee, type Timesheet,
} from "@/lib/data/payroll";
import { Loading, Tabs, hoursLabel, periodLabel } from "./ui";
import { MyPay } from "./Statements";

type State = "submitted" | "approved" | "returned" | "paid";
const stateOf = (t: Timesheet): State => (t.pay_item_id ? "paid" : t.status as State);
const STATES: Record<State, { label: string; tone: "amber" | "green" | "red" | "grey" }> = {
  submitted: { label: "Waiting for approval", tone: "amber" }, approved: { label: "Approved", tone: "green" },
  returned: { label: "Returned", tone: "red" }, paid: { label: "Paid", tone: "grey" },
};
const total = (rows: Timesheet[]) => rows.reduce((s, t) => s + Number(t.hours), 0);

export function Employees() {
  const { admin, employeeId, isLoading, error } = usePayrollRole();
  if (error) return <EmptyState title="Couldn't load employees">{(error as Error).message}</EmptyState>;
  if (isLoading) return <Loading />;
  if (admin) return <AdminView />;
  if (employeeId) return <EmployeeView id={employeeId} />;
  return <EmptyState title="Nothing here for you">Your sign-in isn't linked to an employee profile.</EmptyState>;
}

function AdminView() {
  const [tab, setTab] = React.useState<"timesheets" | "people">("timesheets");
  const [adding, setAdding] = React.useState(false);
  const { data: people = [], isLoading, error } = useQuery(employeesQuery);
  const { data: sheets = [], error: sheetError } = useQuery(timesheetsQuery);
  const waiting = sheets.filter((t) => t.status === "submitted").length;
  if (error || sheetError) return <EmptyState title="Couldn't load employees">{((error ?? sheetError) as Error).message}</EmptyState>;
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div><h1 className="text-2xl">Employees</h1><p className="mt-1 text-sm text-ink-soft">Hours to approve, and each person's pay details. Employees see only their own.</p></div>
        <Button onClick={() => setAdding(true)} disabled={tab === "timesheets" && !people.length}><Plus />{tab === "people" ? "New employee" : "Log hours"}</Button>
      </div>
      <Tabs value={tab} onChange={setTab} options={[["timesheets", waiting ? `Timesheets (${waiting} to approve)` : "Timesheets"], ["people", "Profiles"]]} />
      {isLoading ? <Loading /> : tab === "timesheets" ? <Timesheets people={people} sheets={sheets} admin /> : <People people={people} />}
      {adding && tab === "people" && <EmployeeDialog onClose={() => setAdding(false)} />}
      {adding && tab === "timesheets" && <HoursDialog people={people} onClose={() => setAdding(false)} />}
    </div>
  );
}

function EmployeeView({ id }: { id: string }) {
  const [tab, setTab] = React.useState<"timesheet" | "pay">("timesheet");
  const [adding, setAdding] = React.useState(false);
  const { data: people = [], isLoading, error } = useQuery(employeesQuery);
  const { data: sheets = [], error: sheetError } = useQuery(timesheetsQuery);
  const { data: items = [], error: itemError } = useQuery(payItemsQuery);
  const failed = error ?? sheetError ?? itemError;
  const me = people.find((p) => p.id === id);
  if (failed) return <EmptyState title="Couldn't load your timesheet">{(failed as Error).message}</EmptyState>;
  if (isLoading || !me) return <Loading />;
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div><h1 className="text-2xl">{me.full_name}</h1><p className="mt-1 text-sm text-ink-soft">{[me.job_title, `${money(me.hourly_rate)} an hour`].filter(Boolean).join(" · ")}</p></div>
        {tab === "timesheet" && <Button onClick={() => setAdding(true)}><Plus />Log hours</Button>}
      </div>
      <Tabs value={tab} onChange={setTab} options={[["timesheet", "My timesheet"], ["pay", "My pay"]]} />
      {tab === "timesheet" ? <Timesheets people={[me]} sheets={sheets} admin={false} /> : <MyPay items={items} employee={me} />}
      {adding && <HoursDialog people={[me]} onClose={() => setAdding(false)} />}
    </div>
  );
}

/* ---------------- timesheets ---------------- */

// what a narrow window has no column for, above the tasks
const under = (v: (string | false | undefined)[]) => { const t = v.filter(Boolean).join(" · "); return t && <div className="text-[0.75rem] text-ink-faint">{t}</div>; };

function Timesheets({ people, sheets, admin }: { people: Employee[]; sheets: Timesheet[]; admin: boolean }) {
  const qc = useQueryClient();
  const { session } = useAuth();
  const [show, setShow] = React.useState<"open" | "all">("open");
  const [editing, setEditing] = React.useState<Timesheet | null>(null);
  const [returning, setReturning] = React.useState<Timesheet | null>(null);
  const [busy, setBusy] = React.useState(false);
  const names = new Map(people.map((p) => [p.id, p.full_name]));
  const rows = sheets.filter((t) => show === "all" || !t.pay_item_id);
  const waiting = sheets.filter((t) => t.status === "submitted");

  const review = async (ids: string[], status: "approved" | "returned" | "submitted", note?: string) => {
    setBusy(true);
    try {
      const done = await reviewTimesheets(ids, status, session!.user.id, note);
      if (done.length !== ids.length) toast.error("Some entries had already changed. Check the list again.");
      await qc.invalidateQueries({ queryKey: payrollKeys.all });
    } catch (e) { toast.error((e as Error).message); }
    setBusy(false);
  };

  const columns: ColumnDef<Timesheet, unknown>[] = [
    { id: "date", header: "Date", accessorFn: (t) => t.work_date, meta: { drop: 4, moved: true, className: "w-32" }, footer: "Total", cell: ({ getValue }) => <span className="whitespace-nowrap">{date(getValue() as string)}</span> },
    ...(admin ? [{ id: "who", header: "Employee", meta: { drop: 2, moved: true }, accessorFn: (t) => names.get(t.employee_id) ?? "" } satisfies ColumnDef<Timesheet, unknown>] : []),
    { id: "tasks", header: "Tasks", meta: { className: "sm:min-w-40" }, accessorFn: (t) => t.tasks, cell: ({ row: { original: t }, table }) => <div className="whitespace-pre-line">{under([!table.getColumn("date")?.getIsVisible() && date(t.work_date), admin && !table.getColumn("who")?.getIsVisible() && names.get(t.employee_id)])}{t.tasks}{t.review_note && <div className="text-[0.75rem] text-bad">Returned: {t.review_note}</div>}</div> },
    { id: "period", header: "Pay period", meta: { drop: 1 }, accessorFn: (t) => periodOf(t.work_date).start, cell: ({ row: { original: t } }) => <span className="whitespace-nowrap text-[0.8125rem] text-ink-soft">{periodLabel(periodOf(t.work_date))}</span> },
    { id: "hours", header: "Hours", accessorFn: (t) => Number(t.hours), meta: { align: "right" }, footer: () => hoursLabel(total(rows)), cell: ({ getValue }) => hoursLabel(getValue() as number) },
    { id: "state", header: "Status", meta: { drop: 3 }, accessorFn: stateOf, cell: ({ getValue }) => { const s = STATES[getValue() as State]; return <Badge tone={s.tone}>{s.label}</Badge>; } },
    ...(admin ? [{ id: "act", header: "", enableSorting: false, cell: ({ row: { original: t } }) => (
      <div className="flex flex-wrap justify-end gap-1.5" onClick={(e) => e.stopPropagation()}>
        {t.status === "submitted" && <>
          <Button size="sm" variant="ghost" disabled={busy} onClick={() => setReturning(t)}>Return</Button>
          <Button size="sm" variant="outline" disabled={busy} onClick={() => review([t.id], "approved")}><Check />Approve</Button>
        </>}
        {stateOf(t) === "approved" && <Button size="sm" variant="ghost" disabled={busy} title="Take back the approval" onClick={() => review([t.id], "submitted")}><Undo2 />Unapprove</Button>}
      </div>) } satisfies ColumnDef<Timesheet, unknown>] : []),
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <Segmented value={show} onChange={setShow} options={[{ value: "open", label: "Not paid yet" }, { value: "all", label: "All" }]} />
        <span className="text-sm text-ink-soft">{hoursLabel(total(waiting))} waiting for approval · {hoursLabel(total(sheets.filter((t) => stateOf(t) === "approved")))} approved, to be paid</span>
        {admin && waiting.length > 1 && <Button size="sm" variant="outline" className="ml-auto" disabled={busy} onClick={() => review(waiting.map((t) => t.id), "approved")}><Check />Approve all {waiting.length}</Button>}
      </div>
      <DataTable fit name={admin ? "employee-timesheets" : "my-timesheet"} dense data={rows} columns={columns} initialSort={[{ id: "date", desc: true }]}
        onRowClick={(t) => { if (t.status !== "approved") setEditing(t); }}
        empty={<EmptyState title="No hours to show">{people.length ? "Log the date, hours and tasks for each day worked." : "Add an employee under Profiles first."}</EmptyState>} />
      {editing && <HoursDialog entry={editing} people={people} onClose={() => setEditing(null)} />}
      {returning && <ReturnDialog onClose={() => setReturning(null)} onReturn={(note) => { review([returning.id], "returned", note); setReturning(null); }} />}
    </div>
  );
}

function ReturnDialog({ onClose, onReturn }: { onClose: () => void; onReturn: (note: string) => void }) {
  const [note, setNote] = React.useState("");
  return (
    <Dialog open onOpenChange={(v) => !v && onClose()} title="Return for changes"
      footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button disabled={!note.trim()} onClick={() => onReturn(note.trim())}>Return</Button></>}>
      <Field label="What needs to change? *"><Textarea autoFocus rows={3} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
    </Dialog>
  );
}

function HoursDialog({ entry: t, people, onClose }: { entry?: Timesheet; people: Employee[]; onClose: () => void }) {
  const qc = useQueryClient();
  const confirm = useConfirm();
  const [f, setF] = React.useState({ employee_id: t?.employee_id ?? people[0].id, work_date: t?.work_date ?? localISO(), hours: t ? String(t.hours) : "", tasks: t?.tasks ?? "" });
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState("");
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setF((x) => ({ ...x, [k]: e.target.value }));
  const done = async (msg: string) => { await qc.invalidateQueries({ queryKey: payrollKeys.all }); toast.success(msg); onClose(); };

  const save = async () => {
    const who = people.find((p) => p.id === f.employee_id)!;
    const hours = Math.round((parseDuration(f.hours) ?? 0) / 60 * 100) / 100;
    if (!f.work_date) return setError("Enter the date.");
    if (f.work_date > localISO()) return setError("That date hasn't happened yet.");
    if (f.work_date < who.start_date) return setError(`${who.full_name} started on ${date(who.start_date)}.`);
    if (who.end_date && f.work_date > who.end_date) return setError(`${who.full_name}'s last day was ${date(who.end_date)}.`);
    if (!(hours > 0 && hours <= 24)) return setError("Enter the hours, like 2.5 or 2:30.");
    if (!f.tasks.trim()) return setError("Say what was done.");
    setBusy(true); setError("");
    try {
      await saveTimesheet(t?.id, { employee_id: f.employee_id, work_date: f.work_date, hours, tasks: f.tasks.trim() });
      await done("Sent for approval");
    } catch (e) { setError((e as Error).message); setBusy(false); }
  };
  const remove = async () => {
    if (!t || !(await confirm({ title: "Delete entry", message: `Delete ${hoursLabel(Number(t.hours))} on ${date(t.work_date)}?`, confirm: "Delete", danger: true }))) return;
    try { await deleteTimesheet(t.id); await done("Deleted"); } catch (e) { setError((e as Error).message); }
  };

  return (
    <Dialog open wide onOpenChange={(v) => !v && onClose()} title={t ? "Edit hours" : "Log hours"}
      footer={<>{t && <Button variant="ghost" className="mr-auto text-bad" onClick={remove}>Delete</Button>}
        {error && <div className="mr-auto text-sm text-bad">{error}</div>}
        <Button variant="ghost" onClick={onClose}>Cancel</Button><Button onClick={save} disabled={busy}>{busy ? "Saving…" : "Send for approval"}</Button></>}>
      <div className="grid gap-4 sm:grid-cols-2">
        {people.length > 1 && <Field label="Employee" className="sm:col-span-2"><Select value={f.employee_id} disabled={!!t} onChange={set("employee_id")}>{people.map((p) => <option key={p.id} value={p.id}>{p.full_name}</option>)}</Select></Field>}
        <Field label="Date *"><Input type="date" max={localISO()} value={f.work_date} onChange={set("work_date")} /></Field>
        <Field label="Hours *" hint="2.5 or 2:30"><Input autoFocus value={f.hours} onChange={set("hours")} /></Field>
        <Field label="Tasks *" className="sm:col-span-2"><Textarea rows={4} value={f.tasks} onChange={set("tasks")} placeholder="What was worked on" /></Field>
      </div>
    </Dialog>
  );
}

/* ---------------- profiles ---------------- */

function People({ people }: { people: Employee[] }) {
  const [editing, setEditing] = React.useState<Employee | null>(null);
  const claim = (n: number | null) => (n == null ? <span className="text-ink-faint">Basic</span> : money(n));
  const columns: ColumnDef<Employee, unknown>[] = [
    { id: "name", header: "Name", accessorFn: (p) => p.full_name, cell: ({ row: { original: p } }) => <div><div>{p.full_name}</div><div className="text-[0.75rem] text-ink-faint">{p.job_title}</div></div> },
    { id: "start", header: "Started", meta: { drop: 6 }, accessorFn: (p) => p.start_date, cell: ({ row: { original: p } }) => <span className="whitespace-nowrap">{date(p.start_date)}{p.end_date && <span className="text-ink-faint"> to {date(p.end_date)}</span>}</span> },
    { id: "rate", header: "Hourly rate", accessorFn: (p) => p.hourly_rate, meta: { align: "right" }, cell: ({ getValue }) => money(getValue() as number) },
    { id: "vac", header: "Vacation pay", accessorFn: (p) => p.vacation_pct, meta: { drop: 3, align: "right" }, cell: ({ getValue }) => `${getValue()}%` },
    { id: "td1", header: "TD1 claim", accessorFn: (p) => p.td1_federal ?? -1, meta: { drop: 2, align: "right" }, cell: ({ row: { original: p } }) => claim(p.td1_federal) },
    { id: "td1bc", header: "TD1BC claim", accessorFn: (p) => p.td1_bc ?? -1, meta: { drop: 1, align: "right" }, cell: ({ row: { original: p } }) => claim(p.td1_bc) },
    { id: "ei", header: "EI", meta: { drop: 4 }, accessorFn: (p) => p.ei_insurable, cell: ({ getValue }) => (getValue() ? "On" : "Off") },
    { id: "login", header: "Portal sign-in", meta: { drop: 5 }, accessorFn: (p) => !!p.user_id, cell: ({ getValue }) => (getValue() ? <Badge tone="green">Linked</Badge> : <Badge>Not linked</Badge>) },
  ];
  return <>
    <DataTable fit name="employees" dense data={people} columns={columns} initialSort={[{ id: "name", desc: false }]} onRowClick={setEditing}
      empty={<EmptyState title="No employees yet">Add the first one to start logging hours.</EmptyState>} />
    {editing && <EmployeeDialog employee={editing} onClose={() => setEditing(null)} />}
  </>;
}

function EmployeeDialog({ employee: p, onClose }: { employee?: Employee; onClose: () => void }) {
  const qc = useQueryClient();
  const { data: staff = [] } = useQuery(staffQuery);
  const s = (n: number | null | undefined) => (n == null ? "" : String(n));
  const [f, setF] = React.useState({
    full_name: p?.full_name ?? "", job_title: p?.job_title ?? "", address: p?.address ?? "", user_id: p?.user_id ?? "", start_date: p?.start_date ?? localISO(), end_date: p?.end_date ?? "",
    hourly_rate: s(p?.hourly_rate), vacation_pct: s(p?.vacation_pct ?? 4), td1_federal: s(p?.td1_federal), td1_bc: s(p?.td1_bc), extra_tax: p?.extra_tax ? s(p.extra_tax) : "", ei: p?.ei_insurable ?? false, notes: p?.notes ?? "",
  });
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState("");
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setF((x) => ({ ...x, [k]: e.target.value }));
  const orNull = (v: string) => (v.trim() === "" ? null : Number(v));

  const save = async () => {
    const rate = Number(f.hourly_rate), vacation = Number(f.vacation_pct);
    if (!f.full_name.trim()) return setError("Enter their name.");
    if (!f.start_date) return setError("Enter the start date.");
    if (f.end_date && f.end_date < f.start_date) return setError("The last day is before the start date.");
    if (!(rate > 0)) return setError("Enter the hourly rate.");
    if (f.vacation_pct.trim() === "" || !(vacation >= 4 && vacation <= 100)) return setError("BC's minimum vacation pay is 4%.");
    if ([f.td1_federal, f.td1_bc, f.extra_tax].some((v) => Number(v) < 0)) return setError("Tax amounts can't be negative.");
    setBusy(true); setError("");
    try {
      await saveEmployee(p?.id, {
        full_name: f.full_name.trim(), job_title: f.job_title.trim() || null, address: f.address.trim() || null, user_id: f.user_id || null, start_date: f.start_date, end_date: f.end_date || null,
        hourly_rate: rate, vacation_pct: vacation, td1_federal: orNull(f.td1_federal), td1_bc: orNull(f.td1_bc), extra_tax: Number(f.extra_tax) || 0, ei_insurable: f.ei, notes: f.notes.trim() || null,
      });
      await qc.invalidateQueries({ queryKey: payrollKeys.all });
      toast.success("Saved"); onClose();
    } catch (e) { setError((e as Error).message); setBusy(false); }
  };

  return (
    <Dialog open size="xl" onOpenChange={(v) => !v && onClose()} title={p ? p.full_name : "New employee"}
      footer={<>{error && <div className="mr-auto text-sm text-bad">{error}</div>}
        <Button variant="ghost" onClick={onClose}>Cancel</Button><Button onClick={save} disabled={busy}>{busy ? "Saving…" : p ? "Save" : "Add"}</Button></>}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Full legal name *"><Input autoFocus={!p} value={f.full_name} onChange={set("full_name")} /></Field>
        <Field label="Job title"><Input value={f.job_title} onChange={set("job_title")} /></Field>
        <Field label="Home address" hint="Printed on wage statements" className="sm:col-span-2"><Input value={f.address} onChange={set("address")} /></Field>
        <Field label="Start date *"><Input type="date" value={f.start_date} onChange={set("start_date")} /></Field>
        <Field label="Last day"><Input type="date" value={f.end_date} onChange={set("end_date")} /></Field>
        <Field label="Hourly rate *" hint="Used for pay runs from now on. Past ones don't change."><Input type="number" min="0" step="0.01" value={f.hourly_rate} onChange={set("hourly_rate")} /></Field>
        <Field label="Vacation pay %" hint="Paid every payday. BC's minimum is 4%, then 6% after 5 years."><Input type="number" min="4" step="0.5" value={f.vacation_pct} onChange={set("vacation_pct")} /></Field>
        <Field label="TD1 total claim amount" hint="Last line of the federal TD1. Blank: basic amount. 0: claimed at another job."><Input type="number" min="0" step="1" value={f.td1_federal} onChange={set("td1_federal")} placeholder="Basic amount" /></Field>
        <Field label="TD1BC total claim amount" hint="Last line of the TD1BC"><Input type="number" min="0" step="1" value={f.td1_bc} onChange={set("td1_bc")} placeholder="Basic amount" /></Field>
        <Field label="Extra tax each payday" hint="Only if asked for on the TD1"><Input type="number" min="0" step="0.01" value={f.extra_tax} onChange={set("extra_tax")} /></Field>
        <Field label="Portal sign-in" hint="Lets them log hours and see their own pay"><Select value={f.user_id} onChange={set("user_id")}><option value="">Not linked</option>{staff.map((u) => <option key={u.id} value={u.id}>{u.email}</option>)}</Select></Field>
        <Checkbox className="sm:col-span-2" label="Insurable for EI: deduct premiums. A spouse's job usually isn't; confirm with an accountant." checked={f.ei} onChange={(e) => setF((x) => ({ ...x, ei: e.target.checked }))} />
        <Field label="Notes" hint="The employee can see these. Keep SINs and bank details out of the portal." className="sm:col-span-2"><Textarea rows={2} value={f.notes} onChange={set("notes")} /></Field>
      </div>
    </Dialog>
  );
}
