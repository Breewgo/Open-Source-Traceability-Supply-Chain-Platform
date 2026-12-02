"use client";

import { useEffect, useRef, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import AdminFormDialog from "@/components/AdminFormDialog";
import ItemTypeBuilder from "@/components/ItemTypeBuilder";
import { Button, ErrorText, Muted } from "@/components/ui";
import ObjectRecordsTable from "@/components/ObjectRecordsTable";
import RegisterItem from "@/components/RegisterItem";
import { FIELD_TYPES, deleteItemType, listItemTypes, type ItemTypeDraft, type ItemTypeSummary } from "@/lib/itemTypes";

const typeLabel = Object.fromEntries(FIELD_TYPES.map((t) => [t.value, t.label]));
type LoadedTypes = { client: SupabaseClient; revision: number; types: ItemTypeSummary[] | null; error: string };
type Panel = { kind: "add" } | { kind: "edit" | "delete" | "register"; typeId: string };

function orderByContainment(types: ItemTypeSummary[]) {
  const byId = new Map(types.map((type) => [type.id, type]));
  const parentsByChild = new Map<string, ItemTypeSummary[]>();
  const ordered: ItemTypeSummary[] = [];
  const visited = new Set<string>();

  for (const type of types) {
    if (!type.childTypeId) continue;
    const parents = parentsByChild.get(type.childTypeId) ?? [];
    parents.push(type);
    parentsByChild.set(type.childTypeId, parents);
  }

  function append(type: ItemTypeSummary) {
    if (visited.has(type.id)) return false;
    visited.add(type.id);
    ordered.push(type);
    return true;
  }

  function followContainers(queue: ItemTypeSummary[]) {
    for (const type of queue) {
      for (const parent of parentsByChild.get(type.id) ?? []) {
        if (append(parent)) queue.push(parent);
      }
    }
  }

  // Follow the Field hierarchy down to its smallest type, then follow the containers that use it.
  let source = types.find(({ name }) => name.trim().toLowerCase() === "field");
  while (source && append(source)) {
    source = source.childTypeId ? byId.get(source.childTypeId) : undefined;
  }
  followContainers([...ordered].reverse());

  const startingTypes = types.filter((type) => (!type.childTypeId || !byId.has(type.childTypeId)) && append(type));
  followContainers(startingTypes);
  // Keep types in disconnected cycles visible even though they have no starting type.
  for (const type of types) append(type);
  return ordered;
}

// Admin: every item type with its fields. Create, edit or delete types here.
export default function ItemTypesScreen({ client, companyId, userId, onBack }: {
  client: SupabaseClient; companyId: string; userId: string; onBack?: () => void;
}) {
  const [loaded, setLoaded] = useState<LoadedTypes | null>(null);
  const [revision, setRevision] = useState(0);
  const [recordsRevision, setRecordsRevision] = useState(0);
  const [selectedId, setSelectedId] = useState("");
  const [error, setError] = useState("");
  const [panel, setPanel] = useState<Panel | null>(null);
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
        if (current === lifecycle.current) setLoaded((previous) => ({
          client, revision, types: previous?.client === client ? previous.types : null,
          error: cause instanceof Error ? cause.message : String(cause),
        }));
      },
    );
    return () => { lifecycle.current = current + 1; };
  }, [client, revision]);

  const current = loaded?.client === client ? loaded : null;
  const refreshing = current?.revision !== revision;
  const types = current?.types ?? null;
  const orderedTypes = types && orderByContainment(types);
  const selected = orderedTypes?.find((type) => type.id === selectedId) ?? orderedTypes?.[0] ?? null;
  const target = panel?.kind === "delete" ? types?.find((type) => type.id === panel.typeId) : null;
  const registering = panel?.kind === "register" ? types?.find((type) => type.id === panel.typeId) : null;

  function open(next: Panel | null) {
    setNotice("");
    setError("");
    setPanel(next);
  }

  function saved(draft: ItemTypeDraft) {
    setSelectedId(selected?.id ?? draft.id);
    setNotice(`Saved ${draft.name.trim()}.`);
    setPanel(null);
    setRevision((value) => value + 1);
  }

  async function remove(t: ItemTypeSummary) {
    if (pending.current || t.itemCount > 0) return;
    pending.current = true;
    const scope = lifecycle.current;
    setDeleting(true);
    setError("");
    try {
      await deleteItemType(client, t.id, t.name);
      if (scope !== lifecycle.current) return;
      setPanel(null);
      setLoaded((previous) => previous && { ...previous, types: previous.types?.filter(({ id }) => id !== t.id) ?? null });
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
      <div className="flex flex-col gap-3 lg:flex-row lg:items-start" aria-label="Object controls">
        <div role="group" aria-label="Objects" className="flex min-w-0 flex-wrap gap-3 lg:flex-1">
          {orderedTypes?.map((type) => (
            <Button key={type.id} variant={selected?.id === type.id ? "primary" : "secondary"}
              className="max-w-full wrap-anywhere"
              aria-pressed={selected?.id === type.id} disabled={deleting}
              onClick={() => { setSelectedId(type.id); open(null); }}>
              {type.name}
            </Button>
          ))}
        </div>
        <div role="group" aria-label="Object actions"
          className="flex flex-wrap justify-end gap-2 border-t border-gray-300 pt-3 lg:shrink-0 lg:border-l lg:border-t-0 lg:pl-4 lg:pt-0">
          <Button variant="secondary" disabled={!types || deleting} onClick={() => open({ kind: "add" })}>+ Add object</Button>
          <Button variant="secondary" disabled={!selected || deleting} onClick={() => {
            if (!selected) return;
            open({ kind: "delete", typeId: selected.id });
          }}>− Delete Object</Button>
          <Button variant="secondary" disabled={!selected || deleting} onClick={() => {
            if (selected) open({ kind: "edit", typeId: selected.id });
          }}>Edit Object</Button>
        </div>
      </div>
      {notice && (
        <p role="status" className="mb-2 text-sm text-green-800">
          {notice}
        </p>
      )}
      <ErrorText>{!refreshing && current?.error}</ErrorText>
      {refreshing && <Muted>{types ? "Refreshing objects…" : "Loading objects…"}</Muted>}
      {!refreshing && current?.error && (
        <Button variant="secondary" onClick={() => setRevision((value) => value + 1)}>Retry objects</Button>
      )}
      {!refreshing && types?.length === 0 && <Muted>No item types yet. Create one to start registering items.</Muted>}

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
      {selected && <ObjectRecordsTable key={`${userId}:${selected.id}`} client={client} typeId={selected.id}
        name={selected.name} userId={userId} fields={selected.fields}
        refreshVersion={recordsRevision} onCreate={() => open({ kind: "register", typeId: selected.id })}
        onRecordChanged={(kind) => {
          setRecordsRevision((value) => value + 1);
          if (kind === "delete") setRevision((value) => value + 1);
        }} />}
      {types && (panel?.kind === "add" || panel?.kind === "edit") && (
        <ItemTypeBuilder key={panel.kind === "edit" ? `editor:${panel.typeId}` : "editor:new"} client={client} companyId={companyId}
          typeId={panel.kind === "edit" ? panel.typeId : undefined}
          dialog={{ types, onCancel: () => open(null), onSaved: saved }} />
      )}
      {target && (
        <AdminFormDialog title={`Delete ${target.name}?`} confirmation busy={deleting} onClose={() => open(null)} description={(
          <p className="text-sm text-red-900">
            {target.itemCount > 0
              ? `${target.itemCount} item${target.itemCount === 1 ? " was" : "s were"} registered as ${target.name}, so it can't be deleted. Remove those items first.`
              : `Delete ${target.name} and its ${target.fields.length} field${target.fields.length === 1 ? "" : "s"}? This can't be undone.`}
          </p>
        )}>
          <ErrorText>{error}</ErrorText>
          <div className="mt-4 flex gap-2">
            <Button variant="secondary" onClick={() => open(null)} disabled={deleting}>
              {target.itemCount > 0 ? "OK" : "Cancel"}
            </Button>
            {target.itemCount === 0 && (
              <Button className="bg-red-700 hover:bg-red-800" onClick={() => remove(target)} disabled={deleting}>
                {deleting ? "Deleting…" : "Yes, delete"}
              </Button>
            )}
          </div>
        </AdminFormDialog>
      )}
      {registering && (
        <RegisterItem client={client} companyId={companyId} userId={userId} canPrintLabels
          dialog={{ type: registering, onClose: () => open(null), onRegistered: () => {
            setSelectedId(registering.id);
            setRecordsRevision((value) => value + 1);
            setRevision((value) => value + 1);
          } }} />
      )}
    </main>
  );
}
