import { inviteEmployee, inviteError, validateInvite } from "@/lib/invites";

// Error and permission paths with a minimal fake; the repeat-invite behaviour is
// tested against the real database in __tests__/supabase/invites.test.ts.
type Err = { message: string; status?: number; code?: string } | null;

function fakeAdmin({ role = "admin" as string | null, lookupError = null as Err, user = true } = {}) {
  const invites: unknown[] = [];
  const admin = {
    auth: {
      getUser: async () => (user ? { data: { user: { id: "admin-1" } }, error: null } : { data: { user: null }, error: { message: "bad" } }),
      admin: { inviteUserByEmail: async (...args: unknown[]) => (invites.push(args), { data: { user: null }, error: { message: "should not be called" } }) },
    },
    from: () => ({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => (lookupError ? { data: null, error: lookupError } : { data: role ? { company_id: "co-1", role } : null, error: null }),
        }),
      }),
    }),
  };
  return { admin: admin as never, invites };
}

const good = { fullName: "Maria", email: "maria@gmail.com", role: "employee" };
const run = (fake: ReturnType<typeof fakeAdmin>, input: unknown = good, token: string | null = "tok") =>
  inviteEmployee({ admin: fake.admin, accessToken: token, input, redirectTo: "https://app/set-password" });

it("only lets a signed-in admin invite", async () => {
  expect((await run(fakeAdmin(), good, null)).status).toBe(401);
  expect((await run(fakeAdmin({ user: false }))).status).toBe(401);
  expect((await run(fakeAdmin({ role: "employee" }))).body.message).toBe("Only admins can manage invites.");
  expect((await run(fakeAdmin({ role: null }))).status).toBe(403);
  expect((await run(fakeAdmin({ lookupError: { message: "db down" } }))).status).toBe(500);
});

it("checks the form before sending anything, including odd request bodies", async () => {
  const fake = fakeAdmin();
  expect((await run(fake, { ...good, email: "nope" })).body).toEqual({ message: "That doesn't look like an email address.", field: "email" });
  expect((await run(fake, { ...good, role: "owner" })).body.field).toBe("role");
  expect((await run(fake, null)).body).toEqual({ message: "Enter their name.", field: "fullName" });
  expect((await run(fake, [1, 2])).status).toBe(400);
  expect(fake.invites).toEqual([]);
});

it.each([
  [{ message: "A user with this email address has already been registered", status: 422, code: "email_exists" }, 409, "a@b.co already has an account."],
  [{ message: "Email address \"a@b.co\" is invalid", status: 400, code: "email_address_invalid" }, 400, /won't send email to that address/],
  [{ message: "Email address not authorized", status: 400, code: "email_address_not_authorized" }, 400, /won't send email/],
  [{ message: "email rate limit exceeded", status: 429, code: "over_email_send_rate_limit" }, 429, /Too many emails/],
  [{ message: "Error sending invite email", status: 500, code: "unexpected_failure" }, 502, /SMTP/],
  [{ message: "Something else", status: 500 }, 500, "Something else"],
  [null, 500, "The invite couldn't be sent."],
])("explains invite errors by their code (%o)", (error, status, message) => {
  const [s, m] = inviteError(error, "a@b.co");
  expect(s).toBe(status);
  expect(m).toEqual(typeof message === "string" ? message : expect.stringMatching(message));
});

it("doesn't mistake an invalid email for an email-settings problem", () => {
  // Supabase's message contains the word "Email"; only the code decides.
  expect(inviteError({ message: "Email address is invalid", status: 400, code: "email_address_invalid" }, "x@y.z")[0]).toBe(400);
});

it("validates names, emails and roles", () => {
  expect(validateInvite({ fullName: "x".repeat(81), email: "a@b.co", role: "admin" }).errors).toEqual({ fullName: "Keep the name under 80 characters." });
  expect(validateInvite({ fullName: " A ", email: " A@B.co ", role: "admin" })).toEqual({ errors: {}, value: { fullName: "A", email: "a@b.co", role: "admin" } });
  expect(validateInvite(undefined).errors).toMatchObject({ fullName: "Enter their name.", email: "Enter their email.", role: "Choose a role." });
});
