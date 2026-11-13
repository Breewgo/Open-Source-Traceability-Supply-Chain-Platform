/**
 * @jest-environment jsdom
 */
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import EmployeePage from "@/app/employee/page";

const replace = jest.fn();
const push = jest.fn();
jest.mock("next/navigation", () => ({ useRouter: () => ({ replace, push }) }));
jest.mock("next/dynamic", () => () => function FakeScanner() {
  return <p>camera</p>;
});

// Signed in as an employee unless a test says admin (RequireRole's own redirects are tested separately).
let mockRole = "employee";
jest.mock("@/components/RequireRole", () => ({
  __esModule: true,
  default: ({ children }: { children: (ctx: unknown) => React.ReactNode }) =>
    children({ session: { user: { id: "user-1" } }, profile: { id: "user-1", company_id: "co-1", full_name: "Demo Employee", role: mockRole } }),
}));
afterEach(() => {
  mockRole = "employee";
  mockSupabase = {};
});

const signOut = jest.fn(() => Promise.resolve());
jest.mock("@/lib/session", () => ({ signOut: () => signOut() }));
let mockSupabase: unknown = {};
jest.mock("@/lib/supabase", () => ({
  get supabase() {
    return mockSupabase;
  },
}));
jest.mock("@/app/employee/HelpView", () => ({
  __esModule: true,
  default: ({ onBack }: { onBack: () => void }) => (
    <section>
      <h1>Help screen</h1>
      <button onClick={onBack}>Back</button>
    </section>
  ),
}));

// Keep the sync loop out of this test; it has its own tests.
jest.mock("@/lib/useScanSync", () => ({
  useScanSync: () => ({ pending: [], syncing: false, lastResult: null, refresh: jest.fn(), syncNow: jest.fn() }),
  useOnline: () => true,
}));

it("opens on the scanner with the user's initials", () => {
  render(<EmployeePage />);
  expect(screen.getByRole("heading", { name: "QR scanning" })).toBeTruthy();
  expect(screen.getByRole("button", { name: "Open account settings" }).textContent).toBe("DE");
});

it("switches tabs and logs out from Settings", async () => {
  render(<EmployeePage />);
  fireEvent.click(screen.getByRole("button", { name: "History" }));
  expect(screen.getByRole("heading", { name: "Waiting to sync" })).toBeTruthy();

  fireEvent.click(screen.getByRole("button", { name: "Settings" }));
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Log out" })));
  expect(signOut).toHaveBeenCalled();
  await waitFor(() => expect(replace).toHaveBeenCalledWith("/login"));
});

it("gives admins a way back to Management (employees don't see it)", () => {
  const { unmount } = render(<EmployeePage />);
  expect(screen.queryByRole("button", { name: "Management" })).toBeNull();
  unmount();
  mockRole = "admin";
  render(<EmployeePage />);
  fireEvent.click(screen.getByRole("button", { name: "Management" }));
  expect(push).toHaveBeenCalledWith("/admin");
});

it("opens Help from the header and goes back to where you were", () => {
  render(<EmployeePage />);
  fireEvent.click(screen.getByRole("button", { name: "History" }));
  const help = screen.getByRole("button", { name: "Help" });
  expect(help.getAttribute("aria-pressed")).toBe("false");
  fireEvent.click(help);
  expect(screen.getByRole("heading", { name: "Help screen" })).toBeTruthy();
  expect(screen.getByRole("button", { name: "Help" }).getAttribute("aria-pressed")).toBe("true");
  fireEvent.click(screen.getByRole("button", { name: "Help" })); // pressing it again stays on Help
  fireEvent.click(screen.getByRole("button", { name: "Back" }));
  expect(screen.queryByRole("heading", { name: "Help screen" })).toBeNull();
  expect(screen.getByRole("button", { name: "History" }).getAttribute("aria-current")).toBe("page");
});

it("says Help is unavailable without a backend, and still lets you go back", () => {
  mockSupabase = null;
  render(<EmployeePage />);
  fireEvent.click(screen.getByRole("button", { name: "Help" }));
  expect(screen.getByText(/Help isn't available right now/)).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: /Back/ }));
  expect(screen.queryByText(/Help isn't available/)).toBeNull();
});
