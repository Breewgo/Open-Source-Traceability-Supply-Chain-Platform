/**
 * @jest-environment jsdom
 */
import "../helpers/jsdomGlobals";
import "../helpers/modalDialog";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import RegisterItem from "@/components/RegisterItem";
import { qrSvgDataUrl } from "@/lib/qrImage";

jest.mock("@/lib/qrImage", () => ({ qrSvgDataUrl: jest.fn(jest.requireActual("@/lib/qrImage").qrSvgDataUrl) }));

const BIN = { id: "type-bin", name: "Bin" };
const ROUTE = { id: "type-route", name: "Route" };
const BIN_FIELDS = [
  { key: "harvest_date", label: "Harvest Date", field_type: "date", options: [], required: true, is_public: true },
  { key: "weight_lbs", label: "Weight (lbs)", field_type: "number", options: [], required: false, is_public: false },
  { key: "variety", label: "Variety", field_type: "select", options: ["Wonderful", "Granada"], required: false, is_public: true },
];
const ROUTE_FIELDS = [
  { key: "route_name", label: "Route Name", field_type: "text", options: [], required: true, is_public: false },
];

// Fake Supabase: item types, field definitions, and an items table.
function fakeClient({
  insertError = null as null | { message: string },
  loseResponse = false,
  fieldDefinitions = BIN_FIELDS,
} = {}) {
  const inserted: Record<string, unknown>[] = [];
  const attempts: Record<string, unknown>[] = [];
  const queries: string[] = [];
  const client = {
    inserted,
    attempts,
    queries,
    from(table: string) {
      queries.push(table);
      const filters: Record<string, unknown> = {};
      const chain = {
        select: () => chain,
        eq: (key: string, value: unknown) => { filters[key] = value; return chain; },
        maybeSingle: () => Promise.resolve({
          data: inserted.find((row) => Object.entries(filters).every(([key, value]) => row[key] === value)) ?? null, error: null,
        }),
        order: () => Promise.resolve({ data: table === "item_types" ? [BIN] : fieldDefinitions, error: null }),
        insert: (row: Record<string, unknown>) => {
          attempts.push(row);
          if (inserted.some(({ id }) => id === row.id)) {
            return Promise.resolve({ error: { code: "23505", message: "duplicate item" } });
          }
          if (!insertError) inserted.push(row);
          if (loseResponse && attempts.length === 1) return Promise.resolve({ error: { message: "Connection lost" } });
          return Promise.resolve({ error: insertError });
        },
      };
      return chain;
    },
  };
  return client;
}

async function chooseBin() {
  const select = await screen.findByLabelText("Item type");
  await screen.findByRole("option", { name: "Bin" });
  await act(async () => fireEvent.change(select, { target: { value: BIN.id } }));
  await screen.findByLabelText(/Harvest Date/);
}

it("registers an item from its type's fields and shows a printable QR code for it", async () => {
  const client = fakeClient();
  render(<RegisterItem client={client as never} userId="u1" companyId="c1" origin="https://fruit.example.com" canPrintLabels />);
  await chooseBin();

  fireEvent.change(screen.getByLabelText(/Harvest Date/), { target: { value: "2026-10-01" } });
  fireEvent.change(screen.getByLabelText(/Weight/), { target: { value: "850" } });
  fireEvent.change(screen.getByLabelText(/Variety/), { target: { value: "Granada" } });
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Register and create QR code" })));

  expect(await screen.findByText("Bin registered")).toBeTruthy();
  const [row] = client.inserted;
  expect(row).toMatchObject({ company_id: "c1", item_type_id: BIN.id, created_by: "u1", data: { harvest_date: "2026-10-01", weight_lbs: 850, variety: "Granada" } });
  const img = screen.getByRole("img") as HTMLImageElement;
  expect(img.src.startsWith("data:image/svg+xml")).toBe(true);
  expect(screen.getByText("its consumer page").closest("a")!.getAttribute("href")).toBe(`https://fruit.example.com/trace/${row.id}`);
  expect(screen.getByText(row.id as string)).toBeTruthy();
});

it("registers the dashboard's selected type, recovers a lost response and prints only its label", async () => {
  const client = fakeClient({ loseResponse: true });
  const onRegistered = jest.fn();
  const onClose = jest.fn();
  const print = jest.spyOn(window, "print").mockImplementation(() => {});
  render(<RegisterItem client={client as never} userId="u1" companyId="c1" origin="https://x" canPrintLabels
    dialog={{ type: BIN, onRegistered, onClose }} />);
  const dialog = screen.getByRole("dialog", { name: "Register Bin" });
  const popup = within(dialog);
  fireEvent.change(await popup.findByLabelText(/Harvest Date/), { target: { value: "2026-10-01" } });
  expect(client.queries).toEqual(["field_definitions"]);
  const submit = popup.getByRole("button", { name: "Register and create QR code" });
  fireEvent.click(submit);
  expect(await popup.findByRole("alert")).toHaveProperty("textContent", "Connection lost");
  expect(popup.getByLabelText(/Harvest Date/)).toHaveProperty("value", "2026-10-01");
  expect(onRegistered).not.toHaveBeenCalled();
  fireEvent.click(submit);
  expect(await popup.findByRole("img", { name: /QR code for Bin/ })).toBeTruthy();
  expect(client.attempts).toEqual([client.inserted[0], client.inserted[0]]);
  expect(client.inserted).toHaveLength(1);
  expect(onRegistered).toHaveBeenCalledTimes(1);
  fireEvent.click(popup.getByRole("button", { name: "Print label" }));
  const options = within(screen.getByRole("dialog", { name: "Print QR labels" }));
  fireEvent.click(options.getByRole("checkbox", { name: "Harvest Date" }));
  await act(async () => fireEvent.click(options.getByRole("button", { name: "Print" })));
  const sheet = screen.getByRole("region", { name: "Object QR labels" });
  expect(within(sheet).getByRole("img", { name: "Trace QR code" })).toBeTruthy();
  expect(within(sheet).getByText("2026-10-01")).toBeTruthy();
  expect(sheet.textContent).not.toContain(client.inserted[0].id);
  expect(print).toHaveBeenCalledTimes(1);
  act(() => window.dispatchEvent(new Event("afterprint")));
  expect(document.querySelector("[data-object-qr-sheet]")).toBeNull();
  fireEvent.click(popup.getByRole("button", { name: "Done" }));
  expect(onClose).toHaveBeenCalledTimes(1);
  print.mockRestore();
});

it("registers a structured address under its configured field key", async () => {
  const client = fakeClient({
    fieldDefinitions: [{ key: "drop_off", label: "Drop-off", field_type: "address", options: [], required: true, is_public: false }],
  });
  render(<RegisterItem client={client as never} userId="u1" companyId="c1"
    dialog={{ type: { id: "truck", name: "Truck" }, onRegistered: jest.fn(), onClose: jest.fn() }} />);
  const address = within(await screen.findByRole("group", { name: /Drop-off/ }));
  const register = screen.getByRole("button", { name: "Register item" });
  fireEvent.change(address.getByLabelText("Stop name (optional)"), { target: { value: "Receiving dock" } });
  fireEvent.click(register);
  expect(address.getByText("Drop-off is required.")).toBeTruthy();
  expect(client.attempts).toEqual([]);
  fireEvent.change(address.getByLabelText("Street"), { target: { value: " 1 Main St " } });
  fireEvent.change(address.getByLabelText("Postal code"), { target: { value: "01234" } });
  await act(async () => fireEvent.click(register));
  expect(client.inserted[0]).toMatchObject({
    item_type_id: "truck", data: { drop_off: { name: "Receiving dock", street: "1 Main St", postal: "01234" } },
  });
});

it("marks private fields and blocks submitting without required ones", async () => {
  const client = fakeClient();
  render(<RegisterItem client={client as never} userId="u1" companyId="c1" origin="https://x" />);
  await chooseBin();
  expect(screen.getByText("(private)")).toBeTruthy();

  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Register item" })));
  expect(screen.getByText("Harvest Date is required.")).toBeTruthy();
  expect(client.inserted).toEqual([]);
});

it("shows the server's reason when saving fails", async () => {
  const client = fakeClient({ insertError: { message: "new row violates row-level security policy" } });
  render(<RegisterItem client={client as never} userId="u1" companyId="c1" origin="https://x" />);
  await chooseBin();
  fireEvent.change(screen.getByLabelText(/Harvest Date/), { target: { value: "2026-10-01" } });
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Register item" })));
  expect((await screen.findByRole("alert")).textContent).toMatch(/row-level security/);
});

it("prints the label and can start over", async () => {
  const print = jest.spyOn(window, "print").mockImplementation(() => {});
  render(<RegisterItem client={fakeClient() as never} userId="u1" companyId="c1" origin="https://x" canPrintLabels />);
  await chooseBin();
  fireEvent.change(screen.getByLabelText(/Harvest Date/), { target: { value: "2026-10-01" } });
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Register and create QR code" })));
  await screen.findByText("Bin registered");

  fireEvent.click(screen.getByRole("button", { name: "Print label" }));
  const options = within(screen.getByRole("dialog", { name: "Print QR labels" }));
  await act(async () => fireEvent.click(options.getByRole("button", { name: "Print" })));
  expect(print).toHaveBeenCalled();
  act(() => window.dispatchEvent(new Event("afterprint")));
  fireEvent.click(screen.getByRole("button", { name: "Register another" }));
  expect(screen.getByLabelText("Item type")).toBeTruthy();
  print.mockRestore();
});

it("registers items for employees without generating or rendering printable QR labels", async () => {
  const client = fakeClient();
  const generate = jest.mocked(qrSvgDataUrl);
  generate.mockClear();
  render(<RegisterItem client={client as never} userId="employee" companyId="c1" origin="https://x" />);
  await chooseBin();
  fireEvent.change(screen.getByLabelText(/Harvest Date/), { target: { value: "2026-10-01" } });
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Register item" })));
  expect(await screen.findByText("Bin registered")).toBeTruthy();
  expect(client.inserted).toHaveLength(1);
  expect(generate).not.toHaveBeenCalled();
  expect(screen.queryByRole("img", { name: /QR code/ })).toBeNull();
  expect(screen.queryByRole("button", { name: /print|qr code/i })).toBeNull();
  expect(screen.getByRole("link", { name: "View consumer page" }).getAttribute("href"))
    .toBe(`https://x/trace/${client.inserted[0].id}`);
});

it("registers Route items with a printable QR for their consumer shipment page", async () => {
  jest.mocked(qrSvgDataUrl).mockClear();
  const client = fakeClient({ fieldDefinitions: ROUTE_FIELDS });
  const onRegistered = jest.fn();
  render(<RegisterItem client={client as never} userId="admin" companyId="c1" canPrintLabels
    dialog={{ type: ROUTE, onRegistered, onClose: jest.fn() }} />);

  fireEvent.change(await screen.findByLabelText(/Route Name/), { target: { value: "Merced delivery" } });
  fireEvent.click(screen.getByRole("button", { name: "Register Route item and create QR code" }));

  expect(await screen.findByText("Route item registered")).toBeTruthy();
  expect(client.inserted[0]).toMatchObject({ item_type_id: ROUTE.id, data: { route_name: "Merced delivery" } });
  expect(screen.getByText(/Choose this Route item in Shipping route/)).toBeTruthy();
  expect(screen.getByRole("img", { name: /QR code for Route/ })).toBeTruthy();
  expect(screen.getByRole("link", { name: "consumer shipment page" }).getAttribute("href"))
    .toBe(`http://localhost/trace/${client.inserted[0].id}`);
  expect(screen.getByRole("button", { name: "Print label" })).toBeTruthy();
  expect(qrSvgDataUrl).toHaveBeenCalledWith(`http://localhost/trace/${client.inserted[0].id}`);
  expect(onRegistered).toHaveBeenCalledTimes(1);
});
