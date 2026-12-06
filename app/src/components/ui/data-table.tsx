import * as React from "react";
import {
  flexRender, getCoreRowModel, getSortedRowModel, useReactTable,
  type ColumnDef, type SortingState,
} from "@tanstack/react-table";
import { ArrowDown, ArrowUp } from "lucide-react";
import { cn } from "@/lib/utils";

/* A sortable table. Click a header to sort; click a row to open it. Columns can set
   meta.className (applied to both header and cells) and meta.align = "right". */
type Meta = { className?: string; align?: "right" };
type Widths = Record<string, number>;
type Saved = { w: Widths; grow: string };

/* Column widths you drag in the header row, remembered per table on this computer.
   Until one is dragged the table sizes itself; the first drag fixes every column at the
   width it had, and the widest one (the name, usually) takes up the slack. */
function useWidths(name?: string) {
  const key = name ? `tipolo.table.${name}` : "";
  const [saved, setSaved] = React.useState<Saved | null>(() => {
    if (!key) return null;
    try { const v = JSON.parse(localStorage.getItem(key) ?? "null"); return v?.w && v.grow ? v : null; } catch { return null; }
  });
  const store = (v: Saved | null) => { try { if (v) localStorage.setItem(key, JSON.stringify(v)); else localStorage.removeItem(key); } catch { /* */ } };
  const grip = (col: string, table: () => HTMLTableElement | null) => ({
    onClick: (e: React.MouseEvent) => e.stopPropagation(),
    onDoubleClick: () => { setSaved(null); store(null); },
    onPointerDown: (e: React.PointerEvent<HTMLSpanElement>) => {
      e.preventDefault(); e.stopPropagation();
      const el = e.currentTarget, x0 = e.clientX;
      const start: Widths = { ...(saved?.w ?? {}) };
      let grow = saved?.grow ?? "", widest = 0;
      table()?.querySelectorAll<HTMLTableCellElement>("thead th[data-col]").forEach((th) => {
        const id = th.dataset.col!;
        start[id] ??= th.offsetWidth;
        if (!saved && th.offsetWidth > widest) { widest = th.offsetWidth; grow = id; }
      });
      const w0 = start[col];
      let next: Saved = { w: start, grow };
      el.setPointerCapture(e.pointerId);
      const move = (ev: PointerEvent) => { next = { grow, w: { ...start, [col]: Math.max(56, Math.round(w0 + ev.clientX - x0)) } }; setSaved(next); };
      const up = () => {
        el.removeEventListener("pointermove", move); el.removeEventListener("pointerup", up); el.removeEventListener("pointercancel", up);
        setSaved(next); store(next);
      };
      el.addEventListener("pointermove", move); el.addEventListener("pointerup", up); el.addEventListener("pointercancel", up);
    },
  });
  return { saved, grip };
}

export function DataTable<T>({ name, data, columns, onRowClick, initialSort, empty, dense }: {
  name?: string;     // turns on column resizing, remembered under this name
  data: T[];
  columns: ColumnDef<T, unknown>[];
  onRowClick?: (row: T) => void;
  initialSort?: SortingState;
  empty?: React.ReactNode;
  dense?: boolean;   // tighter cells, for wide tables
}) {
  const [sorting, setSorting] = React.useState<SortingState>(initialSort ?? []);
  const table = useReactTable({
    data, columns, state: { sorting }, onSortingChange: setSorting,
    getCoreRowModel: getCoreRowModel(), getSortedRowModel: getSortedRowModel(),
  });

  const ref = React.useRef<HTMLTableElement>(null);
  const { saved, grip } = useWidths(name);
  const cols = table.getVisibleLeafColumns();
  const w = saved?.w ?? {};
  const grow = saved?.grow;
  const fixed = !!saved && cols.some((c) => c.id === grow) && cols.every((c) => c.id === grow || w[c.id]);
  const minWidth = fixed ? cols.reduce((n, c) => n + (c.id === grow ? 160 : w[c.id]), 0) : undefined;

  if (!data.length && empty) return <>{empty}</>;

  return (
    <div className="overflow-x-auto rounded-lg border border-border bg-card">
      <table ref={ref} className="w-full border-collapse text-sm" style={fixed ? { tableLayout: "fixed", minWidth } : undefined}>
        {fixed && <colgroup>{cols.map((c) => <col key={c.id} style={c.id === grow ? undefined : { width: w[c.id] }} />)}</colgroup>}
        <thead>
          {table.getHeaderGroups().map((hg) => (
            <tr key={hg.id} className="border-b border-border bg-card">
              {hg.headers.map((h) => {
                const meta = (h.column.columnDef.meta ?? {}) as Meta;
                const sorted = h.column.getIsSorted();
                return (
                  <th key={h.id} data-col={h.column.id}
                      className={cn("relative whitespace-nowrap py-2 text-left", fixed && "overflow-hidden text-ellipsis", dense ? "px-2.5 first:pl-4 last:pr-4" : "px-4", " text-[12px] font-medium text-ink-faint",
                        meta.align === "right" && "text-right", meta.className)}>
                    {h.isPlaceholder ? null : h.column.getCanSort() ? (
                      <button type="button" onClick={h.column.getToggleSortingHandler()}
                              className={cn("inline-flex items-center gap-1 hover:text-ink", sorted && "text-ink")}>
                        {flexRender(h.column.columnDef.header, h.getContext())}
                        {sorted === "asc" ? <ArrowUp className="size-3" /> : sorted === "desc" ? <ArrowDown className="size-3" /> : null}
                      </button>
                    ) : flexRender(h.column.columnDef.header, h.getContext())}
                    {name && !(fixed && h.column.id === grow) && (
                      <span {...grip(h.column.id, () => ref.current)} title="Drag to resize · double-click to reset"
                        className="absolute right-0 top-1.5 bottom-1.5 flex w-2 cursor-col-resize justify-end after:w-px after:bg-border hover:after:w-0.5 hover:after:bg-ink-faint" />
                    )}
                  </th>
                );
              })}
            </tr>
          ))}
        </thead>
        <tbody>
          {table.getRowModel().rows.map((row) => (
            <tr key={row.id}
                onClick={onRowClick ? (e) => {
                  // a click on something interactive inside the row is that thing's, not the row's
                  if ((e.target as HTMLElement).closest("button, a, input, textarea, select, [data-stop]")) return;
                  onRowClick(row.original);
                } : undefined}
                className={cn("border-b border-border/70 last:border-0", onRowClick && "cursor-pointer hover:bg-bg-alt/60")}>
              {row.getVisibleCells().map((cell) => {
                const meta = (cell.column.columnDef.meta ?? {}) as Meta;
                return (
                  <td key={cell.id} className={cn("align-top", fixed && "overflow-hidden", dense ? "px-2.5 py-2 first:pl-4 last:pr-4" : "px-4 py-2.5", meta.align === "right" && "text-right tabular-nums", meta.className)}>
                    {flexRender(cell.column.columnDef.cell, cell.getContext())}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function EmptyState({ title, children }: { title: string; children?: React.ReactNode }) {
  return (
    <div className="rounded-lg border border-dashed border-border bg-card/50 px-6 py-14 text-center">
      <div className="font-heading text-lg text-ink">{title}</div>
      {children && <div className="mt-1 text-sm text-ink-soft">{children}</div>}
    </div>
  );
}
