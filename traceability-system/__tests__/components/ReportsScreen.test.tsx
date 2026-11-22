/**
 * @jest-environment jsdom
 */
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import ReportsScreen, { matches } from "@/components/ReportsScreen";
import * as lib from "@/lib/reports";
import type { Report } from "@/lib/reports";

jest.mock("@/lib/reports", () => ({ ...jest.requireActual("@/lib/reports"), fetchReports: jest.fn(), setReportStatus: jest.fn() }));
const fetchReports = jest.mocked(lib.fetchReports);
const setReportStatus = jest.mocked(lib.setReportStatus);
const client = {} as never;

const report = (over: Partial<Report>): Report => ({
  id: "r1",
  source: "customer",
  itemId: "00000000-0000-0000-0000-0000000b1001",
  itemType: "Bin",
  category: "damaged",
  message: "Brown arils",
  contact: "pat@example.com",
  submittedBy: null,
  status: "new",
  createdAt: "2026-11-13T18:00:00Z",
  resolvedAt: null,
  resolvedBy: null,
  ...over,
});
const PAT = report({});
const OLD = report({ id: "r2", category: "label", message: "Wrong date on label", contact: null, status: "resolved", resolvedBy: "Demo Admin" });
const ELI = report({ id: "r3", source: "employee", category: "wrong_scan", message: "Scanned 1001 twice", contact: null, submittedBy: "Eli Ruiz", itemId: null, itemType: null });
const rows = () => screen.getAllByRole("row").slice(1);

beforeEach(() => {
  jest.resetAllMocks();
  fetchReports.mockResolvedValue([PAT, OLD, ELI]);
});

it("lists open customer reports first, with the item and how to reply", async () => {
  render(<ReportsScreen client={client} />);
  expect(screen.getByRole("heading", { name: "Reports" })).toBeTruthy();
  const row = (await screen.findByText("Brown arils")).closest("tr")!;
  expect(within(row).getByText("Damaged or spoiled")).toBeTruthy();
  expect(within(row).getByRole("link", { name: "Bin 000b1001" }).getAttribute("href")).toBe("/trace/00000000-0000-0000-0000-0000000b1001");
  expect(within(row).getByRole("link", { name: "pat@example.com" }).getAttribute("href")).toBe("mailto:pat@example.com");
  expect(rows()).toHaveLength(1); // the resolved one is under Resolved
  expect(screen.getByRole("button", { name: /Customers/ }).textContent).toContain("1");
  expect(screen.getByRole("button", { name: /Employees/ }).textContent).toContain("1");
});

it("switches between customers and employees, status and search", async () => {
  render(<ReportsScreen client={client} />);
  await screen.findByText("Brown arils");
  fireEvent.click(screen.getByRole("button", { name: "Resolved" }));
  expect(rows().map((r) => r.textContent)).toEqual([expect.stringMatching(/Wrong date on label.*Anonymous.*Resolved.*by Demo Admin/)]);
  fireEvent.click(screen.getByRole("button", { name: "All" }));
  expect(rows()).toHaveLength(2);
  fireEvent.change(screen.getByLabelText("Search reports"), { target: { value: "LABEL date" } });
  expect(rows()).toHaveLength(1);
  fireEvent.change(screen.getByLabelText("Search reports"), { target: { value: "zzz" } });
  expect(screen.getByText("No reports match your search.")).toBeTruthy();

  fireEvent.change(screen.getByLabelText("Search reports"), { target: { value: "" } });
  fireEvent.click(screen.getByRole("button", { name: /Employees/ }));
  expect(rows().map((r) => r.textContent)).toEqual([expect.stringMatching(/I scanned the wrong item.*Scanned 1001 twice.*—.*Eli Ruiz/)]);
  fireEvent.click(screen.getByRole("button", { name: "Open" }));
  expect(rows()).toHaveLength(1);
});

it("marks a report resolved and reloads", async () => {
  render(<ReportsScreen client={client} />);
  await screen.findByText("Brown arils");
  fetchReports.mockResolvedValue([{ ...PAT, status: "resolved", resolvedBy: "Demo Admin" }, OLD, ELI]);
  await act(async () => fireEvent.click(screen.getByRole("button", { name: /^Mark resolved: Damaged or spoiled/ })));
  expect(setReportStatus).toHaveBeenCalledWith(client, "r1", "resolved");
  expect(screen.getByText("No open customer reports.")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Resolved" }));
  await act(async () => fireEvent.click(screen.getAllByRole("button", { name: /^Reopen/ })[0]));
  expect(setReportStatus).toHaveBeenLastCalledWith(client, "r1", "new");
});

it("shows why a change or the list failed", async () => {
  setReportStatus.mockRejectedValue(new Error("That report doesn't exist anymore."));
  render(<ReportsScreen client={client} />);
  await screen.findByText("Brown arils");
  await act(async () => fireEvent.click(screen.getByRole("button", { name: /^Mark resolved/ })));
  expect(screen.getByText("That report doesn't exist anymore.")).toBeTruthy();

  fetchReports.mockRejectedValue(new Error("Only admins can see reports."));
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Refresh" })));
  expect(screen.getByText("Only admins can see reports.")).toBeTruthy();
});

it("says when there's nothing to show", async () => {
  fetchReports.mockResolvedValue([]);
  render(<ReportsScreen client={client} />);
  expect(await screen.findByText("No open customer reports.")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "All" }));
  expect(screen.getByText("No customer reports yet.")).toBeTruthy();
});

it("search covers message, sender, item and category", () => {
  expect(matches(ELI, "eli wrong item")).toBe(true);
  expect(matches(PAT, "bin pat@example")).toBe(true);
  expect(matches(PAT, "spoiled")).toBe(true);
  expect(matches(PAT, "truck")).toBe(false);
});

it("keeps the newest list when two loads finish out of order", async () => {
  render(<ReportsScreen client={client} />);
  await screen.findByText("Brown arils");
  let slow: (rows: Report[]) => void = () => {};
  fetchReports.mockImplementationOnce(() => new Promise((r) => (slow = r))).mockResolvedValueOnce([]);
  fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Refresh" })));
  expect(screen.getByText("No open customer reports.")).toBeTruthy();
  await act(async () => slow([PAT]));
  expect(screen.queryByText("Brown arils")).toBeNull();
});

it("says what happened and keeps focus in the table when a row leaves the list", async () => {
  render(<ReportsScreen client={client} />);
  await screen.findByText("Brown arils");
  fetchReports.mockResolvedValue([{ ...PAT, status: "resolved", resolvedBy: "Demo Admin" }, OLD, ELI]);
  await act(async () => fireEvent.click(screen.getByRole("button", { name: /^Mark resolved: Damaged or spoiled/ })));
  expect(screen.getByRole("status").textContent).toMatch(/^Marked resolved: Damaged or spoiled from /);
  expect(document.activeElement).toBe(screen.getByRole("region", { name: "Customer reports" }));

  fireEvent.click(screen.getByRole("button", { name: "All" }));
  fetchReports.mockResolvedValue([PAT, OLD, ELI]);
  await act(async () => fireEvent.click(screen.getAllByRole("button", { name: /^Reopen: Damaged/ })[0]));
  expect(screen.getByRole("status").textContent).toMatch(/^Reopened: Damaged or spoiled from /);
  expect(document.activeElement).toBe(screen.getByRole("button", { name: /^Mark resolved: Damaged or spoiled/ })); // still listed
});
