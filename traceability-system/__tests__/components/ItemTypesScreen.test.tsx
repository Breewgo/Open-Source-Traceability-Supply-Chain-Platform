/**
 * @jest-environment jsdom
 */
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import ItemTypesScreen from "@/components/ItemTypesScreen";
import * as itemTypes from "@/lib/itemTypes";

jest.mock("@/lib/itemTypes", () => ({
  ...jest.requireActual("@/lib/itemTypes"),
  listItemTypes: jest.fn(),
  deleteItemType: jest.fn(),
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
  lib.listItemTypes.mockResolvedValue([BIN, TRUCK]);
});

it("lists types with their fields, counts and what they contain", async () => {
  const onBack = jest.fn();
  render(<ItemTypesScreen client={client} onBack={onBack} />);
  expect(await screen.findByText("Bin")).toBeTruthy();
  expect(screen.getByText("2 fields · 4 registered")).toBeTruthy();
  expect(screen.getByText("0 fields · 0 registered · contains Bin")).toBeTruthy();
  const chips = within(screen.getByRole("list", { name: "Bin fields" })).getAllByRole("listitem");
  expect(chips.map((c) => c.textContent)).toEqual(["Harvest Date * · Date · public", "Weight (lbs) · Number"]);
  expect(screen.getByRole("link", { name: "Edit Bin" }).getAttribute("href")).toBe("/admin/item-types/bin");
  expect(screen.getByRole("link", { name: "+ New type" }).getAttribute("href")).toBe("/admin/item-types/new");
  fireEvent.click(screen.getByRole("button", { name: "Back to Management" }));
  expect(onBack).toHaveBeenCalled();
});

it("deletes an unused type after asking", async () => {
  lib.deleteItemType.mockResolvedValue(undefined);
  render(<ItemTypesScreen client={client} />);
  fireEvent.click(await screen.findByRole("button", { name: "Delete Truck" }));
  const dialog = screen.getByRole("alertdialog", { name: "Delete Truck?" });
  fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
  expect(lib.deleteItemType).not.toHaveBeenCalled();

  fireEvent.click(screen.getByRole("button", { name: "Delete Truck" }));
  lib.listItemTypes.mockResolvedValue([BIN]);
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Yes, delete" })));
  expect(lib.deleteItemType).toHaveBeenCalledWith(client, "truck", "Truck");
  expect(screen.getByRole("status").textContent).toBe("Deleted Truck.");
  expect(screen.queryByText("Truck")).toBeNull();
});

it("explains why a type in use can't be deleted", async () => {
  render(<ItemTypesScreen client={client} />);
  fireEvent.click(await screen.findByRole("button", { name: "Delete Bin" }));
  const dialog = screen.getByRole("alertdialog");
  expect(dialog.textContent).toMatch(/4 items were registered as Bin, so it can't be deleted/);
  expect(within(dialog).queryByRole("button", { name: "Yes, delete" })).toBeNull();
  fireEvent.click(within(dialog).getByRole("button", { name: "OK" }));
  expect(screen.queryByRole("alertdialog")).toBeNull();
});

it("shows delete and load errors", async () => {
  lib.deleteItemType.mockRejectedValue(new Error("Only admins can delete item types."));
  render(<ItemTypesScreen client={client} />);
  fireEvent.click(await screen.findByRole("button", { name: "Delete Truck" }));
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Yes, delete" })));
  expect(screen.getByRole("alert").textContent).toBe("Only admins can delete item types.");
});

it("shows an empty state and load failures", async () => {
  lib.listItemTypes.mockResolvedValueOnce([]);
  const { unmount } = render(<ItemTypesScreen client={client} />);
  expect(await screen.findByText(/No item types yet/)).toBeTruthy();
  unmount();
  lib.listItemTypes.mockRejectedValueOnce(new Error("JWT expired"));
  render(<ItemTypesScreen client={client} />);
  expect(await screen.findByText("JWT expired")).toBeTruthy();
});
