// The wage statement an employee gets each payday. It carries what section 27 of BC's
// Employment Standards Act asks for, and is one self-contained page: shown in a frame, and
// printed or saved as a PDF from that same frame.
import { date, money } from "@/lib/format";
import { deductionsOf, round2, taxOf } from "@/lib/payroll";
import type { Employee, PayItem } from "@/lib/data/payroll";
import { hoursLabel, runPeriod } from "./ui";

const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

export function statementHtml({ item, year, employee, employer }: {
  item: PayItem; year: PayItem[];                       // year: every payday so far this year, this one included
  employee: Pick<Employee, "full_name" | "job_title" | "address">;
  employer: { business_name: string | null; address: string | null };
}) {
  const ytd = (fn: (i: PayItem) => number) => round2(year.reduce((s, i) => s + Number(fn(i)), 0));
  const row = (label: string, detail: string, fn: (i: PayItem) => number, always = false) =>
    always || ytd(fn) ? `<tr><td>${esc(label)}</td><td>${esc(detail)}</td><td>${money(fn(item))}</td><td>${money(ytd(fn))}</td></tr>` : "";
  const total = (label: string, fn: (i: PayItem) => number) => `<tr class="total"><td colspan="2">${esc(label)}</td><td>${money(fn(item))}</td><td>${money(ytd(fn))}</td></tr>`;
  const vacationRate = item.regular + item.other ? Math.round(item.vacation / (item.regular + item.other) * 1000) / 10 : 0;

  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${esc(`Wage statement ${item.run.pay_date} ${employee.full_name}`)}</title><style>
    @page { size: letter; margin: 18mm; }
    body { font: 13px/1.5 Roboto, Helvetica, Arial, sans-serif; color: #1d1d1b; margin: 0; padding: 28px; }
    @media print { body { padding: 0; } }
    header, .who { display: flex; justify-content: space-between; gap: 24px; }
    h1 { font-size: 20px; margin: 0; } h2 { font-size: 13px; margin: 22px 0 4px; }
    .muted { color: #6b6b70; } .right { text-align: right; } .who { margin: 20px 0 4px; }
    table { width: 100%; border-collapse: collapse; }
    th { text-align: left; font-weight: 500; color: #6b6b70; font-size: 12px; }
    th, td { padding: 5px 0; border-bottom: 1px solid #e6e6e3; }
    th:nth-child(n+3), td:nth-child(n+3), .total td:nth-child(n+2) { text-align: right; font-variant-numeric: tabular-nums; width: 110px; }
    td:nth-child(2) { color: #6b6b70; } .total td { font-weight: 600; color: #1d1d1b; }
    .net { display: flex; justify-content: space-between; margin-top: 22px; padding: 12px 14px; background: #f3f3ef; border-radius: 6px; font-size: 16px; font-weight: 600; }
  </style></head><body>
    <header><div><strong>${esc(employer.business_name || "Tipolo Design Studio")}</strong><div class="muted">${esc(employer.address)}</div></div>
      <div class="right"><h1>Wage statement</h1><div class="muted">Paid ${esc(date(item.run.pay_date))}</div></div></header>
    <div class="who"><div><strong>${esc(employee.full_name)}</strong><div class="muted">${esc(employee.job_title)}</div><div class="muted">${esc(employee.address)}</div></div>
      <div class="right"><div class="muted">Pay period</div>${esc(runPeriod(item.run))}</div></div>
    <h2>Earnings</h2>
    <table><thead><tr><th>Item</th><th>How it's worked out</th><th>This pay</th><th>Year to date</th></tr></thead><tbody>
      ${row("Regular wages", `${hoursLabel(item.hours)} at ${money(item.rate)} an hour`, (i) => i.regular, true)}
      ${row("Other pay", item.other ? item.other_note ?? "" : "", (i) => i.other)}
      ${row("Vacation pay", item.vacation ? `${vacationRate}% of wages` : "", (i) => i.vacation, true)}
      ${total("Gross pay", (i) => i.gross)}
    </tbody></table>
    <h2>Deductions</h2>
    <table><thead><tr><th>Item</th><th>Purpose</th><th>This pay</th><th>Year to date</th></tr></thead><tbody>
      ${row("Income tax", "Federal and BC", taxOf, true)}
      ${row("CPP", "Canada Pension Plan", (i) => i.cpp, true)}
      ${row("CPP2", "Second additional Canada Pension Plan", (i) => i.cpp2)}
      ${row("EI", "Employment Insurance", (i) => i.ei)}
      ${total("Total deductions", deductionsOf)}
    </tbody></table>
    <div class="net"><span>Net pay</span><span>${money(item.net)}</span></div>
    <p class="muted">Overtime wage rate: ${money(item.rate * 1.5)} an hour. Any overtime is listed under Other pay with its hours. No time bank is kept.</p>
  </body></html>`;
}
