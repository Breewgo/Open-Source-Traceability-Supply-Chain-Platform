"use client";

import { useCallback, useEffect, useState } from "react";
import { scanQueue as defaultQueue, type QueuedScan, type ScanQueue } from "./scanQueue";
import { supabase } from "./supabase";
import { syncScansOnce, type ScansClient, type SyncResult } from "./syncScans";

const RETRY_MS = 30000;

// Keeps the device queue flowing to Supabase: on mount, whenever the browser comes
// back online, every 30 s, and when the caller asks (right after a new scan).
export function useScanSync({
  queue = defaultQueue,
  client = supabase as unknown as ScansClient | null,
}: { queue?: ScanQueue; client?: ScansClient | null } = {}) {
  const [state, setState] = useState<{ pending: QueuedScan[]; syncing: boolean; lastResult: SyncResult | null }>({
    pending: [],
    syncing: false,
    lastResult: null,
  });

  const refresh = useCallback(async () => {
    const pending = await queue.list();
    setState((s) => ({ ...s, pending }));
  }, [queue]);

  const syncNow = useCallback(async () => {
    setState((s) => ({ ...s, syncing: true }));
    let lastResult: SyncResult | null = null;
    try {
      lastResult = await syncScansOnce({ queue, client });
    } catch (e) {
      lastResult = { synced: 0, failed: 0, skipped: false, error: e instanceof Error ? e.message : String(e) };
    } finally {
      const pending = await queue.list();
      setState((s) => ({ pending, syncing: false, lastResult: lastResult ?? s.lastResult }));
    }
    return lastResult;
  }, [queue, client]);

  useEffect(() => {
    // Kick off the first sync after mount, then keep retrying.
    const first = setTimeout(syncNow, 0);
    const onOnline = () => void syncNow();
    window.addEventListener("online", onOnline);
    const timer = setInterval(syncNow, RETRY_MS);
    return () => {
      clearTimeout(first);
      window.removeEventListener("online", onOnline);
      clearInterval(timer);
    };
  }, [syncNow]);

  return { ...state, refresh, syncNow };
}

// Whether the browser thinks it has a connection, updated live.
export function useOnline() {
  const [online, setOnline] = useState(true);
  useEffect(() => {
    const update = () => setOnline(navigator.onLine !== false);
    const first = setTimeout(update, 0);
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => {
      clearTimeout(first);
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
    };
  }, []);
  return online;
}
