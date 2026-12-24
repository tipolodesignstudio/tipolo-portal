// Wage statements: the list of paydays, and one statement open in a frame that prints.
import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import type { ColumnDef } from "@tanstack/react-table";
import { PrintDialog } from "@/components/ui/print-dialog";
import { DataTable, EmptyState } from "@/components/ui/data-table";
import { supabase } from "@/lib/supabase";
import { unwrap } from "@/lib/data/books";
import { date, money } from "@/lib/format";
import { deductionsOf } from "@/lib/payroll";
import { yearToDate, type Employee, type PayItem } from "@/lib/data/payroll";
import { hoursLabel, runPeriod } from "./ui";
import { statementHtml } from "./statement";

export function StatementDialog({ item, items, employee, onClose }: { item: PayItem; items: PayItem[]; employee: Employee; onClose: () => void }) {
  const { data: employer, error } = useQuery({
    queryKey: ["settings", "employer"],
    queryFn: async () => unwrap(await supabase.from("app_settings").select("business_name, address").eq("id", 1).single()),
  });
  return <PrintDialog title={`Wage statement, ${date(item.run.pay_date)}`} error={error as Error | null} onClose={onClose}
    html={employer ? statementHtml({ item, year: yearToDate(items, item.employee_id, item.run.pay_date).items, employee, employer }) : null} />;
}

/* one employee's own paydays */
export function MyPay({ items, employee }: { items: PayItem[]; employee: Employee }) {
  const [open, setOpen] = React.useState<PayItem | null>(null);
  const right = { align: "right" as const };
  const columns: ColumnDef<PayItem, unknown>[] = [
    { id: "paid", header: "Payday", accessorFn: (i) => i.run.pay_date, cell: ({ getValue }) => date(getValue() as string) },
    { id: "period", header: "Pay period", meta: { drop: 1 }, accessorFn: (i) => i.run.period_start, cell: ({ row: { original: i } }) => <span className="text-ink-soft">{runPeriod(i.run)}</span> },
    { id: "hours", header: "Hours", accessorFn: (i) => i.hours, meta: { ...right, drop: 2 }, cell: ({ getValue }) => hoursLabel(getValue() as number) },
    { id: "gross", header: "Gross", accessorFn: (i) => i.gross, meta: { ...right, drop: 4 }, cell: ({ getValue }) => money(getValue() as number) },
    { id: "ded", header: "Deductions", accessorFn: deductionsOf, meta: { ...right, drop: 3 }, cell: ({ getValue }) => money(getValue() as number) },
    { id: "net", header: "Net pay", accessorFn: (i) => i.net, meta: right, cell: ({ getValue }) => <strong className="font-medium">{money(getValue() as number)}</strong> },
  ];
  return <>
    <DataTable fit name="my-pay" dense data={items} columns={columns} initialSort={[{ id: "paid", desc: true }]} onRowClick={setOpen}
      empty={<EmptyState title="No paydays yet">Your wage statement for each payday will be here.</EmptyState>} />
    {open && <StatementDialog item={open} items={items} employee={employee} onClose={() => setOpen(null)} />}
  </>;
}
