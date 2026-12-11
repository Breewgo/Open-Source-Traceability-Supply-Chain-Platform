import type { SupabaseClient } from "@supabase/supabase-js";
import { formatAddress, hasAddress, readAddress, type Address } from "./address";
import { newId } from "./uuid";

// Item Registration (#21): admins define item types and their fields; anyone in the
// company can register an item of a type. RLS limits everything to the user's company
// and only lets users register items as themselves.

export type ItemType = { id: string; name: string };
export type FieldDefinition = {
  key: string;
  label: string;
  field_type: "text" | "number" | "date" | "select" | "address";
  options: string[];
  required: boolean;
  is_public: boolean;
};
export type ItemFieldValue = string | Address;
export type ItemFieldValues = Record<string, ItemFieldValue>;

type DbClient = Pick<SupabaseClient, "from">;

export async function fetchItemTypes(client: DbClient): Promise<ItemType[]> {
  const { data, error } = await client.from("item_types").select("id, name").order("name");
  if (error) throw new Error(error.message);
  return data as ItemType[];
}

export async function fetchFieldDefinitions(client: DbClient, itemTypeId: string): Promise<FieldDefinition[]> {
  const { data, error } = await client
    .from("field_definitions")
    .select("key, label, field_type, options, required, is_public")
    .eq("item_type_id", itemTypeId)
    .order("sort_order");
  if (error) throw new Error(error.message);
  return data as FieldDefinition[];
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

// Checks the form against the item type's fields and converts values to their types.
// Returns { errors: {key: message}, data: {key: value} }; no errors means it's valid.
// A form value by field key, ignoring anything inherited by every object (a field
// keyed "constructor" must read as empty, not as Object's constructor function).
export function fieldValue(values: ItemFieldValues, key: string): string {
  const value = Object.hasOwn(values, key) ? values[key] : undefined;
  return typeof value === "string" ? value : "";
}

export function itemFieldText(value: unknown): string {
  return typeof value === "string" || typeof value === "number" ? String(value) : formatAddress(value);
}

export function validateItemData(definitions: FieldDefinition[], values: ItemFieldValues) {
  const errors: Record<string, string> = {};
  const data: Record<string, string | number | Address> = {};
  for (const def of definitions) {
    if (def.field_type === "address") {
      const address = readAddress(Object.hasOwn(values, def.key) ? values[def.key] : undefined);
      if (hasAddress(address)) data[def.key] = address;
      else if (def.required) errors[def.key] = `${def.label} is required.`;
      else if (address.name) errors[def.key] = `Enter an address for ${def.label}.`;
      continue;
    }
    const raw = fieldValue(values, def.key).trim();
    if (!raw) {
      if (def.required) errors[def.key] = `${def.label} is required.`;
      continue;
    }
    if (def.field_type === "number") {
      const n = Number(raw);
      if (Number.isNaN(n)) errors[def.key] = `${def.label} must be a number.`;
      else data[def.key] = n;
    } else if (def.field_type === "date") {
      if (!DATE_RE.test(raw) || Number.isNaN(Date.parse(raw))) errors[def.key] = `${def.label} must be a date like 2026-10-07.`;
      else data[def.key] = raw;
    } else if (def.field_type === "select") {
      if (!def.options.includes(raw)) errors[def.key] = `Pick a ${def.label}.`;
      else data[def.key] = raw;
    } else {
      data[def.key] = raw;
    }
  }
  return { errors, data };
}

// Keep the same id when retrying a registration whose response may have been lost.
export async function registerItem(
  client: DbClient,
  { id = newId(), itemTypeId, data, userId, companyId }: {
    id?: string; itemTypeId: string; data: Record<string, unknown>; userId: string; companyId: string;
  }
): Promise<string> {
  const { error } = await client
    .from("items")
    .insert({ id, company_id: companyId, item_type_id: itemTypeId, data, created_by: userId });
  if (error?.code === "23505") {
    const existing = await client.from("items").select("id")
      .eq("id", id).eq("company_id", companyId).eq("item_type_id", itemTypeId).eq("created_by", userId).maybeSingle();
    if (existing.error) throw new Error(existing.error.message);
    if (existing.data) return id;
  }
  if (error) throw new Error(error.message);
  return id;
}

// What goes inside the item's QR code: its public consumer URL.
export function traceUrl(origin: string, itemId: string) {
  return `${origin.replace(/\/+$/, "")}/trace/${itemId}`;
}
