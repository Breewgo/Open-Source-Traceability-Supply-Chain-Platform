/** @jest-environment jsdom */
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import ObjectRecordsTable from "@/components/ObjectRecordsTable";
import { fetchFieldDefinitions } from "@/lib/items";
import { deleteObjectRecord, fetchObjectRecordDetails, type ObjectRecordDetails } from "@/lib/objectRecords";
import "../helpers/modalDialog";

jest.mock("@/lib/objectRecords", () => ({
  ...jest.requireActual("@/lib/objectRecords"), fetchObjectRecordDetails: jest.fn(), deleteObjectRecord: jest.fn(),
}));
jest.mock("@/lib/items", () => ({ ...jest.requireActual("@/lib/items"), fetchFieldDefinitions: jest.fn() }));
const fetchRecords = jest.mocked(fetchObjectRecordDetails);
const client = {} as never;
const id = (number: number) => `00000000-0000-0000-0000-${String(number).padStart(12, "0")}`;
const record = (number: number): ObjectRecordDetails => ({ id: id(number), created_at: "2026-11-06T18:00:00+00:00", data: {} });
const rows = (count: number) => Array.from({ length: count }, (_, index) => record(index + 1));
const originalCreateUrl = Object.getOwnPropertyDescriptor(URL, "createObjectURL");
const originalRevokeUrl = Object.getOwnPropertyDescriptor(URL, "revokeObjectURL");

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
}

beforeEach(() => {
  jest.resetAllMocks();
  fetchRecords.mockResolvedValue(rows(7));
  jest.mocked(fetchFieldDefinitions).mockResolvedValue([]);
  Object.defineProperty(URL, "createObjectURL", { configurable: true, value: jest.fn(() => "blob:object-export") });
  Object.defineProperty(URL, "revokeObjectURL", { configurable: true, value: jest.fn() });
  jest.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
});

afterEach(() => {
  cleanup();
  jest.restoreAllMocks();
  if (originalCreateUrl) Object.defineProperty(URL, "createObjectURL", originalCreateUrl);
  else Reflect.deleteProperty(URL, "createObjectURL");
  if (originalRevokeUrl) Object.defineProperty(URL, "revokeObjectURL", originalRevokeUrl);
  else Reflect.deleteProperty(URL, "revokeObjectURL");
});

async function exportedText() {
  const blob = jest.mocked(URL.createObjectURL).mock.calls[0][0] as Blob;
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsText(blob);
  });
}

it("loads the selected type and renders real identifiers with bounded pagination", async () => {
  render(<ObjectRecordsTable onCreate={jest.fn()} client={client} typeId="bins" name="Bin" />);
  expect(screen.getByText("Loading records…")).toBeTruthy();
  expect((screen.getByRole("button", { name: "Export" }) as HTMLButtonElement).disabled).toBe(true);
  await screen.findByRole("table", { name: "Registered Bin records" });
  expect(fetchRecords).toHaveBeenCalledWith(client, "bins", expect.any(AbortSignal));
  expect(screen.getByText(id(1))).toBeTruthy();
  expect(screen.getByText("00000001").getAttribute("title")).toBe(id(1));
  expect(screen.queryByText(id(6))).toBeNull();
  expect(screen.getByText("Showing 1–5 of 7 records")).toBeTruthy();
  expect((screen.getByRole("button", { name: "Previous page" }) as HTMLButtonElement).disabled).toBe(true);
  fireEvent.click(screen.getByRole("button", { name: "Next page" }));
  expect(screen.getByText("Showing 6–7 of 7 records")).toBeTruthy();
  expect(screen.queryByText(id(1))).toBeNull();
  expect((screen.getByRole("button", { name: "Next page" }) as HTMLButtonElement).disabled).toBe(true);
  fireEvent.click(screen.getByRole("button", { name: "Previous page" }));
  expect(screen.getByText(id(1))).toBeTruthy();
});

it("selects only the current page, preserves other pages and reports mixed selection", async () => {
  render(<ObjectRecordsTable onCreate={jest.fn()} client={client} typeId="bins" name="Bin" />);
  await screen.findByText(id(1));
  fireEvent.click(screen.getByRole("checkbox", { name: `Select ${id(1)}` }));
  const all = screen.getByRole("checkbox", { name: "Select all records on this page" }) as HTMLInputElement;
  expect(all.indeterminate).toBe(true);
  expect(all.checked).toBe(false);
  fireEvent.click(all);
  expect(all.checked).toBe(true);
  expect(screen.getByText(/5 selected/)).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Next page" }));
  fireEvent.click(screen.getByRole("checkbox", { name: "Select all records on this page" }));
  expect(screen.getByText(/7 selected/)).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Previous page" }));
  fireEvent.click(screen.getByRole("checkbox", { name: "Select all records on this page" }));
  expect(screen.getByText(/2 selected/)).toBeTruthy();
  expect((screen.getByRole("checkbox", { name: `Select ${id(1)}` }) as HTMLInputElement).checked).toBe(false);
});

it("displays each record's creation time in the Created column", async () => {
  fetchRecords.mockResolvedValue([
    { ...record(1), created_at: "2026-11-06T18:00:00+00:00" },
    { ...record(2), created_at: "2026-11-07T21:30:00+00:00" },
  ]);
  render(<ObjectRecordsTable onCreate={jest.fn()} client={client} typeId="bins" name="Bin" />);
  const table = await screen.findByRole("table", { name: "Registered Bin records" });
  expect(within(table).getAllByRole("columnheader").map((header) => header.textContent)).toEqual([
    "", "Bin ID", "UUID", "Created", "Actions",
  ]);
  const firstRow = screen.getByText(id(1)).closest("tr")!;
  const secondRow = screen.getByText(id(2)).closest("tr")!;
  const firstTime = within(firstRow).getAllByRole("cell")[3].querySelector("time")!;
  const secondTime = within(secondRow).getAllByRole("cell")[3].querySelector("time")!;
  expect(firstTime.dateTime).toBe("2026-11-06T18:00:00+00:00");
  expect(secondTime.dateTime).toBe("2026-11-07T21:30:00+00:00");
  expect(firstTime.textContent).not.toBe("");
  expect(firstTime.textContent).not.toBe("Invalid Date");
  expect(secondTime.textContent).not.toBe(firstTime.textContent);
});

it("filters case-insensitively, resets page/selection and handles zero matches", async () => {
  fetchRecords.mockResolvedValue([{ ...record(1), id: "abcdefab-0000-0000-0000-000000000001" }, ...rows(7)]);
  render(<ObjectRecordsTable onCreate={jest.fn()} client={client} typeId="bins" name="Bin" />);
  await screen.findByText(id(1));
  fireEvent.click(screen.getByRole("checkbox", { name: `Select ${id(1)}` }));
  fireEvent.click(screen.getByRole("button", { name: "Next page" }));
  fireEvent.change(screen.getByRole("searchbox", { name: "Search records" }), { target: { value: " ABCDEFAB " } });
  expect(screen.getByText("Showing 1–1 of 1 records")).toBeTruthy();
  expect((screen.getByRole("button", { name: "Print QR" }) as HTMLButtonElement).disabled).toBe(true);
  fireEvent.change(screen.getByRole("searchbox"), { target: { value: "missing" } });
  expect(screen.getByText("No records match your search.").closest("td")?.colSpan).toBe(5);
  expect(screen.getByText("Showing 0–0 of 0 records")).toBeTruthy();
  expect((screen.getByRole("button", { name: "Export" }) as HTMLButtonElement).disabled).toBe(true);
});

it("exports selected records across pages and releases the download resource", async () => {
  render(<ObjectRecordsTable onCreate={jest.fn()} client={client} typeId="bins" name="Bin" />);
  await screen.findByText(id(1));
  fireEvent.click(screen.getByRole("checkbox", { name: `Select ${id(1)}` }));
  fireEvent.click(screen.getByRole("button", { name: "Next page" }));
  fireEvent.click(screen.getByRole("checkbox", { name: `Select ${id(7)}` }));
  fireEvent.click(screen.getByRole("button", { name: "Export" }));
  expect(await exportedText()).toBe(`"Bin ID","UUID"\r\n"00000001","${id(1)}"\r\n"00000007","${id(7)}"`);
  expect(HTMLAnchorElement.prototype.click).toHaveBeenCalledTimes(1);
  expect(document.querySelector('a[download]')).toBeNull();
  await waitFor(() => expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:object-export"));
});

it("exports all filtered records when there is no explicit selection", async () => {
  render(<ObjectRecordsTable onCreate={jest.fn()} client={client} typeId="bins" name="Bin" />);
  await screen.findByText(id(1));
  fireEvent.change(screen.getByRole("searchbox"), { target: { value: "00000007" } });
  fireEvent.click(screen.getByRole("button", { name: "Export" }));
  expect(await exportedText()).toBe(`"Bin ID","UUID"\r\n"00000007","${id(7)}"`);
  await waitFor(() => expect(URL.revokeObjectURL).toHaveBeenCalledTimes(1));
});

it("clears selection and pagination on refresh even when the server returns the same array", async () => {
  const sameArray = rows(7);
  fetchRecords.mockResolvedValue(sameArray);
  render(<ObjectRecordsTable onCreate={jest.fn()} client={client} typeId="bins" name="Bin" />);
  await screen.findByText(id(1));
  fireEvent.click(screen.getByRole("checkbox", { name: `Select ${id(1)}` }));
  fireEvent.click(screen.getByRole("button", { name: "Next page" }));
  fireEvent.click(screen.getByRole("button", { name: "Refresh records" }));
  await screen.findByText("Showing 1–5 of 7 records");
  expect((screen.getByRole("checkbox", { name: `Select ${id(1)}` }) as HTMLInputElement).checked).toBe(false);
  expect((screen.getByRole("button", { name: "Print QR" }) as HTMLButtonElement).disabled).toBe(true);
});

it("hides old rows on a category change and ignores a late response from the old category", async () => {
  const old = deferred<ObjectRecordDetails[]>();
  fetchRecords.mockReturnValueOnce(old.promise).mockResolvedValueOnce([record(50)]);
  const { rerender } = render(<ObjectRecordsTable onCreate={jest.fn()} client={client} typeId="bins" name="Bin" />);
  const oldSignal = fetchRecords.mock.calls[0][2]!;
  rerender(<ObjectRecordsTable onCreate={jest.fn()} client={client} typeId="trucks" name="Truck" />);
  expect(oldSignal.aborted).toBe(true);
  await screen.findByText(id(50));
  await act(async () => old.resolve([record(1)]));
  expect(screen.queryByText(id(1))).toBeNull();
  expect(screen.getByText(id(50))).toBeTruthy();
});

it("clears visible data on a client change and never shows a rejected stale load", async () => {
  const otherClient = {} as never;
  const pending = deferred<ObjectRecordDetails[]>();
  fetchRecords.mockResolvedValueOnce(rows(1)).mockReturnValueOnce(pending.promise);
  const { rerender, unmount } = render(<ObjectRecordsTable onCreate={jest.fn()} client={client} typeId="bins" name="Bin" />);
  await screen.findByText(id(1));
  rerender(<ObjectRecordsTable onCreate={jest.fn()} client={otherClient} typeId="bins" name="Bin" />);
  expect(screen.queryByText(id(1))).toBeNull();
  const signal = fetchRecords.mock.calls[1][2]!;
  unmount();
  expect(signal.aborted).toBe(true);
  await act(async () => pending.resolve(rows(2)));
  expect(screen.queryByRole("table")).toBeNull();
});

it("shows a failed load and lets Retry recover without old rows or selection", async () => {
  fetchRecords.mockRejectedValueOnce("Offline").mockResolvedValueOnce(rows(1));
  render(<ObjectRecordsTable onCreate={jest.fn()} client={client} typeId="bins" name="Bin" />);
  expect(await screen.findByRole("alert")).toHaveProperty("textContent", "Offline");
  expect(screen.queryByRole("table")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Retry records" }));
  await screen.findByText(id(1));
  expect(screen.queryByRole("alert")).toBeNull();
});

it("provides an honest empty state, opens registration and links to the consumer page", async () => {
  fetchRecords.mockResolvedValueOnce([]).mockResolvedValueOnce(rows(1));
  const onCreate = jest.fn();
  render(<ObjectRecordsTable onCreate={onCreate} client={client} typeId="bins" name="Bin" />);
  expect((await screen.findByText("No Bin instances yet.")).closest("td")?.colSpan).toBe(5);
  fireEvent.click(screen.getByRole("button", { name: "+ Create instance" }));
  expect(onCreate).toHaveBeenCalledTimes(1);
  expect((screen.getByRole("checkbox", { name: "Select all records on this page" }) as HTMLInputElement).disabled).toBe(true);
  fireEvent.click(screen.getByRole("button", { name: "Refresh records" }));
  await screen.findByText(id(1));
  const action = screen.getByRole("button", { name: `Actions for ${id(1)}` });
  action.focus();
  fireEvent.click(action);
  expect(action.getAttribute("aria-expanded")).toBe("true");
  expect(screen.getByRole("button", { name: "Delete" })).toBeTruthy();
  fireEvent.keyDown(action, { key: "Escape" });
  expect(action.getAttribute("aria-expanded")).toBe("false");
  fireEvent.click(action);
  fireEvent.click(screen.getByRole("button", { name: "Edit" }));
  const dialog = screen.getByRole("dialog", { name: "Edit Bin instance" });
  expect(within(dialog).getByRole("link", { name: "Consumer view" }).getAttribute("href")).toBe(`/trace/${id(1)}`);
  expect(await within(dialog).findByText("This object type has no fields to edit.")).toBeTruthy();
  fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
  expect(document.activeElement).toBe(action);
});

it("deletes an instance after confirmation and removes it from both the table and print selection", async () => {
  fetchRecords.mockResolvedValue(rows(1));
  const changed = jest.fn();
  render(<ObjectRecordsTable onCreate={jest.fn()} onRecordChanged={changed} client={client} typeId="bins" name="Bin" />);
  fireEvent.click(await screen.findByRole("checkbox", { name: `Select ${id(1)}` }));
  fireEvent.click(screen.getByRole("button", { name: `Actions for ${id(1)}` }));
  fireEvent.click(screen.getByRole("button", { name: "Delete" }));
  const dialog = within(screen.getByRole("alertdialog", { name: "Delete Bin instance?" }));
  expect(deleteObjectRecord).not.toHaveBeenCalled();
  fireEvent.click(dialog.getByRole("button", { name: "Yes, delete" }));
  expect(await screen.findByText("No Bin instances yet.")).toBeTruthy();
  expect(deleteObjectRecord).toHaveBeenCalledWith(client, "bins", id(1));
  expect(screen.getByRole("button", { name: "Print QR" })).toHaveProperty("disabled", true);
  expect(changed).toHaveBeenCalledWith("delete");
});
