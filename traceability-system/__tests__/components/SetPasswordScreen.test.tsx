/**
 * @jest-environment jsdom
 */
import { act, fireEvent, render, screen } from "@testing-library/react";
import SetPasswordScreen, { passwordProblem } from "@/components/SetPasswordScreen";
import { fakeAuthClient } from "../helpers/fakeAuth";

const replace = jest.fn();
jest.mock("next/navigation", () => ({ useRouter: () => ({ replace, push: jest.fn() }) }));
jest.mock("@/lib/supabase", () => ({ supabase: null }));

// Supabase signs the person in with the token from the email link, so a real link's
// token is the session's token.
const INVITE = { type: "invite" as const, error: null, accessToken: "link-token" };
const invited = () =>
  fakeAuthClient({
    session: { user: { id: "u2", email: "maria@gmail.com" }, access_token: "link-token" },
    profile: { id: "u2", company_id: "co-1", full_name: "Maria Lopez", role: "employee" },
  });
const fill = (pw: string, confirm = pw) => {
  fireEvent.change(screen.getByLabelText("New password"), { target: { value: pw } });
  fireEvent.change(screen.getByLabelText("Confirm password"), { target: { value: confirm } });
};

beforeEach(() => replace.mockReset());

it("lets an invited employee choose a password, then opens the app", async () => {
  jest.useFakeTimers();
  try {
    const { client, state } = invited();
    render(<SetPasswordScreen client={client} link={INVITE} />);
    await act(async () => jest.advanceTimersByTime(10));
    expect(screen.getByText("Hi Maria! Choose a password for maria@gmail.com.")).toBeTruthy();
    fill("orchard2026");
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Save password" })));
    expect(state.updateCalls).toEqual([{ password: "orchard2026" }]);
    expect(screen.getByRole("status").textContent).toMatch(/sign in with this password/);
    await act(async () => jest.advanceTimersByTime(1500));
    expect(replace).toHaveBeenCalledWith("/employee");
  } finally {
    jest.useRealTimers();
  }
});

it("explains what's wrong with a password", async () => {
  const { client, state } = invited();
  render(<SetPasswordScreen client={client} link={INVITE} />);
  await screen.findByLabelText("New password");
  fill("short1");
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Save password" })));
  expect(screen.getByRole("alert").textContent).toBe("Use at least 8 characters.");
  fill("orchard2026", "orchard2027");
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Save password" })));
  expect(screen.getByRole("alert").textContent).toBe("The two passwords don't match.");
  expect(state.updateCalls).toEqual([]);
});

it("shows Supabase's error if saving fails", async () => {
  const { client } = fakeAuthClient({
    session: { user: { id: "u-no-profile" }, access_token: "link-token" }, // not u2: that profile is in the offline cache from the test above
    profile: null,
    updateError: { message: "New password should be different from the old password." },
  });
  render(<SetPasswordScreen client={client} link={INVITE} />);
  expect(await screen.findByText("Choose a password for your account.")).toBeTruthy();
  fill("orchard2026");
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Save password" })));
  expect(screen.getByRole("alert").textContent).toBe("New password should be different from the old password.");
});

it("says when the link has expired", async () => {
  const { client } = fakeAuthClient();
  render(<SetPasswordScreen client={client} link={INVITE} />);
  expect(await screen.findByText("This link has expired")).toBeTruthy();
  expect(screen.getByRole("link", { name: "Send a new reset link" }).getAttribute("href")).toBe("/forgot-password");
});

it("can show the passwords while typing them", async () => {
  const { client } = invited();
  render(<SetPasswordScreen client={client} link={INVITE} />);
  const input = (await screen.findByLabelText("New password")) as HTMLInputElement;
  const confirmInput = screen.getByLabelText("Confirm password") as HTMLInputElement;
  expect([input.type, confirmInput.type]).toEqual(["password", "password"]);
  fireEvent.click(screen.getByLabelText("Show passwords"));
  expect([input.type, confirmInput.type]).toEqual(["text", "text"]);
  fireEvent.click(screen.getByLabelText("Show passwords"));
  expect(input.type).toBe("password");
});

it("checks passwords", () => {
  expect(passwordProblem("abcdefgh", "abcdefgh")).toBe("Use at least one letter and one number.");
  expect(passwordProblem("12345678", "12345678")).toBe("Use at least one letter and one number.");
  expect(passwordProblem("abcdefg1", "abcdefg1")).toBe("");
});


describe("regression from review: links on a shared phone", () => {
  const adminSignedIn = () =>
    fakeAuthClient({
      session: { user: { id: "admin-x", email: "admin@farm.com" }, access_token: "admin-token" },
      profile: { id: "admin-x", company_id: "co-1", full_name: "Ana Admin", role: "admin" },
    });

  it("an expired link shows 'expired', not a form for whoever is signed in", async () => {
    const { client, state } = adminSignedIn();
    render(<SetPasswordScreen client={client} link={{ type: null, error: "Email link is invalid or has expired", accessToken: null }} />);
    expect(await screen.findByText("This link has expired")).toBeTruthy();
    expect(screen.queryByLabelText("New password")).toBeNull();
    expect(screen.queryByText(/admin@farm.com/)).toBeNull();
    expect(state.updateCalls).toEqual([]);
  });

  it("opening /set-password without an email link doesn't offer to change the password", async () => {
    const { client } = adminSignedIn();
    render(<SetPasswordScreen client={client} link={{ type: null, error: null, accessToken: null }} />);
    expect(await screen.findByText("Open the link from your email")).toBeTruthy();
    expect(screen.queryByLabelText("New password")).toBeNull();
  });

  it("a fresh reset link still shows the form", async () => {
    const { client } = adminSignedIn();
    render(<SetPasswordScreen client={client} link={{ type: "recovery", error: null, accessToken: "admin-token" }} />);
    expect(await screen.findByLabelText("New password")).toBeTruthy();
  });

  // Typing /set-password#type=recovery (or a made-up token) used to show the form to
  // whoever was signed in. Supabase only switches the session to a link's token after
  // checking it, so a link whose token isn't the session's wasn't verified.
  it.each([
    ["no token", null, "Open the link from your email"],
    ["a token Supabase didn't accept", "made-up-token", "This link has expired"],
  ])("a recovery link with %s doesn't offer to change the signed-in password", async (_, accessToken, title) => {
    const { client, state } = adminSignedIn();
    render(<SetPasswordScreen client={client} link={{ type: accessToken ? "recovery" : null, error: null, accessToken }} />);
    expect(await screen.findByText(title)).toBeTruthy();
    expect(screen.queryByLabelText("New password")).toBeNull();
    expect(state.updateCalls).toEqual([]);
  });
});
