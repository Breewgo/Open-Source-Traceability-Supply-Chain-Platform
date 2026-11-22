import { POST } from "@/app/api/reports/route";
import * as reports from "@/lib/reports";
import * as supabase from "@/lib/supabase";

jest.mock("@/lib/supabase", () => ({ createPublicClient: jest.fn() }));
jest.mock("@/lib/reports", () => ({ ...jest.requireActual("@/lib/reports"), submitCustomerReport: jest.fn() }));
const createPublicClient = jest.mocked(supabase.createPublicClient);
const submit = jest.mocked(reports.submitCustomerReport);

const BIN = "00000000-0000-0000-0000-0000000b1001";
const post = (body: unknown) =>
  POST(new Request("https://a.example/api/reports", { method: "POST", body: typeof body === "string" ? body : JSON.stringify(body) }));

beforeEach(() => {
  jest.resetAllMocks();
  createPublicClient.mockReturnValue({} as never);
});

it("saves a report through the public client", async () => {
  submit.mockResolvedValue("r1");
  const res = await post({ itemId: BIN.toUpperCase(), category: "quality", message: "Sour", contact: "pat@example.com" });
  expect(res.status).toBe(201);
  expect(await res.json()).toEqual({ message: "Thanks, we got your report." });
  expect(submit).toHaveBeenCalledWith({}, { itemId: BIN, category: "quality", message: "Sour", contact: "pat@example.com" });
});

it("quietly drops reports from bots that fill the hidden field", async () => {
  const res = await post({ itemId: BIN, category: "quality", message: "Buy now", leave_blank: "spam.example" });
  expect(res.status).toBe(201);
  expect(submit).not.toHaveBeenCalled();
});

it("refuses a missing or malformed product, and bad JSON", async () => {
  expect((await post({ itemId: "not-an-id", category: "quality", message: "x" })).status).toBe(404);
  expect((await post("{oops")).status).toBe(404);
  expect(submit).not.toHaveBeenCalled();
});

it("refuses an oversized body before reading it", async () => {
  const res = await POST(
    new Request("https://a.example/api/reports", { method: "POST", headers: { "content-length": "9000" }, body: "x".repeat(9000) }),
  );
  expect(res.status).toBe(413);
  expect(submit).not.toHaveBeenCalled();
});

it("passes on the reason and status when a report is refused", async () => {
  submit.mockRejectedValue(new reports.ReportError("This product has had a lot of reports in the last hour.", 429));
  const res = await post({ itemId: BIN, category: "quality", message: "x" });
  expect(res.status).toBe(429);
  expect((await res.json()).message).toMatch(/a lot of reports/);
  submit.mockRejectedValue(new Error("weird"));
  expect((await post({ itemId: BIN, category: "quality", message: "x" })).status).toBe(500);
});

it("says so when the site isn't connected to a database", async () => {
  createPublicClient.mockReturnValue(null);
  expect((await post({ itemId: BIN, category: "quality", message: "x" })).status).toBe(503);
});

it("never shows the public an unexpected error's own message", async () => {
  submit.mockRejectedValue(new Error("connect ECONNREFUSED 10.0.0.5:5432"));
  const res = await post({ itemId: BIN, category: "quality", message: "Sour" });
  expect(res.status).toBe(500);
  expect(await res.json()).toEqual({ message: "We couldn't send your report. Please try again." });
});

it("measures the size limit in bytes, not characters", async () => {
  const res = await POST(new Request("https://a.example/api/reports", { method: "POST", body: JSON.stringify({ itemId: BIN, message: "é".repeat(5000) }) }));
  expect(res.status).toBe(413); // 5,000 characters but 10,000 bytes
  expect(submit).not.toHaveBeenCalled();
});
