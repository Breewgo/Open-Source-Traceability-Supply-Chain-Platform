/**
 * @jest-environment jsdom
 */
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import ItemTypeBuilder from "@/components/ItemTypeBuilder";
import * as itemTypes from "@/lib/itemTypes";

jest.mock("@/lib/itemTypes", () => ({
  ...jest.requireActual("@/lib/itemTypes"),
  listItemTypes: jest.fn(),
  loadItemType: jest.fn(),
  saveItemType: jest.fn(),
}));
const lib = jest.mocked(itemTypes);
const client = {} as never;

beforeEach(() => {
  jest.resetAllMocks();
  lib.listItemTypes.mockResolvedValue([
    { id: "bin", name: "Bin", childTypeId: null, fields: [], itemCount: 0 },
    { id: "truck", name: "Truck", childTypeId: "bin", fields: [], itemCount: 0 },
  ]);
});

const preview = () => within(screen.getByRole("complementary", { name: "Form preview" }));
const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

it("builds a new type and previews the form as it goes", async () => {
  const onDone = jest.fn();
  lib.saveItemType.mockResolvedValue(undefined);
  await act(async () => {
    render(<ItemTypeBuilder client={client} companyId="co-1" onDone={onDone} />);
  });
  expect(screen.getByRole("option", { name: "Truck" })).toBeTruthy();

  type("Name", "Juice Batch");
  expect(preview().getByText("Register Juice Batch")).toBeTruthy();
  fireEvent.change(screen.getByLabelText("Contains"), { target: { value: "truck" } });

  type("Label", "Batch Number");
  expect(screen.getByText("batch_number")).toBeTruthy(); // the key it will be saved under
  fireEvent.click(screen.getByLabelText("Required"));
  fireEvent.click(screen.getByLabelText("Show on the consumer page"));
  expect(preview().getByLabelText("Batch Number *")).toBeTruthy();

  fireEvent.click(screen.getByRole("button", { name: "+ Add field" }));
  const labels = screen.getAllByLabelText("Label");
  fireEvent.change(labels[1], { target: { value: "Press" } });
  fireEvent.change(screen.getAllByLabelText("Type")[1], { target: { value: "select" } });
  fireEvent.change(screen.getByLabelText("Choices (separate with commas)"), { target: { value: "Press A, Press B" } });
  expect(screen.getByRole("list", { name: "Press choices" }).textContent).toBe("Press APress B");
  const previewSelect = preview().getByLabelText(/Press/) as HTMLSelectElement;
  expect([...previewSelect.options].map((o) => o.text)).toEqual(["Choose…", "Press A", "Press B"]);
  expect(preview().getByText("(private)")).toBeTruthy();

  // Reorder: Press moves above Batch Number.
  fireEvent.click(screen.getByRole("button", { name: "Move Press up" }));
  expect((screen.getAllByLabelText("Label")[0] as HTMLInputElement).value).toBe("Press");

  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Save" })));
  expect(lib.saveItemType).toHaveBeenCalledWith(
    client,
    "co-1",
    expect.objectContaining({
      name: "Juice Batch",
      childTypeId: "truck",
      fields: [
        expect.objectContaining({ label: "Press", field_type: "select", optionsText: "Press A, Press B" }),
        expect.objectContaining({ label: "Batch Number", required: true, is_public: true }),
      ],
    })
  );
  expect(onDone).toHaveBeenCalled();
});

it("shows what's wrong instead of saving", async () => {
  render(<ItemTypeBuilder client={client} companyId="co-1" onDone={jest.fn()} />);
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Save" })));
  expect(screen.getByText("Give the item type a name.")).toBeTruthy();
  expect(screen.getByText("Give this field a label.")).toBeTruthy();
  expect(lib.saveItemType).not.toHaveBeenCalled();

  // Fixing a problem clears its message.
  type("Name", "Crate");
  expect(screen.queryByText("Give the item type a name.")).toBeNull();
  type("Label", "Notes");
  expect(screen.queryByText("Give this field a label.")).toBeNull();

  fireEvent.click(screen.getByRole("button", { name: "Remove Notes" }));
  expect(preview().getByText("Add a field to see it here.")).toBeTruthy();
});

it("adds a grouped Address field under a custom label and previews its inputs", async () => {
  lib.saveItemType.mockResolvedValue(undefined);
  await act(async () => render(<ItemTypeBuilder client={client} companyId="co-1" onDone={jest.fn()} />));
  type("Name", "Shipping truck");
  type("Label", "Where we unload");
  type("Type", "address");
  const address = within(preview().getByRole("group", { name: /Where we unload/ }));
  fireEvent.change(address.getByLabelText("Street"), { target: { value: "17 Bridge " } });
  expect(address.getByLabelText("Street")).toHaveProperty("value", "17 Bridge ");
  expect(address.getByLabelText("Postal code")).toBeTruthy();
  expect(address.getByLabelText("Stop name (optional)")).toBeTruthy();
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Save" })));
  expect(lib.saveItemType).toHaveBeenCalledWith(client, "co-1", expect.objectContaining({
    fields: [expect.objectContaining({ label: "Where we unload", field_type: "address", is_public: false })],
  }));
});

it("catches a name that only differs in capitals before saving", async () => {
  await act(async () => {
    render(<ItemTypeBuilder client={client} companyId="co-1" onDone={jest.fn()} />);
  });
  expect(screen.getByRole("option", { name: "Truck" })).toBeTruthy();
  type("Name", "truck");
  type("Label", "Notes");
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Save" })));
  expect(screen.getByText('An item type called "Truck" already exists.')).toBeTruthy();
  expect(lib.saveItemType).not.toHaveBeenCalled();
});

it("retries a failed save with the same ids, so it can't make a duplicate", async () => {
  lib.saveItemType.mockRejectedValueOnce(new Error("Failed to fetch")).mockResolvedValueOnce(undefined);
  const onDone = jest.fn();
  render(<ItemTypeBuilder client={client} companyId="co-1" onDone={onDone} />);
  type("Name", "Press Run");
  type("Label", "Press Date");
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Save" })));
  expect(screen.getByRole("alert").textContent).toBe("Failed to fetch");
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Save" })));
  const [first, second] = lib.saveItemType.mock.calls.map((c) => c[2]);
  expect(second.id).toBe(first.id);
  expect(second.fields.map((f) => f.localId)).toEqual(first.fields.map((f) => f.localId));
  expect(onDone).toHaveBeenCalledTimes(1);
});

it("shows a save error and lets you try again", async () => {
  lib.saveItemType.mockRejectedValue(new Error('An item type called "Bin" already exists.'));
  const onDone = jest.fn();
  render(<ItemTypeBuilder client={client} companyId="co-1" onDone={onDone} />);
  type("Name", "Bin");
  type("Label", "Notes");
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Save" })));
  expect(screen.getByRole("alert").textContent).toBe('An item type called "Bin" already exists.');
  expect((screen.getByRole("button", { name: "Save" }) as HTMLButtonElement).disabled).toBe(false);
  expect(onDone).not.toHaveBeenCalled();
});

describe("editing", () => {
  const original: itemTypes.ItemTypeDraft = {
    id: "bin",
    name: "Bin",
    childTypeId: null,
    fields: [
      { localId: "f1", id: "f1", key: "harvest_date", label: "Harvest Date", field_type: "date", optionsText: "", required: true, is_public: true },
      { localId: "f2", id: "f2", key: "weight_lbs", label: "Weight (lbs)", field_type: "number", optionsText: "", required: false, is_public: false },
    ],
  };

  it("loads the type, keeps saved keys and types fixed, and saves the changes", async () => {
    lib.loadItemType.mockResolvedValue(original);
    lib.saveItemType.mockResolvedValue(undefined);
    const onDone = jest.fn();
    render(<ItemTypeBuilder client={client} companyId="co-1" typeId="bin" onDone={onDone} />);

    expect(((await screen.findByLabelText("Name")) as HTMLInputElement).value).toBe("Bin");
    expect(screen.queryByRole("option", { name: "Bin" })).toBeNull(); // can't contain itself
    expect((screen.getAllByLabelText("Type")[0] as HTMLSelectElement).disabled).toBe(true);

    fireEvent.change(screen.getAllByLabelText("Label")[0], { target: { value: "Picked On" } });
    expect(screen.getByText("harvest_date")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Remove Weight (lbs)" }));
    expect(screen.getByText(/Removing Weight \(lbs\)/)).toBeTruthy();

    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Save" })));
    expect(lib.saveItemType).toHaveBeenCalledWith(
      client,
      "co-1",
      expect.objectContaining({ id: "bin", fields: [expect.objectContaining({ id: "f1", key: "harvest_date", label: "Picked On" })] })
    );
    expect(onDone).toHaveBeenCalled();
  });

  it("says when the type no longer exists or can't be loaded", async () => {
    lib.loadItemType.mockResolvedValueOnce(null);
    const { unmount } = render(<ItemTypeBuilder client={client} companyId="co-1" typeId="gone" onDone={jest.fn()} />);
    expect(await screen.findByText("This item type doesn't exist anymore.")).toBeTruthy();
    unmount();

    lib.loadItemType.mockRejectedValueOnce(new Error("JWT expired"));
    const onDone = jest.fn();
    render(<ItemTypeBuilder client={client} companyId="co-1" typeId="bin" onDone={onDone} />);
    expect(await screen.findByText("JWT expired")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onDone).toHaveBeenCalled();
  });
});

it("starts with a clean form after you leave, since Next keeps the page alive", async () => {
  const onDone = jest.fn();
  render(<ItemTypeBuilder client={client} companyId="co-1" onDone={onDone} />);
  type("Name", "Half typed");
  fireEvent.click(screen.getByRole("button", { name: "+ Add field" }));
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  expect(onDone).toHaveBeenCalled();
  expect((screen.getByLabelText("Name") as HTMLInputElement).value).toBe("");
  expect(screen.getAllByLabelText("Label")).toHaveLength(1);
});

it("keeps input ids unique when two builders are on the page", async () => {
  render(
    <>
      <ItemTypeBuilder client={client} companyId="co-1" onDone={jest.fn()} />
      <ItemTypeBuilder client={client} companyId="co-1" onDone={jest.fn()} />
    </>
  );
  const ids = [...document.querySelectorAll("[id]")].map((el) => el.id);
  expect(new Set(ids).size).toBe(ids.length);
  await screen.findAllByRole("option", { name: "Truck" });
});
