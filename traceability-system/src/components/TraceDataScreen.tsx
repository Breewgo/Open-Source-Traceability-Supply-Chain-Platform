"use client";

import { useState, type ReactNode } from "react";
import { Button, Input, Muted } from "@/components/ui";
import { traceItemLabel, type TraceEvent, type TraceType } from "@/lib/traceData";
import type { RecentRoute } from "@/lib/recentRoutes";

export const SHIPPING_ROUTES_ID = "shipping-routes";
type Props = {
  records: TraceEvent[];
  types: TraceType[];
  selectedTypeId: string;
  routes?: RecentRoute[];
  onSelectType: (id: string) => void;
  onAddTrace?: () => void;
  onDeleteTrace?: () => void;
  onCreateInstance?: () => void;
  onExport?: (records: TraceEvent[]) => void;
  onExportRoutes?: (routes: RecentRoute[]) => void;
  renderPrintAction?: (records: TraceEvent[]) => ReactNode;
  onRecordAction?: (record: TraceEvent, returnFocusTo: HTMLButtonElement | null) => void;
  onRouteAction?: (route: RecentRoute) => void;
  onDeleteRecord?: (record: TraceEvent, returnFocusTo: HTMLButtonElement | null) => void;
  locked?: boolean;
};

const pageSize = 5;
const cellClasses = "whitespace-nowrap px-4 py-4";

// Categories are persisted trace definitions; each row is a complete linking event.
export default function TraceDataScreen({
  records, types, selectedTypeId, routes, onSelectType, onAddTrace, onDeleteTrace, onCreateInstance,
  onExport, onExportRoutes, renderPrintAction, onRecordAction, onRouteAction, onDeleteRecord, locked = false,
}: Props) {
  const isShipping = selectedTypeId === SHIPPING_ROUTES_ID;
  const traceType = isShipping ? "Shipping" : types.find((type) => type.id === selectedTypeId)?.name ?? "Uncategorized";
  const categories = [
    ...types,
    ...(records.some((record) => !record.trace_type_id) ? [{ id: "uncategorized", name: "Uncategorized" }] : []),
    ...(routes !== undefined ? [{ id: SHIPPING_ROUTES_ID, name: "Shipping" }] : []),
  ];
  const [query, setQuery] = useState("");
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [page, setPage] = useState(1);
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const search = query.trim().toLowerCase();
  const filtered = records.filter((record) => (record.trace_type_id ?? "uncategorized") === selectedTypeId &&
    [record.link_id, record.parent_item_id, traceItemLabel(record.parent), record.actor_name,
      record.linked_by, record.linked_at, new Date(record.linked_at).toLocaleString(), record.location_name ?? "",
      ...record.children.flatMap((child) => [child.id, traceItemLabel(child)])]
      .some((value) => value.toLowerCase().includes(search)));
  const pageCount = Math.max(1, Math.ceil(filtered.length / pageSize));
  const currentPage = Math.min(page, pageCount);
  const start = (currentPage - 1) * pageSize;
  const visible = filtered.slice(start, start + pageSize);
  const selected = filtered.filter((record) => selectedIds.has(record.link_id));

  const filteredRoutes = (routes ?? []).filter((route) =>
    [route.id, route.createdByName, route.finalizedAt, new Date(route.finalizedAt).toLocaleString()]
      .some((value) => value.toLowerCase().includes(search)));
  const routePageCount = Math.max(1, Math.ceil(filteredRoutes.length / pageSize));
  const routeCurrentPage = Math.min(page, routePageCount);
  const routeStart = (routeCurrentPage - 1) * pageSize;
  const visibleRoutes = filteredRoutes.slice(routeStart, routeStart + pageSize);
  const selectedRoutes = filteredRoutes.filter((route) => selectedIds.has(route.id));
  const pageIds = isShipping ? visibleRoutes.map((route) => route.id) : visible.map((record) => record.link_id);
  const allSelected = pageIds.length > 0 && pageIds.every((id) => selectedIds.has(id));
  const someSelected = pageIds.some((id) => selectedIds.has(id));

  function toggleRecord(id: string) {
    setSelectedIds((previous) => {
      const next = new Set(previous);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function togglePage() {
    setSelectedIds((previous) => {
      const next = new Set(previous);
      for (const id of pageIds) {
        if (allSelected) next.delete(id);
        else next.add(id);
      }
      return next;
    });
  }

  function changePage(next: number) {
    setExpandedId(null);
    setPage(next);
  }

  function chooseAction(button: HTMLButtonElement, run: (returnFocusTo: HTMLButtonElement | null) => void) {
    const returnFocusTo = button.closest("td")?.querySelector("button") ?? null;
    returnFocusTo?.focus();
    setExpandedId(null);
    run(returnFocusTo);
  }

  return (
    <main className="flex min-w-0 flex-col gap-5 p-4 text-gray-900 md:p-6">
      <div>
        <h1 className="text-3xl font-bold">Trace Records</h1>
        <Muted className="mt-1 font-normal">
          Manage your data entries and perform actions.
        </Muted>
      </div>

      <div className="flex flex-col gap-3">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-start">
          <div role="group" aria-label="Trace type" className="flex min-w-0 flex-wrap gap-3 lg:flex-1">
            {categories.map((type) => (
              <Button key={type.id} aria-pressed={selectedTypeId === type.id} disabled={locked}
                className="max-w-full wrap-anywhere"
                variant={selectedTypeId === type.id ? "primary" : "secondary"}
                onClick={() => {
                  onSelectType(type.id);
                  changePage(1);
                  setSelectedIds(new Set());
                }}>
                {type.name}
              </Button>
            ))}
          </div>
          <div role="group" aria-label="Trace actions"
            className="flex flex-wrap justify-end gap-2 border-t border-gray-300 pt-3 lg:shrink-0 lg:border-l lg:border-t-0 lg:pl-4 lg:pt-0">
            <Button variant="secondary" disabled={isShipping || !onAddTrace}
              onClick={onAddTrace}>
              <span aria-hidden="true">+</span> Add Trace
            </Button>
            <Button variant="secondary" disabled={isShipping || !onDeleteTrace}
              onClick={onDeleteTrace}>
              <span aria-hidden="true">−</span> Remove Trace
            </Button>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <label className="w-full sm:w-80">
            <span className="sr-only">Search records</span>
            <Input type="search" value={query} placeholder="Search records..."
              className="w-full rounded-lg border border-gray-300 bg-white px-4 py-2.5 text-sm font-normal placeholder:text-gray-400"
              onChange={(event) => {
                setQuery(event.target.value);
                changePage(1);
                setSelectedIds(new Set());
              }} />
          </label>
          <div className="flex flex-wrap items-center gap-3">
            <Button variant="secondary" disabled={isShipping
              ? !onExportRoutes || !filteredRoutes.length
              : !onExport || !filtered.length}
              onClick={() => isShipping
                ? onExportRoutes?.(selectedRoutes.length ? selectedRoutes : filteredRoutes)
                : onExport?.(selected.length ? selected : filtered)}>
              Export
            </Button>
            {!isShipping && renderPrintAction?.(selected)}
            <Button disabled={isShipping || !onCreateInstance}
              onClick={onCreateInstance}>
              + Create instance
            </Button>
          </div>
        </div>
      </div>

      {isShipping ? (
        <section aria-label="Shipping records" className="overflow-hidden rounded-xl border border-gray-200 bg-white">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[700px] text-left text-sm font-normal">
              <caption className="sr-only">Shipping route records</caption>
              <thead className="border-b border-gray-200 bg-gray-100 text-xs font-semibold uppercase text-gray-500">
                <tr>
                  <th scope="col" className={cellClasses}>
                    <input type="checkbox" aria-label="Select all records on this page"
                      className="size-4 accent-primary" checked={allSelected} disabled={!visibleRoutes.length}
                      ref={(input) => { if (input) input.indeterminate = someSelected && !allSelected; }}
                      onChange={togglePage} />
                  </th>
                  {["Route ID", "Created by", "Finalized at", "Actions"].map((heading) => (
                    <th key={heading} scope="col" className={cellClasses}>{heading}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-200">
                {visibleRoutes.map((route) => (
                  <tr key={route.id} className={selectedIds.has(route.id) ? "bg-green-50" : "bg-white"}>
                    <td className={cellClasses}>
                      <input type="checkbox" aria-label={`Select Shipping ${route.id}`}
                        className="size-4 accent-primary" checked={selectedIds.has(route.id)}
                        onChange={() => toggleRecord(route.id)} />
                    </td>
                    <td className={`${cellClasses} font-medium`} title={route.id}>{route.id.slice(-8)}</td>
                    <td className={cellClasses}>{route.createdByName}</td>
                    <td className={cellClasses}>{new Date(route.finalizedAt).toLocaleString()}</td>
                    <td className={cellClasses}>
                      <Button variant="secondary" aria-label={`Actions for Shipping ${route.id}`}
                        className="grid size-8 place-items-center text-lg" style={{ padding: 0 }}
                        disabled={!onRouteAction} onClick={() => onRouteAction?.(route)}>⋮</Button>
                    </td>
                  </tr>
                ))}
                {!visibleRoutes.length && (
                  <tr><td colSpan={5} className="px-6 py-12 text-center text-gray-500">
                    {search ? "No records match your search." : "No shipping records yet."}
                  </td></tr>
                )}
              </tbody>
            </table>
          </div>
          <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-gray-200 px-6 py-4 text-sm font-normal text-gray-500">
            <p aria-live="polite">
              Showing {filteredRoutes.length ? routeStart + 1 : 0}–{Math.min(routeStart + pageSize, filteredRoutes.length)} of {filteredRoutes.length} records
              {selectedRoutes.length > 0 && ` · ${selectedRoutes.length} selected`}
            </p>
            <nav aria-label="Records pagination" className="flex items-center gap-2">
              <Button variant="secondary" aria-label="Previous page" disabled={routeCurrentPage === 1}
                className="size-8" style={{ padding: 0 }}
                onClick={() => setPage(routeCurrentPage - 1)}>‹</Button>
              <span aria-current="page" className="grid size-8 place-items-center rounded-md bg-primary font-medium text-white">
                {routeCurrentPage}
              </span>
              <Button variant="secondary" aria-label="Next page" disabled={routeCurrentPage === routePageCount}
                className="size-8" style={{ padding: 0 }}
                onClick={() => setPage(routeCurrentPage + 1)}>›</Button>
            </nav>
          </footer>
        </section>
      ) : (
        <section aria-label={`${traceType} records`} className="overflow-hidden rounded-xl border border-gray-200 bg-white">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[850px] text-left text-sm font-normal">
              <caption className="sr-only">{traceType} trace records</caption>
              <thead className="border-b border-gray-200 bg-gray-100 text-xs font-semibold uppercase text-gray-500">
                <tr>
                  <th scope="col" className={cellClasses}>
                    <input type="checkbox" aria-label="Select all records on this page"
                      className="size-4 accent-primary" checked={allSelected} disabled={!visible.length}
                      ref={(input) => { if (input) input.indeterminate = someSelected && !allSelected; }}
                      onChange={togglePage} />
                  </th>
                  {["Trace ID", "Parent", "Children", "User", "Timestamp", "Location", "Actions"].map((heading) => (
                    <th key={heading} scope="col" className={cellClasses}>{heading}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-200">
                {visible.map((record) => (
                  <tr key={record.link_id} className={selectedIds.has(record.link_id) ? "bg-green-50" : "bg-white"}>
                    <td className={cellClasses}>
                      <input type="checkbox" aria-label={`Select ${traceType} ${record.link_id}`}
                        className="size-4 accent-primary" checked={selectedIds.has(record.link_id)}
                        onChange={() => toggleRecord(record.link_id)} />
                    </td>
                    <td className={`${cellClasses} font-medium`} title={record.link_id}>{record.link_id.slice(-8)}</td>
                    <td className={`${cellClasses} font-medium`} title={record.parent.id}>{traceItemLabel(record.parent)}</td>
                    <td className="min-w-40 max-w-80 wrap-anywhere whitespace-normal px-4 py-4"
                      title={record.child_item_ids.join(", ")}>
                      {record.children.map(traceItemLabel).join(", ")}
                    </td>
                    <td className={cellClasses}>{record.actor_name}</td>
                    <td className={cellClasses}>{new Date(record.linked_at).toLocaleString()}</td>
                    <td className={cellClasses}>{record.location_name ?? "—"}</td>
                    <td className={`${cellClasses} align-top`}>
                      <div className="inline-flex min-w-20 flex-col items-start"
                        onBlur={(event) => {
                          if (expandedId === record.link_id && !event.currentTarget.contains(event.relatedTarget)) setExpandedId(null);
                        }}
                        onKeyDown={(event) => {
                          if (event.key !== "Escape" || expandedId !== record.link_id) return;
                          event.currentTarget.querySelector("button")?.focus();
                          setExpandedId(null);
                        }}>
                        <Button variant="secondary" aria-label={`Actions for ${traceType} ${record.link_id}`}
                          aria-expanded={expandedId === record.link_id}
                          className="grid size-8 place-items-center text-lg" style={{ padding: 0 }}
                          disabled={!onRecordAction && !onDeleteRecord}
                          onClick={() => setExpandedId(expandedId === record.link_id ? null : record.link_id)}>⋮</Button>
                        {expandedId === record.link_id && (
                          <div className="mt-1 grid min-w-20 rounded-lg border border-gray-200 bg-white p-1 shadow-sm">
                            {onRecordAction && <button type="button" className="rounded px-2 py-1.5 text-left hover:bg-gray-100"
                              onClick={(event) => chooseAction(event.currentTarget, (returnFocusTo) => onRecordAction(record, returnFocusTo))}>Details</button>}
                            {onDeleteRecord && <button type="button" className="rounded px-2 py-1.5 text-left text-red-700 hover:bg-gray-100"
                              onClick={(event) => chooseAction(event.currentTarget, (returnFocusTo) => onDeleteRecord(record, returnFocusTo))}>Delete</button>}
                          </div>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
                {!visible.length && (
                  <tr><td colSpan={8} className="px-6 py-12 text-center text-gray-500">
                    {search ? "No records match your search." : !categories.length ? "No traces yet. Add a trace to get started." : `No ${traceType.toLowerCase()} records yet.`}
                  </td></tr>
                )}
              </tbody>
            </table>
          </div>
          <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-gray-200 px-6 py-4 text-sm font-normal text-gray-500">
            <p aria-live="polite">
              Showing {filtered.length ? start + 1 : 0}–{Math.min(start + pageSize, filtered.length)} of {filtered.length} records
              {selected.length > 0 && ` · ${selected.length} selected`}
            </p>
            <nav aria-label="Records pagination" className="flex items-center gap-2">
              <Button variant="secondary" aria-label="Previous page" disabled={currentPage === 1}
                className="size-8" style={{ padding: 0 }}
                onClick={() => changePage(currentPage - 1)}>‹</Button>
              <span aria-current="page" className="grid size-8 place-items-center rounded-md bg-primary font-medium text-white">
                {currentPage}
              </span>
              <Button variant="secondary" aria-label="Next page" disabled={currentPage === pageCount}
                className="size-8" style={{ padding: 0 }}
                onClick={() => changePage(currentPage + 1)}>›</Button>
            </nav>
          </footer>
        </section>
      )}
    </main>
  );
}
