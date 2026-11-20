/** @jest-environment jsdom */
import "../helpers/jsdomGlobals";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import EmployeePage from "@/app/employee/page";
import { useLinkSync } from "@/lib/useLinkSync";
import { linkQueueFor } from "@/lib/linkQueue";
import type { LinkQueue } from "@/lib/linkQueue";
import { queued } from "../helpers/traceScanFixtures";

const replace = jest.fn(), push = jest.fn();
jest.mock("next/navigation", () => ({ useRouter: () => ({ replace, push }) }));
jest.mock("@/app/employee/QRView", () => ({ __esModule: true, default: ({ onQueued }: { onQueued: () => void }) =>
  <section><h1>QR scanning</h1><button onClick={onQueued}>Queue batch</button></section> }));
let mockRole = "employee";
jest.mock("@/components/RequireRole", () => ({ __esModule: true,
  default: ({ children }: { children: (ctx: unknown) => React.ReactNode }) => children({ session: { user: { id: "user-1" } },
    profile: { id: "user-1", company_id: "co-1", full_name: "Demo Employee", role: mockRole } }),
}));
const signOut = jest.fn(() => Promise.resolve());
jest.mock("@/lib/session", () => ({ signOut: () => signOut() }));
jest.mock("@/lib/useScanSync", () => ({ useOnline: () => true }));
jest.mock("@/lib/useLinkSync", () => ({ useLinkSync: jest.fn() }));
jest.mock("@/lib/linkQueue", () => ({ linkQueueFor: jest.fn() }));
jest.mock("@/lib/supabase", () => ({ supabase: { rpc: jest.fn() } }));
const syncNow = jest.fn().mockResolvedValue(undefined);
const retry = jest.fn().mockResolvedValue(undefined);
beforeEach(() => {
  jest.clearAllMocks();
  mockRole = "employee";
  jest.mocked(linkQueueFor).mockImplementation((userId, companyId) => ({ scope: { userId, companyId }, retry }) as unknown as LinkQueue);
  jest.mocked(useLinkSync).mockReturnValue({ pending: [], syncing: false, lastError: null, syncNow });
});

it("opens on the scanner and creates a queue scoped to the authenticated user and company", async () => {
  render(<EmployeePage />);
  expect(screen.getByRole("heading", { name: "QR scanning" })).toBeTruthy();
  expect(screen.getByRole("button", { name: "Open account settings" }).textContent).toBe("DE");
  expect(linkQueueFor).toHaveBeenCalledWith("user-1", "co-1");
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Queue batch" })));
  expect(syncNow).toHaveBeenCalledTimes(1);
});

it("shares batch status across tabs, retries from History, and logs out from Settings", async () => {
  const record = queued({ status: "blocked", last_error: "Already linked to Truck A" });
  jest.mocked(useLinkSync).mockReturnValue({ pending: [record], syncing: false, lastError: record.last_error, syncNow });
  render(<EmployeePage />);
  fireEvent.click(screen.getByRole("button", { name: "History" }));
  expect(screen.getByRole("heading", { name: "Waiting to sync" })).toBeTruthy();
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Retry batch" })));
  expect(retry).toHaveBeenCalledWith(record.id);
  expect(syncNow).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole("button", { name: "Settings" }));
  expect(screen.getByText("Batches waiting to upload")).toBeTruthy();
  expect(screen.getByRole("alert").textContent).toContain("Already linked to Truck A");
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Log out" })));
  expect(signOut).toHaveBeenCalled();
  await waitFor(() => expect(replace).toHaveBeenCalledWith("/login"));
});

it("gives admins a way back to Management", () => {
  const { unmount } = render(<EmployeePage />);
  expect(screen.queryByRole("button", { name: "Management" })).toBeNull();
  unmount();
  mockRole = "admin";
  render(<EmployeePage />);
  fireEvent.click(screen.getByRole("button", { name: "Management" }));
  expect(push).toHaveBeenCalledWith("/admin");
});
