// Undo: anything that offers an Undo toast also goes on this stack, so ⌘Z (or the
// command bar) can take back the last change after the toast has gone.
import { toast } from "sonner";

type Entry = { id: number; label: string; at: number; run: () => unknown; toast?: string | number };
const LIFE = 15 * 60_000;         // older than this and the moment has passed
let stack: Entry[] = [];
let seq = 0;
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());

export function onUndoChange(f: () => void) { subs.add(f); return () => { subs.delete(f); }; }
const fresh = () => (stack = stack.filter((e) => Date.now() - e.at < LIFE));
export const lastUndo = (): Entry | undefined => fresh().at(-1);

async function take(e: Entry | undefined) {
  if (!e || !stack.includes(e)) return;
  stack = stack.filter((x) => x !== e);
  emit();
  if (e.toast != null) toast.dismiss(e.toast);
  try { await e.run(); toast(`Undone: ${e.label}`); }
  catch (err) { toast.error((err as Error).message); }
}
export const undoLast = () => take(lastUndo());

/* a success toast with an Undo button, remembered for ⌘Z */
export function undoable(label: string, run: () => unknown) {
  const e: Entry = { id: ++seq, label, at: Date.now(), run };
  stack = [...fresh(), e].slice(-20);
  emit();
  e.toast = toast.success(label, { action: { label: "Undo", onClick: () => take(e) } });
}

/* ⌘Z / Ctrl+Z outside a text field */
export function isTyping(t: EventTarget | null) {
  const el = t as HTMLElement | null;
  return !!el && (el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName));
}
