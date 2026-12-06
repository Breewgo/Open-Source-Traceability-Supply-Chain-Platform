/**
 * @jest-environment jsdom
 */
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import ReportsScreen from "@/components/ReportsScreen";
import * as lib from "@/lib/reports";
import type { Report, ReportFilter } from "@/lib/reports";

jest.mock("@/lib/reports", () => ({
  ...jest.requireActual("@/lib/reports"),
  fetchReports: jest.fn(),
  fetchOpenCounts: jest.fn(),
  setReportStatus: jest.fn(),
}));
const fetchReports = jest.mocked(lib.fetchReports);
const fetchOpenCounts = jest.mocked(lib.fetchOpenCounts);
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
const OLD = report({ id: "r2", category: "label", message: "Wrong date on label", contact: null, status: "resolved", resolvedBy: "Demo Admin", createdAt: "2026-11-12T18:00:00Z" });
const ELI = report({ id: "r3", source: "employee", category: "wrong_scan", message: "Scanned 1001 twice", contact: null, submittedBy: "Eli Ruiz", itemId: null, itemType: null });
const rows = () => screen.getAllByRole("row").slice(1);
// Wait out the search box's typing pause, then the reload it starts.
const typingPause = async () => {
  await act(() => new Promise((r) => setTimeout(r, 350)));
  await act(() => new Promise((r) => setTimeout(r, 10)));
};
// Click, then let the reload that follows (started on the next tick) finish.
const click = async (el: HTMLElement) => {
  fireEvent.click(el);
  await act(() => new Promise((r) => setTimeout(r, 10)));
};

// A stand-in for the database: it filters and pages, like company_reports() does.
let db: Report[] = [];
function serve(filter: ReportFilter, after?: Report) {
  const words = filter.query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const hits = db
    .filter((r) => r.source === filter.source && (filter.status === "all" || r.status === filter.status))
    .filter((r) => {
      const text = [r.message, r.contact, r.submittedBy, r.itemType, r.itemId, lib.categoryLabel(r.source, r.category)].join(" ").toLowerCase();
      return words.every((w) => text.includes(w));
    })
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id));
  const start = after ? hits.findIndex((r) => r.id === after.id) + 1 : 0;
  return { reports: hits.slice(start, start + lib.PAGE_SIZE), more: hits.length > start + lib.PAGE_SIZE };
}

beforeEach(() => {
  jest.resetAllMocks();
  db = [PAT, OLD, ELI];
  fetchReports.mockImplementation(async (_c, filter, after) => serve(filter, after));
  fetchOpenCounts.mockImplementation(async () => ({
    customer: db.filter((r) => r.source === "customer" && r.status === "new").length,
    employee: db.filter((r) => r.source === "employee" && r.status === "new").length,
  }));
  setReportStatus.mockImplementation(async (_c, id, status) => {
    db = db.map((r) => (r.id === id ? { ...r, status, resolvedBy: status === "resolved" ? "Demo Admin" : null } : r));
  });
});

it("lists open customer reports, with the item and how to reply", async () => {
  render(<ReportsScreen client={client} />);
  expect(screen.getByRole("heading", { name: "Reports" })).toBeTruthy();
  const row = (await screen.findByText("Brown arils")).closest("tr")!;
  expect(within(row).getByText("Damaged or spoiled")).toBeTruthy();
  expect(within(row).getByRole("link", { name: "Bin 000b1001" }).getAttribute("href")).toBe("/trace/00000000-0000-0000-0000-0000000b1001");
  expect(within(row).getByRole("link", { name: "pat@example.com" }).getAttribute("href")).toBe("mailto:pat@example.com");
  expect(rows()).toHaveLength(1); // the resolved one is under Resolved
  expect(fetchReports).toHaveBeenCalledWith(client, { source: "customer", status: "new", query: "" });
  expect(screen.getByRole("button", { name: /Customers/ }).textContent).toContain("1");
  expect(screen.getByRole("button", { name: /Employees/ }).textContent).toContain("1");
});

it("passes the open counts on, e.g. to the dashboard's badge", async () => {
  const onOpenCounts = jest.fn();
  render(<ReportsScreen client={client} onOpenCounts={onOpenCounts} />);
  await screen.findByText("Brown arils");
  expect(onOpenCounts).toHaveBeenLastCalledWith({ customer: 1, employee: 1 });
  await click(screen.getByRole("button", { name: /^Mark resolved: Damaged or spoiled/ }));
  expect(onOpenCounts).toHaveBeenLastCalledWith({ customer: 0, employee: 1 });
});

it("asks the database for each inbox, status and search", async () => {
  render(<ReportsScreen client={client} />);
  await screen.findByText("Brown arils");
  await click(screen.getByRole("button", { name: "Resolved" }));
  expect(rows().map((r) => r.textContent)).toEqual([expect.stringMatching(/Wrong date on label.*Anonymous.*Resolved.*by Demo Admin/)]);
  await click(screen.getByRole("button", { name: "All" }));
  expect(rows().map((r) => r.textContent)).toEqual([expect.stringMatching(/Brown arils/), expect.stringMatching(/Wrong date/)]); // newest first

  fireEvent.change(screen.getByLabelText("Search reports"), { target: { value: "LABEL date" } });
  await typingPause();
  expect(fetchReports).toHaveBeenLastCalledWith(client, { source: "customer", status: "all", query: "LABEL date" });
  expect(rows()).toHaveLength(1);
  fireEvent.change(screen.getByLabelText("Search reports"), { target: { value: "zzz" } });
  await typingPause();
  expect(screen.getByText("No reports match your search.")).toBeTruthy();

  fireEvent.change(screen.getByLabelText("Search reports"), { target: { value: "" } });
  await typingPause();
  await click(screen.getByRole("button", { name: /Employees/ }));
  expect(rows().map((r) => r.textContent)).toEqual([expect.stringMatching(/I scanned the wrong item.*Scanned 1001 twice.*—.*Eli Ruiz/)]);
});

it("finds an older open request even behind many newer reports, and pages with Load more", async () => {
  const newer = Array.from({ length: 60 }, (_, n) =>
    report({ id: `c${String(n).padStart(2, "0")}`, message: `Customer ${n}`, createdAt: `2026-11-14T${String(n % 24).padStart(2, "0")}:00:00Z` }),
  );
  db = [...newer, report({ id: "e1", source: "employee", category: "other", message: "Old request", submittedBy: "Eli Ruiz", createdAt: "2026-01-01T00:00:00Z" })];
  render(<ReportsScreen client={client} />);
  await screen.findByText("Customer 23");
  expect(rows()).toHaveLength(lib.PAGE_SIZE);
  expect(screen.getByText(/50 reports shown so far · 60 open/)).toBeTruthy();
  await click(screen.getByRole("button", { name: "Load more" }));
  expect(rows()).toHaveLength(60);
  expect(screen.queryByRole("button", { name: "Load more" })).toBeNull();

  await click(screen.getByRole("button", { name: /Employees/ }));
  expect(rows().map((r) => r.textContent)).toEqual([expect.stringMatching(/Old request/)]);
});

it("marks a report resolved and reloads", async () => {
  render(<ReportsScreen client={client} />);
  await screen.findByText("Brown arils");
  await click(screen.getByRole("button", { name: /^Mark resolved: Damaged or spoiled/ }));
  expect(setReportStatus).toHaveBeenCalledWith(client, "r1", "resolved");
  expect(screen.getByText("No open customer reports.")).toBeTruthy();
  expect(screen.getByRole("button", { name: /Customers/ }).textContent).not.toMatch(/\d/); // count went to 0
  await click(screen.getByRole("button", { name: "Resolved" }));
  await click(screen.getAllByRole("button", { name: /^Reopen/ })[0]);
  expect(setReportStatus).toHaveBeenLastCalledWith(client, "r1", "new");
});

it("shows why a change or the list failed", async () => {
  setReportStatus.mockRejectedValue(new Error("That report doesn't exist anymore."));
  render(<ReportsScreen client={client} />);
  await screen.findByText("Brown arils");
  await click(screen.getByRole("button", { name: /^Mark resolved/ }));
  expect(screen.getByText("That report doesn't exist anymore.")).toBeTruthy();

  fetchReports.mockRejectedValue(new Error("Only admins can see reports."));
  await click(screen.getByRole("button", { name: "Refresh" }));
  expect(screen.getByText("Only admins can see reports.")).toBeTruthy();
});

it("says when there's nothing to show", async () => {
  db = [];
  render(<ReportsScreen client={client} />);
  expect(await screen.findByText("No open customer reports.")).toBeTruthy();
  await click(screen.getByRole("button", { name: "All" }));
  expect(screen.getByText("No customer reports yet.")).toBeTruthy();
});

it("keeps the newest list when two loads finish out of order", async () => {
  render(<ReportsScreen client={client} />);
  await screen.findByText("Brown arils");
  let slow: (page: { reports: Report[]; more: boolean }) => void = () => {};
  fetchReports.mockImplementationOnce(() => new Promise((r) => (slow = r))).mockResolvedValueOnce({ reports: [], more: false });
  fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
  await click(screen.getByRole("button", { name: "Refresh" }));
  expect(screen.getByText("No open customer reports.")).toBeTruthy();
  await act(async () => slow({ reports: [PAT], more: false }));
  expect(screen.queryByText("Brown arils")).toBeNull();
});

it("says what happened and keeps focus in the table when a row leaves the list", async () => {
  render(<ReportsScreen client={client} />);
  await screen.findByText("Brown arils");
  await click(screen.getByRole("button", { name: /^Mark resolved: Damaged or spoiled/ }));
  expect(screen.getByRole("status").textContent).toMatch(/^Marked resolved: Damaged or spoiled from /);
  expect(document.activeElement).toBe(screen.getByRole("region", { name: "Customer reports" }));

  await click(screen.getByRole("button", { name: "All" }));
  await click(screen.getAllByRole("button", { name: /^Reopen: Damaged/ })[0]);
  expect(screen.getByRole("status").textContent).toMatch(/^Reopened: Damaged or spoiled from /);
  expect(document.activeElement).toBe(screen.getByRole("button", { name: /^Mark resolved: Damaged or spoiled/ })); // still listed
});

it("never mixes two lists when you switch inbox and press Load more at the same time", async () => {
  db = [
    ...Array.from({ length: 60 }, (_, n) => report({ id: `c${String(n).padStart(2, "0")}`, message: `Customer ${n}`, createdAt: `2026-11-14T${String(n % 24).padStart(2, "0")}:00:00Z` })),
    ...Array.from({ length: 60 }, (_, n) => report({ id: `e${String(n).padStart(2, "0")}`, source: "employee", category: "other", message: `Employee ${n}`, submittedBy: "Eli", createdAt: `2026-11-14T${String(n % 24).padStart(2, "0")}:00:00Z` })),
  ];
  render(<ReportsScreen client={client} />);
  await screen.findByText("Customer 23");
  // The employee list loads slowly; Load more (for the customer list still on screen) is pressed meanwhile.
  let employees: (page: { reports: Report[]; more: boolean }) => void = () => {};
  let customersMore: (page: { reports: Report[]; more: boolean }) => void = () => {};
  fetchReports
    .mockImplementationOnce(() => new Promise((r) => (employees = r)))
    .mockImplementationOnce(() => new Promise((r) => (customersMore = r)));
  await click(screen.getByRole("button", { name: /Employees/ }));
  fireEvent.click(screen.getByRole("button", { name: "Load more" }));
  expect(fetchReports).toHaveBeenLastCalledWith(client, { source: "customer", status: "new", query: "" }, expect.objectContaining({ source: "customer" }));
  await act(async () => employees(serve({ source: "employee", status: "new", query: "" })));
  await act(async () => customersMore(serve({ source: "customer", status: "new", query: "" }, db[0])));
  expect(rows()).toHaveLength(lib.PAGE_SIZE);
  expect(rows().every((r) => /Employee/.test(r.textContent ?? ""))).toBe(true);
});

it("keeps the pages you loaded when you resolve a report further down", async () => {
  db = Array.from({ length: 60 }, (_, n) => report({ id: `c${String(n).padStart(2, "0")}`, message: `Customer ${n}`, createdAt: `2026-11-14T${String(Math.floor(n / 3)).padStart(2, "0")}:${String(n % 3).padStart(2, "0")}:00Z` }));
  render(<ReportsScreen client={client} />);
  await screen.findByText("Customer 59");
  await click(screen.getByRole("button", { name: "Load more" }));
  expect(rows()).toHaveLength(60);
  const deep = screen.getByText("Customer 2").closest("tr")!; // on the second page
  await click(within(deep).getByRole("button", { name: /^Mark resolved/ }));
  expect(rows()).toHaveLength(59); // only the resolved one left the Open list
  expect(screen.queryByText("Customer 2")).toBeNull();
  expect(screen.getByText("Customer 0")).toBeTruthy();
});

it("doesn't pass on counts from a load that finishes after you've left the screen", async () => {
  let answer: (counts: { customer: number; employee: number }) => void = () => {};
  fetchOpenCounts.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)));
  const onOpenCounts = jest.fn();
  const { unmount } = render(<ReportsScreen client={client} onOpenCounts={onOpenCounts} />);
  await act(() => new Promise((resolve) => setTimeout(resolve, 10))); // the load starts
  expect(fetchOpenCounts).toHaveBeenCalled();
  unmount(); // switched to another section
  await act(async () => answer({ customer: 9, employee: 9 }));
  expect(onOpenCounts).not.toHaveBeenCalled();
});
