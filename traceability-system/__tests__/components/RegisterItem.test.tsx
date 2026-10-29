/**
 * @jest-environment jsdom
 */
import "../helpers/jsdomGlobals";
import { act, fireEvent, render, screen } from "@testing-library/react";
import RegisterItem from "@/components/RegisterItem";

const profile = { id: "u1", company_id: "c1", full_name: "Demo Employee", role: "employee" as const };
const BIN = { id: "type-bin", name: "Bin" };
const BIN_FIELDS = [
  { key: "harvest_date", label: "Harvest Date", field_type: "date", options: [], required: true, is_public: true },
  { key: "weight_lbs", label: "Weight (lbs)", field_type: "number", options: [], required: false, is_public: false },
  { key: "variety", label: "Variety", field_type: "select", options: ["Wonderful", "Granada"], required: false, is_public: true },
];

// Fake Supabase: item types, field definitions, and an items table.
function fakeClient({ insertError = null as null | { message: string } } = {}) {
  const inserted: Record<string, unknown>[] = [];
  const client = {
    inserted,
    from(table: string) {
      const chain = {
        select: () => chain,
        eq: () => chain,
        order: () => Promise.resolve({ data: table === "item_types" ? [BIN] : BIN_FIELDS, error: null }),
        insert: (row: Record<string, unknown>) => {
          if (!insertError) inserted.push(row);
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
  render(<RegisterItem client={client as never} userId="u1" profile={profile} origin="https://fruit.example.com" />);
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

it("marks private fields and blocks submitting without required ones", async () => {
  const client = fakeClient();
  render(<RegisterItem client={client as never} userId="u1" profile={profile} origin="https://x" />);
  await chooseBin();
  expect(screen.getByText("(private)")).toBeTruthy();

  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Register and create QR code" })));
  expect(screen.getByText("Harvest Date is required.")).toBeTruthy();
  expect(client.inserted).toEqual([]);
});

it("shows the server's reason when saving fails", async () => {
  const client = fakeClient({ insertError: { message: "new row violates row-level security policy" } });
  render(<RegisterItem client={client as never} userId="u1" profile={profile} origin="https://x" />);
  await chooseBin();
  fireEvent.change(screen.getByLabelText(/Harvest Date/), { target: { value: "2026-10-01" } });
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Register and create QR code" })));
  expect((await screen.findByRole("alert")).textContent).toMatch(/row-level security/);
});

it("prints the label and can start over", async () => {
  const print = jest.spyOn(window, "print").mockImplementation(() => {});
  render(<RegisterItem client={fakeClient() as never} userId="u1" profile={profile} origin="https://x" />);
  await chooseBin();
  fireEvent.change(screen.getByLabelText(/Harvest Date/), { target: { value: "2026-10-01" } });
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Register and create QR code" })));
  await screen.findByText("Bin registered");

  fireEvent.click(screen.getByRole("button", { name: "Print label" }));
  expect(print).toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Register another" }));
  expect(screen.getByLabelText("Item type")).toBeTruthy();
});
