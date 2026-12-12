// Projects, with the numbers that say how each one is going: time logged, what's been
// billed, and the budget it was sold on. Also the time entries logged against them.
import { queryOptions, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/lib/supabase";
import type { Json, Tables, TablesInsert, TablesUpdate } from "@/lib/database.types";
import { localISO } from "@/lib/format";

export type ProjectStatus = "lead" | "proposal" | "active" | "on_hold" | "complete" | "cancelled" | "archived";
export const PROJECT_STATUSES: ProjectStatus[] = ["lead", "proposal", "active", "on_hold", "complete", "cancelled", "archived"];

export type Contact = Pick<Tables<"client_contacts">, "id" | "name" | "title" | "email" | "phone" | "is_primary">;
/* a phase: from the proposal's fee schedule; budget is its fee (null = take it from the proposal's line) */
export type Deliverable = { label: string; done: boolean; budget?: number | null };
export type Project = Omit<Tables<"projects">, "deliverables"> & {
  deliverables: Deliverable[];
  client: (Pick<Tables<"clients">, "id" | "name" | "is_individual" | "default_rate"> & { contacts: Contact[] }) | null;
  contact: Omit<Contact, "is_primary"> | null;
};
export type Rollup = {
  minutes: number; billableMinutes: number; unbilledValue: number; billed: number; paid: number; budget: number | null;
  /* the work done so far at what it's worth: all time at its rate, plus expenses before tax */
  accrued: number; timeValue: number; expenseCost: number;
  /* how far along: the deliverables (the fee schedule's phases), else the project's tasks */
  progress: { done: number; total: number; current: string | null; from: "phases" | "tasks" | null };
  /* sent and not yet paid; due is the earliest due date among them (their payment terms, Net 30 if none set) */
  owing: { amount: number; count: number; due: string | null; next: number };
  /* the current phase against its fee: time logged to it (at its rate) */
  phase: { label: string; budget: number | null; accrued: number } | null;
};
export type ProjectRow = Project & { rollup: Rollup };
export type TimeEntry = Tables<"time_entries">;

const SELECT =
  "*, client:clients(id, name, is_individual, default_rate, contacts:client_contacts(id, name, title, email, phone, is_primary)), " +
  "contact:contact_id(id, name, title, email, phone)";

function unwrap<T>({ data, error }: { data: T; error: { message: string } | null }): NonNullable<T> {
  if (error) throw new Error(error.message);
  return data as NonNullable<T>;
}
const cleanTerm = (s: string) => s.replace(/[,()*%]/g, " ").trim();

export const projectKeys = {
  all: ["projects"] as const,
  list: (f: object) => ["projects", "list", f] as const,
  one: (id: string) => ["projects", "one", id] as const,
  work: (id: string) => ["projects", "work", id] as const,
};

/* The sold-on budget: the project's own figure if set, otherwise the accepted proposal
   it was converted from (the fee schedule a project's invoices draw down against). */
function budgetFor(p: Tables<"projects">, proposals: { converted_project_id: string | null; subtotal: number | null; status: string }[]) {
  if (p.budget != null) return Number(p.budget);
  const from = proposals.filter((x) => x.converted_project_id === p.id);
  if (!from.length) return null;
  return from.reduce((s, x) => s + (Number(x.subtotal) || 0), 0);
}

const plusDays = (iso: string, n: number) => { const d = new Date(iso + "T00:00:00"); d.setDate(d.getDate() + n); return localISO(d); };
function owingFor(invoices: { total: number | null; status: string; due_date: string | null; sent_date: string | null; issue_date: string | null }[]): Rollup["owing"] {
  const open = invoices.filter((x) => x.status === "sent");
  const withDue = open.map((x) => ({ total: Number(x.total) || 0, due: x.due_date ?? plusDays(x.sent_date ?? x.issue_date ?? localISO(), 30) }));
  const due = withDue.map((x) => x.due).sort()[0] ?? null;
  return {
    amount: withDue.reduce((s, x) => s + x.total, 0), count: open.length, due,
    next: withDue.filter((x) => x.due === due).reduce((s, x) => s + x.total, 0),   // what falls due first
  };
}

/* a phase's fee: set on the deliverable, else its line in the proposal's fee schedule */
export function phaseBudget(d: Deliverable, lines: { description?: string; qty?: number | string; unit_price?: number | string }[]) {
  if (d.budget != null) return Number(d.budget);
  const li = lines.find((x) => (x.description ?? "").trim() === d.label.trim());
  return li ? (Number(li.qty) || 1) * (Number(li.unit_price) || 0) : null;
}
const linesOf = (p: Project, proposals: { converted_project_id: string | null; line_items?: unknown }[]) =>
  proposals.filter((x) => x.converted_project_id === p.id).flatMap((x) => (Array.isArray(x.line_items) ? x.line_items : []));

function phaseFor(p: Project, time: { minutes: number; rate: number | null; phase: string | null }[], proposals: { converted_project_id: string | null; line_items?: unknown }[]): Rollup["phase"] {
  const phases = Array.isArray(p.deliverables) ? p.deliverables.filter((d) => d?.label) : [];
  const current = phases.find((d) => !d.done);
  if (!current) return null;
  const accrued = time.filter((x) => x.phase === current.label)
    .reduce((s, x) => s + (x.minutes / 60) * (Number(x.rate) || Number(p.hourly_rate) || 0), 0);
  return { label: current.label, budget: phaseBudget(current, linesOf(p, proposals)), accrued };
}

function progressFor(p: Project, tasks: { title: string; done: boolean; due_date: string | null }[]): Rollup["progress"] {
  const phases = Array.isArray(p.deliverables) ? p.deliverables.filter((d) => d?.label) : [];
  if (phases.length) {
    return { done: phases.filter((d) => d.done).length, total: phases.length, current: phases.find((d) => !d.done)?.label ?? null, from: "phases" };
  }
  if (tasks.length) {
    const open = tasks.filter((x) => !x.done).sort((a, b) => (a.due_date ?? "9999").localeCompare(b.due_date ?? "9999"));
    return { done: tasks.length - open.length, total: tasks.length, current: open[0]?.title ?? null, from: "tasks" };
  }
  return { done: 0, total: 0, current: null, from: null };
}

export const projectsQuery = (f: { search: string; status: string; scope: string }) => queryOptions({
  queryKey: projectKeys.list(f),
  queryFn: async (): Promise<ProjectRow[]> => {
    let q = supabase.from("projects").select(SELECT).order("number", { ascending: false });
    if (f.status === "open") q = q.not("status", "in", "(complete,cancelled,archived)");
    else if (f.status) q = q.eq("status", f.status);
    if (f.scope) q = q.eq("scope", f.scope);
    const term = cleanTerm(f.search);
    if (term) q = q.or(`title.ilike.%${term}%,number.ilike.%${term}%,description.ilike.%${term}%`);
    const [projects, time, invoices, proposals, expenses, tasks] = await Promise.all([
      q,
      supabase.from("time_entries").select("project_id, minutes, rate, billable, invoice_id, phase"),
      supabase.from("invoices").select("project_id, total, status, due_date, sent_date, issue_date"),
      supabase.from("proposals").select("converted_project_id, subtotal, status, line_items").not("converted_project_id", "is", null),
      supabase.from("expenses").select("project_id, amount, gst, pst, hst").not("project_id", "is", null),
      supabase.from("tasks").select("project_id, title, done, due_date").not("project_id", "is", null),
    ]);
    const rows = unwrap(projects) as unknown as Project[];
    const t = time.data ?? [], inv = invoices.data ?? [], pr = proposals.data ?? [], ex = expenses.data ?? [], tk = tasks.data ?? [];
    return rows.map((p) => {
      const te = t.filter((x) => x.project_id === p.id);
      const iv = inv.filter((x) => x.project_id === p.id && x.status !== "draft");
      const timeValue = te.reduce((s, x) => s + (x.minutes / 60) * (Number(x.rate) || Number(p.hourly_rate) || 0), 0);
      const expenseCost = ex.filter((x) => x.project_id === p.id)
        .reduce((s, x) => s + Number(x.amount || 0) - Number(x.gst || 0) - Number(x.pst || 0) - Number(x.hst || 0), 0);
      return {
        ...p,
        rollup: {
          minutes: te.reduce((s, x) => s + x.minutes, 0),
          billableMinutes: te.filter((x) => x.billable).reduce((s, x) => s + x.minutes, 0),
          unbilledValue: te.filter((x) => x.billable && !x.invoice_id).reduce((s, x) => s + (x.minutes / 60) * (Number(x.rate) || 0), 0),
          billed: iv.reduce((s, x) => s + (Number(x.total) || 0), 0),
          paid: iv.filter((x) => x.status === "paid").reduce((s, x) => s + (Number(x.total) || 0), 0),
          budget: budgetFor(p as unknown as Tables<"projects">, pr),
          accrued: timeValue + expenseCost, timeValue, expenseCost,
          progress: progressFor(p, tk.filter((x) => x.project_id === p.id)),
          owing: owingFor(iv),
          phase: phaseFor(p, te, pr),
        },
      };
    });
  },
});

export const projectQuery = (id: string) => queryOptions({
  queryKey: projectKeys.one(id),
  queryFn: async () => {
    const p = unwrap(await supabase.from("projects").select(SELECT).eq("id", id).single()) as unknown as Project;
    p.deliverables = Array.isArray(p.deliverables) ? p.deliverables : [];
    return p;
  },
});

/* Everything hanging off one project. */
export const projectWorkQuery = (id: string) => queryOptions({
  queryKey: projectKeys.work(id),
  queryFn: async () => {
    const [time, expenses, invoices, proposals] = await Promise.all([
      supabase.from("time_entries").select("*").eq("project_id", id).order("entry_date", { ascending: false }).order("created_at", { ascending: false }),
      supabase.from("expenses").select("*, category:category_id(id, name)").eq("project_id", id).order("expense_date", { ascending: false }),
      supabase.from("invoices").select("id, number, issue_date, due_date, total, status").eq("project_id", id).order("issue_date", { ascending: false }),
      supabase.from("proposals").select("id, number, title, subtotal, status, line_items").eq("converted_project_id", id).order("created_at"),
    ]);
    return {
      time: unwrap(time),
      expenses: unwrap(expenses) as unknown as (Tables<"expenses"> & { category: { id: string; name: string } | null })[],
      invoices: unwrap(invoices),
      proposals: unwrap(proposals),
    };
  },
});

export const invoiceStatus = (inv: { status: string; due_date: string | null }) =>
  inv.status === "sent" && inv.due_date && inv.due_date < localISO() ? "overdue" : inv.status;

/* ---------------- changes ---------------- */

type ProjectPatch = Omit<TablesUpdate<"projects">, "deliverables"> & { deliverables?: Deliverable[] };

export function useUpdateProject() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, patch }: { id: string; patch: ProjectPatch }) => {
      const body = { ...patch } as TablesUpdate<"projects">;
      if (patch.deliverables) body.deliverables = patch.deliverables as unknown as Json;
      return unwrap(await supabase.from("projects").update(body).eq("id", id).select(SELECT).single()) as unknown as Project;
    },
    onSuccess: (p) => {
      qc.setQueryData(projectKeys.one(p.id), { ...p, deliverables: Array.isArray(p.deliverables) ? p.deliverables : [] });
      qc.invalidateQueries({ queryKey: ["projects", "list"] });
      qc.invalidateQueries({ queryKey: ["clients"] });
    },
  });
}

/* ---------------- time entries ---------------- */

const LITE = "id, number, title, hourly_rate, billable, deliverables, client:clients(id, name, default_rate)";
export const activeProjectsQuery = queryOptions({
  queryKey: ["projects", "active-lite"],
  queryFn: async () => unwrap(await supabase.from("projects")
    .select(LITE)
    .not("status", "in", "(archived,complete,cancelled)").order("number", { ascending: false })),
});
// one project in the same shape, for logging time on one that's closed
export const projectLiteQuery = (id: string) => queryOptions({
  queryKey: ["projects", "lite", id],
  queryFn: async () => unwrap(await supabase.from("projects").select(LITE).eq("id", id).single()),
});

export function useTimeEntryMutations() {
  const qc = useQueryClient();
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["projects"] });
    qc.invalidateQueries({ queryKey: ["time"] });
    qc.invalidateQueries({ queryKey: ["snapshot"] });
  };
  return {
    save: useMutation({
      mutationFn: async ({ id, patch }: { id?: string; patch: TablesInsert<"time_entries"> }) => id
        ? unwrap(await supabase.from("time_entries").update(patch).eq("id", id).select().single())
        : unwrap(await supabase.from("time_entries").insert(patch).select().single()),
      onSuccess: refresh,
    }),
    remove: useMutation({
      mutationFn: async (id: string) => {
        const { error } = await supabase.from("time_entries").delete().eq("id", id);
        if (error) throw new Error(error.message);
      },
      onSuccess: refresh,
    }),
  };
}
