/* Settings > Gmail: turns on the check that marks emailed invoices sent. The script it makes
   carries a key that's shown only here, once. */

import * as React from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Copy } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardTitle } from "@/components/ui/card";
import { useConfirm } from "@/components/ui/confirm";
import { checkStopped, emailKeys, gmailCheckQuery, startGmailCheck, stopGmailCheck } from "@/lib/data/invoice-emails";
import { gmailManifest, gmailScript } from "@/lib/gmail-script";

const when = (iso: string) => new Date(iso).toLocaleString("en-CA", { dateStyle: "medium", timeStyle: "short" });

export function GmailTab() {
  const qc = useQueryClient();
  const confirm = useConfirm();
  const { data: check, error } = useQuery({ ...gmailCheckQuery, refetchInterval: 15_000 });
  const [script, setScript] = React.useState("");
  const [busy, setBusy] = React.useState(false);

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    try { await fn(); await qc.invalidateQueries({ queryKey: emailKeys.all }); } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };
  const begin = async () => {
    if (check && !(await confirm({ title: "Set up again", confirm: "Make a new script", message: "This replaces the script that's running now, which stops by itself. Continue?" }))) return;
    run(async () => setScript(gmailScript(await startGmailCheck())));
  };
  const off = async () => {
    if (await confirm({ title: "Turn off", confirm: "Turn off", message: "Stop marking emailed invoices as sent? The script stops at its next check." }))
      run(async () => { await stopGmailCheck(); setScript(""); });
  };
  const copy = async (text: string) => {
    try { await navigator.clipboard.writeText(text); toast.success("Copied"); } catch { toast.error("Couldn't copy"); }
  };

  if (error) return <Card><p className="text-sm text-ink-soft">This isn't set up in the database yet.</p></Card>;
  const stopped = checkStopped(check);
  const status = !check ? "Off" : stopped ? "Stopped" : check.checked_at ? "On" : "Waiting for the first check";
  return (
    <div className="max-w-2xl space-y-6">
      <Card>
        <div className="flex items-center gap-2"><CardTitle>Invoices sent from Gmail</CardTitle><Badge tone={status === "On" ? "green" : status === "Off" ? "grey" : "amber"}>{status}</Badge></div>
        <p className="mt-2 text-[0.8125rem] text-ink-soft">
          Email an invoice yourself, and it's marked sent here within about ten minutes. It counts when the invoice number is on the attached PDF, or in the subject of a new email with a PDF, and the email went to that client. Anything unclear waits on the Invoices page for your answer.
        </p>
        <p className="mt-2 text-[0.8125rem] text-ink-soft">
          A script in your own Google account does the checking, with read-only access to Gmail. It sends the portal the recipients, subject, attachment names and time of emails that look like invoices, and nothing else.
        </p>
        {check?.checked_at && <p className="mt-2 text-[0.78125rem] text-ink-faint">Last checked {when(check.checked_at)}.</p>}
        <div className="mt-4 flex gap-2">
          <Button size="sm" variant={check ? "outline" : "default"} disabled={busy} onClick={begin}>{check ? "Set up again" : "Set up"}</Button>
          {check && <Button size="sm" variant="ghost" disabled={busy} onClick={off}>Turn off</Button>}
        </div>
      </Card>
      {script && (
        <Card>
          <CardTitle>Finish in Google</CardTitle>
          <p className="mt-1 text-[0.8125rem] text-ink-soft">Keep this page open until you're done. The script carries a private key and isn't shown again.</p>
          <ol className="mt-3 list-decimal space-y-3 pl-5 text-sm">
            <li>Open <a href="https://script.google.com/home/projects/create" target="_blank" rel="noreferrer" className="text-accent hover:underline">a new Apps Script project</a>, signed in to the account you send invoices from.</li>
            <li>Replace everything in <strong>Code.gs</strong> with this. <Button size="sm" variant="outline" onClick={() => copy(script)}><Copy />Copy the script</Button></li>
            <li>In <strong>Project Settings</strong>, tick <strong>Show "appsscript.json" manifest file in editor</strong>. Back in the editor, replace everything in that file with this. <Button size="sm" variant="outline" onClick={() => copy(gmailManifest)}><Copy />Copy the settings</Button></li>
            <li>Save, choose <strong>start</strong> beside Debug, press <strong>Run</strong>, and allow access. This page then says On.</li>
          </ol>
        </Card>
      )}
    </div>
  );
}
