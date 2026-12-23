// The year's vehicle log, as the CRA asks for it: odometer readings, total and business
// kilometres, and each trip's date, destination, purpose and distance.
import { date, localISO, money } from "@/lib/format";
import type { Trip } from "@/lib/data/trips";
import type { Kilometres, Reading } from "@/lib/vehicle";

const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const km = (n: number) => `${n.toLocaleString("en-CA", { maximumFractionDigits: 1 })} km`;

/* The day a trip was entered, if that was more than a week after it. */
export function enteredLater(t: Pick<Trip, "trip_date" | "created_at">) {
  const day = localISO(new Date(t.created_at));
  return (Date.parse(day) - Date.parse(t.trip_date)) / 864e5 > 7 ? day : null;
}

export function vehicleReportHtml({ year, trips, readings, km: k, costs, business }: {
  year: number; trips: Trip[]; readings: Reading[]; km: Kilometres; business: string | null;
  costs: { shared: number; share: number; direct: number };
}) {
  const rows = [...trips].sort((a, b) => a.trip_date.localeCompare(b.trip_date));
  const used = readings.filter((r) => r.read_on.startsWith(String(year)) || r === k.from).sort((a, b) => a.read_on.localeCompare(b.read_on));
  const logged = rows.reduce((n, t) => n + Number(t.km), 0);
  const late = rows.some(enteredLater);
  const line = (label: string, value: string) => `<tr><td>${esc(label)}</td><td class="n">${esc(value)}</td></tr>`;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${esc(`Vehicle log ${year}`)}</title><style>
    @page { size: letter; margin: 16mm; }
    body { font: 12px/1.45 Roboto, Helvetica, Arial, sans-serif; color: #1d1d1b; margin: 0; padding: 28px; }
    @media print { body { padding: 0; } }
    h1 { font-size: 20px; margin: 0; } h2 { font-size: 13px; margin: 22px 0 4px; } .muted { color: #6b6b70; }
    table { width: 100%; border-collapse: collapse; } thead { display: table-header-group; } tr { break-inside: avoid; }
    th { text-align: left; font-weight: 500; color: #6b6b70; } th, td { padding: 5px 12px 5px 0; border-bottom: 1px solid #e6e6e3; vertical-align: top; }
    .n { text-align: right; white-space: nowrap; padding-right: 0; font-variant-numeric: tabular-nums; } .d { white-space: nowrap; } .p { white-space: pre-line; } .total td { font-weight: 600; }
  </style></head><body>
    <h1>Vehicle log, ${year}</h1><div class="muted">${esc(business || "Tipolo Design Studio")}</div>
    <h2>Summary</h2><table><tbody>
      ${line("Period", k.from && k.to ? `${date(k.from.read_on)} to ${date(k.to.read_on)}` : "Needs two odometer readings")}
      ${line("Total driven", k.driven != null ? km(k.driven) : "")}
      ${line("Business driving", km(k.business))}
      ${line("Business use", k.share != null ? `${(k.share * 100).toFixed(1)}%` : "")}
      ${line("Lease, insurance, gas and servicing paid", money(costs.shared))}
      ${line("Business share of those", k.share != null ? money(costs.share) : "")}
      ${line("Business parking, in full", money(costs.direct))}
    </tbody></table>
    <h2>Odometer readings</h2><table><thead><tr><th>Date</th><th>Source</th><th class="n">Reading</th></tr></thead><tbody>
      ${used.map((r) => `<tr><td class="d">${esc(date(r.read_on))}</td><td>${esc(r.note)}</td><td class="n">${km(Number(r.km))}</td></tr>`).join("")}
    </tbody></table>
    <h2>Business trips</h2><table><thead><tr><th>Date</th><th>From and to</th><th>Purpose</th><th class="n">Distance</th></tr></thead><tbody>
      ${rows.map((t) => { const later = enteredLater(t); return `<tr><td class="d">${esc(date(t.trip_date))}${later ? "*" : ""}</td>
        <td>${esc([t.trip_from, t.trip_to].filter(Boolean).join(" to "))}${t.round_trip ? ", and back" : ""}</td>
        <td class="p">${esc([t.description, t.project && [t.project.number, t.project.title].filter(Boolean).join(" ")].filter(Boolean).join("\n"))}${later ? `<div class="muted">Entered ${esc(date(later))}</div>` : ""}</td>
        <td class="n">${km(Number(t.km))}</td></tr>`; }).join("")}
      <tr class="total"><td colspan="3">${rows.length} trips</td><td class="n">${km(logged)}</td></tr>
    </tbody></table>
    ${late ? `<p class="muted">* Entered more than a week after the trip.</p>` : ""}
    ${logged > k.business ? `<p class="muted">${km(logged - k.business)} was driven outside the dates of the readings, so it isn't in the business use above.</p>` : ""}
  </body></html>`;
}
