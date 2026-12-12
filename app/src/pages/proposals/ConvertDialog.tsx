import * as React from "react";
import { lineAmount } from "@/lib/doc";
import { useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Checkbox, Field } from "@/components/ui/fields";
import { Dialog } from "@/components/ui/dialog";
import { convertProposal, proposalKeys, type Proposal } from "@/lib/data/proposals";
import type { LineItem } from "@/lib/doc";

export function ConvertDialog({ proposal: p, items, onClose, onDone, status = "lead" }: {
  proposal: Proposal; items: LineItem[]; onClose: () => void;
  /* instead of opening the new project */
  onDone?: (project: { id: string; number: string | null }) => void;
  status?: "lead" | "active";
}) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [start, setStart] = React.useState("");
  const [due, setDue] = React.useState("");
  const [seed, setSeed] = React.useState(true);
  const [busy, setBusy] = React.useState(false);

  const go = async () => {
    setBusy(true);
    try {
      const project = await convertProposal(p, {
        start_date: start || null, due_date: due || null,
        status, deliverables: seed ? items.filter((li) => li.description).map((li) => ({ label: li.description, done: false, budget: lineAmount(li) })) : [],
      });
      qc.invalidateQueries({ queryKey: proposalKeys.all });
      qc.invalidateQueries({ queryKey: ["clients"] });
      toast.success(`Project ${project.number} created`);
      if (onDone) onDone(project); else navigate({ to: "/projects/$id", params: { id: project.id } });
    } catch (e) { toast.error((e as Error).message); setBusy(false); }
  };

  return (
    <Dialog open onOpenChange={(v) => !v && onClose()} title={`Convert ${p.number} to a project`}
      description={`The project keeps this proposal's number (${p.number}) and starts as ${status === "active" ? "Active" : "a Lead"}.`}
      footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button onClick={go} disabled={busy}>{busy ? "Creating…" : "Create project"}</Button></>}>
      <div className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Start date"><Input type="date" value={start} onChange={(e) => setStart(e.target.value)} /></Field>
          <Field label="Due date"><Input type="date" value={due} onChange={(e) => setDue(e.target.value)} /></Field>
        </div>
        <Checkbox label="Seed deliverables from the fee schedule" checked={seed} onChange={(e) => setSeed(e.target.checked)} />
      </div>
    </Dialog>
  );
}
