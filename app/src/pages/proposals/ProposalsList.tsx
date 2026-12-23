import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import type { ColumnDef } from "@tanstack/react-table";
import { ExternalLink, FileText, FileUp, HardDrive, LayoutTemplate, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { StatusBadge } from "@/components/ui/badge";
import { Segmented } from "@/components/ui/fields";
import { DataTable, EmptyState } from "@/components/ui/data-table";
import { date, localISO, money } from "@/lib/format";
import { cn } from "@/lib/utils";
import { proposalsQuery, type Proposal } from "@/lib/data/proposals";
import { NewProposalDialog } from "./NewProposalDialog";

type StatusFilter = "" | "draft" | "sent" | "accepted" | "declined";

const columns: ColumnDef<Proposal, unknown>[] = [
  {
    id: "number", header: "No.", accessorFn: (p) => p.number ?? "", meta: { className: "w-20" },
    cell: ({ getValue }) => <span className="tabular-nums text-ink-faint">{(getValue() as string) || "—"}</span>,
  },
  {
    id: "version", header: "Version", accessorFn: (p) => p.version ?? 1, meta: { className: "w-16" },
    cell: ({ getValue }) => <span className="tabular-nums text-[0.8125rem] text-ink-soft">v{getValue() as number}</span>,
  },  {
    id: "title", header: "Proposal", accessorFn: (p) => p.title, meta: { className: "w-px whitespace-nowrap" },
    cell: ({ row: { original: p } }) => (
      <div className="flex items-center gap-1.5 font-medium text-ink">
        {p.title}
        {p.doc_mode === "pdf" && <span title="Imported PDF" className="text-ink-faint"><FileText className="size-3.5" /></span>}
      </div>
    ),
  },

  {
    id: "client", header: "Client", accessorFn: (p) => p.client?.name ?? "", meta: { className: "w-64" },
    cell: ({ getValue }) => <span className="text-[0.8125rem] text-ink-soft">{(getValue() as string) || "—"}</span>,
  },
  {
    id: "subtotal", header: "Fee", accessorFn: (p) => Number(p.subtotal) || 0, meta: { align: "right", className: "w-32" },
    cell: ({ getValue }) => money(getValue() as number),
  },
  {
    id: "deadline", header: "Deadline", accessorFn: (p) => p.deadline ?? "", meta: { className: "w-28" },
    cell: ({ row: { original: p } }) => {
      if (!p.deadline) return <span className="text-ink-faint">—</span>;
      const late = p.status === "draft" && p.deadline < localISO();
      return <span className={cn("whitespace-nowrap text-[0.8125rem]", late ? "font-medium text-bad" : "text-ink-soft")} title={late ? "Past the deadline" : undefined}>{date(p.deadline)}</span>;
    },
  },
  {
    id: "sent", header: "Date sent", accessorFn: (p) => p.sent_date ?? "", meta: { className: "w-28" },
    cell: ({ getValue }) => <span className="whitespace-nowrap text-[0.8125rem] text-ink-soft">{getValue() ? date(getValue() as string) : "—"}</span>,
  },
  {
    id: "valid", header: "Valid until", accessorFn: (p) => p.valid_until ?? "", meta: { className: "w-28" },
    cell: ({ getValue }) => <span className="whitespace-nowrap text-[0.8125rem] text-ink-soft">{getValue() ? date(getValue() as string) : "—"}</span>,
  },
  {
    id: "status", header: "Status", accessorFn: (p) => p.status, meta: { className: "w-28" },
    cell: ({ row: { original: p } }) => <StatusBadge proposal status={p.status} />,
  },
  {
    id: "project", header: "Project", accessorFn: (p) => p.converted_project?.number ?? "", meta: { className: "w-20" },
    cell: ({ row: { original: p } }) => p.converted_project
      ? <a href={`/projects/${p.converted_project.id}`} target="_blank" rel="noopener" title={`Open project ${p.converted_project.number ?? ""} in a new tab`}
          onClick={(e) => e.stopPropagation()} className="inline-grid size-7 place-items-center rounded text-ink-soft hover:bg-bg-alt hover:text-accent"><ExternalLink className="size-3.5" /></a>
      : <span className="text-ink-faint">—</span>,
  },
];

export function ProposalsList() {
  const navigate = useNavigate();
  const [status, setStatus] = React.useState<StatusFilter>("");
  const [creating, setCreating] = React.useState(false);
  const { data: rows = [], isLoading, error } = useQuery({ ...proposalsQuery(status), placeholderData: (p) => p });

  const open = rows.filter((p) => p.status === "draft" || p.status === "sent");
  const pipeline = open.reduce((s, p) => s + Number(p.subtotal || 0), 0);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl">Proposals</h1>
          <p className="mt-1 text-sm text-ink-soft">
            {isLoading ? "Loading…" : status ? `${rows.length} ${status}` : `${open.length} open · ${money(pipeline)} in the pipeline`}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" asChild><Link to="/proposals/templates"><LayoutTemplate />Templates</Link></Button>
          <Button variant="outline" asChild><Link to="/proposals/import"><FileUp />Import PDF</Link></Button>
          <Button variant="outline" asChild><Link to="/proposals/from-drive"><HardDrive />From Drive</Link></Button>
          <Button onClick={() => setCreating(true)}><Plus />New proposal</Button>
        </div>
      </div>

      <Segmented value={status} onChange={setStatus} options={[
        { value: "", label: "All" }, { value: "draft", label: "Draft" }, { value: "sent", label: "In with client" },
        { value: "accepted", label: "Accepted" }, { value: "declined", label: "Declined" },
      ]} />

      {error ? <EmptyState title="Couldn't load proposals">{(error as Error).message}</EmptyState>
        : isLoading ? <div className="h-64 animate-pulse rounded-lg border border-border bg-card" />
        : (
          <DataTable name="proposals" data={rows} columns={columns}
            onRowClick={(p) => navigate({ to: "/proposals/$id", params: { id: p.id } })}
            empty={<EmptyState title={status ? `No ${status} proposals` : "No proposals yet"}>
              Every project starts as a proposal. <button className="text-accent underline" onClick={() => setCreating(true)}>Write one</button>
              {" "}or <Link to="/proposals/import" className="text-accent underline">import a PDF</Link>.
            </EmptyState>} />
        )}

      <NewProposalDialog open={creating} onOpenChange={setCreating} />
    </div>
  );
}
