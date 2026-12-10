"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal, flushSync } from "react-dom";
import AdminFormDialog from "@/components/AdminFormDialog";
import { Button, ErrorText } from "@/components/ui";
import { traceUrl } from "@/lib/items";
import { qrSvgDataUrl } from "@/lib/qrImage";
import { shortObjectId, type ObjectRecordDetails } from "@/lib/objectRecords";

export type QrRecord = Pick<ObjectRecordDetails, "id" | "data"> & {
  created_at?: string;
  type: { name: string; fields: { key: string; label: string }[] };
};

type Props = { origin?: string; buttonLabel?: string } & (
  { records: QrRecord[]; loadRecords?: never } |
  { records: Pick<QrRecord, "id">[]; loadRecords: (ids: string[], signal: AbortSignal) => Promise<QrRecord[]> }
);
type PrintField = { id: string; label: string; optionLabel?: string; read: (record: QrRecord) => string };
type Label = { id: string; qr: string; fields: { id: string; label: string; value: string }[] };
type Configuration = { records: QrRecord[] | null; selected: Set<string> };

function printFields(records: QrRecord[]): PrintField[] {
  const types = new Map(records.map(({ type }) => [type.name, type]));
  const fields: PrintField[] = [...types.values()].flatMap(({ name, fields }) => fields.map(({ key, label }) => ({
    id: JSON.stringify([name, key]), label,
    optionLabel: types.size > 1 ? `${label} (${name})` : label,
    read(record: QrRecord) {
      if (record.type.name !== name || !Object.hasOwn(record.data, key)) return "";
      const value = record.data[key];
      return typeof value === "string" || typeof value === "number" ? String(value) : "";
    },
  })));
  if (records.some((record) => record.created_at)) {
    fields.push({ id: "created", label: "Created", read: ({ created_at }) => created_at ? new Date(created_at).toLocaleString() : "" });
  }
  fields.push({ id: "short-id", label: "Short ID", read: shortObjectId }, { id: "uuid", label: "UUID", read: ({ id }) => id });
  return fields;
}

export default function ObjectQrPrint(props: Props) {
  const { records, origin, buttonLabel = "Print QR" } = props;
  const [configuration, setConfiguration] = useState<Configuration | null>(null);
  const [labels, setLabels] = useState<Label[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [host, setHost] = useState<HTMLElement | null>(null);
  const sheet = useRef<HTMLElement>(null);
  const lifecycle = useRef(0);
  const pending = useRef(false);
  const printing = useRef(false);
  const loading = useRef<AbortController | null>(null);
  const options = configuration?.records ? printFields(configuration.records) : [];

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
      setConfiguration(null);
    };
    window.addEventListener("afterprint", finish);
    return () => {
      lifecycle.current = current + 1;
      window.removeEventListener("afterprint", finish);
      // Activity keeps component state when a route is hidden. The portal host
      // is owned here so its print CSS is removed immediately on deactivation.
      sheet.current?.remove();
      sheet.current = null;
      loading.current?.abort();
      loading.current = null;
      pending.current = false;
      printing.current = false;
      setHost(null);
      setLabels([]);
      setBusy(false);
      setError("");
      setConfiguration(null);
    };
  }, []);

  async function configure() {
    setError("");
    const selected = new Set<string>();
    if (!props.loadRecords) {
      const unique = [...new Map(props.records.map((record) => [record.id, record])).values()];
      setConfiguration({ records: unique, selected });
      return;
    }
    setConfiguration({ records: null, selected });
    const controller = new AbortController();
    loading.current = controller;
    try {
      const ids = [...new Set(records.map(({ id }) => id))];
      const loaded = await props.loadRecords(ids, controller.signal);
      if (!controller.signal.aborted) setConfiguration({ records: loaded, selected });
    } catch (cause) {
      // Keep the dialog open so the admin can retry the read or cancel.
      if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      if (loading.current === controller) loading.current = null;
    }
  }

  function closeConfiguration() {
    loading.current?.abort();
    setConfiguration(null);
    setError("");
  }

  function toggleField(id: string, checked: boolean) {
    setConfiguration((current) => {
      if (!current) return current;
      const selected = new Set(current.selected);
      if (checked) selected.add(id);
      else selected.delete(id);
      return { ...current, selected };
    });
  }

  async function print() {
    if (pending.current || !configuration?.records?.length) return;
    pending.current = true;
    const current = lifecycle.current;
    setBusy(true);
    setError("");
    try {
      const fields = options.filter(({ id }) => configuration.selected.has(id));
      const prepared = await Promise.all(configuration.records.map(async (record) => ({
        id: record.id, qr: await qrSvgDataUrl(traceUrl(origin ?? window.location.origin, record.id)),
        fields: fields.flatMap(({ id, label, read }) => {
          const value = read(record);
          return value.trim() ? [{ id, label, value }] : [];
        }),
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
      <Button variant="secondary" onClick={configure} disabled={!records.length}>{buttonLabel}</Button>
      {configuration && (
        <AdminFormDialog title="Print QR labels" onClose={closeConfiguration} busy={busy}>
          {configuration.records ? (
            <fieldset disabled={busy} className="grid gap-1">
              <legend className="mb-2 text-sm font-semibold">Fields to print below each QR code</legend>
              {options.map(({ id, label, optionLabel }) => (
                <label key={id} className="flex items-start gap-2 rounded px-2 py-1.5 text-sm hover:bg-gray-100">
                  <input type="checkbox" className="mt-0.5 size-4 shrink-0 accent-primary" checked={configuration.selected.has(id)}
                    onChange={(event) => toggleField(id, event.target.checked)} />
                  <span className="min-w-0 wrap-anywhere">{optionLabel ?? label}</span>
                </label>
              ))}
            </fieldset>
          ) : !error && <p role="status" className="text-sm">Loading label fields…</p>}
          <ErrorText>{error}</ErrorText>
          <div className="mt-4 flex flex-wrap justify-end gap-2">
            <Button variant="secondary" onClick={closeConfiguration} disabled={busy}>Cancel</Button>
            {configuration.records ? (
              <Button onClick={print} disabled={busy}>{busy ? "Printing QR labels…" : "Print"}</Button>
            ) : error && <Button onClick={configure} disabled={!records.length}>Retry loading fields</Button>}
          </div>
        </AdminFormDialog>
      )}
      {host && labels.length > 0 && createPortal(
        <>
          <style>{"@media print { body > :not([data-object-qr-sheet]) { display: none !important; } }"}</style>
          {labels.map((label) => (
            <article key={label.id} className="flex break-inside-avoid flex-col items-center gap-2 text-black">
              {/* eslint-disable-next-line @next/next/no-img-element -- generated QR SVG data URL */}
              <img src={label.qr} alt="Trace QR code" className="size-48" />
              {label.fields.length > 0 && (
                <dl className="w-full space-y-1 text-center text-sm">
                  {label.fields.map(({ id, label, value }) => (
                    <div key={id} className="wrap-anywhere">
                      <dt className="inline font-semibold">{label}</dt>{" "}<dd className="inline font-normal">{value}</dd>
                    </div>
                  ))}
                </dl>
              )}
            </article>
          ))}
        </>, host,
      )}
    </>
  );
}
