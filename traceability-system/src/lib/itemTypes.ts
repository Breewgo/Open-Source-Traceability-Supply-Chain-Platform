import type { SupabaseClient } from "@supabase/supabase-js";
import type { FieldDefinition } from "./items";
import { newId } from "./uuid";

// Form builder: admins define item types (Bin, Truck, Juice Batch...) and the fields
// each one collects. Those field definitions drive the registration form (#21) and
// decide which values the consumer page shows (is_public). RLS lets only admins write.

export type FieldType = FieldDefinition["field_type"];

export const FIELD_TYPES: { value: FieldType; label: string }[] = [
  { value: "text", label: "Text" },
  { value: "number", label: "Number" },
  { value: "date", label: "Date" },
  { value: "select", label: "Dropdown" },
  { value: "address", label: "Address" },
];

// One field while it's being edited. localId is the row id it will be saved with (made
// here, so retrying a save repeats it instead of duplicating it). Saved fields also
// have id and key; the key is where values live in items.data, so it never changes.
export type DraftField = {
  localId: string;
  id?: string;
  key?: string;
  label: string;
  field_type: FieldType;
  optionsText: string; // dropdown choices, comma-separated
  required: boolean;
  is_public: boolean;
};

// id is made when a new type is started, for the same reason as DraftField.localId.
export type ItemTypeDraft = { id: string; name: string; childTypeId: string | null; fields: DraftField[] };

export type ItemTypeSummary = {
  id: string;
  name: string;
  childTypeId: string | null;
  fields: { id: string; key: string; label: string; field_type: FieldType; required: boolean; is_public: boolean }[];
  itemCount: number;
};

type DbClient = Pick<SupabaseClient, "from" | "rpc">;
type DbError = { code?: string; message: string };

export function blankField(): DraftField {
  return { localId: newId(), label: "", field_type: "text", optionsText: "", required: false, is_public: false };
}

export const newItemTypeDraft = (): ItemTypeDraft => ({ id: newId(), name: "", childTypeId: null, fields: [blankField()] });

// Keys that every JavaScript object already has ("constructor", "toString"...). A field
// stored under one would collide with it in the forms, so they can't be used.
export const isReservedKey = (key: string) => key in Object.prototype;

// "Harvest Date" → "harvest_date", "Weight (lbs)" → "weight_lbs"
export function toKey(label: string) {
  const key = label
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 40);
  return /^[0-9]/.test(key) ? `f_${key}` : key;
}

export const keyOf = (field: DraftField) => field.key ?? toKey(field.label);

export function parseOptions(text: string) {
  return [...new Set(text.split(",").map((s) => s.trim()).filter(Boolean))];
}

// What the registration form will look like with this field: used for the live preview.
export function toFieldDefinition(field: DraftField): FieldDefinition {
  return {
    key: keyOf(field) || field.localId,
    label: field.label.trim() || "Untitled field",
    field_type: field.field_type,
    options: field.field_type === "select" ? parseOptions(field.optionsText) : [],
    required: field.required,
    is_public: field.is_public,
  };
}

// Returns { name?, form?, [localId]? } with a message for each problem; empty means valid.
// otherNames: the company's other item types, so "bin" can't sit next to "Bin".
export function validateItemType(draft: ItemTypeDraft, selfId?: string, otherNames: string[] = []) {
  const errors: Record<string, string> = {};
  const name = draft.name.trim();
  if (!name) errors.name = "Give the item type a name.";
  else if (name.length > 60) errors.name = "Keep the name under 60 characters.";
  else if (otherNames.some((n) => n.toLowerCase() === name.toLowerCase()))
    errors.name = `An item type called "${otherNames.find((n) => n.toLowerCase() === name.toLowerCase())}" already exists.`;
  if (selfId && draft.childTypeId === selfId) errors.name = "An item type can't contain itself.";
  if (draft.fields.length === 0) errors.form = "Add at least one field.";

  const seen = new Set<string>();
  for (const field of draft.fields) {
    const key = keyOf(field);
    if (!field.label.trim()) errors[field.localId] = "Give this field a label.";
    else if (!key) errors[field.localId] = "Use at least one letter or number in the label.";
    else if (isReservedKey(key))
      errors[field.localId] = `"${field.label.trim()}" can't be used as a field name. Try something more specific, like "${field.label.trim()} Name".`;
    else if (seen.has(key)) errors[field.localId] = "Two fields have the same name.";
    else if (field.field_type === "select" && parseOptions(field.optionsText).length === 0)
      errors[field.localId] = "A dropdown needs at least one option.";
    seen.add(key);
  }
  return errors;
}

function friendly(error: DbError, name?: string) {
  if (error.code === "23505" && /item_types/.test(error.message)) return `An item type called "${name}" already exists.`;
  if (error.code === "23505") return "Two fields have the same name.";
  if (error.code === "42501") return "Only admins can change item types.";
  if (error.code === "23514") return "One of the field names isn't allowed. Use letters, numbers and spaces.";
  if (/failed to fetch|network|load failed/i.test(error.message))
    return "Couldn't reach the server. Check your connection and press Save again (it won't save twice).";
  return error.message;
}

type SummaryRow = {
  id: string;
  name: string;
  child_type_id: string | null;
  field_definitions: (ItemTypeSummary["fields"][number] & { sort_order: number })[] | null;
  items: { count: number }[] | null;
};

export async function listItemTypes(client: DbClient): Promise<ItemTypeSummary[]> {
  const { data, error } = await client
    .from("item_types")
    .select("id, name, child_type_id, field_definitions(id, key, label, field_type, required, is_public, sort_order), items(count)")
    .order("name");
  if (error) throw new Error(error.message);
  return (data as unknown as SummaryRow[]).map((t) => ({
    id: t.id,
    name: t.name,
    childTypeId: t.child_type_id,
    fields: [...(t.field_definitions ?? [])]
      .sort((a, b) => a.sort_order - b.sort_order)
      .map(({ id, key, label, field_type, required, is_public }) => ({ id, key, label, field_type, required, is_public })),
    itemCount: t.items?.[0]?.count ?? 0,
  }));
}

type FieldRow = Omit<FieldDefinition, "options"> & { id: string; options: string[] | null; sort_order: number };

// An item type as an editable draft, or null if it doesn't exist (or isn't this company's).
export async function loadItemType(client: DbClient, id: string): Promise<ItemTypeDraft | null> {
  const type = await client.from("item_types").select("id, name, child_type_id").eq("id", id).maybeSingle();
  if (type.error) throw new Error(type.error.message);
  if (!type.data) return null;
  const fields = await client
    .from("field_definitions")
    .select("id, key, label, field_type, options, required, is_public, sort_order")
    .eq("item_type_id", id)
    .order("sort_order");
  if (fields.error) throw new Error(fields.error.message);
  return {
    id: type.data.id,
    name: type.data.name,
    childTypeId: type.data.child_type_id,
    fields: (fields.data as FieldRow[]).map((f) => ({
      localId: f.id,
      id: f.id,
      key: f.key,
      label: f.label,
      field_type: f.field_type,
      optionsText: (f.options ?? []).join(", "),
      required: f.required,
      is_public: f.is_public,
    })),
  };
}

// Saves a new or edited type and all its fields in one database transaction
// (save_item_type in schema.sql): either all of it is saved or none of it is. The ids
// come from the draft, so retrying after an error or a lost reply repeats the same save.
// Fields no longer in the draft are deleted; saved fields keep their key and type.
export async function saveItemType(client: DbClient, companyId: string, draft: ItemTypeDraft) {
  const name = draft.name.trim();
  const { error } = await client.rpc("save_item_type", {
    p_id: draft.id,
    p_company_id: companyId,
    p_name: name,
    p_child_type_id: draft.childTypeId,
    p_fields: draft.fields.map((f) => ({
      id: f.id ?? f.localId,
      key: keyOf(f),
      label: f.label.trim(),
      field_type: f.field_type,
      options: f.field_type === "select" ? parseOptions(f.optionsText) : [],
      required: f.required,
      is_public: f.is_public,
    })),
  });
  if (error) throw new Error(friendly(error, name));
}

// Deletes a type and its fields. Types that items were registered with can't be deleted
// (items.item_type_id is "on delete restrict"), so their history stays intact.
export async function deleteItemType(client: DbClient, id: string, name: string) {
  const { data, error } = await client.from("item_types").delete().eq("id", id).select("id");
  if (error) {
    // 23001 restrict / 23503 foreign key: items still use this type.
    if (error.code === "23001" || error.code === "23503") throw new Error(`Can't delete ${name}: items have already been registered with it.`);
    throw new Error(friendly(error));
  }
  if (!data?.length) throw new Error("Only admins can delete item types.");
}
