/**
 * @jest-environment jsdom
 */
import { fireEvent, render, screen } from "@testing-library/react";
import RegisterItemPage from "@/app/items/new/page";

const push = jest.fn();
jest.mock("next/navigation", () => ({ useRouter: () => ({ push, replace: jest.fn() }) }));
jest.mock("@/lib/supabase", () => ({ supabase: {} }));
jest.mock("@/components/RegisterItem", () => function FakeRegisterItem({ canPrintLabels }: { canPrintLabels: boolean }) {
  return <p data-can-print={canPrintLabels}>form</p>;
});
let mockRole = "employee";
jest.mock("@/components/RequireRole", () => ({
  __esModule: true,
  default: ({ children }: { children: (ctx: unknown) => React.ReactNode }) =>
    children({ session: { user: { id: "u1" } }, profile: { id: "u1", company_id: "co-1", full_name: "A", role: mockRole } }),
}));

it.each([
  ["employee", "Scanner", "/employee", "false"],
  ["admin", "Object Data", "/admin?section=objects", "true"],
])("an %s can go back to the %s and receives their printing permission", (role, label, path, canPrint) => {
  mockRole = role;
  render(<RegisterItemPage />);
  expect(screen.getByText("form").getAttribute("data-can-print")).toBe(canPrint);
  fireEvent.click(screen.getByRole("button", { name: `Back to ${label}` }));
  expect(push).toHaveBeenCalledWith(path);
});
