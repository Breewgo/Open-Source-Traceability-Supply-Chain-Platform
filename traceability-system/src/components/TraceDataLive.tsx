"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal, flushSync } from "react-dom";
import { useRouter } from "next/navigation";
import type { SupabaseClient } from "@supabase/supabase-js";
import TraceDataScreen, { type TraceRecord } from "@/components/TraceDataScreen";
import { Button, ErrorText, Muted } from "@/components/ui";
import { traceUrl } from "@/lib/items";
import { qrSvgDataUrl } from "@/lib/qrImage";
import { fetchRecentScans, subscribeToScans, type RecentScan } from "@/lib/recentScans";
import { fetchRecentFinalizedRoutes, type RecentRoute } from "@/lib/recentRoutes";

// Feeds the Trace Data table (TraceDataScreen) with the company's recent scans,
// updated live through Supabase Realtime. Every scan today is a field scan of a
// bin, so they're listed under Harvest; scans don't record a line yet ("—").
// Export downloads a CSV, Print QR prints the selected bins' labels, and a row's
// ⋮ opens that bin's consumer page. A scan that reached the server a minute or
// more after it was made (the phone was offline) also shows when it synced.

const RECENT = 200;
const short = (id: string) => id.slice(-8);
type Label = { itemId: string; itemType: string; qr: string };

export function toTraceRecords(scans: RecentScan[]): { records: TraceRecord[]; byRecord: Map<string, RecentScan> } {
  const byRecord = new Map<string, RecentScan>();
  const records = scans.map((scan) => {
    // The table shows the record id; use the short form unless two scans share it.
    const id = byRecord.has(short(scan.id)) ? scan.id : short(scan.id);
    byRecord.set(id, scan);
    return {
      id,
      traceType: "Harvest" as const,
      lineId: "—",
      binId: `${scan.itemType} ${short(scan.itemId)}`,
      user: scan.scannedBy,
      timestamp: syncedLate(scan) ? `${new Date(scan.scannedAt).toLocaleString()} · synced ${syncedAt(scan)}` : new Date(scan.scannedAt).toLocaleString(),
    };
  });
  return { records, byRecord };
}

const syncedLate = (scan: RecentScan) => new Date(scan.receivedAt).getTime() - new Date(scan.scannedAt).getTime() >= 60_000;
// Just the time if it synced the same day, to keep the Timestamp column narrow.
function syncedAt(scan: RecentScan) {
  const scanned = new Date(scan.scannedAt);
  const received = new Date(scan.receivedAt);
  return scanned.toDateString() === received.toDateString()
    ? received.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })
    : received.toLocaleString();
}

// Quoted cells, and a leading ' on anything a spreadsheet would run as a formula
// (including cells starting with a tab or carriage return, per OWASP).
const cell = (value: string) => `"${(/^\s*[=+\-@]|^[\t\r]/.test(value) ? `'${value}` : value).replaceAll('"', '""')}"`;
export function scansCsv(scans: RecentScan[]) {
  const rows = [
    ["Scan ID", "Item", "Item ID", "Scanned by", "Scanned at", "Synced at"],
    ...scans.map((s) => [s.id, s.itemType, s.itemId, s.scannedBy, s.scannedAt, s.receivedAt]),
  ];
  return "﻿" + rows.map((row) => row.map(cell).join(",")).join("\r\n");
}

export function routesCsv(routes: RecentRoute[]) {
  const rows = [
    ["Route ID", "Created by", "Finalized at"],
    ...routes.map((route) => [route.id, route.createdByName, route.finalizedAt]),
  ];
  return "\uFEFF" + rows.map((row) => row.map(cell).join(",")).join("\r\n");
}

export default function TraceDataLive({ client, origin }: { client: SupabaseClient; origin?: string }) {
  const router = useRouter();
  const [scans, setScans] = useState<RecentScan[] | null>(null);
  const [routes, setRoutes] = useState<RecentRoute[] | null>(null);
  const [error, setError] = useState("");
  const [live, setLive] = useState(false);
  const [labels, setLabels] = useState<Label[]>([]);
  const [host, setHost] = useState<HTMLElement | null>(null);
  const preparing = useRef(false); // building labels; ignore extra clicks meanwhile
  const sheetRef = useRef<HTMLElement | null>(null);
  const mounted = useRef(true);
  const latest = useRef(0); // only the newest load may update the list

  const load = useCallback(async () => {
    const request = ++latest.current;
    try {
      const [found, finalizedRoutes] = await Promise.all([
        fetchRecentScans(client, RECENT),
        fetchRecentFinalizedRoutes(client, RECENT),
      ]);
      if (request !== latest.current) return; // a newer Refresh or live reload won
      setScans(found);
      setRoutes(finalizedRoutes);
      setError("");
    } catch (e) {
      if (request === latest.current) setError(e instanceof Error ? e.message : String(e));
    }
  }, [client]);

  useEffect(() => {
    const first = setTimeout(load, 0);
    // A new row arrives without the scanner's name or item type, so reload the list.
    const unsubscribe = subscribeToScans(client, load, (status) => setLive(status === "SUBSCRIBED"));
    return () => {
      clearTimeout(first);
      unsubscribe();
    };
  }, [client, load]);

  // The print sheet lives on <body> (like Object Data's labels) so only the labels print.
  // It stays until "afterprint": some mobile browsers return from print() right away.
  const clearSheet = useCallback(() => {
    sheetRef.current?.remove();
    sheetRef.current = null;
    setHost(null);
    setLabels([]);
  }, []);

  useEffect(() => {
    mounted.current = true;
    window.addEventListener("afterprint", clearSheet);
    return () => {
      mounted.current = false;
      window.removeEventListener("afterprint", clearSheet);
      clearSheet();
    };
  }, [clearSheet]);

  const { records, byRecord } = toTraceRecords(scans ?? []);
  const recentRoutes = routes ?? [];
  const routeRecords = recentRoutes.map((route) => ({
    id: `route-${short(route.id)}`,
    traceType: "Shipping" as const,
    lineId: "—",
    binId: `Route ${short(route.id)}`,
    user: route.createdByName,
    timestamp: new Date(route.finalizedAt).toLocaleString(),
  }));
  const byRouteRecord = new Map(
    routeRecords.map((record, index) => [record.id, recentRoutes[index]])
  );
  const allRecords = [...records, ...routeRecords];
  const scansFor = (picked: TraceRecord[]) => picked.map((r) => byRecord.get(r.id)).filter((s): s is RecentScan => Boolean(s));
  const routesFor = (picked: TraceRecord[]) =>
    picked.map((record) => byRouteRecord.get(record.id)).filter((route): route is RecentRoute => Boolean(route));

  function exportCsv(picked: TraceRecord[]) {
    const pickedRoutes = routesFor(picked);
    const isShippingExport = pickedRoutes.length > 0;
    const csv = isShippingExport ? routesCsv(pickedRoutes) : scansCsv(scansFor(picked));
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `${isShippingExport ? "shipping-routes" : "harvest-scans"}-${new Date().toLocaleDateString("en-CA")}.csv`; // local YYYY-MM-DD
    document.body.append(link);
    try {
      link.click();
    } finally {
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 0);
    }
  }

  async function printQr(picked: TraceRecord[]) {
    if (preparing.current) return;
    preparing.current = true;
    try {
      // One label per bin, even if it was scanned more than once.
      const items = [...new Map(scansFor(picked).map((s) => [s.itemId, s])).values()];
      const prepared = await Promise.all(
        items.map(async (s) => ({ itemId: s.itemId, itemType: s.itemType, qr: await qrSvgDataUrl(traceUrl(origin ?? window.location.origin, s.itemId)) }))
      );
      if (!mounted.current) return; // the admin left Trace Data meanwhile
      clearSheet(); // a previous sheet, if "afterprint" never came
      const container = document.createElement("section");
      container.setAttribute("data-trace-qr-sheet", "");
      container.setAttribute("aria-label", "Bin QR labels");
      container.className = "hidden print:grid print:grid-cols-2 print:gap-6 print:p-6";
      document.body.append(container);
      sheetRef.current = container;
      flushSync(() => {
        setHost(container);
        setLabels(prepared);
      });
      await Promise.all([...container.querySelectorAll("img")].map((img) => img.decode?.().catch(() => {})));
      if (!mounted.current) return;
      window.print();
    } catch (e) {
      clearSheet();
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      preparing.current = false;
    }
  }

  return (
    <>
      {error && (
        <div className="px-4 pt-4 md:px-6">
          <ErrorText>{error}</ErrorText>
        </div>
      )}
      <TraceDataScreen
        records={allRecords}
        onExport={exportCsv}
        onPrintQr={printQr}
        onRecordAction={(record) => {
          const route = byRouteRecord.get(record.id);
          if (route) {
            router.push(`/trace/route/${route.id}`);
            return;
          }
          const scan = byRecord.get(record.id);
          if (scan) router.push(`/trace/${scan.itemId}`);
        }}
      />
      <div className="flex flex-wrap items-center gap-3 px-4 pb-6 md:px-6">
        <Muted className="font-normal">
          {!scans && !error ? "Loading scans…" : live ? "● Live: new scans appear automatically." : "Not live. Press Refresh to see new scans."}
        </Muted>
        <Button variant="secondary" onClick={load}>
          Refresh
        </Button>
      </div>
      {host &&
        labels.length > 0 &&
        createPortal(
          <>
            <style>{"@media print { body > :not([data-trace-qr-sheet]) { display: none !important; } }"}</style>
            {labels.map((label) => (
              <article key={label.itemId} className="flex break-inside-avoid flex-col items-center gap-2 text-black">
                {/* eslint-disable-next-line @next/next/no-img-element -- generated QR SVG data URL */}
                <img src={label.qr} alt={`QR code for ${label.itemType} ${short(label.itemId)}`} className="size-48" />
                <p className="font-semibold">
                  {label.itemType} {short(label.itemId)}
                </p>
                <p className="font-mono text-[10px]">{label.itemId}</p>
              </article>
            ))}
          </>,
          host
        )}
    </>
  );
}
