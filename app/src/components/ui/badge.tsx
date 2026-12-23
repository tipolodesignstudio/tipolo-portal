import * as React from "react";
import { cn } from "@/lib/utils";
import { STATUS, type Tone } from "@/lib/format";

const TONES: Record<Tone | "accent", string> = {
  grey: "bg-bg-alt text-ink-soft",
  amber: "bg-warn-bg text-warn",
  green: "bg-ok-bg text-ok",
  red: "bg-bad-bg text-bad",
  blue: "bg-info-bg text-info",
  teal: "bg-teal-bg text-teal",
  orange: "bg-orange-bg text-orange",
  accent: "bg-accent/10 text-accent",
};

export function Badge({ tone = "grey", className, ...props }:
  React.HTMLAttributes<HTMLSpanElement> & { tone?: Tone | "accent" }) {
  return (
    <span
      className={cn("inline-flex items-center gap-1.5 whitespace-nowrap rounded-md px-1.5 py-0 text-[0.75rem] font-medium leading-5 before:size-1.5 before:shrink-0 before:rounded-full before:bg-current before:opacity-80 before:content-['']", TONES[tone], className)}
      {...props}
    />
  );
}

// a proposal that's been sent reads "In with client"; an invoice that's been sent stays "Sent"
const PROPOSAL_LABEL: Record<string, string> = { sent: "In with client" };
export function StatusBadge({ status, proposal }: { status: string | null | undefined; proposal?: boolean }) {
  if (!status) return null;
  const base = STATUS[status] ?? { label: status, tone: "grey" as Tone };
  const s = proposal && PROPOSAL_LABEL[status] ? { ...base, label: PROPOSAL_LABEL[status] } : base;
  return <Badge tone={s.tone}>{s.label}</Badge>;
}
