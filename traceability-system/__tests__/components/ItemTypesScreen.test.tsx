/**
 * @jest-environment jsdom
 */
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import ItemTypesScreen from "@/components/ItemTypesScreen";
import ObjectRecordsTable from "@/components/ObjectRecordsTable";
import * as itemTypes from "@/lib/itemTypes";

jest.mock("@/lib/itemTypes", () => ({
  ...jest.requireActual("@/lib/itemTypes"),
  listItemTypes: jest.fn(),
  deleteItemType: jest.fn(),
}));
jest.mock("@/components/ObjectRecordsTable", () => ({
  __esModule: true,
  default: jest.fn(({ typeId, name }: { typeId: string; name: string }) => (
    <div data-testid="records">{name}:{typeId}</div>
  )),
}));
const lib = jest.mocked(itemTypes);
const client = {} as never;

const BIN: itemTypes.ItemTypeSummary = {
  id: "bin",
  name: "Bin",
  childTypeId: null,
  fields: [
    { id: "f1", label: "Harvest Date", field_type: "date", required: true, is_public: true },
    { id: "f2", label: "Weight (lbs)", field_type: "number", required: false, is_public: false },
  ],
  itemCount: 4,
};
const TRUCK: itemTypes.ItemTypeSummary = { id: "truck", name: "Truck", childTypeId: "bin", fields: [], itemCount: 0 };

beforeEach(() => {
  jest.resetAllMocks();
  jest.mocked(ObjectRecordsTable).mockImplementation(({ typeId, name }) => (
    <div data-testid="records">{name}:{typeId}</div>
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

it("preserves field metadata, counts, containment, creation/edit routes and Back", async () => {
  const onBack = jest.fn();
  render(<ItemTypesScreen client={client} onBack={onBack} />);
  expect((await screen.findByRole("button", { name: "Bin" })).getAttribute("aria-pressed")).toBe("true");
  fireEvent.click(screen.getByText("Object details: Bin"));
  expect(screen.getByText("2 fields · 4 registered")).toBeTruthy();
  const chips = within(screen.getByRole("list", { name: "Bin fields" })).getAllByRole("listitem");
  expect(chips.map((c) => c.textContent)).toEqual(["Harvest Date * · Date · public", "Weight (lbs) · Number"]);
  const edit = screen.getByRole("link", { name: "Edit Object" });
  expect(edit.getAttribute("href")).toBe("/admin/item-types/bin");
  expect(screen.getByRole("button", { name: /Delete Object/ }).nextElementSibling).toBe(edit);
  expect(screen.getByRole("link", { name: "+ Add object" }).getAttribute("href")).toBe("/admin/item-types/new");
  expect(screen.getByTestId("records").textContent).toBe("Bin:bin");
  await selectTruck();
  expect(screen.getByText("0 fields · 0 registered · contains Bin")).toBeTruthy();
  expect(screen.getByRole("link", { name: "Edit Object" }).getAttribute("href")).toBe("/admin/item-types/truck");
  expect(screen.getByTestId("records").textContent).toBe("Truck:truck");
  fireEvent.click(screen.getByRole("button", { name: "Back" }));
  expect(onBack).toHaveBeenCalled();
});

it("deletes an unused type after asking", async () => {
  lib.deleteItemType.mockResolvedValue(undefined);
  render(<ItemTypesScreen client={client} />);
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
  render(<ItemTypesScreen client={client} />);
  await screen.findByRole("button", { name: "Bin" });
  fireEvent.click(screen.getByRole("button", { name: /Delete Object/ }));
  const dialog = screen.getByRole("alertdialog");
  expect(dialog.textContent).toBe(`${count} item${count === 1 ? " was" : "s were"} registered as Bin, so it can't be deleted. Remove those items first.OK`);
  expect(within(dialog).queryByRole("button", { name: "Yes, delete" })).toBeNull();
  fireEvent.click(within(dialog).getByRole("button", { name: "OK" }));
  expect(screen.queryByRole("alertdialog")).toBeNull();
  expect(lib.deleteItemType).not.toHaveBeenCalled();
});

it("keeps a failed deletion recoverable and retries the same selected object", async () => {
  lib.deleteItemType.mockRejectedValueOnce(new Error("Only admins can delete item types.")).mockResolvedValueOnce(undefined);
  render(<ItemTypesScreen client={client} />);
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
  render(<ItemTypesScreen client={client} />);
  expect(await screen.findByText(/No item types yet/)).toBeTruthy();
  expect((screen.getByRole("button", { name: /Delete Object/ }) as HTMLButtonElement).disabled).toBe(true);
  expect((screen.getByRole("button", { name: "Edit Object" }) as HTMLButtonElement).disabled).toBe(true);
  expect(ObjectRecordsTable).not.toHaveBeenCalled();
  expect(screen.getByRole("link", { name: "+ Add object" }).getAttribute("href")).toBe("/admin/item-types/new");
});

it("shows load failures and Retry recovers without changing any object", async () => {
  lib.listItemTypes.mockRejectedValueOnce("JWT expired").mockResolvedValueOnce([BIN]);
  render(<ItemTypesScreen client={client} />);
  expect(await screen.findByRole("alert")).toHaveProperty("textContent", "JWT expired");
  fireEvent.click(screen.getByRole("button", { name: "Retry objects" }));
  await screen.findByRole("button", { name: "Bin" });
  expect(screen.queryByRole("alert")).toBeNull();
  expect(lib.deleteItemType).not.toHaveBeenCalled();
});

it("does not send duplicate delete requests while confirmation is pending", async () => {
  const deletion = deferred<void>();
  lib.deleteItemType.mockReturnValueOnce(deletion.promise);
  render(<ItemTypesScreen client={client} />);
  await selectTruck();
  fireEvent.click(screen.getByRole("button", { name: /Delete Object/ }));
  const confirm = screen.getByRole("button", { name: "Yes, delete" });
  fireEvent.click(confirm);
  fireEvent.click(confirm);
  expect(lib.deleteItemType).toHaveBeenCalledTimes(1);
  expect((screen.getByRole("button", { name: "Cancel" }) as HTMLButtonElement).disabled).toBe(true);
  lib.listItemTypes.mockResolvedValueOnce([BIN]);
  await act(async () => deletion.resolve());
  expect(screen.getByRole("status").textContent).toBe("Deleted Truck.");
});

it("does not repeat a successful deletion when the subsequent reload fails", async () => {
  lib.deleteItemType.mockResolvedValue(undefined);
  render(<ItemTypesScreen client={client} />);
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
  render(<ItemTypesScreen client={client} />);
  await screen.findByRole("button", { name: "Bin" });
  fireEvent.click(screen.getByRole("button", { name: /Delete Object/ }));
  await selectTruck();
  expect(screen.queryByRole("alertdialog")).toBeNull();
  expect(lib.deleteItemType).not.toHaveBeenCalled();
});

it("ignores an old client's late response", async () => {
  const old = deferred<itemTypes.ItemTypeSummary[]>();
  lib.listItemTypes.mockReturnValueOnce(old.promise).mockResolvedValueOnce([TRUCK]);
  const { rerender } = render(<ItemTypesScreen client={client} />);
  rerender(<ItemTypesScreen client={{} as never} />);
  await screen.findByRole("button", { name: "Truck" });
  await act(async () => old.resolve([BIN]));
  expect(screen.queryByRole("button", { name: "Bin" })).toBeNull();
  expect(screen.getByTestId("records").textContent).toBe("Truck:truck");
});

it("ignores a pending load's rejection after unmount", async () => {
  const old = deferred<itemTypes.ItemTypeSummary[]>();
  lib.listItemTypes.mockReturnValueOnce(old.promise);
  const { unmount } = render(<ItemTypesScreen client={client} />);
  unmount();
  await act(async () => old.reject(new Error("Late load failure")));
  expect(screen.queryByRole("alert")).toBeNull();
});
