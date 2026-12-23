// Pieces shared by the Employees and Payroll pages.
import * as React from "react";
import { cn } from "@/lib/utils";
import type { Period } from "@/lib/payroll";

export function Tabs<T extends string>({ value, options, onChange }: { value: T; options: [T, React.ReactNode][]; onChange: (v: T) => void }) {
  return (
    <div className="flex flex-wrap gap-1 border-b border-border">
      {options.map(([id, label]) => (
        <button key={id} onClick={() => onChange(id)} className={cn("-mb-px border-b-2 px-3 py-2 text-[0.84375rem]", value === id ? "border-accent font-medium" : "border-transparent text-ink-soft hover:text-ink")}>{label}</button>
      ))}
    </div>
  );
}

export function Stat({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="rounded-lg border border-border bg-card px-4 py-3">
      <div className="text-[0.75rem] font-medium text-ink-faint">{label}</div>
      <div className="mt-1 font-heading text-xl tabular-nums">{value}</div>
      {note && <div className="text-[0.75rem] text-ink-soft">{note}</div>}
    </div>
  );
}

export const Loading = () => <div className="h-64 animate-pulse rounded-lg border border-border bg-card" />;
export const Notice = ({ children }: { children: React.ReactNode }) => (
  <p className="rounded-md bg-warn-bg px-3 py-2 text-[0.8125rem] text-warn">{children}</p>
);

export const monthLabel = (month: string, style: "short" | "long" = "long") =>
  new Date(`${month}-01T00:00:00`).toLocaleDateString("en-CA", { month: style, year: "numeric" });
/* "Jan 1 to 15, 2027" */
export const periodLabel = (p: Period) => `${new Date(`${p.start}T00:00:00`).toLocaleDateString("en-CA", { month: "short" })} ${Number(p.start.slice(8))} to ${Number(p.end.slice(8))}, ${p.end.slice(0, 4)}`;
export const runPeriod = (r: { period_start: string; period_end: string }) => periodLabel({ start: r.period_start, end: r.period_end });
export const hoursLabel = (n: number) => `${n.toLocaleString("en-CA", { maximumFractionDigits: 2 })} h`;
