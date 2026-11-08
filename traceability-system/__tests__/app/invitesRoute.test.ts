import { POST } from "@/app/api/invites/route";
import { DELETE } from "@/app/api/invites/[id]/route";
import { DELETE as REMOVE } from "@/app/api/team/[id]/route";
import * as invites from "@/lib/invites";
import * as adminModule from "@/lib/supabaseAdmin";

jest.mock("@/lib/supabaseAdmin", () => ({ ...jest.requireActual("@/lib/supabaseAdmin"), createAdminClient: jest.fn() }));
jest.mock("@/lib/invites", () => ({ inviteEmployee: jest.fn(), cancelInvite: jest.fn(), removeMember: jest.fn() }));
const createAdminClient = jest.mocked(adminModule.createAdminClient);
const lib = jest.mocked(invites);

const req = (method: string, url: string, body?: string, headers: Record<string, string> = {}) =>
  new Request(url, { method, body, headers });

const realSiteUrl = process.env.NEXT_PUBLIC_SITE_URL;
beforeEach(() => {
  jest.resetAllMocks();
  delete process.env.NEXT_PUBLIC_SITE_URL;
});
afterAll(() => {
  process.env.NEXT_PUBLIC_SITE_URL = realSiteUrl;
});

it("says invites aren't set up when the service key is missing", async () => {
  createAdminClient.mockReturnValue(null);
  for (const res of [await POST(req("POST", "https://a.example/api/invites", "{}")), await DELETE(req("DELETE", "https://a.example/api/invites/u1"), { params: Promise.resolve({ id: "u1" }) })]) {
    expect(res.status).toBe(503);
    expect((await res.json()).message).toMatch(/SUPABASE_SERVICE_ROLE_KEY/);
  }
});

it("passes the token, the form, and a link to this site", async () => {
  const admin = {} as never;
  createAdminClient.mockReturnValue(admin);
  lib.inviteEmployee.mockResolvedValue({ status: 201, body: { message: "Invite sent to a@b.co." } });
  const res = await POST(req("POST", "https://a.example/api/invites", JSON.stringify({ fullName: "A" }), { Authorization: "Bearer tok-1" }));
  expect(res.status).toBe(201);
  expect(lib.inviteEmployee).toHaveBeenCalledWith({ admin, accessToken: "tok-1", input: { fullName: "A" }, redirectTo: "https://a.example/set-password" });
});

it("uses NEXT_PUBLIC_SITE_URL for the link when it's set", async () => {
  process.env.NEXT_PUBLIC_SITE_URL = "https://fruit.vercel.app/";
  createAdminClient.mockReturnValue({} as never);
  lib.inviteEmployee.mockResolvedValue({ status: 201, body: { message: "ok" } });
  await POST(req("POST", "http://192.168.1.118:3000/api/invites", "{}"));
  expect(lib.inviteEmployee).toHaveBeenCalledWith(expect.objectContaining({ redirectTo: "https://fruit.vercel.app/set-password" }));
});

it("copes with a missing token and bad JSON", async () => {
  createAdminClient.mockReturnValue({} as never);
  lib.inviteEmployee.mockResolvedValue({ status: 401, body: { message: "Sign in again" } });
  expect((await POST(req("POST", "https://a.example/api/invites", "not json", { Authorization: "Basic x" }))).status).toBe(401);
  expect(lib.inviteEmployee).toHaveBeenCalledWith(expect.objectContaining({ accessToken: null, input: {} }));
});

it("cancels an invite by id", async () => {
  const admin = {} as never;
  createAdminClient.mockReturnValue(admin);
  lib.cancelInvite.mockResolvedValue({ status: 200, body: { message: "Invite to a@b.co cancelled." } });
  const res = await DELETE(req("DELETE", "https://a.example/api/invites/u9", undefined, { Authorization: "Bearer tok" }), { params: Promise.resolve({ id: "u9" }) });
  expect(await res.json()).toEqual({ message: "Invite to a@b.co cancelled." });
  expect(lib.cancelInvite).toHaveBeenCalledWith({ admin, accessToken: "tok", userId: "u9" });
});

it("removes a team member by id", async () => {
  const admin = {} as never;
  createAdminClient.mockReturnValue(admin);
  lib.removeMember.mockResolvedValue({ status: 200, body: { message: "Eli Ruiz was removed from the team." } });
  const res = await REMOVE(req("DELETE", "https://a.example/api/team/u3", undefined, { Authorization: "Bearer tok" }), { params: Promise.resolve({ id: "u3" }) });
  expect(res.status).toBe(200);
  expect(lib.removeMember).toHaveBeenCalledWith({ admin, accessToken: "tok", userId: "u3" });
  createAdminClient.mockReturnValue(null);
  expect((await REMOVE(req("DELETE", "https://a.example/api/team/u3"), { params: Promise.resolve({ id: "u3" }) })).status).toBe(503);
});

it("refuses to build the service-key client in a browser", () => {
  const real = jest.requireActual("@/lib/supabaseAdmin") as typeof adminModule;
  // An empty key, not undefined: undefined would fall back to SUPABASE_SERVICE_ROLE_KEY from .env.local.
  expect(real.createAdminClient("https://x.supabase.co", "")).toBeNull();
  (global as { window?: unknown }).window = {};
  try {
    expect(() => real.createAdminClient("https://x.supabase.co", "k")).toThrow(/server-only/);
  } finally {
    delete (global as { window?: unknown }).window;
  }
});
