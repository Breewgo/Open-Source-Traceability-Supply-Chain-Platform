/**
 * @jest-environment jsdom
 */
import { fireEvent, render, screen } from "@testing-library/react";
import RegisterItemPage from "@/app/items/new/page";

const push = jest.fn();
jest.mock("next/navigation", () => ({ useRouter: () => ({ push, replace: jest.fn() }) }));
jest.mock("@/lib/supabase", () => ({ supabase: {} }));
jest.mock("@/components/RegisterItem", () => function FakeRegisterItem() {
  return <p>form</p>;
});
let mockRole = "employee";
jest.mock("@/components/RequireRole", () => ({
  __esModule: true,
  default: ({ children }: { children: (ctx: unknown) => React.ReactNode }) =>
    children({ session: { user: { id: "u1" } }, profile: { id: "u1", company_id: "co-1", full_name: "A", role: mockRole } }),
}));

it.each([
  ["employee", "Scanner", "/employee"],
  ["admin", "Object Data", "/admin?section=objects"],
])("an %s can go back to the %s", (role, label, path) => {
  mockRole = role;
  render(<RegisterItemPage />);
  fireEvent.click(screen.getByRole("button", { name: `Back to ${label}` }));
  expect(push).toHaveBeenCalledWith(path);
});
