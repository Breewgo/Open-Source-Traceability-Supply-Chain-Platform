/** @jest-environment jsdom */
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import ObjectRecordDialog from "@/components/ObjectRecordDialog";
import { fetchFieldDefinitions } from "@/lib/items";
import { deleteObjectRecord, updateObjectRecord } from "@/lib/objectRecords";
import "../helpers/modalDialog";

jest.mock("@/lib/items", () => ({ ...jest.requireActual("@/lib/items"), fetchFieldDefinitions: jest.fn() }));
jest.mock("@/lib/objectRecords", () => ({ deleteObjectRecord: jest.fn(), updateObjectRecord: jest.fn() }));
const getFields = jest.mocked(fetchFieldDefinitions);
const update = jest.mocked(updateObjectRecord);
const remove = jest.mocked(deleteObjectRecord);
const client = {} as never;
const record = {
  id: "record-1", created_at: "2026-11-06T18:00:00+00:00",
  data: { bin_name: "North Bin", weight: 42, stored_note: { value: "Keep this" } },
};

beforeEach(() => {
  jest.resetAllMocks();
  getFields.mockResolvedValue([
    { key: "bin_name", label: "Bin Name", field_type: "text", options: [], required: true, is_public: true },
    { key: "weight", label: "Weight", field_type: "number", options: [], required: false, is_public: false },
  ]);
});

it("preloads fields, keeps the edit open on failure and saves only the intended field changes on retry", async () => {
  update.mockRejectedValueOnce(new Error("Offline")).mockResolvedValueOnce(undefined);
  const onSaved = jest.fn();
  render(<ObjectRecordDialog client={client} typeId="bins" name="Bin" action={{ kind: "edit", record }}
    onClose={jest.fn()} onSaved={onSaved} />);
  const dialog = within(screen.getByRole("dialog", { name: "Edit Bin instance" }));
  const name = await dialog.findByLabelText(/Bin Name/);
  const weight = dialog.getByLabelText(/Weight/);
  const save = dialog.getByRole("button", { name: "Save" });
  expect(name).toHaveProperty("value", "North Bin");
  expect(weight).toHaveProperty("value", "42");
  fireEvent.change(name, { target: { value: "" } });
  fireEvent.click(save);
  expect(dialog.getByText("Bin Name is required.")).toBeTruthy();
  expect(update).not.toHaveBeenCalled();
  fireEvent.change(name, { target: { value: "South Bin" } });
  fireEvent.change(weight, { target: { value: "" } });
  fireEvent.click(save);
  expect(await dialog.findByRole("alert")).toHaveProperty("textContent", "Offline");
  expect(name).toHaveProperty("value", "South Bin");
  expect(onSaved).not.toHaveBeenCalled();
  await act(async () => fireEvent.click(save));
  const data = { bin_name: "South Bin", stored_note: { value: "Keep this" } };
  expect(update.mock.calls).toEqual([[client, "bins", record, data], [client, "bins", record, data]]);
  expect(onSaved).toHaveBeenCalledWith({ ...record, data });
});

it("retries a failed field load without closing the editor", async () => {
  getFields.mockRejectedValueOnce(new Error("Couldn't load fields"));
  render(<ObjectRecordDialog client={client} typeId="bins" name="Bin" action={{ kind: "edit", record }}
    onClose={jest.fn()} onSaved={jest.fn()} />);
  expect(await screen.findByRole("alert")).toHaveProperty("textContent", "Couldn't load fields");
  expect(screen.getByRole("button", { name: "Save" })).toHaveProperty("disabled", true);
  fireEvent.click(screen.getByRole("button", { name: "Retry loading fields" }));
  await screen.findByLabelText(/Bin Name/);
  expect(getFields.mock.calls).toEqual([[client, "bins"], [client, "bins"]]);
});

it("edits an Address field and keeps values in the other parts of the address", async () => {
  const truck = { ...record, data: { drop_off: { street: "1 Main St", city: "Davis", postal: "01234" } } };
  getFields.mockResolvedValue([{ key: "drop_off", label: "Drop-off", field_type: "address", options: [], required: true, is_public: false }]);
  update.mockResolvedValue(undefined);
  render(<ObjectRecordDialog client={client} typeId="trucks" name="Truck" action={{ kind: "edit", record: truck }}
    onClose={jest.fn()} onSaved={jest.fn()} />);
  const group = within(await screen.findByRole("group", { name: /Drop-off/ }));
  expect(group.getByLabelText("Postal code")).toHaveProperty("value", "01234");
  expect(group.getByLabelText("Street")).toHaveProperty("value", "1 Main St");
  fireEvent.change(group.getByLabelText("City"), { target: { value: "Merced" } });
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Save" })));
  expect(update).toHaveBeenCalledWith(client, "trucks", truck, { drop_off: { street: "1 Main St", city: "Merced", postal: "01234" } });
});

it("keeps a failed deletion recoverable and guards against duplicate submissions", async () => {
  let fail!: (error: Error) => void;
  remove.mockReturnValueOnce(new Promise((_, reject) => { fail = reject; })).mockResolvedValueOnce(undefined);
  const onClose = jest.fn();
  const onSaved = jest.fn();
  render(<ObjectRecordDialog client={client} typeId="bins" name="Bin" action={{ kind: "delete", record }}
    onClose={onClose} onSaved={onSaved} />);
  const dialog = screen.getByRole("alertdialog", { name: "Delete Bin instance?" });
  const submit = within(dialog).getByRole("button", { name: "Yes, delete" });
  fireEvent.click(submit);
  fireEvent.submit(submit.closest("form")!);
  fireEvent(dialog, new Event("cancel", { cancelable: true }));
  expect(onClose).not.toHaveBeenCalled();
  expect(remove).toHaveBeenCalledTimes(1);
  await act(async () => fail(new Error("Can't delete this record")));
  expect(await within(dialog).findByRole("alert")).toHaveProperty("textContent", "Can't delete this record");
  expect(within(dialog).getByRole("button", { name: "Cancel" })).toHaveProperty("disabled", false);
  await act(async () => fireEvent.click(submit));
  expect(remove.mock.calls).toEqual([[client, "bins", record.id], [client, "bins", record.id]]);
  expect(onSaved).toHaveBeenCalledWith(null);
});
