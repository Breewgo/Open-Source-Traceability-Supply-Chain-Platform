import { InviteError, cancelInvite, fetchTeam, filterTeam, removeMember, sendInvite, statusOf, type TeamMember } from "@/lib/team";

it("lists the team from team_members(), with invite status", async () => {
  const rows = [
    { id: "u1", full_name: "Ana", email: "ana@outlook.com", role: "admin", created_at: "2026-11-01", pending: false },
    { id: "u2", full_name: null, email: null, role: "employee", created_at: "2026-11-02", pending: true },
    { id: "u3", full_name: "Eli", email: "eli@gmail.com", role: "employee", created_at: "2026-11-03", pending: false, removed_at: "2026-11-10T00:00:00Z" },
  ];
  const calls: string[] = [];
  const client = { rpc: async (fn: string) => (calls.push(fn), { data: rows, error: null }) };
  expect(await fetchTeam(client as never)).toEqual([
    { id: "u1", fullName: "Ana", email: "ana@outlook.com", role: "admin", createdAt: "2026-11-01", pending: false, removedAt: null },
    { id: "u2", fullName: "Unnamed", email: null, role: "employee", createdAt: "2026-11-02", pending: true, removedAt: null },
    { id: "u3", fullName: "Eli", email: "eli@gmail.com", role: "employee", createdAt: "2026-11-03", pending: false, removedAt: "2026-11-10T00:00:00Z" },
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

describe("filterTeam (#10)", () => {
  const person = (id: string, fullName: string, email: string | null, role: "admin" | "employee", pending = false, removedAt: string | null = null): TeamMember => ({
    id,
    fullName,
    email,
    role,
    createdAt: "",
    pending,
    removedAt,
  });
  const team = [
    person("a", "Ana Admin", "ana@outlook.com", "admin"),
    person("m", "Maria Lopez", "maria@gmail.com", "employee", true),
    person("e", "Eli Ruiz", "eli@gmail.com", "employee", false, "2026-11-10"),
    person("n", "No Email", null, "employee"),
  ];
  const ids = (q: string, role: "all" | "admin" | "employee" = "all", status: "current" | "active" | "pending" | "removed" | "all" = "current") =>
    filterTeam(team, q, role, status).map((m) => m.id);

  it("hides removed people unless asked for", () => {
    expect(ids("")).toEqual(["a", "m", "n"]);
    expect(ids("", "all", "removed")).toEqual(["e"]);
    expect(ids("", "all", "all")).toEqual(["a", "m", "e", "n"]);
    expect(ids("", "all", "active")).toEqual(["a", "n"]);
    expect(ids("", "all", "pending")).toEqual(["m"]);
  });

  it("searches names and emails, ignoring case, spacing and word order", () => {
    expect(ids("MARIA")).toEqual(["m"]);
    expect(ids("gmail")).toEqual(["m"]);
    expect(ids("  lopez   maria ")).toEqual(["m"]);
    expect(ids("eli", "all", "all")).toEqual(["e"]);
    expect(ids("email")).toEqual(["n"]); // a person with no email still matches by name
    expect(ids("nobody")).toEqual([]);
  });

  it("filters by role, together with search and status", () => {
    expect(ids("", "admin")).toEqual(["a"]);
    expect(ids("", "employee", "all")).toEqual(["m", "e", "n"]);
    expect(ids("gmail", "employee", "all")).toEqual(["m", "e"]);
  });

  it("works out each person's status", () => {
    expect(team.map(statusOf)).toEqual(["active", "pending", "removed", "active"]);
  });
});
