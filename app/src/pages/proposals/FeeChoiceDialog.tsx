import { AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { money } from "@/lib/format";
import { lineAmount, type LineItem } from "@/lib/doc";
import { feeTotal } from "@/lib/pdf-import";

export type FeeAsk = { now: LineItem[]; pdf: LineItem[]; problem: string | null };

/* A new PDF whose fees shouldn't just replace the ones in the portal: either those were
   changed by hand, or the PDF couldn't be read for certain. Shows both to pick from. */
export function FeeChoiceDialog({ ask, onPick }: { ask: FeeAsk; onPick: (pick: "keep" | "pdf" | null) => void }) {
  return (
    <Dialog open wide onOpenChange={(v) => !v && onPick(null)}
      title={ask.problem ? "Check the fees in this PDF" : "Which fee schedule should this version use?"}
      description={ask.problem ? undefined : "The fee schedule in the portal isn't the same as the last PDF, so it may have been changed by hand."}
      footer={<div className="flex w-full flex-wrap justify-end gap-2">
        <Button variant="ghost" className="mr-auto" onClick={() => onPick(null)}>Cancel upload</Button>
        <Button variant={ask.problem ? "default" : "outline"} onClick={() => onPick("keep")}>Keep the portal's fees</Button>
        {ask.pdf.length > 0 && <Button variant={ask.problem ? "outline" : "default"} onClick={() => onPick("pdf")}>Use the PDF's fees</Button>}
      </div>}>
      {ask.problem && (
        <div className="mb-4 flex gap-2 rounded-md bg-warn-bg px-4 py-3 text-sm text-warn">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" />
          <p>The fees couldn't be read reliably. {ask.problem} Whichever you choose, check the lines against the PDF afterwards. You can change them in the fee schedule.</p>
        </div>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        <Fees title="In the portal now" items={ask.now} />
        <Fees title={ask.problem ? "Found in the new PDF" : "In the new PDF"} items={ask.pdf} />
      </div>
    </Dialog>
  );
}

function Fees({ title, items }: { title: string; items: LineItem[] }) {
  return (
    <section className="flex flex-col rounded-md border border-border p-4 text-[0.8125rem]">
      <h3 className="mb-2 text-[0.6875rem] font-medium uppercase tracking-wide text-ink-faint">{title}</h3>
      <ul className="flex-1 divide-y divide-border/60">
        {items.map((li, i) => (
          <li key={i} className="flex items-baseline justify-between gap-3 py-1.5">
            <span>{li.description || "No description"}
              {Number(li.qty ?? 1) !== 1 && <span className="block text-[0.75rem] text-ink-faint">{li.qty} × {money(li.unit_price)}</span>}
            </span>
            <span className="tabular-nums">{money(lineAmount(li))}</span>
          </li>
        ))}
        {!items.length && <li className="py-1.5 text-ink-faint">No fee lines</li>}
      </ul>
      <div className="mt-2 flex justify-between border-t border-border pt-2"><span className="text-ink-soft">Total</span><strong className="tabular-nums">{money(feeTotal(items))}</strong></div>
    </section>
  );
}
