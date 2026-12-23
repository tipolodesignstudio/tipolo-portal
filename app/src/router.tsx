import { createRootRoute, createRoute, createRouter, lazyRouteComponent, Link, redirect } from "@tanstack/react-router";
import { AppShell } from "@/components/shell/AppShell";
import { ClientRedirect, ClientsList, validateClientsSearch } from "@/pages/clients/ClientsList";
import { Pipeline, validatePipelineSearch } from "@/pages/pipeline/Pipeline";
import { ProjectsList } from "@/pages/projects/ProjectsList";
import { ProjectDetail } from "@/pages/projects/ProjectDetail";
import { Timesheets } from "@/pages/Timesheets";
import { InvoicesList } from "@/pages/invoices/InvoicesList";
import { Settings } from "@/pages/Settings";
// the dashboard carries the charting library; other pages don't need to wait for it
const Home = lazyRouteComponent(() => import("@/pages/Home"), "Home");
const Tasks = lazyRouteComponent(() => import("@/pages/tasks/Tasks"), "Tasks");
const SharedCosts = lazyRouteComponent(() => import("@/pages/books/SharedCosts"), "SharedCosts");
const IncomeExpenses = lazyRouteComponent(() => import("@/pages/books/IncomeExpenses"), "IncomeExpenses");
const Mileage = lazyRouteComponent(() => import("@/pages/mileage/Mileage"), "Mileage");
const Employees = lazyRouteComponent(() => import("@/pages/payroll/Employees"), "Employees");
const Payroll = lazyRouteComponent(() => import("@/pages/payroll/Payroll"), "Payroll");
const InvoiceBuilder = lazyRouteComponent(() => import("@/pages/invoices/InvoiceBuilder"), "InvoiceBuilder");
const InvoicesFromDrive = lazyRouteComponent(() => import("@/pages/invoices/FromDrive"), "FromDrive");

// The builder, templates and importers carry the print code and the PDF reader, so they
// load when first opened rather than with every page.
const ProposalBuilder = lazyRouteComponent(() => import("@/pages/proposals/ProposalBuilder"), "ProposalBuilder");
const TemplatesList = lazyRouteComponent(() => import("@/pages/proposals/Templates"), "TemplatesList");
const TemplateEditor = lazyRouteComponent(() => import("@/pages/proposals/Templates"), "TemplateEditor");
const ImportPdf = lazyRouteComponent(() => import("@/pages/proposals/ImportPdf"), "ImportPdf");
const FromDrive = lazyRouteComponent(() => import("@/pages/proposals/FromDrive"), "FromDrive");

const root = createRootRoute({
  component: AppShell,
  notFoundComponent: () => (
    <div className="py-20 text-center">
      <h1 className="text-2xl">Nothing here</h1>
      <p className="mt-2 text-sm text-ink-soft">That page hasn't been built in the new portal yet.</p>
      <Link to="/" className="mt-4 inline-block text-sm text-accent underline">Back to the dashboard</Link>
    </div>
  ),
});

const home = createRoute({ getParentRoute: () => root, path: "/", component: Home });
const clients = createRoute({ getParentRoute: () => root, path: "/clients", component: ClientsList, validateSearch: validateClientsSearch });
const client = createRoute({ getParentRoute: () => root, path: "/clients/$id", component: ClientRedirect });
const tasks = createRoute({ getParentRoute: () => root, path: "/tasks", component: Tasks, staticData: { wide: true } });
const pipeline = createRoute({ getParentRoute: () => root, path: "/pipeline", component: Pipeline, validateSearch: validatePipelineSearch, staticData: { wide: true } });
// proposals are listed with the projects; old links to their own list still work
const proposals = createRoute({ getParentRoute: () => root, path: "/proposals", beforeLoad: () => { throw redirect({ to: "/projects" }); } });
// the builder uses the whole window, beside the sidebar
const projects = createRoute({ getParentRoute: () => root, path: "/projects", component: ProjectsList, staticData: { wide: true } });
const project = createRoute({
  getParentRoute: () => root, path: "/projects/$id", component: ProjectDetail,
  validateSearch: (s: Record<string, unknown>): { tab?: string } => (typeof s.tab === "string" ? { tab: s.tab } : {}),
});
const invoices = createRoute({ getParentRoute: () => root, path: "/invoices", component: InvoicesList });
const invoicesFromDrive = createRoute({ getParentRoute: () => root, path: "/invoices/from-drive", component: InvoicesFromDrive });
const invoice = createRoute({ getParentRoute: () => root, path: "/invoices/$id", component: InvoiceBuilder, staticData: { fullBleed: true } });
const settings = createRoute({ getParentRoute: () => root, path: "/settings", component: Settings, staticData: { wide: true } });
const books = createRoute({ getParentRoute: () => root, path: "/expenses", component: IncomeExpenses, staticData: { wide: true } });
const sharedCosts = createRoute({ getParentRoute: () => root, path: "/shared-costs", component: SharedCosts, staticData: { wide: true } });
const mileage = createRoute({ getParentRoute: () => root, path: "/mileage", component: Mileage, staticData: { wide: true } });
const employees = createRoute({ getParentRoute: () => root, path: "/employees", component: Employees, staticData: { wide: true } });
const payroll = createRoute({ getParentRoute: () => root, path: "/payroll", component: Payroll, staticData: { wide: true } });
const timesheets = createRoute({ getParentRoute: () => root, path: "/timesheets", component: Timesheets, staticData: { wide: true } });
const importPdf = createRoute({ getParentRoute: () => root, path: "/proposals/import", component: ImportPdf });
const fromDrive = createRoute({ getParentRoute: () => root, path: "/proposals/from-drive", component: FromDrive });
const templates = createRoute({ getParentRoute: () => root, path: "/proposals/templates", component: TemplatesList });
const template = createRoute({ getParentRoute: () => root, path: "/proposals/templates/$id", component: TemplateEditor, staticData: { fullBleed: true } });
const proposal = createRoute({ getParentRoute: () => root, path: "/proposals/$id", component: ProposalBuilder, staticData: { fullBleed: true } });

export const router = createRouter({
  routeTree: root.addChildren([home, tasks, clients, client, pipeline, proposals, proposal, templates, template, importPdf, fromDrive, projects, project, timesheets, invoices, invoicesFromDrive, invoice, books, sharedCosts, mileage, employees, payroll, settings]),
  defaultPreload: "intent",
});

declare module "@tanstack/react-router" {
  interface Register { router: typeof router }
  interface StaticDataRouteOption { fullBleed?: boolean; wide?: boolean }
}
