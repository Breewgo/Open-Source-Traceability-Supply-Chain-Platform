/** @jest-environment jsdom */
import "../helpers/jsdomGlobals";
import { fireEvent, render, screen, within } from "@testing-library/react";
import TraceScanSummary, { pluralItems } from "@/components/TraceScanSummary";
import { batchDraft, scanned } from "../helpers/traceScanFixtures";

const props = () => ({ batch: batchDraft(), phase: null, disabled: false, checking: 0, saving: false,
  onScanParent: jest.fn(), onScanChildren: jest.fn(), onRemove: jest.fn(), onManualAdd: jest.fn(),
  onProceed: jest.fn(), onSubmit: jest.fn() });

it("keeps the live Summary above the scan controls and Item/ID table on the same screen", () => {
  const input = props();
  const { rerender } = render(<TraceScanSummary {...input} />);
  const summary = screen.getByRole("region", { name: "Batch summary" });
  const table = screen.getByRole("table", { name: "Scanned batch items" });
  expect(summary.compareDocumentPosition(table) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(summary.compareDocumentPosition(screen.getByRole("button", { name: "Scan Field" })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(within(summary).getByText(/Field ID: 00000001/)).toBeTruthy();
  expect(within(summary).getByText("1 Bin in this batch")).toBeTruthy();
  expect(screen.queryByRole("tab", { name: "Summary" })).toBeNull();
  const batch = { ...input.batch, children: [...input.batch.children, scanned("second-child")] };
  rerender(<TraceScanSummary {...input} batch={batch} />);
  expect(within(summary).getByText("2 Bins in this batch")).toBeTruthy();
  expect(within(table).getByText("Bin 2")).toBeTruthy();
});

it("uses configured labels, exposes full UUIDs, and wires scanning, removal and submission", () => {
  const input = props();
  render(<TraceScanSummary {...input} />);
  for (const name of ["Scan Field", "Add Bins", "Remove Bin 1", "+ Manual Add", "Submit"]) fireEvent.click(screen.getByRole("button", { name }));
  expect(input.onScanParent).toHaveBeenCalledTimes(1);
  expect(input.onScanChildren).toHaveBeenCalledTimes(1);
  expect(input.onRemove).toHaveBeenCalledWith(input.batch.children[0].id);
  expect(input.onManualAdd).toHaveBeenCalledTimes(1);
  expect(input.onSubmit).toHaveBeenCalledTimes(1);
  expect(within(screen.getByRole("table")).getByText(input.batch.parent!.id)).toBeTruthy();
});

it("marks offline codes as awaiting verification and requires a complete, settled batch", () => {
  const input = props();
  const { rerender } = render(<TraceScanSummary {...input} batch={{ ...input.batch, children: [{ ...input.batch.children[0], verified: false }] }} phase="children" checking={2} />);
  expect(screen.getByText("Awaiting verification")).toBeTruthy();
  expect(screen.getByText("Checking 2 QR code(s)…")).toBeTruthy();
  expect((screen.getByRole("button", { name: "Proceed" }) as HTMLButtonElement).disabled).toBe(true);
  rerender(<TraceScanSummary {...input} phase="children" />);
  fireEvent.click(screen.getByRole("button", { name: "Proceed" }));
  expect(input.onProceed).toHaveBeenCalledTimes(1);
  rerender(<TraceScanSummary {...input} batch={{ ...input.batch, parent: null, children: [] }} />);
  expect(screen.getByText("Not scanned")).toBeTruthy();
  expect((screen.getByRole("button", { name: "Add Bins" }) as HTMLButtonElement).disabled).toBe(true);
  expect((screen.getByRole("button", { name: "Submit" }) as HTMLButtonElement).disabled).toBe(true);
  expect(pluralItems("Batch")).toBe("Batches");
  expect(pluralItems("Berry")).toBe("Berries");
  expect(pluralItems("Bins")).toBe("Bins");
});
