// Proposal builder — the document on the left, the printed page on the right, updating
// as you type. The five parts of a Tipolo proposal are tabs; inside each you type into
// headings and paragraphs set in the document's own type. A proposal imported from a
// PDF has no document to build — the PDF is the document — so it only shows the client,
// the fee schedule and its versions beside the PDF.

import * as React from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useBlocker, useNavigate, useParams } from "@tanstack/react-router";
import { ArrowLeft, Check, ExternalLink, FileDown, FileUp, LayoutTemplate, Save, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { StatusBadge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Checkbox, Field } from "@/components/ui/fields";
import { Dialog } from "@/components/ui/dialog";
import { EmptyState } from "@/components/ui/data-table";
import { useConfirm } from "@/components/ui/confirm";
import { cn, uiScale } from "@/lib/utils";
import { date, localISO, money } from "@/lib/format";
import { settingsQuery } from "@/lib/data/settings";
import {
  deleteProposal, keepDraft, proposalKeys, proposalQuery, saveTemplate, saveVersionFees, versionsQuery, sourceName, sourceUrl,
  statusPatch, updateProposal, uploadProposalSource, useUpdateProposal,
  type Proposal, type ProposalStatus,
} from "@/lib/data/proposals";
import {
  PARTS, normaliseSections, printProposal, type Block, type LineItem, type Part,
} from "@/lib/doc";
import { feeTotal, readFees, sameFees, type FeeReading } from "@/lib/pdf-import";
import { ConvertDialog } from "./ConvertDialog";
import { FeeChoiceDialog, type FeeAsk } from "./FeeChoiceDialog";
import { FeeEditor } from "./builder/BlockEditors";
import { BlockList } from "./builder/BlockList";
import { RecipientPanel } from "./builder/Panels";
import { VersionsPanel } from "./builder/Versions";
import { Preview } from "./builder/Preview";

type Tab = Part | "versions" | "client" | "feesheet";
const SPLIT_KEY = "tipolo.builder.split";

export function ProposalBuilder() {
  const { id } = useParams({ from: "/proposals/$id" });
  const { data: p, error, isLoading } = useQuery(proposalQuery(id));
  const { data: settings } = useQuery(settingsQuery);
  if (isLoading) return <div className="m-8 h-[70vh] animate-pulse rounded-lg bg-card" />;
  if (error || !p) {
    return <div className="p-8"><EmptyState title="Proposal not found">
      {(error as Error)?.message} <Link to="/projects" className="text-accent underline">Back to projects</Link>
    </EmptyState></div>;
  }
  // keyed on the id so moving to another proposal starts a fresh draft
  return <Builder key={p.id} proposal={p} settings={settings ?? {}} />;
}

function Builder({ proposal: p, settings }: { proposal: Proposal; settings: object }) {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const confirm = useConfirm();
  const save = useUpdateProposal();


  const editable = p.status === "draft";
  const pdfBacked = p.doc_mode === "pdf";
  // a PDF's fees are only the portal's reading of it, so they can be corrected until they
  // become a project's budget
  const feesEditable = pdfBacked ? !p.converted_project_id : editable;

  const [blocks, setBlocks] = React.useState<Block[]>(() => normaliseSections(p.sections ?? []));
  const [items, setItems] = React.useState<LineItem[]>(() => (p.line_items ?? []).map((li) => ({ ...li })));
  const [title, setTitle] = React.useState(p.title ?? "");
  const [tab, setTab] = React.useState<Tab>(pdfBacked ? "client" : "cover");
  const [dirty, setDirty] = React.useState(false);
  const [mobileView, setMobileView] = React.useState<"edit" | "preview">("edit");
  const [converting, setConverting] = React.useState(false);
  const [templating, setTemplating] = React.useState(false);
  const { data: versions = [] } = useQuery(versionsQuery(p.id));

  const live = React.useMemo(() => ({ ...p, title, sections: blocks, line_items: items }),
    [p, title, blocks, items]);
  const touched = () => setDirty(true);

  /* ---- saving ---- */
  // The title can change at any stage; the content only while it's a draft. An imported
  // proposal has no content of its own, only its fees.
  const persist = React.useCallback(async () => {
    const fees = feesEditable && { line_items: items, subtotal: feeTotal(items) };
    await save.mutateAsync({ id: p.id, patch: {
      title: title.trim() || p.title, ...(editable && !pdfBacked && { sections: blocks }), ...fees,
    } });
    if (fees && !editable && !sameFees(items, p.line_items ?? [])) {
      await saveVersionFees(p.id, p.version ?? 1, items, fees.subtotal);
      qc.invalidateQueries({ queryKey: proposalKeys.versions(p.id) });
    }
  }, [save, qc, p.id, p.title, p.version, p.line_items, title, blocks, items, editable, feesEditable, pdfBacked]);

  const doSave = React.useCallback(async () => {
    if (!dirty) return;
    try { await persist(); setDirty(false); toast.success("Saved"); }
    catch (e) { toast.error((e as Error).message); }
  }, [dirty, persist]);

  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s") { e.preventDefault(); doSave(); }
    };
    const onUnload = (e: BeforeUnloadEvent) => { if (dirty) { e.preventDefault(); e.returnValue = ""; } };
    window.addEventListener("keydown", onKey);
    window.addEventListener("beforeunload", onUnload);
    return () => { window.removeEventListener("keydown", onKey); window.removeEventListener("beforeunload", onUnload); };
  }, [doSave, dirty]);

  useBlocker({
    shouldBlockFn: () => dirty && !window.confirm("You have unsaved changes to this proposal. Leave without saving?"),
    enableBeforeUnload: false,
  });

  /* ---- status, conversion, deletion ---- */
  const setStatus = async (next: ProposalStatus) => {
    try {
      if (dirty && ((p.status === "draft" && next === "sent") || !editable || pdfBacked)) { await persist(); setDirty(false); }
      else if (dirty && !(await confirm({ title: "Unsaved edits", message: "Change the status anyway? Your unsaved edits will be lost.", confirm: "Change status", danger: true }))) return;
      await save.mutateAsync({ id: p.id, patch: statusPatch(next) });
      setDirty(false);
      qc.invalidateQueries({ queryKey: proposalKeys.versions(p.id) });
      const revising = next === "draft" && versions.some((v) => v.version === (p.version ?? 1));
      toast.success(revising ? `Version ${(p.version ?? 1) + 1} started` : { sent: `Marked as pending, version ${p.version ?? 1} kept`, accepted: "Accepted", declined: "Declined", draft: "Back to draft" }[next]);
    } catch (e) { toast.error((e as Error).message); }
  };

  // keep the draft as it stands and carry on as the next version
  const keep = async () => {
    try {
      if (dirty) { await persist(); setDirty(false); }
      await keepDraft(p.id);
      await qc.invalidateQueries({ queryKey: proposalKeys.all });
      toast.success(`Version ${p.version ?? 1} kept. You're now on version ${(p.version ?? 1) + 1}.`);
    } catch (e) { toast.error((e as Error).message); }
  };

  const remove = async () => {
    const ok = await confirm({ title: "Delete proposal", danger: true, confirm: "Delete",
      message: p.converted_project_id ? `Delete proposal ${p.number}? Its project stays, but the link is lost.`
        : `Delete proposal ${p.number ?? "draft"}? This can't be undone.` });
    if (!ok) return;
    try {
      setDirty(false);
      await deleteProposal(p.id);
      qc.invalidateQueries({ queryKey: proposalKeys.all });
      toast.success("Deleted");
      navigate({ to: "/projects" });
    } catch (e) { toast.error((e as Error).message); }
  };

  const openSource = async () => {
    const w = window.open("", "_blank");             // open first, or the popup blocker steps in
    try { const url = await sourceUrl(p.source_pdf_path!); if (w) w.location.href = url; }
    catch (e) { w?.close(); toast.error((e as Error).message); }
  };

  /* an imported proposal's next version is a new PDF: a sent or declined one goes back to
     draft (which starts the next version) with the new file. Replacing a draft's file keeps
     the draft it had as its own version.
     Each upload is its own file, so earlier versions keep theirs.
     The fee schedule follows the new PDF. It stops to ask first when that would replace
     lines changed by hand, or when the PDF's fees can't be read for certain. */
  const [ask, setAsk] = React.useState<(FeeAsk & { answer: (pick: "keep" | "pdf" | null) => void }) | null>(null);
  const feesFor = async (f: File): Promise<LineItem[] | null> => {
    const next = await readFees(f);
    if (!next.problem && (!items.length || sameFees(items, next.items))) return next.items;
    let byHand = true;                       // unless the lines are just what the last PDF says
    if (!next.problem && p.source_pdf_path) {
      try {
        const res = await fetch(await sourceUrl(p.source_pdf_path));
        const last: FeeReading | null = res.ok ? await readFees(await res.arrayBuffer()) : null;
        byHand = !last || !sameFees(items, last.items);
      } catch { /* can't tell, so ask */ }
    }
    if (!next.problem && !byHand) return next.items;
    const pick = await new Promise<"keep" | "pdf" | null>((answer) => setAsk({ now: items, pdf: next.items, problem: next.problem, answer }));
    setAsk(null);
    return pick === "pdf" ? next.items : pick === "keep" ? items : null;
  };
  const [uploading, setUploading] = React.useState(false);
  const uploadVersion = async (f: File) => {
    setUploading(true);
    try {
      const revising = p.status !== "draft";
      const fees = await feesFor(f);
      if (!fees) return;                                   // cancelled: nothing has changed
      if (dirty) { await persist(); setDirty(false); }
      const path = await uploadProposalSource(f);          // first, so a failed upload changes nothing
      if (revising) await save.mutateAsync({ id: p.id, patch: statusPatch("draft") });
      else if (p.source_pdf_path) await keepDraft(p.id);
      const next = await updateProposal(p.id, { source_pdf_path: path, line_items: fees, subtotal: feeTotal(fees) });
      setItems(fees.map((li) => ({ ...li })));
      setTab("feesheet");
      qc.setQueryData(proposalKeys.one(p.id), next);
      qc.invalidateQueries({ queryKey: proposalKeys.versions(p.id) });
      qc.invalidateQueries({ queryKey: proposalKeys.all });
      toast.success(revising ? `Version ${next.version ?? (p.version ?? 1) + 1} uploaded. Mark it as pending when it goes out.` : p.source_pdf_path ? `PDF replaced, version ${p.version ?? 1} kept` : "PDF attached",
        { description: `Fee schedule: ${money(feeTotal(fees))}` });
    } catch (e) { toast.error((e as Error).message); }
    finally { setUploading(false); }
  };

  const attach = async (f: File) => {
    const path = await uploadProposalSource(f);
    const next = await updateProposal(p.id, { source_pdf_path: path });
    qc.setQueryData(proposalKeys.one(p.id), next);
  };

  /* ---- the split ---- */
  const split = React.useRef<HTMLDivElement>(null);
  const [editW, setEditW] = React.useState<string>(() => { try { return localStorage.getItem(SPLIT_KEY) || "46%"; } catch { return "46%"; } });
  const drag = (e: React.PointerEvent) => {
    e.preventDefault();
    const el = e.currentTarget as HTMLElement;
    el.setPointerCapture(e.pointerId);
    const move = (ev: PointerEvent) => {
      const box = split.current!.getBoundingClientRect();
      setEditW(`${Math.min(Math.max(ev.clientX - box.left, 360 * uiScale()), box.width - 380 * uiScale())}px`);
    };
    const up = () => {
      el.removeEventListener("pointermove", move); el.removeEventListener("pointerup", up);
      try { localStorage.setItem(SPLIT_KEY, split.current!.style.getPropertyValue("--edit-w")); } catch { /* */ }
    };
    el.addEventListener("pointermove", move); el.addEventListener("pointerup", up);
  };

  /* ---- what's on the left ---- */
  const tabs: { id: Tab; label: string; n?: number }[] = pdfBacked
    ? [{ id: "client", label: "Client" }, { id: "feesheet", label: "Fee schedule", n: items.length }, { id: "versions", label: "Versions", n: versions.length }]
    : [...PARTS.map((pt) => ({ id: pt.id as Tab, label: pt.label, n: blocks.filter((b) => (b.part ?? "workplan") === pt.id).length })),
       { id: "versions", label: "Versions", n: versions.length }];

  const editorBody = tab === "versions" ? <VersionsPanel proposal={p} settings={settings} />
    : tab === "client" ? <RecipientPanel proposal={p} editable={editable} heading="Client" />
    : tab === "feesheet" ? (
      <div className="rounded-md border border-border bg-card p-4">
        <div className="mb-2 text-[0.6875rem] font-medium uppercase tracking-wide text-ink-faint">Fee schedule</div>
        <FeeEditor items={items} editable={feesEditable} onChange={(x) => { setItems(x); touched(); }} />
        <p className="mt-3 text-[0.75rem] text-ink-faint">Read from the PDF, and updated when you upload a new one. You can add, change or delete lines here{feesEditable ? "" : " until the proposal becomes a project"}. These lines set the project's budget when the proposal is converted, and become the Budget column of its invoices — worth checking against the PDF beside them.</p>
      </div>
    ) : (
      <BlockList key={tab} part={tab as Part} blocks={blocks} setBlocks={setBlocks} items={items} setItems={setItems}
        editable={editable} onDirty={touched}
        before={tab === "cover" ? <RecipientPanel proposal={p} editable={editable} heading="Addressed to" /> : undefined} />
    );

  const s = p.status as ProposalStatus;

  return (
    <div className="flex h-screen flex-col">
      {/* bar */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-border bg-bg px-5 py-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-1.5 text-[0.78125rem] text-ink-faint">
            <Link to="/projects" className="inline-flex items-center gap-1 hover:text-ink"><ArrowLeft className="size-3.5" />Projects</Link>
            {p.converted_project && <>·<Link to="/projects/$id" params={{ id: p.converted_project.id }} search={{ tab: "proposals" }} className="hover:text-ink">{p.converted_project.number}</Link></>}
            {p.client && <>·<Link to="/clients/$id" params={{ id: p.client.id }} className="hover:text-ink">{p.client.name}</Link></>}
            {p.source_pdf_path && <>·<button onClick={openSource} className="inline-flex items-center gap-1 hover:text-ink">{sourceName(p.source_pdf_path)}<ExternalLink className="size-3" /></button></>}
            ·<label className={cn("inline-flex items-center gap-1", s === "draft" && p.deadline && p.deadline < localISO() && "text-bad")} title="When it's due to the client">
              Deadline
              <input type="date" key={p.deadline ?? ""} defaultValue={p.deadline ?? ""}
                className="h-6 rounded border border-transparent bg-transparent px-1 text-[0.78125rem] hover:border-border focus:border-accent/50 focus:outline-none"
                onChange={(e) => { const v = e.target.value; if (v && v !== p.deadline) save.mutate({ id: p.id, patch: { deadline: v } }, { onSuccess: () => toast.success("Deadline saved"), onError: (er) => toast.error(er.message) }); }} />
            </label>
          </div>
          <h1 className="mt-0.5 flex items-center gap-2 truncate text-xl">
            {p.number && <span className="tabular-nums text-ink-faint">{p.number}</span>}
            <span className="truncate">{title || "Untitled proposal"}</span>
            <StatusBadge proposal status={p.status} />
            <button type="button" onClick={() => setTab("versions")} className="text-[0.8125rem] font-normal tabular-nums text-ink-faint hover:text-ink" title="Versions">v{p.version ?? 1}</button>
          </h1>
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          {dirty && <span className="text-[0.75rem] text-warn">Unsaved</span>}
          {(editable || dirty) && <Button variant="outline" size="sm" onClick={doSave} disabled={!dirty || save.isPending}><Save />Save</Button>}
          {pdfBacked
            ? <Button variant="outline" size="sm" onClick={openSource} disabled={!p.source_pdf_path}><ExternalLink />Open PDF</Button>
            : <Button variant="outline" size="sm" onClick={() => printProposal(live, settings)}><FileDown />Save as PDF</Button>}
          {s === "draft" && !pdfBacked && <Button variant="ghost" size="sm" title={`Keep this draft as version ${p.version ?? 1} and carry on as version ${(p.version ?? 1) + 1}`} onClick={keep} disabled={save.isPending}>Keep as v{p.version ?? 1}</Button>}
          {s === "draft" && <Button size="sm" onClick={() => setStatus("sent")}>Mark as pending</Button>}
          {s === "sent" && <>
            <Button size="sm" onClick={() => setStatus("accepted")}><Check />Accepted</Button>
            <Button variant="outline" size="sm" onClick={() => setStatus("declined")}>Declined</Button>
            {!pdfBacked && <Button variant="ghost" size="sm" title={`Start version ${(p.version ?? 1) + 1}`} onClick={() => setStatus("draft")}>Revise</Button>}
          </>}
          {s === "accepted" && !p.converted_project_id && <Button size="sm" onClick={() => setConverting(true)}>Convert to project</Button>}
          {s === "declined" && !pdfBacked && <Button variant="outline" size="sm" title={`Start version ${(p.version ?? 1) + 1}`} onClick={() => setStatus("draft")}>Revise</Button>}
          {pdfBacked && s !== "accepted" && (
            <label title={s === "draft" ? "Swap the PDF for this draft" : `Start version ${(p.version ?? 1) + 1} with a new PDF`}>
              <input type="file" accept="application/pdf,.pdf" hidden disabled={uploading}
                onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) uploadVersion(f); }} />
              <Button asChild variant={s === "draft" ? "outline" : "ghost"} size="sm">
                <span className={uploading ? "pointer-events-none opacity-60" : "cursor-pointer"}><FileUp />
                  {uploading ? "Uploading…" : s === "draft" ? (p.source_pdf_path ? "Replace PDF" : "Attach PDF") : "Upload new version"}</span>
              </Button>
            </label>
          )}
          {!pdfBacked && <Button variant="ghost" size="icon" title="Save as a template" onClick={() => setTemplating(true)}><LayoutTemplate /></Button>}
          <Button variant="ghost" size="icon" title="Delete proposal" onClick={remove}><Trash2 /></Button>
        </div>
      </div>

      {p.converted_project && (
        <div className="border-b border-border bg-ok-bg px-5 py-2 text-[0.8125rem] text-ok">
          Converted to project <Link className="font-medium underline" to="/projects/$id" params={{ id: p.converted_project.id }}>{p.converted_project.number}</Link>.
        </div>
      )}

      {/* phones: one pane at a time */}
      <div className="flex border-b border-border md:hidden">
        {(["edit", "preview"] as const).map((v) => (
          <button key={v} onClick={() => setMobileView(v)}
            className={cn("flex-1 py-2 text-sm", mobileView === v ? "border-b-2 border-accent font-medium" : "text-ink-soft")}>
            {v === "edit" ? "Edit" : "Preview"}
          </button>
        ))}
      </div>

      <div ref={split} className="flex min-h-0 flex-1" style={{ ["--edit-w" as string]: editW } as React.CSSProperties}>
        <div className={cn("min-h-0 overflow-y-auto md:w-[var(--edit-w)] md:shrink-0", mobileView === "edit" ? "w-full" : "hidden md:block")}>
          <div className="space-y-4 p-5">
            {/* title and dates */}
            {(
              <div className="grid gap-3 sm:grid-cols-[1fr_9.375rem]">
                <Field label="Project title">
                  <Input value={title} onChange={(e) => { setTitle(e.target.value); touched(); }} />
                </Field>
                <Field label="Valid until" className="hidden sm:block">
                  <div className="flex h-9 items-center text-sm text-ink-soft">{p.valid_until ? date(p.valid_until) : "1 year after sent"}</div>
                </Field>
              </div>
            )}

            <div className="flex flex-wrap gap-1 border-b border-border">
              {tabs.map((t) => (
                <button key={t.id} onClick={() => setTab(t.id)}
                  className={cn("-mb-px border-b-2 px-3 py-2 text-[0.8125rem] transition-colors",
                    tab === t.id ? "border-accent font-medium text-ink" : "border-transparent text-ink-soft hover:text-ink")}>
                  {t.label}{t.n ? <span className="ml-1.5 text-[0.6875rem] text-ink-faint">{t.n}</span> : null}
                </button>
              ))}
            </div>

            {editorBody}
          </div>
        </div>

        <div role="separator" aria-orientation="vertical" aria-label="Resize the editor" onPointerDown={drag}
             className="hidden w-1.5 shrink-0 cursor-col-resize bg-border/60 transition-colors hover:bg-accent/40 md:block" />

        <div className={cn("min-h-0 min-w-0 flex-1", mobileView === "preview" ? "block" : "hidden md:block")}>
          <Preview doc={live} settings={settings} sourcePath={p.source_pdf_path ?? null} pdfOnly={pdfBacked} onAttach={pdfBacked ? uploadVersion : attach} />
        </div>
      </div>

      {ask && <FeeChoiceDialog ask={ask} onPick={ask.answer} />}
      {converting && <ConvertDialog proposal={p} items={items} onClose={() => setConverting(false)} />}
      {templating && <SaveTemplateDialog proposal={p} blocks={blocks} items={items} onClose={() => setTemplating(false)} />}
    </div>
  );
}

/* This proposal's wording and fees as a reusable template. The client's name becomes
   {{client.name}} so the next proposal fills itself in. */
function SaveTemplateDialog({ proposal: p, blocks, items, onClose }: {
  proposal: Proposal; blocks: Block[]; items: LineItem[]; onClose: () => void;
}) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [name, setName] = React.useState(p.title ?? "");
  const [tokenise, setTokenise] = React.useState(true);
  const [busy, setBusy] = React.useState(false);
  const clientName = p.client?.name?.trim() ?? "";

  const go = async () => {
    if (!name.trim()) return toast.error("Give the template a name.");
    setBusy(true);
    const swap = (t?: string) => {
      if (!t || !tokenise || clientName.length < 3) return t;
      const re = new RegExp(clientName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "(?:[ \u00a0]+(?:Inc|Ltd|Limited|Corp|Co|LLC|LLP)\\.?)?", "gi");
      return t.replace(re, "{{client.name}}");
    };
    try {
      const t = await saveTemplate(null, {
        name: name.trim(),
        sections: blocks.map((b) => ({ ...b, heading: swap(b.heading), body: swap(b.body) })),
        default_line_items: items.map((li) => ({ ...li })),
      });
      qc.invalidateQueries({ queryKey: proposalKeys.templates });
      toast.success(`Template “${t.name}” saved`, { action: { label: "Open", onClick: () => navigate({ to: "/proposals/templates/$id", params: { id: t.id } }) } });
      onClose();
    } catch (e) { toast.error((e as Error).message); setBusy(false); }
  };

  return (
    <Dialog open onOpenChange={(v) => !v && onClose()} title="Save as template"
      description="Its wording, tables and fee lines become a starting point for new proposals."
      footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button onClick={go} disabled={busy}>{busy ? "Saving…" : "Save template"}</Button></>}>
      <div className="space-y-4">
        <Field label="Template name"><Input autoFocus value={name} onChange={(e) => setName(e.target.value)} /></Field>
        {clientName && <Checkbox checked={tokenise} onChange={(e) => setTokenise(e.target.checked)}
          label={<>Replace “{clientName}” with <code className="rounded bg-bg-alt px-1">{"{{client.name}}"}</code></>} />}
      </div>
    </Dialog>
  );
}

