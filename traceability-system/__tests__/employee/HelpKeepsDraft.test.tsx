/** @jest-environment jsdom */
import "../helpers/jsdomGlobals";
import "fake-indexeddb/auto";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import EmployeePage from "@/app/employee/page";
import { clearTraces } from "../../lib/database.js";
import { CHILD_ID } from "../helpers/traceFixtures";
import { fakeLinkScannerClient, SCAN_TRUCK, truckTrace } from "../helpers/fakeLinkScannerClient";
import { scope } from "../helpers/traceScanFixtures";

// The whole field app with the real scanner: opening Help unmounts the QR screen, so the
// batch in progress must come back from its saved draft, on the trace type it was using.

let mockCode = "";
let mockClient: unknown;
jest.mock("next/dynamic", () => () => function FakeScanner({ onScan }: { onScan: (value: string) => void }) {
  return <button onClick={() => onScan(mockCode)}>fake camera</button>;
});
jest.mock("next/navigation", () => ({ useRouter: () => ({ replace: jest.fn(), push: jest.fn() }) }));
jest.mock("@/components/RequireRole", () => ({
  __esModule: true,
  default: ({ children }: { children: (ctx: unknown) => React.ReactNode }) =>
    children({ session: { user: { id: "user-1" } }, profile: { id: "user-1", company_id: "company-1", full_name: "Demo Employee", role: "employee" } }),
}));
jest.mock("@/lib/session", () => ({ signOut: jest.fn() }));
jest.mock("@/lib/supabase", () => ({
  get supabase() {
    return mockClient;
  },
}));
jest.mock("@/lib/useScanSync", () => ({
  useOnline: () => true,
  useScanSync: () => ({ pending: [], syncing: false, lastResult: null, syncNow: jest.fn() }),
}));
jest.mock("@/lib/useLinkSync", () => ({ useLinkSync: () => ({ pending: [], syncing: false, lastError: null, syncNow: jest.fn() }) }));
jest.mock("@/app/employee/HelpView", () => ({
  __esModule: true,
  default: ({ onBack }: { onBack: () => void }) => (
    <section>
      <h1>Help screen</h1>
      <button onClick={onBack}>Back</button>
    </section>
  ),
}));

beforeEach(async () => {
  await clearTraces();
  localStorage.clear();
  mockClient = fakeLinkScannerClient();
  expect(scope).toEqual({ userId: "user-1", companyId: "company-1" }); // the draft belongs to this signed-in person
});

async function scan(code: string) {
  mockCode = code;
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "fake camera" })));
  await waitFor(() => expect(screen.queryByText(/Checking \d+ QR code/)).toBeNull());
}

it("keeps the batch in progress, and its trace type, when you open Help and come back", async () => {
  render(<EmployeePage />);
  const typePicker = await screen.findByRole("combobox", { name: "Trace type" });
  await waitFor(() => expect((screen.getByRole("button", { name: "Scan Field" }) as HTMLButtonElement).disabled).toBe(false));

  // Switch to the second trace type (not the default first one) and start a batch.
  await act(async () => fireEvent.change(typePicker, { target: { value: truckTrace.id } }));
  await waitFor(() => expect(screen.getByText("Expecting Truck scan")).toBeTruthy());
  await scan(SCAN_TRUCK);
  await scan(CHILD_ID);
  const rowsBefore = within(screen.getByRole("table")).getAllByRole("row").map((r) => r.textContent);
  expect(rowsBefore).toHaveLength(3); // header, the truck, one bin

  fireEvent.click(screen.getByRole("button", { name: "Help" }));
  expect(screen.getByRole("heading", { name: "Help screen" })).toBeTruthy();
  expect(screen.queryByRole("combobox", { name: "Trace type" })).toBeNull(); // the scanner really went away

  fireEvent.click(screen.getByRole("button", { name: "Back" }));
  await waitFor(() => expect((screen.getByRole("combobox", { name: "Trace type" }) as HTMLSelectElement).value).toBe(truckTrace.id));
  await waitFor(() => expect(within(screen.getByRole("table")).getAllByRole("row").map((r) => r.textContent)).toEqual(rowsBefore));
  expect(screen.getByRole("region", { name: "Batch summary" }).textContent).toMatch(/1 Bin/);
});
