// The command bar (⌘K): find any record, start something new, or take back the last change.
import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import {
  Building2, User, Target, ListChecks, FolderKanban, FileText, Receipt, Play, Square, Clock, Undo2, Wallet, CircleDollarSign, Car,
  type LucideIcon,
} from "lucide-react";
import { supabase } from "@/lib/supabase";
import { NAV } from "@/lib/nav";
import { TASK, type Task } from "@/lib/data/tasks";
import { readTimer } from "@/lib/data/time";
import { lastUndo, undoLast } from "@/lib/undo";
import {
  CommandDialog, CommandInput, CommandList, CommandEmpty, CommandGroup, CommandItem,
} from "@/components/ui/command";

export type CommandAction =
  | { kind: "task"; task?: Task } | { kind: "lead" } | { kind: "company" } | { kind: "time" }
  | { kind: "expense" } | { kind: "income" } | { kind: "trip" } | { kind: "timer"; op: "start" | "stop" };

type Hit = { key: string; icon: LucideIcon; label: string; sub?: string; run: () => void };

// PostgREST's or() filter treats commas and brackets as syntax.
const clean = (s: string) => s.replace(/[,()*%]/g, " ").trim();
const nameOf = (r: unknown) => (Array.isArray(r) ? r[0]?.name : (r as { name?: string } | null)?.name) ?? "";
const num = (n: string | null, t: string) => `${n ?? ""} ${t}`.trim();

async function search(term: string) {
  const like = `%${clean(term)}%`;
  const [co, pe, le, ta, pj, pr, iv] = await Promise.all([
    supabase.from("clients").select("id, name, is_individual").eq("is_internal", false).ilike("name", like).order("name").limit(6),
    supabase.from("client_contacts").select("id, name, email, client:clients(name)").or(`name.ilike.${like},email.ilike.${like}`).order("name").limit(6),
    supabase.from("deals").select("id, title, stage, client:clients(name)").ilike("title", like).order("updated_at", { ascending: false }).limit(5),
    supabase.from("tasks").select(TASK).eq("done", false).ilike("title", like).limit(5),
    supabase.from("projects").select("id, number, title, client:clients(name)").or(`title.ilike.${like},number.ilike.${like}`).order("number", { ascending: false }).limit(6),
    supabase.from("proposals").select("id, number, title, client:clients(name)").or(`title.ilike.${like},number.ilike.${like}`).order("number", { ascending: false }).limit(6),
    supabase.from("invoices").select("id, number, project:projects(title, client:clients(name))").ilike("number", like).order("number", { ascending: false }).limit(5),
  ]);
  return {
    companies: co.data ?? [], people: pe.data ?? [], leads: le.data ?? [], tasks: (ta.data ?? []) as unknown as Task[],
    projects: pj.data ?? [], proposals: pr.data ?? [], invoices: iv.data ?? [],
  };
}

export function CommandMenu({ open, onOpenChange, onAction }: {
  open: boolean; onOpenChange: (v: boolean) => void; onAction: (a: CommandAction) => void;
}) {
  const navigate = useNavigate();
  const [term, setTerm] = React.useState("");
  const [debounced, setDebounced] = React.useState("");

  React.useEffect(() => {
    const t = setTimeout(() => setDebounced(term), 180);
    return () => clearTimeout(t);
  }, [term]);

  const searching = debounced.trim().length >= 2;
  const { data, isFetching } = useQuery({
    queryKey: ["search", debounced],
    queryFn: () => search(debounced),
    enabled: open && searching,
    placeholderData: (prev) => prev,
  });

  const close = () => onOpenChange(false);
  const act = (a: CommandAction) => () => { close(); onAction(a); };
  const nav = (go: () => unknown) => () => { close(); go(); };

  const needle = term.trim().toLowerCase();
  const match = (s: string) => !needle || s.toLowerCase().includes(needle);

  const undo = lastUndo();
  const actions: Hit[] = [
    ...(undo ? [{ key: "undo", icon: Undo2, label: `Undo: ${undo.label}`, sub: "⌘Z", run: () => { close(); undoLast(); } }] : []),
    { key: "new-task", icon: ListChecks, label: "New task", run: act({ kind: "task" }) },
    { key: "new-lead", icon: Target, label: "New lead", run: act({ kind: "lead" }) },
    { key: "new-company", icon: Building2, label: "New company", run: act({ kind: "company" }) },
    { key: "log-time", icon: Clock, label: "Log time", run: act({ kind: "time" }) },
    readTimer()
      ? { key: "timer", icon: Square, label: "Stop timer", run: act({ kind: "timer", op: "stop" }) }
      : { key: "timer", icon: Play, label: "Start timer", run: act({ kind: "timer", op: "start" }) },
    { key: "new-expense", icon: Wallet, label: "New expense", run: act({ kind: "expense" }) },
    { key: "new-income", icon: CircleDollarSign, label: "New income", run: act({ kind: "income" }) },
    { key: "log-trip", icon: Car, label: "Log a trip", run: act({ kind: "trip" }) },
  ].filter((a) => match(a.label));

  const d = searching ? data : undefined;
  const groups: [string, Hit[]][] = [
    ["Companies", (d?.companies ?? []).map((r) => ({ key: r.id, icon: r.is_individual ? User : Building2, label: r.name,
      run: nav(() => navigate({ to: "/clients", search: { company: r.id } })) }))],
    ["People", (d?.people ?? []).map((r) => ({ key: r.id, icon: User, label: r.name, sub: nameOf(r.client) || r.email || "",
      run: nav(() => navigate({ to: "/clients", search: { tab: "people", person: r.id } })) }))],
    ["Leads", (d?.leads ?? []).map((r) => ({ key: r.id, icon: Target, label: r.title, sub: [nameOf(r.client), r.stage].filter(Boolean).join(" · "),
      run: nav(() => navigate({ to: "/pipeline", search: { lead: r.id } })) }))],
    ["Tasks", (d?.tasks ?? []).map((t) => ({ key: t.id, icon: ListChecks, label: t.title, sub: t.client?.name ?? t.project?.title ?? "",
      run: act({ kind: "task", task: t }) }))],
    ["Projects", (d?.projects ?? []).map((r) => ({ key: r.id, icon: FolderKanban, label: num(r.number, r.title), sub: nameOf(r.client),
      run: nav(() => navigate({ to: "/projects/$id", params: { id: r.id } })) }))],
    ["Proposals", (d?.proposals ?? []).map((r) => ({ key: r.id, icon: FileText, label: num(r.number, r.title), sub: nameOf(r.client),
      run: nav(() => navigate({ to: "/proposals/$id", params: { id: r.id } })) }))],
    ["Invoices", (d?.invoices ?? []).map((r) => {
      const p = (Array.isArray(r.project) ? r.project[0] : r.project) as { title?: string; client?: unknown } | null;
      return { key: r.id, icon: Receipt, label: r.number ?? "Draft", sub: [nameOf(p?.client), p?.title].filter(Boolean).join(" · "),
        run: nav(() => navigate({ to: "/invoices/$id", params: { id: r.id } })) };
    })],
  ];
  const pages = NAV.filter((n) => match(n.label));
  const found = groups.some(([, h]) => h.length);

  const item = (h: Hit, group: string) => (
    <CommandItem key={h.key} value={`${group}-${h.key}`} onSelect={h.run}>
      <h.icon />
      <span className="truncate">{h.label}</span>
      {h.sub && <span className="ml-auto shrink-0 truncate pl-3 text-xs text-ink-faint">{h.sub}</span>}
    </CommandItem>
  );

  return (
    <CommandDialog open={open} onOpenChange={onOpenChange} shouldFilter={false}>
      <CommandInput value={term} onValueChange={setTerm} placeholder="Search or type a command…" />
      <CommandList className="max-h-[440px]">
        {searching && !isFetching && !found && !actions.length && !pages.length && <CommandEmpty>Nothing matches “{term}”.</CommandEmpty>}
        {groups.map(([g, hits]) => hits.length > 0 && <CommandGroup key={g} heading={g}>{hits.map((h) => item(h, g))}</CommandGroup>)}
        {actions.length > 0 && <CommandGroup heading="Actions">{actions.map((h) => item(h, "action"))}</CommandGroup>}
        {pages.length > 0 && (
          <CommandGroup heading="Go to">
            {pages.map((n) => item({ key: n.to, icon: n.icon, label: n.label, run: nav(() => navigate({ to: n.to })) }, "page"))}
          </CommandGroup>
        )}
      </CommandList>
    </CommandDialog>
  );
}
