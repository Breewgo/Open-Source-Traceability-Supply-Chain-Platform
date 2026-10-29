/**
 * @jest-environment jsdom
 */
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import EmployeePage from "@/app/employee/page";

const replace = jest.fn();
jest.mock("next/navigation", () => ({ useRouter: () => ({ replace, push: jest.fn() }) }));
jest.mock("next/dynamic", () => () => function FakeScanner() {
  return <p>camera</p>;
});

// Signed in as an employee (RequireRole's own redirects are tested separately).
jest.mock("@/components/RequireRole", () => ({
  __esModule: true,
  default: ({ children }: { children: (ctx: unknown) => React.ReactNode }) =>
    children({ session: { user: { id: "user-1" } }, profile: { id: "user-1", company_id: "co-1", full_name: "Demo Employee", role: "employee" } }),
}));

const signOut = jest.fn(() => Promise.resolve());
jest.mock("@/lib/session", () => ({ signOut: () => signOut() }));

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
