import type { PGlite } from "@electric-sql/pglite";
import { fetchTeam } from "@/lib/team";
import { ADMIN_ID, EMPLOYEE_ID, as, createDb } from "../helpers/pgdb";
import { pgliteRest } from "../helpers/pgliteRest";

// Team list and profile rules against the real schema (PGlite).
let db: PGlite;
beforeEach(async () => {
  db = await createDb();
  await db.query("update profiles set email = 'admin@test.com' where id = $1", [ADMIN_ID]);
}, 30000);
afterEach(() => db.close());

const query = (userId: string | null, sql: string, params: unknown[] = []) => as(db, userId, (tx) => tx.query(sql, params));

it("shows an admin their team with emails and who hasn't accepted yet", async () => {
  const pendingId = "00000000-0000-0000-0000-00000000aa01";
  await db.query("insert into auth.users (id, email) values ($1, 'new@gmail.com')", [pendingId]);
  await db.query("insert into profiles (id, company_id, full_name, role, email) select $1, company_id, 'New Person', 'employee', 'new@gmail.com' from profiles where id = $2", [pendingId, ADMIN_ID]);
  const team = await fetchTeam(pgliteRest(db, ADMIN_ID) as never);
  expect(team.map((m) => [m.fullName, m.email, m.pending])).toEqual(
    expect.arrayContaining([
      [expect.any(String), "admin@test.com", false],
      ["New Person", "new@gmail.com", true],
    ])
  );
});

describe("regression from review: employees can't see coworkers' emails", () => {
  it("can't read the email column", async () => {
    await expect(query(EMPLOYEE_ID, "select email from profiles")).rejects.toThrow(/permission denied/);
    await expect(query(EMPLOYEE_ID, "select * from profiles")).rejects.toThrow(/permission denied/);
  });

  it("can't call team_members()", async () => {
    await expect(fetchTeam(pgliteRest(db, EMPLOYEE_ID) as never)).rejects.toThrow("Only admins can see the team.");
  });

  it("can still read names and roles (scans and the recent-scans page need them)", async () => {
    const { rows } = await query(EMPLOYEE_ID, "select id, full_name, role from profiles");
    expect(rows.length).toBeGreaterThan(0);
  });
});

it("nobody can edit an email directly, not even an admin", async () => {
  await expect(query(ADMIN_ID, "update profiles set email = 'x@x.co' where id = $1", [EMPLOYEE_ID])).rejects.toThrow(/permission denied/);
});

it("won't let an employee make themselves an admin", async () => {
  const { rows } = await query(EMPLOYEE_ID, "update profiles set role = 'admin' where id = $1 returning id", [EMPLOYEE_ID]);
  expect(rows).toEqual([]);
  expect((await db.query<{ role: string }>("select role from profiles where id = $1", [EMPLOYEE_ID])).rows[0].role).toBe("employee");
});

it("hides profiles from anonymous visitors", async () => {
  await expect(query(null, "select id from profiles")).rejects.toThrow(/permission denied/);
});
