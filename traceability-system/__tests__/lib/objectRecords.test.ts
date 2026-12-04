import { fetchObjectRecordDetails, fetchObjectRecords, objectRecordsCsv, shortObjectId } from "@/lib/objectRecords";

const id = (number: number) => `00000000-0000-0000-0000-${String(number).padStart(12, "0")}`;
const record = (number: number) => ({
  id: id(number), created_at: `2026-11-06T18:${String(number).padStart(2, "0")}:00+00:00`,
});
type Reply = { data: unknown; error: { message: string } | null };

function fakeClient(replies: (Reply | (() => Promise<Reply>))[]) {
  const queries: Record<string, jest.Mock>[] = [];
  const from = jest.fn(() => {
    const response = replies[queries.length];
    const query: Record<string, jest.Mock> = {};
    for (const method of ["select", "eq", "order", "limit", "gt", "abortSignal"]) {
      query[method] = jest.fn(() => query);
    }
    query.then = jest.fn((resolve, reject) =>
      (typeof response === "function" ? response() : Promise.resolve(response)).then(resolve, reject));
    queries.push(query);
    return query;
  });
  return { client: { from } as never, from, queries };
}

it("reads every page with stable cursor ordering and the selected type filter", async () => {
  const { client, from, queries } = fakeClient([
    { data: [record(1), record(2)], error: null },
    { data: [record(3)], error: null },
    { data: [], error: null },
  ]);
  const controller = new AbortController();
  expect(await fetchObjectRecords(client, "bin-type", controller.signal)).toStrictEqual([
    record(1), record(2), record(3),
  ]);
  expect(from.mock.calls).toEqual([["items"], ["items"], ["items"]]);
  for (const query of queries) {
    expect(query.select).toHaveBeenCalledWith("id, created_at");
    expect(query.eq).toHaveBeenCalledWith("item_type_id", "bin-type");
    expect(query.order).toHaveBeenCalledWith("id", { ascending: true });
    expect(query.limit).toHaveBeenCalledWith(500);
    expect(query.abortSignal).toHaveBeenCalledWith(controller.signal);
  }
  expect(queries[0].gt).not.toHaveBeenCalled();
  expect(queries[1].gt).toHaveBeenCalledWith("id", id(2));
  expect(queries[2].gt).toHaveBeenCalledWith("id", id(3));
});

it("returns an empty company-scoped result without inventing records", async () => {
  const { client, from } = fakeClient([{ data: [], error: null }]);
  expect(await fetchObjectRecords(client, "empty-type")).toEqual([]);
  expect(from).toHaveBeenCalledTimes(1);
});

it("loads the configured values alongside each record for the Object Records table", async () => {
  const row = { ...record(1), data: { bin_name: "North Orchard", weight: 0 } };
  const { client, queries } = fakeClient([{ data: [row], error: null }, { data: [], error: null }]);
  await expect(fetchObjectRecordDetails(client, "bin-type")).resolves.toEqual([row]);
  expect(queries[0].select).toHaveBeenCalledWith("id, created_at, data");
});

it("reports a malformed registration field payload", async () => {
  const { client } = fakeClient([{ data: [{ ...record(1), data: [] }], error: null }]);
  await expect(fetchObjectRecordDetails(client, "bin-type")).rejects.toThrow("invalid object fields");
});

it("rejects a missing type before making any request", async () => {
  const { client, from } = fakeClient([]);
  await expect(fetchObjectRecords(client, "")).rejects.toThrow("Choose an object");
  expect(from).not.toHaveBeenCalled();
});

it("propagates a later-page error instead of returning an incomplete export", async () => {
  const { client, from } = fakeClient([
    { data: [record(1)], error: null },
    { data: null, error: { message: "JWT expired" } },
  ]);
  await expect(fetchObjectRecords(client, "bin-type")).rejects.toThrow("JWT expired");
  expect(from).toHaveBeenCalledTimes(2);
});

it("preserves transport exceptions", async () => {
  const failure = new Error("Connection reset");
  const { client } = fakeClient([() => Promise.reject(failure)]);
  await expect(fetchObjectRecords(client, "bin-type")).rejects.toBe(failure);
});

it.each([null, {}, "wrong payload"])("rejects a malformed response: %p", async (data) => {
  const { client } = fakeClient([{ data, error: null }]);
  await expect(fetchObjectRecords(client, "bin-type")).rejects.toThrow("invalid object records");
});

it.each([
  { data: [record(2), record(1)] },
  { data: [record(1), record(1)] },
  { data: [{ id: 42 }] },
  { data: [null] },
])("rejects invalid ordering or IDs instead of looping: %p", async ({ data }) => {
  const { client, from } = fakeClient([{ data, error: null }]);
  await expect(fetchObjectRecords(client, "bin-type")).rejects.toThrow("out of order");
  expect(from).toHaveBeenCalledTimes(1);
});

it("rejects a repeated cursor from the next page", async () => {
  const { client, from } = fakeClient([
    { data: [record(1)], error: null }, { data: [record(1)], error: null },
  ]);
  await expect(fetchObjectRecords(client, "bin-type")).rejects.toThrow("out of order");
  expect(from).toHaveBeenCalledTimes(2);
});

it("cancels before the first query", async () => {
  const controller = new AbortController();
  const reason = new Error("User switched category");
  controller.abort(reason);
  const { client, from } = fakeClient([]);
  await expect(fetchObjectRecords(client, "bin-type", controller.signal)).rejects.toBe(reason);
  expect(from).not.toHaveBeenCalled();
});

it("stops pagination when its owner cancels a completed page", async () => {
  const controller = new AbortController();
  const reason = new Error("Screen closed");
  const { client, from } = fakeClient([async () => {
    controller.abort(reason);
    return { data: [record(1)], error: null };
  }]);
  await expect(fetchObjectRecords(client, "bin-type", controller.signal)).rejects.toBe(reason);
  expect(from).toHaveBeenCalledTimes(1);
});

it("exports the exact records and existing identifiers with a UTF-8 header", () => {
  expect(shortObjectId({ id: id(12) })).toBe("00000012");
  expect(objectRecordsCsv("Bin", [{ id: id(12) }])).toBe(
    `\uFEFF"Bin ID","UUID"\r\n"00000012","${id(12)}"`,
  );
  expect(objectRecordsCsv("Bin", [])).toBe('\uFEFF"Bin ID","UUID"');
});

it("quotes names containing commas, quotes and newlines", () => {
  expect(objectRecordsCsv('Bin, "cold"\nstore', [])).toBe(
    '\uFEFF"Bin, ""cold""\nstore ID","UUID"',
  );
});

it.each(["=SUM(1,2)", "+formula", "-formula", "@formula", " \t=formula"])(
  "keeps a name from being evaluated as a spreadsheet formula: %s", (name) => {
    expect(objectRecordsCsv(name, [])).toBe(
      `\uFEFF"'${name.replaceAll('"', '""')} ID","UUID"`,
    );
  },
);
