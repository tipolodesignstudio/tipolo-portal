import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { Dialog } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Checkbox, Field, Select, Textarea } from "@/components/ui/fields";
import { localISO, minutesToHM, money, parseDuration } from "@/lib/format";
import { settingsQuery } from "@/lib/data/settings";
import { activeProjectsQuery, projectLiteQuery, useTimeEntryMutations, type TimeEntry } from "@/lib/data/projects";

export type TimePrefill = { project_id?: string; entry_date?: string; start_time?: string | null; minutes?: number; description?: string };

/* Log or edit a time entry. The rate always follows the project (its own rate, else the
   client's, else the default tier), set by the database. A non-billable project's time
   is never billable; on a billable project each entry can be switched off. */
export function TimeEntryDialog(props: { entry?: TimeEntry; prefill?: TimePrefill; onClose: () => void; onSaved?: () => void }) {
  return <Form {...props} />;
}

function Form({ entry, prefill = {}, onClose, onSaved }: { entry?: TimeEntry; prefill?: TimePrefill; onClose: () => void; onSaved?: () => void }) {
  const { data: open = [], isLoading } = useQuery(activeProjectsQuery);
  // the project it's for comes first, even if it's closed
  const wanted = entry?.project_id ?? prefill.project_id ?? "";
  const missing = !!wanted && !isLoading && !open.some((p) => p.id === wanted);
  const { data: extra } = useQuery({ ...projectLiteQuery(wanted), enabled: missing });
  const projects = missing && extra ? [extra, ...open] : open;
  const { data: settings } = useQuery(settingsQuery);
  const m = useTimeEntryMutations();
  const isNew = !entry;

  const [projectId, setProjectId] = React.useState(entry?.project_id ?? prefill.project_id ?? "");
  const [day, setDay] = React.useState(entry?.entry_date ?? prefill.entry_date ?? localISO());
  const [duration, setDuration] = React.useState(entry ? minutesToHM(entry.minutes) : prefill.minutes != null ? minutesToHM(prefill.minutes) : "");
  const [start, setStart] = React.useState((entry?.start_time ?? prefill.start_time ?? "").slice(0, 5));
  const [description, setDescription] = React.useState(entry?.description ?? prefill.description ?? "");
  const [billable, setBillable] = React.useState(entry?.billable ?? true);
  const [phasePick, setPhase] = React.useState<string | null>(entry ? entry.phase ?? "" : null);
  const [error, setError] = React.useState("");

  const chosen = projectId || projects[0]?.id || "";
  const project = projects.find((p) => p.id === chosen);
  const client = Array.isArray(project?.client) ? project.client[0] : project?.client;
  const billed = !!entry?.invoice_id;
  const rate = billed ? entry!.rate : project?.hourly_rate ?? client?.default_rate ?? settings?.default_hourly_rate ?? null;
  const projectBillable = project ? project.billable !== false : true;
  // the project's phases; a new entry starts on the current one (the first not done)
  const phases = (Array.isArray(project?.deliverables) ? project.deliverables as { label?: string; done?: boolean }[] : []).filter((d) => d?.label);
  const phase = phasePick ?? phases.find((d) => !d.done)?.label ?? "";
  const parsed = parseDuration(duration);
  // the end follows start + duration; typing an end sets the duration
  const toMin = (t: string) => { const [h, m] = t.split(":").map(Number); return h * 60 + m; };
  const fromMin = (n: number) => `${String(Math.floor(n / 60) % 24).padStart(2, "0")}:${String(n % 60).padStart(2, "0")}`;
  const endValue = start && parsed ? fromMin(toMin(start) + parsed) : "";
  const setEnd = (v: string) => {
    if (!start || !v) return;
    let len = toMin(v) - toMin(start);
    if (len <= 0) len += 24 * 60;
    setDuration(minutesToHM(len));
  };

  const save = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!chosen) return setError("Pick a project.");
    if (parsed == null || parsed <= 0) return setError("Enter a duration like 1:30, 1.5h or 90m.");
    try {
      await m.save.mutateAsync({ id: entry?.id, patch: {
        project_id: chosen, entry_date: day, start_time: start || null, minutes: parsed, billable: projectBillable && billable,
        description: description.trim() || null, phase: phase || null,
      } });
      toast.success(isNew ? "Time logged" : "Entry saved");
      onSaved?.();
      onClose();
    } catch (err) { setError((err as Error).message); }
  };

  return (
    <Dialog open size="xl" onOpenChange={(v) => !v && onClose()} title={isNew ? "Log time" : "Edit time entry"}
      footer={<>
        {error && <div className="mr-auto text-sm text-bad">{error}</div>}
        <Button variant="ghost" onClick={onClose}>Cancel</Button>
        <Button onClick={() => save()} disabled={m.save.isPending || isLoading}>{m.save.isPending ? "Saving…" : isNew ? "Add entry" : "Save"}</Button>
      </>}>
      {!isLoading && !projects.length ? (
        <p className="text-sm text-ink-soft">There are no open projects to log time against. A project is created by converting an accepted proposal.</p>
      ) : (
        <form onSubmit={save} className="space-y-4">
          <Field label="Project">
            <Select value={chosen} onChange={(e) => { setProjectId(e.target.value); setPhase(null); }}>
              {projects.map((p) => {
                const c = Array.isArray(p.client) ? p.client[0] : p.client;
                return <option key={p.id} value={p.id}>{[p.number, p.title].filter(Boolean).join(" · ")}{c?.name ? ` — ${c.name}` : ""}</option>;
              })}
            </Select>
          </Field>
          {phases.length > 0 && (
            <Field label="Phase">
              <Select value={phase} onChange={(e) => setPhase(e.target.value)}>
                {phases.map((d) => <option key={d.label} value={d.label}>{d.label}{d.done ? " (done)" : ""}</option>)}
                {phase && !phases.some((d) => d.label === phase) && <option value={phase}>{phase}</option>}
                <option value="">No phase</option>
              </Select>
            </Field>
          )}
          <div className="grid gap-4 sm:grid-cols-4">
            <Field label="Date"><Input type="date" value={day} onChange={(e) => setDay(e.target.value)} /></Field>
            <Field label="Start"><Input type="time" step={900} value={start} onChange={(e) => setStart(e.target.value)} /></Field>
            <Field label="End"><Input type="time" step={900} value={endValue} disabled={!start} title={start ? undefined : "Set a start time first"} onChange={(e) => setEnd(e.target.value)} /></Field>
            <Field label="Duration" hint={parsed ? `= ${minutesToHM(parsed)} h` : "1:30, 1.5h or 90m"}>
              <Input autoFocus value={duration} onChange={(e) => setDuration(e.target.value)} placeholder="1:30" />
            </Field>
          </div>
          <Field label="What did you work on?">
            <Textarea rows={5} value={description} onChange={(e) => setDescription(e.target.value)} />
          </Field>
          <div className="grid items-end gap-4 sm:grid-cols-2">
            <Field label="Rate" hint={billed ? "As billed" : "Follows the project"}>
              <div className="flex h-9 items-center rounded-md border border-border bg-bg-alt px-3 text-sm tabular-nums text-ink-soft">{rate != null ? `${money(rate)} / hr` : "—"}</div>
            </Field>
            <div className="pb-2">
              <Checkbox label="Billable" checked={projectBillable && billable} disabled={!projectBillable} onChange={(e) => setBillable(e.target.checked)} />
              {!projectBillable && <div className="mt-1 text-[0.75rem] text-ink-faint">This project isn't billable.</div>}
            </div>
          </div>
          {entry?.invoice_id && <p className="rounded-md bg-bg-alt px-3 py-2 text-[0.8125rem] text-ink-soft">This entry is on an invoice — editing it won't change the invoice.</p>}
          <button type="submit" hidden />
        </form>
      )}
    </Dialog>
  );
}
