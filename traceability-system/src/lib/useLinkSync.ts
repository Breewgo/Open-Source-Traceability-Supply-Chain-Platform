"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { LinkQueue, QueuedLink } from "./linkQueue";
import { syncLinksOnce } from "./syncLinks";

export function useLinkSync({ queue, client }: { queue: LinkQueue; client: SupabaseClient | null }) {
  const lifecycle = useRef({ active: false, generation: 0 });
  const [state, setState] = useState<{ queue: LinkQueue; pending: QueuedLink[]; syncing: boolean; lastError: string | null }>(
    { queue, pending: [], syncing: false, lastError: null });

  const syncNow = useCallback(async () => {
    const tracker = lifecycle.current;
    const generation = tracker.generation;
    const active = () => tracker.active && tracker.generation === generation;
    if (!active()) return;
    setState((previous) => ({ queue, pending: previous.queue === queue ? previous.pending : [], syncing: true, lastError: null }));
    try {
      const result = await syncLinksOnce({ queue, client, isActive: active });
      const pending = await queue.list();
      if (active()) setState({ queue, pending, syncing: false, lastError: result.error ?? pending.find((batch) => batch.last_error)?.last_error ?? null });
    } catch (cause) {
      // Keep the last known queue on screen and unlock Sync now for recovery.
      if (active()) setState((previous) => ({ queue, pending: previous.queue === queue ? previous.pending : [],
        syncing: false, lastError: cause instanceof Error ? cause.message : String(cause) }));
    }
  }, [queue, client]);

  useEffect(() => {
    const tracker = lifecycle.current;
    tracker.active = true;
    tracker.generation++;
    const first = setTimeout(syncNow, 0);
    const onOnline = () => { void syncNow(); };
    window.addEventListener("online", onOnline);
    const timer = setInterval(syncNow, 30_000);
    return () => {
      tracker.active = false;
      tracker.generation++;
      clearTimeout(first);
      clearInterval(timer);
      window.removeEventListener("online", onOnline);
    };
  }, [syncNow]);

  return { pending: state.queue === queue ? state.pending : [],
    syncing: state.queue === queue && state.syncing,
    lastError: state.queue === queue ? state.lastError : null, syncNow };
}
