"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import type { SupabaseClient } from "@supabase/supabase-js";
import { Button, ErrorText, Muted } from "@/components/ui";
import ObjectRecordsTable from "@/components/ObjectRecordsTable";
import { FIELD_TYPES, deleteItemType, listItemTypes, type ItemTypeSummary } from "@/lib/itemTypes";

const typeLabel = Object.fromEntries(FIELD_TYPES.map((t) => [t.value, t.label]));
type LoadedTypes = { client: SupabaseClient; revision: number; types: ItemTypeSummary[] | null; error: string };
const linkClass = "rounded-lg border border-gray-300 bg-white px-4 py-2.5 text-sm font-semibold text-gray-700 hover:bg-green-50";

// Admin: every item type with its fields. Create, edit or delete types here.
export default function ItemTypesScreen({ client, onBack }: { client: SupabaseClient; onBack?: () => void }) {
  const [loaded, setLoaded] = useState<LoadedTypes | null>(null);
  const [revision, setRevision] = useState(0);
  const [selectedId, setSelectedId] = useState("");
  const [error, setError] = useState("");
  const [confirming, setConfirming] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [notice, setNotice] = useState("");
  const lifecycle = useRef(0);
  const pending = useRef(false);

  useEffect(() => {
    const current = ++lifecycle.current;
    listItemTypes(client).then(
      (types) => {
        if (current === lifecycle.current) setLoaded({ client, revision, types, error: "" });
      },
      (cause) => {
        if (current === lifecycle.current) setLoaded({ client, revision, types: null,
          error: cause instanceof Error ? cause.message : String(cause) });
      },
    );
    return () => { lifecycle.current = current + 1; };
  }, [client, revision]);

  const current = loaded?.client === client && loaded.revision === revision ? loaded : null;
  const types = current?.types ?? null;
  const selected = types?.find((type) => type.id === selectedId) ?? types?.[0] ?? null;
  const target = types?.find((type) => type.id === confirming) ?? null;

  async function remove(t: ItemTypeSummary) {
    if (pending.current || t.itemCount > 0) return;
    pending.current = true;
    const scope = lifecycle.current;
    setDeleting(true);
    setError("");
    try {
      await deleteItemType(client, t.id, t.name);
      if (scope !== lifecycle.current) return;
      setConfirming(null);
      setNotice(`Deleted ${t.name}.`);
      setRevision((value) => value + 1);
    } catch (e) {
      if (scope !== lifecycle.current) return;
      // Keep the confirmation open and unlock it below so the user can retry.
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      pending.current = false;
      setDeleting(false);
    }
  }

  const nameOf = Object.fromEntries((types ?? []).map((t) => [t.id, t.name]));

  return (
    <main className="flex min-w-0 flex-col gap-5 p-4 text-gray-900 md:p-6">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-3xl font-bold">Object Records</h1>
          <Muted className="mt-1 font-normal">Manage your data entries and perform actions.</Muted>
        </div>
        {onBack && <Button variant="secondary" onClick={onBack} disabled={deleting}>Back</Button>}
      </header>
      <div className="flex flex-wrap items-center gap-3" aria-label="Object controls">
        <div role="group" aria-label="Objects" className="flex flex-wrap gap-3">
          {types?.map((type) => (
            <Button key={type.id} variant={selected?.id === type.id ? "primary" : "secondary"}
              aria-pressed={selected?.id === type.id} disabled={deleting}
              onClick={() => { setSelectedId(type.id); setConfirming(null); setError(""); }}>
              {type.name}
            </Button>
          ))}
        </div>
        <Link href="/admin/item-types/new" className={linkClass}>+ Add object</Link>
        <Button variant="secondary" disabled={!selected || deleting} onClick={() => {
          if (!selected) return;
          setNotice(""); setError(""); setConfirming(selected.id);
        }}>− Delete Object</Button>
        {selected ? (
          <Link href={`/admin/item-types/${selected.id}`} className={linkClass}>Edit Object</Link>
        ) : <Button variant="secondary" disabled>Edit Object</Button>}
      </div>
      {notice && (
        <p role="status" className="mb-2 text-sm text-green-800">
          {notice}
        </p>
      )}
      <ErrorText>{error}</ErrorText>
      <ErrorText>{current?.error}</ErrorText>
      {!current && <Muted>Loading objects…</Muted>}
      {current?.error && <Button variant="secondary" onClick={() => setRevision((value) => value + 1)}>Retry objects</Button>}
      {types?.length === 0 && <Muted>No item types yet. Create one to start registering items.</Muted>}

      {selected && (
        <details className="rounded-lg border border-gray-200 bg-white p-3">
          <summary className="cursor-pointer text-sm font-semibold">Object details: {selected.name}</summary>
          <Muted className="mt-2 font-normal">
            {selected.fields.length} field{selected.fields.length === 1 ? "" : "s"} · {selected.itemCount} registered
            {selected.childTypeId && nameOf[selected.childTypeId] ? ` · contains ${nameOf[selected.childTypeId]}` : ""}
          </Muted>
          <Muted className="mt-1 font-normal">These fields define the registration form. Public fields appear on the consumer page.</Muted>
          {selected.fields.length > 0 && (
            <ul aria-label={`${selected.name} fields`} className="mt-3 flex flex-wrap gap-1.5">
              {selected.fields.map((f) => (
                <li key={f.id} className="rounded-full bg-zinc-100 px-2.5 py-1 text-xs">
                  {f.label}
                  {f.required && <span className="text-red-700"> *</span>}
                  <span className="text-zinc-500">
                    {" "}
                    · {typeLabel[f.field_type]}
                    {f.is_public ? " · public" : ""}
                  </span>
                </li>
              ))}
            </ul>
          )}

        </details>
      )}
      {target && (
            <div
              role="alertdialog"
              aria-label={`Delete ${target.name}?`}
              className="mt-3 rounded-lg border border-red-300 bg-red-50 p-3"
            >
              <p className="text-sm text-red-900">
                {target.itemCount > 0
                  ? `${target.itemCount} item${target.itemCount === 1 ? " was" : "s were"} registered as ${target.name}, so it can't be deleted. Remove those items first.`
                  : `Delete ${target.name} and its ${target.fields.length} field${target.fields.length === 1 ? "" : "s"}? This can't be undone.`}
              </p>
              <div className="mt-2 flex gap-2">
                {target.itemCount === 0 && (
                  <Button className="bg-red-700 hover:bg-red-800" onClick={() => remove(target)} disabled={deleting}>
                    {deleting ? "Deleting…" : "Yes, delete"}
                  </Button>
                )}
                <Button variant="secondary" onClick={() => setConfirming(null)} disabled={deleting}>
                  {target.itemCount > 0 ? "OK" : "Cancel"}
                </Button>
              </div>
            </div>
      )}
        {/* The table of records for the selected type. Go to objecRecords.ts if you want to modify what is shown. */}
      {selected && <ObjectRecordsTable key={selected.id} client={client} typeId={selected.id} name={selected.name} />}
    </main>
  );
}
