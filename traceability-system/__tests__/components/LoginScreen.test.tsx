/**
 * @jest-environment jsdom
 */
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import LoginScreen from "@/components/LoginScreen";
import { fakeAuthClient } from "../helpers/fakeAuth";

const replace = jest.fn();
jest.mock("next/navigation", () => ({ useRouter: () => ({ replace, push: jest.fn() }) }));

// The app's shared browser client, swapped for a fake in the last test.
const shared: { client: unknown } = { client: null };
jest.mock("@/lib/supabase", () => ({
  get supabase() {
    return shared.client;
  },
}));

function setOnline(value: boolean) {
  Object.defineProperty(window.navigator, "onLine", { configurable: true, get: () => value });
}

beforeEach(() => replace.mockReset());
afterEach(() => setOnline(true));

function fill(email: string, password: string) {
  fireEvent.change(screen.getByLabelText("Email"), { target: { value: email } });
  fireEvent.change(screen.getByLabelText("Password"), { target: { value: password } });
}

it("logs an employee in and sends them to the employee app", async () => {
  const { client, state } = fakeAuthClient({
    profile: { id: "user-1", company_id: "co-1", full_name: "E", role: "employee" },
  });
  render(<LoginScreen client={client} />);
  fill(" employee@test.com ", "pw");
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Login" })));

  expect(state.signInCalls).toEqual([{ email: "employee@test.com", password: "pw" }]);
  await waitFor(() => expect(replace).toHaveBeenCalledWith("/employee"));
});

it("shows Supabase's error for a wrong password", async () => {
  const { client } = fakeAuthClient({ signInError: { message: "Invalid login credentials" } });
  render(<LoginScreen client={client} />);
  fill("a@b.com", "nope");
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Login" })));
  expect(await screen.findByRole("alert")).toHaveProperty("textContent", "Invalid login credentials");
});

it("tells someone who was removed from the team why they can't sign in", async () => {
  const { client } = fakeAuthClient({ signInError: { message: "User is banned", status: 400, code: "user_banned" } });
  render(<LoginScreen client={client} />);
  fill("a@b.com", "orchard2026");
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Login" })));
  expect((await screen.findByRole("alert")).textContent).toMatch(/removed from the team/);
});

it("recognises a removed account from the message too (older Supabase responses have no code)", async () => {
  const { client } = fakeAuthClient({ signInError: { message: "User is banned", status: 400 } });
  render(<LoginScreen client={client} />);
  fill("a@b.com", "orchard2026");
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Login" })));
  expect((await screen.findByRole("alert")).textContent).toMatch(/removed from the team/);
});

it("asks for both fields", async () => {
  const { client, state } = fakeAuthClient();
  render(<LoginScreen client={client} />);
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Login" })));
  expect(screen.getByRole("alert").textContent).toMatch(/email and password/);
  expect(state.signInCalls).toEqual([]);
});

it("explains that the first login needs a connection", async () => {
  setOnline(false);
  const { client, state } = fakeAuthClient();
  render(<LoginScreen client={client} />);
  fill("a@b.com", "pw");
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Login" })));
  expect(screen.getByRole("alert").textContent).toMatch(/offline/);
  expect(state.signInCalls).toEqual([]);
});

it("skips the form when already signed in (also works offline from the saved session)", async () => {
  const { client } = fakeAuthClient({
    session: { user: { id: "u" } },
    profile: { id: "u", company_id: "c", full_name: "A", role: "admin" },
  });
  render(<LoginScreen client={client} />);
  await waitFor(() => expect(replace).toHaveBeenCalledWith("/admin"));
});

it("says when Supabase isn't configured", async () => {
  render(<LoginScreen client={null} />);
  fill("a@b.com", "pw");
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Login" })));
  expect(screen.getByRole("alert").textContent).toMatch(/isn't configured/);
});

it("uses the app's own Supabase client when the page doesn't pass one", async () => {
  const { client, state } = fakeAuthClient({
    profile: { id: "user-1", company_id: "co-1", full_name: "A", role: "admin" },
  });
  shared.client = client;
  render(<LoginScreen />);
  fill("admin@test.com", "pw");
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Login" })));
  expect(state.signInCalls).toEqual([{ email: "admin@test.com", password: "pw" }]);
  await waitFor(() => expect(replace).toHaveBeenCalledWith("/admin"));
  shared.client = null;
});

it("links to forgot password", () => {
  const { client } = fakeAuthClient();
  render(<LoginScreen client={client} />);
  expect(screen.getByRole("link", { name: "Forgot password?" }).getAttribute("href")).toBe("/forgot-password");
});
