import {
  LayoutDashboard, ListChecks, Users, Columns3, FileText, FolderKanban, Clock, Receipt, Wallet, Car, Settings, IdCard, Banknote,
  type LucideIcon,
} from "lucide-react";

// `for` limits an item to payroll admins, or to them and employees with a profile. It only
// tidies the menu: the database decides what anyone can read.
export type NavItem = { label: string; icon: LucideIcon; to: string; for?: "admin" | "employee" };

export const NAV: NavItem[] = [
  { label: "Dashboard", icon: LayoutDashboard, to: "/" },
  { label: "Tasks", icon: ListChecks, to: "/tasks" },
  { label: "Clients", icon: Users, to: "/clients" },
  { label: "Pipeline", icon: Columns3, to: "/pipeline" },
  { label: "Proposals", icon: FileText, to: "/proposals" },
  { label: "Projects", icon: FolderKanban, to: "/projects" },
  { label: "Timesheets", icon: Clock, to: "/timesheets" },
  { label: "Invoices", icon: Receipt, to: "/invoices" },
  { label: "Income & Expenses", icon: Wallet, to: "/expenses" },
  { label: "Mileage", icon: Car, to: "/mileage" },
  { label: "Employees", icon: IdCard, to: "/employees", for: "employee" },
  { label: "Payroll", icon: Banknote, to: "/payroll", for: "admin" },
  { label: "Settings", icon: Settings, to: "/settings" },
];
