// The Google Apps Script that tells the portal which invoices were emailed. It's pasted into
// script.google.com once, signed in to the studio's mailbox, and runs every ten minutes there.
// It can only read mail. For emails that look like invoices it sends the portal the
// recipients, subject, attachment names and time; the matching is in the database (0054).
import { SUPABASE_ANON_KEY, SUPABASE_URL } from "@portal-config";

export const gmailScript = (key: string) => `// Tipolo Portal: tells the portal when an invoice is emailed. Made in Settings > Gmail.
const PORTAL = ${JSON.stringify(SUPABASE_URL)};
const PUBLIC_KEY = ${JSON.stringify(SUPABASE_ANON_KEY)};
const KEY = ${JSON.stringify(key)};   // keep this private

// Run this once.
function start() {
  stop();
  ScriptApp.newTrigger("check").timeBased().everyMinutes(10).create();
  check();
}

function stop() {
  ScriptApp.getProjectTriggers().forEach((t) => ScriptApp.deleteTrigger(t));
}

function check() {
  const saved = PropertiesService.getScriptProperties();
  const now = Math.floor(Date.now() / 1000);
  // from an hour before the last check; the first one looks back two weeks
  const last = Number(saved.getProperty("checked"));
  const since = last ? last - 3600 : now - 14 * 86400;
  const emails = [];
  let pageToken;
  do {
    const page = Gmail.Users.Messages.list("me", { q: "in:sent after:" + since + " {has:attachment subject:invoice}", maxResults: 100, pageToken });
    (page.messages || []).forEach((m) => {
      // names and addresses only, not the message or the files
      const mail = Gmail.Users.Messages.get("me", m.id, { fields: "id,internalDate,payload(headers,filename,parts(filename,parts(filename,parts(filename))))" });
      const header = (name) => mail.payload.headers.filter((h) => h.name.toLowerCase() === name).map((h) => h.value).join(", ");
      const files = [];
      const walk = (part) => { if (part.filename) files.push(part.filename); (part.parts || []).forEach(walk); };
      walk(mail.payload);
      const subject = header("subject");
      if (!/invoice|\\d{5}-\\d{2,3}/i.test([subject].concat(files).join(" "))) return;
      const to = [header("to"), header("cc"), header("bcc")].join(", ").match(/[^\\s<>,;:"'()]+@[^\\s<>,;:"'()]+/g) || [];
      emails.push({ id: mail.id, sent_at: new Date(Number(mail.internalDate)).toISOString(), to, subject, files });
    });
    pageToken = page.nextPageToken;
  } while (pageToken);

  const reply = JSON.parse(UrlFetchApp.fetch(PORTAL + "/rest/v1/rpc/report_invoice_emails", {
    method: "post", contentType: "application/json", headers: { apikey: PUBLIC_KEY },
    payload: JSON.stringify({ p_key: KEY, p_emails: emails }),
  }).getContentText());
  if (!reply.on) return stop();       // turned off in the portal, or replaced by a newer script
  saved.setProperty("checked", String(now));
}
`;

export const gmailManifest = JSON.stringify({
  timeZone: "America/Vancouver",
  runtimeVersion: "V8",
  exceptionLogging: "STACKDRIVER",
  dependencies: { enabledAdvancedServices: [{ userSymbol: "Gmail", serviceId: "gmail", version: "v1" }] },
  oauthScopes: [
    "https://www.googleapis.com/auth/gmail.readonly",
    "https://www.googleapis.com/auth/script.external_request",
    "https://www.googleapis.com/auth/script.scriptapp",
  ],
}, null, 2);
