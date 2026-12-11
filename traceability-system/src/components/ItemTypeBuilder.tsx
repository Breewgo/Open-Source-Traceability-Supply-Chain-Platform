"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import AdminFormDialog from "@/components/AdminFormDialog";
import ItemFields from "@/components/ItemFields";
import ItemTypeFieldEditor from "@/components/ItemTypeFieldEditor";
import MobileCard from "@/components/MobileCard";
import { Button, Card, ErrorText, Muted, Screen } from "@/components/ui";
import {
  blankField,
  listItemTypes,
  loadItemType,
  newItemTypeDraft,
  saveItemType,
  toFieldDefinition,
  validateItemType,
  type DraftField,
  type ItemTypeDraft,
  type ItemTypeSummary,
} from "@/lib/itemTypes";
import type { ItemFieldValues } from "@/lib/items";

type Dialog = {
  types: ItemTypeSummary[];
  onCancel: () => void;
  onSaved: (draft: ItemTypeDraft) => void;
};
type Props = {
  client: SupabaseClient;
  companyId: string;
  typeId?: string; // set when editing an existing type
} & ({ onDone: () => void; dialog?: never } | { dialog: Dialog; onDone?: never });

const control = "w-full rounded-lg border border-zinc-300 bg-white px-3 py-2.5 text-base text-zinc-900";
const labelText = "mb-1 block text-sm font-semibold";

// Form builder: name an item type, add the fields it collects, and see the registration
// form employees will get, live, as you build it.
export default function ItemTypeBuilder({ client, companyId, typeId, onDone, dialog }: Props) {
  // Unique ids: Next keeps pages you've left alive in the background, so another
  // copy of this form can still be in the document.
  const uid = useId();
  const [draft, setDraft] = useState<ItemTypeDraft | null>(typeId ? null : newItemTypeDraft);
  const [original, setOriginal] = useState<ItemTypeDraft | null>(null);
  const [pageTypes, setPageTypes] = useState<ItemTypeSummary[]>([]);
  const otherTypes = (dialog?.types ?? pageTypes).filter((type) => type.id !== typeId);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [loadError, setLoadError] = useState("");
  const [notFound, setNotFound] = useState(false);
  const [saving, setSaving] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [preview, setPreview] = useState<ItemFieldValues>({});
  const pending = useRef(false);
  const inDialog = Boolean(dialog);

  useEffect(() => {
    let active = true;
    if (!inDialog) listItemTypes(client).then(
      (types) => active && setPageTypes(types),
      (e: Error) => active && setLoadError(e.message),
    );
    if (typeId) {
      loadItemType(client, typeId).then(
        (loaded) => {
          if (!active) return;
          if (!loaded) setNotFound(true);
          else {
            setDraft(loaded);
            setOriginal(loaded);
          }
        },
        (e: Error) => active && setLoadError(e.message),
      );
    }
    return () => {
      active = false;
    };
  }, [client, typeId, attempt, inDialog]);

  // Leaving the page (saved or cancelled) starts the next visit with a clean form,
  // since Next keeps this page's state when you navigate away.
  function leave(saved?: ItemTypeDraft) {
    if (dialog) {
      if (saved) dialog.onSaved(saved);
      else dialog.onCancel();
      return;
    }
    if (!typeId) setDraft(newItemTypeDraft());
    setErrors({});
    setPreview({});
    setSaving(false);
    onDone();
  }

  const title = typeId ? "Edit object type" : "Add object type";
  const back = (
    <Button variant="secondary" disabled={saving} onClick={() => leave()}>
      Cancel
    </Button>
  );

  function shell(body: ReactNode, actions = back) {
    if (!dialog) return <Screen title={title} wide actions={actions}>{body}</Screen>;
    return (
      <AdminFormDialog title={title} wide busy={saving} onClose={() => leave()}>
        <div className="mb-4 flex justify-end gap-2">{actions}</div>
        {body}
      </AdminFormDialog>
    );
  }
  if (notFound) return shell(<Muted>This item type doesn&apos;t exist anymore.</Muted>);
  if (!draft) return shell(loadError ? (
    <>
      <ErrorText>{loadError}</ErrorText>
      <Button variant="secondary" onClick={() => { setLoadError(""); setAttempt((value) => value + 1); }}>
        Retry loading object type
      </Button>
    </>
  ) : <Muted>Loading…</Muted>);

  const setFields = (update: (fields: DraftField[]) => DraftField[]) => setDraft((d) => d && { ...d, fields: update(d.fields) });
  const clearError = (key: string) =>
    setErrors((errs) => {
      if (!(key in errs) && !("form" in errs)) return errs;
      const next = { ...errs };
      delete next[key];
      delete next.form;
      return next;
    });
  const updateField = (localId: string, patch: Partial<DraftField>) => {
    clearError(localId);
    setFields((fs) => fs.map((f) => (f.localId === localId ? { ...f, ...patch } : f)));
  };
  const moveField = (index: number, by: -1 | 1) =>
    setFields((fs) => {
      const next = [...fs];
      [next[index], next[index + by]] = [next[index + by], next[index]];
      return next;
    });

  async function save() {
    if (!draft || pending.current) return;
    const errs = validateItemType(
      draft,
      typeId,
      otherTypes.map((t) => t.name),
    );
    setErrors(errs);
    if (Object.keys(errs).length) return;
    pending.current = true;
    setSaving(true);
    try {
      await saveItemType(client, companyId, draft);
    } catch (e) {
      setErrors({ form: e instanceof Error ? e.message : String(e) });
      return;
    } finally {
      pending.current = false;
      setSaving(false);
    }
    leave(draft);
  }

  const previewFields = draft.fields.map(toFieldDefinition);
  const removedSaved = original?.fields.filter((f) => !draft.fields.some((d) => d.id === f.id)) ?? [];

  return shell(
      <fieldset disabled={saving} className="grid min-w-0 gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,22rem)] lg:items-start">
        <div>
          <Card>
            <label htmlFor={`${uid}name`} className={labelText}>
              Name
            </label>
            <input
              id={`${uid}name`}
              value={draft.name}
              onChange={(e) => {
                clearError("name");
                setDraft({ ...draft, name: e.target.value });
              }}
              placeholder="e.g. Juice Batch"
              className={control}
            />
            <ErrorText>{errors.name}</ErrorText>

            <label htmlFor={`${uid}contains`} className={`${labelText} mt-3`}>
              Contains
            </label>
            <select
              id={`${uid}contains`}
              value={draft.childTypeId ?? ""}
              onChange={(e) => {
                clearError("name");
                setDraft({ ...draft, childTypeId: e.target.value || null });
              }}
              className={control}
            >
              <option value="">Nothing (it isn&apos;t a container)</option>
              {otherTypes.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
            <Muted className="mt-1">What gets scanned into it, like Bins into a Truck. Used when linking items.</Muted>
          </Card>

          <h2 className="mb-2 mt-5 text-lg font-semibold">Fields</h2>
          {draft.fields.map((field, i) => (
            <ItemTypeFieldEditor
              key={field.localId}
              uid={uid}
              field={field}
              index={i}
              count={draft.fields.length}
              error={errors[field.localId]}
              onChange={(patch) => updateField(field.localId, patch)}
              onMove={(by) => moveField(i, by)}
              onRemove={() => setFields((fs) => fs.filter((f) => f.localId !== field.localId))}
            />
          ))}
          <Button variant="secondary" className="w-full" onClick={() => setFields((fs) => [...fs, blankField()])}>
            + Add field
          </Button>

          {removedSaved.length > 0 && (
            <Muted className="mt-3">
              Removing {removedSaved.map((f) => f.label).join(", ")}: values already saved on items stay in the database but
              won&apos;t be shown or asked for anymore.
            </Muted>
          )}
          <ErrorText>{errors.form}</ErrorText>
          <ErrorText>{loadError}</ErrorText>
        </div>

        <aside aria-label="Form preview" className={dialog ? "lg:sticky lg:top-16" : "lg:sticky lg:top-4"}>
          <h2 className="mb-2 text-lg font-semibold">Preview</h2>
          <Muted className="mb-2">
            What employees fill in to register {draft.name.trim() ? `a ${draft.name.trim()}` : "an item"}.
          </Muted>
          <MobileCard>
            <h3 className="text-xl font-bold text-gray-900">Register {draft.name.trim() || "an item"}</h3>
            {previewFields.length === 0 ? (
              <p className="text-sm font-normal text-gray-600">Add a field to see it here.</p>
            ) : (
              <ItemFields
                idPrefix={`${uid}preview-`}
                fields={previewFields}
                values={preview}
                onChange={(key, value) => setPreview((p) => ({ ...p, [key]: value }))}
              />
            )}
            <p className="text-xs font-normal text-gray-600">
              <span className="text-red-700">*</span> required · (private) fields are hidden from consumers
            </p>
          </MobileCard>
        </aside>
      </fieldset>,
      <>
        {back}
        <Button onClick={save} disabled={saving}>{saving ? "Saving…" : "Save"}</Button>
      </>
  );
}
