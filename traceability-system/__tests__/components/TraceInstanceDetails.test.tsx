/** @jest-environment jsdom */
import "../helpers/modalDialog";
import { fireEvent, render, screen } from "@testing-library/react";
import TraceInstanceDetails from "@/components/TraceInstanceDetails";
import { traceEvent } from "../helpers/traceFixtures";

it("shows complete event identities and links each parent/child to its consumer page", () => {
  const onClose = jest.fn();
  const record = traceEvent({ location_id: "farm-id", location_name: "Orchard" });
  const { container } = render(<TraceInstanceDetails record={record} name="Harvest" onClose={onClose} />);
  expect(screen.getByText(record.link_id)).toBeTruthy();
  expect(screen.getByText(`Ana (${record.linked_by})`)).toBeTruthy();
  expect(screen.getByText("Orchard (farm-id)")).toBeTruthy();
  expect(screen.getByText(/Morning harvest/)).toBeTruthy();
  expect(screen.getAllByRole("link").map((link) => link.getAttribute("href")))
    .toEqual([record.parent.id, ...record.child_item_ids].map((id) => `/trace/${id}`));
  expect([...container.querySelectorAll("time")].map((time) => time.dateTime)).toEqual([record.linked_at, record.synced_at]);
  fireEvent.click(screen.getByRole("button", { name: "Close details" }));
  expect(onClose).toHaveBeenCalledTimes(1);
});

it("represents an uncategorized record without inventing a location", () => {
  render(<TraceInstanceDetails record={traceEvent({ trace_type_id: null })} name="Uncategorized" onClose={jest.fn()} />);
  expect(screen.getByText("Uncategorized instance")).toBeTruthy();
  expect(screen.getByText("No location")).toBeTruthy();
});
