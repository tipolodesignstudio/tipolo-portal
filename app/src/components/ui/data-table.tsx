import * as React from "react";
import {
  flexRender, getCoreRowModel, getSortedRowModel, useReactTable,
  type ColumnDef, type SortingState,
} from "@tanstack/react-table";
import { flushSync } from "react-dom";
import { ArrowDown, ArrowUp } from "lucide-react";
import { cn, rem, uiScale } from "@/lib/utils";

/* A sortable table. Click a header to sort; click a row to open it. Columns can set
   meta.className (applied to both header and cells) and meta.align = "right".
   A table that has `fit` never scrolls sideways: while it's wider than the page it hides
   the columns that have meta.drop, lowest first, and says so underneath. Set meta.moved on
   a column whose value the page then shows somewhere else, so it isn't listed as hidden. */
type Meta = { className?: string; align?: "right"; drop?: number; moved?: boolean };
type Widths = Record<string, number>;
type Saved = { w: Widths };
const NARROW = 112;       // a dragged column isn't squeezed below this while another can be hidden

/* Column widths you drag in the header row, remembered per table on this computer.
   Until one is dragged the table sizes itself; the first drag fixes every column at the
   width it had. Dragging an edge moves the columns after it; spare room collects past
   the last column, and a table wider than the page scrolls. A table whose columns all
   have widths does the same before any drag: the empty last column takes the slack. */
function useWidths(name?: string) {
  const key = name ? `tipolo.table.${name}` : "";
  const [saved, setSaved] = React.useState<Saved | null>(() => {
    if (!key) return null;
    try { const v = JSON.parse(localStorage.getItem(key) ?? "null"); return v?.w ? { w: v.w } : null; } catch { return null; }
  });
  const store = (v: Saved | null) => { try { if (v) localStorage.setItem(key, JSON.stringify(v)); else localStorage.removeItem(key); } catch { /* */ } };
  const grip = (col: string, table: () => HTMLTableElement | null) => ({
    onClick: (e: React.MouseEvent) => e.stopPropagation(),
    onDoubleClick: () => { setSaved(null); store(null); },
    onPointerDown: (e: React.PointerEvent<HTMLSpanElement>) => {
      e.preventDefault(); e.stopPropagation();
      const el = e.currentTarget, x0 = e.clientX, scale = uiScale();
      // every column at the width it has now, so only the dragged one changes
      const start: Widths = { ...saved?.w };
      table()?.querySelectorAll<HTMLTableCellElement>("thead th[data-col]").forEach((th) => { start[th.dataset.col!] = th.offsetWidth / scale; });
      const w0 = start[col];
      let next: Saved = { w: start };
      el.setPointerCapture(e.pointerId);
      const move = (ev: PointerEvent) => { next = { w: { ...start, [col]: Math.max(56, Math.round(w0 + (ev.clientX - x0) / scale)) } }; setSaved(next); };
      const up = () => {
        el.removeEventListener("pointermove", move); el.removeEventListener("pointerup", up); el.removeEventListener("pointercancel", up);
        setSaved(next); store(next);
      };
      el.addEventListener("pointermove", move); el.addEventListener("pointerup", up); el.addEventListener("pointercancel", up);
    },
  });
  return { saved, grip };
}

export function DataTable<T>({ name, data, columns, onRowClick, initialSort, empty, dense, fit }: {
  name?: string;     // turns on column resizing, remembered under this name
  data: T[];
  columns: ColumnDef<T, unknown>[];
  onRowClick?: (row: T) => void;
  initialSort?: SortingState;
  empty?: React.ReactNode;
  dense?: boolean;   // tighter cells, for wide tables
  fit?: boolean;     // always as wide as the page: hides columns by meta.drop instead of scrolling
}) {
  const [sorting, setSorting] = React.useState<SortingState>(initialSort ?? []);
  const [box, setBox] = React.useState<HTMLDivElement | null>(null);
  const [room, setRoom] = React.useState(Infinity);          // the page's width for the table, before scaling
  const [dropped, setDropped] = React.useState(0);
  React.useLayoutEffect(() => {
    if (!fit || !box) return;
    const measure = () => setRoom(box.clientWidth / uiScale());
    measure();
    const ro = new ResizeObserver(() => flushSync(measure));
    ro.observe(box);
    return () => ro.disconnect();
  }, [fit, box]);
  const metaOf = (c: ColumnDef<T, unknown>) => (c.meta ?? {}) as Meta;
  const order = fit ? columns.filter((c) => metaOf(c).drop != null).sort((a, b) => metaOf(a).drop! - metaOf(b).drop!) : [];
  const gone = order.slice(0, dropped);
  const columnVisibility = Object.fromEntries(gone.map((c) => [c.id!, false]));
  const table = useReactTable({
    data, columns, state: { sorting, columnVisibility }, onSortingChange: setSorting,
    getCoreRowModel: getCoreRowModel(), getSortedRowModel: getSortedRowModel(),
  });

  const ref = React.useRef<HTMLTableElement>(null);
  const { saved, grip } = useWidths(name);
  const cols = table.getVisibleLeafColumns();
  const w = saved?.w ?? {};
  const fixed = !!saved && cols.every((c) => w[c.id]);
  const minWidth = fixed ? cols.reduce((n, c) => n + w[c.id], 0) : undefined;
  // dragged wider than the page: shrink the wide columns first, and all of them once that isn't enough
  const squeeze = fit && fixed && minWidth! > room;
  const least = (c: { id: string }) => Math.min(w[c.id], NARROW);
  const floor = squeeze ? cols.reduce((n, c) => n + least(c), 0) : 0;
  const share = (c: { id: string }) => floor >= room ? least(c) / floor
    : (least(c) + (w[c.id] - least(c)) * (room - floor) / (minWidth! - floor)) / room;

  // start again from every column when the page, the rows or the widths change, then hide one at a time until it fits
  const fitted = React.useRef<unknown[]>([]);
  React.useLayoutEffect(() => {
    if (!fit || !box) return;
    const now = [room, data, saved];
    if (now.some((v, i) => v !== fitted.current[i])) {
      fitted.current = now;
      if (dropped) { setDropped(0); return; }
    }
    if (dropped < order.length && (squeeze ? floor > room : box.scrollWidth > box.clientWidth + 1)) setDropped(dropped + 1);
  });

  if (!data.length && empty) return <>{empty}</>;

  const hidden = gone.filter((c) => !metaOf(c).moved && c.header).map((c) => String(c.header).replace(/\.$/, ""));

  return (
    <div>
    <div ref={setBox} className="overflow-x-auto rounded-lg border border-border bg-card">
      <table ref={ref} className="w-full border-collapse text-sm" style={fixed ? { tableLayout: "fixed", minWidth: squeeze ? undefined : rem(minWidth!) } : undefined}>
        {fixed && <colgroup>{cols.map((c) => <col key={c.id} style={{ width: squeeze ? `${share(c) * 100}%` : rem(w[c.id]) }} />)}<col style={squeeze ? { width: 0 } : undefined} /></colgroup>}
        <thead>
          {table.getHeaderGroups().map((hg) => (
            <tr key={hg.id} className="border-b border-border bg-card">
              {hg.headers.map((h) => {
                const meta = (h.column.columnDef.meta ?? {}) as Meta;
                const sorted = h.column.getIsSorted();
                return (
                  <th key={h.id} data-col={h.column.id}
                      className={cn("relative whitespace-nowrap py-2 text-left", fixed && "overflow-hidden text-ellipsis", dense ? "px-2.5 first:pl-4 last:pr-4" : "px-3 sm:px-4", " text-[0.75rem] font-medium text-ink-faint",
                        meta.align === "right" && "text-right", meta.className, fixed && "w-auto! min-w-0!")}   /* the dragged widths decide */>
                    {h.isPlaceholder ? null : h.column.getCanSort() ? (
                      <button type="button" onClick={h.column.getToggleSortingHandler()}
                              className={cn("inline-flex items-center gap-1 hover:text-ink", sorted && "text-ink")}>
                        {flexRender(h.column.columnDef.header, h.getContext())}
                        {sorted === "asc" ? <ArrowUp className="size-3" /> : sorted === "desc" ? <ArrowDown className="size-3" /> : null}
                      </button>
                    ) : flexRender(h.column.columnDef.header, h.getContext())}
                    {name && (
                      <span {...grip(h.column.id, () => ref.current)} title="Drag to resize · double-click to reset"
                        className="absolute right-0 top-1.5 bottom-1.5 flex w-2 cursor-col-resize justify-end after:w-px after:bg-border hover:after:w-0.5 hover:after:bg-ink-faint" />
                    )}
                  </th>
                );
              })}
              <th aria-hidden className="p-0" />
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
                  <td key={cell.id} className={cn("align-top", fixed && "overflow-hidden", dense ? "px-2.5 py-2 first:pl-4 last:pr-4" : "px-3 py-2.5 sm:px-4", meta.align === "right" && "whitespace-nowrap text-right tabular-nums", meta.className)}>
                    {flexRender(cell.column.columnDef.cell, cell.getContext())}
                  </td>
                );
              })}
              <td aria-hidden className="p-0" />
            </tr>
          ))}
        </tbody>
        {/* totals: only when a column defines a footer */}
        {cols.some((c) => c.columnDef.footer) && table.getFooterGroups().slice(0, 1).map((fg) => (
          <tfoot key={fg.id}>
            <tr className="border-t-2 border-border bg-bg-alt/50">
              {fg.headers.map((h) => {
                const meta = (h.column.columnDef.meta ?? {}) as Meta;
                return (
                  <td key={h.id} className={cn("align-top text-[0.8125rem] font-medium", fixed && "overflow-hidden", dense ? "px-2.5 py-2 first:pl-4 last:pr-4" : "px-3 py-2.5 sm:px-4", meta.align === "right" && "whitespace-nowrap text-right tabular-nums", meta.className)}>
                    {h.column.columnDef.footer ? flexRender(h.column.columnDef.footer, h.getContext()) : null}
                  </td>
                );
              })}
              <td aria-hidden className="p-0" />
            </tr>
          </tfoot>
        ))}
      </table>
    </div>
    {hidden.length > 0 && <p className="mt-2 text-[0.75rem] text-ink-faint">Hidden to fit this window: {hidden.join(", ")}.</p>}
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
