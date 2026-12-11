"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { fetchOpenCounts } from "./reports";

type Client = Parameters<typeof fetchOpenCounts>[0];
const EVERY_MS = 60_000;

/** Open customer reports plus open employee help requests, for the badge on the
 * dashboard's Reports button. Checks when the dashboard opens, every minute while
 * the tab is visible, and whenever the tab comes back into view. `set` lets the
 * Reports screen pass on counts it just loaded, so the badge never lags behind it.
 * Null until known, and again if a check fails (so the badge hides rather than showing
 * an old number). Changing `refreshKey` (e.g. the dashboard section) checks again
 * straight away and restarts the minute timer. */
export function useOpenReportCount(client: Client | null, { refreshKey }: { refreshKey?: string } = {}) {
  const [count, setCount] = useState<number | null>(null);
  const latest = useRef(0);

  const check = useCallback(async () => {
    if (!client) return;
    const ticket = ++latest.current;
    try {
      const open = await fetchOpenCounts(client);
      if (ticket === latest.current) setCount(open.customer + open.employee);
    } catch {
      // Hidden; the Reports screen itself explains any problem.
      if (ticket === latest.current) setCount(null);
    }
  }, [client]);

  useEffect(() => {
    const first = setTimeout(check, 0); // on open, and on every section change
    const timer = setInterval(() => {
      if (document.visibilityState !== "hidden") void check();
    }, EVERY_MS);
    const onVisible = () => {
      if (document.visibilityState === "visible") void check();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [check, refreshKey]);

  const set = useCallback((open: { customer: number; employee: number }) => {
    latest.current++; // newer than any check still in flight
    setCount(open.customer + open.employee);
  }, []);

  return { count, set };
}
