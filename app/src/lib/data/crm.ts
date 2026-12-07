// The client database (0031): companies, the people at them, and the activity log on
// both. Every saved edit is logged as an "Update" activity naming what changed.
import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/lib/supabase";
import type { Tables, TablesInsert, TablesUpdate } from "@/lib/database.types";

// set by the database from the client's proposals and projects (0045)
export const CLIENT_STATUSES = ["Prospect", "Lead", "Active", "Inactive"] as const;
export const STATUS_TONE: Record<string, "grey" | "amber" | "green" | "blue" | "accent"> = { Prospect: "blue", Lead: "amber", Active: "green", Inactive: "grey" };
export const PREFER = ["Email", "Phone", "Text message", "LinkedIn", "In person"];
export const SOURCES = ["Referral", "Website inquiry", "Trade show or conference", "Cold outreach", "Existing customer", "Social media", "Other"];
export const ACT_KINDS = ["Note", "Call", "Email", "Meeting"] as const;

export type Company = Tables<"clients"> & {
  category: { id: string; name: string } | null;
  people: { count: number }[];
  projects: { count: number }[];
};
export type Person = Tables<"client_contacts"> & { client: { id: string; name: string; is_individual: boolean } | null };
export type Activity = Tables<"activities"> & {
  contact: { id: string; name: string } | null;
  client: { id: string; name: string } | null;
  deal: { id: string; title: string } | null;
};

function unwrap<T>({ data, error }: { data: T; error: { message: string } | null }): NonNullable<T> {
  if (error) throw new Error(/does not exist|schema cache/.test(error.message) ? `${error.message} — run migration 0031 first.` : error.message);
  return data as NonNullable<T>;
}

export const crmKeys = {
  companies: ["clients", "crm", "companies"] as const,
  people: ["clients", "crm", "people"] as const,
  activity: (k: string, id: string) => ["clients", "crm", "activity", k, id] as const,
  related: (id: string) => ["clients", "crm", "related", id] as const,
};

const COMPANY = "*, category:category_id(id, name), people:client_contacts(count), projects(count)";
const PERSON = "*, client:client_id(id, name, is_individual)";

// The studio's own client holds the internal project; it isn't a client relationship.
export const companiesQuery = queryOptions({
  queryKey: crmKeys.companies,
  queryFn: async () => unwrap(await supabase.from("clients").select(COMPANY).eq("is_internal", false).order("name")) as unknown as Company[],
});
export const peopleQuery = queryOptions({
  queryKey: crmKeys.people,
  queryFn: async () => (unwrap(await supabase.from("client_contacts").select(PERSON).order("name")) as unknown as Person[]),
});
export const activityQuery = (kind: "client" | "contact" | "deal", id: string) => queryOptions({
  queryKey: crmKeys.activity(kind, id),
  queryFn: async () => unwrap(await supabase.from("activities")
    .select("*, contact:contact_id(id, name), client:client_id(id, name), deal:deal_id(id, title)")
    .eq(`${kind}_id`, id)
    .order("occurred_at", { ascending: false }).order("created_at", { ascending: false })) as unknown as Activity[],
});
export const companyWorkQuery = (id: string) => queryOptions({
  queryKey: crmKeys.related(id),
  queryFn: async () => {
    const [proposals, projects] = await Promise.all([
      supabase.from("proposals").select("id, number, title, subtotal, status").eq("client_id", id).order("created_at", { ascending: false }),
      supabase.from("projects").select("id, number, title, status").eq("client_id", id).order("updated_at", { ascending: false }),
    ]);
    return { proposals: unwrap(proposals), projects: unwrap(projects) };
  },
});

/* ---- what changed, in words, for the Update entry ---- */
export type FieldDef = { key: string; label: string };
const show = (v: unknown) => (v == null || v === "" ? "—" : Array.isArray(v) ? v.join(", ") || "—" : typeof v === "boolean" ? (v ? "yes" : "no") : String(v));
export function describeChanges(defs: FieldDef[], before: Record<string, unknown>, after: Record<string, unknown>) {
  const out: string[] = [];
  for (const d of defs) {
    const a = show(before[d.key]), b = show(after[d.key]);
    if (a === b) continue;
    out.push(a.length + b.length < 60 && !/\n/.test(a + b) ? `${d.label}: ${a} → ${b}` : `${d.label} updated`);
  }
  return out;
}

async function logUpdate(row: TablesInsert<"activities">) {
  unwrap(await supabase.from("activities").insert({ kind: "Update", ...row }).select("id"));
}

/* ---- writes ---- */
export async function saveCompany(id: string, patch: TablesUpdate<"clients">, changes: string[]) {
  if (!changes.length) return;
  unwrap(await supabase.from("clients").update(patch).eq("id", id).select("id").single());
  await logUpdate({ client_id: id, body: changes.join("\n") });
}
export async function createCompany(name: string, individual = false, more: TablesUpdate<"clients"> = {}) {
  return unwrap(await supabase.from("clients").insert({ ...more, name: name.trim(), is_individual: individual }).select("id").single());
}
export async function deleteCompany(id: string) {
  const [{ count: projects }, { count: proposals }] = await Promise.all([
    supabase.from("projects").select("id", { count: "exact", head: true }).eq("client_id", id),
    supabase.from("proposals").select("id", { count: "exact", head: true }).eq("client_id", id),
  ]);
  if (projects || proposals) throw new Error(`It has ${[projects && `${projects} project${projects === 1 ? "" : "s"}`, proposals && `${proposals} proposal${proposals === 1 ? "" : "s"}`].filter(Boolean).join(" and ")}. Set its status to Inactive instead.`);
  unwrap(await supabase.from("clients").delete().eq("id", id).select("id"));
}

export async function savePerson(id: string, clientId: string, patch: TablesUpdate<"client_contacts">, changes: string[]) {
  if (!changes.length) return;
  if (patch.is_primary) {
    unwrap(await supabase.from("client_contacts").update({ is_primary: false }).eq("client_id", patch.client_id ?? clientId).neq("id", id).select("id"));
  }
  unwrap(await supabase.from("client_contacts").update(patch).eq("id", id).select("id").single());
  await logUpdate({ contact_id: id, client_id: patch.client_id ?? clientId, body: changes.join("\n") });
}
export async function createPerson(clientId: string, name: string, email?: string) {
  const { count } = await supabase.from("client_contacts").select("id", { count: "exact", head: true }).eq("client_id", clientId);
  return unwrap(await supabase.from("client_contacts")
    .insert({ client_id: clientId, name: name.trim(), email: email?.trim() || null, is_primary: !count }).select("id").single());
}
export async function deletePerson(id: string) {
  unwrap(await supabase.from("client_contacts").delete().eq("id", id).select("id"));
}

export async function addActivity(a: { kind: string; body: string; occurred_at: string; client_id: string | null; contact_id: string | null; deal_id?: string | null }) {
  unwrap(await supabase.from("activities").insert(a).select("id"));
}
export async function deleteActivity(id: string) {
  unwrap(await supabase.from("activities").delete().eq("id", id).select("id"));
}
