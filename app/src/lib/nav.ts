import {
  LayoutDashboard, ListChecks, FileText, Users, Columns3, FolderKanban, Clock, Receipt, Wallet, Split, Car, Settings, IdCard, Banknote,
  type LucideIcon,
} from "lucide-react";

// `for` limits an item to payroll admins, or to them and employees with a profile. It only
// tidies the menu: the database decides what anyone can read.
export type NavItem = { label: string; icon: LucideIcon; to: string; for?: "admin" | "employee" };
/* A group with a label gets a heading in the menu. The last one sits at the bottom. */
export type NavGroup = { label?: string; items: NavItem[] };

export const NAV: NavGroup[] = [
  { items: [
    { label: "Dashboard", icon: LayoutDashboard, to: "/" },
    { label: "Tasks", icon: ListChecks, to: "/tasks" },
  ] },
  { label: "Work", items: [
    { label: "Clients", icon: Users, to: "/clients" },
    { label: "Pipeline", icon: Columns3, to: "/pipeline" },
    { label: "Proposals", icon: FileText, to: "/proposals" },
    { label: "Projects", icon: FolderKanban, to: "/projects" },
    { label: "Timesheets", icon: Clock, to: "/timesheets" },
    { label: "Invoices", icon: Receipt, to: "/invoices" },
  ] },
  { label: "Financial", items: [
    { label: "Expenses", icon: Wallet, to: "/expenses" },
    { label: "Shared costs", icon: Split, to: "/shared-costs" },
    { label: "Mileage", icon: Car, to: "/mileage" },
  ] },
  { label: "Admin", items: [
    { label: "Employees", icon: IdCard, to: "/employees", for: "employee" },
    { label: "Payroll", icon: Banknote, to: "/payroll", for: "admin" },
  ] },
  { items: [{ label: "Settings", icon: Settings, to: "/settings" }] },
];
