"use client";

import { useEffect, useId, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { Button, ErrorText, Input, Muted } from "@/components/ui";
import { fetchObjectRecords, type ObjectRecord } from "@/lib/objectRecords";

type Props = { client: SupabaseClient; typeId: string; typeName: string; label: string;
  selected: string[]; multiple?: boolean; onChange: (ids: string[]) => void };
type Result = { client: SupabaseClient; typeId: string; records: ObjectRecord[] | null; error: string };

export default function TraceItemPicker({ client, typeId, typeName, label, selected, multiple = false, onChange }: Props) {
  const group = useId();
  const [result, setResult] = useState<Result | null>(null);
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(0);
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    const first = setTimeout(async () => {
      try {
        const records = await fetchObjectRecords(client, typeId, controller.signal);
        if (active) setResult({ client, typeId, records, error: "" });
      } catch (cause) {
        // Offer a retry without discarding selections or displaying another type's items.
        if (active) setResult({ client, typeId, records: null, error: cause instanceof Error ? cause.message : String(cause) });
      }
    }, 0);
    return () => { active = false; clearTimeout(first); controller.abort(); };
  }, [client, typeId, revision]);
  const current = result?.client === client && result.typeId === typeId ? result : null;
  const filtered = current?.records?.filter((record) => record.id.toLowerCase().includes(query.trim().toLowerCase())) ?? [];
  const currentPage = Math.min(page, Math.max(0, Math.ceil(filtered.length / 20) - 1));
  const visible = filtered.slice(currentPage * 20, (currentPage + 1) * 20);

  return (
    <fieldset className="mt-4 rounded-lg border border-zinc-200 p-3">
      <legend className="px-1 font-semibold">{label} ({typeName})</legend>
      <Input aria-label={`Search ${label.toLowerCase()}`} type="search" placeholder="Search full or partial UUID"
        value={query} onChange={(event) => { setQuery(event.target.value); setPage(0); }} />
      {!current && <Muted>Loading {typeName} items…</Muted>}
      {current?.error && <><ErrorText>{current.error}</ErrorText>
        <Button variant="secondary" onClick={() => { setResult(null); setRevision((value) => value + 1); }}>Retry {label.toLowerCase()}</Button></>}
      {current?.records && !filtered.length && <Muted>
        {query ? "No items match your search." : `No registered ${typeName} items. Register them in Object Data first.`}
      </Muted>}
      <div className="mt-2 max-h-56 space-y-2 overflow-y-auto">
        {visible.map((record) => <label key={record.id} className="flex items-center gap-2 break-all text-sm">
          <input type={multiple ? "checkbox" : "radio"} name={group} checked={selected.includes(record.id)}
            value={record.id} onChange={() => onChange(multiple
              ? selected.includes(record.id) ? selected.filter((id) => id !== record.id) : [...selected, record.id]
              : [record.id])} />
          <span>{typeName} {record.id}</span>
        </label>)}
      </div>
      {filtered.length > 20 && <div className="mt-2 flex items-center gap-3">
        <Button variant="secondary" disabled={!currentPage} onClick={() => setPage(currentPage - 1)} aria-label={`Previous ${label.toLowerCase()} page`}>Previous</Button>
        <span>{currentPage + 1} / {Math.ceil(filtered.length / 20)}</span>
        <Button variant="secondary" disabled={(currentPage + 1) * 20 >= filtered.length} onClick={() => setPage(currentPage + 1)} aria-label={`Next ${label.toLowerCase()} page`}>Next</Button>
      </div>}
      <Muted>{selected.length} selected</Muted>
    </fieldset>
  );
}
