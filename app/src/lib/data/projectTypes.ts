// Project types (Landscape, Multimedia, …): managed in Settings, each with a letter and a
// colour for its icon. projects.scope and proposals.project_scope hold the key.
import { queryOptions, useQuery } from "@tanstack/react-query";
import { supabase } from "@/lib/supabase";
import type { Tables, TablesUpdate } from "@/lib/database.types";

export type ProjectType = Tables<"project_types">;
export const projectTypeKeys = { all: ["project-types"] as const };

export const projectTypesQuery = queryOptions({
  queryKey: projectTypeKeys.all,
  staleTime: 5 * 60_000,
  queryFn: async (): Promise<ProjectType[]> => {
    const { data, error } = await supabase.from("project_types").select("*").order("position").order("name");
    if (error) throw new Error(error.message);
    return data ?? [];
  },
});

/* all types, and a lookup by key */
export function useProjectTypes() {
  const { data = [] } = useQuery(projectTypesQuery);
  const byKey = new Map(data.map((t) => [t.key, t]));
  return { types: data, active: data.filter((t) => !t.archived), get: (k: string | null | undefined) => (k ? byKey.get(k) : undefined) };
}

const slug = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "") || "type";

export async function createProjectType(t: { name: string; letter: string; color: string }, existing: ProjectType[]) {
  let key = slug(t.name), n = 2;
  while (existing.some((x) => x.key === key)) key = `${slug(t.name)}_${n++}`;
  const position = Math.max(0, ...existing.map((x) => x.position)) + 1;
  const { error } = await supabase.from("project_types").insert({ key, name: t.name.trim(), letter: t.letter.trim().toUpperCase(), color: t.color, position });
  if (error) throw new Error(error.message);
}

export async function updateProjectType(key: string, patch: TablesUpdate<"project_types">) {
  const { error } = await supabase.from("project_types").update(patch).eq("key", key);
  if (error) throw new Error(error.message);
}

export async function deleteProjectType(key: string) {
  const { error } = await supabase.from("project_types").delete().eq("key", key);
  if (error) throw new Error(error.message.includes("foreign key") ? "It's used by projects or proposals: archive it instead." : error.message);
}

export async function reorderProjectTypes(keys: string[]) {
  const res = await Promise.all(keys.map((key, i) => supabase.from("project_types").update({ position: i + 1 }).eq("key", key)));
  const bad = res.find((r) => r.error);
  if (bad?.error) throw new Error(bad.error.message);
}
