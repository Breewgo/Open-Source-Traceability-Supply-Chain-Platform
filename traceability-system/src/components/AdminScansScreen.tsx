"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import Link from "next/link";
import type { SupabaseClient } from "@supabase/supabase-js";
import { Button, Card, ErrorText, Muted, Screen } from "@/components/ui";
import { traceUrl } from "@/lib/items";
import { printLabel } from "@/lib/printLabel";
import { qrSvgDataUrl } from "@/lib/qrImage";
import { fetchRecentScans, subscribeToScans, type RecentScan } from "@/lib/recentScans";

// Admin Dashboard: recent scans, updated live through Supabase Realtime.
type Label = { itemId: string; itemType: string; qr: string };

export default function AdminScansScreen({
  client,
  onBack,
  origin,
}: {
  client: SupabaseClient;
  onBack?: () => void;
  origin?: string; // where the app is served; the QR code links back to it
}) {
  const [scans, setScans] = useState<RecentScan[] | null>(null);
  const [label, setLabel] = useState<Label | null>(null);
  const sheet = useRef<HTMLElement>(null);
  const [error, setError] = useState("");
  const [live, setLive] = useState(false);

  const load = useCallback(async () => {
    try {
      setScans(await fetchRecentScans(client));
      setError("");
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, [client]);

  useEffect(() => {
    const first = setTimeout(load, 0);
    // A new row arrives without the scanner's name or item type, so reload the
    // list (one small query) instead of patching it in.
    const unsubscribe = subscribeToScans(client, load, (status) => setLive(status === "SUBSCRIBED"));
    return () => {
      clearTimeout(first);
      unsubscribe();
    };
  }, [client, load]);

  // Prints the scanned item's QR label: put it on the (print-only) sheet, open the
  // print dialog, and clear it once printing is over. The code opens the item's consumer page.
  async function printQr(s: RecentScan) {
    try {
      const qr = await qrSvgDataUrl(traceUrl(origin ?? window.location.origin, s.itemId));
      flushSync(() => setLabel({ itemId: s.itemId, itemType: s.itemType, qr }));
      await printLabel(sheet.current, () => setLabel(null));
    } catch (e) {
      setLabel(null);
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  return (
    <>
      <div className="print:hidden">
        <Screen
          title="Recent Scans"
          actions={
            <>
              <Button variant="secondary" onClick={load}>
                Refresh
              </Button>
              {onBack && (
                <Button variant="secondary" onClick={onBack}>
                  Back
                </Button>
              )}
            </>
          }
        >
          <Muted className="mb-3">
            {live ? "● Live: new scans appear automatically." : "Not live. Use Refresh to see new scans."}
          </Muted>
          <ErrorText>{error}</ErrorText>
          {!scans && !error && <Muted>Loading…</Muted>}
          {scans?.length === 0 && <Muted>No scans yet.</Muted>}
          {scans?.map((s) => (
            <Card key={s.id}>
              <p className="font-semibold">
                {s.itemType} {s.itemId.slice(-6)}
              </p>
              <Muted>
                Scanned by {s.scannedBy} · {formatTime(s.scannedAt)}
                {minutesBetween(s.scannedAt, s.receivedAt) >= 1 ? ` · synced ${formatTime(s.receivedAt)}` : ""}
              </Muted>
              <div className="mt-2 flex flex-wrap items-center gap-3">
                <Button
                  variant="secondary"
                  onClick={() => printQr(s)}
                  aria-label={`Print QR code for ${s.itemType} ${s.itemId.slice(-6)}`}
                >
                  Print QR
                </Button>
                <Link href={`/trace/${s.itemId}`} className="text-green-700 underline dark:text-green-400">
                  Consumer view
                </Link>
              </div>
            </Card>
          ))}
        </Screen>
      </div>

      {/* Only shown when printing. */}
      <section
        ref={sheet}
        aria-label="Label to print"
        className="hidden print:flex print:flex-col print:items-center print:gap-1 print:p-4 print:text-black"
      >
        {label && (
          <>
            {/* eslint-disable-next-line @next/next/no-img-element -- generated data URL */}
            <img src={label.qr} alt={`QR code for ${label.itemType} ${label.itemId.slice(-6)}`} className="size-56" />
            <p className="text-lg font-bold">
              {label.itemType} {label.itemId.slice(-6)}
            </p>
            <p className="font-mono text-[10px]">{label.itemId}</p>
          </>
        )}
      </section>
    </>
  );
}

const formatTime = (iso: string) => new Date(iso).toLocaleString();
const minutesBetween = (a: string, b: string) => (new Date(b).getTime() - new Date(a).getTime()) / 60000;
