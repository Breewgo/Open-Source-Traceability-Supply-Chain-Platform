/**
 * @jest-environment jsdom
 */
import { act, render, screen, waitFor } from "@testing-library/react";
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
  await waitFor(() => expect(replace).toHaveBeenCalledWith("/employee"));
});

it("doesn't bounce a signed-in user to /login when the page's state is from before they logged in", async () => {
  // Next keeps visited pages alive; when the user comes back, the hook's first state can be
  // "signed out" even though a session is now saved.
  const { client, state } = fakeAuthClient({ profile: admin });
  const stale = {
    ...client,
    auth: {
      ...client.auth,
      // Reports the old "signed out" state, as the background copy of the page had it.
      onAuthStateChange: (cb: (event: string, session: unknown) => void) => {
        cb("INITIAL_SESSION", null);
        return { data: { subscription: { unsubscribe() {} } } };
      },
    },
  };
  state.session = { user: { id: "u" } }; // saved after the page first rendered
  render(<RequireRole client={stale as never}>{() => <p>page</p>}</RequireRole>);
  await act(async () => {
    await new Promise((r) => setTimeout(r, 20));
  });
  expect(replace).not.toHaveBeenCalledWith("/login");
});

it("sends a signed-in user without a profile to /login, which explains", async () => {
  const { client } = fakeAuthClient({ session: { user: { id: "u" } }, profile: null });
  localStorage.clear();
  render(<RequireRole client={client}>{() => <p>page</p>}</RequireRole>);
  await waitFor(() => expect(replace).toHaveBeenCalledWith("/login"));
});
