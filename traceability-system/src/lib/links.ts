import type { SupabaseClient } from "@supabase/supabase-js";
import { newId } from "./uuid";

// System Design 3.1A: a Link is one event and LinkItem lists its children.
// Keep a draft's id and event time when retrying after an offline/lost response.
// Database functions derive the actor, company, count and first sync time.
// Errors propagate to the caller so it can retain the draft and offer a retry.
type DbClient = Pick<SupabaseClient, "from" | "rpc">;
export class LinkError extends Error {
  constructor(message: string, readonly code?: string) { super(message); this.name = "LinkError"; }
}
export type JsonValue = null | boolean | number | string | JsonValue[] | { [key: string]: JsonValue };

export type LocationDraft = {
  location_id: string;
  name: string;
  location_type: string | null;
  address: string | null;
};
export type Location = LocationDraft;
export type LinkDraft = {
  trace_type_id?: string | null;
  link_id: string;
  parent_item_id: string;
  child_item_ids: string[];
  location_id: string | null;
  details: Record<string, JsonValue>;
  linked_at: string;
};
export type ItemLink = LinkDraft & {
  linked_by: string;
  child_count: number;
  synced_at: string;
};

/** Make a reusable draft before sending or queuing the event. No database write. */
export function newLinkDraft({
  parentItemId, childItemIds, locationId = null, details = {}, now = new Date(), traceTypeId,
}: {
  parentItemId: string;
  childItemIds: string[];
  locationId?: string | null;
  details?: Record<string, JsonValue>;
  now?: Date;
  traceTypeId?: string;
}): LinkDraft {
  return {
    ...(traceTypeId ? { trace_type_id: traceTypeId } : {}),
    link_id: newId(), parent_item_id: parentItemId, child_item_ids: [...childItemIds],
    location_id: locationId, details: structuredClone(details), linked_at: now.toISOString(),
  };
}

/** Persist the event and every child atomically; an identical retry returns it. */
export async function saveLink(client: DbClient, draft: LinkDraft, scope?: { userId: string; companyId: string }): Promise<ItemLink> {
  const { data, error } = await client.rpc(scope ? "sync_trace_link" : draft.trace_type_id ? "create_trace_link" : "create_link", {
    ...(scope ? { p_expected_user_id: scope.userId, p_expected_company_id: scope.companyId } : {}),
    ...(draft.trace_type_id || scope ? { p_trace_type_id: draft.trace_type_id ?? null } : {}),
    p_link_id: draft.link_id,
    p_parent_item_id: draft.parent_item_id,
    p_child_item_ids: draft.child_item_ids,
    p_location_id: draft.location_id,
    p_details: draft.details,
    p_linked_at: draft.linked_at,
  });
  if (error) throw new LinkError(error.message, error.code);
  return data as ItemLink;
}

/** One visible link, or null when absent or outside the caller's company. */
export async function fetchLink(client: DbClient, linkId: string): Promise<ItemLink | null> {
  const { data, error } = await client.rpc("get_link", { p_link_id: linkId });
  if (error) throw new Error(error.message);
  return data as ItemLink | null;
}

/** Direct events involving an item as parent or child, newest event first. */
export async function fetchItemLinks(client: DbClient, itemId: string): Promise<ItemLink[]> {
  const { data, error } = await client.rpc("get_item_links", { p_item_id: itemId });
  if (error) throw new Error(error.message);
  return data as ItemLink[];
}

/** Make a location identity once, then keep it for any retry. No database write. */
export function newLocationDraft(name: string, locationType: string | null = null, address: string | null = null): LocationDraft {
  return { location_id: newId(), name, location_type: locationType, address };
}

/** Register an optional location; reusing its id with different data is an error. */
export async function saveLocation(client: DbClient, draft: LocationDraft): Promise<Location> {
  const { data, error } = await client.rpc("create_location", {
    p_location_id: draft.location_id, p_name: draft.name,
    p_location_type: draft.location_type, p_address: draft.address,
  });
  if (error) throw new Error(error.message);
  return data as Location;
}

/** Locations belonging to the caller's company, including ones not yet linked. */
export async function listLocations(client: DbClient): Promise<Location[]> {
  const { data, error } = await client.from("locations")
    .select("location_id, name, location_type, address").order("name");
  if (error) throw new Error(error.message);
  return data as Location[];
}
