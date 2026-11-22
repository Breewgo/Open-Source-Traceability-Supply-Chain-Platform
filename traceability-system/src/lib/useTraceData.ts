"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { listItemTypes, type ItemTypeSummary } from "./itemTypes";
import { listLocations, type Location } from "./links";
import { fetchTraceEvents, fetchTraceTypes, subscribeToTraceData, type TraceEvent, type TraceType } from "./traceData";

type Snapshot = {
  client: SupabaseClient;
  types: TraceType[];
  events: TraceEvent[];
  itemTypes: ItemTypeSummary[];
  locations: Location[];
};

export function useTraceData(client: SupabaseClient) {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [failure, setFailure] = useState<{ client: SupabaseClient; message: string } | null>(null);
  const [pending, setPending] = useState(false);
  const [live, setLive] = useState(false);
  const latest = useRef(0);
  const invalidate = useCallback(() => { latest.current++; }, []);

  const reload = useCallback(async () => {
    const request = ++latest.current;
    setPending(true);
    try {
      const [types, events, itemTypes, locations] = await Promise.all([
        fetchTraceTypes(client), fetchTraceEvents(client), listItemTypes(client), listLocations(client),
      ]);
      if (request !== latest.current) return;
      setSnapshot({ client, types, events, itemTypes, locations });
      setFailure(null);
    } catch (cause) {
      // Keep the last usable data and expose Refresh as the recovery action.
      if (request === latest.current) setFailure({ client, message: cause instanceof Error ? cause.message : String(cause) });
    } finally {
      if (request === latest.current) setPending(false);
    }
  }, [client]);

  useEffect(() => {
    let active = true;
    const first = setTimeout(reload, 0);
    const unsubscribe = subscribeToTraceData(client, () => { if (active) void reload(); }, (status) => {
      if (!active) return;
      setLive(status === "SUBSCRIBED");
      if (status === "SUBSCRIBED") void reload(); // Catch up after a reconnect.
    });
    return () => {
      active = false;
      invalidate();
      clearTimeout(first);
      unsubscribe();
    };
  }, [client, reload, invalidate]);

  const data = snapshot?.client === client ? snapshot : null;
  const error = failure?.client === client ? failure.message : "";
  return { data, error, loading: pending || (!data && !error), live, reload };
}
