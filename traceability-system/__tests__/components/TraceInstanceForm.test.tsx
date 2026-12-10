/** @jest-environment jsdom */
import "../helpers/modalDialog";
import "../helpers/jsdomGlobals";
import { act, fireEvent, render, screen } from "@testing-library/react";
import type { SupabaseClient } from "@supabase/supabase-js";
import TraceInstanceForm from "@/components/TraceInstanceForm";
import { saveLink, saveLocation, type ItemLink } from "@/lib/links";
import { fetchObjectRecords } from "@/lib/objectRecords";
import { CHILD_ID, PARENT_ID, PARENT_TYPE, harvest, traceEvent } from "../helpers/traceFixtures";

jest.mock("@/lib/links", () => ({ ...jest.requireActual("@/lib/links"), saveLink: jest.fn(), saveLocation: jest.fn() }));
jest.mock("@/lib/objectRecords", () => ({ fetchObjectRecords: jest.fn() }));
const save = jest.mocked(saveLink);
const savePlace = jest.mocked(saveLocation);
const client = {} as SupabaseClient;
const location = { location_id: "location-id", name: "Orchard", location_type: "farm", address: "Farm Rd" };
beforeEach(() => {
  jest.clearAllMocks();
  save.mockResolvedValue(traceEvent());
  savePlace.mockResolvedValue(location);
  jest.mocked(fetchObjectRecords).mockImplementation(async (_client, type) => [
    { id: type === PARENT_TYPE ? PARENT_ID : CHILD_ID, created_at: "2026-11-01" },
  ]);
});
function setup() {
  const onSaved = jest.fn();
  const onCancel = jest.fn();
  const rendered = render(<TraceInstanceForm client={client} traceType={harvest} locations={[location]} onSaved={onSaved} onCancel={onCancel} />);
  return { ...rendered, onSaved, onCancel };
}
async function fill() {
  fireEvent.click(await screen.findByRole("radio", { name: `Field ${PARENT_ID}` }));
  fireEvent.click(await screen.findByRole("checkbox", { name: `Bin ${CHILD_ID}` }));
  fireEvent.change(screen.getByLabelText("Notes (optional)"), { target: { value: "My own notes" } });
}

it("validates selection before saving", () => {
  setup();
  fireEvent.submit(screen.getByRole("form"));
  expect(screen.getByRole("alert").textContent).toBe("Select one parent item and at least one linked item.");
  expect(save).not.toHaveBeenCalled();
});

it("saves the selected registered items, trace type, location and notes", async () => {
  const { onSaved } = setup();
  await fill();
  fireEvent.change(screen.getByLabelText("Location (optional)"), { target: { value: location.location_id } });
  await act(async () => fireEvent.submit(screen.getByRole("form")));
  expect(save).toHaveBeenCalledWith(client, expect.objectContaining({ trace_type_id: harvest.id,
    parent_item_id: PARENT_ID, child_item_ids: [CHILD_ID], location_id: location.location_id, details: { note: "My own notes" } }));
  expect(savePlace).not.toHaveBeenCalled();
  expect(onSaved).toHaveBeenCalledTimes(1);
});

it("shows the existing-truck error without clearing inputs and retries the exact event", async () => {
  save.mockRejectedValueOnce(new Error("Bin is already linked to Truck A."));
  const { onSaved } = setup();
  await fill();
  await act(async () => fireEvent.submit(screen.getByRole("form")));
  expect(screen.getByRole("alert").textContent).toBe("Bin is already linked to Truck A.");
  expect((screen.getByLabelText("Notes (optional)") as HTMLTextAreaElement).value).toBe("My own notes");
  expect((screen.getByRole("checkbox") as HTMLInputElement).checked).toBe(true);
  expect(onSaved).not.toHaveBeenCalled();
  await act(async () => fireEvent.submit(screen.getByRole("form")));
  expect(save.mock.calls[1]).toEqual(save.mock.calls[0]);
  expect(onSaved).toHaveBeenCalledTimes(1);
});

it("creates an optional location once and keeps its identity when linking needs a retry", async () => {
  save.mockRejectedValueOnce(new Error("Lost response"));
  setup();
  await fill();
  fireEvent.change(screen.getByLabelText("Location (optional)"), { target: { value: "new" } });
  fireEvent.submit(screen.getByRole("form"));
  expect(screen.getByRole("alert").textContent).toBe("Give the location a name.");
  fireEvent.change(screen.getByLabelText("Location name"), { target: { value: "Orchard" } });
  fireEvent.change(screen.getByLabelText("Location type (optional)"), { target: { value: "farm" } });
  fireEvent.change(screen.getByLabelText("Address (optional)"), { target: { value: "Farm Rd" } });
  await act(async () => fireEvent.submit(screen.getByRole("form")));
  expect(savePlace).toHaveBeenCalledWith(client, expect.objectContaining({ name: "Orchard", location_type: "farm", address: "Farm Rd" }));
  expect(screen.getByRole("alert").textContent).toBe("Lost response");
  await act(async () => fireEvent.submit(screen.getByRole("form")));
  expect(savePlace).toHaveBeenCalledTimes(1);
  expect(save.mock.calls[1]).toEqual(save.mock.calls[0]);
  expect(save.mock.calls[1][1].location_id).toBe(location.location_id);
});

it("prevents duplicate submits and ignores completion after unmount", async () => {
  let finish!: (value: ItemLink) => void;
  save.mockReturnValue(new Promise((resolve) => { finish = resolve; }));
  const { unmount, onSaved } = setup();
  await fill();
  fireEvent.submit(screen.getByRole("form"));
  fireEvent.submit(screen.getByRole("form"));
  expect(save).toHaveBeenCalledTimes(1);
  unmount();
  await act(async () => finish(traceEvent()));
  expect(onSaved).not.toHaveBeenCalled();
});

it("cancels without saving", () => {
  const { onCancel } = setup();
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  expect(onCancel).toHaveBeenCalledTimes(1);
  expect(save).not.toHaveBeenCalled();
});

it("prefills an edit, replaces linked items, and retains the draft when saving fails", async () => {
  const nextParent = "ffffffff-0000-4000-8000-000000000002";
  const nextChild = "bbbbbbbb-0000-4000-8000-000000000002";
  const record = traceEvent({ location_id: location.location_id, details: { note: "Original note", weight: 850 } });
  const rpc = jest.fn().mockResolvedValueOnce({ error: { message: "Connection lost" } }).mockResolvedValue({ error: null });
  const onSaved = jest.fn();
  jest.mocked(fetchObjectRecords).mockImplementation(async (_client, type) => (
    type === PARENT_TYPE ? [PARENT_ID, nextParent] : [CHILD_ID, nextChild]
  ).map((id) => ({ id, created_at: "2026-11-01" })));
  render(<TraceInstanceForm client={{ rpc } as unknown as SupabaseClient} traceType={harvest} record={record}
    locations={[location]} onSaved={onSaved} onCancel={jest.fn()} />);
  expect(await screen.findByRole("radio", { name: "Field " + PARENT_ID })).toHaveProperty("checked", true);
  expect(await screen.findByRole("checkbox", { name: "Bin " + CHILD_ID })).toHaveProperty("checked", true);
  expect(screen.getByLabelText("Location (optional)")).toHaveProperty("value", location.location_id);
  expect(screen.getByLabelText("Notes (optional)")).toHaveProperty("value", "Original note");
  fireEvent.click(screen.getByRole("radio", { name: "Field " + nextParent }));
  fireEvent.click(screen.getByRole("checkbox", { name: "Bin " + nextChild }));
  fireEvent.click(screen.getByRole("checkbox", { name: "Bin " + CHILD_ID }));
  fireEvent.change(screen.getByLabelText("Location (optional)"), { target: { value: "" } });
  fireEvent.change(screen.getByLabelText("Notes (optional)"), { target: { value: "Corrected" } });
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Save changes" })));
  expect(screen.getByRole("alert").textContent).toBe("Connection lost");
  expect(screen.getByRole("checkbox", { name: "Bin " + nextChild })).toHaveProperty("checked", true);
  expect(onSaved).not.toHaveBeenCalled();
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Save changes" })));
  expect(rpc.mock.calls).toEqual(Array.from({ length: 2 }, () => ["update_trace_instance", {
    p_link_id: record.link_id,
    p_expected: { parent_item_id: PARENT_ID, child_item_ids: [CHILD_ID], location_id: location.location_id, details: record.details },
    p_parent_item_id: nextParent, p_child_item_ids: [nextChild], p_location_id: null, p_details: { note: "Corrected", weight: 850 },
  }]));
  expect(save).not.toHaveBeenCalled();
  expect(onSaved).toHaveBeenCalledTimes(1);
});
