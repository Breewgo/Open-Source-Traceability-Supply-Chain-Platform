"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import type { SupabaseClient } from "@supabase/supabase-js";
import { Button, Card, ErrorText, Muted, Screen } from "@/components/ui";
import { fetchRecentScans, subscribeToScans, type RecentScan } from "@/lib/recentScans";

// Admin Dashboard: recent scans, updated live through Supabase Realtime.
export default function AdminScansScreen({ client, onBack }: { client: SupabaseClient; onBack?: () => void }) {
  const [scans, setScans] = useState<RecentScan[] | null>(null);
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

  return (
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
      <Muted className="mb-3">{live ? "● Live: new scans appear automatically." : "Not live. Use Refresh to see new scans."}</Muted>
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
          <Link href={`/trace/${s.itemId}`} className="mt-1 inline-block text-green-700 underline dark:text-green-400">
            Consumer view
          </Link>
        </Card>
      ))}
    </Screen>
  );
}

const formatTime = (iso: string) => new Date(iso).toLocaleString();
const minutesBetween = (a: string, b: string) => (new Date(b).getTime() - new Date(a).getTime()) / 60000;
