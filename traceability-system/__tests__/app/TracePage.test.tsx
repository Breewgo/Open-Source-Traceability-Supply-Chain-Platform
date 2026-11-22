import { isValidElement, type ReactElement, type ReactNode } from "react";
import TracePage from "@/app/trace/[itemId]/page";
import TraceView from "@/components/TraceView";
import { notFound } from "next/navigation";
import { loadTrace, type Trace } from "@/lib/trace";
import { getTraceMapStops } from "@/lib/traceMap";

jest.mock("next/navigation", () => ({
  notFound: jest.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  }),
}));

jest.mock("@/lib/trace", () => ({ loadTrace: jest.fn() }));
jest.mock("@/lib/traceMap", () => ({ getTraceMapStops: jest.fn() }));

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
});

it("loads the public trace before locations and passes both to the consumer view", async () => {
  const mapStops = [{ id: "farm", label: "Farm", latitude: 38.5, longitude: -121.5 }];
  jest.mocked(loadTrace).mockResolvedValue({ trace });
  jest.mocked(getTraceMapStops).mockResolvedValue({
    stops: mapStops,
    unresolvedAddressCount: 0,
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
  });
});

it("shows available locations and warns when some truck addresses cannot be geocoded", async () => {
  const mapStops = [{ id: "farm", label: "Farm", latitude: 38.5, longitude: -121.5 }];
  jest.mocked(loadTrace).mockResolvedValue({ trace });
  jest.mocked(getTraceMapStops).mockResolvedValue({
    stops: mapStops,
    unresolvedAddressCount: 2,
  });

  const result = await runItemTrace();

  expect(isValidElement(result)).toBe(true);
  expect((result as ReactElement<{ mapStops: typeof mapStops; mapError: string }>).props).toEqual({
    trace,
    mapStops,
    mapError: "2 truck addresses could not be located. Other recorded locations are shown.",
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
