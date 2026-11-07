import { InviteError, cancelInvite, fetchTeam, removeMember, sendInvite } from "@/lib/team";

it("lists the team from team_members(), with invite status", async () => {
  const rows = [
    { id: "u1", full_name: "Ana", email: "ana@outlook.com", role: "admin", created_at: "2026-11-01", pending: false },
    { id: "u2", full_name: null, email: null, role: "employee", created_at: "2026-11-02", pending: true },
  ];
  const calls: string[] = [];
  const client = { rpc: async (fn: string) => (calls.push(fn), { data: rows, error: null }) };
  expect(await fetchTeam(client as never)).toEqual([
    { id: "u1", fullName: "Ana", email: "ana@outlook.com", role: "admin", createdAt: "2026-11-01", pending: false },
    { id: "u2", fullName: "Unnamed", email: null, role: "employee", createdAt: "2026-11-02", pending: true },
  ]);
  expect(calls).toEqual(["team_members"]);
  await expect(fetchTeam({ rpc: async () => ({ data: null, error: { message: "Only admins can see the team." } }) } as never)).rejects.toThrow("Only admins");
  expect(await fetchTeam({ rpc: async () => ({ data: null, error: null }) } as never)).toEqual([]);
});

describe("invite calls", () => {
  const input = { fullName: "Ana", email: "ana@outlook.com", role: "employee" as const };
  const signedIn = { auth: { getSession: async () => ({ data: { session: { access_token: "tok" } } }) } } as never;
  const respond = (status: number, body: unknown) => jest.fn(async (url: string, init?: RequestInit) => (void url, void init, new Response(JSON.stringify(body), { status })));

  it("sends an invite with the session token", async () => {
    const fetcher = respond(201, { message: "Invite sent to ana@outlook.com." });
    expect(await sendInvite(signedIn, input, fetcher as never)).toBe("Invite sent to ana@outlook.com.");
    expect(fetcher).toHaveBeenCalledWith("/api/invites", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: "Bearer tok" },
      body: JSON.stringify(input),
    });
  });

  it("cancels an invite", async () => {
    const fetcher = respond(200, { message: "Invite to ana@outlook.com cancelled." });
    expect(await cancelInvite(signedIn, "u 2", fetcher as never)).toBe("Invite to ana@outlook.com cancelled.");
    expect(fetcher).toHaveBeenCalledWith("/api/invites/u%202", { method: "DELETE", headers: { Authorization: "Bearer tok" } });
    expect(await cancelInvite(signedIn, "u2", respond(200, {}) as never)).toBe("Done.");
  });

  it("removes someone from the team", async () => {
    const fetcher = respond(200, { message: "Eli Ruiz was removed from the team." });
    expect(await removeMember(signedIn, "u 3", fetcher as never)).toBe("Eli Ruiz was removed from the team.");
    expect(fetcher).toHaveBeenCalledWith("/api/team/u%203", { method: "DELETE", headers: { Authorization: "Bearer tok" } });
  });

  it("reports the server's message and which field it's about", async () => {
    const err = await sendInvite(signedIn, input, respond(409, { message: "ana@outlook.com already has an account.", field: "email" }) as never).catch((e) => e);
    expect(err).toBeInstanceOf(InviteError);
    expect(err).toMatchObject({ message: "ana@outlook.com already has an account.", field: "email" });
    await expect(sendInvite(signedIn, input, (async () => new Response("oops", { status: 500 })) as never)).rejects.toThrow("That didn't work. Try again.");
  });

  it("needs a session and a connection", async () => {
    const signedOut = { auth: { getSession: async () => ({ data: { session: null } }) } } as never;
    await expect(sendInvite(signedOut, input)).rejects.toThrow("Sign in again to manage invites.");
    const offline = jest.fn(async () => {
      throw new TypeError("Failed to fetch");
    });
    await expect(sendInvite(signedIn, input, offline as never)).rejects.toThrow(/Couldn't reach the server/);
  });
});
