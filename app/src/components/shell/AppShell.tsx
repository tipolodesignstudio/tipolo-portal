import * as React from "react";
import { Link, Outlet, useNavigate, useRouterState } from "@tanstack/react-router";
import { LogOut, Menu, PanelLeftClose, PanelLeftOpen, Search, X } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/lib/auth";
import { useNav, usePayrollRole } from "@/lib/data/payroll";
import type { NavItem } from "@/lib/nav";
import { vehicleLogQuery } from "@/lib/data/trips";
import { openWeeks } from "@/lib/vehicle";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { CommandMenu, type CommandAction } from "./CommandMenu";
import { Timer, timerCommand } from "@/components/time/Timer";
import { TimeEntryDialog } from "@/components/time/TimeEntryDialog";
import { TaskDialog } from "@/components/tasks/TaskList";
import { NewCompany } from "@/pages/clients/ClientsList";
import { ExpenseDialog, IncomeDialog } from "@/pages/books/Dialogs";
import { TripDialog } from "@/pages/mileage/TripDialog";
import { isTyping, undoLast } from "@/lib/undo";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { groupOf, openTasksQuery } from "@/lib/data/tasks";

const isMac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);

export function AppShell() {
  const { session } = useAuth();
  const nav = useNav();
  const [searchOpen, setSearchOpen] = React.useState(false);
  const [menuOpen, setMenuOpen] = React.useState(false);
  const [action, setAction] = React.useState<CommandAction | null>(null);
  const navigate = useNavigate();
  const qc = useQueryClient();
  const done = () => setAction(null);
  const run = (a: CommandAction) => { if (a.kind === "timer") timerCommand(a.op); else setAction(a); };
  const [collapsed, setCollapsed] = React.useState(() => { try { return localStorage.getItem("tipolo.sidebar") === "collapsed"; } catch { return false; } });
  // my tasks due today or overdue, beside Tasks in the menu
  const { data: openTasks = [] } = useQuery({ ...openTasksQuery, enabled: !!session });
  const dueNow = openTasks.filter((t) => (!t.assigned_to || t.assigned_to === session?.user.id) && ["Overdue", "Today"].includes(groupOf(t.due_date))).length;
  // and weeks without an answer in the vehicle log, beside Mileage (not for employees: it's the studio's car)
  const role = usePayrollRole();
  const { data: log } = useQuery({ ...vehicleLogQuery, enabled: !!session && !role.isLoading && (role.admin || !role.employeeId) });
  const badges: Record<string, number> = { "/tasks": dueNow, "/mileage": log ? openWeeks(log.trips, log.readings, log.none).length : 0 };
  const toggle = () => setCollapsed((v) => { try { localStorage.setItem("tipolo.sidebar", v ? "open" : "collapsed"); } catch { /* */ } return !v; });
  const fullBleed = useRouterState({ select: (s) => s.matches.some((m) => m.staticData?.fullBleed) });
  const wide = useRouterState({ select: (s) => s.matches.some((m) => m.staticData?.wide) });

  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() === "k" && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        setSearchOpen((v) => !v);
      } else if (e.key.toLowerCase() === "z" && (e.metaKey || e.ctrlKey) && !e.shiftKey && !isTyping(e.target)
        && !document.querySelector("[role=dialog]")) {
        e.preventDefault();
        undoLast();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const item = "flex items-center gap-2.5 rounded-md px-2.5 py-[0.3125rem] md:short:py-0.5 text-[0.8125rem] transition-colors [&_svg]:text-ink-faint";

  const link = (n: NavItem) => (
    <Link key={n.label} to={n.to} title={collapsed ? n.label : undefined} className={cn(item, collapsed && "justify-center px-0", "text-ink-soft hover:bg-card hover:text-ink")}
          activeProps={{ className: "bg-card text-ink font-medium shadow-[0_0_0_1px_var(--color-border)] [&_svg]:!text-ink" }}
          activeOptions={{ exact: n.to === "/" }}>
      <span className="relative"><n.icon className="size-4 shrink-0" />
        {collapsed && badges[n.to] > 0 && <span className="absolute -right-1 -top-1 size-2 rounded-full bg-bad" />}</span>
      {!collapsed && n.label}
      {!collapsed && badges[n.to] > 0 && <span className="ml-auto rounded-full bg-bad px-1.5 text-[0.6875rem] font-medium leading-[1.125rem] text-white">{badges[n.to]}</span>}
    </Link>
  );

  return (
    <div className="flex min-h-full">
      <aside className={cn("sticky top-0 hidden h-screen shrink-0 flex-col border-r border-border bg-bg-alt py-4 transition-[width] duration-150 md:flex", collapsed ? "w-14 px-2" : "w-56 px-2.5")}>
        <div className={cn("mb-5 flex items-start short:mb-3", collapsed ? "flex-col items-center gap-3" : "justify-between pl-2.5")}>
          {collapsed
            ? <img src={`${import.meta.env.BASE_URL}tipolo-mark.png`} alt="Tipolo" className="size-6 mix-blend-multiply" />
            : <img src={`${import.meta.env.BASE_URL}tipolo-logo.png`} alt="Tipolo Design Studio" className="h-10 w-auto mix-blend-multiply" />}
          <button onClick={toggle} title={collapsed ? "Expand sidebar" : "Collapse sidebar"} className="rounded-md p-1 text-ink-faint hover:bg-card hover:text-ink">
            {collapsed ? <PanelLeftOpen className="size-4" /> : <PanelLeftClose className="size-4" />}
          </button>
        </div>

        {collapsed ? (
          <button onClick={() => setSearchOpen(true)} title={`Search (${isMac ? "⌘" : "Ctrl"} K)`}
            className="mx-auto mb-4 flex size-8 items-center justify-center rounded-md border border-border bg-card text-ink-faint hover:text-ink">
            <Search className="size-3.5" />
          </button>
        ) : (
          <button
            onClick={() => setSearchOpen(true)}
            className="mb-4 flex h-8 items-center gap-2 rounded-md border border-border bg-card px-2.5 text-[0.8125rem] text-ink-faint hover:text-ink"
          >
            <Search className="size-3.5" />
            Search
            <kbd className="ml-auto rounded border border-border bg-bg px-1.5 text-[0.6875rem]">{isMac ? "⌘" : "Ctrl"} K</kbd>
          </button>
        )}

        <Timer compact={collapsed} listen />

        {/* the groups scroll on a short window; Settings and the account stay in view */}
        <nav className="-mx-1 flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto px-1 py-px">
          {nav.slice(0, -1).map((g, i) => (
            <React.Fragment key={i}>
              {g.label && (collapsed ? <div className="mx-2 my-1.5 border-t short:my-1 border-border" />
                : <div className="px-2.5 pb-0.5 pt-2.5 short:pt-1 text-[0.6875rem] font-medium uppercase tracking-wide text-ink-faint">{g.label}</div>)}
              {g.items.map(link)}
            </React.Fragment>
          ))}
        </nav>

        <div className="mt-2 border-t border-border pt-2">
          <div className="mb-2 short:mb-0">{nav[nav.length - 1].items.map(link)}</div>
          {!collapsed && <div className="truncate px-2.5 text-[0.75rem] text-ink-faint short:hidden">{session?.user.email}</div>}
          <Button variant="ghost" size="sm" title={collapsed ? "Sign out" : undefined} className={cn("mt-1 w-full", collapsed ? "justify-center px-0" : "justify-start")} onClick={() => supabase.auth.signOut()}>
            <LogOut />{!collapsed && "Sign out"}
          </Button>
        </div>
      </aside>

      <main className="min-w-0 flex-1">
        {/* phones: no sidebar, so search and the menu live up here */}
        <div className="border-b border-border md:hidden">
          <div className="flex items-center gap-2 px-4 py-3">
            <Button variant="ghost" size="icon" aria-label="Menu" onClick={() => setMenuOpen((v) => !v)}>{menuOpen ? <X /> : <Menu />}</Button>
            <img src={`${import.meta.env.BASE_URL}tipolo-logo.png`} alt="Tipolo Design Studio" className="h-7 w-auto mix-blend-multiply" />
            <Button variant="outline" size="sm" className="ml-auto" onClick={() => setSearchOpen(true)}>
              <Search />Search
            </Button>
          </div>
          {menuOpen && <div className="px-3"><Timer /></div>}
          {menuOpen && (
            // any choice in the menu closes it
            <nav className="space-y-2 px-3 pb-3" onClick={() => setMenuOpen(false)}>
              {nav.map((g, i) => (
                <div key={i} className="grid grid-cols-2 gap-1">
                  {g.label && <div className="col-span-2 px-2.5 text-[0.6875rem] font-medium uppercase tracking-wide text-ink-faint">{g.label}</div>}
                  {g.items.map((n) => (
                    <Link key={n.label} to={n.to} className={cn(item, "text-ink-soft hover:bg-card")}
                          activeProps={{ className: "bg-card text-ink font-medium" }} activeOptions={{ exact: n.to === "/" }}>
                      <n.icon className="size-4" />{n.label}
                      {badges[n.to] > 0 && <span className="ml-auto rounded-full bg-bad px-1.5 text-[0.6875rem] font-medium leading-[1.125rem] text-white">{badges[n.to]}</span>}
                    </Link>
                  ))}
                  {i === nav.length - 1 && <button onClick={() => supabase.auth.signOut()} className={cn(item, "text-ink-soft hover:bg-card")}><LogOut className="size-4" />Sign out</button>}
                </div>
              ))}
            </nav>
          )}
        </div>
        {fullBleed ? <Outlet /> : (
          <div className={cn("mx-auto px-4 py-6 md:px-8 md:py-7", wide ? "max-w-none" : "max-w-[100rem]")}>
            <Outlet />
          </div>
        )}
      </main>

      {/* mounted only while open, so the search box always starts empty */}
      {searchOpen && <CommandMenu open onOpenChange={setSearchOpen} onAction={run} />}
      {action?.kind === "task" && <TaskDialog task={action.task} onClose={done} />}
      {action?.kind === "company" && <NewCompany onClose={done} onCreated={(id) => { done(); navigate({ to: "/clients", search: { company: id } }); }} />}
      {action?.kind === "time" && <TimeEntryDialog onClose={done} />}
      {action?.kind === "expense" && <ExpenseDialog onClose={done} onSaved={() => { done(); qc.invalidateQueries({ queryKey: ["books"] }); }} />}
      {action?.kind === "trip" && <TripDialog onClose={done} />}
      {action?.kind === "income" && <IncomeDialog onClose={done} onSaved={() => { done(); qc.invalidateQueries({ queryKey: ["books"] }); }} />}
    </div>
  );
}
