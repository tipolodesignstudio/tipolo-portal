// Every version of a proposal: the ones the client was sent, which the database freezes as
// they go out, the drafts kept along the way, and the draft being worked on now.
import * as React from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Eye, FileDown } from "lucide-react";
import { toast } from "sonner";
import { Badge, StatusBadge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { date, money } from "@/lib/format";
import { printProposal } from "@/lib/doc";
import { proposalKeys, saveVersionNote, versionsQuery, type Proposal, type Version } from "@/lib/data/proposals";
import { Preview } from "./Preview";

/* The latest version carries the client's answer; the ones before it were replaced. */
function standing(p: Proposal, v: Version) {
  if ((v.snapshot as { status?: string }).status === "draft" && !v.sent_on) return <Badge>Kept draft</Badge>;
  if (v.version === p.version && p.status !== "draft") return <StatusBadge proposal status={p.status} />;
  return <Badge>Replaced</Badge>;
}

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
            <span className="w-28 shrink-0"><StatusBadge status="draft" /></span>
            <span className="text-ink-soft">Not sent yet</span>
            <span className="ml-auto w-24 shrink-0 text-right tabular-nums text-ink-soft">{money(p.subtotal)}</span>
            {/* lines up with View */}
            <span className="w-16" />
          </li>
        )}
        {isLoading ? <li className="py-2 text-sm text-ink-faint">Loading…</li> : versions.map((v) => (
          <li key={v.id} className="flex flex-wrap items-center gap-x-3 py-1.5 text-[0.8125rem]">
            <span className="w-8 font-medium tabular-nums">v{v.version}</span>
            <span className="w-28 shrink-0">{standing(p, v)}</span>
            <span className="hidden w-24 shrink-0 whitespace-nowrap text-ink-soft sm:block" title={v.sent_on ? "Went to the client" : "Kept"}>{date(v.sent_on ?? v.created_at)}</span>
            <span className="ml-auto w-24 shrink-0 text-right tabular-nums text-ink-soft">{money(Number((v.snapshot as { subtotal?: number }).subtotal) || 0)}</span>
            <Button variant="ghost" size="sm" onClick={() => setViewing(v)}><Eye />View</Button>
            <input key={v.note ?? ""} defaultValue={v.note ?? ""} placeholder="What changed"
              className="ml-9 h-7 min-w-0 flex-[1_0_calc(100%-2.25rem)] rounded border border-transparent px-2 text-ink-soft text-[0.8125rem] hover:border-border focus:border-accent/50 focus:outline-none"
              onBlur={(e) => note(v, e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }} />
          </li>
        ))}
      </ul>
      {!isLoading && !versions.length && !working && <p className="text-sm text-ink-faint">No versions yet.</p>}
      <p className="mt-2 text-[0.75rem] text-ink-faint">A copy is kept each time the proposal goes to the client, and when you keep a draft or replace its PDF. Changes after that go into the next version.</p>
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
      description={version.sent_on ? `As it went to the client on ${date(version.sent_on)}` : `Draft kept on ${date(version.created_at)}`}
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
