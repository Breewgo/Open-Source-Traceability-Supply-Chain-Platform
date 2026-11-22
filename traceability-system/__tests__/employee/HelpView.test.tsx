/**
 * @jest-environment jsdom
 */
import { act, fireEvent, render, screen } from "@testing-library/react";
import HelpView from "@/app/employee/HelpView";
import * as reports from "@/lib/reports";

jest.mock("@/lib/reports", () => ({
  ...jest.requireActual("@/lib/reports"),
  submitHelpRequest: jest.fn(),
  fetchMyHelpRequests: jest.fn(),
  fetchMyRecentItems: jest.fn(),
}));
const submit = jest.mocked(reports.submitHelpRequest);
const mine = jest.mocked(reports.fetchMyHelpRequests);
const recent = jest.mocked(reports.fetchMyRecentItems);
const client = {} as never;
const BIN = "00000000-0000-0000-0000-0000000b1001";

beforeEach(() => {
  jest.resetAllMocks();
  recent.mockResolvedValue([{ itemId: BIN, itemType: "Bin", at: "2026-11-13T18:00:00Z" }]);
  mine.mockResolvedValue([]);
});

it("answers common questions", async () => {
  render(<HelpView client={client} userId="u1" online onBack={() => {}} />);
  expect(screen.getByRole("heading", { name: "Help" })).toBeTruthy();
  expect(screen.getByText("What if I have no signal?")).toBeTruthy();
  expect(await screen.findByText("You haven't sent any yet.")).toBeTruthy();
  expect(recent).toHaveBeenCalledWith(client, "u1"); // only this person's items
  expect(document.activeElement).toBe(screen.getByRole("heading", { name: "Help" })); // focus starts at the title
});

it("sends a request about one of your recent items, then lists it", async () => {
  render(<HelpView client={client} userId="u1" online onBack={() => {}} />);
  await screen.findByRole("option", { name: /Bin 000b1001/ });
  fireEvent.click(screen.getByLabelText("I scanned the wrong item"));
  fireEvent.change(screen.getByLabelText("Which item? (optional)"), { target: { value: BIN } });
  fireEvent.change(screen.getByLabelText("What happened?"), { target: { value: "Meant 1010" } });
  mine.mockResolvedValue([{ id: "r1", category: "wrong_scan", message: "Meant 1010", status: "new", createdAt: "2026-11-13T18:05:00Z", resolvedAt: null }]);
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Send to admin" })));

  expect(submit).toHaveBeenCalledWith(client, { category: "wrong_scan", message: "Meant 1010", itemId: BIN });
  expect(screen.getByRole("status").textContent).toBe("Sent. An admin will take a look.");
  expect((screen.getByLabelText("What happened?") as HTMLTextAreaElement).value).toBe("");
  expect(screen.getByText("Meant 1010")).toBeTruthy();
  expect(screen.getByText("Waiting")).toBeTruthy();
});

it("checks the form and shows a failed send", async () => {
  submit.mockRejectedValue(new Error("Your request didn't send. Check your connection and try again."));
  render(<HelpView client={client} userId="u1" online onBack={() => {}} />);
  fireEvent.click(screen.getByRole("button", { name: "Send to admin" }));
  expect(screen.getByText("Choose what the problem is.")).toBeTruthy();
  expect(screen.getByText("Describe what happened.")).toBeTruthy();
  fireEvent.click(screen.getByLabelText("The app isn't working"));
  fireEvent.change(screen.getByLabelText("What happened?"), { target: { value: "Camera is black" } });
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Send to admin" })));
  expect(submit).toHaveBeenCalledWith(client, { category: "app_problem", message: "Camera is black", itemId: null });
  expect(screen.getByText(/didn't send/)).toBeTruthy();
});

it("waits for signal before sending or loading", async () => {
  render(<HelpView client={client} userId="u1" online={false} onBack={() => {}} />);
  expect((screen.getByRole("button", { name: "Send to admin" }) as HTMLButtonElement).disabled).toBe(true);
  expect(screen.getByText(/You're offline/)).toBeTruthy();
  expect(screen.getByText("Connect to see your requests.")).toBeTruthy();
  expect(recent).not.toHaveBeenCalled();
});

it("shows resolved requests, a load error, and goes back", async () => {
  const onBack = jest.fn();
  mine.mockResolvedValue([{ id: "r1", category: "other", message: "Thanks", status: "resolved", createdAt: "2026-11-13T18:05:00Z", resolvedAt: "x" }]);
  const { unmount } = render(<HelpView client={client} userId="u1" online onBack={onBack} />);
  expect(await screen.findByText("Resolved")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: /Back/ }));
  expect(onBack).toHaveBeenCalled();
  unmount();
  mine.mockRejectedValue(new Error("Couldn't load your requests."));
  render(<HelpView client={client} userId="u1" online onBack={onBack} />);
  expect(await screen.findByText("Couldn't load your requests.")).toBeTruthy();
});

it("ignores a second tap while sending", async () => {
  let finish = () => {};
  submit.mockImplementation(() => new Promise<void>((r) => (finish = r)));
  render(<HelpView client={client} userId="u1" online onBack={() => {}} />);
  await screen.findByRole("option", { name: /Bin 000b1001/ });
  fireEvent.click(screen.getByLabelText("Something else"));
  fireEvent.change(screen.getByLabelText("What happened?"), { target: { value: "Hi" } });
  const form = screen.getByRole("button", { name: "Send to admin" }).closest("form")!;
  fireEvent.submit(form);
  fireEvent.submit(form);
  expect(submit).toHaveBeenCalledTimes(1);
  expect((screen.getByRole("button", { name: /Back/ }) as HTMLButtonElement).disabled).toBe(true);
  await act(async () => finish());
});

it("lists your recent items in order, with a hint about where they come from", async () => {
  recent.mockResolvedValue([
    { itemId: "00000000-0000-0000-0000-0000000a0001", itemType: "Truck", at: "2026-11-13T18:10:00Z" },
    { itemId: BIN, itemType: "Bin", at: "2026-11-13T18:10:00Z" },
  ]);
  render(<HelpView client={client} userId="u1" online onBack={() => {}} />);
  await screen.findByRole("option", { name: /Truck 000a0001/ });
  expect(screen.getAllByRole("option").map((o) => o.textContent)).toEqual([
    "Not about a specific item",
    expect.stringMatching(/^Truck 000a0001 · /),
    expect.stringMatching(/^Bin 000b1001 · /),
  ]);
  expect(screen.getByText("Items from your most recent submitted batches.")).toBeTruthy();
});

it("clears the last failure when a retry works, and points at what to fix", async () => {
  submit.mockRejectedValueOnce(new Error("Your request didn't send. Check your connection and try again.")).mockResolvedValueOnce(undefined);
  render(<HelpView client={client} userId="u1" online onBack={() => {}} />);
  fireEvent.click(screen.getByRole("button", { name: "Send to admin" }));
  expect(document.activeElement).toBe(screen.getByLabelText("I scanned the wrong item")); // first problem
  expect(screen.getByLabelText("What happened?").getAttribute("aria-describedby")).toBeTruthy();
  fireEvent.click(screen.getByLabelText("The app isn't working"));
  fireEvent.change(screen.getByLabelText("What happened?"), { target: { value: "Camera is black" } });
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Send to admin" })));
  expect(screen.getByText(/didn't send/)).toBeTruthy();
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Send to admin" })));
  expect(screen.getByRole("status").textContent).toBe("Sent. An admin will take a look.");
  expect(screen.queryByText(/didn't send/)).toBeNull();
});
