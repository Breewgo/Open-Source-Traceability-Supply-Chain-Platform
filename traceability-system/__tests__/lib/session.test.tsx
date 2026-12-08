/**
 * @jest-environment jsdom
 */
import { renderHook, waitFor } from "@testing-library/react";
import { homePathFor, loadProfile, readCachedProfile, signOut, useSession, writeCachedProfile } from "@/lib/session";
import { fakeAuthClient } from "../helpers/fakeAuth";

const employee = { id: "user-1", company_id: "co-1", full_name: "Demo Employee", role: "employee" as const };

afterEach(() => localStorage.clear());

it("sends admins to /admin and everyone else to /scan", () => {
  expect(homePathFor({ role: "admin" })).toBe("/admin");
  expect(homePathFor({ role: "employee" })).toBe("/employee");
  expect(homePathFor(null)).toBe("/employee");
});

describe("profile cache (offline login)", () => {
  it("returns the cached profile only for the same user", () => {
    writeCachedProfile(employee);
    expect(readCachedProfile("user-1")).toEqual(employee);
    expect(readCachedProfile("someone-else")).toBeNull();
    writeCachedProfile(null);
    expect(readCachedProfile("user-1")).toBeNull();
  });

  it("falls back to the cached profile when the server can't be reached", async () => {
    writeCachedProfile(employee);
    const { client } = fakeAuthClient({ profile: null });
    expect(await loadProfile(client, { id: "user-1" } as never)).toEqual(employee);
  });

  it("drops the cached profile when the server says there isn't one (removed from the team)", async () => {
    writeCachedProfile(employee);
    const single = async () => ({ data: null, error: { code: "PGRST116", message: "JSON object requested, multiple (or no) rows returned" } });
    const client = { from: () => ({ select: () => ({ eq: () => ({ single }) }) }) } as never;
    expect(await loadProfile(client, { id: "user-1" } as never)).toBeNull();
    expect(readCachedProfile("user-1")).toBeNull();
  });

  it("caches the profile it loads", async () => {
    const { client } = fakeAuthClient({ profile: employee });
    await loadProfile(client, { id: "user-1" } as never);
    expect(readCachedProfile("user-1")).toEqual(employee);
  });
});

describe("useSession", () => {
  it("loads the session and profile", async () => {
    const { client } = fakeAuthClient({ session: { user: { id: "user-1" } }, profile: employee });
    const { result } = renderHook(() => useSession(client));
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.profile).toEqual(employee);
  });

  it("reports signed out", async () => {
    const { client } = fakeAuthClient();
    const { result } = renderHook(() => useSession(client));
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.session).toBeNull();
  });

  it("is not loading when Supabase isn't configured", () => {
    const { result } = renderHook(() => useSession(null));
    expect(result.current).toEqual({ loading: false, session: null, profile: null });
  });
});

it("signOut clears the cached profile and only signs out this browser", async () => {
  writeCachedProfile(employee);
  const { client, state } = fakeAuthClient({ session: { user: { id: "user-1" } } });
  await signOut(client);
  expect(state.signedOut).toBe(true);
  expect(state.signOutScope).toBe("local"); // other browsers on the same account stay signed in
  expect(readCachedProfile("user-1")).toBeNull();
});
