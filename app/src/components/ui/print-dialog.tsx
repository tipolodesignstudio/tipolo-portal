// A self-contained HTML page shown in a dialog, printed or saved as a PDF from the same frame.
import * as React from "react";
import { Printer } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";

export function PrintDialog({ title, html, error, onClose }: { title: string; html: string | null; error?: Error | null; onClose: () => void }) {
  const frame = React.useRef<HTMLIFrameElement>(null);
  return (
    <Dialog open size="xl" onOpenChange={(v) => !v && onClose()} title={title}
      footer={<Button disabled={!html} onClick={() => frame.current?.contentWindow?.print()}><Printer />Print or save as PDF</Button>}>
      {error ? <p className="text-sm text-bad">{error.message}</p>
        : html ? <iframe ref={frame} title={title} className="h-[62vh] w-full rounded-md border border-border bg-white" srcDoc={html} />
        : <div className="h-[62vh] animate-pulse rounded-md bg-bg-alt" />}
    </Dialog>
  );
}
