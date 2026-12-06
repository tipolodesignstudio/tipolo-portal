// Tasks (0031): follow-ups with a due date, tied to a company, person, lead or project.
// Ticking one off logs it on the record's activity, so the history shows it was done.
import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/lib/supabase";
import type { Tables, TablesInsert, TablesUpdate } from "@/lib/database.types";
import { localISO } from "@/lib/format";

export type Task = Tables<"tasks"> & {
  client: { id: string; name: string } | null;
  contact: { id: string; name: string } | null;
  deal: { id: string; title: string } | null;
  project: { id: string; number: string | null; title: string } | null;
  assignee: { id: string; full_name: string | null; email: string } | null;
};
export type TaskLink = Partial<Pick<Task, "client_id" | "contact_id" | "deal_id" | "project_id">>;
export type RecordKind = "client" | "contact" | "deal" | "project";

export const TASK = "*, client:client_id(id, name), contact:contact_id(id, name), deal:deal_id(id, title), project:project_id(id, number, title), assignee:assigned_to(id, full_name, email)";

function unwrap<T>({ data, error }: { data: T; error: { message: string } | null }): NonNullable<T> {
  if (error) throw new Error(error.message);
  return data as NonNullable<T>;
}

export const taskKeys = {
  all: ["tasks"] as const,
  open: ["tasks", "open"] as const,
  done: ["tasks", "done"] as const,
  record: (k: RecordKind, id: string) => ["tasks", "record", k, id] as const,
};

// open first by due date (no date last), then the rest
const byDue = (a: Task, b: Task) => (a.due_date ?? "9999").localeCompare(b.due_date ?? "9999") || a.created_at.localeCompare(b.created_at);

export const openTasksQuery = queryOptions({
  queryKey: taskKeys.open,
  queryFn: async () => (unwrap(await supabase.from("tasks").select(TASK).eq("done", false)) as unknown as Task[]).sort(byDue),
});
export const doneTasksQuery = queryOptions({
  queryKey: taskKeys.done,
  queryFn: async () => unwrap(await supabase.from("tasks").select(TASK).eq("done", true).order("done_at", { ascending: false }).limit(100)) as unknown as Task[],
});
export const recordTasksQuery = (kind: RecordKind, id: string) => queryOptions({
  queryKey: taskKeys.record(kind, id),
  queryFn: async () => {
    const rows = unwrap(await supabase.from("tasks").select(TASK).eq(`${kind}_id`, id)) as unknown as Task[];
    return { open: rows.filter((t) => !t.done).sort(byDue), done: rows.filter((t) => t.done).sort((a, b) => (b.done_at ?? "").localeCompare(a.done_at ?? "")) };
  },
});

export async function createTask(t: TablesInsert<"tasks">) {
  return unwrap(await supabase.from("tasks").insert({ ...t, title: t.title.trim() }).select("id").single());
}
export async function updateTask(id: string, patch: TablesUpdate<"tasks">) {
  unwrap(await supabase.from("tasks").update(patch).eq("id", id).select("id"));
}
export async function deleteTask(id: string) {
  unwrap(await supabase.from("tasks").delete().eq("id", id).select("id"));
}

/* done ↔ open; done is logged on the record it belongs to */
export async function setTaskDone(t: Task, done: boolean) {
  await updateTask(t.id, { done, done_at: done ? new Date().toISOString() : null });
  if (!(t.client_id || t.contact_id || t.deal_id)) return;
  const body = `Task done: ${t.title}`;
  if (done) await supabase.from("activities").insert({ kind: "Update", body, client_id: t.client_id, contact_id: t.contact_id, deal_id: t.deal_id });
  // reopened: the "done" entry it left comes off again
  else if (t.done_at) await supabase.from("activities").delete().eq("kind", "Update").eq("body", body).gte("created_at", new Date(new Date(t.done_at).getTime() - 60_000).toISOString());
}

/* when it's due, in words */
export function due(d: string | null, today = localISO()): { label: string; tone: "bad" | "warn" | "soft" | "faint" } {
  if (!d) return { label: "No date", tone: "faint" };
  const days = Math.round((new Date(d + "T00:00:00").getTime() - new Date(today + "T00:00:00").getTime()) / 864e5);
  const short = new Date(d + "T00:00:00").toLocaleDateString("en-CA", { month: "short", day: "numeric", ...(d.slice(0, 4) !== today.slice(0, 4) ? { year: "numeric" } : {}) });
  if (days < 0) return { label: days === -1 ? "Yesterday" : short, tone: "bad" };
  if (days === 0) return { label: "Today", tone: "warn" };
  if (days === 1) return { label: "Tomorrow", tone: "soft" };
  if (days < 7) return { label: new Date(d + "T00:00:00").toLocaleDateString("en-CA", { weekday: "long" }), tone: "soft" };
  return { label: short, tone: "soft" };
}

export type Group = "Overdue" | "Today" | "This week" | "Later" | "No date";
export function groupOf(d: string | null, today = localISO()): Group {
  if (!d) return "No date";
  if (d < today) return "Overdue";
  if (d === today) return "Today";
  const week = localISO(new Date(new Date(today + "T00:00:00").getTime() + 7 * 864e5));
  return d < week ? "This week" : "Later";
}
