import { createPublicClient } from "@/lib/supabase";

const OLD_ENV = process.env;

afterEach(() => {
  process.env = OLD_ENV;
});

describe("createPublicClient", () => {
  it("returns null when Supabase isn't configured", () => {
    expect(createPublicClient("", "")).toBeNull();
    process.env = { ...OLD_ENV };
    delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    expect(createPublicClient(undefined, "key")).toBeNull();
  });

  it("builds a client that never stores a session", async () => {
    const client = createPublicClient("https://example.supabase.co", "anon-key");
    expect(client).not.toBeNull();
    const { data } = await client!.auth.getSession();
    expect(data.session).toBeNull();
  });
});

describe("browser client", () => {
  beforeEach(() => {
    jest.resetModules();
  });

  afterEach(() => {
    delete (globalThis as { window?: unknown }).window;
  });

  it("is off until the env vars are set", async () => {
    process.env = { ...OLD_ENV, NEXT_PUBLIC_SUPABASE_URL: "", NEXT_PUBLIC_SUPABASE_ANON_KEY: "" };
    const mod = await import("@/lib/supabase");
    expect(mod.isConfigured).toBe(false);
    expect(mod.supabase).toBeNull();
  });

  it("is created in the browser from NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY", async () => {
    (globalThis as { window?: unknown }).window = globalThis;
    process.env = { ...OLD_ENV, NEXT_PUBLIC_SUPABASE_URL: "https://example.supabase.co", NEXT_PUBLIC_SUPABASE_ANON_KEY: "k" };
    const mod = await import("@/lib/supabase");
    expect(mod.isConfigured).toBe(true);
    expect(mod.supabase).not.toBeNull();
  });

  it("is not created during server rendering (no window)", async () => {
    process.env = { ...OLD_ENV, NEXT_PUBLIC_SUPABASE_URL: "https://example.supabase.co", NEXT_PUBLIC_SUPABASE_ANON_KEY: "k" };
    const mod = await import("@/lib/supabase");
    expect(mod.isConfigured).toBe(true);
    expect(mod.supabase).toBeNull();
  });
});
