// Development only: open the app with ?mock to run it against sample data instead of
// the live database, signed in as a stand-in user (?mock=staff for the employee's side of payroll). main.tsx imports this only when
// import.meta.env.DEV is true, so it never reaches the published build.
//
import { defaultSections, defaultLineItems } from "@/lib/doc";
import { defaultInvoiceSections } from "@/lib/invoice-doc";
import { addDays, calculatePay, periodOf, type Rates } from "@/lib/payroll";
import { yearToDate, type PayItem } from "@/lib/data/payroll";
import { localISO } from "@/lib/format";

// It answers just enough of Supabase's REST API (select with embeds, eq/in/ilike/or
// filters, ordering, insert/update/delete) for the rebuilt screens to work.

type Row = Record<string, unknown> & { id: string };
const now = () => new Date().toISOString();
const thisWeek = (i: number) => {       // Sunday + i, local time
  const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - d.getDay() + i);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const ago = (days: number) => new Date(Date.now() - days * 864e5).toISOString();
let seq = 100;
const uid = () => `00000000-0000-4000-8000-${String(++seq).padStart(12, "0")}`;

const db: Record<string, Row[]> = {
  client_categories: [
    { id: "cat-la", name: "Landscape Architecture", sort_order: 1 },
    { id: "cat-co", name: "Contractor", sort_order: 2 },
    { id: "cat-re", name: "Residential", sort_order: 3 },
  ],
  clients: [
    { id: "c1", name: "Connect Landscape Architecture", is_individual: false, is_internal: false, client_status: "Active", status: "active",
      category_id: "cat-la", email: "info@connectla.ca", phone: "+1.604.555.0142", street: "1200 W 73rd Ave",
      city: "Vancouver", province: "BC", postal_code: "V6P 6G5", default_rate: null, tags: ["referral"],
      latest_note: "Task 1 presented Sept 25 — they want a second round on the homepage hero.", latest_note_at: ago(2),
      created_at: ago(40) },
    { id: "c2", name: "Stone Bear Hardscapes", is_individual: false, is_internal: false, client_status: "Active", status: "active",
      category_id: "cat-co", email: "office@stonebear.ca", phone: null, street: null, city: "Port Moody",
      province: "BC", postal_code: null, default_rate: 95, tags: [], latest_note: null, latest_note_at: null,
      created_at: ago(12) },
    { id: "c3", name: "Maria Santos", is_individual: true, is_internal: false, client_status: "Active", status: "active",
      category_id: "cat-re", email: "maria@example.com", phone: "+1.778.555.0199", street: "26 Axford Bay",
      city: "Port Moody", province: "BC", postal_code: "V3H 5J2", default_rate: null, tags: ["backyard"],
      latest_note: "Wants planting plan before spring.", latest_note_at: ago(9), created_at: ago(20) },
    { id: "c4", name: "Methods Cleaning", is_individual: false, is_internal: false, client_status: "Active", status: "archived",
      category_id: null, email: null, phone: null, street: null, city: null, province: null, postal_code: null,
      default_rate: null, tags: [], latest_note: "Branding wrapped 2020.", latest_note_at: ago(1900), created_at: ago(2100) },
    { id: "c0", name: "Tipolo Design Studio", is_internal: true, is_individual: false, status: "active", created_at: ago(60) },
  ],
  client_contacts: [
    { id: "ct1", client_id: "c1", name: "Dana Whitfield", title: "Principal", email: "dana@connectla.ca", phone: "+1.604.555.0142", is_primary: true, created_at: ago(40) },
    { id: "ct2", client_id: "c1", name: "Owen Lee", title: "Marketing", email: "owen@connectla.ca", phone: null, is_primary: false, created_at: ago(30) },
    { id: "ct3", client_id: "c2", name: "Rick Bauer", title: "Owner", email: "rick@stonebear.ca", phone: "+1.604.555.0177", is_primary: true, created_at: ago(12) },
    { id: "ct4", client_id: "c3", name: "Maria Santos", title: null, email: "maria@example.com", phone: "+1.778.555.0199", is_primary: true, created_at: ago(20) },
  ],
  activities: [
    { id: "a1", kind: "Meeting", body: "Task 1 presented — they want a second round on the homepage hero.", occurred_at: ago(2), client_id: "c1", contact_id: "ct1", deal_id: null, created_at: ago(2) },
    { id: "a2", kind: "Note", body: "Deposit cheque received.", occurred_at: ago(18), client_id: "c1", contact_id: null, deal_id: null, created_at: ago(18) },
    { id: "a3", kind: "Update", body: "Status: Lead → Active", occurred_at: ago(25), client_id: "c1", contact_id: null, deal_id: null, created_at: ago(25) },
  ],
  deals: [
    { id: "d1", title: "Phase 2 — online store", client_id: "c1", contact_id: "ct1", stage: "Lead", value: 6200, expected_close: "2026-11-20",
      proposal_id: null, notes: null, closed_at: null, created_at: ago(14), updated_at: ago(3) },
    { id: "d2", title: "Axford Bay Residence", client_id: "c2", contact_id: "ct3", stage: "Won", value: 2040, expected_close: "2027-01-15",
      proposal_id: "pr2", notes: null, closed_at: null, created_at: ago(30), updated_at: ago(6) },
    { id: "d3", title: "Website Redesign", client_id: "c1", contact_id: "ct1", stage: "Won", value: 4845, expected_close: null,
      proposal_id: "pr1", notes: null, closed_at: ago(40).slice(0, 10), created_at: ago(60), updated_at: ago(40) },
  ],
  tasks: [
    { id: "t1", title: "Send homepage hero round 2", due_date: ago(2).slice(0, 10), done: false, done_at: null, client_id: "c1", contact_id: "ct1", deal_id: null, project_id: "p1", assigned_to: "u-mock", notes: null, created_by: "u-mock", created_at: ago(5), updated_at: ago(5) },
    { id: "t2", title: "Follow up on Axford Bay proposal", due_date: ago(0).slice(0, 10), done: false, done_at: null, client_id: "c2", contact_id: "ct3", deal_id: null, project_id: null, assigned_to: "u-mock", notes: "Ask about the retaining wall budget.", created_by: "u-mock", created_at: ago(3), updated_at: ago(3) },
    { id: "t3", title: "Call Dana about online store scope", due_date: ago(-3).slice(0, 10), done: false, done_at: null, client_id: "c1", contact_id: "ct1", deal_id: "d1", project_id: null, assigned_to: "u-mock", notes: null, created_by: "u-mock", created_at: ago(1), updated_at: ago(1) },
    { id: "t4", title: "Renew insurance", due_date: null, done: false, done_at: null, client_id: null, contact_id: null, deal_id: null, project_id: null, assigned_to: "u-other", notes: null, created_by: "u-mock", created_at: ago(1), updated_at: ago(1) },
    { id: "t5", title: "Invoice deposit", due_date: ago(10).slice(0, 10), done: true, done_at: ago(9), client_id: "c1", contact_id: null, deal_id: null, project_id: "p1", assigned_to: "u-mock", notes: null, created_by: "u-mock", created_at: ago(12), updated_at: ago(9) },
  ],
  client_notes: [
    { id: "n1", client_id: "c1", body: "Task 1 presented Sept 25 — they want a second round on the homepage hero.", created_at: ago(2) },
    { id: "n2", client_id: "c1", body: "Deposit cheque received.", created_at: ago(18) },
    { id: "n3", client_id: "c1", body: "Signed the proposal at the kickoff meeting.", created_at: ago(30) },
    { id: "n4", client_id: "c3", body: "Wants planting plan before spring.", created_at: ago(9) },
  ],
  projects: [
    { id: "p1", client_id: "c1", billable: true, number: "26102", title: "ConnectLA Website", status: "active",
      start_date: "2026-09-08", due_date: "2026-11-30", budget: null, hourly_rate: null, contact_id: null,
      description: "Five-page website on Squarespace, branding refresh.", source_pdf_path: null,
      deliverables: [{ label: "Template exploration & mock-ups", done: true, budget: 1020 }, { label: "Homepage design", done: false, budget: 900 }, { label: "Inner pages", done: false, budget: 1500 }],
      updated_at: ago(2) },
    { id: "p2", client_id: "c3", number: "26105", title: "Santos Backyard", status: "lead",
      start_date: null, due_date: null, budget: 3200, hourly_rate: 95, contact_id: null, description: null, deliverables: [], updated_at: ago(4) },
    { id: "p3", client_id: "c4", number: "20007", title: "Methods Cleaning Branding", status: "complete",
      start_date: "2020-02-01", due_date: "2020-04-01", budget: 1800, hourly_rate: null, contact_id: null, description: null, deliverables: [], updated_at: ago(1900) },
  ],
  time_entries: [
    { id: "te1", phase: "Homepage design", created_by: "u-mock", project_id: "p1", entry_date: "2026-10-09", start_time: "09:00:00", minutes: 210, billable: true, rate: 85, cost_rate: 45, invoice_id: null, description: "Homepage hero options", created_at: ago(4) },
    { id: "te2", phase: "Homepage design", created_by: "u-other", project_id: "p1", entry_date: "2026-10-07", minutes: 150, billable: true, rate: 85, cost_rate: 45, invoice_id: null, description: "Client call + revisions", created_at: ago(6) },
    { id: "te3", phase: "Template exploration & mock-ups", project_id: "p1", entry_date: "2026-09-12", minutes: 480, billable: true, rate: 85, cost_rate: 45, invoice_id: "i1", description: "Template exploration", created_at: ago(31) },
    { id: "te4", project_id: "p1", entry_date: "2026-10-10", minutes: 45, billable: false, rate: 85, cost_rate: 45, invoice_id: null, description: "Internal file setup", created_at: ago(3) },
    // this week, so the timesheet has something on it
    { id: "te5", project_id: "p1", entry_date: thisWeek(1), minutes: 240, start_time: "09:00:00", billable: true, rate: 85, cost_rate: 45, invoice_id: null, description: "Inner page layouts", created_by: "u-mock", created_at: ago(2) },
    { id: "te6", project_id: "p1", entry_date: thisWeek(1), minutes: 60, start_time: "13:30:00", billable: true, rate: 85, cost_rate: 45, invoice_id: null, description: "Image research", created_by: "u-other", created_at: ago(2) },
    { id: "te7", project_id: "p2", entry_date: thisWeek(2), minutes: 90, start_time: "10:15:00", billable: true, rate: 95, cost_rate: 45, invoice_id: null, description: "Site visit", created_by: "u-mock", created_at: ago(1) },
    { id: "te8", project_id: "p2", entry_date: thisWeek(2), minutes: 30, billable: false, rate: 95, cost_rate: 45, invoice_id: null, description: "Travel", created_by: "u-mock", created_at: ago(1) },
  ],
  expenses: [
    { id: "ex1", project_id: "p1", expense_date: "2026-09-20", description: "Stock photography", amount: 64.5, category_id: "ec-mk", billable: true, markup_pct: 10, invoice_id: null, payment_method: "Tipolo Credit Card", created_at: ago(24) },
    { id: "ex2", project_id: null, expense_date: "2026-08-17", description: "BC Name Registry", amount: 31.5, category_id: "ec-pl", billable: false, markup_pct: 0, invoice_id: null, payment_method: "Personal Credit Card", created_at: ago(58), receipt_drive_url: "https://drive.google.com/file/d/abc/view", receipt_name: "26-08-17 BC Name Registry.pdf" },
    { id: "ex3", project_id: null, expense_date: "2026-09-17", description: "Office Table", amount: 148.95, category_id: "ec-eq", billable: false, markup_pct: 0, invoice_id: null, payment_method: "Personal Credit Card", created_at: ago(27) },
    { id: "ex5", project_id: null, expense_date: "2026-10-12", description: "Gas", amount: 84, gst: 4, category_id: "ec-tr", billable: false, markup_pct: 0, invoice_id: null, payment_method: "Tipolo Credit Card", created_at: ago(15) },
    { id: "ex4", project_id: null, expense_date: "2026-10-05", description: "Adobe Creative Cloud", amount: 91.69, category_id: "ec-sw", billable: false, markup_pct: 0, invoice_id: null, payment_method: "Tipolo Credit Card", created_at: ago(9) },
  ],
  cca_items: [
    { id: "cca1", expense_id: null, name: "Laptop", acquired_date: "2026-09-01", cost: 2000, cca_class: "50", business_pct: 80, in_use_date: null, owned_before: true, sold_date: null, proceeds: null, notes: null },
  ],
  cca_claims: [],
  shared_costs: [
    { id: "sc1", charged_date: "2026-10-28", payee: "Sample Rentals", cost: "Rent", due: "2026-11-01", base_amount: 2000, fee: 35, source: "Tipolo Credit Card", confirmed: true, share_rule: "home", share_pct: 25, notes: null },
    { id: "sc2", charged_date: "2026-11-27", payee: "Sample Rentals", cost: "Rent", due: "2026-12-01", base_amount: 2000, fee: 35, source: "Tipolo Credit Card", confirmed: true, share_rule: "home", share_pct: 25, notes: null },
    { id: "sc3", charged_date: "2026-11-10", payee: "Sample Motors", cost: "Car lease", due: "2026-11-15", base_amount: 300, fee: 5.25, source: "Tipolo Credit Card", confirmed: true, share_rule: "vehicle", share_pct: null, notes: null },
    { id: "sc4", charged_date: "2026-11-27", payee: "Sample Rentals", cost: "Parking stall", due: "2026-12-01", base_amount: 80, fee: 1.4, source: "Tipolo Credit Card", confirmed: true, share_rule: "none", share_pct: null, notes: null },
    { id: "sc5", charged_date: null, payee: "Sample Insurance", cost: "Car insurance", due: "2026-12", base_amount: 200, fee: 3.5, source: null, confirmed: false, share_rule: "vehicle", share_pct: null, notes: null },
    { id: "sc6", charged_date: "2026-10-23", payee: "Sample Fuel", cost: "Gas", due: null, base_amount: 60, fee: 0, source: "Personal Credit Card", confirmed: true, share_rule: "vehicle", share_pct: null, notes: null },
  ] as Row[],
  trips: [
    { id: "tr1", trip_date: "2026-10-02", description: "Site visit", project_id: "p1", trip_from: "308-3131 Saint Johns St, Port Moody, BC", trip_to: "Coquitlam Centre, Coquitlam, BC", round_trip: true, km: 12, created_by: "u-mock", created_at: ago(20) },
    { id: "tr2", trip_date: "2026-11-14", description: "Supplier pickup", project_id: null, trip_from: "308-3131 Saint Johns St, Port Moody, BC", trip_to: "Home Depot, Burnaby, BC", round_trip: false, km: 18, created_by: "u-mock", created_at: ago(9) },
    { id: "tr3", trip_date: "2026-11-20", description: "Plant nursery", project_id: null, trip_from: "308-3131 Saint Johns St, Port Moody, BC", trip_to: "Maple Ridge, BC", round_trip: true, km: 54, created_by: "u-other", created_at: ago(5) },
    { id: "tr4", trip_date: "2026-10-16", description: "Site visit", project_id: "p1", trip_from: "308-3131 Saint Johns St, Port Moody, BC", trip_to: "Coquitlam Centre, Coquitlam, BC", round_trip: true, km: 12, created_by: "u-mock", created_at: "2026-10-16T20:00:00Z" },
  ],
  vehicle_readings: [
    { id: "vr1", read_on: "2026-10-01", km: 48210, note: "Service order", created_at: ago(80) },
    { id: "vr2", read_on: "2026-12-01", km: 49210, note: null, created_at: ago(20) },
  ],
  driving_weeks: [],
  gmail_check: [{ id: "gc", only_row: true, key_hash: "mock", checked_at: ago(0), created_at: ago(3) }],
  invoice_emails: [
    { id: "em1", message_id: "mock-mail-1", sent_at: "2026-10-14T18:00:00Z", recipients: ["someone@example.com"], subject: "Website invoice", files: ["Website invoice.pdf"],
      state: "review", reason: "recipient", numbers: ["26102-004"], created_at: ago(0) },
    { id: "em2", message_id: "mock-mail-2", sent_at: "2026-09-25T18:00:00Z", recipients: ["client@example.com"], subject: "Invoice 26102-002", files: ["Invoice_26102-002.pdf"],
      state: "done", reason: null, numbers: ["26102-002"], created_at: ago(19) },
  ],
  expense_categories: [
    { id: "ec-tr", name: "Transportation", code: "6-4050", sort_order: 11, vehicle: true },
    { id: "ec-pl", name: "Permits & Licenses", sort_order: 1 }, { id: "ec-eq", name: "Equipment & Tools", sort_order: 4, capital: true },
    { id: "ec-sw", name: "Software & Subscription", sort_order: 5 }, { id: "ec-mk", name: "Marketing", sort_order: 6 },
    { id: "ec-in", name: "Insurance", sort_order: 12 }, { id: "ec-ot", name: "Other", sort_order: 99 },
  ],
  income: [
    { id: "in1", income_date: "2026-09-20", client_id: "c1", project_id: "p1", invoice_id: "i1", description: "Task 1: Template exploration", amount: 970, payment_method: "Cheque", created_at: ago(24) },
  ],
  fixed_costs: [
    { id: "fc1", item: "Business Insurance", category_id: "ec-in", annual_cost: 1150, notes: "PLI $1m/$1m ($650), CGI $1m ($500)", sort_order: 1, created_at: ago(30) },
    { id: "fc2", item: "Software Subscriptions", category_id: "ec-sw", annual_cost: 4040, notes: "Vectorworks, SketchUp, Adobe CC, Claude", sort_order: 2, created_at: ago(30) },
  ],
  proposals: [
    { id: "pr1", client_id: "c1", number: "26102", title: "Website Redesign", subtotal: 4845, status: "accepted",
      doc_mode: "builder", sections: [], line_items: [{ description: "Task 1: Template exploration", qty: 1, unit_price: 1020 }],
      converted_project_id: "p1", sent_date: "2026-09-01", valid_until: "2027-09-01", deadline: "2026-08-29", version: 1, created_at: ago(35) },
    { id: "pr2", client_id: "c2", number: "26103", title: "Axford Bay Residence", subtotal: 2040, status: "sent",
      doc_mode: "pdf", sections: [],
      line_items: [{ description: "Site analysis", qty: 1, unit_price: 840 }, { description: "Concept plan", qty: 1, unit_price: 1200 }],
      source_pdf_path: `${location.origin}/@fs${import.meta.env.VITE_SAMPLE_PDF ?? ""}`,
      sent_date: "2026-10-03", valid_until: "2027-10-03", deadline: "2026-10-03", version: 2, created_at: ago(10) },
    { id: "pr3", client_id: "c3", number: "26104", title: "Backyard Planting Plan", subtotal: 0, status: "draft",
      doc_mode: "builder", sections: defaultSections(), line_items: defaultLineItems(),
      deadline: "2026-12-01", version: 1, created_at: ago(1) },
  ],
  proposal_versions: [
    { id: "pv1", proposal_id: "pr1", version: 1, sent_on: "2026-09-01", note: null, created_at: ago(35),
      snapshot: { title: "Website Redesign", doc_mode: "builder", sections: [], line_items: [{ description: "Task 1: Template exploration", qty: 1, unit_price: 1020 }], subtotal: 4845, status: "sent" } },
    { id: "pv2", proposal_id: "pr2", version: 1, sent_on: "2026-09-20", note: "First fee proposal", created_at: ago(20),
      snapshot: { title: "Axford Bay Residence", doc_mode: "pdf", sections: [], line_items: [{ description: "Site analysis", qty: 1, unit_price: 1240 }], subtotal: 1240, status: "sent" } },
    { id: "pv3", proposal_id: "pr2", version: 2, sent_on: "2026-10-03", note: "Concept plan added after the site visit", created_at: ago(10),
      snapshot: { title: "Axford Bay Residence", doc_mode: "pdf", sections: [], line_items: [{ description: "Site analysis", qty: 1, unit_price: 840 }, { description: "Concept plan", qty: 1, unit_price: 1200 }], subtotal: 2040, status: "sent" } },
  ],
  proposal_revisions: [
    { id: "rv1", proposal_id: "pr2", revised_on: "2026-10-08", note: "Fees revised after the site visit", created_at: ago(5) },
  ],
  proposal_templates: [
    { id: "t1", name: "Website design", sections: [{ part: "workplan", level: 1, heading: "Work Plan", body: "Website for {{client.name}}." }],
      default_line_items: [{ description: "Discovery", qty: 1, unit_price: 600 }] },
  ],
  profiles: [
    { id: "u-mock", email: "jim@example.com", full_name: "jim", role: "owner", cost_rate: 45, color: null },
    { id: "u-other", email: "staff@example.com", full_name: "staff", cost_rate: null, color: null },
  ],
  staff_tiers: [{ id: "st1", name: "Principal Designer", hourly_rate: 85, is_default: true, sort_order: 0 }],
  app_settings: [{ id: "1", geoapify_key: "mock-key", business_name: "Tipolo Design Studio", email: "hello@tipolo.ca", phone: "604.729.0597",
    address: "Port Moody, BC", hours_per_day: 8, locked_car_years: [], currency: "CAD", gst_number: "", pst_number: "",
    business_start: "2026-09-01", job_seq_year: 2026, job_seq_next: 104, job_seq_start: 101, logo_url: null, signature_url: null,
    tax_lines: [{ label: "GST", rate: 5, enabled: true }, { label: "PST", rate: 7, enabled: true }],
    income_payment_methods: ["Business card", "E-transfer", "Cheque"],
    expense_payment_methods: ["Tipolo Credit Card", "Personal Credit Card", "Cash"],
    drive_folder_id: "ACCTFOLDER01", drive_projects_folder_id: "PROJFOLDER01", drive_receipts_folder_id: "RCPTFOLDER01", drive_tracker_file_id: "TRACKERFILE1",
    books_changed_at: ago(0), tracker_synced_at: ago(1) }],
  invoices: [
    { id: "i1", project_id: "p1", number: "26102-001", status: "paid", total: 970, subtotal: 970, issue_date: "2026-09-09", due_date: "2026-10-09",
      paid_date: "2026-09-20", created_at: ago(35), sections: defaultInvoiceSections(), apply_taxes: false,
      progress_lines: [{ id: "L1", description: "Task 1: Template exploration & mock-ups", budget: 1020, amount: 970 }] },
    { id: "i2", project_id: "p1", number: "26102-002", status: "sent", total: 1250, subtotal: 1250, issue_date: "2026-09-25", due_date: "2026-10-10", sent_email_id: "mock-mail-2",
      created_at: ago(19), sections: defaultInvoiceSections(), apply_taxes: false,
      progress_lines: [{ id: "L1", description: "Task 1: Template exploration & mock-ups", budget: 1020, amount: 50 },
                       { id: "L2", description: "Task 2: Homepage design", budget: 2000, amount: 1200 }] },
    { id: "i4", project_id: "p1", number: "26102-004", status: "draft", total: 600, subtotal: 600, issue_date: "2026-10-14", due_date: null, doc_mode: "pdf",
      source_name: "Website invoice.pdf", created_at: ago(1), sections: [], apply_taxes: false, progress_lines: [{ id: "L1", description: "Invoice 26102-004", budget: 0, amount: 600 }] },
    { id: "i3", project_id: "p1", number: null, status: "draft", total: 0, subtotal: 0, issue_date: "2026-10-14", due_date: null,
      created_at: ago(0), sections: defaultInvoiceSections(), apply_taxes: false, prepared_by: "Jim Dema-ala",
      progress_lines: [{ id: "L1", description: "Task 1: Template exploration & mock-ups", budget: 1020, amount: 0 },
                       { id: "L2", description: "Task 2: Homepage design", budget: 2000, amount: 0 },
                       { id: "L3", description: "Task 3: Inner pages", budget: 1825, amount: 0 }] },
  ],
};
(window as unknown as { __mockDb: typeof db }).__mockDb = db;

/* ---- payroll: two sample employees, two past pay runs, and hours to approve ---- */
{
  const today = localISO();
  const current = periodOf(today), last = periodOf(addDays(current.start, -1)), before = periodOf(addDays(last.start, -1));
  const rates: Rates = {
    cpp: { rate: 0.0575, baseRate: 0.0475, exemption: 3500, ympe: 76700 }, cpp2: { rate: 0.04, yampe: 87400 }, ei: { rate: 0.0164, employer: 1.4, maxInsurable: 70800 },
    federal: { basic: 16879, basicMin: 15214, employment: 1540, brackets: [[0, 0.14], [60044, 0.205], [120088, 0.26], [186157, 0.29], [265203, 0.33]].map(([from, rate]) => ({ from, rate })) },
    bc: { basic: 13216, reduction: 690, reductionFrom: 25570, reductionRate: 0.0356,
      brackets: [[0, 0.056], [50363, 0.077], [100728, 0.105], [115648, 0.1229], [140430, 0.147], [190405, 0.168], [265545, 0.205]].map(([from, rate]) => ({ from, rate })) },
  };
  const person = { address: "100 Sample Street, Port Moody, BC", start_date: before.start, end_date: null, vacation_pct: 4, td1_federal: null, td1_bc: null, extra_tax: 0, notes: null, created_at: now() };
  const employees = [
    { ...person, id: "emp1", user_id: "u-other", full_name: "Alex Sample", job_title: "Office Assistant", hourly_rate: 22, ei_insurable: false },
    { ...person, id: "emp2", user_id: null, full_name: "Robin Sample", job_title: "Junior Designer", hourly_rate: 32, ei_insurable: true },
  ];
  const sheet = (employee_id: string, work_date: string, hours: number, tasks: string, status = "approved", pay_item_id: string | null = null): Row =>
    ({ id: uid(), employee_id, work_date, hours, tasks, status, pay_item_id, review_note: status === "returned" ? "Which client was this for?" : null, created_at: now() });
  db.payroll_admins = [{ id: "u-mock", user_id: "u-mock" }];
  db.employees = employees;
  db.payroll_rates = [...new Set([before.end, last.end, today].map((d) => d.slice(0, 4)))].map((y) => ({ id: y, effective_from: `${y}-01-01`, source: "Sample: CRA T4127, 124th edition", rates }));
  db.payroll_remittances = [];
  db.pay_runs = []; db.pay_items = []; db.employee_timesheets = [];
  for (const p of [before, last]) {
    const run = { id: uid(), period_start: p.start, period_end: p.end, pay_date: p.end, created_at: now() };
    for (const e of employees) {
      const hours = e.id === "emp1" ? 6 : 60;
      const soFar = yearToDate(db.pay_items.map((i) => ({ ...i, run: db.pay_runs.find((x) => x.id === i.run_id) })) as unknown as PayItem[], e.id, p.end);
      const id = uid();
      db.pay_items.push({ id, run_id: run.id, employee_id: e.id, ...calculatePay({ hours }, e, soFar, rates), other_note: null, ei_insurable: e.ei_insurable });
      for (let k = 0; k < hours; k += 6) db.employee_timesheets.push(sheet(e.id, addDays(p.start, k / 6), 6, "Sample work", "approved", id));
    }
    db.pay_runs.push(run);
  }
  db.employee_timesheets.push(sheet("emp1", current.start, 3.5, "Filed receipts and updated the client list"), sheet("emp1", today, 2, "Booked site visits", "submitted"),
    sheet("emp1", today, 1.25, "Phone calls", "returned"), sheet("emp2", current.start, 7.5, "Planting plan drawings"), sheet("emp2", today, 6, "Revisions to the planting plan", "submitted"));
}
// ?mock=staff signs in as the first sample employee, who (as in the real database) gets only their own rows
const mockUser = new URLSearchParams(location.search).get("mock") === "staff" ? "u-other" : "u-mock";
if (mockUser === "u-other") {
  db.employees = db.employees.filter((e) => e.user_id === mockUser);
  for (const t of ["pay_items", "employee_timesheets"]) db[t] = db[t].filter((r) => r.employee_id === db.employees[0].id);
  db.payroll_rates = [];
}

/* ---------------- a tiny PostgREST ---------------- */

function splitTop(s: string) {           // split on commas not inside brackets
  const out: string[] = []; let depth = 0, cur = "";
  for (const ch of s) {
    if (ch === "(") depth++;
    if (ch === ")") depth--;
    if (ch === "," && depth === 0) { out.push(cur.trim()); cur = ""; } else cur += ch;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

const FK: Record<string, Record<string, { table: string; on: string; many?: boolean }>> = {
  clients: {
    projects: { table: "projects", on: "client_id", many: true },
    category: { table: "client_categories", on: "category_id" },
    contacts: { table: "client_contacts", on: "client_id", many: true },
    client_contacts: { table: "client_contacts", on: "client_id", many: true },
  },
  client_contacts: { client: { table: "clients", on: "client_id" }, client_id: { table: "clients", on: "client_id" } },
  deals: {
    client: { table: "clients", on: "client_id" }, contact: { table: "client_contacts", on: "contact_id" },
    proposal: { table: "proposals", on: "proposal_id" },
  },
  tasks: {
    client: { table: "clients", on: "client_id" }, contact: { table: "client_contacts", on: "contact_id" },
    deal: { table: "deals", on: "deal_id" }, project: { table: "projects", on: "project_id" },
    assignee: { table: "profiles", on: "assigned_to" },
  },
  activities: {
    deal: { table: "deals", on: "deal_id" },
    client: { table: "clients", on: "client_id" }, client_id: { table: "clients", on: "client_id" },
    contact: { table: "client_contacts", on: "contact_id" }, contact_id: { table: "client_contacts", on: "contact_id" },
  },
  projects: {
    client: { table: "clients", on: "client_id" }, clients: { table: "clients", on: "client_id" },
    contact: { table: "client_contacts", on: "contact_id" },
  },
  expenses: { category: { table: "expense_categories", on: "category_id" }, project: { table: "projects", on: "project_id" } },
  income: { client: { table: "clients", on: "client_id" }, project: { table: "projects", on: "project_id" }, invoice: { table: "invoices", on: "invoice_id" } },
  fixed_costs: { category: { table: "expense_categories", on: "category_id" } },
  trips: { project: { table: "projects", on: "project_id" } },
  pay_items: { run: { table: "pay_runs", on: "run_id" } },
  time_entries: { project: { table: "projects", on: "project_id" } },
  invoices: { project: { table: "projects", on: "project_id" } },
  proposals: {
    client: { table: "clients", on: "client_id" }, clients: { table: "clients", on: "client_id" },
    converted_project: { table: "projects", on: "converted_project_id" },
  },
};

function project(table: string, row: Row, select: string): Record<string, unknown> {
  if (!select || select === "*") return { ...row };
  const out: Record<string, unknown> = {};
  for (const part of splitTop(select)) {
    if (part === "*") { Object.assign(out, row); continue; }
    const m = /^(?:(\w+):)?(\w+)(?:\(([\s\S]*)\))?$/.exec(part);
    if (!m) continue;
    const [, alias, name, inner] = m;
    if (inner === undefined) { out[alias ?? name] = row[name]; continue; }
    const rel = FK[table]?.[alias ?? name] ?? FK[table]?.[name]
      ?? { table: name.replace(/_id$/, "") === "category" ? "client_categories" : name, on: name };
    const target = rel.table.replace(/^client_contacts$/, "client_contacts");
    if (rel.many) {
      const kids = db[target].filter((k) => k[rel.on] === row.id);
      out[alias ?? name] = inner.trim() === "count" ? [{ count: kids.length }] : kids.map((k) => project(target, k, inner));
    } else {
      const parent = db[target].find((p) => p.id === row[rel.on]);
      out[alias ?? name] = parent ? project(target, parent, inner) : null;
    }
  }
  return out;
}

function matches(row: Row, key: string, expr: string): boolean {
  if (key === "or") {
    return splitTop(expr.replace(/^\(|\)$/g, "")).some((cond) => {
      const [k, op, ...v] = cond.split(".");
      return matches(row, k, `${op}.${v.join(".")}`);
    });
  }
  if (expr.startsWith("not.")) return !matches(row, key, expr.slice(4));
  const [op, ...rest] = expr.split(".");
  const val = rest.join(".");
  const cell = row[key];
  switch (op) {
    case "eq": return String(cell) === val;
    case "neq": return String(cell) !== val;
    case "is": return val === "null" ? cell == null : String(cell) === val;
    case "in": return val.replace(/^\(|\)$/g, "").split(",").map((x) => x.replace(/"/g, "")).includes(String(cell));
    case "ilike": {
      const re = new RegExp("^" + val.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/%/g, ".*") + "$", "i");
      return re.test(String(cell ?? ""));
    }
    case "lt": return String(cell) < val;
    case "gte": return String(cell) >= val;
    case "lte": return String(cell) <= val;
    default: return true;
  }
}

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(body === undefined ? null : JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });

const realFetch = window.fetch.bind(window);
// Google Drive: a tiny 06_Projects tree, and a token so the app counts as connected.
const FOLDER = "application/vnd.google-apps.folder";
const driveTree: Record<string, { id: string; name: string; mimeType: string }[]> = {
  PROJFOLDER01: [{ id: "F26102xxxxxx", name: "26102_M ConnectLA Website", mimeType: FOLDER }, { id: "F26105xxxxxx", name: "26105_L Santos Backyard", mimeType: FOLDER }],
  F26102xxxxxx: [{ id: "ADM26102xxxx", name: "00_Administrative", mimeType: FOLDER }],
  ADM26102xxxx: [{ id: "INV26102xxxx", name: "Invoice", mimeType: FOLDER }],
  INV26102xxxx: [
    { id: "FILE26102001", name: "Invoice_26102-001.pdf", mimeType: "application/pdf" },
    { id: "FILE26102003", name: "Invoice_26102-003.pdf", mimeType: "application/pdf" },
    { id: "FILE26102003r1", name: "Invoice_26102-003r1.pdf", mimeType: "application/pdf" },
  ],
};
sessionStorage.setItem("tipolo.gdrive.token", JSON.stringify({ access: "mock", exp: Date.now() + 36e5 }));
async function driveApi(url: URL) {
  const id = url.pathname.split("/files/")[1];
  if (id && url.searchParams.get("alt") === "media") return realFetch("/_local-invoice-1.pdf");        // git-ignored; drop any invoice PDF there
  const parent = /'([^']+)' in parents/.exec(url.searchParams.get("q") ?? "")?.[1] ?? "";
  const folders = /mimeType = /.test(url.searchParams.get("q") ?? "");
  const files = (driveTree[parent] ?? []).filter((f) => !folders || f.mimeType === FOLDER)
    .map((f) => ({ ...f, parents: [parent], webViewLink: `https://drive.google.com/file/d/${f.id}/view` }));
  return json({ files });
}

/* stands in for the database's sync_car_share (0056) */
const carLinked = (id: unknown) => { const e = db.expenses.filter((x) => x.shared_cost_id === id); return e.length ? e.reduce((s, x) => s + Number(x.amount), 0) : null; };
async function syncCar() {
  const [{ kilometresIn }, { costYear, shareNote, shareOf }] = await Promise.all([import("@/lib/vehicle"), import("@/lib/data/shared")]);
  for (const c of db.shared_costs as never as (import("@/lib/data/shared").SharedCost & Row)[]) {
    if (c.share_rule !== "vehicle" || !c.confirmed || (db.app_settings[0].locked_car_years as number[]).includes(costYear(c))) continue;
    const km = kilometresIn(costYear(c), db.trips as never, db.vehicle_readings as never), target = shareOf(c, km), inBooks = carLinked(c.id);
    if (target == null || inBooks !== (c.posted_share ?? null)) continue;
    const e = db.expenses.find((x) => x.shared_cost_id === c.id);
    if (e) Object.assign(e, { amount: target, notes: shareNote(c, km) });
    else db.expenses.push({ id: uid(), description: `${c.cost}: business share`, amount: target, expense_date: c.charged_date, category_id: db.expense_categories.find((k) => k.vehicle)?.id, payment_method: c.source, shared_cost_id: c.id, notes: shareNote(c, km), created_at: now() });
    c.posted_share = target;
  }
}
const CAR = ["trips", "vehicle_readings", "shared_costs"];
const uploads = new Map<string, Blob>();
window.fetch = async (input: RequestInfo | URL, init: RequestInit = {}) => {
  const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url, location.href);
  if (url.hostname === "www.googleapis.com" && url.pathname.startsWith("/drive/v3/")) return driveApi(url);
  // address suggestions: two canned Port Moody results
  if (url.hostname === "api.geoapify.com") return json({ results: [
    { housenumber: "100", street: "Newport Drive", city: "Port Moody", state_code: "BC", postcode: "V3H 5C3", address_line1: "100 Newport Drive", address_line2: "Port Moody, BC V3H 5C3, Canada" },
    { housenumber: "100", street: "Ioco Road", city: "Port Moody", state_code: "BC", postcode: "V3H", address_line1: "100 Ioco Road", address_line2: "Port Moody, BC V3H, Canada" },
  ] });
  if (url.pathname.startsWith("/storage/v1/object/")) {           // uploads: kept until the page reloads
    const path = url.pathname.split("/object/")[1].replace(/^sign\//, "");
    const method = (init.method ?? "GET").toUpperCase();
    if (method === "GET") return uploads.has(path) ? new Response(uploads.get(path)) : json({ message: "Object not found" }, 404);
    if (url.pathname.includes("/object/sign/")) return json({ signedURL: `/object/sign/${path}?token=mock` });
    const file = init.body instanceof FormData ? [...init.body.values()].find((v) => v instanceof Blob) : init.body;
    if (file instanceof Blob) uploads.set(path, file);
    return json({ Key: url.pathname.split("/object/")[1], Id: uid() });
  }
  if (!url.pathname.startsWith("/rest/v1/")) {
    if (url.pathname.startsWith("/auth/v1/")) return json({});
    return realFetch(input, init);
  }
  await new Promise((r) => setTimeout(r, 120));        // feel like a network
  const table = url.pathname.split("/").pop()!;
  if (url.pathname.includes("/rpc/")) {                       // database functions
    if (table === "next_invoice_number") {
      const n = db.invoices.filter((i) => i.number).length + 1;
      return json(`26102-${String(n).padStart(3, "0")}`);
    }
    const args = JSON.parse(String(init.body ?? "{}"));
    if (table === "record_pay_run") {
      const run_id = uid();
      db.pay_runs.push({ id: run_id, period_start: args.p_start, period_end: args.p_end, pay_date: args.p_pay_date, created_at: now() });
      for (const { timesheet_ids, ...item } of args.p_items) {
        const id = uid();
        db.pay_items.push({ id, run_id, ...item });
        db.employee_timesheets.filter((t) => timesheet_ids.includes(t.id)).forEach((t) => { t.pay_item_id = id; });
      }
      return json(run_id);
    }
    if (table === "answer_invoice_email") {
      const mail = db.invoice_emails.find((m) => m.message_id === args.p_message)!;
      mail.state = args.p_invoice ? "done" : "dismissed";
      const inv = db.invoices.find((i) => i.id === args.p_invoice);
      if (inv) Object.assign(inv, { status: "sent", sent_date: String(mail.sent_at).slice(0, 10), sent_email_id: mail.message_id });
      return new Response(null, { status: 204 });
    }
    if (table === "start_gmail_check") { db.gmail_check = [{ id: "gc", only_row: true, key_hash: "mock", checked_at: null, created_at: now() }]; return json("mock-key"); }
    if (table === "stop_gmail_check") { db.gmail_check = []; return new Response(null, { status: 204 }); }
    if (table === "use_car_share") { db.shared_costs.find((c) => c.id === args.p_cost)!.posted_share = carLinked(args.p_cost); await syncCar(); return new Response(null, { status: 204 }); }
    if (table === "lock_car_year") {
      const s = db.app_settings[0], years = (s.locked_car_years as number[]).filter((y) => y !== args.p_year);
      s.locked_car_years = args.p_locked ? [...years, args.p_year] : years;
      await syncCar();
      return new Response(null, { status: 204 });
    }
    if (table === "undo_pay_run") {
      const gone = db.pay_items.filter((i) => i.run_id === args.p_run).map((i) => i.id);
      db.employee_timesheets.filter((t) => gone.includes(String(t.pay_item_id))).forEach((t) => { t.pay_item_id = null; });
      db.pay_items = db.pay_items.filter((i) => !gone.includes(i.id));
      db.pay_runs = db.pay_runs.filter((r) => r.id !== args.p_run);
      return new Response(null, { status: 204 });
    }
    return json(null);
  }
  const method = (init.method ?? "GET").toUpperCase();
  const headers = new Headers(init.headers);
  const single = /vnd\.pgrst\.object/.test(headers.get("accept") ?? "");
  const rows = db[table] ?? (db[table] = []);
  const params = [...url.searchParams.entries()];
  const filters = params.filter(([k]) => !["select", "order", "limit", "offset", "columns", "on_conflict"].includes(k));
  const pick = () => rows.filter((r) => filters.every(([k, v]) => matches(r, k, v)));

  if (method === "GET" || method === "HEAD") {
    let out = pick();
    for (const o of (url.searchParams.get("order") ?? "").split(",").filter(Boolean).reverse()) {
      const [col, dir] = o.split(".");
      out = [...out].sort((a, b) => String(a[col] ?? "").localeCompare(String(b[col] ?? ""), undefined, { numeric: true }) * (dir === "desc" ? -1 : 1));
    }
    const limit = Number(url.searchParams.get("limit")) || out.length;
    const shaped = out.slice(0, limit).map((r) => project(table, r, url.searchParams.get("select") ?? "*"));
    const range = { "content-range": `0-${Math.max(0, shaped.length - 1)}/${out.length}` };
    if (method === "HEAD") return new Response(null, { status: 200, headers: range });
    return json(single ? shaped[0] ?? null : shaped, 200, range);
  }
  const body = init.body ? JSON.parse(String(init.body)) : {};
  const sel = url.searchParams.get("select") ?? "*";
  if (method === "POST") {
    const added = (Array.isArray(body) ? body : [body]).map((b) => ({ id: uid(), created_at: now(), ...b }));
    rows.push(...added);
    if (CAR.includes(table)) await syncCar();
    if (table === "client_notes") for (const n of added) {        // the trigger the real database has
      const c = db.clients.find((x) => x.id === n.client_id);
      if (c) Object.assign(c, { latest_note: n.body, latest_note_at: n.created_at });
    }
    const shaped = added.map((r) => project(table, r, sel));
    return json(single ? shaped[0] : shaped, 201);
  }
  if (method === "PATCH") {
    const hit = pick();
    hit.forEach((r) => Object.assign(r, body, { updated_at: now() }));
    if (CAR.includes(table)) await syncCar();
    const shaped = hit.map((r) => project(table, r, sel));
    return json(single ? shaped[0] : shaped);
  }
  if (method === "DELETE") {
    const hit = pick();
    db[table] = rows.filter((r) => !hit.includes(r));
    if (CAR.includes(table)) await syncCar();
    return json(hit.map((r) => project(table, r, sel)));
  }
  return json({ message: "mock: unhandled" }, 400);
};

// a signed-in stand-in, so the app skips the sign-in screen
localStorage.setItem("tipolo-portal-auth", JSON.stringify({
  access_token: "mock", refresh_token: "mock", token_type: "bearer",
  expires_at: Math.floor(Date.now() / 1000) + 86400, expires_in: 86400,
  user: { id: mockUser, email: mockUser === "u-mock" ? "jim@example.com" : "staff@example.com", aud: "authenticated", role: "authenticated" },
}));
console.info("[mock] sample data, stand-in session");
