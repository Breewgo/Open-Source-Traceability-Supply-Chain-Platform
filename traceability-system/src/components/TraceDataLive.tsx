"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { SupabaseClient } from "@supabase/supabase-js";
import AdminFormDialog from "@/components/AdminFormDialog";
import TraceDataScreen, { SHIPPING_ROUTES_ID } from "@/components/TraceDataScreen";
import TraceTypeForm from "@/components/TraceTypeForm";
import TraceInstanceForm from "@/components/TraceInstanceForm";
import TraceInstanceDetails from "@/components/TraceInstanceDetails";
import ObjectQrPrint from "@/components/ObjectQrPrint";
import { Button, ErrorText, Muted } from "@/components/ui";
import { deleteTraceInstance, removeTraceType, traceEventsCsv, traceItemLabel, type TraceEvent, type TraceType } from "@/lib/traceData";
import { fetchRecentFinalizedRoutes, subscribeToRoutes, type RecentRoute } from "@/lib/recentRoutes";
import { useTraceData } from "@/lib/useTraceData";

type Panel = { kind: "add" } | { kind: "create"; type: TraceType } |
  { kind: "remove"; type: TraceType } | { kind: "details"; record: TraceEvent } |
  { kind: "delete"; record: TraceEvent } | null;

const RECENT_ROUTES = 200;
const routeCsvCell = (value: string) =>
  `"${(/^\s*[=+\-@]|^[\t\r]/.test(value) ? `'${value}` : value).replaceAll('"', '""')}"`;

export function routesCsv(routes: RecentRoute[]) {
  const rows = [
    ["Route ID", "Created by", "Finalized at"],
    ...routes.map((route) => [route.id, route.createdByName, route.finalizedAt]),
  ];
  return "\uFEFF" + rows.map((row) => row.map(routeCsvCell).join(",")).join("\r\n");
}

export default function TraceDataLive({ client, origin }: { client: SupabaseClient; origin?: string }) {
  const router = useRouter();
  const { data, error, loading, live, reload } = useTraceData(client);
  const [selectedId, setSelectedId] = useState("");
  const [panel, setPanel] = useState<Panel>(null);
  const [notice, setNotice] = useState("");
  const [actionError, setActionError] = useState("");
  const [routes, setRoutes] = useState<RecentRoute[] | null>(null);
  const [routeError, setRouteError] = useState("");
  const [removing, setRemoving] = useState(false);
  const [deletedIds, setDeletedIds] = useState<Set<string>>(() => new Set());
  const [recordActionOpener, setRecordActionOpener] = useState<HTMLElement | null>(null);
  const pending = useRef(false);
  const active = useRef(true);
  const latestRoutesRequest = useRef(0);
  const focusAfterPanelClose = useRef<HTMLElement | null>(null);
  useEffect(() => { active.current = true; return () => { active.current = false; }; }, []);
  useLayoutEffect(() => {
    if (panel || !focusAfterPanelClose.current) return;
    const target = focusAfterPanelClose.current;
    focusAfterPanelClose.current = null;
    if (target.isConnected) target.focus({ preventScroll: true });
  }, [panel]);

  const loadRoutes = useCallback(async () => {
    const request = ++latestRoutesRequest.current;
    try {
      const recentRoutes = await fetchRecentFinalizedRoutes(client, RECENT_ROUTES);
      if (request !== latestRoutesRequest.current) return;
      setRoutes(recentRoutes);
      setRouteError("");
    } catch (cause) {
      if (request === latestRoutesRequest.current) {
        setRouteError(cause instanceof Error ? cause.message : String(cause));
      }
    }
  }, [client]);

  useEffect(() => {
    const first = setTimeout(() => { void loadRoutes(); }, 0);
    const unsubscribe = subscribeToRoutes(client, () => { void loadRoutes(); });
    return () => {
      clearTimeout(first);
      latestRoutesRequest.current += 1;
      unsubscribe();
    };
  }, [client, loadRoutes]);

  const types = data?.types ?? [];
  const records = data?.events.filter((record) => !deletedIds.has(record.link_id)) ?? [];
  const selectedTypeId = selectedId === SHIPPING_ROUTES_ID ? SHIPPING_ROUTES_ID
    : types.some((type) => type.id === selectedId) ||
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

  function exportRoutes(picked: RecentRoute[]) {
    downloadCsv(routesCsv(picked), `shipping-routes-${new Date().toLocaleDateString("en-CA")}.csv`);
  }

  function printedItems(picked: TraceEvent[]) {
    const children = picked.flatMap((record) => record.children);
    const names = new Set(children.map((child) => child.type_name));
    return <ObjectQrPrint records={children.map(({ id }) => ({ id }))} name={names.size === 1 ? children[0].type_name : "Item"} origin={origin} />;
  }

  return (
    <>
      {(error || routeError || notice) && <div className="px-4 pt-4 md:px-6">
        <ErrorText>{error}</ErrorText>
        <ErrorText>{routeError}</ErrorText>
        {notice && <p role="status" className="mb-3 text-green-800">{notice}</p>}
      </div>}
      <TraceDataScreen key={selectedTypeId} types={types} records={records} routes={routes ?? []}
        selectedTypeId={selectedTypeId}
        onSelectType={(id) => { setSelectedId(id); open(null); }}
        locked={Boolean(panel)}
        onAddTrace={available && selectedTypeId !== SHIPPING_ROUTES_ID ? () => open({ kind: "add" }) : undefined}
        onDeleteTrace={available && selectedType ? () => open({ kind: "remove", type: selectedType }) : undefined}
        onCreateInstance={available && selectedType?.child_type_id ? () => open({ kind: "create", type: selectedType }) : undefined}
        onExport={exportCsv} onExportRoutes={exportRoutes} renderPrintAction={printedItems}
        onRecordAction={!panel && selectedTypeId !== SHIPPING_ROUTES_ID ? (record, opener) => {
          setRecordActionOpener(opener);
          open({ kind: "details", record });
        } : undefined}
        onDeleteRecord={!panel && selectedTypeId !== SHIPPING_ROUTES_ID ? (record, opener) => {
          setRecordActionOpener(opener);
          open({ kind: "delete", record });
        } : undefined}
        onRouteAction={(route) => router.push(`/trace/route/${route.id}`)} />
      {selectedType && !selectedType.child_type_id && <div className="px-4 md:px-6">
        <Muted>Configure a child type for {selectedType.parent_name} in Object Data before creating instances.</Muted>
      </div>}
      <div className="flex flex-wrap items-center gap-3 px-4 pb-6 md:px-6">
        <Muted>{loading ? "Loading traces…" : live ? "Live: trace changes appear automatically." : "Not live. Press Refresh to see trace changes."}</Muted>
        <Button variant="secondary" disabled={loading} onClick={() => { void reload(); void loadRoutes(); }}>Refresh</Button>
      </div>
      {data && panel?.kind === "add" && <TraceTypeForm client={client} itemTypes={data.itemTypes}
        onCancel={() => open(null)} onSaved={(id) => {
          setSelectedId(id); setPanel(null); setNotice("Trace added."); void reload();
        }} />}
      {data && panel?.kind === "create" && <TraceInstanceForm client={client} traceType={panel.type}
        locations={data.locations} onCancel={() => open(null)} onSaved={() => {
          setPanel(null); setNotice("Trace instance created."); void reload();
        }} />}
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
            Permanently remove the trace linking {traceItemLabel(panel.record.parent)} to {panel.record.child_count} child {panel.record.child_count === 1 ? "item" : "items"}.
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
