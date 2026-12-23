// Payroll: gross to net for one employee on one payday, by the CRA's own method
// (T4127 Payroll Deductions Formulas, option 1), for an employee working in BC.
// The rates themselves are data (payroll_rates), so a new year needs no code.

export type Bracket = { from: number; rate: number };      // the rate on income over `from`
export type Rates = {
  cpp: { rate: number; baseRate: number; exemption: number; ympe: number };   // baseRate: the part that's a tax credit
  cpp2: { rate: number; yampe: number };
  ei: { rate: number; employer: number; maxInsurable: number };   // employer: times the employee's premium
  // the basic amount falls from `basic` to `basicMin` across the second-highest bracket
  federal: { brackets: Bracket[]; basic: number; basicMin: number; employment: number };
  bc: { brackets: Bracket[]; basic: number; reduction: number; reductionFrom: number; reductionRate: number };
};

export const PERIODS = 24;                       // twice a month
export const round2 = (n: number) => Math.sign(n) * Math.round((Math.abs(n) + 1e-9) * 100) / 100;
const cap = (n: number, max: number) => Math.max(0, Math.min(n, max));

export type Terms = {                             // from the employee's profile
  hourly_rate: number; vacation_pct: number;
  td1_federal: number | null; td1_bc: number | null;   // null: the basic amount only
  extra_tax: number; ei_insurable: boolean;
};
export type YearToDate = { gross: number; cpp: number; cpp2: number; ei: number; pensionable: number; insurable: number };
export type Pay = {
  hours: number; rate: number; regular: number; other: number; vacation: number; gross: number;
  federal_tax: number; bc_tax: number; extra_tax: number; cpp: number; cpp2: number; ei: number; net: number;
  cpp_employer: number; cpp2_employer: number; ei_employer: number; pensionable: number; insurable: number;
};

/* The most an employee can be charged in a year. */
export const yearlyMax = (r: Rates) => ({
  cpp: round2((r.cpp.ympe - r.cpp.exemption) * r.cpp.rate),
  cppBase: round2((r.cpp.ympe - r.cpp.exemption) * r.cpp.baseRate),
  cpp2: round2((r.cpp2.yampe - r.cpp.ympe) * r.cpp2.rate),
  ei: round2(r.ei.maxInsurable * r.ei.rate),
});

// rate × income − K, where K takes back what the lower brackets saved. The CRA publishes K
// rounded to the dollar, so it's rounded here too.
const tax = (income: number, brackets: Bracket[]) => {
  let k = 0, rate = brackets[0].rate;
  for (const b of brackets.slice(1)) {
    if (income < b.from) break;
    k += (b.rate - rate) * b.from;
    rate = b.rate;
  }
  return rate * income - Math.round(k);
};
export function federalBasic(income: number, f: Rates["federal"]) {
  const [from, to] = f.brackets.slice(-2).map((b) => b.from);
  if (income <= from) return f.basic;
  if (income >= to) return f.basicMin;
  return round2(f.basic - (income - from) * (f.basic - f.basicMin) / (to - from));
}

export function calculatePay(input: { hours: number; other?: number }, t: Terms, ytd: YearToDate, r: Rates): Pay {
  const max = yearlyMax(r);
  const regular = round2(input.hours * t.hourly_rate);
  const other = round2(input.other ?? 0);
  const vacation = round2((regular + other) * t.vacation_pct / 100);      // vacation pay is owed on all wages
  const gross = round2(regular + other + vacation);

  // CPP: the yearly exemption is spread over the paydays, its third decimal dropped
  const exemption = Math.floor(r.cpp.exemption / PERIODS * 100 + 1e-6) / 100;
  const cpp = round2(cap(r.cpp.rate * (gross - exemption), max.cpp - ytd.cpp));
  const over = ytd.pensionable + gross - Math.max(ytd.pensionable, r.cpp.ympe);
  const cpp2 = round2(cap(r.cpp2.rate * over, max.cpp2 - ytd.cpp2));
  const ei = t.ei_insurable ? round2(cap(r.ei.rate * gross, max.ei - ytd.ei)) : 0;
  const insurable = t.ei_insurable ? round2(cap(gross, r.ei.maxInsurable - ytd.insurable)) : 0;

  // income tax: this pay as if it were earned all year, taxed, then divided back
  const basePart = r.cpp.baseRate / r.cpp.rate;             // the rest of CPP is a deduction, not a credit
  const income = Math.max(0, PERIODS * (gross - cpp * (1 - basePart) - cpp2));
  const cppYear = ytd.cpp + cpp >= max.cpp ? max.cppBase : Math.min(PERIODS * cpp * basePart, max.cppBase);
  const eiYear = t.ei_insurable ? (ytd.ei + ei >= max.ei ? max.ei : Math.min(PERIODS * ei, max.ei)) : 0;

  const f = r.federal;
  const federal = Math.max(0, tax(income, f.brackets)
    - f.brackets[0].rate * ((t.td1_federal ?? federalBasic(income, f)) + cppYear + eiYear + Math.min(income, f.employment)));
  const b = r.bc;
  const beforeReduction = Math.max(0, tax(income, b.brackets) - b.brackets[0].rate * ((t.td1_bc ?? b.basic) + cppYear + eiYear));
  const reduction = cap(b.reduction - Math.max(0, income - b.reductionFrom) * b.reductionRate, beforeReduction);
  const provincial = beforeReduction - reduction;

  const both = round2((federal + provincial) / PERIODS);    // rounded once, as the CRA does
  const federal_tax = Math.min(both, round2(federal / PERIODS));
  const bc_tax = round2(both - federal_tax);
  const extra_tax = gross > 0 ? round2(Math.min(t.extra_tax, Math.max(0, gross - cpp - cpp2 - ei - both))) : 0;

  return {
    hours: input.hours, rate: t.hourly_rate, regular, other, vacation, gross,
    federal_tax, bc_tax, extra_tax, cpp, cpp2, ei,
    net: round2(gross - federal_tax - bc_tax - extra_tax - cpp - cpp2 - ei),
    cpp_employer: cpp, cpp2_employer: cpp2, ei_employer: round2(ei * r.ei.employer),
    pensionable: gross, insurable,
  };
}

/* ---- pay periods: the 1st to the 15th, and the 16th to the end of the month ---- */
export type Period = { start: string; end: string };
const pad = (n: number) => String(n).padStart(2, "0");
const lastDay = (y: number, m: number) => new Date(y, m, 0).getDate();     // m from 1
export function periodOf(iso: string): Period {
  const [y, m, d] = iso.split("-").map(Number);
  const month = iso.slice(0, 7);
  return d <= 15 ? { start: `${month}-01`, end: `${month}-15` } : { start: `${month}-16`, end: `${month}-${pad(lastDay(y, m))}` };
}
export function addDays(iso: string, n: number) {
  const [y, m, d] = iso.split("-").map(Number);
  const t = new Date(y, m - 1, d + n);
  return `${t.getFullYear()}-${pad(t.getMonth() + 1)}-${pad(t.getDate())}`;
}
export const nextPeriod = (p: Period) => periodOf(addDays(p.end, 1));
export function periodsBetween(from: string, to: string) {
  const out: Period[] = [];
  for (let p = periodOf(from); p.start <= to; p = nextPeriod(p)) out.push(p);
  return out;
}

/* A month's deductions are due at the CRA by the 15th of the next one; if that's a weekend,
   the next Monday counts as on time. */
export function remittanceDue(month: string) {
  const [y, m] = month.split("-").map(Number);
  const t = new Date(y, m, 15);
  const roll = t.getDay() === 6 ? 2 : t.getDay() === 0 ? 1 : 0;
  return addDays(`${t.getFullYear()}-${pad(t.getMonth() + 1)}-15`, roll);
}

type Amounts = Pick<Pay, "federal_tax" | "bc_tax" | "extra_tax" | "cpp" | "cpp2" | "ei" | "cpp_employer" | "cpp2_employer" | "ei_employer">;
export const taxOf = (p: Pick<Pay, "federal_tax" | "bc_tax" | "extra_tax">) => round2(p.federal_tax + p.bc_tax + p.extra_tax);
export const deductionsOf = (p: Amounts) => round2(taxOf(p) + p.cpp + p.cpp2 + p.ei);
export const employerOf = (p: Amounts) => round2(p.cpp_employer + p.cpp2_employer + p.ei_employer);
export const remittanceOf = (p: Amounts) => round2(deductionsOf(p) + employerOf(p));
