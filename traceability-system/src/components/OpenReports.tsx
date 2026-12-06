"use client";

import { createContext, useContext, type ReactNode } from "react";
import { useOpenReportCount } from "@/lib/useOpenReportCount";

// The number of open reports, shared by the dashboard's Reports button (the badge) and
// the Reports screen (which passes on fresh counts as soon as it loads them). Render the
// provider only for a signed-in admin, keyed by who's signed in, so nothing is checked
// for other visitors and a new admin never sees the last one's number.

type Client = Parameters<typeof useOpenReportCount>[0];
const OpenReports = createContext<ReturnType<typeof useOpenReportCount>>({ count: null, set: () => {} });

export function OpenReportsProvider({ client, refreshKey, children }: { client: Client | null; refreshKey?: string; children: ReactNode }) {
  return <OpenReports.Provider value={useOpenReportCount(client, { refreshKey })}>{children}</OpenReports.Provider>;
}

export const useOpenReports = () => useContext(OpenReports);

export function OpenReportsBadge() {
  const { count } = useOpenReports();
  if (!count) return null;
  return (
    <span className="ml-2 rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-900">
      <span aria-hidden="true">{count}</span>
      <span className="sr-only"> ({count} open)</span>
    </span>
  );
}
