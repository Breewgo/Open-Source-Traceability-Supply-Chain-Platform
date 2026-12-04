/**
 * @jest-environment jsdom
 */
import "../helpers/jsdomGlobals";
import { cleanup, act, fireEvent, render, screen } from "@testing-library/react";
import HistoryView from "@/app/employee/HistoryView";
import SettingsView from "@/app/employee/SettingsView";
import { queued } from "../helpers/traceScanFixtures";

const profile = { id: "u", company_id: "c", full_name: "Demo Employee", role: "employee" as const };

describe("History", () => {
  it("lists complete linking batches still on the device with their errors", () => {
    const batch = queued({ status: "blocked", last_error: "Already linked to Truck A" });
    render(<HistoryView pending={[batch]} online={false} onRetry={jest.fn()} />);
    expect(screen.getByText("Harvest · Field 00000001")).toBeTruthy();
    expect(screen.getByRole("alert").textContent).toBe("Already linked to Truck A");
    expect(screen.getByText(/Needs attention/)).toBeTruthy();
    expect(screen.getByText(/You're offline/)).toBeTruthy();
    expect((screen.getByRole("button", { name: "Retry batch" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("says when everything has synced", () => {
    render(<HistoryView pending={[]} online onRetry={jest.fn()} />);
    expect(screen.getByText(/All your submitted linking batches have reached the server/)).toBeTruthy();
  });

  it("retries a blocked batch, preserves retry failures, and permits recovery", async () => {
    const batch = queued({ status: "blocked", last_error: "Already linked" });
    const onRetry = jest.fn().mockRejectedValueOnce(new Error("Storage unavailable")).mockResolvedValue(undefined);
    render(<HistoryView pending={[batch]} online onRetry={onRetry} />);
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Retry batch" })));
    expect(screen.getByText("Storage unavailable")).toBeTruthy();
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Retry batch" })));
    expect(onRetry).toHaveBeenLastCalledWith(batch.id);
    expect(screen.queryByText("Storage unavailable")).toBeNull();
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

  it("offers Sync now when linking batches are waiting, and shows the last problem", () => {
    const onSyncNow = jest.fn();
    render(<SettingsView {...base} pendingCount={2} lastError="Failed to fetch" onSyncNow={onSyncNow} />);
    expect(screen.getByRole("alert").textContent).toMatch(/Failed to fetch/);
    fireEvent.click(screen.getByRole("button", { name: "Sync now" }));
    expect(onSyncNow).toHaveBeenCalled();
  });

  it("turns the scan beep off and on, and remembers it on this device", () => {
    localStorage.clear();
    render(<SettingsView {...base} />);
    const beep = screen.getByRole("switch", { name: /Beep when scanning/ }) as HTMLInputElement;
    expect(beep.checked).toBe(true); // on by default
    fireEvent.click(beep);
    expect(beep.checked).toBe(false);
    expect(localStorage.getItem("traceability.scanSound")).toBe("off");
    cleanup();
    render(<SettingsView {...base} />);
    expect((screen.getByRole("switch", { name: /Beep when scanning/ }) as HTMLInputElement).checked).toBe(false);
  });

  it("disables Sync now while offline", () => {
    render(<SettingsView {...base} online={false} pendingCount={1} />);
    expect((screen.getByRole("button", { name: "Sync now" }) as HTMLButtonElement).disabled).toBe(true);
  });
});
