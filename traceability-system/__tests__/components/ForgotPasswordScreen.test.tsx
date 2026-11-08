/**
 * @jest-environment jsdom
 */
import { act, fireEvent, render, screen } from "@testing-library/react";
import ForgotPasswordScreen from "@/components/ForgotPasswordScreen";
import { fakeAuthClient } from "../helpers/fakeAuth";

jest.mock("@/lib/supabase", () => ({ supabase: null }));

const send = async (email: string) => {
  fireEvent.change(screen.getByLabelText("Email"), { target: { value: email } });
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Send reset link" })));
};

it("sends a reset link that opens the set-password page", async () => {
  const { client, state } = fakeAuthClient();
  render(<ForgotPasswordScreen client={client} origin="https://fruit.example" />);
  await send(" Maria@Gmail.com ");
  expect(state.resetCalls).toEqual([{ email: "maria@gmail.com", options: { redirectTo: "https://fruit.example/set-password" } }]);
  expect(screen.getByText("If maria@gmail.com has an account, we sent it a link to reset the password.")).toBeTruthy();
  expect(screen.getByRole("link", { name: "Back to sign in" }).getAttribute("href")).toBe("/login");
});

it("gives the same answer for an unknown email", async () => {
  // Supabase answers 200 for unknown addresses.
  const { client } = fakeAuthClient();
  render(<ForgotPasswordScreen client={client} origin="https://fruit.example" />);
  await send("nobody@outlook.com");
  expect(screen.getByText(/If nobody@outlook.com has an account/)).toBeTruthy();
});

it("regression from review: 'too many requests' (only real accounts get it) gives the same answer too", async () => {
  const { client } = fakeAuthClient({ resetError: { message: "For security purposes, you can only request this after 60 seconds.", status: 429 } });
  render(<ForgotPasswordScreen client={client} origin="https://fruit.example" />);
  await send("maria@gmail.com");
  expect(screen.getByText(/If maria@gmail.com has an account/)).toBeTruthy();
  expect(screen.queryByRole("alert")).toBeNull();
});

it("asks for a real email before sending", async () => {
  const { client, state } = fakeAuthClient();
  render(<ForgotPasswordScreen client={client} origin="https://fruit.example" />);
  await send("nope");
  expect(screen.getByRole("alert").textContent).toBe("Enter the email you sign in with.");
  expect(state.resetCalls).toEqual([]);
});

it("explains a lost connection and an address Supabase won't accept", async () => {
  const offline = fakeAuthClient({ resetError: { message: "Failed to fetch", status: 0, name: "AuthRetryableFetchError" } });
  const { unmount } = render(<ForgotPasswordScreen client={offline.client} origin="https://fruit.example" />);
  await send("maria@gmail.com");
  expect(screen.getByRole("alert").textContent).toMatch(/Couldn't reach the server/);
  unmount();
  const invalid = fakeAuthClient({ resetError: { message: "Email address is invalid", status: 400, code: "email_address_invalid" } });
  render(<ForgotPasswordScreen client={invalid.client} origin="https://fruit.example" />);
  await send("maria@gmail.com");
  expect(screen.getByRole("alert").textContent).toBe("That email address isn't valid.");
});
