// Tasks: everything to follow up on, grouped by when it's due.
import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Segmented } from "@/components/ui/fields";
import { EmptyState } from "@/components/ui/data-table";
import { useAuth } from "@/lib/auth";
import { cn } from "@/lib/utils";
import { doneTasksQuery, groupOf, openTasksQuery, type Group, type Task } from "@/lib/data/tasks";
import { QuickAdd, TaskDialog, TaskRow } from "@/components/tasks/TaskList";

const GROUPS: Group[] = ["Overdue", "Today", "This week", "Later", "No date"];
const WHO_KEY = "tipolo.tasks.who";

export function Tasks() {
  const { session } = useAuth();
  const me = session?.user.id;
  const [who, setWho] = React.useState<"mine" | "all">(() => { try { return localStorage.getItem(WHO_KEY) === "all" ? "all" : "mine"; } catch { return "mine"; } });
  const [view, setView] = React.useState<"open" | "done">("open");
  const [q, setQ] = React.useState("");
  const [editing, setEditing] = React.useState<Task | null>(null);
  const [adding, setAdding] = React.useState(false);
  const open = useQuery(openTasksQuery);
  const done = useQuery({ ...doneTasksQuery, enabled: view === "done" });

  const pick = (v: "mine" | "all") => { setWho(v); try { localStorage.setItem(WHO_KEY, v); } catch { /* */ } };
  const needle = q.trim().toLowerCase();
  const keep = (t: Task) => (who === "all" || !t.assigned_to || t.assigned_to === me) &&
    (!needle || [t.title, t.notes, t.client?.name, t.contact?.name, t.deal?.title, t.project?.title, t.project?.number].some((x) => x?.toLowerCase().includes(needle)));
  const rows = (open.data ?? []).filter(keep);
  const doneRows = (done.data ?? []).filter(keep);
  const late = rows.filter((t) => groupOf(t.due_date) === "Overdue").length;
  const query = view === "open" ? open : done;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl">Tasks</h1>
          <p className="mt-1 text-sm text-ink-soft">{rows.length} open{late ? <> · <span className="text-bad">{late} overdue</span></> : null}</p>
        </div>
        <Button onClick={() => setAdding(true)}><Plus />New task</Button>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Segmented value={who} onChange={pick} options={[{ value: "mine", label: "Me" }, { value: "all", label: "Team" }]} />
        <Segmented value={view} onChange={setView} options={[{ value: "open", label: "To do" }, { value: "done", label: "Done" }]} />
        <Input className="ml-auto w-64" placeholder="Search tasks" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>

      {view === "open" && <QuickAdd className="rounded-lg border border-border bg-card p-2" />}

      {query.error ? <EmptyState title="Couldn't load tasks">{(query.error as Error).message}</EmptyState>
        : query.isLoading ? <div className="h-48 animate-pulse rounded-lg border border-border bg-card" />
        : view === "done" ? (
          doneRows.length ? (
            <ul className="divide-y divide-border/60 rounded-lg border border-border bg-card">
              {doneRows.map((t) => <TaskRow key={t.id} task={t} onOpen={setEditing} />)}
            </ul>
          ) : <EmptyState title="Nothing done yet" />
        ) : rows.length ? (
          <div className="grid gap-5 xl:grid-cols-2">
            {GROUPS.map((g) => {
              const list = rows.filter((t) => groupOf(t.due_date) === g);
              if (!list.length) return null;
              return (
                <section key={g} className="overflow-hidden rounded-lg border border-border bg-card">
                  <div className="flex items-center gap-2 border-b border-border px-4 py-2.5">
                    <h2 className={cn("text-[0.8125rem] font-medium", g === "Overdue" ? "text-bad" : "text-ink")}>{g}</h2>
                    <span className="text-[0.75rem] text-ink-faint">{list.length}</span>
                  </div>
                  <ul className="divide-y divide-border/60">{list.map((t) => <TaskRow key={t.id} task={t} onOpen={setEditing} />)}</ul>
                </section>
              );
            })}
          </div>
        ) : <EmptyState title={needle ? "No tasks match" : "All clear"} />}

      {editing && <TaskDialog task={editing} onClose={() => setEditing(null)} />}
      {adding && <TaskDialog onClose={() => setAdding(false)} />}
    </div>
  );
}
