import type { SupabaseClient } from "@supabase/supabase-js";
import { fetchTraceEvents } from "./traceData";

// Reports: problems consumers report from a product's trace page (#16) and help
// requests employees send from the field app (#11). Both land in the admin
// dashboard's Reports section. The database functions in schema.sql
// ("Reports") do the real checks; the ones here give quick feedback first.

export const CUSTOMER_CATEGORIES = [
  { value: "quality", label: "Taste or quality" },
  { value: "damaged", label: "Damaged or spoiled" },
  { value: "label", label: "Wrong or missing label" },
  { value: "other", label: "Something else" },
] as const;

export const EMPLOYEE_CATEGORIES = [
  { value: "wrong_scan", label: "I scanned the wrong item" },
  { value: "wrong_item", label: "An item was registered wrong" },
  { value: "app_problem", label: "The app isn't working" },
  { value: "other", label: "Something else" },
] as const;

export type CustomerCategory = (typeof CUSTOMER_CATEGORIES)[number]["value"];
export type EmployeeCategory = (typeof EMPLOYEE_CATEGORIES)[number]["value"];
export type ReportStatus = "new" | "resolved";

// Same short id the Trace Data table shows, so a report can be matched to its row.
export const shortItemId = (id: string) => id.slice(-8);
export const shortWhen = (iso: string) =>
  new Date(iso).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

export const MAX_MESSAGE = 1000;
// Plain addresses only, so nothing extra (?bcc=…) can ride along in a mailto link.
const EMAIL = /^[A-Za-z0-9._+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/;

export function categoryLabel(source: "customer" | "employee", category: string) {
  const list: readonly { value: string; label: string }[] = source === "customer" ? CUSTOMER_CATEGORIES : EMPLOYEE_CATEGORIES;
  return list.find((c) => c.value === category)?.label ?? category;
}

type Problems<K extends string> = Partial<Record<K, string>>;

export function validateCustomerReport(input: { category: string; message: string; contact: string }) {
  const errors: Problems<"category" | "message" | "contact"> = {};
  if (!CUSTOMER_CATEGORIES.some((c) => c.value === input.category)) errors.category = "Choose what went wrong.";
  const message = input.message.trim();
  if (!message) errors.message = "Tell us what happened.";
  else if (message.length > MAX_MESSAGE) errors.message = `Keep it under ${MAX_MESSAGE} characters.`;
  const contact = input.contact.trim();
  if (contact && (!EMAIL.test(contact) || contact.length > 254)) errors.contact = "That email doesn't look right.";
  return errors;
}

export function validateHelpRequest(input: { category: string; message: string }) {
  const errors: Problems<"category" | "message"> = {};
  if (!EMPLOYEE_CATEGORIES.some((c) => c.value === input.category)) errors.category = "Choose what the problem is.";
  const message = input.message.trim();
  if (!message) errors.message = "Describe what happened.";
  else if (message.length > MAX_MESSAGE) errors.message = `Keep it under ${MAX_MESSAGE} characters.`;
  return errors;
}

type RpcClient = Pick<SupabaseClient, "rpc">;
type DbError = { message: string; code?: string } | null;

// The database's own messages are written for people; anything else (network,
// unexpected errors) gets a plain retry message.
function friendly(error: DbError, fallback: string) {
  if (!error) return fallback;
  if (["P0002", "22023", "PT429", "42501"].includes(error.code ?? "")) return error.message;
  return fallback;
}

export class ReportError extends Error {
  constructor(
    message: string,
    readonly status: number
  ) {
    super(message);
  }
}

// Server side (src/app/api/reports): called with a public client, no session.
export async function submitCustomerReport(
  client: RpcClient,
  input: { itemId: string; category: string; message: string; contact: string }
): Promise<string> {
  const errors = validateCustomerReport(input);
  const first = Object.values(errors)[0];
  if (first) throw new ReportError(first, 400);
  const { data, error } = await client.rpc("submit_customer_report", {
    p_item_id: input.itemId,
    p_category: input.category,
    p_message: input.message.trim(),
    p_contact: input.contact.trim() || null,
  });
  if (error) {
    const status = error.code === "P0002" ? 404 : error.code === "PT429" ? 429 : error.code === "22023" ? 400 : 502;
    throw new ReportError(friendly(error, "We couldn't send your report. Please try again."), status);
  }
  return data as string;
}

export async function submitHelpRequest(client: RpcClient, input: { category: string; message: string; itemId: string | null }) {
  const errors = validateHelpRequest(input);
  const first = Object.values(errors)[0];
  if (first) throw new Error(first);
  const { error } = await client.rpc("submit_help_request", {
    p_category: input.category,
    p_message: input.message.trim(),
    p_item_id: input.itemId,
  });
  if (error) throw new Error(friendly(error, "Your request didn't send. Check your connection and try again."));
}

export type HelpRequest = { id: string; category: string; message: string; status: ReportStatus; createdAt: string; resolvedAt: string | null };

export async function fetchMyHelpRequests(client: RpcClient): Promise<HelpRequest[]> {
  const { data, error } = await client.rpc("my_help_requests");
  if (error) throw new Error(friendly(error, "Couldn't load your requests."));
  return ((data ?? []) as { id: string; category: string; message: string; status: ReportStatus; created_at: string; resolved_at: string | null }[]).map(
    (r) => ({ id: r.id, category: r.category, message: r.message, status: r.status, createdAt: r.created_at, resolvedAt: r.resolved_at })
  );
}

export type Report = {
  id: string;
  source: "customer" | "employee";
  itemId: string | null;
  itemType: string | null;
  category: string;
  message: string;
  contact: string | null;
  submittedBy: string | null;
  status: ReportStatus;
  createdAt: string;
  resolvedAt: string | null;
  resolvedBy: string | null;
};

type ReportRow = {
  id: string;
  source: "customer" | "employee";
  item_id: string | null;
  item_type: string | null;
  category: string;
  message: string;
  contact: string | null;
  submitted_by_name: string | null;
  status: ReportStatus;
  created_at: string;
  resolved_at: string | null;
  resolved_by_name: string | null;
};

export async function fetchReports(client: RpcClient): Promise<Report[]> {
  const { data, error } = await client.rpc("company_reports");
  if (error) throw new Error(friendly(error, "Couldn't load reports."));
  return ((data ?? []) as ReportRow[]).map((r) => ({
    id: r.id,
    source: r.source,
    itemId: r.item_id,
    itemType: r.item_type,
    category: r.category,
    message: r.message,
    contact: r.contact,
    submittedBy: r.submitted_by_name,
    status: r.status,
    createdAt: r.created_at,
    resolvedAt: r.resolved_at,
    resolvedBy: r.resolved_by_name,
  }));
}

export async function setReportStatus(client: RpcClient, id: string, status: ReportStatus) {
  const { data, error } = await client.rpc("set_report_status", { p_id: id, p_status: status });
  if (error) throw new Error(friendly(error, "Couldn't update the report. Try again."));
  if (data === false) throw new Error("That report doesn't exist anymore.");
}

export type RecentItem = { itemId: string; itemType: string; at: string };

/** Items in this person's most recent synced links (each batch's parent, then its
 * children), newest first, each item once. Used by Help's "Which item?" list. */
export async function fetchMyRecentItems(client: SupabaseClient, userId: string, limit = 10): Promise<RecentItem[]> {
  const events = await fetchTraceEvents(client); // newest first
  const seen = new Set<string>();
  const items: RecentItem[] = [];
  for (const event of events) {
    if (event.linked_by !== userId) continue;
    for (const item of [event.parent, ...event.children]) {
      if (seen.has(item.id)) continue;
      seen.add(item.id);
      items.push({ itemId: item.id, itemType: item.type_name, at: event.linked_at });
      if (items.length === limit) return items;
    }
  }
  return items;
}
