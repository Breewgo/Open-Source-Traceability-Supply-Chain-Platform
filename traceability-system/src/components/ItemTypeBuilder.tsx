"use client";

import { useEffect, useId, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import ItemFields from "@/components/ItemFields";
import MobileCard from "@/components/MobileCard";
import { Button, Card, ErrorText, Muted, Screen } from "@/components/ui";
import {
  FIELD_TYPES,
  blankField,
  createItemType,
  keyOf,
  listItemTypes,
  loadItemType,
  parseOptions,
  toFieldDefinition,
  updateItemType,
  validateItemType,
  type DraftField,
  type FieldType,
  type ItemTypeDraft,
} from "@/lib/itemTypes";

type Props = {
  client: SupabaseClient;
  companyId: string;
  typeId?: string; // set when editing an existing type
  onDone: () => void;
};

const control =
  "w-full rounded-lg border border-zinc-300 bg-white px-3 py-2.5 text-base text-zinc-900 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100";
const labelText = "mb-1 block text-sm font-semibold";

// Form builder: name an item type, add the fields it collects, and see the registration
// form employees will get, live, as you build it.
const newDraft = (): ItemTypeDraft => ({ name: "", childTypeId: null, fields: [blankField()] });

export default function ItemTypeBuilder({ client, companyId, typeId, onDone }: Props) {
  // Unique ids: Next keeps pages you've left alive in the background, so another
  // copy of this form can still be in the document.
  const uid = useId();
  const [draft, setDraft] = useState<ItemTypeDraft | null>(typeId ? null : newDraft);
  const [original, setOriginal] = useState<ItemTypeDraft | null>(null);
  const [otherTypes, setOtherTypes] = useState<{ id: string; name: string }[]>([]);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [loadError, setLoadError] = useState("");
  const [notFound, setNotFound] = useState(false);
  const [saving, setSaving] = useState(false);
  const [preview, setPreview] = useState<Record<string, string>>({});

  useEffect(() => {
    let active = true;
    listItemTypes(client).then(
      (types) => active && setOtherTypes(types.filter((t) => t.id !== typeId).map(({ id, name }) => ({ id, name }))),
      (e: Error) => active && setLoadError(e.message)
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
        (e: Error) => active && setLoadError(e.message)
      );
    }
    return () => {
      active = false;
    };
  }, [client, typeId]);

  // Leaving the page (saved or cancelled) starts the next visit with a clean form,
  // since Next keeps this page's state when you navigate away.
  function leave() {
    if (!typeId) setDraft(newDraft());
    setErrors({});
    setPreview({});
    setSaving(false);
    onDone();
  }

  const title = typeId ? "Edit item type" : "New item type";
  const back = (
    <Button variant="secondary" onClick={leave}>
      Cancel
    </Button>
  );

  if (notFound) {
    return (
      <Screen title={title} actions={back}>
        <Muted>This item type doesn&apos;t exist anymore.</Muted>
      </Screen>
    );
  }
  if (!draft) {
    return (
      <Screen title={title} actions={back}>
        <ErrorText>{loadError}</ErrorText>
        {!loadError && <Muted>Loading…</Muted>}
      </Screen>
    );
  }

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
    if (!draft) return;
    const errs = validateItemType(draft, typeId, otherTypes.map((t) => t.name));
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setSaving(true);
    try {
      if (typeId && original) await updateItemType(client, typeId, draft, original);
      else await createItemType(client, companyId, draft);
      leave();
    } catch (e) {
      setErrors({ form: e instanceof Error ? e.message : String(e) });
      setSaving(false);
    }
  }

  const previewFields = draft.fields.map(toFieldDefinition);
  const removedSaved = original?.fields.filter((f) => !draft.fields.some((d) => d.id === f.id)) ?? [];

  return (
    <Screen
      title={title}
      wide
      actions={
        <>
          {back}
          <Button onClick={save} disabled={saving}>
            {saving ? "Saving…" : "Save"}
          </Button>
        </>
      }
    >
      <div className="grid gap-6 md:grid-cols-[minmax(0,1fr)_minmax(0,22rem)] md:items-start">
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
            <FieldEditor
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

        <aside aria-label="Form preview" className="md:sticky md:top-4">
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
      </div>
    </Screen>
  );
}

type FieldEditorProps = {
  uid: string;
  field: DraftField;
  index: number;
  count: number;
  error?: string;
  onChange: (patch: Partial<DraftField>) => void;
  onMove: (by: -1 | 1) => void;
  onRemove: () => void;
};

function FieldEditor({ uid, field, index, count, error, onChange, onMove, onRemove }: FieldEditorProps) {
  const id = (name: string) => `${uid}${field.localId}-${name}`;
  const name = field.label.trim() || `Field ${index + 1}`;
  const saved = Boolean(field.id);
  const key = keyOf(field);
  const options = parseOptions(field.optionsText);

  return (
    <Card>
      <div className="mb-2 flex items-center justify-between gap-2">
        <p className="font-semibold">Field {index + 1}</p>
        <div className="flex gap-1">
          <IconButton label={`Move ${name} up`} onClick={() => onMove(-1)} disabled={index === 0}>
            ↑
          </IconButton>
          <IconButton label={`Move ${name} down`} onClick={() => onMove(1)} disabled={index === count - 1}>
            ↓
          </IconButton>
          <IconButton label={`Remove ${name}`} onClick={onRemove} danger>
            ✕
          </IconButton>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_10rem]">
        <div>
          <label htmlFor={id("label")} className={labelText}>
            Label
          </label>
          <input
            id={id("label")}
            value={field.label}
            onChange={(e) => onChange({ label: e.target.value })}
            placeholder="e.g. Harvest Date"
            className={control}
          />
          {key && (
            <Muted className="mt-1 text-xs">
              Saved as <code>{key}</code>
              {saved ? " (fixed once saved)" : ""}
            </Muted>
          )}
        </div>
        <div>
          <label htmlFor={id("type")} className={labelText}>
            Type
          </label>
          <select
            id={id("type")}
            value={field.field_type}
            onChange={(e) => onChange({ field_type: e.target.value as FieldType })}
            disabled={saved}
            className={control}
          >
            {FIELD_TYPES.map((t) => (
              <option key={t.value} value={t.value}>
                {t.label}
              </option>
            ))}
          </select>
        </div>
      </div>
      {saved && <Muted className="mt-1 text-xs">To change a saved field&apos;s type, remove it and add a new field.</Muted>}

      {field.field_type === "select" && (
        <div className="mt-3">
          <label htmlFor={id("options")} className={labelText}>
            Choices (separate with commas)
          </label>
          <input
            id={id("options")}
            value={field.optionsText}
            onChange={(e) => onChange({ optionsText: e.target.value })}
            placeholder="Wonderful, Granada, Parfianka"
            className={control}
          />
          {options.length > 0 && (
            <ul aria-label={`${name} choices`} className="mt-2 flex flex-wrap gap-1.5">
              {options.map((o) => (
                <li key={o} className="rounded-full bg-zinc-100 px-2.5 py-0.5 text-xs dark:bg-zinc-800">
                  {o}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      <div className="mt-3 flex flex-wrap gap-x-6 gap-y-2">
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            className="size-4 accent-green-700"
            checked={field.required}
            onChange={(e) => onChange({ required: e.target.checked })}
          />
          Required
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            className="size-4 accent-green-700"
            checked={field.is_public}
            onChange={(e) => onChange({ is_public: e.target.checked })}
          />
          Show on the consumer page
        </label>
      </div>
      <ErrorText>{error}</ErrorText>
    </Card>
  );
}

function IconButton({
  label,
  onClick,
  disabled,
  danger,
  children,
}: {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  danger?: boolean;
  children: string;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      disabled={disabled}
      className={`size-8 rounded-md border border-zinc-300 text-sm disabled:opacity-30 dark:border-zinc-700 ${
        danger ? "text-red-700 dark:text-red-400" : ""
      }`}
    >
      {children}
    </button>
  );
}
