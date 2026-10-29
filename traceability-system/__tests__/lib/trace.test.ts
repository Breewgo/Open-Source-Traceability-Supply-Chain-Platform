import { fetchTrace, formatTraceTime, loadTrace, type Trace } from "@/lib/trace";

const ID = "00000000-0000-0000-0000-0000000b1001";
function rpcClient(result: { data: unknown; error: unknown }) {
  const calls: unknown[] = [];
  return {
    calls,
    rpc: (fn: string, args: unknown) => {
      calls.push([fn, args]);
      return Promise.resolve(result);
    },
  } as unknown as { calls: unknown[]; rpc: never };
}
const trace = { id: ID, item_type: "Bin" } as Trace;

describe("fetchTrace", () => {
  it("calls trace_item with the item id", async () => {
    const client = rpcClient({ data: trace, error: null });
    expect(await fetchTrace(client, ID.toUpperCase())).toEqual(trace);
    expect(client.calls).toEqual([["trace_item", { p_item_id: ID }]]);
  });

  it("returns null for an unknown item", async () => {
    expect(await fetchTrace(rpcClient({ data: null, error: null }), ID)).toBeNull();
  });

  it("returns null without calling the database for a malformed id", async () => {
    const client = rpcClient({ data: {}, error: null });
    expect(await fetchTrace(client, "not-an-id")).toBeNull();
    expect(await fetchTrace(client, `https://x.example/trace/${ID}`)).toBeNull();
    expect(client.calls).toEqual([]);
  });

  it("throws on a database error", async () => {
    await expect(fetchTrace(rpcClient({ data: null, error: { message: "boom" } }), ID)).rejects.toThrow("boom");
  });
});

describe("loadTrace", () => {
  it("passes the trace to the page", async () => {
    expect(await loadTrace(ID, rpcClient({ data: trace, error: null }))).toEqual({ trace });
  });

  it("is a 404 for an unknown or malformed item", async () => {
    expect(await loadTrace(ID, rpcClient({ data: null, error: null }))).toEqual({ notFound: true });
    expect(await loadTrace("nope", rpcClient({ data: trace, error: null }))).toEqual({ notFound: true });
  });

  it("shows a friendly error when the database fails", async () => {
    const result = await loadTrace(ID, rpcClient({ data: null, error: { message: "timeout" } }));
    expect(result).toEqual({ error: expect.stringMatching(/couldn't load/) });
  });

  it("explains when Supabase isn't configured", async () => {
    expect(await loadTrace(ID, null)).toEqual({ error: expect.stringMatching(/isn't connected/) });
  });
});

it("formats times in Pacific time so server and browser agree", () => {
  expect(formatTraceTime("2026-10-22T20:00:00Z")).toBe("Oct 22, 2026, 1:00 PM PT");
});
