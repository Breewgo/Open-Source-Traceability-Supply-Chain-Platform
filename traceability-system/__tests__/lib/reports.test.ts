import {
  PAGE_SIZE,
  fetchMyRecentItems,
  fetchOpenCounts,
  ReportError,
  categoryLabel,
  fetchMyHelpRequests,
  fetchReports,
  setReportStatus,
  submitCustomerReport,
  submitHelpRequest,
  validateCustomerReport,
  validateHelpRequest,
} from "@/lib/reports";

const rpc = (result: { data?: unknown; error?: { message: string; code?: string } | null }) => {
  const calls: [string, unknown][] = [];
  const client = { rpc: async (fn: string, args?: unknown) => (calls.push([fn, args]), { data: result.data ?? null, error: result.error ?? null }) };
  return { client: client as never, calls };
};

it("checks customer reports before sending", () => {
  expect(validateCustomerReport({ category: "", message: " ", contact: "nope" })).toEqual({
    category: "Choose what went wrong.",
    message: "Tell us what happened.",
    contact: "That email doesn't look right.",
  });
  expect(validateCustomerReport({ category: "damaged", message: "x".repeat(1001), contact: "" })).toEqual({ message: "Keep it under 1000 characters." });
  expect(validateCustomerReport({ category: "label", message: "Wrong date", contact: " pat@example.com " })).toEqual({});
  // Nothing that would add hidden fields to a mailto link
  expect(validateCustomerReport({ category: "label", message: "x", contact: "x@y.co?bcc=z@evil.com" }).contact).toBeTruthy();
});

it("checks help requests before sending", () => {
  expect(validateHelpRequest({ category: "quality", message: "" })).toEqual({ category: "Choose what the problem is.", message: "Describe what happened." });
  expect(validateHelpRequest({ category: "wrong_scan", message: "oops" })).toEqual({});
});

it("names categories, falling back to the raw value", () => {
  expect(categoryLabel("customer", "damaged")).toBe("Damaged or spoiled");
  expect(categoryLabel("employee", "wrong_scan")).toBe("I scanned the wrong item");
  expect(categoryLabel("customer", "mystery")).toBe("mystery");
});

describe("submitCustomerReport", () => {
  const input = { itemId: "i1", category: "quality", message: "  Sour  ", contact: "" };

  it("sends trimmed values and no contact when left blank", async () => {
    const { client, calls } = rpc({ data: "r1" });
    expect(await submitCustomerReport(client, input)).toBe("r1");
    expect(calls).toEqual([["submit_customer_report", { p_item_id: "i1", p_category: "quality", p_message: "Sour", p_contact: null }]]);
  });

  it("turns database errors into the right status and a readable message", async () => {
    const cases: [string | undefined, string, number, string][] = [
      ["P0002", "That product wasn't found.", 404, "That product wasn't found."],
      ["PT429", "Too many", 429, "Too many"],
      ["22023", "Tell us what happened.", 400, "Tell us what happened."],
      [undefined, "socket hang up", 502, "We couldn't send your report. Please try again."],
    ];
    for (const [code, message, status, shown] of cases) {
      const { client } = rpc({ error: { message, code } });
      const err = await submitCustomerReport(client, input).catch((e) => e);
      expect(err).toBeInstanceOf(ReportError);
      expect([err.status, err.message]).toEqual([status, shown]);
    }
  });

  it("doesn't call the database for an invalid report", async () => {
    const { client, calls } = rpc({});
    await expect(submitCustomerReport(client, { ...input, message: "" })).rejects.toMatchObject({ status: 400, message: "Tell us what happened." });
    expect(calls).toEqual([]);
  });
});

it("sends help requests, with or without an item", async () => {
  const { client, calls } = rpc({ data: "r2" });
  await submitHelpRequest(client, { category: "wrong_scan", message: " Wrong bin ", itemId: "i1" });
  await submitHelpRequest(client, { category: "other", message: "Hi", itemId: null });
  expect(calls).toEqual([
    ["submit_help_request", { p_category: "wrong_scan", p_message: "Wrong bin", p_item_id: "i1" }],
    ["submit_help_request", { p_category: "other", p_message: "Hi", p_item_id: null }],
  ]);
  await expect(submitHelpRequest(client, { category: "", message: "Hi", itemId: null })).rejects.toThrow("Choose what the problem is.");
  await expect(submitHelpRequest(rpc({ error: { message: "boom" } }).client, { category: "other", message: "Hi", itemId: null })).rejects.toThrow(
    "Your request didn't send."
  );
  await expect(submitHelpRequest(rpc({ error: { message: "Slow down", code: "PT429" } }).client, { category: "other", message: "Hi", itemId: null })).rejects.toThrow("Slow down");
});

it("reads the admin inbox and the employee's own requests", async () => {
  const row = {
    id: "r1",
    source: "customer",
    item_id: "i1",
    item_type: "Bin",
    category: "quality",
    message: "Sour",
    contact: "pat@example.com",
    submitted_by_name: null,
    status: "new",
    created_at: "2026-11-13T10:00:00Z",
    resolved_at: null,
    resolved_by_name: null,
  };
  const filter = { source: "customer" as const, status: "new" as const, query: "  sour " };
  const page = rpc({ data: [row] });
  expect(await fetchReports(page.client, filter)).toEqual({ more: false, reports: [
    {
      id: "r1",
      source: "customer",
      itemId: "i1",
      itemType: "Bin",
      category: "quality",
      message: "Sour",
      contact: "pat@example.com",
      submittedBy: null,
      status: "new",
      createdAt: "2026-11-13T10:00:00Z",
      resolvedAt: null,
      resolvedBy: null,
    },
  ] });
  // filters go to the database, which applies them before the page limit
  expect(page.calls).toEqual([["company_reports", {
    p_source: "customer", p_status: "new", p_query: "sour", p_before_created: null, p_before_id: null, p_limit: PAGE_SIZE + 1,
  }]]);
  expect(await fetchReports(rpc({ data: null }).client, { source: "employee", status: "all", query: "" })).toEqual({ reports: [], more: false });
  await expect(fetchReports(rpc({ error: { message: "Only admins can see reports.", code: "42501" } }).client, filter)).rejects.toThrow("Only admins");

  // the next page starts after the last report shown; an extra row means there's more
  const full = rpc({ data: Array.from({ length: PAGE_SIZE + 1 }, (_, n) => ({ ...row, id: `r${n}` })) });
  const next = await fetchReports(full.client, { source: "customer", status: "all", query: "" }, { id: "r0", createdAt: "2026-11-13T10:00:00Z" } as never);
  expect(next.reports).toHaveLength(PAGE_SIZE);
  expect(next.more).toBe(true);
  expect(full.calls[0][1]).toMatchObject({ p_status: null, p_query: null, p_before_created: "2026-11-13T10:00:00Z", p_before_id: "r0" });

  expect(await fetchOpenCounts(rpc({ data: [{ customer: "3", employee: 1 }] }).client)).toEqual({ customer: 3, employee: 1 });
  expect(await fetchOpenCounts(rpc({ data: [] }).client)).toEqual({ customer: 0, employee: 0 });
  await expect(fetchOpenCounts(rpc({ error: { message: "x" } }).client)).rejects.toThrow("Couldn't load reports.");

  const mine = { id: "r2", category: "other", message: "Hi", status: "resolved", created_at: "a", resolved_at: "b" };
  expect(await fetchMyHelpRequests(rpc({ data: [mine] }).client)).toEqual([
    { id: "r2", category: "other", message: "Hi", status: "resolved", createdAt: "a", resolvedAt: "b" },
  ]);
  await expect(fetchMyHelpRequests(rpc({ error: { message: "x" } }).client)).rejects.toThrow("Couldn't load your requests.");
});

it("changes a report's status", async () => {
  const { client, calls } = rpc({ data: true });
  await setReportStatus(client, "r1", "resolved");
  expect(calls).toEqual([["set_report_status", { p_id: "r1", p_status: "resolved" }]]);
  await expect(setReportStatus(rpc({ data: false }).client, "r1", "new")).rejects.toThrow("doesn't exist anymore");
  await expect(setReportStatus(rpc({ error: { message: "x" } }).client, "r1", "new")).rejects.toThrow("Couldn't update the report.");
});

it("asks the database for your own recent items", async () => {
  const recent = rpc({ data: [{ item_id: "t1", item_type: "Truck", linked_at: "2026-11-13T20:00:00Z" }] });
  expect(await fetchMyRecentItems(recent.client)).toEqual([{ itemId: "t1", itemType: "Truck", at: "2026-11-13T20:00:00Z" }]);
  expect(recent.calls).toEqual([["my_recent_items", { p_limit: 10 }]]); // the server limits it and knows who's asking
  expect(await fetchMyRecentItems(rpc({ data: null }).client, 5)).toEqual([]);
  await expect(fetchMyRecentItems(rpc({ error: { message: "x" } }).client)).rejects.toThrow("Couldn't load your recent items.");
});
