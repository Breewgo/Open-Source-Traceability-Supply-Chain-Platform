"use client";

import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import type { SupabaseClient } from "@supabase/supabase-js";
import AdminFormDialog from "@/components/AdminFormDialog";
import ItemFields from "@/components/ItemFields";
import { Button, ErrorText, Muted } from "@/components/ui";
import { readAddress } from "@/lib/address";
import { fetchFieldDefinitions, validateItemData, type FieldDefinition, type ItemFieldValue, type ItemFieldValues } from "@/lib/items";
import { deleteObjectRecord, updateObjectRecord, type ObjectRecordDetails } from "@/lib/objectRecords";

export type ObjectRecordAction = { kind: "edit" | "delete"; record: ObjectRecordDetails };
type Props = {
  client: SupabaseClient;
  typeId: string;
  name: string;
  action: ObjectRecordAction;
  onClose: () => void;
  onSaved: (updated: ObjectRecordDetails | null) => void;
};

export default function ObjectRecordDialog({ client, typeId, name, action, onClose, onSaved }: Props) {
  const { kind, record } = action;
  const inputId = useId();
  const [fields, setFields] = useState<FieldDefinition[] | null>(null);
  const [values, setValues] = useState<ItemFieldValues>(() => Object.fromEntries(
    Object.entries(record.data).flatMap<[string, ItemFieldValue]>(([key, value]) => {
      if (typeof value === "string" || typeof value === "number") return [[key, String(value)]];
      const address = readAddress(value);
      return Object.keys(address).length ? [[key, address]] : [];
    }),
  ));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [requestError, setRequestError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const active = useRef(false);

  useEffect(() => {
    active.current = true;
    return () => { active.current = false; };
  }, []);

  useEffect(() => {
    if (kind !== "edit") return;
    let current = true;
    fetchFieldDefinitions(client, typeId).then(
      (definitions) => { if (current) setFields(definitions); },
      (cause) => { if (current) setRequestError(cause instanceof Error ? cause.message : String(cause)); },
    );
    return () => { current = false; };
  }, [client, typeId, kind, attempt]);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending.current) return;
    let updated: ObjectRecordDetails | null = null;
    if (kind === "edit") {
      if (!fields?.length) return;
      const validation = validateItemData(fields, values);
      setErrors(validation.errors);
      if (Object.keys(validation.errors).length) return;
      const editableKeys = new Set(fields.map(({ key }) => key));
      const untouched = Object.fromEntries(Object.entries(record.data).filter(([key]) => !editableKeys.has(key)));
      updated = { ...record, data: { ...untouched, ...validation.data } };
    }

    pending.current = true;
    setBusy(true);
    setRequestError("");
    try {
      if (updated) await updateObjectRecord(client, typeId, record, updated.data);
      else await deleteObjectRecord(client, typeId, record.id);
    } catch (cause) {
      // Keep the open form and its values so an admin can correct or retry the action.
      if (active.current) setRequestError(cause instanceof Error ? cause.message : String(cause));
      return;
    } finally {
      pending.current = false;
      if (active.current) setBusy(false);
    }
    if (active.current) onSaved(updated);
  }

  const deleting = kind === "delete";
  return (
    <AdminFormDialog title={deleting ? `Delete ${name} instance?` : `Edit ${name} instance`}
      confirmation={deleting} busy={busy} onClose={onClose} description={deleting ? (
        <p className="text-sm">This permanently deletes the instance and its scan history.</p>
      ) : undefined}>
      <p className="mb-3 wrap-anywhere font-mono text-xs text-gray-600">{record.id}</p>
      <form onSubmit={save} noValidate>
        {!deleting && (
          <>
            {!fields && !requestError && <Muted>Loading fields…</Muted>}
            {fields?.length === 0 && <Muted>This object type has no fields to edit.</Muted>}
            {fields && <fieldset disabled={busy} className="min-w-0 space-y-3">
              <ItemFields idPrefix={inputId} fields={fields} values={values} errors={errors}
                onChange={(key, value) => setValues((previous) => ({ ...previous, [key]: value }))} />
            </fieldset>}
            <Link href={`/trace/${record.id}`} className="mt-3 inline-block text-sm text-green-800 underline">Consumer view</Link>
          </>
        )}
        <ErrorText>{requestError}</ErrorText>
        <div className="mt-4 flex flex-wrap gap-2">
          <Button variant="secondary" disabled={busy} onClick={onClose}>Cancel</Button>
          {!deleting && !fields && requestError && <Button onClick={() => {
            setRequestError("");
            setAttempt((value) => value + 1);
          }}>Retry loading fields</Button>}
          {deleting ? (
            <Button type="submit" disabled={busy} className="bg-red-700 hover:bg-red-800">
              {busy ? "Deleting…" : "Yes, delete"}
            </Button>
          ) : (
            <Button type="submit" disabled={!fields?.length || busy}>{busy ? "Saving…" : "Save"}</Button>
          )}
        </div>
      </form>
    </AdminFormDialog>
  );
}
