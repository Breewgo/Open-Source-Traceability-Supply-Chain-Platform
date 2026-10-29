import { getTraceMapStops } from "@/lib/traceMap";

it("returns no locations until the trace-map data source is configured", async () => {
  await expect(getTraceMapStops("00000000-0000-0000-0000-0000000b1001")).resolves.toEqual([]);
});
