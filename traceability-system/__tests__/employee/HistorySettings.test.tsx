/**
 * @jest-environment jsdom
 */
import { fireEvent, render, screen } from "@testing-library/react";
import HistoryView from "@/app/employee/HistoryView";
import SettingsView from "@/app/employee/SettingsView";
import { newScan } from "@/lib/scanQueue";

const profile = { id: "u", company_id: "c", full_name: "Demo Employee", role: "employee" as const };

describe("History", () => {
  it("lists scans still on the device, with the last error", () => {
    const scan = { ...newScan({ itemId: "00000000-0000-0000-0000-0000000b1001", userId: "u", companyId: "c" }), last_error: "Failed to fetch" };
    render(<HistoryView pending={[scan]} online={false} />);
    expect(screen.getByText("Bin 0b1001")).toBeTruthy();
    expect(screen.getByText(/last try failed: Failed to fetch/)).toBeTruthy();
    expect(screen.getByText(/You're offline/)).toBeTruthy();
  });

  it("says when everything has synced", () => {
    render(<HistoryView pending={[]} online />);
    expect(screen.getByText(/All your scans have reached the server/)).toBeTruthy();
  });
});

describe("Settings", () => {
  const base = { profile, online: true, pendingCount: 0, syncing: false, lastError: null, onSyncNow: jest.fn(), onSignOut: jest.fn() };

  it("shows who is signed in and logs out", () => {
    const onSignOut = jest.fn();
    render(<SettingsView {...base} onSignOut={onSignOut} />);
    expect(screen.getByText("Demo Employee")).toBeTruthy();
    expect(screen.getByText("employee")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Log out" }));
    expect(onSignOut).toHaveBeenCalled();
  });

  it("offers Sync now when scans are waiting, and shows the last problem", () => {
    const onSyncNow = jest.fn();
    render(<SettingsView {...base} pendingCount={2} lastError="Failed to fetch" onSyncNow={onSyncNow} />);
    expect(screen.getByRole("alert").textContent).toMatch(/Failed to fetch/);
    fireEvent.click(screen.getByRole("button", { name: "Sync now" }));
    expect(onSyncNow).toHaveBeenCalled();
  });

  it("disables Sync now while offline", () => {
    render(<SettingsView {...base} online={false} pendingCount={1} />);
    expect((screen.getByRole("button", { name: "Sync now" }) as HTMLButtonElement).disabled).toBe(true);
  });
});
