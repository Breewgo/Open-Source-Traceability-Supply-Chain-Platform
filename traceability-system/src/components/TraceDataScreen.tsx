"use client";

import { useState } from "react";
import { Button, Input, Muted } from "@/components/ui";

const traceTypes = ["Harvest", "Shipping", "Receiving", "Processing"] as const;
export type TraceType = (typeof traceTypes)[number];
export type TraceRecord = {
  id: string;
  traceType: TraceType;
  lineId: string;
  binId: string;
  user: string;
  timestamp: string;
};

type Props = {
  records?: TraceRecord[];
  onAddTrace?: (type: TraceType) => void;
  onDeleteTrace?: (type: TraceType) => void;
  onCreateInstance?: (type: TraceType) => void;
  onExport?: (records: TraceRecord[]) => void;
  onPrintQr?: (records: TraceRecord[]) => void;
  onRecordAction?: (record: TraceRecord) => void;
};

const pageSize = 5;
const cellClasses = "whitespace-nowrap px-4 py-4";

// Pass records from a data adapter. Stage and line relationships are not yet
// represented by the scans table, so this component makes no database writes.
export default function TraceDataScreen({
  records = [], onAddTrace, onDeleteTrace, onCreateInstance,
  onExport, onPrintQr, onRecordAction,
}: Props) {
  const [traceType, setTraceType] = useState<TraceType>("Harvest");
  const [query, setQuery] = useState("");
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [page, setPage] = useState(1);

  const search = query.trim().toLowerCase();
  const filtered = records.filter((record) => record.traceType === traceType &&
    [record.id, record.lineId, record.binId, record.user, record.timestamp]
      .some((value) => value.toLowerCase().includes(search)));
  const pageCount = Math.max(1, Math.ceil(filtered.length / pageSize));
  const currentPage = Math.min(page, pageCount);
  const start = (currentPage - 1) * pageSize;
  const visible = filtered.slice(start, start + pageSize);
  const selected = filtered.filter((record) => selectedIds.has(record.id));
  const allSelected = visible.length > 0 && visible.every((record) => selectedIds.has(record.id));
  const someSelected = visible.some((record) => selectedIds.has(record.id));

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
      for (const record of visible) {
        if (allSelected) next.delete(record.id);
        else next.add(record.id);
      }
      return next;
    });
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
        <div className="flex flex-wrap items-center gap-3">
          <div role="group" aria-label="Trace type" className="flex flex-wrap gap-3">
            {traceTypes.map((type) => (
              <Button key={type} aria-pressed={traceType === type}
                variant={traceType === type ? "primary" : "secondary"}
                onClick={() => {
                  setTraceType(type);
                  setPage(1);
                  setSelectedIds(new Set());
                }}>
                {type}
              </Button>
            ))}
          </div>
          <Button variant="secondary" disabled={!onAddTrace}
            onClick={() => onAddTrace?.(traceType)}>
            <span aria-hidden="true">+</span> Add Trace
          </Button>
          <Button variant="secondary" disabled={!onDeleteTrace}
            onClick={() => onDeleteTrace?.(traceType)}>
            <span aria-hidden="true">−</span> Delete Trace
          </Button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <label className="w-full sm:w-80">
            <span className="sr-only">Search records</span>
            <Input type="search" value={query} placeholder="Search records..."
              className="w-full rounded-lg border border-gray-300 bg-white px-4 py-2.5 text-sm font-normal placeholder:text-gray-400"
              onChange={(event) => {
                setQuery(event.target.value);
                setPage(1);
                setSelectedIds(new Set());
              }} />
          </label>
          <div className="flex flex-wrap items-center gap-3">
            <Button variant="secondary" disabled={!onExport || !filtered.length}
              onClick={() => onExport?.(selected.length ? selected : filtered)}>
              Export
            </Button>
            <Button variant="secondary" disabled={!onPrintQr || !selected.length || traceType !== "Harvest"}
              onClick={() => onPrintQr?.(selected)}>
              Print QR
            </Button>
            <Button disabled={!onCreateInstance}
              onClick={() => onCreateInstance?.(traceType)}>
              + Create instance
            </Button>
          </div>
        </div>
      </div>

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
                {[`${traceType} ID`, "Line ID", "Bin ID", "User", "Timestamp", "Actions"].map((heading) => (
                  <th key={heading} scope="col" className={cellClasses}>{heading}</th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-200">
              {visible.map((record) => (
                <tr key={record.id} className={selectedIds.has(record.id) ? "bg-green-50" : "bg-white"}>
                  <td className={cellClasses}>
                    <input type="checkbox" aria-label={`Select ${traceType} ${record.id}`}
                      className="size-4 accent-primary" checked={selectedIds.has(record.id)}
                      onChange={() => toggleRecord(record.id)} />
                  </td>
                  <td className={`${cellClasses} font-medium`}>{record.id}</td>
                  <td className={`${cellClasses} font-medium`}>{record.lineId}</td>
                  <td className={cellClasses}>{record.binId}</td>
                  <td className={cellClasses}>{record.user}</td>
                  <td className={cellClasses}>{record.timestamp}</td>
                  <td className={cellClasses}>
                    <Button variant="secondary" aria-label={`Actions for ${traceType} ${record.id}`}
                      className="grid size-8 place-items-center text-lg" style={{ padding: 0 }}
                      disabled={!onRecordAction} onClick={() => onRecordAction?.(record)}>⋮</Button>
                  </td>
                </tr>
              ))}
              {!visible.length && (
                <tr><td colSpan={7} className="px-6 py-12 text-center text-gray-500">
                  {search ? "No records match your search." : `No ${traceType.toLowerCase()} records yet.`}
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
              onClick={() => setPage(currentPage - 1)}>‹</Button>
            <span aria-current="page" className="grid size-8 place-items-center rounded-md bg-primary font-medium text-white">
              {currentPage}
            </span>
            <Button variant="secondary" aria-label="Next page" disabled={currentPage === pageCount}
              className="size-8" style={{ padding: 0 }}
              onClick={() => setPage(currentPage + 1)}>›</Button>
          </nav>
        </footer>
      </section>
    </main>
  );
}
