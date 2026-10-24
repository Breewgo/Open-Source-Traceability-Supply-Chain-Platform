/**
 * @jest-environment jsdom
 */
import { render, screen, waitFor } from "@testing-library/react";
import RequireRole from "@/components/RequireRole";
import { fakeAuthClient } from "../helpers/fakeAuth";

const replace = jest.fn();
jest.mock("next/navigation", () => ({ useRouter: () => ({ replace, push: jest.fn() }) }));
beforeEach(() => replace.mockReset());

const admin = { id: "u", company_id: "c", full_name: "Demo Admin", role: "admin" };

it("shows the page to a user with the right role", async () => {
  const { client } = fakeAuthClient({ session: { user: { id: "u" } }, profile: admin });
  render(<RequireRole role="admin" client={client}>{({ profile }) => <p>Hello {profile.full_name}</p>}</RequireRole>);
  expect(await screen.findByText("Hello Demo Admin")).toBeTruthy();
  expect(replace).not.toHaveBeenCalled();
});

it("sends signed-out visitors to /login", async () => {
  const { client } = fakeAuthClient();
  render(<RequireRole client={client}>{() => <p>secret</p>}</RequireRole>);
  await waitFor(() => expect(replace).toHaveBeenCalledWith("/login"));
  expect(screen.queryByText("secret")).toBeNull();
});

it("sends an employee away from admin pages to their own home", async () => {
  const { client } = fakeAuthClient({ session: { user: { id: "u" } }, profile: { ...admin, role: "employee" } });
  render(<RequireRole role="admin" client={client}>{() => <p>admin only</p>}</RequireRole>);
  await waitFor(() => expect(replace).toHaveBeenCalledWith("/scan"));
});
