// Invoices emailed from Gmail: the emails that need an answer, and whether the check is running.
import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/lib/supabase";
import type { Tables } from "@/lib/database.types";
import { unwrap } from "@/lib/data/books";

export type InvoiceEmail = Tables<"invoice_emails">;

export const emailKeys = { all: ["invoice-emails"] as const };

export const emailsToAnswerQuery = queryOptions({
  queryKey: [...emailKeys.all, "review"],
  queryFn: async () => unwrap(await supabase.from("invoice_emails").select("*").eq("state", "review").order("sent_at", { ascending: false })) as InvoiceEmail[],
});

export const invoiceEmailQuery = (id: string | null | undefined) => queryOptions({
  queryKey: [...emailKeys.all, "one", id],
  enabled: !!id,
  queryFn: async () => unwrap(await supabase.from("invoice_emails").select("*").eq("message_id", id!).single()) as InvoiceEmail,
});

export const gmailCheckQuery = queryOptions({
  queryKey: [...emailKeys.all, "check"],
  queryFn: async () => {
    const { data, error } = await supabase.from("gmail_check").select("checked_at, created_at").maybeSingle();
    if (error) throw new Error(error.message);
    return data;
  },
});

// a day without a check means the script has stopped or lost its access
export const checkStopped = (c: { checked_at: string | null; created_at: string } | null | undefined) =>
  !!c && Date.now() - Date.parse(c.checked_at ?? c.created_at) > 864e5;

export const gmailLink = (id: string) => `https://mail.google.com/mail/u/0/#all/${id}`;

const done = ({ error }: { error: { message: string } | null }) => { if (error) throw new Error(error.message); };
export const answerEmail = async (messageId: string, invoiceId: string | null) =>
  done(await supabase.rpc("answer_invoice_email", { p_message: messageId, p_invoice: invoiceId as string }));
export const startGmailCheck = async () => unwrap(await supabase.rpc("start_gmail_check")) as string;
export const stopGmailCheck = async () => done(await supabase.rpc("stop_gmail_check"));
