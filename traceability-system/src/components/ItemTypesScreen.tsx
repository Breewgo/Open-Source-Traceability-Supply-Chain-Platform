"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import type { SupabaseClient } from "@supabase/supabase-js";
import { Button, Card, ErrorText, Muted, Screen } from "@/components/ui";
import { FIELD_TYPES, deleteItemType, listItemTypes, type ItemTypeSummary } from "@/lib/itemTypes";

const typeLabel = Object.fromEntries(FIELD_TYPES.map((t) => [t.value, t.label]));

// Admin: every item type with its fields. Create, edit or delete types here.
export default function ItemTypesScreen({ client, onBack }: { client: SupabaseClient; onBack?: () => void }) {
  const [types, setTypes] = useState<ItemTypeSummary[] | null>(null);
  const [error, setError] = useState("");
  const [confirming, setConfirming] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [notice, setNotice] = useState("");

  const load = useCallback(async () => {
    try {
      setTypes(await listItemTypes(client));
      setError("");
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, [client]);

  useEffect(() => {
    const first = setTimeout(load, 0);
    return () => clearTimeout(first);
  }, [load]);

  async function remove(t: ItemTypeSummary) {
    setDeleting(true);
    setError("");
    try {
      await deleteItemType(client, t.id, t.name);
      setConfirming(null);
      setNotice(`Deleted ${t.name}.`);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setDeleting(false);
    }
  }

  const nameOf = Object.fromEntries((types ?? []).map((t) => [t.id, t.name]));

  return (
    <Screen
      title="Item types"
      actions={
        <>
          {onBack && (
            <Button variant="secondary" onClick={onBack}>
              Back
            </Button>
          )}
          <Link href="/admin/item-types/new" className="rounded-lg bg-green-700 px-4 py-2.5 font-semibold text-white hover:bg-green-800">
            + New type
          </Link>
        </>
      }
    >
      <Muted className="mb-3">
        Each type&apos;s fields become the form employees fill in when they register one. Fields marked public are shown on the
        consumer page.
      </Muted>
      {notice && (
        <p role="status" className="mb-2 text-sm text-green-800 dark:text-green-400">
          {notice}
        </p>
      )}
      <ErrorText>{error}</ErrorText>
      {!types && !error && <Muted>Loading…</Muted>}
      {types?.length === 0 && <Muted>No item types yet. Create one to start registering items.</Muted>}

      {types?.map((t) => (
        <Card key={t.id}>
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h2 className="text-lg font-semibold">{t.name}</h2>
              <Muted>
                {t.fields.length} field{t.fields.length === 1 ? "" : "s"} · {t.itemCount} registered
                {t.childTypeId && nameOf[t.childTypeId] ? ` · contains ${nameOf[t.childTypeId]}` : ""}
              </Muted>
            </div>
            <div className="flex gap-2">
              <Link
                href={`/admin/item-types/${t.id}`}
                className="rounded-lg border border-zinc-300 px-4 py-2.5 font-semibold hover:bg-green-50 dark:border-zinc-700"
                aria-label={`Edit ${t.name}`}
              >
                Edit
              </Link>
              <Button
                variant="secondary"
                className="text-red-700 dark:text-red-400"
                aria-label={`Delete ${t.name}`}
                onClick={() => {
                  setNotice("");
                  setConfirming(t.id);
                }}
              >
                Delete
              </Button>
            </div>
          </div>

          {t.fields.length > 0 && (
            <ul aria-label={`${t.name} fields`} className="mt-3 flex flex-wrap gap-1.5">
              {t.fields.map((f) => (
                <li key={f.id} className="rounded-full bg-zinc-100 px-2.5 py-1 text-xs dark:bg-zinc-800">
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

          {confirming === t.id && (
            <div
              role="alertdialog"
              aria-label={`Delete ${t.name}?`}
              className="mt-3 rounded-lg border border-red-300 bg-red-50 p-3 dark:border-red-900 dark:bg-red-950"
            >
              <p className="text-sm text-red-900 dark:text-red-200">
                {t.itemCount > 0
                  ? `${t.itemCount} item${t.itemCount === 1 ? " was" : "s were"} registered as ${t.name}, so it can't be deleted. Remove those items first.`
                  : `Delete ${t.name} and its ${t.fields.length} field${t.fields.length === 1 ? "" : "s"}? This can't be undone.`}
              </p>
              <div className="mt-2 flex gap-2">
                {t.itemCount === 0 && (
                  <Button className="bg-red-700 hover:bg-red-800" onClick={() => remove(t)} disabled={deleting}>
                    {deleting ? "Deleting…" : "Yes, delete"}
                  </Button>
                )}
                <Button variant="secondary" onClick={() => setConfirming(null)} disabled={deleting}>
                  {t.itemCount > 0 ? "OK" : "Cancel"}
                </Button>
              </div>
            </div>
          )}
        </Card>
      ))}
    </Screen>
  );
}
