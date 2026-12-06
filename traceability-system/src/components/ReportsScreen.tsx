"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import type { SupabaseClient } from "@supabase/supabase-js";
import { Button, ErrorText, Input, Muted } from "@/components/ui";
import { categoryLabel, fetchOpenCounts, fetchReports, setReportStatus, shortItemId, shortWhen as when, type Report, type ReportFilter, type ReportStatus } from "@/lib/reports";

// Admin dashboard → Reports: problems consumers reported from a product's
// trace page (#16), and help requests from employees in the field app (#11).
// Styled like the dashboard's Trace Data and Object Data screens. The database does the
// filtering and paging, so older reports are never hidden behind newer ones.

type Source = Report["source"];
type StatusFilter = ReportStatus | "all";
const sources: { id: Source; label: string }[] = [
  { id: "customer", label: "Customers" },
  { id: "employee", label: "Employees" },
];
const cell = "px-4 py-4 align-top";

export default function ReportsScreen({
  client,
  onOpenCounts,
}: {
  client: SupabaseClient;
  /** Told the open counts whenever they're loaded, e.g. for the dashboard's nav badge. */
  onOpenCounts?: (counts: Record<Source, number>) => void;
}) {
  const [reports, setReports] = useState<Report[] | null>(null);
  const [more, setMore] = useState(false);
  const [counts, setCounts] = useState<Record<Source, number> | null>(null);
  const [loadError, setLoadError] = useState("");
  const [loadingMore, setLoadingMore] = useState(false);
  const [source, setSource] = useState<Source>("customer");
  const [status, setStatus] = useState<StatusFilter>("new");
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState(""); // the query, once typing pauses
  const [busy, setBusy] = useState<ReadonlySet<string>>(new Set());
  const latest = useRef(0); // only the newest load may update the list
  const [rowError, setRowError] = useState<{ id: string; message: string } | null>(null);
  // After Mark resolved / Reopen the row can leave the list, taking the focused button with
  // it; say what happened and keep keyboard focus in the table.
  const [announce, setAnnounce] = useState("");
  const tableRef = useRef<HTMLElement>(null);
  const refocus = useRef<string | null>(null);

  useEffect(() => {
    const t = setTimeout(() => setSearch(query), 300);
    return () => clearTimeout(t);
  }, [query]);

  // The filters the rows on screen were loaded with. Load more always continues that
  // list, never a newer filter's, so two lists can't get mixed together.
  const shownFilter = useRef<ReportFilter | null>(null);

  // The current filters' list from the top, plus the open counts. After a status change
  // it reloads as many rows as were showing, so pages you'd loaded don't disappear.
  const load = useCallback(
    async (atLeast = 1) => {
      const ticket = ++latest.current;
      const filter: ReportFilter = { source, status, query: search };
      try {
        const [first, open] = await Promise.all([fetchReports(client, filter), fetchOpenCounts(client)]);
        let rows = first.reports;
        let hasMore = first.more;
        while (hasMore && rows.length < atLeast && ticket === latest.current) {
          const next = await fetchReports(client, filter, rows[rows.length - 1]);
          rows = [...rows, ...next.reports];
          hasMore = next.more;
        }
        if (ticket !== latest.current) return;
        shownFilter.current = filter;
        setReports(rows);
        setMore(hasMore);
        setCounts(open);
        onOpenCounts?.(open);
        setLoadError("");
      } catch (e) {
        if (ticket !== latest.current) return;
        setLoadError(e instanceof Error ? e.message : String(e));
      }
    },
    [client, source, status, search, onOpenCounts],
  );

  useEffect(() => {
    const t = setTimeout(() => load(), 0);
    return () => clearTimeout(t);
  }, [load]);

  // Leaving the screen drops any load still in flight, so it can't overwrite a newer
  // badge count afterwards.
  useEffect(() => () => void latest.current++, []);

  async function loadMore() {
    const last = reports?.[reports.length - 1];
    const filter = shownFilter.current;
    if (!last || !filter) return;
    const ticket = latest.current; // any newer load replaces the list, and this page is dropped
    setLoadingMore(true);
    try {
      const page = await fetchReports(client, filter, last);
      // Dropped if a newer list started or landed meanwhile (it would be another filter's rows).
      if (ticket !== latest.current || shownFilter.current !== filter) return;
      setReports((rows) => [...(rows ?? []), ...page.reports]);
      setMore(page.more);
    } catch (e) {
      if (ticket === latest.current) setLoadError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoadingMore(false);
    }
  }

  async function changeStatus(report: Report, next: ReportStatus) {
    setBusy((b) => new Set(b).add(report.id));
    setRowError(null);
    try {
      await setReportStatus(client, report.id, next);
      refocus.current = report.id;
      // Name the report, so resolving two in a row is announced both times.
      setAnnounce(`${next === "resolved" ? "Marked resolved" : "Reopened"}: ${categoryLabel(report.source, report.category)} from ${when(report.createdAt)}.`);
      await load(reports?.length ?? 1);
    } catch (e) {
      setRowError({ id: report.id, message: e instanceof Error ? e.message : String(e) });
    } finally {
      setBusy((b) => {
        const next = new Set(b);
        next.delete(report.id);
        return next;
      });
    }
  }

  useEffect(() => {
    const id = refocus.current;
    if (!id || busy.has(id)) return;
    refocus.current = null;
    const table = tableRef.current;
    (table?.querySelector<HTMLElement>(`[data-report-action="${id}"]`) ?? table)?.focus();
  }, [reports, busy]);

  const shown = reports ?? [];
  const openCount = (s: Source) => counts?.[s] ?? 0;
  const emptyText =
    search.trim() !== ""
      ? "No reports match your search."
      : status === "new"
        ? `No open ${source === "customer" ? "customer reports" : "employee requests"}.`
        : `No ${source === "customer" ? "customer reports" : "employee requests"} yet.`;

  return (
    <main className="flex min-w-0 flex-col gap-5 p-4 text-gray-900 md:p-6">
      <div>
        <h1 className="text-3xl font-bold">Reports</h1>
        <Muted className="mt-1 font-normal">
          Problems customers reported from a product&apos;s QR page, and help requests from employees.
        </Muted>
      </div>

      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <div role="group" aria-label="Reported by" className="flex flex-wrap gap-3">
            {sources.map((s) => (
              <Button key={s.id} aria-pressed={source === s.id} variant={source === s.id ? "primary" : "secondary"} onClick={() => setSource(s.id)}>
                {s.label}
                {openCount(s.id) > 0 && (
                  <span
                    className={`ml-2 rounded-full px-2 py-0.5 text-xs ${source === s.id ? "bg-white/20 text-white" : "bg-amber-100 text-amber-900"}`}
                    aria-label={`${openCount(s.id)} open`}
                  >
                    {openCount(s.id)}
                  </span>
                )}
              </Button>
            ))}
          </div>
          <Button variant="secondary" onClick={() => load()}>
            Refresh
          </Button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <label className="w-full sm:w-80">
            <span className="sr-only">Search reports</span>
            <Input
              type="search"
              value={query}
              placeholder="Search reports..."
              className="w-full rounded-lg border border-gray-300 bg-white px-4 py-2.5 text-sm font-normal placeholder:text-gray-400"
              onChange={(e) => setQuery(e.target.value)}
            />
          </label>
          <div role="group" aria-label="Status" className="flex flex-wrap gap-2">
            {(
              [
                ["new", "Open"],
                ["resolved", "Resolved"],
                ["all", "All"],
              ] as const
            ).map(([id, label]) => (
              <Button key={id} aria-pressed={status === id} variant={status === id ? "primary" : "secondary"} onClick={() => setStatus(id)}>
                {label}
              </Button>
            ))}
          </div>
        </div>
      </div>

      <p role="status" className="sr-only">
        {announce}
      </p>
      <ErrorText>{loadError}</ErrorText>
      {!reports && !loadError && <Muted>Loading…</Muted>}

      {reports && (
        <section
          ref={tableRef}
          tabIndex={-1}
          aria-label={source === "customer" ? "Customer reports" : "Employee requests"}
          className="overflow-hidden rounded-xl border border-gray-200 bg-white outline-none"
        >
          <div className="overflow-x-auto">
            <table className="w-full min-w-[850px] text-left text-sm font-normal">
              <caption className="sr-only">{source === "customer" ? "Customer reports" : "Employee requests"}</caption>
              <thead className="border-b border-gray-200 bg-gray-100 text-xs font-semibold uppercase text-gray-500">
                <tr>
                  <th scope="col" className={cell}>Received</th>
                  <th scope="col" className={`${cell} min-w-40`}>Problem</th>
                  <th scope="col" className={`${cell} w-2/5`}>Details</th>
                  <th scope="col" className={cell}>Item</th>
                  <th scope="col" className={`${cell} min-w-44`}>From</th>
                  <th scope="col" className={`${cell} text-right`}>Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-200">
                {shown.map((r) => (
                  <tr key={r.id} className={r.status === "resolved" ? "text-gray-500" : ""}>
                    <td className={`${cell} whitespace-nowrap`}>{when(r.createdAt)}</td>
                    <td className={`${cell} font-medium`}>{categoryLabel(r.source, r.category)}</td>
                    <td className={`${cell} whitespace-pre-line break-words`}>{r.message}</td>
                    <td className={`${cell} whitespace-nowrap`}>
                      {r.itemId ? (
                        <Link href={`/trace/${r.itemId}`} className="font-medium text-green-800 underline">
                          {r.itemType ?? "Item"} {shortItemId(r.itemId)}
                        </Link>
                      ) : (
                        "—"
                      )}
                    </td>
                    <td className={`${cell} [overflow-wrap:anywhere]`}>
                      {r.source === "employee" ? (r.submittedBy ?? "Former employee") : r.contact ? <a className="text-green-800 underline" href={`mailto:${encodeURIComponent(r.contact).replace("%40", "@")}`}>{r.contact}</a> : "Anonymous"}
                    </td>
                    <td className={`${cell} text-right`}>
                      <div className="flex flex-col items-end gap-2">
                        {r.status === "new" ? (
                          <span className="rounded-full bg-amber-100 px-2.5 py-1 text-xs font-semibold text-amber-900">Open</span>
                        ) : (
                          <>
                            <span className="rounded-full bg-emerald-100 px-2.5 py-1 text-xs font-semibold text-emerald-800">Resolved</span>
                            <span className="whitespace-nowrap text-xs text-gray-500">
                              {[r.resolvedBy && `by ${r.resolvedBy}`, r.resolvedAt && when(r.resolvedAt)].filter(Boolean).join(" · ")}
                            </span>
                          </>
                        )}
                        <Button
                          variant="secondary"
                          className="whitespace-nowrap px-3 py-1.5 text-sm"
                          disabled={busy.has(r.id)}
                          onClick={() => changeStatus(r, r.status === "new" ? "resolved" : "new")}
                          data-report-action={r.id}
                          aria-label={`${r.status === "new" ? "Mark resolved" : "Reopen"}: ${categoryLabel(r.source, r.category)} from ${when(r.createdAt)}`}
                        >
                          {busy.has(r.id) ? "Saving…" : r.status === "new" ? "Mark resolved" : "Reopen"}
                        </Button>
                        {rowError?.id === r.id && <ErrorText>{rowError.message}</ErrorText>}
                      </div>
                    </td>
                  </tr>
                ))}
                {shown.length === 0 && (
                  <tr>
                    <td colSpan={6} className="px-6 py-12 text-center text-gray-500">
                      {emptyText}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <footer className="border-t border-gray-200 px-6 py-4 text-sm font-normal text-gray-500">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span>
                {shown.length} {shown.length === 1 ? "report" : "reports"} shown{more ? " so far" : ""} · {openCount(source)} open
              </span>
              {more && (
                <Button variant="secondary" className="px-3 py-1.5 text-sm" disabled={loadingMore} onClick={loadMore}>
                  {loadingMore ? "Loading…" : "Load more"}
                </Button>
              )}
            </div>
          </footer>

        </section>
      )}
    </main>
  );
}
