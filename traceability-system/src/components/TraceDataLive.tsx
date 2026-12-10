"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import AdminFormDialog from "@/components/AdminFormDialog";
import TraceDataScreen from "@/components/TraceDataScreen";
import TraceTypeForm from "@/components/TraceTypeForm";
import TraceInstanceForm from "@/components/TraceInstanceForm";
import TraceInstanceDetails from "@/components/TraceInstanceDetails";
import ObjectQrPrint, { type QrRecord } from "@/components/ObjectQrPrint";
import { Button, ErrorText, Muted } from "@/components/ui";
import { fetchSelectedObjectRecordDetails } from "@/lib/objectRecords";
import {
  deleteTraceInstance, removeTraceType, traceEventsCsv, traceItemLabel,
  type TraceEvent, type TraceInstanceType, type TraceType,
} from "@/lib/traceData";
import { useTraceData } from "@/lib/useTraceData";

type Panel = { kind: "add" } | { kind: "create"; type: TraceType } |
  { kind: "remove"; type: TraceType } | { kind: "details"; record: TraceEvent } |
  { kind: "delete"; record: TraceEvent } | { kind: "edit"; record: TraceEvent; type: TraceInstanceType } | null;

export default function TraceDataLive({ client, origin }: { client: SupabaseClient; origin?: string }) {
  const { data, error, loading, live, reload } = useTraceData(client);
  const [selectedId, setSelectedId] = useState("");
  const [panel, setPanel] = useState<Panel>(null);
  const [notice, setNotice] = useState("");
  const [actionError, setActionError] = useState("");
  const [removing, setRemoving] = useState(false);
  const [deletedIds, setDeletedIds] = useState<Set<string>>(() => new Set());
  const [recordActionOpener, setRecordActionOpener] = useState<HTMLElement | null>(null);
  const pending = useRef(false);
  const active = useRef(true);
  const focusAfterPanelClose = useRef<HTMLElement | null>(null);
  useEffect(() => { active.current = true; return () => { active.current = false; }; }, []);
  useLayoutEffect(() => {
    if (panel || !focusAfterPanelClose.current) return;
    const target = focusAfterPanelClose.current;
    focusAfterPanelClose.current = null;
    if (target.isConnected) target.focus({ preventScroll: true });
  }, [panel]);

  const types = data?.types ?? [];
  const records = data?.events.filter((record) => !deletedIds.has(record.link_id)) ?? [];
  const selectedTypeId = types.some((type) => type.id === selectedId) ||
      (selectedId === "uncategorized" && records.some((record) => !record.trace_type_id))
      ? selectedId : types[0]?.id ?? "uncategorized";
  const selectedType = types.find((type) => type.id === selectedTypeId);
  const available = Boolean(data) && !loading;
  const instanceName = panel?.kind === "details" || panel?.kind === "delete"
    ? types.find((type) => type.id === panel.record.trace_type_id)?.name ?? "Uncategorized"
    : "";

  function open(next: Panel) {
    setNotice("");
    setActionError("");
    setPanel(next);
  }

  function closeRecordPanel() {
    focusAfterPanelClose.current = recordActionOpener;
    open(null);
  }

  function openRecordPanel(kind: "details" | "edit" | "delete", record: TraceEvent, opener: HTMLElement | null) {
    setRecordActionOpener(opener);
    if (kind !== "edit") {
      open({ kind, record });
      return;
    }
    const parentType = data?.itemTypes.find(({ name }) => name === record.parent.type_name);
    const childType = data?.itemTypes.find(({ id }) => id === parentType?.childTypeId);
    const type = types.find(({ id }) => id === record.trace_type_id) ?? {
      id: "", name: "Uncategorized", parent_type_id: parentType?.id ?? "", parent_name: record.parent.type_name,
      child_type_id: childType?.id ?? null, child_name: childType?.name ?? null,
    };
    open({ kind, record, type });
  }

  async function remove() {
    if (pending.current || (panel?.kind !== "remove" && panel?.kind !== "delete")) return;
    if (panel.kind === "remove" && panel.type.instance_count) return;
    pending.current = true;
    setRemoving(true);
    setActionError("");
    try {
      if (panel.kind === "delete") await deleteTraceInstance(client, panel.record.link_id);
      else await removeTraceType(client, panel.type.id);
    } catch (cause) {
      // Keep the confirmation open and unlock it for retry.
      if (active.current) setActionError(cause instanceof Error ? cause.message : String(cause));
      return;
    } finally {
      pending.current = false;
      if (active.current) setRemoving(false);
    }
    if (!active.current) return;
    if (panel.kind === "delete") {
      setDeletedIds((ids) => new Set(ids).add(panel.record.link_id));
      setNotice("Trace instance deleted.");
    } else {
      setSelectedId("");
      setNotice("Trace removed.");
    }
    setPanel(null);
    void reload();
  }

  function downloadCsv(csv: string, name: string) {
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = name;
    document.body.append(anchor);
    try { anchor.click(); }
    finally { anchor.remove(); setTimeout(() => URL.revokeObjectURL(url), 0); }
  }

  function exportCsv(picked: TraceEvent[]) {
    downloadCsv(traceEventsCsv(picked, types), `trace-records-${new Date().toLocaleDateString("en-CA")}.csv`);
  }

  async function loadPrintRecords(ids: string[], signal: AbortSignal): Promise<QrRecord[]> {
    const itemTypes = new Map(data?.itemTypes.map((type) => [type.id, type]));
    const records = await fetchSelectedObjectRecordDetails(client, ids, signal);
    return records.map(({ item_type_id, ...record }) => {
      const type = itemTypes.get(item_type_id);
      if (!type) throw new Error("An object type is unavailable. Refresh the records and try again.");
      return { ...record, type };
    });
  }

  function printedItems(picked: TraceEvent[]) {
    return <ObjectQrPrint records={picked.flatMap(({ children }) => children)} loadRecords={loadPrintRecords} origin={origin} />;
  }

  return (
    <>
      {(error || notice) && <div className="px-4 pt-4 md:px-6">
        <ErrorText>{error}</ErrorText>
        {notice && <p role="status" className="mb-3 text-green-800">{notice}</p>}
      </div>}
      <TraceDataScreen key={selectedTypeId} types={types} records={records}
        selectedTypeId={selectedTypeId}
        onSelectType={(id) => { setSelectedId(id); open(null); }}
        locked={Boolean(panel)}
        onAddTrace={available ? () => open({ kind: "add" }) : undefined}
        onDeleteTrace={available && selectedType ? () => open({ kind: "remove", type: selectedType }) : undefined}
        onCreateInstance={available && selectedType?.child_type_id ? () => open({ kind: "create", type: selectedType }) : undefined}
        onExport={exportCsv} renderPrintAction={printedItems}
        onRecordAction={!panel ? (record, opener) => openRecordPanel("details", record, opener) : undefined}
        onEditRecord={!panel ? (record, opener) => openRecordPanel("edit", record, opener) : undefined}
        onDeleteRecord={!panel ? (record, opener) => openRecordPanel("delete", record, opener) : undefined} />
      {selectedType && !selectedType.child_type_id && <div className="px-4 md:px-6">
        <Muted>Set what {selectedType.parent_name} contains in Object Data before creating instances.</Muted>
      </div>}
      <div className="flex flex-wrap items-center gap-3 px-4 pb-6 md:px-6">
        <Muted>{loading ? "Loading traces…" : live ? "Live: trace changes appear automatically." : "Not live. Press Refresh to see trace changes."}</Muted>
        <Button variant="secondary" disabled={loading} onClick={() => { void reload(); }}>Refresh</Button>
      </div>
      {data && panel?.kind === "add" && <TraceTypeForm client={client} itemTypes={data.itemTypes}
        onCancel={() => open(null)} onSaved={(id) => {
          setSelectedId(id); setPanel(null); setNotice("Trace added."); void reload();
        }} />}
      {data && panel?.kind === "create" && <TraceInstanceForm client={client} traceType={panel.type}
        locations={data.locations} onCancel={() => open(null)} onSaved={() => {
          setPanel(null); setNotice("Trace instance created."); void reload();
        }} />}
      {data && panel?.kind === "edit" && <TraceInstanceForm client={client} traceType={panel.type} record={panel.record}
        locations={data.locations} onCancel={closeRecordPanel} returnFocusTo={recordActionOpener}
        onSaved={() => { closeRecordPanel(); setNotice("Trace instance updated."); void reload(); }} />}
      {panel?.kind === "remove" && (
        <AdminFormDialog title={`Remove ${panel.type.name}?`} confirmation busy={removing} onClose={() => open(null)}
          description={panel.type.instance_count > 0 ? (
            <ErrorText>This trace has instances and cannot be removed.</ErrorText>
          ) : (
            <p className="text-sm">This removes the trace definition. Traces with instances cannot be removed.</p>
          )}>
          <ErrorText>{actionError}</ErrorText>
          <div className="mt-4 flex gap-3">
            <Button variant="secondary" disabled={removing} onClick={() => open(null)}>
              {panel.type.instance_count > 0 ? "OK" : "Cancel"}
            </Button>
            {panel.type.instance_count === 0 && (
              <Button disabled={removing} onClick={remove}>{removing ? "Removing…" : "Confirm removal"}</Button>
            )}
          </div>
        </AdminFormDialog>
      )}
      {panel?.kind === "details" && <TraceInstanceDetails record={panel.record} name={instanceName}
        returnFocusTo={recordActionOpener} onClose={closeRecordPanel} />}
      {panel?.kind === "delete" && (
        <AdminFormDialog title={`Delete ${instanceName} instance?`} confirmation busy={removing} onClose={closeRecordPanel}
          returnFocusTo={recordActionOpener}
          description={<p className="text-sm">
            Permanently remove the trace for {traceItemLabel(panel.record.parent)} and {panel.record.child_count} linked {panel.record.child_count === 1 ? "item" : "items"}.
          </p>}>
          <p className="wrap-anywhere font-mono text-xs text-gray-600">{panel.record.link_id}</p>
          <ErrorText>{actionError}</ErrorText>
          <div className="mt-4 flex gap-3">
            <Button variant="secondary" disabled={removing} onClick={() => open(null)}>Cancel</Button>
            <Button className="bg-red-700 hover:bg-red-800" disabled={removing} onClick={remove}>
              {removing ? "Deleting…" : "Yes, delete"}
            </Button>
          </div>
        </AdminFormDialog>
      )}
    </>
  );
}
