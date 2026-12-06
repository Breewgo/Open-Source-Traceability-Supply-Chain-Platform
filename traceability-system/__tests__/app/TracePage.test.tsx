import { isValidElement, type ReactElement, type ReactNode } from "react";
import TracePage from "@/app/trace/[itemId]/page";
import TraceView from "@/components/TraceView";
import { notFound } from "next/navigation";
import { loadTrace, type Trace } from "@/lib/trace";
import { getRouteTraceStops, getTraceMapStops } from "@/lib/traceMap";

jest.mock("next/navigation", () => ({
  notFound: jest.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  }),
}));

jest.mock("@/lib/trace", () => ({ loadTrace: jest.fn() }));
jest.mock("@/lib/traceMap", () => ({
  getTraceMapStops: jest.fn(),
  getRouteTraceStops: jest.fn(),
}));

const ID = "00000000-0000-0000-0000-0000000b1001";
const trace = {
  id: ID,
  item_type: "Bin",
  company: "Example Farm",
  created_at: "2026-10-01T16:00:00Z",
  details: [],
  scans: [],
} satisfies Trace;

async function runItemTrace(itemId = ID): Promise<ReactNode> {
  const page = TracePage({
    params: Promise.resolve({ itemId }),
    searchParams: Promise.resolve({}),
  });
  const itemTrace = page.props.children as ReactElement;
  const renderItem = itemTrace.type as (props: {
    params: Promise<{ itemId: string }>;
  }) => Promise<ReactNode>;
  return renderItem({ params: Promise.resolve({ itemId }) });
}

beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(getRouteTraceStops).mockResolvedValue({ stops: [], finalizedAt: null });
});

it("loads the public trace before locations and passes both to the consumer view", async () => {
  const mapStops = [{ id: "farm", label: "Farm", latitude: 38.5, longitude: -121.5 }];
  jest.mocked(loadTrace).mockResolvedValue({ trace });
  jest.mocked(getTraceMapStops).mockResolvedValue({
    stops: mapStops,
  });

  const result = await runItemTrace();

  expect(loadTrace).toHaveBeenCalledWith(ID);
  expect(getTraceMapStops).toHaveBeenCalledWith(ID);
  expect(isValidElement(result)).toBe(true);
  expect((result as ReactElement).type).toBe(TraceView);
  expect((result as ReactElement<{ trace: Trace; mapStops: typeof mapStops }>).props).toEqual({
    trace,
    mapStops,
    mapError: undefined,
    routeFinalizedAt: null,
  });
});

it("passes recorded stops through even when they have no coordinates", async () => {
  const mapStops = [{ id: "farm", label: "Farm", latitude: null, longitude: null, recordedAt: "2026-10-01T16:00:00Z" }];
  jest.mocked(loadTrace).mockResolvedValue({ trace });
  jest.mocked(getTraceMapStops).mockResolvedValue({
    stops: mapStops,
  });

  const result = await runItemTrace();

  expect(isValidElement(result)).toBe(true);
  expect((result as ReactElement<{ mapStops: typeof mapStops; mapError: string }>).props).toEqual({
    trace,
    mapStops,
    mapError: undefined,
    routeFinalizedAt: null,
  });
});

it("does not query map locations when the item does not exist", async () => {
  jest.mocked(loadTrace).mockResolvedValue({ notFound: true });

  await expect(runItemTrace()).rejects.toThrow("NEXT_NOT_FOUND");

  expect(notFound).toHaveBeenCalled();
  expect(getTraceMapStops).not.toHaveBeenCalled();
});

it("shows a trace lookup error without requesting locations", async () => {
  jest.mocked(loadTrace).mockResolvedValue({ error: "Database unavailable." });

  const result = await runItemTrace();

  expect(isValidElement(result)).toBe(true);
  const message = result as ReactElement<{ text: string }>;
  expect(message.props.text).toBe("Database unavailable.");
  expect(getTraceMapStops).not.toHaveBeenCalled();
});

it("loads finalized shipment stops for Route consumer pages", async () => {
  const routeTrace = { ...trace, item_type: "Route" };
  const routeDetails = {
    stops: [{
      id: "stop-1",
      label: "UC Merced",
      latitude: 37.36,
      longitude: -120.42,
      recordedAt: "2026-10-01T16:00:00Z",
      scans: [{ id: "scan-1", label: "Orchard bin", scannedAt: "2026-10-01T16:05:00Z" }],
    }],
    finalizedAt: "2026-10-01T17:00:00Z",
  };
  jest.mocked(loadTrace).mockResolvedValue({ trace: routeTrace });
  jest.mocked(getRouteTraceStops).mockResolvedValue(routeDetails);

  const result = await runItemTrace();

  expect(getRouteTraceStops).toHaveBeenCalledWith(ID);
  expect(getTraceMapStops).not.toHaveBeenCalled();
  expect((result as ReactElement).type).toBe(TraceView);
  expect((result as ReactElement<{
    trace: Trace;
    mapStops: typeof routeDetails.stops;
    routeFinalizedAt: string | null;
  }>).props).toMatchObject({
    trace: routeTrace,
    mapStops: routeDetails.stops,
    routeFinalizedAt: routeDetails.finalizedAt,
  });
});
