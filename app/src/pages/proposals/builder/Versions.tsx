// Every version of the proposal the client was sent. The database freezes a copy each
// time the proposal goes to the client; revising it afterwards starts the next version.
import * as React from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Eye, FileDown } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { date } from "@/lib/format";
import { printProposal } from "@/lib/doc";
import { proposalKeys, saveVersionNote, versionsQuery, type Proposal, type Version } from "@/lib/data/proposals";
import { Preview } from "./Preview";

export function VersionsPanel({ proposal: p, settings }: { proposal: Proposal; settings: object }) {
  const { data: versions = [], isLoading } = useQuery(versionsQuery(p.id));
  const qc = useQueryClient();
  const [viewing, setViewing] = React.useState<Version | null>(null);
  const current = p.version ?? 1;
  const working = !versions.some((v) => v.version === current);

  const note = async (v: Version, value: string) => {
    if ((v.note ?? "") === value.trim()) return;
    try { await saveVersionNote(v.id, value); await qc.invalidateQueries({ queryKey: proposalKeys.versions(p.id) }); }
    catch (e) { toast.error((e as Error).message); }
  };

  return (
    <div className="rounded-md border border-border bg-card p-4">
      <div className="mb-2 text-[0.6875rem] font-medium uppercase tracking-wide text-ink-faint">Versions</div>
      <ul className="divide-y divide-border/60">
        {working && (
          <li className="flex items-center gap-3 py-2 text-[0.8125rem]">
            <span className="w-8 font-medium tabular-nums">v{current}</span>
            <span className="text-ink-soft">{versions.length ? "Being revised, not sent yet" : "Draft, not sent yet"}</span>
          </li>
        )}
        {isLoading ? <li className="py-2 text-sm text-ink-faint">Loading…</li> : versions.map((v) => (
          <li key={v.id} className="flex items-center gap-3 py-1.5 text-[0.8125rem]">
            <span className="w-8 font-medium tabular-nums">v{v.version}</span>
            <span className="w-28 shrink-0 whitespace-nowrap text-ink-soft" title="Went to the client">{v.sent_on ? date(v.sent_on) : "—"}</span>
            <input key={v.note ?? ""} defaultValue={v.note ?? ""} placeholder="What changed"
              className="h-8 min-w-0 flex-1 rounded border border-transparent px-2 text-[0.8125rem] hover:border-border focus:border-accent/50 focus:outline-none"
              onBlur={(e) => note(v, e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }} />
            <Button variant="ghost" size="sm" onClick={() => setViewing(v)}><Eye />View</Button>
          </li>
        ))}
      </ul>
      {!isLoading && !versions.length && !working && <p className="text-sm text-ink-faint">No versions yet.</p>}
      <p className="mt-2 text-[0.75rem] text-ink-faint">A copy is kept each time the proposal goes to the client. Revising it after that starts the next version.</p>
      {viewing && <VersionView proposal={p} version={viewing} settings={settings} onClose={() => setViewing(null)} />}
    </div>
  );
}

function VersionView({ proposal, version, settings, onClose }: { proposal: Proposal; version: Version; settings: object; onClose: () => void }) {
  // the frozen copy, with today's client details for the address block
  const doc = { ...proposal, ...(version.snapshot as object), client: proposal.client } as Proposal;
  const pdf = doc.doc_mode === "pdf";
  return (
    <Dialog open size="xl" onOpenChange={(v) => !v && onClose()}
      title={`${proposal.number ?? ""} v${version.version}`.trim()}
      description={version.sent_on ? `As it went to the client on ${date(version.sent_on)}` : undefined}
      footer={<>
        {!pdf && <Button variant="outline" onClick={() => printProposal(doc, settings)}><FileDown />Save as PDF</Button>}
        <Button onClick={onClose}>Close</Button>
      </>}>
      <div className="h-[70vh] overflow-hidden rounded-md border border-border">
        <Preview doc={doc} settings={settings} sourcePath={doc.source_pdf_path ?? null} pdfOnly={pdf} />
      </div>
    </Dialog>
  );
}
