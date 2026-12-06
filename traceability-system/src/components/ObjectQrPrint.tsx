"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal, flushSync } from "react-dom";
import { Button, ErrorText } from "@/components/ui";
import { traceUrl } from "@/lib/items";
import { qrSvgDataUrl } from "@/lib/qrImage";
import { shortObjectId, type ObjectRecord } from "@/lib/objectRecords";

type Props = { records: Pick<ObjectRecord, "id">[]; name: string; origin?: string; buttonLabel?: string };
type Label = { id: string; qr: string };

export default function ObjectQrPrint({ records, name, origin, buttonLabel = "Print QR" }: Props) {
  const [labels, setLabels] = useState<Label[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [host, setHost] = useState<HTMLElement | null>(null);
  const sheet = useRef<HTMLElement>(null);
  const lifecycle = useRef(0);
  const pending = useRef(false);
  const printing = useRef(false);

  useEffect(() => {
    const current = lifecycle.current;
    const finish = () => {
      if (!printing.current) return;
      printing.current = false;
      pending.current = false;
      sheet.current?.remove();
      sheet.current = null;
      setHost(null);
      setLabels([]);
      setBusy(false);
    };
    window.addEventListener("afterprint", finish);
    return () => {
      lifecycle.current = current + 1;
      window.removeEventListener("afterprint", finish);
      // Activity keeps component state when a route is hidden. The portal host
      // is owned here so its print CSS is removed immediately on deactivation.
      sheet.current?.remove();
      sheet.current = null;
      pending.current = false;
      printing.current = false;
      setHost(null);
      setLabels([]);
      setBusy(false);
      setError("");
    };
  }, []);

  async function print() {
    if (pending.current || records.length === 0) return;
    pending.current = true;
    const current = lifecycle.current;
    setBusy(true);
    setError("");
    try {
      const unique = [...new Map(records.map((record) => [record.id, record])).values()];
      const prepared = await Promise.all(unique.map(async ({ id }) => ({
        id, qr: await qrSvgDataUrl(traceUrl(origin ?? window.location.origin, id)),
      })));
      if (current !== lifecycle.current) return;
      const container = document.createElement("section");
      container.setAttribute("data-object-qr-sheet", "");
      container.setAttribute("aria-label", "Object QR labels");
      container.className = "hidden print:grid print:grid-cols-2 print:gap-6 print:p-6";
      sheet.current = container;
      document.body.append(container);
      flushSync(() => { setHost(container); setLabels(prepared); });
      await Promise.all([...container.querySelectorAll("img")].map((img) => img.decode?.()));
      if (current !== lifecycle.current) return;
      printing.current = true;
      window.print();
    } catch (cause) {
      if (current !== lifecycle.current) return;
      // Remove any incomplete print sheet and unlock the action for a retry.
      printing.current = false;
      pending.current = false;
      sheet.current?.remove();
      sheet.current = null;
      setHost(null);
      setLabels([]);
      setBusy(false);
      setError(cause instanceof Error ? cause.message : String(cause));
    }
  }

  return (
    <>
      <div>
        <Button variant="secondary" onClick={print} disabled={busy || records.length === 0}>
          {busy ? "Printing QR labels…" : buttonLabel}
        </Button>
        <ErrorText>{error}</ErrorText>
      </div>
      {host && labels.length > 0 && createPortal(
        <>
          <style>{"@media print { body > :not([data-object-qr-sheet]) { display: none !important; } }"}</style>
          {labels.map((label) => (
            <article key={label.id} className="flex break-inside-avoid flex-col items-center gap-2 text-black">
              {/* eslint-disable-next-line @next/next/no-img-element -- generated QR SVG data URL */}
              <img src={label.qr} alt={`QR code for ${label.id}`} className="size-48" />
              <p className="font-semibold">{name} {shortObjectId(label)}</p>
              <p className="font-mono text-[10px]">{label.id}</p>
            </article>
          ))}
        </>, host,
      )}
    </>
  );
}
