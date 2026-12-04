/**
 * @jest-environment jsdom
 */
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import ItemTypesScreen from "@/components/ItemTypesScreen";
import ObjectRecordsTable from "@/components/ObjectRecordsTable";
import * as itemTypes from "@/lib/itemTypes";
import "../helpers/modalDialog";

jest.mock("@/lib/itemTypes", () => ({
  ...jest.requireActual("@/lib/itemTypes"),
  listItemTypes: jest.fn(),
  deleteItemType: jest.fn(),
  loadItemType: jest.fn(),
  saveItemType: jest.fn(),
}));
jest.mock("@/components/ObjectRecordsTable", () => ({
  __esModule: true,
  default: jest.fn(({ typeId, name }: { typeId: string; name: string }) => (
    <div data-testid="records">{name}:{typeId}</div>
  )),
}));
jest.mock("@/components/RegisterItem", () => ({
  __esModule: true,
  default: ({ dialog }: { dialog: { type: { name: string }; onRegistered: () => void } }) => (
    <button type="button" onClick={dialog.onRegistered}>Register {dialog.type.name}</button>
  ),
}));
const lib = jest.mocked(itemTypes);
const client = {} as never;

const BIN: itemTypes.ItemTypeSummary = {
  id: "bin",
  name: "Bin",
  childTypeId: null,
  fields: [
    { id: "f1", key: "harvest_date", label: "Harvest Date", field_type: "date", required: true, is_public: true },
    { id: "f2", key: "weight_lbs", label: "Weight (lbs)", field_type: "number", required: false, is_public: false },
  ],
  itemCount: 4,
};
const TRUCK: itemTypes.ItemTypeSummary = { id: "truck", name: "Truck", childTypeId: "bin", fields: [], itemCount: 0 };

beforeEach(() => {
  jest.resetAllMocks();
  jest.mocked(ObjectRecordsTable).mockImplementation(({ typeId, name, onCreate, onRecordChanged }) => (
    <>
      <div data-testid="records">{name}:{typeId}</div>
      <button type="button" onClick={onCreate}>Create instance</button>
      <button type="button" onClick={() => onRecordChanged?.("delete")}>Delete instance</button>
    </>
  ));
  lib.listItemTypes.mockResolvedValue([
    { ...BIN, fields: BIN.fields.map((field) => ({ ...field })) }, { ...TRUCK },
  ]);
});

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (cause: unknown) => void;
  const promise = new Promise<T>((done, fail) => { resolve = done; reject = fail; });
  return { promise, resolve, reject };
}

async function selectTruck() {
  fireEvent.click(await screen.findByRole("button", { name: "Truck" }));
}

it("preserves field metadata, counts, containment, form actions and Back", async () => {
  const onBack = jest.fn();
  render(<ItemTypesScreen companyId="co-1" userId="u1" client={client} onBack={onBack} />);
  expect((await screen.findByRole("button", { name: "Bin" })).getAttribute("aria-pressed")).toBe("true");
  fireEvent.click(screen.getByText("Object details: Bin"));
  expect(screen.getByText("2 fields · 4 registered")).toBeTruthy();
  const chips = within(screen.getByRole("list", { name: "Bin fields" })).getAllByRole("listitem");
  expect(chips.map((c) => c.textContent)).toEqual(["Harvest Date * · Date · public", "Weight (lbs) · Number"]);
  const edit = screen.getByRole("button", { name: "Edit Object" });
  expect(screen.getByRole("button", { name: /Delete Object/ }).nextElementSibling).toBe(edit);
  expect((screen.getByRole("button", { name: "+ Add object" }) as HTMLButtonElement).disabled).toBe(false);
  expect(screen.getByTestId("records").textContent).toBe("Bin:bin");
  expect(jest.mocked(ObjectRecordsTable).mock.lastCall?.[0]).toMatchObject({ userId: "u1", fields: BIN.fields });
  await selectTruck();
  expect(screen.getByText("0 fields · 0 registered · contains Bin")).toBeTruthy();
  expect((screen.getByRole("button", { name: "Edit Object" }) as HTMLButtonElement).disabled).toBe(false);
  expect(screen.getByTestId("records").textContent).toBe("Truck:truck");
  fireEvent.click(screen.getByRole("button", { name: "Back" }));
  expect(onBack).toHaveBeenCalled();
});

it("follows the Field hierarchy and then the processing containers without repeating Line", async () => {
  const relationships = [
    ["Bin", "Line"], ["Block", "Line"], ["Factory", "Packing House"], ["Field", "Block"],
    ["Line", null], ["Packing House", "Truck"], ["Tractor", "Bin"], ["Truck", "Tractor"],
  ] as const;
  lib.listItemTypes.mockResolvedValueOnce(relationships.map(([name, childTypeId]) => ({ ...BIN, name, id: name, childTypeId })));
  render(<ItemTypesScreen companyId="co-1" userId="u1" client={client} />);
  await screen.findByRole("button", { name: "Factory" });
  const buttons = within(screen.getByRole("group", { name: "Objects" })).getAllByRole("button");
  expect(buttons.map((button) => button.textContent)).toEqual(["Field", "Block", "Line", "Bin", "Tractor", "Truck", "Packing House", "Factory"]);
  expect(buttons[0].getAttribute("aria-pressed")).toBe("true");
});

it("opens the builder without fetching the catalog again and restores focus on Escape", async () => {
  render(<ItemTypesScreen companyId="co-1" userId="u1" client={client} />);
  await selectTruck();
  const records = screen.getByTestId("records");
  const add = screen.getByRole("button", { name: "+ Add object" });
  add.focus();
  fireEvent.click(add);
  const dialog = within(screen.getByRole("dialog", { name: "Add object type" }));
  expect(dialog.getByRole("option", { name: "Bin" })).toBeTruthy();
  expect(document.activeElement).toBe(dialog.getByRole("heading", { name: "Add object type" }));
  expect(lib.listItemTypes).toHaveBeenCalledTimes(1);
  fireEvent(screen.getByRole("dialog"), new Event("cancel", { cancelable: true }));
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(document.activeElement).toBe(add);
  expect(screen.getByTestId("records")).toBe(records);
  expect(lib.saveItemType).not.toHaveBeenCalled();
});

it("edits the selected type, retains its draft on failure, and refreshes the mounted table after saving", async () => {
  lib.loadItemType.mockResolvedValue({ id: "truck", name: "Truck", childTypeId: "bin", fields: [] });
  lib.saveItemType.mockRejectedValueOnce(new Error("Network unavailable")).mockResolvedValueOnce(undefined);
  render(<ItemTypesScreen companyId="co-1" userId="u1" client={client} />);
  await selectTruck();
  const records = screen.getByTestId("records");
  fireEvent.click(screen.getByRole("button", { name: "Edit Object" }));
  const dialog = within(screen.getByRole("dialog", { name: "Edit object type" }));
  fireEvent.change(await dialog.findByLabelText("Name"), { target: { value: "Delivery Truck" } });
  fireEvent.click(dialog.getByRole("button", { name: "+ Add field" }));
  fireEvent.change(dialog.getByLabelText("Label"), { target: { value: "Plate" } });
  fireEvent.click(dialog.getByRole("button", { name: "Save" }));
  expect(await dialog.findByRole("alert")).toHaveProperty("textContent", "Network unavailable");
  expect(dialog.getByLabelText("Name")).toHaveProperty("value", "Delivery Truck");
  lib.listItemTypes.mockResolvedValueOnce([BIN, { ...TRUCK, name: "Delivery Truck" }]);
  fireEvent.click(dialog.getByRole("button", { name: "Save" }));
  expect(await screen.findByRole("button", { name: "Delivery Truck" })).toHaveProperty("ariaPressed", "true");
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(screen.getByTestId("records")).toBe(records);
  expect(lib.loadItemType).toHaveBeenCalledWith(client, "truck");
  expect(lib.listItemTypes).toHaveBeenCalledTimes(2);
});

it("deletes an unused type after asking", async () => {
  lib.deleteItemType.mockResolvedValue(undefined);
  render(<ItemTypesScreen companyId="co-1" userId="u1" client={client} />);
  await selectTruck();
  fireEvent.click(screen.getByRole("button", { name: /Delete Object/ }));
  const dialog = screen.getByRole("alertdialog", { name: "Delete Truck?" });
  fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
  expect(lib.deleteItemType).not.toHaveBeenCalled();

  fireEvent.click(screen.getByRole("button", { name: /Delete Object/ }));
  lib.listItemTypes.mockResolvedValue([BIN]);
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Yes, delete" })));
  expect(lib.deleteItemType).toHaveBeenCalledWith(client, "truck", "Truck");
  expect(screen.getByRole("status").textContent).toBe("Deleted Truck.");
  await waitFor(() => expect(screen.queryByRole("button", { name: "Truck" })).toBeNull());
});

it.each([1, 4])("blocks deletion of an object with %i registered items", async (count) => {
  lib.listItemTypes.mockResolvedValue([{ ...BIN, itemCount: count }]);
  render(<ItemTypesScreen companyId="co-1" userId="u1" client={client} />);
  await screen.findByRole("button", { name: "Bin" });
  fireEvent.click(screen.getByRole("button", { name: /Delete Object/ }));
  const dialog = screen.getByRole("alertdialog");
  expect(within(dialog).getByText(`${count} item${count === 1 ? " was" : "s were"} registered as Bin, so it can't be deleted. Remove those items first.`)).toBeTruthy();
  expect(within(dialog).queryByRole("button", { name: "Yes, delete" })).toBeNull();
  fireEvent.click(within(dialog).getByRole("button", { name: "OK" }));
  expect(screen.queryByRole("alertdialog")).toBeNull();
  expect(lib.deleteItemType).not.toHaveBeenCalled();
});

it("keeps a failed deletion recoverable and retries the same selected object", async () => {
  lib.deleteItemType.mockRejectedValueOnce(new Error("Only admins can delete item types.")).mockResolvedValueOnce(undefined);
  render(<ItemTypesScreen companyId="co-1" userId="u1" client={client} />);
  await selectTruck();
  fireEvent.click(screen.getByRole("button", { name: /Delete Object/ }));
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Yes, delete" })));
  expect(screen.getByRole("alert").textContent).toBe("Only admins can delete item types.");
  expect(screen.getByRole("alertdialog", { name: "Delete Truck?" })).toBeTruthy();
  expect((screen.getByRole("button", { name: "Yes, delete" }) as HTMLButtonElement).disabled).toBe(false);
  lib.listItemTypes.mockResolvedValueOnce([BIN]);
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Yes, delete" })));
  expect(lib.deleteItemType.mock.calls).toEqual([[client, "truck", "Truck"], [client, "truck", "Truck"]]);
  expect(screen.getByRole("status").textContent).toBe("Deleted Truck.");
});

it("does not invent object categories when none have been configured", async () => {
  lib.listItemTypes.mockResolvedValueOnce([]);
  render(<ItemTypesScreen companyId="co-1" userId="u1" client={client} />);
  expect(await screen.findByText(/No item types yet/)).toBeTruthy();
  expect((screen.getByRole("button", { name: /Delete Object/ }) as HTMLButtonElement).disabled).toBe(true);
  expect((screen.getByRole("button", { name: "Edit Object" }) as HTMLButtonElement).disabled).toBe(true);
  expect(ObjectRecordsTable).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "+ Add object" }));
  expect(screen.getByRole("dialog", { name: "Add object type" })).toBeTruthy();
});

it("shows load failures and Retry recovers without changing any object", async () => {
  lib.listItemTypes.mockRejectedValueOnce("JWT expired").mockResolvedValueOnce([BIN]);
  render(<ItemTypesScreen companyId="co-1" userId="u1" client={client} />);
  expect(await screen.findByRole("alert")).toHaveProperty("textContent", "JWT expired");
  fireEvent.click(screen.getByRole("button", { name: "Retry objects" }));
  await screen.findByRole("button", { name: "Bin" });
  expect(screen.queryByRole("alert")).toBeNull();
  expect(lib.deleteItemType).not.toHaveBeenCalled();
});

it("does not send duplicate delete requests while confirmation is pending", async () => {
  const deletion = deferred<void>();
  lib.deleteItemType.mockReturnValueOnce(deletion.promise);
  render(<ItemTypesScreen companyId="co-1" userId="u1" client={client} />);
  await selectTruck();
  fireEvent.click(screen.getByRole("button", { name: /Delete Object/ }));
  const confirm = screen.getByRole("button", { name: "Yes, delete" });
  fireEvent.click(confirm);
  fireEvent.click(confirm);
  expect(lib.deleteItemType).toHaveBeenCalledTimes(1);
  expect((screen.getByRole("button", { name: "Cancel" }) as HTMLButtonElement).disabled).toBe(true);
  const dialog = screen.getByRole("alertdialog");
  fireEvent(dialog, new Event("cancel", { cancelable: true }));
  expect(screen.getByRole("alertdialog")).toBe(dialog);
  lib.listItemTypes.mockResolvedValueOnce([BIN]);
  await act(async () => deletion.resolve());
  expect(screen.getByRole("status").textContent).toBe("Deleted Truck.");
});

it("does not repeat a successful deletion when the subsequent reload fails", async () => {
  lib.deleteItemType.mockResolvedValue(undefined);
  render(<ItemTypesScreen companyId="co-1" userId="u1" client={client} />);
  await selectTruck();
  lib.listItemTypes.mockRejectedValueOnce(new Error("Reload failed"));
  fireEvent.click(screen.getByRole("button", { name: /Delete Object/ }));
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Yes, delete" })));
  expect(screen.getByRole("status").textContent).toBe("Deleted Truck.");
  expect(screen.getByRole("alert").textContent).toBe("Reload failed");
  expect(screen.queryByRole("alertdialog")).toBeNull();
  lib.listItemTypes.mockResolvedValueOnce([BIN]);
  fireEvent.click(screen.getByRole("button", { name: "Retry objects" }));
  await screen.findByRole("button", { name: "Bin" });
  expect(lib.deleteItemType).toHaveBeenCalledTimes(1);
});

it("closes an old confirmation when another object is selected", async () => {
  render(<ItemTypesScreen companyId="co-1" userId="u1" client={client} />);
  await screen.findByRole("button", { name: "Bin" });
  fireEvent.click(screen.getByRole("button", { name: /Delete Object/ }));
  await selectTruck();
  expect(screen.queryByRole("alertdialog")).toBeNull();
  expect(lib.deleteItemType).not.toHaveBeenCalled();
});

it("ignores an old client's late response", async () => {
  const old = deferred<itemTypes.ItemTypeSummary[]>();
  lib.listItemTypes.mockReturnValueOnce(old.promise).mockResolvedValueOnce([TRUCK]);
  const { rerender } = render(<ItemTypesScreen companyId="co-1" userId="u1" client={client} />);
  rerender(<ItemTypesScreen companyId="co-1" userId="u1" client={{} as never} />);
  await screen.findByRole("button", { name: "Truck" });
  await act(async () => old.resolve([BIN]));
  expect(screen.queryByRole("button", { name: "Bin" })).toBeNull();
  expect(screen.getByTestId("records").textContent).toBe("Truck:truck");
});

it("ignores a pending load's rejection after unmount", async () => {
  const old = deferred<itemTypes.ItemTypeSummary[]>();
  lib.listItemTypes.mockReturnValueOnce(old.promise);
  const { unmount } = render(<ItemTypesScreen companyId="co-1" userId="u1" client={client} />);
  unmount();
  await act(async () => old.reject(new Error("Late load failure")));
  expect(screen.queryByRole("alert")).toBeNull();
});

it("refreshes the selected object's record list and count after registration", async () => {
  render(<ItemTypesScreen companyId="co-1" userId="u1" client={client} />);
  await selectTruck();
  const records = screen.getByTestId("records");
  fireEvent.click(screen.getByRole("button", { name: "Create instance" }));
  lib.listItemTypes.mockResolvedValueOnce([BIN, { ...TRUCK, itemCount: 1 }]);
  fireEvent.click(screen.getByRole("button", { name: "Register Truck" }));
  expect(await screen.findByText("0 fields · 1 registered · contains Bin")).toBeTruthy();
  expect(screen.getByTestId("records")).toBe(records);
  expect(jest.mocked(ObjectRecordsTable).mock.lastCall?.[0]).toMatchObject({ typeId: "truck", refreshVersion: 1 });
});

it("opens type removal after deleting its last instance and refreshing the count", async () => {
  lib.listItemTypes.mockResolvedValueOnce([{ ...BIN, itemCount: 1 }]).mockResolvedValueOnce([{ ...BIN, itemCount: 0 }]);
  render(<ItemTypesScreen companyId="co-1" userId="u1" client={client} />);
  fireEvent.click(await screen.findByRole("button", { name: "Delete instance" }));
  await screen.findByText("2 fields · 0 registered");
  fireEvent.click(screen.getByRole("button", { name: /Delete Object/ }));
  expect(screen.getByRole("button", { name: "Yes, delete" })).toBeTruthy();
  expect(jest.mocked(ObjectRecordsTable).mock.lastCall?.[0]).toMatchObject({ typeId: "bin", refreshVersion: 1 });
});
