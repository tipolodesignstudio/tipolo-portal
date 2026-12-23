import * as React from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field } from "@/components/ui/fields";
import { Input } from "@/components/ui/input";
import { useConfirm } from "@/components/ui/confirm";
import { date, localISO } from "@/lib/format";
import { addReading, deleteReading, tripKeys } from "@/lib/data/trips";
import type { Reading } from "@/lib/vehicle";

const km = (n: number) => `${n.toLocaleString("en-CA", { maximumFractionDigits: 1 })} km`;

export function ReadingsDialog({ readings, onClose }: { readings: Reading[]; onClose: () => void }) {
  const qc = useQueryClient();
  const confirm = useConfirm();
  const [f, setF] = React.useState({ day: localISO(), km: "", note: "" });
  const [error, setError] = React.useState("");
  const [busy, setBusy] = React.useState(false);

  const save = async () => {
    const value = Number(f.km);
    const before = readings.filter((r) => r.read_on < f.day).at(-1), after = readings.find((r) => r.read_on > f.day);
    if (!f.day || f.day > localISO()) return setError("Enter the day you read it.");
    if (f.km.trim() === "" || !(value >= 0)) return setError("Enter the odometer reading.");
    if (readings.some((r) => r.read_on === f.day)) return setError("There's already a reading for that day. Delete it first.");
    if (before && value < Number(before.km)) return setError(`That's less than ${km(Number(before.km))} on ${date(before.read_on)}.`);
    if (after && value > Number(after.km)) return setError(`That's more than ${km(Number(after.km))} on ${date(after.read_on)}.`);
    setBusy(true); setError("");
    try { await addReading({ read_on: f.day, km: value, note: f.note.trim() || null }); await qc.invalidateQueries({ queryKey: tripKeys.all }); toast.success("Reading saved"); onClose(); }
    catch (e) { setError((e as Error).message); setBusy(false); }
  };
  const remove = async (r: Reading) => {
    if (!(await confirm({ title: "Delete reading", message: `Delete ${km(Number(r.km))} on ${date(r.read_on)}? The business share is worked out from these.`, confirm: "Delete", danger: true }))) return;
    try { await deleteReading(r.read_on); await qc.invalidateQueries({ queryKey: tripKeys.all }); } catch (e) { toast.error((e as Error).message); }
  };

  return (
    <Dialog open wide onOpenChange={(v) => !v && onClose()} title="Odometer readings"
      footer={<>{error && <div className="mr-auto text-sm text-bad">{error}</div>}<Button variant="ghost" onClick={onClose}>Close</Button><Button onClick={save} disabled={busy}>{busy ? "Saving…" : "Add reading"}</Button></>}>
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="Reading (km) *"><Input autoFocus type="number" min="0" step="1" value={f.km} onChange={(e) => setF({ ...f, km: e.target.value })} onKeyDown={(e) => e.key === "Enter" && save()} /></Field>
        <Field label="Read on *"><Input type="date" max={localISO()} value={f.day} onChange={(e) => setF({ ...f, day: e.target.value })} /></Field>
        <Field label="Source"><Input value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} placeholder="Dashboard photo" /></Field>
      </div>
      <p className="mt-3 text-[0.8125rem] text-ink-soft">Once a month is enough. The one on December 31 closes the year.</p>
      <ul className="mt-4 max-h-56 divide-y divide-border overflow-y-auto border-t border-border">
        {[...readings].reverse().map((r) => (
          <li key={r.read_on} className="flex items-center gap-4 py-2 text-[0.84375rem]"><span className="w-28">{date(r.read_on)}</span><span className="flex-1 text-ink-soft">{r.note}</span><span className="tabular-nums">{km(Number(r.km))}</span>
            <button title="Delete" className="text-ink-faint hover:text-bad" onClick={() => remove(r)}><Trash2 className="size-4" /></button></li>
        ))}
      </ul>
    </Dialog>
  );
}
