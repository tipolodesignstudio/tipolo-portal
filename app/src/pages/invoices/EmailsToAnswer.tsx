/* Emails that look like they carried an invoice, but not clearly enough to mark it sent. */

import * as React from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Mail } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { date } from "@/lib/format";
import type { Invoice } from "@/lib/data/invoices";
import { answerEmail, checkStopped, emailKeys, emailsToAnswerQuery, gmailCheckQuery, gmailLink, type InvoiceEmail } from "@/lib/data/invoice-emails";

const WHY: Record<string, (e: InvoiceEmail) => string> = {
  recipient: () => "It didn't go to an address on file for this client.",
  no_number: () => "There's no invoice number in the subject or the PDF's name.",
  not_attached: () => "The subject names the invoice, but the PDF doesn't show it was attached.",
  numbers_differ: () => "The subject and the PDFs name different invoices.",
  not_in_portal: (e) => `${e.numbers.join(" and ")} ${e.numbers.length === 1 ? "isn't" : "aren't all"} in the portal. Once added, this matches by itself.`,
};

export function EmailsToAnswer({ invoices }: { invoices: Invoice[] }) {
  const qc = useQueryClient();
  const { data: emails = [] } = useQuery(emailsToAnswerQuery);
  const { data: check } = useQuery(gmailCheckQuery);
  const [busy, setBusy] = React.useState(false);
  const stopped = checkStopped(check);
  if (!emails.length && !stopped) return null;

  const answer = async (e: InvoiceEmail, inv: Invoice | null) => {
    setBusy(true);
    try {
      await answerEmail(e.message_id, inv?.id ?? null);
      toast.success(inv ? `${inv.number} marked sent` : "Dismissed");
    } catch (err) { toast.error((err as Error).message); }
    finally {
      for (const queryKey of [emailKeys.all, ["invoices"], ["projects"], ["time"]]) qc.invalidateQueries({ queryKey });
      setBusy(false);
    }
  };

  return (
    <div className="divide-y divide-border rounded-lg border border-warn/40 bg-card">
      {stopped && (
        <p className="px-4 py-3 text-[0.8125rem] text-warn">
          Sent mail hasn't been checked for over a day, so emailed invoices aren't being marked. <Link to="/settings" className="underline">Set it up again in Settings, under Gmail.</Link>
        </p>
      )}
      {emails.map((e) => {
        const drafts = invoices.filter((i) => i.status === "draft" && i.number && e.numbers.includes(i.number));
        return (
          <div key={e.message_id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
            <Mail className="size-4 shrink-0 text-warn" />
            <div className="min-w-0 flex-1 basis-72 text-[0.8125rem]">
              <div className="font-medium">Was an invoice in this email? <a href={gmailLink(e.message_id)} target="_blank" rel="noreferrer" className="font-normal text-accent hover:underline">{e.subject || "No subject"}</a></div>
              <div className="text-ink-soft">To {e.recipients.join(", ")} on {date(e.sent_at)}{e.files.length > 0 && ` with ${e.files.join(", ")}`}. {WHY[e.reason ?? ""]?.(e)}</div>
            </div>
            <div className="flex flex-wrap gap-2">
              {drafts.map((i) => <Button key={i.id} size="sm" disabled={busy} onClick={() => answer(e, i)}>Mark {i.number} sent</Button>)}
              <Button size="sm" variant="ghost" disabled={busy} onClick={() => answer(e, null)}>Dismiss</Button>
            </div>
          </div>
        );
      })}
    </div>
  );
}
