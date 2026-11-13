import { RECENT_SCANS_SELECT, fetchRecentScans, subscribeToScans } from "@/lib/recentScans";
import { fakeScansClient, scanRow } from "../helpers/fakeScansClient";

describe("fetchRecentScans", () => {
  it("asks for the newest scans with scanner and item type", async () => {
    const client = fakeScansClient({ rows: [scanRow("s1")] });
    const scans = await fetchRecentScans(client, 20);

    expect(client.fake.queries[0]).toEqual({
      table: "scans",
      select: RECENT_SCANS_SELECT,
      order: ["received_at", { ascending: false }],
      limit: 20,
    });
    expect(scans).toEqual([
      {
        id: "s1",
        itemId: "00000000-0000-0000-0000-0000000b1001",
        itemType: "Bin",
        scannedBy: "Demo Employee",
        scannedAt: "2026-10-22T20:00:00Z",
        receivedAt: "2026-10-22T20:00:05Z",
      },
    ]);
  });

  it("can narrow to one person's scans", async () => {
    const client = fakeScansClient({ rows: [] });
    await fetchRecentScans(client, 10, "u1");
    expect(client.fake.queries[0]).toMatchObject({ eq: ["scanned_by", "u1"], limit: 10 });
    await fetchRecentScans(client);
    expect(client.fake.queries[1].eq).toBeUndefined();
  });

  it("copes with missing embeds", async () => {
    const client = fakeScansClient({ rows: [scanRow("s1", { scanner: null, item: null })] });
    const [scan] = await fetchRecentScans(client);
    expect(scan).toMatchObject({ itemType: "Item", scannedBy: "Unknown" });
  });

  it("throws the Supabase error message", async () => {
    const client = fakeScansClient({ error: { message: "permission denied" } });
    await expect(fetchRecentScans(client)).rejects.toThrow("permission denied");
  });
});

describe("subscribeToScans", () => {
  it("listens for inserts on public.scans and can unsubscribe", () => {
    const client = fakeScansClient();
    const onChange = jest.fn();
    const onStatus = jest.fn();
    const unsubscribe = subscribeToScans(client, onChange, onStatus);

    expect(client.fake.channels[0].listeners[0].filter).toEqual({ event: "INSERT", schema: "public", table: "scans" });
    expect(onStatus).toHaveBeenCalledWith("SUBSCRIBED");
    client.fake.emitInsert({ id: "s2" });
    expect(onChange).toHaveBeenCalledTimes(1);

    unsubscribe();
    client.fake.emitInsert({ id: "s3" });
    expect(onChange).toHaveBeenCalledTimes(1);
  });
});

it("uses a fresh channel name each time, so a channel still leaving is never reused", () => {
  const client = fakeScansClient();
  subscribeToScans(client, () => {});
  subscribeToScans(client, () => {});
  const [a, b] = client.fake.channels.map((c) => c.name);
  expect(a).toMatch(/^admin-recent-scans-/);
  expect(a).not.toBe(b);
});
