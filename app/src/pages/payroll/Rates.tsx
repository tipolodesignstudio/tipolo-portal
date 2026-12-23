// The year's tax, CPP and EI figures. Only what the CRA publishes is typed in; yearly
// maximums are worked out and shown, to check against the CRA's own.
import * as React from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field, Select } from "@/components/ui/fields";
import { EmptyState } from "@/components/ui/data-table";
import { date, money } from "@/lib/format";
import { yearlyMax, type Bracket, type Rates } from "@/lib/payroll";
import { payrollKeys, saveRates, type RateYear } from "@/lib/data/payroll";
import { Notice } from "./ui";

const GUIDE = "https://www.canada.ca/en/revenue-agency/services/forms-publications/payroll/t4127-payroll-deductions-formulas.html";
type Unit = "$" | "%" | "x";
type Group = "cpp" | "cpp2" | "ei" | "federal" | "bc";
const FIELDS: { group: Group; key: string; label: string; unit: Unit; section: string }[] = [
  { section: "CPP and EI", group: "cpp", key: "rate", label: "CPP rate", unit: "%" },
  { section: "CPP and EI", group: "cpp", key: "baseRate", label: "Base CPP rate (table 8.4)", unit: "%" },
  { section: "CPP and EI", group: "cpp", key: "exemption", label: "CPP yearly exemption", unit: "$" },
  { section: "CPP and EI", group: "cpp", key: "ympe", label: "Maximum pensionable earnings (YMPE)", unit: "$" },
  { section: "CPP and EI", group: "cpp2", key: "rate", label: "CPP2 rate", unit: "%" },
  { section: "CPP and EI", group: "cpp2", key: "yampe", label: "CPP2 earnings ceiling (YAMPE)", unit: "$" },
  { section: "CPP and EI", group: "ei", key: "rate", label: "EI rate", unit: "%" },
  { section: "CPP and EI", group: "ei", key: "maxInsurable", label: "Maximum insurable earnings", unit: "$" },
  { section: "CPP and EI", group: "ei", key: "employer", label: "Employer EI, times the employee's", unit: "x" },
  { section: "Federal tax", group: "federal", key: "basic", label: "Basic personal amount", unit: "$" },
  { section: "Federal tax", group: "federal", key: "basicMin", label: "Basic amount at top incomes", unit: "$" },
  { section: "Federal tax", group: "federal", key: "employment", label: "Canada employment amount", unit: "$" },
  { section: "BC tax", group: "bc", key: "basic", label: "Basic personal amount", unit: "$" },
  { section: "BC tax", group: "bc", key: "reduction", label: "Tax reduction", unit: "$" },
  { section: "BC tax", group: "bc", key: "reductionFrom", label: "Reduction shrinks above", unit: "$" },
  { section: "BC tax", group: "bc", key: "reductionRate", label: "Reduction shrinks by", unit: "%" },
];
const show = (n: number, unit: Unit) => String(unit === "%" ? Math.round(n * 1e6) / 1e4 : n);
const read = (v: string, unit: Unit) => (v.trim() === "" ? NaN : unit === "%" ? Math.round(Number(v) * 1e4) / 1e6 : Number(v));

type Form = { source: string; values: Record<string, string>; federal: [string, string][]; bc: [string, string][] };
const toForm = (r: RateYear): Form => {
  const brackets = (b: Bracket[]) => b.map((x): [string, string] => [show(x.from, "$"), show(x.rate, "%")]);
  return {
    source: r.source ?? "", federal: brackets(r.rates.federal.brackets), bc: brackets(r.rates.bc.brackets),
    values: Object.fromEntries(FIELDS.map((f) => [`${f.group}.${f.key}`, show((r.rates[f.group] as unknown as Record<string, number>)[f.key], f.unit)])),
  };
};
function toRates(f: Form): Rates | string {
  const out: Record<Group, Record<string, unknown>> = { cpp: {}, cpp2: {}, ei: {}, federal: {}, bc: {} };
  for (const x of FIELDS) {
    const n = read(f.values[`${x.group}.${x.key}`], x.unit);
    if (!(n >= 0)) return `Check “${x.label}”.`;
    out[x.group][x.key] = n;
  }
  for (const k of ["federal", "bc"] as const) {
    const list = f[k].map(([from, rate]) => ({ from: read(from, "$"), rate: read(rate, "%") }));
    if (list[0].from !== 0 || list.some((b, i) => !(b.rate > 0 && b.rate < 1) || (i > 0 && !(b.from > list[i - 1].from)))) return `Check the ${k === "bc" ? "BC" : "federal"} brackets: they start at 0 and go up.`;
    out[k].brackets = list;
  }
  return out as unknown as Rates;
}

export function RatesTab({ rates }: { rates: RateYear[] }) {
  const [at, setAt] = React.useState(rates[0]?.effective_from ?? "");
  const [draft, setDraft] = React.useState<RateYear | null>(null);
  const current = draft ?? rates.find((r) => r.effective_from === at) ?? rates[0];
  if (!current) return <EmptyState title="No rates yet">The payroll setup adds the first year.</EmptyState>;
  const next = `${Number(rates[0].effective_from.slice(0, 4)) + 1}-01-01`;
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-3">
        <Select className="w-52" aria-label="Rates from" value={draft ? "draft" : current.effective_from} onChange={(e) => { setDraft(null); setAt(e.target.value); }}>
          {draft && <option value="draft">New, from {date(draft.effective_from)}</option>}
          {rates.map((r) => <option key={r.effective_from} value={r.effective_from}>From {date(r.effective_from)}</option>)}
        </Select>
        <a className="text-[0.8125rem] text-accent hover:underline" href={GUIDE} target="_blank" rel="noreferrer">CRA payroll formulas (T4127)</a>
        {!draft && <Button className="ml-auto" variant="outline" size="sm" onClick={() => setDraft({ ...rates[0], effective_from: next, source: "" })}><Plus />Add {next.slice(0, 4)} rates</Button>}
      </div>
      {draft && <Notice>These start as a copy of the last year's. Replace each figure with the new one from the CRA's guide, then save.</Notice>}
      <RatesForm key={draft ? "draft" : current.effective_from} value={current} isNew={!!draft} onDone={() => { setAt(current.effective_from); setDraft(null); }} onCancel={() => setDraft(null)} />
    </div>
  );
}

function RatesForm({ value, isNew, onDone, onCancel }: { value: RateYear; isNew: boolean; onDone: () => void; onCancel: () => void }) {
  const qc = useQueryClient();
  const [from, setFrom] = React.useState(value.effective_from);
  const [f, setF] = React.useState(() => toForm(value));
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState("");
  const parsed = toRates(f);
  const max = typeof parsed === "string" ? null : yearlyMax(parsed);
  const save = async () => {
    if (typeof parsed === "string") return setError(parsed);
    if (!from) return setError("Enter the date these start.");
    if (!f.source.trim()) return setError("Note where the figures came from, such as the guide's edition.");
    setBusy(true); setError("");
    try { await saveRates({ effective_from: from, source: f.source.trim(), rates: parsed }, isNew); await qc.invalidateQueries({ queryKey: payrollKeys.all }); toast.success("Rates saved"); onDone(); }
    catch (e) { setError((e as Error).message); }
    setBusy(false);
  };
  const bracket = (k: "federal" | "bc", i: number, j: 0 | 1, v: string) => setF((x) => ({ ...x, [k]: x[k].map((b, n) => (n === i ? (j ? [b[0], v] : [v, b[1]]) : b)) }));

  return (
    <div className="space-y-5">
      <div className="grid gap-5 lg:grid-cols-3">
        {["CPP and EI", "Federal tax", "BC tax"].map((section) => {
          const k = section === "Federal tax" ? "federal" as const : section === "BC tax" ? "bc" as const : null;
          return (
            <section key={section} className="space-y-3 rounded-lg border border-border bg-card p-4">
              <h2 className="text-base">{section}</h2>
              {FIELDS.filter((x) => x.section === section).map((x) => {
                const id = `${x.group}.${x.key}`;
                return (
                  <label key={id} className="flex items-center justify-between gap-3 text-[0.8125rem] text-ink-soft">{x.label}{x.unit !== "x" && ` (${x.unit})`}
                    <Input type="number" min="0" step="any" className="h-8 w-28 shrink-0 text-right tabular-nums" value={f.values[id]} onChange={(e) => setF((y) => ({ ...y, values: { ...y.values, [id]: e.target.value } }))} />
                  </label>
                );
              })}
              {k ? <div className="space-y-1.5 border-t border-border pt-3">
                <div className="flex justify-between text-[0.75rem] font-medium text-ink-faint"><span>Income over ($)</span><span>Rate (%)</span></div>
                {f[k].map((b, i) => <div key={i} className="flex justify-between gap-3">
                  <Input type="number" min="0" step="any" disabled={i === 0} aria-label={`${section} bracket ${i + 1} from`} className="h-8 w-32 tabular-nums" value={b[0]} onChange={(e) => bracket(k, i, 0, e.target.value)} />
                  <Input type="number" min="0" step="any" aria-label={`${section} bracket ${i + 1} rate`} className="h-8 w-28 text-right tabular-nums" value={b[1]} onChange={(e) => bracket(k, i, 1, e.target.value)} />
                </div>)}
              </div> : max && <p className="border-t border-border pt-3 text-[0.8125rem] text-ink-soft">The most an employee pays in a year: CPP {money(max.cpp)}, CPP2 {money(max.cpp2)}, EI {money(max.ei)}. Check these against the CRA's guide.</p>}
            </section>
          );
        })}
      </div>
      <div className="flex flex-wrap items-end gap-4">
        <Field label="In force from"><Input type="date" className="w-44" disabled={!isNew} value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
        <Field label="Source" className="min-w-72 flex-1"><Input value={f.source} onChange={(e) => setF((x) => ({ ...x, source: e.target.value }))} placeholder="CRA T4127, edition and date" /></Field>
        {isNew && <Button variant="ghost" onClick={onCancel}>Cancel</Button>}
        <Button onClick={save} disabled={busy}>{busy ? "Saving…" : "Save rates"}</Button>
      </div>
      {error && <p className="text-sm text-bad">{error}</p>}
      <p className="text-[0.8125rem] text-ink-soft">Changing rates affects pay runs recorded from now on. Past ones keep the amounts they were paid with.</p>
    </div>
  );
}
