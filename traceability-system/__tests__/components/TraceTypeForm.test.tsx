/** @jest-environment jsdom */
import "../helpers/modalDialog";
import "../helpers/jsdomGlobals";
import { act, fireEvent, render, screen } from "@testing-library/react";
import type { SupabaseClient } from "@supabase/supabase-js";
import TraceTypeForm from "@/components/TraceTypeForm";
import { saveTraceType } from "@/lib/traceData";
import { childType, harvest, parentType } from "../helpers/traceFixtures";

jest.mock("@/lib/traceData", () => ({ ...jest.requireActual("@/lib/traceData"), saveTraceType: jest.fn() }));
const save = jest.mocked(saveTraceType);
const client = {} as SupabaseClient;
beforeEach(() => { jest.clearAllMocks(); save.mockResolvedValue(harvest); });
function setup() {
  const onSaved = jest.fn();
  const onCancel = jest.fn();
  render(<TraceTypeForm client={client} itemTypes={[parentType, childType]} onSaved={onSaved} onCancel={onCancel} />);
  return { onSaved, onCancel };
}
function fill() {
  fireEvent.change(screen.getByLabelText("Trace name"), { target: { value: "Harvest" } });
  fireEvent.change(screen.getByLabelText("Parent Item type"), { target: { value: parentType.id } });
}

it("validates the name and parent, offering only configured parent types", async () => {
  setup();
  expect(screen.getByRole("option", { name: "Field → Bin" })).toBeTruthy();
  expect(screen.queryByRole("option", { name: "Bin" })).toBeNull();
  fireEvent.submit(screen.getByRole("form", { name: "Add trace" }));
  expect(screen.getByRole("alert").textContent).toContain("name of 1 to 64");
  fireEvent.change(screen.getByLabelText("Trace name"), { target: { value: "Harvest" } });
  fireEvent.submit(screen.getByRole("form"));
  expect(screen.getByRole("alert").textContent).toContain("Choose a parent");
  expect(save).not.toHaveBeenCalled();
});

it("retains a failed draft and retries with exactly the same identity and values", async () => {
  save.mockRejectedValueOnce(new Error("Connection lost"));
  const { onSaved } = setup();
  fill();
  await act(async () => fireEvent.submit(screen.getByRole("form")));
  expect(screen.getByRole("alert").textContent).toBe("Connection lost");
  expect((screen.getByLabelText("Trace name") as HTMLInputElement).value).toBe("Harvest");
  expect(onSaved).not.toHaveBeenCalled();
  await act(async () => fireEvent.submit(screen.getByRole("form")));
  expect(save.mock.calls[1]).toEqual(save.mock.calls[0]);
  expect(onSaved).toHaveBeenCalledWith(harvest.id);
});

it("blocks duplicate saves and ignores completion after unmount", async () => {
  let finish!: (value: typeof harvest) => void;
  save.mockReturnValue(new Promise((resolve) => { finish = resolve; }));
  const onSaved = jest.fn();
  const onCancel = jest.fn();
  const { unmount } = render(<TraceTypeForm client={client} itemTypes={[parentType, childType]} onSaved={onSaved} onCancel={onCancel} />);
  fill();
  fireEvent.submit(screen.getByRole("form"));
  fireEvent.submit(screen.getByRole("form"));
  expect(save).toHaveBeenCalledTimes(1);
  const dialog = screen.getByRole("dialog", { name: "Add Trace" });
  fireEvent(dialog, new Event("cancel", { cancelable: true }));
  expect(onCancel).not.toHaveBeenCalled();
  unmount();
  await act(async () => finish(harvest));
  expect(onSaved).not.toHaveBeenCalled();
});

it("allows cancellation and explains how to configure missing parent types", () => {
  const { onCancel } = setup();
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  expect(onCancel).toHaveBeenCalledTimes(1);
});

it("disables saving when no eligible parent type exists", () => {
  render(<TraceTypeForm client={client} itemTypes={[childType]} onSaved={jest.fn()} onCancel={jest.fn()} />);
  expect(screen.getByText(/Add an object type that contains another type/)).toBeTruthy();
  expect((screen.getByRole("button", { name: "Save trace" }) as HTMLButtonElement).disabled).toBe(true);
});
