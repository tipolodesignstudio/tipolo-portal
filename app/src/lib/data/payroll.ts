// Employees, their timesheets, and payroll. The database limits what each person gets back:
// a payroll admin sees everyone, an employee only themselves.
import * as React from "react";
import { queryOptions, useQuery } from "@tanstack/react-query";
import { supabase } from "@/lib/supabase";
import type { Json, Tables, TablesInsert } from "@/lib/database.types";
import { unwrap } from "@/lib/data/books";
import { useAuth } from "@/lib/auth";
import { NAV } from "@/lib/nav";
import type { Pay, Rates, YearToDate } from "@/lib/payroll";

export type Employee = Tables<"employees">;
export type Timesheet = Tables<"employee_timesheets">;
export type PayRun = Tables<"pay_runs">;
export type PayItem = Tables<"pay_items"> & { run: Pick<PayRun, "id" | "period_start" | "period_end" | "pay_date"> };
export type Remittance = Tables<"payroll_remittances">;
export type RateYear = { effective_from: string; source: string | null; rates: Rates };

export const payrollKeys = {
  all: ["payroll"] as const,
  role: (uid: string) => ["payroll", "role", uid] as const,
  employees: ["payroll", "employees"] as const,
  timesheets: ["payroll", "timesheets"] as const,
  items: ["payroll", "items"] as const,
  runs: ["payroll", "runs"] as const,
  remittances: ["payroll", "remittances"] as const,
  rates: ["payroll", "rates"] as const,
};

/* ---- who's signed in ---- */
const roleQuery = (uid: string) => queryOptions({
  queryKey: payrollKeys.role(uid),
  enabled: !!uid,
  staleTime: 5 * 60_000,
  queryFn: async () => {
    const [admin, self] = await Promise.all([
      supabase.from("payroll_admins").select("user_id").eq("user_id", uid).then(unwrap),
      supabase.from("employees").select("id").eq("user_id", uid).then(unwrap),
    ]);
    return { admin: admin.length > 0, employeeId: self[0]?.id ?? null };
  },
});
export function usePayrollRole() {
  const { session } = useAuth();
  const { data, isLoading, error } = useQuery(roleQuery(session?.user.id ?? ""));
  return { admin: data?.admin ?? false, employeeId: data?.employeeId ?? null, isLoading, error };
}
export function useNav() {
  const { admin, employeeId } = usePayrollRole();
  return React.useMemo(() => NAV
    .map((g) => ({ ...g, items: g.items.filter((n) => !n.for || admin || (n.for === "employee" && employeeId)) }))
    .filter((g) => g.items.length), [admin, employeeId]);
}

/* ---- reading ---- */
export const employeesQuery = queryOptions({
  queryKey: payrollKeys.employees,
  queryFn: async () => unwrap(await supabase.from("employees").select("*").order("full_name")),
});
export const timesheetsQuery = queryOptions({
  queryKey: payrollKeys.timesheets,
  queryFn: async () => unwrap(await supabase.from("employee_timesheets").select("*").order("work_date", { ascending: false }).order("created_at", { ascending: false })),
});
export const runsQuery = queryOptions({
  queryKey: payrollKeys.runs,
  queryFn: async () => unwrap(await supabase.from("pay_runs").select("*").order("period_start", { ascending: false })),
});
export const payItemsQuery = queryOptions({
  queryKey: payrollKeys.items,
  queryFn: async () => unwrap(await supabase.from("pay_items").select("*, run:run_id(id, period_start, period_end, pay_date)")) as unknown as PayItem[],
});
export const remittancesQuery = queryOptions({
  queryKey: payrollKeys.remittances,
  queryFn: async () => unwrap(await supabase.from("payroll_remittances").select("*")),
});
export const ratesQuery = queryOptions({
  queryKey: payrollKeys.rates,
  queryFn: async () => unwrap(await supabase.from("payroll_rates").select("*").order("effective_from", { ascending: false })) as unknown as RateYear[],
});

/* The figures in force on a payday, or undefined if that year's haven't been added. */
export const ratesOn = (rates: RateYear[], payDate: string) =>
  rates.filter((r) => r.effective_from <= payDate && r.effective_from.slice(0, 4) === payDate.slice(0, 4))
    .sort((a, b) => b.effective_from.localeCompare(a.effective_from))[0];

/* What's been paid in the year up to and including a payday. */
export function yearToDate(items: PayItem[], employeeId: string, payDate: string): YearToDate & { items: PayItem[] } {
  const mine = items.filter((i) => i.employee_id === employeeId && i.run.pay_date.slice(0, 4) === payDate.slice(0, 4) && i.run.pay_date <= payDate);
  const sum = (k: "gross" | "cpp" | "cpp2" | "ei" | "pensionable" | "insurable") => Math.round(mine.reduce((s, i) => s + Number(i[k]) * 100, 0)) / 100;
  return { items: mine, gross: sum("gross"), cpp: sum("cpp"), cpp2: sum("cpp2"), ei: sum("ei"), pensionable: sum("pensionable"), insurable: sum("insurable") };
}

/* ---- writing ---- */
export const saveEmployee = async (id: string | undefined, patch: TablesInsert<"employees">) => id
  ? unwrap(await supabase.from("employees").update(patch).eq("id", id).select("id").single())
  : unwrap(await supabase.from("employees").insert(patch).select("id").single());

// An edit sends an entry back for approval, so the last review is cleared with it.
export const saveTimesheet = async (id: string | undefined, entry: Pick<TablesInsert<"employee_timesheets">, "employee_id" | "work_date" | "hours" | "tasks">) => {
  const row = { ...entry, status: "submitted", review_note: null, reviewed_by: null, reviewed_at: null };
  return id
    ? unwrap(await supabase.from("employee_timesheets").update(row).eq("id", id).select("id").single())
    : unwrap(await supabase.from("employee_timesheets").insert(row).select("id").single());
};
export const deleteTimesheet = async (id: string) => { unwrap(await supabase.from("employee_timesheets").delete().eq("id", id).select("id").single()); };
export const reviewTimesheets = async (ids: string[], status: "approved" | "returned" | "submitted", by: string, note: string | null = null) => {
  const open = status === "submitted";
  return unwrap(await supabase.from("employee_timesheets")
    .update({ status, review_note: note, reviewed_by: open ? null : by, reviewed_at: open ? null : new Date().toISOString() }).in("id", ids).select("id"));
};

export type RunItem = Pay & { employee_id: string; timesheet_ids: string[]; other_note: string | null; ei_insurable: boolean };
export async function recordPayRun(period: { start: string; end: string }, payDate: string, items: RunItem[]) {
  const { error } = await supabase.rpc("record_pay_run", { p_start: period.start, p_end: period.end, p_pay_date: payDate, p_items: items as unknown as Json });
  if (error) throw new Error(error.message);
}
export async function undoPayRun(id: string) {
  const { error } = await supabase.rpc("undo_pay_run", { p_run: id });
  if (error) throw new Error(error.message);
}

export const saveRemittance = async (r: TablesInsert<"payroll_remittances">) => unwrap(await supabase.from("payroll_remittances").insert(r).select("month").single());
export const deleteRemittance = async (month: string) => { unwrap(await supabase.from("payroll_remittances").delete().eq("month", month).select("month").single()); };

export async function saveRates(r: RateYear, isNew: boolean) {
  const patch = { source: r.source, rates: r.rates as unknown as Json };
  if (isNew) unwrap(await supabase.from("payroll_rates").insert({ effective_from: r.effective_from, ...patch }).select("effective_from").single());
  else unwrap(await supabase.from("payroll_rates").update(patch).eq("effective_from", r.effective_from).select("effective_from").single());
}
