// Reading a finished proposal PDF, and the studio's Google Drive filing — both shared
// with the previous portal (js/core). Typed here.
import * as pdfMod from "@site/js/core/pdf-text.js";
import * as parseMod from "@site/js/core/proposal-parse.js";
import * as scanMod from "@site/js/core/drive-scan.js";
import * as driveMod from "@site/js/core/gdrive.js";
import { lineAmount, type Block, type LineItem } from "@/lib/doc";
import { money } from "@/lib/format";

export type PdfDoc = { text: string; pageCount: number; pages: unknown[]; bodySize: number };
export type ParsedProposal = {
  title: string;
  client_name: string;
  client_id: string;
  sections: Block[];
  line_items: LineItem[];
  subtotal: number;
  /** the document states a total of its own, so the lines can be checked against it */
  total_found: boolean;
  warnings: string[];
  conf: Partial<Record<"title" | "client_name" | "line_items", number>>;
};
type ClientLike = { id: string; name: string };

export const extractPdf: (f: File | ArrayBuffer) => Promise<PdfDoc> = pdfMod.extractPdf;
export const parseProposal: (doc: PdfDoc, o: { clients: ClientLike[]; businessName?: string }) => ParsedProposal =
  parseMod.parseProposal;
export const matchClient: (name: string, clients: ClientLike[]) => { client: ClientLike | null; near: ClientLike | null; score: number } =
  parseMod.matchClient;

/* ---- the fees of a new version ---- */
export const feeTotal = (items: LineItem[]) => Math.round(items.reduce((s, li) => s + lineAmount(li), 0) * 100) / 100;

/** What a PDF's fee table says. `problem` is set when the reading can't be trusted: the
    lines have to add up to the total printed in the PDF. */
export type FeeReading = { items: LineItem[]; problem: string | null };
export async function readFees(f: File | ArrayBuffer): Promise<FeeReading> {
  try {
    const r = parseProposal(await extractPdf(f), { clients: [] });
    const items = r.line_items;
    const problem = !items.length ? "No fee lines were found in the PDF."
      : !r.total_found ? "The PDF has no total to check the fee lines against."
      : Math.abs(feeTotal(items) - r.subtotal) > 0.02
        ? `The lines found add up to ${money(feeTotal(items))}, but the PDF's own total is ${money(r.subtotal)}.`
        : null;
    return { items, problem };
  } catch (e) {
    return { items: [], problem: `The PDF couldn't be read: ${(e as Error).message}` };
  }
}

const feeKey = (li: LineItem) => [(li.description ?? "").trim(), Number(li.qty ?? 1), Number(li.unit_price ?? 0)].join("|");
export const sameFees = (a: LineItem[], b: LineItem[]) => a.length === b.length && a.every((li, i) => feeKey(li) === feeKey(b[i]));

/* ---- Drive ---- */
export type DriveFile = { id: string; name: string; mimeType: string; parents?: string[]; webViewLink?: string };
export type ProposalFolder = { number: string; title: string; folder: DriveFile; pdf: DriveFile | null; pdfs: DriveFile[] };
export type ProjectFolder = { number: string; title: string; folder: DriveFile; invoices: { file: DriveFile; number: string | null }[] };

export const scanProposals: (folderId: string, o?: { from?: string }) => Promise<ProposalFolder[]> = scanMod.scanProposals;
export const scanProjects: (folderId: string, o?: { from?: string }) => Promise<ProjectFolder[]> = scanMod.scanProjects;
export const fileFromDrive: (meta: DriveFile) => Promise<File> = scanMod.fileFromDrive;

export const drive = {
  configured: driveMod.configured as () => boolean,
  connected: driveMod.connected as () => boolean,
  /** opens Google's popup — call it first thing in a click handler, before any await */
  connect: driveMod.connect as (o?: { email?: string }) => Promise<string>,
  loadGoogle: driveMod.loadGoogle as () => Promise<boolean>,
  onConnectionChange: driveMod.onConnectionChange as (fn: (on: boolean) => void) => () => void,
};
