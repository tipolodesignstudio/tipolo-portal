// Task rows, the quick-add line, the edit pop-up, and the Tasks section on a record's panel.
import * as React from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Dialog } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field, Select, Textarea } from "@/components/ui/fields";
import { useConfirm } from "@/components/ui/confirm";
import { useAuth } from "@/lib/auth";
import { cn } from "@/lib/utils";
import { companiesQuery, peopleQuery } from "@/lib/data/crm";
import { leadsQuery, isOpenLead } from "@/lib/data/deals";
import { pickerProjectsQuery, staffQuery } from "@/lib/data/books";
import {
  createTask, deleteTask, due, recordTasksQuery, setTaskDone, updateTask,
  type RecordKind, type Task, type TaskLink,
} from "@/lib/data/tasks";

export function useTaskRefresh() {
  const qc = useQueryClient();
  return () => { qc.invalidateQueries({ queryKey: ["tasks"] }); qc.invalidateQueries({ queryKey: ["clients"] }); };
}

const initials = (p: Task["assignee"]) => (p ? (p.full_name || p.email).slice(0, 2).toUpperCase() : "");

/* the tick: done shows an undo */
export function TaskCheck({ task, className }: { task: Task; className?: string }) {
  const refresh = useTaskRefresh();
  const toggle = async (e: React.MouseEvent) => {
    e.stopPropagation();
    const done = !task.done;
    const stamp = new Date().toISOString();
    try {
      await setTaskDone(task, done);
      refresh();
      if (done) toast.success(`Done: ${task.title}`, { action: { label: "Undo", onClick: () => setTaskDone({ ...task, done: true, done_at: stamp }, false).then(refresh) } });
    } catch (err) { toast.error((err as Error).message); }
  };
  return (
    <button type="button" onClick={toggle} title={task.done ? "Mark not done" : "Mark done"}
      className={cn("flex size-[18px] shrink-0 items-center justify-center rounded-full border transition-colors",
        task.done ? "border-ok bg-ok text-white" : "border-ink-faint/60 text-transparent hover:border-ok hover:text-ok", className)}>
      <Check className="size-3" strokeWidth={3} />
    </button>
  );
}

export function TaskRow({ task, links = true, onOpen }: { task: Task; links?: boolean; onOpen: (t: Task) => void }) {
  const d = due(task.due_date);
  const where = [task.project && [task.project.number, task.project.title].filter(Boolean).join(" "), task.deal?.title, task.contact?.name, task.client?.name].filter(Boolean);
  return (
    <li onClick={() => onOpen(task)} className="group flex cursor-pointer items-start gap-3 px-4 py-2 hover:bg-bg-alt/60">
      <TaskCheck task={task} className="mt-px" />
      <div className="min-w-0 flex-1">
        <div className={cn("text-sm", task.done && "text-ink-faint line-through")}>{task.title}</div>
        {(links && where.length > 0) || task.notes ? (
          <div className="truncate text-[12px] text-ink-faint">{[links ? where.join(" · ") : "", task.notes ? "notes" : ""].filter(Boolean).join(" · ")}</div>
        ) : null}
      </div>
      {!task.done && <span className={cn("shrink-0 whitespace-nowrap text-[12px]",
        d.tone === "bad" ? "text-bad" : d.tone === "warn" ? "font-medium text-warn" : d.tone === "soft" ? "text-ink-soft" : "text-ink-faint")}>{d.label}</span>}
      {task.assignee && <span title={task.assignee.full_name || task.assignee.email}
        className="flex size-5 shrink-0 items-center justify-center rounded-full bg-bg-alt text-[9.5px] font-medium text-ink-soft">{initials(task.assignee)}</span>}
    </li>
  );
}

/* one line: what, and when */
export function QuickAdd({ link, className, autoFocus }: { link?: TaskLink; className?: string; autoFocus?: boolean }) {
  const refresh = useTaskRefresh();
  const [title, setTitle] = React.useState("");
  const [date, setDate] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const add = async () => {
    if (!title.trim()) return;
    setBusy(true);
    try { await createTask({ title, due_date: date || null, ...link }); setTitle(""); setDate(""); refresh(); }
    catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <form className={cn("flex items-center gap-2", className)} onSubmit={(e) => { e.preventDefault(); add(); }}>
      <Input autoFocus={autoFocus} className="flex-1" placeholder="Add a task…" value={title} onChange={(e) => setTitle(e.target.value)} />
      <Input type="date" className="w-36" value={date} onChange={(e) => setDate(e.target.value)} title="Due" />
      <Button type="submit" size="sm" variant="outline" disabled={busy || !title.trim()}><Plus />Add</Button>
    </form>
  );
}

export function TaskDialog({ task, link, onClose }: { task?: Task; link?: TaskLink; onClose: () => void }) {
  const refresh = useTaskRefresh();
  const confirm = useConfirm();
  const { session } = useAuth();
  const { data: companies = [] } = useQuery(companiesQuery);
  const { data: people = [] } = useQuery(peopleQuery);
  const { data: leads = [] } = useQuery(leadsQuery);
  const { data: projects = [] } = useQuery(pickerProjectsQuery);
  const { data: staff = [] } = useQuery(staffQuery);
  const [f, setF] = React.useState({
    title: task?.title ?? "", due_date: task?.due_date ?? "", notes: task?.notes ?? "",
    client_id: task?.client_id ?? link?.client_id ?? "", contact_id: task?.contact_id ?? link?.contact_id ?? "",
    deal_id: task?.deal_id ?? link?.deal_id ?? "", project_id: task?.project_id ?? link?.project_id ?? "",
    assigned_to: task ? task.assigned_to ?? "" : session?.user.id ?? "",
  });
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState("");
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => {
    const v = e.target.value;
    setF((x) => ({ ...x, [k]: v, ...(k === "client_id" ? { contact_id: "", deal_id: "" } : {}) }));
  };
  const save = async () => {
    if (!f.title.trim()) return setError("What needs doing?");
    setBusy(true);
    const row = { title: f.title.trim(), due_date: f.due_date || null, notes: f.notes.trim() || null, client_id: f.client_id || null,
      contact_id: f.contact_id || null, deal_id: f.deal_id || null, project_id: f.project_id || null, assigned_to: f.assigned_to || null };
    try { if (task) await updateTask(task.id, row); else await createTask(row); refresh(); onClose(); }
    catch (e) { setError((e as Error).message); setBusy(false); }
  };
  const remove = async () => {
    if (!task || !(await confirm({ title: "Delete task", message: `Delete “${task.title}”?`, confirm: "Delete", danger: true }))) return;
    try { await deleteTask(task.id); refresh(); onClose(); } catch (e) { toast.error((e as Error).message); }
  };
  const theirPeople = people.filter((p) => !f.client_id || p.client_id === f.client_id);
  const theirLeads = leads.filter((l) => (!f.client_id || l.client_id === f.client_id) && (isOpenLead(l) || l.id === f.deal_id));
  return (
    <Dialog open onOpenChange={(v) => !v && onClose()} title={task ? "Task" : "New task"}
      footer={<>{task && <Button variant="ghost" className="mr-auto text-bad" onClick={remove}><Trash2 />Delete</Button>}
        {error && <div className="mr-auto text-sm text-bad">{error}</div>}
        <Button variant="ghost" onClick={onClose}>Cancel</Button>
        <Button onClick={save} disabled={busy}>{task ? "Save" : "Add task"}</Button></>}>
      <div className="grid gap-3">
        <Field label="Task"><Input autoFocus value={f.title} onChange={set("title")} onKeyDown={(e) => e.key === "Enter" && save()} /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Due"><Input type="date" value={f.due_date} onChange={set("due_date")} /></Field>
          <Field label="Assigned to"><Select value={f.assigned_to} onChange={set("assigned_to")}><option value="">No one</option>
            {staff.map((p) => <option key={p.id} value={p.id}>{p.full_name || p.email}</option>)}</Select></Field>
        </div>
        <Field label="Company"><Select value={f.client_id} onChange={set("client_id")}><option value="">—</option>
          {companies.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Person"><Select value={f.contact_id} onChange={set("contact_id")}><option value="">—</option>
            {theirPeople.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</Select></Field>
          <Field label="Lead"><Select value={f.deal_id} onChange={set("deal_id")}><option value="">—</option>
            {theirLeads.map((l) => <option key={l.id} value={l.id}>{l.title}</option>)}</Select></Field>
        </div>
        <Field label="Project"><Select value={f.project_id} onChange={set("project_id")}><option value="">—</option>
          {projects.map((p) => <option key={p.id} value={p.id}>{[p.number, p.title].filter(Boolean).join(" · ")}</option>)}</Select></Field>
        <Field label="Notes"><Textarea rows={3} value={f.notes} onChange={set("notes")} /></Field>
      </div>
    </Dialog>
  );
}

/* the Tasks section on a company, person, lead or project */
export function TaskSection({ kind, id, link, Section }: {
  kind: RecordKind; id: string; link: TaskLink;
  Section: React.ComponentType<{ title: string; count?: number; action?: React.ReactNode; children: React.ReactNode }>;
}) {
  const { data } = useQuery(recordTasksQuery(kind, id));
  const [open, setOpen] = React.useState<Task | null>(null);
  const [showDone, setShowDone] = React.useState(false);
  const rows = data?.open ?? [];
  const done = data?.done ?? [];
  return (
    <Section title="Tasks" count={rows.length}>
      <QuickAdd link={link} className="border-b border-border/70 px-4 pb-3" />
      <ul className="divide-y divide-border/60">
        {rows.map((t) => <TaskRow key={t.id} task={t} links={false} onOpen={setOpen} />)}
        {!rows.length && <li className="px-4 py-2.5 text-sm text-ink-faint">Nothing to do.</li>}
        {showDone && done.map((t) => <TaskRow key={t.id} task={t} links={false} onOpen={setOpen} />)}
      </ul>
      {done.length > 0 && (
        <button type="button" onClick={() => setShowDone((v) => !v)} className="px-4 pb-2.5 pt-1 text-[12px] text-ink-faint hover:text-ink">
          {showDone ? "Hide done" : `Show ${done.length} done`}
        </button>
      )}
      {open && <TaskDialog task={open} onClose={() => setOpen(null)} />}
    </Section>
  );
}
