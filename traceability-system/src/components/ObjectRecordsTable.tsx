"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import type { SupabaseClient } from "@supabase/supabase-js";
import { Button, ErrorText, Input, Muted } from "@/components/ui";
import ObjectQrPrint from "@/components/ObjectQrPrint";
import ObjectRecordColumns, { useObjectRecordColumns, type ObjectColumnField } from "@/components/ObjectRecordColumns";
import ObjectRecordDialog, { type ObjectRecordAction } from "@/components/ObjectRecordDialog";
import { fetchObjectRecordDetails, objectRecordsCsv, type ObjectRecordDetails } from "@/lib/objectRecords";

type Props = {
  client: SupabaseClient; typeId: string; name: string; onCreate: () => void; refreshVersion?: number;
  userId: string; fields: ObjectColumnField[];
  onRecordChanged?: (kind: ObjectRecordAction["kind"]) => void;
};
type Load = { client: SupabaseClient; typeId: string; revision: number; records: ObjectRecordDetails[] | null; error: string };
type View = {
  source: Load | null; query: string; page: number; selected: Set<string>;
  expanded: string | null; action: ObjectRecordAction | null;
};
const freshView = (source: Load | null): View => ({ source, query: "", page: 1, selected: new Set(), expanded: null, action: null });
const sameViewScope = (source: Load | null, current: Load | null) =>
  source?.client === current?.client && source?.typeId === current?.typeId && source?.revision === current?.revision;
const pageSize = 5;
const cell = "px-3 py-4 sm:px-6";

export default function ObjectRecordsTable({ client, typeId, name, fields, userId, onCreate, refreshVersion, onRecordChanged }: Props) {
  const [revision, setRevision] = useState(0);
  const [load, setLoad] = useState<Load | null>(null);
  const [view, setView] = useState<View>(() => freshView(null));
  const columns = useObjectRecordColumns(typeId, name, userId, fields);

  useEffect(() => {
    const controller = new AbortController();
    fetchObjectRecordDetails(client, typeId, controller.signal).then(
      (records) => {
        if (!controller.signal.aborted) setLoad({ client, typeId, revision, records, error: "" });
      },
      (cause) => {
        if (!controller.signal.aborted) setLoad((previous) => ({
          client, typeId, revision,
          records: previous?.client === client && previous.typeId === typeId && previous.revision === revision
            ? previous.records : null,
          error: cause instanceof Error ? cause.message : String(cause),
        }));
      },
    );
    return () => controller.abort();
  }, [client, typeId, revision, refreshVersion]);

  const current = load?.client === client && load.typeId === typeId && load.revision === revision ? load : null;
  const records = current?.records ?? null;
  // Registration refreshes rows in the same view. Manual refresh and scope changes start over.
  const state = sameViewScope(view.source, current) ? view : freshView(current);
  const search = state.query.trim().toLowerCase();
  const filtered = (records ?? []).filter((record) => columns.matches(record, search));
  const pages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const page = Math.min(state.page, pages);
  const start = (page - 1) * pageSize;
  const visible = filtered.slice(start, start + pageSize);
  const selected = filtered.filter((record) => state.selected.has(record.id));
  const all = visible.length > 0 && visible.every((record) => state.selected.has(record.id));
  const some = visible.some((record) => state.selected.has(record.id));

  function updateView(update: (previous: View) => View) {
    setView((previous) => update(sameViewScope(previous.source, current) ? previous : freshView(current)));
  }

  function toggle(ids: string[], remove: boolean) {
    updateView((previous) => {
      const next = new Set(previous.selected);
      for (const id of ids) {
        if (remove) next.delete(id);
        else next.add(id);
      }
      return { ...previous, selected: next };
    });
  }

  function finishRecordChange(updated: ObjectRecordDetails | null) {
    if (!state.action) return;
    const { kind, record } = state.action;
    setLoad((previous) => previous?.records && sameViewScope(previous, current) ? {
      ...previous,
      records: previous.records.flatMap((row) => row.id !== record.id ? [row] : updated ? [updated] : []),
    } : previous);
    updateView((previous) => {
      const selected = new Set(previous.selected);
      if (!updated) selected.delete(record.id);
      return { ...previous, selected, action: null };
    });
    onRecordChanged?.(kind);
  }

  function exportRecords() {
    const csv = objectRecordsCsv(name, selected.length ? selected : filtered);
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `${name.replace(/[^a-z0-9_-]+/gi, "-") || "objects"}-records.csv`;
    document.body.append(link);
    try {
      link.click();
    } finally {
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 0);
    }
  }

  return (
    <div className="flex min-w-0 flex-col gap-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <label className="w-full sm:w-80">
          <span className="sr-only">Search records</span>
          <Input type="search" placeholder="Search records..." value={state.query} disabled={!records}
            className="w-full rounded-lg border border-gray-300 bg-white px-4 py-2.5 text-sm font-normal"
            onChange={(event) => updateView((previous) => ({ ...previous, query: event.target.value,
              page: 1, selected: new Set(), expanded: null }))} />
        </label>
        <div className="flex flex-wrap items-start gap-3">
          <ObjectRecordColumns choices={columns.choices} onToggle={columns.toggleColumn} sessionOnly={columns.sessionOnly} />
          <Button variant="secondary" disabled={!filtered.length} onClick={exportRecords}>Export</Button>
          <ObjectQrPrint key={`${typeId}:${revision}:${Boolean(records)}`}
            records={selected.map((record) => ({ ...record, type: { name, fields } }))} />
          <Button onClick={onCreate}>+ Create instance</Button>
          <Button variant="secondary" onClick={() => setRevision((value) => value + 1)}>Refresh records</Button>
        </div>
      </div>

      {current?.error && (
        <div><ErrorText>{current.error}</ErrorText>
          <Button variant="secondary" onClick={() => setRevision((value) => value + 1)}>Retry records</Button>
        </div>
      )}
      {!records ? !current?.error && <Muted>Loading records…</Muted> : (
        <section aria-label={`${name} records`} className="overflow-hidden rounded-xl border border-gray-200 bg-white">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm font-normal">
              <caption className="sr-only">Registered {name} records</caption>
              <thead className="border-b border-gray-200 bg-gray-100 text-xs font-semibold uppercase text-gray-500">
                <tr>
                  <th scope="col" className={cell}>
                    <input type="checkbox" aria-label="Select all records on this page" checked={all}
                      disabled={!visible.length} className="size-4 accent-primary"
                      ref={(input) => { if (input) input.indeterminate = some && !all; }}
                      onChange={() => toggle(visible.map((record) => record.id), all)} />
                  </th>
                  {columns.visible.map((column) => (
                    <th key={column.id} scope="col" className={`${cell} wrap-anywhere`}>{column.label}</th>
                  ))}
                  <th scope="col" className={`${cell} text-right`}>Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-200">
                {visible.map((record) => (
                  <tr key={record.id} className={state.selected.has(record.id) ? "bg-green-50" : ""}>
                    <td className={cell}>
                      <input type="checkbox" aria-label={`Select ${columns.recordLabel(record)}`} className="size-4 accent-primary"
                        checked={state.selected.has(record.id)}
                        onChange={() => toggle([record.id], state.selected.has(record.id))} />
                    </td>
                    {columns.visible.map((column) => (
                      <td key={column.id} className={`${cell} ${column.className}`}>{column.render(record)}</td>
                    ))}
                    <td className={`${cell} text-right align-top`}>
                      <div className="inline-flex min-w-20 flex-col items-end"
                        onBlur={(event) => {
                          if (state.expanded === record.id && !event.currentTarget.contains(event.relatedTarget)) {
                            updateView((previous) => ({ ...previous, expanded: null }));
                          }
                        }}
                        onKeyDown={(event) => {
                          if (event.key !== "Escape" || state.expanded !== record.id) return;
                          event.currentTarget.querySelector("button")?.focus();
                          updateView((previous) => ({ ...previous, expanded: null }));
                        }}>
                        <Button variant="secondary" aria-label={`Actions for ${columns.recordLabel(record)}`}
                          aria-expanded={state.expanded === record.id} className="size-8" style={{ padding: 0 }}
                          onClick={() => updateView((previous) => ({ ...previous,
                            expanded: previous.expanded === record.id ? null : record.id }))}>⋮</Button>
                        {state.expanded === record.id && (
                          <div className="mt-1 grid min-w-20 rounded-lg border border-gray-200 bg-white p-1 shadow-sm">
                            {name.trim().toLowerCase() === "route" && (
                              <Link href={`/trace/${record.id}`}
                                className="rounded px-2 py-1.5 text-left hover:bg-gray-100">
                                View consumer page
                              </Link>
                            )}
                            {(["edit", "delete"] as const).map((kind) => (
                              <button key={kind} type="button"
                                className={`rounded px-2 py-1.5 text-left hover:bg-gray-100 ${kind === "delete" ? "text-red-700" : ""}`}
                                onClick={(event) => {
                                  event.currentTarget.closest("td")?.querySelector("button")?.focus();
                                  updateView((previous) => ({ ...previous, expanded: null, action: { kind, record } }));
                                }}>{kind === "edit" ? "Edit" : "Delete"}</button>
                            ))}
                          </div>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
                {!visible.length && <tr><td colSpan={columns.visible.length + 2} className="px-6 py-12 text-center text-gray-500">
                  {search ? "No records match your search." : `No ${name} instances yet.`}
                </td></tr>}
              </tbody>
            </table>
          </div>
          <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-gray-200 px-6 py-4 text-sm font-normal text-gray-500">
            <p aria-live="polite">Showing {filtered.length ? start + 1 : 0}–{Math.min(start + pageSize, filtered.length)} of {filtered.length} records
              {selected.length > 0 && ` · ${selected.length} selected`}</p>
            <nav aria-label="Records pagination" className="flex items-center gap-2">
              <Button variant="secondary" aria-label="Previous page" disabled={page === 1}
                className="size-8" style={{ padding: 0 }} onClick={() => updateView((previous) => ({ ...previous, page: page - 1 }))}>‹</Button>
              <span aria-current="page" className="grid size-8 place-items-center rounded-md bg-primary text-white">{page}</span>
              <Button variant="secondary" aria-label="Next page" disabled={page === pages}
                className="size-8" style={{ padding: 0 }} onClick={() => updateView((previous) => ({ ...previous, page: page + 1 }))}>›</Button>
            </nav>
          </footer>
        </section>
      )}
      {state.action && <ObjectRecordDialog client={client} typeId={typeId} name={name} action={state.action}
        onClose={() => updateView((previous) => ({ ...previous, action: null }))} onSaved={finishRecordChange} />}
    </div>
  );
}
