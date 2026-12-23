// Wage statements: the list of paydays, and one statement open in a frame that prints.
import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import type { ColumnDef } from "@tanstack/react-table";
import { Printer } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { DataTable, EmptyState } from "@/components/ui/data-table";
import { supabase } from "@/lib/supabase";
import { unwrap } from "@/lib/data/books";
import { date, money } from "@/lib/format";
import { deductionsOf } from "@/lib/payroll";
import { yearToDate, type Employee, type PayItem } from "@/lib/data/payroll";
import { hoursLabel, runPeriod } from "./ui";
import { statementHtml } from "./statement";

export function StatementDialog({ item, items, employee, onClose }: { item: PayItem; items: PayItem[]; employee: Employee; onClose: () => void }) {
  const frame = React.useRef<HTMLIFrameElement>(null);
  const { data: employer, error } = useQuery({
    queryKey: ["settings", "employer"],
    queryFn: async () => unwrap(await supabase.from("app_settings").select("business_name, address").eq("id", 1).single()),
  });
  return (
    <Dialog open size="xl" onOpenChange={(v) => !v && onClose()} title={`Wage statement, ${date(item.run.pay_date)}`}
      footer={<Button disabled={!employer} onClick={() => frame.current?.contentWindow?.print()}><Printer />Print or save as PDF</Button>}>
      {error ? <p className="text-sm text-bad">{(error as Error).message}</p>
        : employer ? <iframe ref={frame} title="Wage statement" className="h-[62vh] w-full rounded-md border border-border bg-white"
            srcDoc={statementHtml({ item, year: yearToDate(items, item.employee_id, item.run.pay_date).items, employee, employer })} />
        : <div className="h-[62vh] animate-pulse rounded-md bg-bg-alt" />}
    </Dialog>
  );
}

/* one employee's own paydays */
export function MyPay({ items, employee }: { items: PayItem[]; employee: Employee }) {
  const [open, setOpen] = React.useState<PayItem | null>(null);
  const right = { align: "right" as const };
  const columns: ColumnDef<PayItem, unknown>[] = [
    { id: "paid", header: "Payday", accessorFn: (i) => i.run.pay_date, cell: ({ getValue }) => date(getValue() as string) },
    { id: "period", header: "Pay period", accessorFn: (i) => i.run.period_start, cell: ({ row: { original: i } }) => <span className="text-ink-soft">{runPeriod(i.run)}</span> },
    { id: "hours", header: "Hours", accessorFn: (i) => i.hours, meta: right, cell: ({ getValue }) => hoursLabel(getValue() as number) },
    { id: "gross", header: "Gross", accessorFn: (i) => i.gross, meta: right, cell: ({ getValue }) => money(getValue() as number) },
    { id: "ded", header: "Deductions", accessorFn: deductionsOf, meta: right, cell: ({ getValue }) => money(getValue() as number) },
    { id: "net", header: "Net pay", accessorFn: (i) => i.net, meta: right, cell: ({ getValue }) => <strong className="font-medium">{money(getValue() as number)}</strong> },
  ];
  return <>
    <DataTable name="my-pay" dense data={items} columns={columns} initialSort={[{ id: "paid", desc: true }]} onRowClick={setOpen}
      empty={<EmptyState title="No paydays yet">Your wage statement for each payday will be here.</EmptyState>} />
    {open && <StatementDialog item={open} items={items} employee={employee} onClose={() => setOpen(null)} />}
  </>;
}
