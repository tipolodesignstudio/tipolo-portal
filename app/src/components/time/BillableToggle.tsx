// Billable or not, per entry. The project decides first: a non-billable project's time
// is never billable, and an entry already on an invoice stays as it was billed.
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { useTimeEntryMutations } from "@/lib/data/projects";

export function BillableToggle({ entry, projectBillable = true, className }: {
  entry: { id: string; billable: boolean; invoice_id: string | null };
  projectBillable?: boolean; className?: string;
}) {
  const m = useTimeEntryMutations();
  const locked = !projectBillable || !!entry.invoice_id;
  const flip = () => m.save.mutate({ id: entry.id, patch: { billable: !entry.billable } as never }, { onError: (e) => toast.error(e.message) });
  return (
    <button type="button" disabled={locked || m.save.isPending} onClick={flip}
      title={!projectBillable ? "The project isn't billable" : entry.invoice_id ? "Already on an invoice" : entry.billable ? "Make non-billable" : "Make billable"}
      className={cn("shrink-0 rounded-md border px-1.5 py-px text-[0.71875rem] transition-colors",
        entry.billable ? "border-ok/30 bg-ok/10 text-ok" : "border-border bg-bg-alt text-ink-faint",
        !locked && "hover:border-ink-faint", locked && "cursor-default opacity-70", className)}>
      {entry.billable ? "Billable" : "Non-billable"}
    </button>
  );
}
