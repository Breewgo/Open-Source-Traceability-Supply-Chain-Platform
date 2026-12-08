/**
 * @jest-environment jsdom
 */
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import AdminHome from "@/app/admin/page";
import { signOut, type Profile } from "@/lib/session";

const replace = jest.fn();
const push = jest.fn();
let profile: Profile;
let mockSearch = "";
jest.mock("next/navigation", () => ({
  useRouter: () => ({ replace, push }),
  useSearchParams: () => new URLSearchParams(mockSearch),
}));
jest.mock("@/lib/session", () => ({ signOut: jest.fn() }));
jest.mock("@/lib/supabase", () => ({ supabase: {} }));
// Authentication and each data screen have separate tests; exercise the real admin controls here.
let mockRequiredRole: string | undefined;
jest.mock("@/components/RequireRole", () => ({
  __esModule: true,
  default: ({ role, children }: { role?: string; children: (ctx: { profile: Profile }) => ReactNode }) => {
    mockRequiredRole = role;
    return children({ profile });
  },
}));
jest.mock("@/components/TraceDataLive", () => ({
  __esModule: true,
  default: () => <h1>Trace records</h1>,
}));
jest.mock("@/components/ItemTypesScreen", () => ({
  __esModule: true,
  default: ({ onBack }: { onBack?: () => void }) => (
    <>
      <h1>Object records</h1>
      {onBack && <button onClick={onBack}>Back</button>}
    </>
  ),
}));
let mockOpenReports: number | null = null;
const mockSetOpen = jest.fn();
const mockRefreshKeys: (string | undefined)[] = [];
let mockMounts = 0;
jest.mock("@/lib/useOpenReportCount", () => ({
  useOpenReportCount: (_client: unknown, options?: { refreshKey?: string }) => {
    jest.requireActual<typeof import("react")>("react").useState(() => ++mockMounts);
    mockRefreshKeys.push(options?.refreshKey);
    return { count: mockOpenReports, set: mockSetOpen };
  },
}));
jest.mock("@/components/ReportsScreen", () => ({
  __esModule: true,
  default: ({ onOpenCounts }: { onOpenCounts?: (c: { customer: number; employee: number }) => void }) => (
    <>
      <h1>Reports inbox</h1>
      <button onClick={() => onOpenCounts?.({ customer: 1, employee: 1 })}>report counts loaded</button>
    </>
  ),
}));
jest.mock("@/components/TeamScreen", () => ({
  __esModule: true,
  default: ({ currentUserId }: { currentUserId: string }) => <h1>Users for {currentUserId}</h1>,
}));

beforeEach(() => {
  jest.resetAllMocks();
  mockSearch = "";
  window.history.replaceState(null, "", "/admin");
  profile = { id: "admin-1", company_id: "company-1", full_name: "Adrian Del Rio", role: "admin" };
  jest.mocked(signOut).mockResolvedValue(undefined);
});

function openAccount() {
  const trigger = screen.getByRole("button", { name: /^Account menu for/ });
  fireEvent.click(trigger);
  return trigger;
}

it("keeps the initials circle and starts with the account dropdown closed", () => {
  render(<AdminHome />);
  const trigger = screen.getByRole("button", { name: "Account menu for Adrian Del Rio" });
  expect(trigger.textContent).toBe("ADR");
  expect(trigger.getAttribute("aria-expanded")).toBe("false");
  expect(screen.queryByRole("navigation", { name: "Account" })).toBeNull();
  expect(screen.getByRole("heading", { name: "Trace records" })).toBeTruthy();
  expect(screen.getByRole("button", { name: "Trace Data" }).getAttribute("aria-pressed")).toBe("true");
});

it.each([null, "", "   "])("uses Admin when the profile name is %p", (name) => {
  profile.full_name = name;
  render(<AdminHome />);
  expect(screen.getByRole("button", { name: "Account menu for Admin" }).textContent).toBe("A");
});

it("toggles the dropdown and puts Settings above Log out", () => {
  render(<AdminHome />);
  const trigger = openAccount();
  const account = screen.getByRole("navigation", { name: "Account" });
  expect(account.id).toBe(trigger.getAttribute("aria-controls"));
  expect(trigger.getAttribute("aria-expanded")).toBe("true");
  expect(within(account).getAllByRole("button").map((button) => button.textContent?.trim()))
    .toEqual(["Settings", "Log out"]);
  fireEvent.click(trigger);
  expect(screen.queryByRole("navigation", { name: "Account" })).toBeNull();
});

it("closes on an outside pointer press but keeps inside pointer presses open", () => {
  render(<AdminHome />);
  openAccount();
  fireEvent.pointerDown(screen.getByRole("button", { name: "Settings" }));
  expect(screen.getByRole("navigation", { name: "Account" })).toBeTruthy();
  fireEvent.pointerDown(screen.getByRole("heading", { name: "Trace records" }));
  expect(screen.queryByRole("navigation", { name: "Account" })).toBeNull();
});

it("closes with Escape and restores focus to the circle", () => {
  render(<AdminHome />);
  const trigger = openAccount();
  act(() => screen.getByRole("button", { name: "Log out" }).focus());
  fireEvent.keyDown(document, { key: "a" });
  expect(screen.getByRole("navigation", { name: "Account" })).toBeTruthy();
  fireEvent.keyDown(document, { key: "Escape" });
  expect(screen.queryByRole("navigation", { name: "Account" })).toBeNull();
  expect(document.activeElement).toBe(trigger);
});

it("allows focus between account actions and closes when focus leaves", () => {
  render(<AdminHome />);
  const trigger = screen.getByRole("button", { name: /^Account menu for/ });
  act(() => trigger.focus());
  fireEvent.click(trigger);
  act(() => screen.getByRole("button", { name: "Settings" }).focus());
  act(() => screen.getByRole("button", { name: "Log out" }).focus());
  expect(screen.getByRole("navigation", { name: "Account" })).toBeTruthy();
  act(() => screen.getByRole("button", { name: "Trace Data" }).focus());
  expect(screen.queryByRole("navigation", { name: "Account" })).toBeNull();
});

it("opens account settings and returns to the previously selected data section", () => {
  render(<AdminHome />);
  fireEvent.click(screen.getByRole("button", { name: "Object Data" }));
  const trigger = openAccount();
  fireEvent.click(screen.getByRole("button", { name: "Settings" }));
  const heading = screen.getByRole("heading", { name: "Settings" });
  expect(document.activeElement).toBe(heading);
  expect(screen.getByText("Management / Settings")).toBeTruthy();
  expect(screen.getByText("Signed in as").nextElementSibling?.textContent).toBe("Adrian Del Rio");
  expect(screen.getByText("Role").nextElementSibling?.textContent).toBe("admin");
  expect(screen.queryByRole("navigation", { name: "Account" })).toBeNull();
  expect(screen.queryByRole("heading", { name: "Object records" })).toBeNull();
  expect(screen.getByRole("button", { name: "Object Data" }).getAttribute("aria-pressed")).toBe("false");
  fireEvent.click(screen.getByRole("button", { name: "Back to Object Data" }));
  expect(screen.getByRole("heading", { name: "Object records" })).toBeTruthy();
  expect(document.activeElement).toBe(trigger);
  expect(screen.getByRole("button", { name: "Object Data" }).getAttribute("aria-pressed")).toBe("true");
});

it("lets the sidebar leave Settings without changing the existing section navigation", () => {
  render(<AdminHome />);
  openAccount();
  fireEvent.click(screen.getByRole("button", { name: "Settings" }));
  fireEvent.click(screen.getByRole("button", { name: "Trace Data" }));
  expect(screen.queryByRole("heading", { name: "Settings" })).toBeNull();
  expect(screen.getByRole("heading", { name: "Trace records" })).toBeTruthy();
  expect(screen.getByText("Management / Trace Data")).toBeTruthy();
});

it("waits for the existing logout handler and prevents duplicate logout requests", async () => {
  let finish!: () => void;
  jest.mocked(signOut).mockReturnValue(new Promise<void>((resolve) => { finish = resolve; }));
  render(<AdminHome />);
  openAccount();
  const logout = screen.getByRole("button", { name: "Log out" });
  act(() => { fireEvent.click(logout); fireEvent.click(logout); });
  expect(signOut).toHaveBeenCalledTimes(1);
  expect(replace).not.toHaveBeenCalled();
  expect((screen.getByRole("button", { name: "Logging out…" }) as HTMLButtonElement).disabled).toBe(true);
  expect((screen.getByRole("button", { name: "Settings" }) as HTMLButtonElement).disabled).toBe(true);
  await act(async () => finish());
  expect(replace).toHaveBeenCalledTimes(1);
  expect(replace).toHaveBeenCalledWith("/login");
  expect(push).not.toHaveBeenCalled();
});

it("shows a rejected logout error, stays on the page and allows a successful retry", async () => {
  jest.mocked(signOut).mockRejectedValueOnce(new Error("Connection lost"));
  render(<AdminHome />);
  openAccount();
  fireEvent.click(screen.getByRole("button", { name: "Log out" }));
  expect((await screen.findByRole("alert")).textContent).toBe("Could not log out: Connection lost");
  expect(replace).not.toHaveBeenCalled();
  const retry = screen.getByRole("button", { name: "Log out" }) as HTMLButtonElement;
  expect(retry.disabled).toBe(false);
  fireEvent.click(retry);
  await waitFor(() => expect(replace).toHaveBeenCalledWith("/login"));
  expect(signOut).toHaveBeenCalledTimes(2);
  expect(screen.queryByRole("alert")).toBeNull();
});

it("returns focus to Settings when choosing it again from the dropdown", () => {
  render(<AdminHome />);
  openAccount();
  fireEvent.click(screen.getByRole("button", { name: "Settings" }));
  const trigger = screen.getByRole("button", { name: /^Account menu for/ });
  act(() => trigger.focus());
  fireEvent.click(trigger);
  act(() => screen.getByRole("button", { name: "Settings" }).focus());
  fireEvent.click(screen.getByRole("button", { name: "Settings" }));
  expect(document.activeElement).toBe(screen.getByRole("heading", { name: "Settings" }));
  expect(screen.queryByRole("navigation", { name: "Account" })).toBeNull();
});

describe("sections from the PR's features", () => {
  it("shows the team under Users and keeps the address in step", () => {
    render(<AdminHome />);
    fireEvent.click(screen.getByRole("button", { name: "Users" }));
    expect(screen.getByRole("heading", { name: "Users for admin-1" })).toBeTruthy();
    expect(screen.getByText("Management / Users")).toBeTruthy();
    expect(window.location.search).toBe("?section=users");
    fireEvent.click(screen.getByRole("button", { name: "Object Data" }));
    expect(window.location.search).toBe("?section=objects");
  });

  it.each([
    ["users", "Users", "Users for admin-1"],
    ["objects", "Object Data", "Object records"],
    ["trace", "Trace Data", "Trace records"],
    ["nonsense", "Trace Data", "Trace records"],
  ])("opens ?section=%s", (slug, button, heading) => {
    mockSearch = `section=${slug}`;
    render(<AdminHome />);
    expect(screen.getByRole("heading", { name: heading })).toBeTruthy();
    expect(screen.getByRole("button", { name: button }).getAttribute("aria-pressed")).toBe("true");
  });

  it("follows the address when another page sends the admin to a section", () => {
    const { rerender } = render(<AdminHome />);
    fireEvent.click(screen.getByRole("button", { name: "Users" }));
    openAccount();
    fireEvent.click(screen.getByRole("button", { name: "Settings" }));
    mockSearch = "section=objects";
    rerender(<AdminHome />);
    expect(screen.getByRole("heading", { name: "Object records" })).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "Settings" })).toBeNull();
  });

  it("opens the field app from the sidebar", () => {
    render(<AdminHome />);
    fireEvent.click(screen.getByRole("button", { name: "Field App" }));
    expect(push).toHaveBeenCalledWith("/employee");
  });

  it("switches between Object Data and Trace Data with the sidebar and no Back button", () => {
    render(<AdminHome />);
    fireEvent.click(screen.getByRole("button", { name: "Object Data" }));
    expect(screen.getByRole("heading", { name: "Object records" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Back" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Trace Data" }));
    expect(screen.getByRole("heading", { name: "Trace records" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Back" })).toBeNull();
    expect(push).not.toHaveBeenCalled();
  });

  it("is for admins only", () => {
    render(<AdminHome />);
    expect(mockRequiredRole).toBe("admin");
  });
});

it("shows customer reports and employee requests under Reports", () => {
  render(<AdminHome />);
  fireEvent.click(screen.getByRole("button", { name: "Reports" }));
  expect(screen.getByRole("heading", { name: "Reports inbox" })).toBeTruthy();
  expect(window.location.search).toBe("?section=reports");
});

it("shows how many reports are open on the Reports button", () => {
  mockOpenReports = 3;
  try {
    render(<AdminHome />);
    const reports = screen.getByRole("button", { name: "Reports (3 open)" });
    expect(reports.textContent).toBe("Reports3 (3 open)");
    fireEvent.click(reports);
    fireEvent.click(screen.getByRole("button", { name: "report counts loaded" }));
    expect(mockSetOpen).toHaveBeenCalledWith({ customer: 1, employee: 1 }); // the inbox keeps the badge current
  } finally {
    mockOpenReports = null;
  }
});

it("shows no badge when nothing is open", () => {
  mockOpenReports = 0;
  try {
    render(<AdminHome />);
    expect(screen.getByRole("button", { name: "Reports" })).toBeTruthy();
  } finally {
    mockOpenReports = null;
  }
});

it("checks the count again on every section change, including Settings", () => {
  render(<AdminHome />);
  const last = () => mockRefreshKeys[mockRefreshKeys.length - 1];
  fireEvent.click(screen.getByRole("button", { name: "Object Data" }));
  expect(last()).toBe("Object Data");
  fireEvent.click(screen.getByRole("button", { name: "Users" }));
  expect(last()).toBe("Users");
  fireEvent.click(screen.getByRole("button", { name: "Reports" }));
  expect(last()).toBe("Reports");
  openAccount();
  fireEvent.click(screen.getByRole("button", { name: "Settings" }));
  expect(last()).toBe("Settings");
});

it("starts the count fresh for a different account", () => {
  const { rerender } = render(<AdminHome />);
  const before = mockMounts;
  rerender(<AdminHome />);
  expect(mockMounts).toBe(before); // same person: kept
  profile = { ...profile, id: "admin-2" };
  rerender(<AdminHome />);
  expect(mockMounts).toBe(before + 1);
});
