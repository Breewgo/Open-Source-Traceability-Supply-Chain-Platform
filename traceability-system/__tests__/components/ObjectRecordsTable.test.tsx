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
const tableProps = { client, typeId: "bins", name: "Bin", userId: "u1", fields: [{ key: "name", label: "Name" }], onCreate: jest.fn() };
const id = (number: number) => `00000000-0000-0000-0000-${String(number).padStart(12, "0")}`;
const binName = (number: number) => `Orchard bin ${number}`;
const selectionName = (number: number) => `Select ${binName(number)}`;
const record = (number: number): ObjectRecordDetails => ({
  id: id(number), created_at: "2026-11-06T18:00:00+00:00", data: { name: binName(number) },
});
const rows = (count: number) => Array.from({ length: count }, (_, index) => record(index + 1));
const findRowCheckbox = (number: number) => screen.findByRole("checkbox", { name: selectionName(number) });
const showColumnOptions = () => fireEvent.click(screen.getByText("Columns"));
const originalCreateUrl = Object.getOwnPropertyDescriptor(URL, "createObjectURL");
const originalRevokeUrl = Object.getOwnPropertyDescriptor(URL, "revokeObjectURL");

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
}

beforeEach(() => {
  jest.resetAllMocks();
  localStorage.clear();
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

it("offers real identifiers as optional columns and bounds pagination", async () => {
  render(<ObjectRecordsTable {...tableProps} />);
  expect(screen.getByText("Loading records…")).toBeTruthy();
  expect((screen.getByRole("button", { name: "Export" }) as HTMLButtonElement).disabled).toBe(true);
  await screen.findByRole("table", { name: "Registered Bin records" });
  expect(fetchRecords).toHaveBeenCalledWith(client, "bins", expect.any(AbortSignal));
  expect(screen.queryByRole("columnheader", { name: "Bin ID" })).toBeNull();
  expect(screen.queryByRole("columnheader", { name: "UUID" })).toBeNull();
  showColumnOptions();
  fireEvent.click(screen.getByRole("checkbox", { name: "Bin ID" }));
  fireEvent.click(screen.getByRole("checkbox", { name: "UUID" }));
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
  render(<ObjectRecordsTable {...tableProps} />);
  fireEvent.click(await findRowCheckbox(1));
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
  expect((screen.getByRole("checkbox", { name: selectionName(1) }) as HTMLInputElement).checked).toBe(false);
});

it("displays each record's creation time in the Created column", async () => {
  fetchRecords.mockResolvedValue([
    { ...record(1), created_at: "2026-11-06T18:00:00+00:00" },
    { ...record(2), created_at: "2026-11-07T21:30:00+00:00" },
  ]);
  render(<ObjectRecordsTable {...tableProps} />);
  const table = await screen.findByRole("table", { name: "Registered Bin records" });
  expect(within(table).getAllByRole("columnheader").map((header) => header.textContent)).toEqual([
    "", "Name", "Created", "Actions",
  ]);
  const firstRow = (await findRowCheckbox(1)).closest("tr")!;
  const secondRow = (await findRowCheckbox(2)).closest("tr")!;
  const firstTime = within(firstRow).getAllByRole("cell")[2].querySelector("time")!;
  const secondTime = within(secondRow).getAllByRole("cell")[2].querySelector("time")!;
  expect(firstTime.dateTime).toBe("2026-11-06T18:00:00+00:00");
  expect(secondTime.dateTime).toBe("2026-11-07T21:30:00+00:00");
  expect(firstTime.textContent).not.toBe("");
  expect(firstTime.textContent).not.toBe("Invalid Date");
  expect(secondTime.textContent).not.toBe(firstTime.textContent);
});

it("filters case-insensitively, resets page/selection and handles zero matches", async () => {
  fetchRecords.mockResolvedValue([{ ...record(8), id: "abcdefab-0000-0000-0000-000000000001" }, ...rows(7)]);
  render(<ObjectRecordsTable {...tableProps} />);
  fireEvent.click(await findRowCheckbox(1));
  fireEvent.click(screen.getByRole("button", { name: "Next page" }));
  fireEvent.change(screen.getByRole("searchbox", { name: "Search records" }), { target: { value: " ABCDEFAB " } });
  expect(screen.getByText("Showing 1–1 of 1 records")).toBeTruthy();
  expect(screen.getByRole("checkbox", { name: selectionName(8) })).toBeTruthy();
  expect((screen.getByRole("button", { name: "Print QR" }) as HTMLButtonElement).disabled).toBe(true);
  fireEvent.change(screen.getByRole("searchbox"), { target: { value: "missing" } });
  expect(screen.getByText("No records match your search.").closest("td")?.colSpan).toBe(4);
  expect(screen.getByText("Showing 0–0 of 0 records")).toBeTruthy();
  expect((screen.getByRole("button", { name: "Export" }) as HTMLButtonElement).disabled).toBe(true);
});

it("exports selected records across pages and releases the download resource", async () => {
  render(<ObjectRecordsTable {...tableProps} />);
  fireEvent.click(await findRowCheckbox(1));
  fireEvent.click(screen.getByRole("button", { name: "Next page" }));
  fireEvent.click(screen.getByRole("checkbox", { name: selectionName(7) }));
  fireEvent.click(screen.getByRole("button", { name: "Export" }));
  expect(await exportedText()).toBe(`"Bin ID","UUID"\r\n"00000001","${id(1)}"\r\n"00000007","${id(7)}"`);
  expect(HTMLAnchorElement.prototype.click).toHaveBeenCalledTimes(1);
  expect(document.querySelector('a[download]')).toBeNull();
  await waitFor(() => expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:object-export"));
});

it("exports all filtered records when there is no explicit selection", async () => {
  render(<ObjectRecordsTable {...tableProps} />);
  await findRowCheckbox(1);
  fireEvent.change(screen.getByRole("searchbox"), { target: { value: "00000007" } });
  fireEvent.click(screen.getByRole("button", { name: "Export" }));
  expect(await exportedText()).toBe(`"Bin ID","UUID"\r\n"00000007","${id(7)}"`);
  await waitFor(() => expect(URL.revokeObjectURL).toHaveBeenCalledTimes(1));
});

it("clears selection and pagination on refresh even when the server returns the same array", async () => {
  const sameArray = rows(7);
  fetchRecords.mockResolvedValue(sameArray);
  render(<ObjectRecordsTable {...tableProps} />);
  fireEvent.click(await findRowCheckbox(1));
  fireEvent.click(screen.getByRole("button", { name: "Next page" }));
  fireEvent.click(screen.getByRole("button", { name: "Refresh records" }));
  await screen.findByText("Showing 1–5 of 7 records");
  expect((screen.getByRole("checkbox", { name: selectionName(1) }) as HTMLInputElement).checked).toBe(false);
  expect((screen.getByRole("button", { name: "Print QR" }) as HTMLButtonElement).disabled).toBe(true);
});

it("hides old rows on a category change and ignores a late response from the old category", async () => {
  const old = deferred<ObjectRecordDetails[]>();
  fetchRecords.mockReturnValueOnce(old.promise).mockResolvedValueOnce([{ ...record(50), data: { name: "Delivery Truck" } }]);
  const { rerender } = render(<ObjectRecordsTable {...tableProps} />);
  const oldSignal = fetchRecords.mock.calls[0][2]!;
  rerender(<ObjectRecordsTable {...tableProps} typeId="trucks" name="Truck" />);
  expect(oldSignal.aborted).toBe(true);
  await screen.findByRole("checkbox", { name: "Select Delivery Truck" });
  await act(async () => old.resolve([record(1)]));
  expect(screen.queryByRole("checkbox", { name: selectionName(1) })).toBeNull();
  expect(screen.getByRole("checkbox", { name: "Select Delivery Truck" })).toBeTruthy();
});

it("clears visible data on a client change and never shows a rejected stale load", async () => {
  const otherClient = {} as never;
  const pending = deferred<ObjectRecordDetails[]>();
  fetchRecords.mockResolvedValueOnce(rows(1)).mockReturnValueOnce(pending.promise);
  const { rerender, unmount } = render(<ObjectRecordsTable {...tableProps} />);
  await findRowCheckbox(1);
  rerender(<ObjectRecordsTable {...tableProps} client={otherClient} />);
  expect(screen.queryByRole("checkbox", { name: selectionName(1) })).toBeNull();
  const signal = fetchRecords.mock.calls[1][2]!;
  unmount();
  expect(signal.aborted).toBe(true);
  await act(async () => pending.resolve(rows(2)));
  expect(screen.queryByRole("table")).toBeNull();
});

it("shows a failed load and lets Retry recover without old rows or selection", async () => {
  fetchRecords.mockRejectedValueOnce("Offline").mockResolvedValueOnce(rows(1));
  render(<ObjectRecordsTable {...tableProps} />);
  expect(await screen.findByRole("alert")).toHaveProperty("textContent", "Offline");
  expect(screen.queryByRole("table")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Retry records" }));
  await findRowCheckbox(1);
  expect(screen.queryByRole("alert")).toBeNull();
});

it("provides an empty state, registration and a UUID-labelled record menu for a type without fields", async () => {
  fetchRecords.mockResolvedValueOnce([]).mockResolvedValueOnce([{ ...record(1), data: {} }]);
  const onCreate = jest.fn();
  render(<ObjectRecordsTable {...tableProps} fields={[]} onCreate={onCreate} />);
  expect((await screen.findByText("No Bin instances yet.")).closest("td")?.colSpan).toBe(3);
  fireEvent.click(screen.getByRole("button", { name: "+ Create instance" }));
  expect(onCreate).toHaveBeenCalledTimes(1);
  expect((screen.getByRole("checkbox", { name: "Select all records on this page" }) as HTMLInputElement).disabled).toBe(true);
  fireEvent.click(screen.getByRole("button", { name: "Refresh records" }));
  await screen.findByRole("checkbox", { name: `Select ${id(1)}` });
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
  render(<ObjectRecordsTable {...tableProps} onRecordChanged={changed} />);
  fireEvent.click(await findRowCheckbox(1));
  fireEvent.click(screen.getByRole("button", { name: `Actions for ${binName(1)}` }));
  fireEvent.click(screen.getByRole("button", { name: "Delete" }));
  const dialog = within(screen.getByRole("alertdialog", { name: "Delete Bin instance?" }));
  expect(deleteObjectRecord).not.toHaveBeenCalled();
  fireEvent.click(dialog.getByRole("button", { name: "Yes, delete" }));
  expect(await screen.findByText("No Bin instances yet.")).toBeTruthy();
  expect(deleteObjectRecord).toHaveBeenCalledWith(client, "bins", id(1));
  expect(screen.getByRole("button", { name: "Print QR" })).toHaveProperty("disabled", true);
  expect(changed).toHaveBeenCalledWith("delete");
});

it("uses the UUID for a record without a name field value in a table with named records", async () => {
  fetchRecords.mockResolvedValue([{ ...record(1), data: {} }, record(2)]);
  render(<ObjectRecordsTable {...tableProps} />);
  expect(await screen.findByRole("checkbox", { name: `Select ${id(1)}` })).toBeTruthy();
  expect(screen.getByRole("checkbox", { name: selectionName(2) })).toBeTruthy();
});

it("shows names by default, searches hidden values, and saves each account's choices per object type", async () => {
  const fields = [{ key: "weight", label: "Weight" }, { key: "bin_name", label: "Bin Name" }];
  fetchRecords.mockResolvedValue([
    { ...record(1), data: { bin_name: "North Orchard", weight: 0, plate: "FARM-01" } },
    { ...record(2), data: { bin_name: "South Orchard", weight: 100, plate: "FARM-02" } },
  ]);
  const { rerender } = render(<ObjectRecordsTable {...tableProps} fields={fields} />);
  expect(await screen.findByRole("cell", { name: "North Orchard" })).toBeTruthy();
  expect(screen.queryByRole("columnheader", { name: "Weight" })).toBeNull();
  showColumnOptions();
  fireEvent.click(screen.getByRole("checkbox", { name: "Bin Name" }));
  fireEvent.click(screen.getByRole("checkbox", { name: "Weight" }));
  fireEvent.change(screen.getByRole("searchbox"), { target: { value: " NORTH " } });
  expect(screen.getByRole("cell", { name: "0" })).toBeTruthy();
  expect(screen.queryByRole("cell", { name: "100" })).toBeNull();
  expect(screen.getByRole("checkbox", { name: "Select North Orchard" })).toBeTruthy();
  expect(screen.getByRole("button", { name: "Actions for North Orchard" })).toBeTruthy();
  rerender(<ObjectRecordsTable {...tableProps} name="Truck" typeId="trucks" fields={[{ key: "plate", label: "License Plate" }]} />);
  expect(await screen.findByRole("cell", { name: "FARM-01" })).toBeTruthy();
  expect(screen.queryByRole("columnheader", { name: "Weight" })).toBeNull();
  rerender(<ObjectRecordsTable {...tableProps} fields={fields} />);
  expect(await screen.findByRole("columnheader", { name: "Weight" })).toBeTruthy();
  expect(screen.queryByRole("columnheader", { name: "Bin Name" })).toBeNull();
  rerender(<ObjectRecordsTable {...tableProps} userId="u2" fields={fields} />);
  expect(screen.getByRole("columnheader", { name: "Bin Name" })).toBeTruthy();
  expect(screen.queryByRole("columnheader", { name: "Weight" })).toBeNull();
});

it("prints consumer QR labels and links Route records to their consumer page", async () => {
  const routeRecord = { ...record(1), data: { route_name: "Merced delivery" } };
  fetchRecords.mockResolvedValue([routeRecord]);
  render(<ObjectRecordsTable {...tableProps} typeId="routes" name="Route"
    fields={[{ key: "route_name", label: "Route Name" }]} />);

  const action = await screen.findByRole("button", { name: "Actions for Merced delivery" });
  const printQr = screen.getByRole("button", { name: "Print QR" });
  expect(printQr).toBeTruthy();
  fireEvent.click(await screen.findByRole("checkbox", { name: "Select Merced delivery" }));
  expect((screen.getByRole("button", { name: "Print QR" }) as HTMLButtonElement).disabled).toBe(false);
  fireEvent.click(action);
  expect(screen.getByRole("link", { name: "View consumer page" }).getAttribute("href"))
    .toBe(`/trace/${routeRecord.id}`);
});

it("applies column choices for the visit if the browser blocks permanent storage", async () => {
  jest.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new DOMException("Blocked", "SecurityError"); });
  jest.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new DOMException("Blocked", "SecurityError"); });
  render(<ObjectRecordsTable {...tableProps} />);
  await findRowCheckbox(1);
  showColumnOptions();
  fireEvent.click(screen.getByRole("checkbox", { name: "UUID" }));
  expect(screen.getByRole("columnheader", { name: "UUID" })).toBeTruthy();
  expect(screen.getByText("Column choices apply during this visit.")).toBeTruthy();
});
