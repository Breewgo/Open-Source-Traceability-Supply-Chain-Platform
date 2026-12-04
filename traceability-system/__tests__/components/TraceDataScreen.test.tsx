/** @jest-environment jsdom */
import { useState } from "react";
import { fireEvent, render, screen, within } from "@testing-library/react";
import TraceDataScreen from "@/components/TraceDataScreen";
import type { TraceEvent } from "@/lib/traceData";
import { harvest, traceEvent } from "../helpers/traceFixtures";

const seven = Array.from({ length: 7 }, (_, index) => traceEvent({
  link_id: `event-${index}`, actor_name: index % 2 ? "Eli" : "Ana",
}));
const rows = () => screen.getAllByRole("row").slice(1);
const base = { types: [harvest], selectedTypeId: harvest.id, onSelectType: jest.fn() };

it("shows five link events a page and pages through the rest", () => {
  render(<TraceDataScreen {...base} records={seven} />);
  expect(rows()).toHaveLength(5);
  expect(screen.getByText("Showing 1–5 of 7 records")).toBeTruthy();
  expect((screen.getByRole("button", { name: "Previous page" }) as HTMLButtonElement).disabled).toBe(true);
  fireEvent.click(screen.getByRole("button", { name: "Next page" }));
  expect(rows()).toHaveLength(2);
  expect(screen.getByText("Showing 6–7 of 7 records")).toBeTruthy();
  expect((screen.getByRole("button", { name: "Next page" }) as HTMLButtonElement).disabled).toBe(true);
  fireEvent.click(screen.getByRole("button", { name: "Previous page" }));
  expect(rows()).toHaveLength(5);
});

it("searches users, full parent/child UUIDs and locations, then explains empty results", () => {
  const other = traceEvent({ link_id: "other", parent_item_id: "another-parent", parent: { id: "another-parent", type_name: "Truck" },
    children: [{ id: "another-child", type_name: "Batch" }], location_name: "Packing house" });
  render(<TraceDataScreen {...base} records={[...seven, other]} />);
  fireEvent.change(screen.getByRole("searchbox"), { target: { value: "eli" } });
  expect(rows()).toHaveLength(3);
  for (const value of ["another-parent", "another-child", "Packing house"]) {
    fireEvent.change(screen.getByRole("searchbox"), { target: { value } });
    expect(rows()).toHaveLength(1);
    expect(within(rows()[0]).getByText("other")).toBeTruthy();
  }
  fireEvent.change(screen.getByRole("searchbox"), { target: { value: "missing" } });
  expect(screen.getByText("No records match your search.")).toBeTruthy();
});

it("selects across pages and exports the selected events or all filtered events", () => {
  const onExport = jest.fn();
  const print = jest.fn();
  render(<TraceDataScreen {...base} records={seven} onExport={onExport}
    renderPrintAction={(picked) => <button disabled={!picked.length} onClick={() => print(picked)}>Print QR</button>} />);
  expect((screen.getByRole("button", { name: "Print QR" }) as HTMLButtonElement).disabled).toBe(true);
  fireEvent.click(screen.getByRole("checkbox", { name: "Select all records on this page" }));
  fireEvent.click(screen.getByRole("button", { name: "Next page" }));
  fireEvent.click(screen.getByRole("checkbox", { name: "Select Harvest event-5" }));
  fireEvent.click(screen.getByRole("button", { name: "Export" }));
  expect(onExport.mock.calls[0][0]).toHaveLength(6);
  fireEvent.click(screen.getByRole("button", { name: "Print QR" }));
  expect(print.mock.calls[0][0].map((record: TraceEvent) => record.link_id)).toEqual(seven.slice(0, 6).map((record) => record.link_id));
  fireEvent.change(screen.getByRole("searchbox"), { target: { value: "Ana" } });
  fireEvent.click(screen.getByRole("button", { name: "Export" }));
  expect(onExport.mock.calls[1][0]).toHaveLength(4);
  fireEvent.click(screen.getByRole("checkbox", { name: "Select all records on this page" }));
  fireEvent.click(screen.getByRole("checkbox", { name: "Select all records on this page" }));
  expect(screen.queryByText(/selected/)).toBeNull();
});

it("renders custom trace types and uncategorized events, clearing selection on switching", () => {
  function Page() {
    const [id, select] = useState(harvest.id);
    return <TraceDataScreen {...base} selectedTypeId={id} onSelectType={select}
      types={[harvest, { ...harvest, id: "custom", name: "Cold storage" }]}
      records={[seven[0], traceEvent({ link_id: "untyped", trace_type_id: null })]} />;
  }
  render(<Page />);
  fireEvent.click(screen.getByRole("checkbox", { name: "Select Harvest event-0" }));
  fireEvent.click(screen.getByRole("button", { name: "Uncategorized" }));
  expect(within(rows()[0]).getByText("untyped")).toBeTruthy();
  expect(screen.queryByText(/selected/)).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Cold storage" }));
  expect(screen.getByText("No cold storage records yet.")).toBeTruthy();
});

it("wires each action and keeps unavailable actions disabled", () => {
  const add = jest.fn(), remove = jest.fn(), create = jest.fn(), details = jest.fn();
  const deleteRecord = jest.fn();
  const { rerender } = render(<TraceDataScreen {...base} records={[seven[0]]} />);
  expect((screen.getByRole("button", { name: /Add Trace/ }) as HTMLButtonElement).disabled).toBe(true);
  expect((screen.getByRole("button", { name: "Export" }) as HTMLButtonElement).disabled).toBe(true);
  expect(screen.getByRole("button", { name: /Actions for Harvest/ })).toHaveProperty("disabled", true);
  rerender(<TraceDataScreen {...base} records={[seven[0]]} onAddTrace={add} onDeleteTrace={remove}
    onCreateInstance={create} onRecordAction={details} onDeleteRecord={deleteRecord} locked />);
  expect((screen.getByRole("button", { name: "Harvest" }) as HTMLButtonElement).disabled).toBe(true);
  for (const name of [/Add Trace/, /Remove Trace/, /Create instance/]) fireEvent.click(screen.getByRole("button", { name }));
  const actions = screen.getByRole("button", { name: /Actions for Harvest/ });
  fireEvent.click(actions);
  expect(within(actions.closest("td")!).getAllByRole("button").slice(1).map((button) => button.textContent)).toEqual(["Details", "Delete"]);
  fireEvent.keyDown(actions, { key: "Escape" });
  expect(actions.getAttribute("aria-expanded")).toBe("false");
  fireEvent.click(actions);
  fireEvent.click(screen.getByRole("button", { name: "Details" }));
  fireEvent.click(actions);
  fireEvent.click(screen.getByRole("button", { name: "Delete" }));
  expect(add).toHaveBeenCalledTimes(1);
  expect(remove).toHaveBeenCalledTimes(1);
  expect(create).toHaveBeenCalledTimes(1);
  expect(details).toHaveBeenCalledWith(seven[0], actions);
  expect(deleteRecord).toHaveBeenCalledWith(seven[0], actions);
});

it("explains an empty company without displaying hardcoded trace categories", () => {
  render(<TraceDataScreen {...base} types={[]} records={[]} selectedTypeId="uncategorized" />);
  expect(screen.getByText("No traces yet. Add a trace to get started.")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Shipping" })).toBeNull();
});
