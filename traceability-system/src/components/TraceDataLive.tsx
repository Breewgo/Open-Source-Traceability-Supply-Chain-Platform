"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { SupabaseClient } from "@supabase/supabase-js";
import TraceDataScreen, { SHIPPING_ROUTES_ID } from "@/components/TraceDataScreen";
import TraceTypeForm from "@/components/TraceTypeForm";
import TraceInstanceForm from "@/components/TraceInstanceForm";
import TraceInstanceDetails from "@/components/TraceInstanceDetails";
import ObjectQrPrint from "@/components/ObjectQrPrint";
import { Button, Card, ErrorText, Muted } from "@/components/ui";
import { removeTraceType, traceEventsCsv, type TraceEvent, type TraceType } from "@/lib/traceData";
import { fetchRecentFinalizedRoutes, subscribeToRoutes, type RecentRoute } from "@/lib/recentRoutes";
import { useTraceData } from "@/lib/useTraceData";

type Panel = { kind: "add" } | { kind: "create"; type: TraceType } |
  { kind: "remove"; type: TraceType } | { kind: "details"; record: TraceEvent } | null;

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
  const pending = useRef(false);
  const active = useRef(true);
  const latestRoutesRequest = useRef(0);
  useEffect(() => { active.current = true; return () => { active.current = false; }; }, []);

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
  const records = data?.events ?? [];
  const selectedTypeId = selectedId === SHIPPING_ROUTES_ID ? SHIPPING_ROUTES_ID
    : types.some((type) => type.id === selectedId) ||
      (selectedId === "uncategorized" && records.some((record) => !record.trace_type_id))
      ? selectedId : types[0]?.id ?? "uncategorized";
  const selectedType = types.find((type) => type.id === selectedTypeId);
  const available = Boolean(data) && !loading && !panel;

  function open(next: Panel) {
    setNotice("");
    setActionError("");
    setPanel(next);
  }

  async function remove() {
    if (panel?.kind !== "remove" || pending.current) return;
    pending.current = true;
    setRemoving(true);
    setActionError("");
    try {
      await removeTraceType(client, panel.type.id);
      if (!active.current) return;
      setPanel(null);
      setSelectedId("");
      setNotice("Trace removed.");
      await reload();
    } catch (cause) {
      if (active.current) setActionError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      pending.current = false;
      if (active.current) setRemoving(false);
    }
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
      {(error || routeError || actionError || notice || panel) && <div className="px-4 pt-4 md:px-6">
        <ErrorText>{error}</ErrorText>
        <ErrorText>{routeError}</ErrorText>
        <ErrorText>{actionError}</ErrorText>
        {notice && <p role="status" className="mb-3 text-green-800">{notice}</p>}
        {data && panel?.kind === "add" && <TraceTypeForm client={client} itemTypes={data.itemTypes}
          onCancel={() => open(null)} onSaved={(id) => {
            setSelectedId(id); setPanel(null); setNotice("Trace added."); void reload();
          }} />}
        {data && panel?.kind === "create" && <TraceInstanceForm client={client} traceType={panel.type}
          locations={data.locations} onCancel={() => open(null)} onSaved={() => {
            setPanel(null); setNotice("Trace instance created."); void reload();
          }} />}
        {panel?.kind === "remove" && <Card>
          <section role="alertdialog" aria-labelledby="remove-trace-title" aria-describedby="remove-trace-description">
            <h2 id="remove-trace-title" className="text-xl font-bold">Remove {panel.type.name}?</h2>
            <p id="remove-trace-description" className="my-3">This removes the trace definition. Traces with instances cannot be removed.</p>
            <div className="flex gap-3">
              <Button disabled={removing} onClick={remove}>{removing ? "Removing…" : "Confirm removal"}</Button>
              <Button variant="secondary" disabled={removing} onClick={() => open(null)}>Cancel</Button>
            </div>
          </section>
        </Card>}
        {panel?.kind === "details" && <TraceInstanceDetails record={panel.record}
          name={types.find((type) => type.id === panel.record.trace_type_id)?.name ?? "Uncategorized"} onClose={() => open(null)} />}
      </div>}
      <TraceDataScreen key={selectedTypeId} types={types} records={records} routes={routes ?? []}
        selectedTypeId={selectedTypeId}
        onSelectType={(id) => { setSelectedId(id); open(null); }}
        locked={Boolean(panel)}
        onAddTrace={available && selectedTypeId !== SHIPPING_ROUTES_ID ? () => open({ kind: "add" }) : undefined}
        onDeleteTrace={available && selectedType ? () => {
          if (selectedType.instance_count) { setActionError("This trace has instances and cannot be removed."); return; }
          open({ kind: "remove", type: selectedType });
        } : undefined}
        onCreateInstance={available && selectedType?.child_type_id ? () => open({ kind: "create", type: selectedType }) : undefined}
        onExport={exportCsv} onExportRoutes={exportRoutes} renderPrintAction={printedItems}
        onRecordAction={!panel && selectedTypeId !== SHIPPING_ROUTES_ID ? (record) => open({ kind: "details", record }) : undefined}
        onRouteAction={(route) => router.push(`/trace/route/${route.id}`)} />
      {selectedType && !selectedType.child_type_id && <div className="px-4 md:px-6">
        <Muted>Configure a child type for {selectedType.parent_name} in Object Data before creating instances.</Muted>
      </div>}
      <div className="flex flex-wrap items-center gap-3 px-4 pb-6 md:px-6">
        <Muted>{loading ? "Loading traces…" : live ? "Live: trace changes appear automatically." : "Not live. Press Refresh to see trace changes."}</Muted>
        <Button variant="secondary" disabled={loading} onClick={() => { void reload(); void loadRoutes(); }}>Refresh</Button>
      </div>
    </>
  );
}
