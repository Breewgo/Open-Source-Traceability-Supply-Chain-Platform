import fs from "node:fs";
import path from "node:path";
import type { PGlite, Transaction } from "@electric-sql/pglite";
import { ADMIN_ID, COMPANY_ID, EMPLOYEE_ID, TEST_BIN_ID, as, createDb } from "../helpers/pgdb";

const SCAN_ID = "11111111-0000-4000-8000-000000000001";
const OTHER_COMPANY_ID = "00000000-0000-0000-0000-000000000099";
const OTHER_ROUTE_ID = "00000000-0000-4000-8000-00000000a901";
const OWN_TRUCK_ID = "00000000-0000-4000-8000-00000000a902";
let db: PGlite;

beforeAll(async () => {
  db = await createDb();
}, 30000);

afterAll(() => db?.close());

// What the sync sends: supabase-js upsert(..., { onConflict: "id", ignoreDuplicates: true })
const insertScan = (tx: Transaction, overrides: Record<string, string> = {}) => {
  const row = { id: SCAN_ID, company_id: COMPANY_ID, item_id: TEST_BIN_ID, scanned_by: EMPLOYEE_ID, ...overrides };
  return tx.query(
    `insert into scans (id, company_id, item_id, scanned_by, scanned_at)
     values ($1, $2, $3, $4, '2026-10-22T20:00:00Z') on conflict (id) do nothing`,
    [row.id, row.company_id, row.item_id, row.scanned_by]
  );
};

describe("scans table", () => {
  it("keeps exactly one row when the same scan is synced twice", async () => {
    await as(db, EMPLOYEE_ID, (tx) => insertScan(tx));
    await as(db, EMPLOYEE_ID, (tx) => insertScan(tx));
    const { rows } = await db.query<{ n: number }>("select count(*)::int as n from scans where id = $1", [SCAN_ID]);
    expect(rows[0].n).toBe(1);
  });

  it("stamps received_at on the server", async () => {
    const { rows } = await db.query<{ received_at: Date }>("select received_at from scans where id = $1", [SCAN_ID]);
    expect(rows[0].received_at).toBeInstanceOf(Date);
  });

  it("rejects a scan recorded in someone else's name", async () => {
    await expect(
      as(db, EMPLOYEE_ID, (tx) => insertScan(tx, { id: "11111111-0000-4000-8000-000000000002", scanned_by: ADMIN_ID }))
    ).rejects.toThrow(/row-level security/);
  });

  it("rejects a scan of an item that doesn't exist", async () => {
    await expect(
      as(db, EMPLOYEE_ID, (tx) =>
        insertScan(tx, { id: "11111111-0000-4000-8000-000000000003", item_id: "22222222-0000-4000-8000-000000000000" })
      )
    ).rejects.toThrow();
  });

  it("is append-only for employees and admins", async () => {
    for (const user of [EMPLOYEE_ID, ADMIN_ID]) {
      const upd = await as(db, user, (tx) => tx.query("update scans set scanned_at = now() where id = $1", [SCAN_ID]));
      const del = await as(db, user, (tx) => tx.query("delete from scans where id = $1", [SCAN_ID]));
      expect(upd.affectedRows).toBe(0);
      expect(del.affectedRows).toBe(0);
    }
  });

  it("lets signed-in coworkers read scans but not anonymous visitors", async () => {
    const admin = await as(db, ADMIN_ID, (tx) => tx.query("select id from scans"));
    const anon = await as(db, null, (tx) => tx.query("select id from scans"));
    expect((admin.rows as { id: string }[]).map((r) => r.id)).toEqual([SCAN_ID]);
    expect(anon.rows).toEqual([]);
  });

  it("is published for Supabase Realtime", async () => {
    const { rows } = await db.query(
      "select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'scans'"
    );
    expect(rows).toHaveLength(1);
  });

  it("allows trip stops to omit device GPS coordinates", async () => {
    const { rows } = await db.query<{ column_name: string; is_nullable: string }>(
      `select column_name, is_nullable
       from information_schema.columns
       where table_schema = 'public'
         and table_name = 'trip_stops'
         and column_name in ('latitude', 'longitude')
       order by column_name`
    );
    expect(rows).toEqual([
      { column_name: "latitude", is_nullable: "YES" },
      { column_name: "longitude", is_nullable: "YES" },
    ]);
  });
});

describe("trip company isolation", () => {
  it("only starts shipments from same-company Route items with Truck as their child", async () => {
    const invalidSessionId = "00000000-0000-4000-8000-00000000a908";
    await expect(as(db, EMPLOYEE_ID, (tx) => tx.query(
      `insert into route_sessions (id, company_id, route_item_id, created_by, started_at)
       values ($1, $2, $3, $4, now())`,
      [invalidSessionId, COMPANY_ID, TEST_BIN_ID, EMPLOYEE_ID]
    ))).rejects.toThrow(/row-level security/i);
  });

  it("lets a coworker finalize a shared shipment draft", async () => {
    const routeItemId = "00000000-0000-4000-8000-00000000a909";
    const routeId = "00000000-0000-4000-8000-00000000a910";
    await db.exec(`
      insert into items (id, company_id, item_type_id, data, created_by)
      values ('${routeItemId}', '${COMPANY_ID}', '00000000-0000-0000-0000-0000000000d1',
        '{"route_name":"Shared draft"}', '${ADMIN_ID}');
      insert into route_sessions (id, company_id, route_item_id, created_by, started_at)
      values ('${routeId}', '${COMPANY_ID}', '${routeItemId}', '${ADMIN_ID}', now());
    `);

    const result = await as(db, EMPLOYEE_ID, (tx) => tx.query(
      "update route_sessions set finalized_at = now() where id = $1",
      [routeId]
    ));
    expect(result.affectedRows).toBe(1);
  });

  it("accepts truck type names using the scanner's case-insensitive trimmed rule", async () => {
    const alternateTruckTypeId = "00000000-0000-0000-0000-0000000000a2";
    const alternateTruckId = "00000000-0000-4000-8000-00000000a904";
    const routeId = "00000000-0000-4000-8000-00000000a905";
    const tripId = "00000000-0000-4000-8000-00000000a906";
    await db.exec(`
      insert into item_types (id, company_id, name)
      values ('${alternateTruckTypeId}', '${COMPANY_ID}', ' tRuCk ');
      insert into items (id, company_id, item_type_id, data, created_by)
      values ('${alternateTruckId}', '${COMPANY_ID}', '${alternateTruckTypeId}', '{}', '${EMPLOYEE_ID}');
      insert into items (id, company_id, item_type_id, data, created_by)
      values ('00000000-0000-4000-8000-00000000a907', '${COMPANY_ID}',
        '00000000-0000-0000-0000-0000000000d1', '{"route_name":"Shared shipment"}', '${EMPLOYEE_ID}');
      insert into route_sessions (id, company_id, route_item_id, created_by, started_at)
      values ('${routeId}', '${COMPANY_ID}', '00000000-0000-4000-8000-00000000a907', '${EMPLOYEE_ID}', now());
    `);

    await as(db, EMPLOYEE_ID, (tx) =>
      tx.query(
        `insert into trips (id, route_session_id, company_id, truck_item_id, created_by, started_at)
         values ($1, $2, $3, $4, $5, now())`,
        [tripId, routeId, COMPANY_ID, alternateTruckId, EMPLOYEE_ID]
      )
    );

    const { rows } = await db.query("select id from trips where id = $1", [tripId]);
    expect(rows).toHaveLength(1);
  });

  it("rejects trips whose route session belongs to another company", async () => {
    await db.exec(`
      insert into companies (id, name) values ('${OTHER_COMPANY_ID}', 'Other Company')
      on conflict (id) do nothing;
      insert into route_sessions (id, company_id, created_by, started_at)
      values ('${OTHER_ROUTE_ID}', '${OTHER_COMPANY_ID}', '${EMPLOYEE_ID}', now());
      insert into items (id, company_id, item_type_id, data, created_by)
      values ('${OWN_TRUCK_ID}', '${COMPANY_ID}', '00000000-0000-0000-0000-0000000000a1', '{}', '${EMPLOYEE_ID}');
    `);

    const insertMismatchedTrip = (tx: Transaction) => tx.query(
      `insert into trips (id, route_session_id, company_id, truck_item_id, created_by, started_at)
       values ('00000000-0000-4000-8000-00000000a903', $1, $2, $3, $4, now())`,
      [OTHER_ROUTE_ID, COMPANY_ID, OWN_TRUCK_ID, EMPLOYEE_ID]
    );

    await expect(db.transaction(insertMismatchedTrip)).rejects.toThrow(/foreign key/i);
    await expect(as(db, EMPLOYEE_ID, insertMismatchedTrip)).rejects.toThrow(/row-level security/i);
  });

  it("rejects trips whose truck belongs to another company", async () => {
    const otherCompanyTruckId = "00000000-0000-4000-8000-00000000a911";
    const routeItemId = "00000000-0000-4000-8000-00000000a912";
    const routeId = "00000000-0000-4000-8000-00000000a913";
    await db.exec(`
      insert into companies (id, name) values ('${OTHER_COMPANY_ID}', 'Other Company')
      on conflict (id) do nothing;
      insert into items (id, company_id, item_type_id, data, created_by)
      values ('${otherCompanyTruckId}', '${OTHER_COMPANY_ID}',
        '00000000-0000-0000-0000-0000000000a1', '{}', '${EMPLOYEE_ID}');
      insert into items (id, company_id, item_type_id, data, created_by)
      values ('${routeItemId}', '${COMPANY_ID}', '00000000-0000-0000-0000-0000000000d1',
        '{"route_name":"Company A shipment"}', '${EMPLOYEE_ID}');
      insert into route_sessions (id, company_id, route_item_id, created_by, started_at)
      values ('${routeId}', '${COMPANY_ID}', '${routeItemId}', '${EMPLOYEE_ID}', now());
    `);

    const insertMismatchedTrip = (tx: Transaction) => tx.query(
      `insert into trips (id, route_session_id, company_id, truck_item_id, created_by, started_at)
       values ('00000000-0000-4000-8000-00000000a914', $1, $2, $3, $4, now())`,
      [routeId, COMPANY_ID, otherCompanyTruckId, EMPLOYEE_ID]
    );

    await expect(db.transaction(insertMismatchedTrip)).rejects.toThrow(/foreign key/i);
    await expect(as(db, EMPLOYEE_ID, insertMismatchedTrip)).rejects.toThrow(/row-level security/i);
  });
});

describe("trace_item() for the public consumer page", () => {
  it("returns public fields and scan history to anonymous visitors", async () => {
    const { rows } = await as(db, null, (tx) => tx.query<{ t: Record<string, unknown> }>("select public.trace_item($1) as t", [TEST_BIN_ID]));
    const trace = rows[0].t;
    expect(trace).toMatchObject({ id: TEST_BIN_ID, item_type: "Bin", company: "Demo Pomegranate Farm" });
    // Harvest Date is public; Weight is not.
    expect(trace.details).toEqual([{ label: "Harvest Date", value: "2026-10-01" }]);
    expect(trace.scans).toEqual([{ id: SCAN_ID, scanned_at: expect.any(String) }]);
    expect(JSON.stringify(trace)).not.toContain(EMPLOYEE_ID);
  });

  it("returns null for an unknown item", async () => {
    const { rows } = await as(db, null, (tx) =>
      tx.query<{ t: unknown }>("select public.trace_item($1) as t", ["00000000-0000-0000-0000-000000000000"])
    );
    expect(rows[0].t).toBeNull();
  });
});

it("applies the Route shipping migration and keeps its consumer lookup service-role only", async () => {
  await db.exec(`
    update field_definitions
    set is_public = true
    where item_type_id = '00000000-0000-0000-0000-0000000000d1'
      and key = 'route_name'
  `);
  await db.exec(`
    drop function public.trace_route_item_stops(uuid);
    create function public.trace_route_item_stops(p_route_item_id uuid)
    returns table (
      trip_id uuid, id uuid, label text, latitude double precision, longitude double precision,
      recorded_at timestamptz, finalized_at timestamptz, truck_label text, scans jsonb
    )
    language sql as $$
      select null::uuid, null::uuid, null::text, null::double precision,
        null::double precision, null::timestamptz, null::timestamptz, null::text, null::jsonb
      where false
    $$
  `);
  const migration = fs.readFileSync(
    path.join(__dirname, "../../supabase/migrations/20261206000000_route_items_shipping.sql"),
    "utf8"
  );
  await db.exec(migration);

  const { rows } = await db.query<{ is_public: boolean; anon_can_execute: boolean; service_can_execute: boolean }>(
    `select f.is_public,
      has_function_privilege('anon', 'public.trace_route_item_stops(uuid)', 'execute') as anon_can_execute,
      has_function_privilege('service_role', 'public.trace_route_item_stops(uuid)', 'execute') as service_can_execute
     from field_definitions f
     where f.item_type_id = '00000000-0000-0000-0000-0000000000d1'
       and f.key = 'route_name'`
  );
  expect(rows).toEqual([{ is_public: false, anon_can_execute: false, service_can_execute: true }]);
});

describe("trace_stops() for the public consumer map", () => {
  it("returns only the second stop where the item was scanned, not earlier route stops", async () => {
    const routeItemId = "00000000-0000-4000-8000-00000000a915";
    const truckId = "00000000-0000-4000-8000-00000000a916";
    const routeId = "00000000-0000-4000-8000-00000000a917";
    const tripId = "00000000-0000-4000-8000-00000000a918";
    const firstStopId = "00000000-0000-4000-8000-00000000a919";
    const secondStopId = "00000000-0000-4000-8000-00000000a920";
    await db.exec(`
      insert into items (id, company_id, item_type_id, data, created_by) values
        ('${routeItemId}', '${COMPANY_ID}', '00000000-0000-0000-0000-0000000000d1',
          '{"route_name":"Two-stop delivery"}', '${EMPLOYEE_ID}'),
        ('${truckId}', '${COMPANY_ID}', '00000000-0000-0000-0000-0000000000a1',
          '{}', '${EMPLOYEE_ID}');
      insert into route_sessions (id, company_id, route_item_id, created_by, started_at, finalized_at)
      values ('${routeId}', '${COMPANY_ID}', '${routeItemId}', '${EMPLOYEE_ID}',
        '2026-10-01T09:00:00Z', '2026-10-01T12:00:00Z');
      insert into trips (id, route_session_id, company_id, truck_item_id, created_by, started_at)
      values ('${tripId}', '${routeId}', '${COMPANY_ID}', '${truckId}', '${EMPLOYEE_ID}', '2026-10-01T09:00:00Z');
      insert into trip_stops (id, trip_id, stop_order, label, latitude, longitude, recorded_at, created_by) values
        ('${firstStopId}', '${tripId}', 1, 'Before pickup', null, null, '2026-10-01T10:00:00Z', '${EMPLOYEE_ID}'),
        ('${secondStopId}', '${tripId}', 2, 'Pickup stop', null, null, '2026-10-01T11:00:00Z', '${EMPLOYEE_ID}');
      insert into scans (id, company_id, item_id, trip_stop_id, scanned_by, scanned_at)
      values ('00000000-0000-4000-8000-00000000a921', '${COMPANY_ID}', '${TEST_BIN_ID}',
        '${secondStopId}', '${EMPLOYEE_ID}', '2026-10-01T11:05:00Z');
    `);

    const { rows } = await db.query<{ id: string; label: string }>(
      `select id::text, label from public.trace_stops($1)`,
      [TEST_BIN_ID]
    );
    expect(rows).toEqual([{ id: secondStopId, label: "Pickup stop" }]);
  });

  it("returns only exact item scans from its latest route session", async () => {
    await as(db, EMPLOYEE_ID, async (tx) => {
      await tx.exec(`
        insert into items (id, company_id, item_type_id, data, created_by) values
          ('00000000-0000-4000-8000-00000000a101', '${COMPANY_ID}', '00000000-0000-0000-0000-0000000000a1', '{}', '${EMPLOYEE_ID}'),
          ('00000000-0000-4000-8000-00000000a102', '${COMPANY_ID}', '00000000-0000-0000-0000-0000000000a1', '{}', '${EMPLOYEE_ID}'),
          ('00000000-0000-4000-8000-00000000a103', '${COMPANY_ID}', '00000000-0000-0000-0000-0000000000a1', '{}', '${EMPLOYEE_ID}'),
          ('00000000-0000-4000-8000-00000000a104', '${COMPANY_ID}', '00000000-0000-0000-0000-0000000000a1', '{}', '${EMPLOYEE_ID}'),
          ('00000000-0000-4000-8000-00000000a105', '${COMPANY_ID}', '00000000-0000-0000-0000-0000000000a1', '{}', '${EMPLOYEE_ID}'),
          ('00000000-0000-4000-8000-00000000a106', '${COMPANY_ID}', '00000000-0000-0000-0000-0000000000a1', '{}', '${EMPLOYEE_ID}')
      `);
      await tx.exec(`
        insert into items (id, company_id, item_type_id, data, created_by) values
          ('00000000-0000-4000-8000-00000000a601', '${COMPANY_ID}', '00000000-0000-0000-0000-0000000000d1', '{"route_name":"Old shipment"}', '${EMPLOYEE_ID}'),
          ('00000000-0000-4000-8000-00000000a602', '${COMPANY_ID}', '00000000-0000-0000-0000-0000000000d1', '{"route_name":"Current shipment"}', '${EMPLOYEE_ID}'),
          ('00000000-0000-4000-8000-00000000a603', '${COMPANY_ID}', '00000000-0000-0000-0000-0000000000d1', '{"route_name":"Draft shipment"}', '${EMPLOYEE_ID}')
      `);
      await tx.exec(`
        insert into route_sessions (id, company_id, route_item_id, created_by, started_at, finalized_at) values
          ('00000000-0000-4000-8000-00000000a301', '${COMPANY_ID}', '00000000-0000-4000-8000-00000000a601', '${EMPLOYEE_ID}', '2026-11-18T16:00:00Z', '2026-11-18T18:00:00Z'),
          ('00000000-0000-4000-8000-00000000a302', '${COMPANY_ID}', '00000000-0000-4000-8000-00000000a602', '${EMPLOYEE_ID}', '2026-11-22T04:00:00Z', '2026-11-22T05:00:00Z'),
          ('00000000-0000-4000-8000-00000000a303', '${COMPANY_ID}', '00000000-0000-4000-8000-00000000a603', '${EMPLOYEE_ID}', '2026-11-22T06:00:00Z', null)
      `);
      await tx.exec(`
        insert into trips (id, route_session_id, company_id, truck_item_id, created_by, started_at) values
          ('00000000-0000-4000-8000-00000000a201', '00000000-0000-4000-8000-00000000a301', '${COMPANY_ID}', '00000000-0000-4000-8000-00000000a101', '${EMPLOYEE_ID}', '2026-11-18T16:00:00Z'),
          ('00000000-0000-4000-8000-00000000a202', '00000000-0000-4000-8000-00000000a301', '${COMPANY_ID}', '00000000-0000-4000-8000-00000000a102', '${EMPLOYEE_ID}', '2026-11-18T17:00:00Z'),
          ('00000000-0000-4000-8000-00000000a203', '00000000-0000-4000-8000-00000000a302', '${COMPANY_ID}', '00000000-0000-4000-8000-00000000a103', '${EMPLOYEE_ID}', '2026-11-22T04:00:00Z'),
          ('00000000-0000-4000-8000-00000000a204', '00000000-0000-4000-8000-00000000a302', '${COMPANY_ID}', '00000000-0000-4000-8000-00000000a104', '${EMPLOYEE_ID}', '2026-11-22T04:10:00Z'),
          ('00000000-0000-4000-8000-00000000a205', '00000000-0000-4000-8000-00000000a302', '${COMPANY_ID}', '00000000-0000-4000-8000-00000000a105', '${EMPLOYEE_ID}', '2026-11-22T04:20:00Z'),
          ('00000000-0000-4000-8000-00000000a206', '00000000-0000-4000-8000-00000000a303', '${COMPANY_ID}', '00000000-0000-4000-8000-00000000a106', '${EMPLOYEE_ID}', '2026-11-22T06:00:00Z')
      `);
      await tx.exec(`
        insert into trip_stops (id, trip_id, stop_order, label, latitude, longitude, recorded_at, created_by) values
          ('00000000-0000-4000-8000-00000000a401', '00000000-0000-4000-8000-00000000a201', 1, 'Old home', null, null, '2026-11-18T16:00:00Z', '${EMPLOYEE_ID}'),
          ('00000000-0000-4000-8000-00000000a402', '00000000-0000-4000-8000-00000000a202', 1, 'Old UCSD', null, null, '2026-11-18T17:00:00Z', '${EMPLOYEE_ID}'),
          ('00000000-0000-4000-8000-00000000a403', '00000000-0000-4000-8000-00000000a203', 1, 'Current home', null, null, '2026-11-22T04:00:00Z', '${EMPLOYEE_ID}'),
          ('00000000-0000-4000-8000-00000000a404', '00000000-0000-4000-8000-00000000a203', 2, 'Pickup location', 38.5, -121.4, '2026-11-22T04:05:00Z', '${EMPLOYEE_ID}'),
          ('00000000-0000-4000-8000-00000000a405', '00000000-0000-4000-8000-00000000a204', 1, 'UCSC', null, null, '2026-11-22T04:10:00Z', '${EMPLOYEE_ID}'),
          ('00000000-0000-4000-8000-00000000a406', '00000000-0000-4000-8000-00000000a205', 1, 'UCLA', null, null, '2026-11-22T04:20:00Z', '${EMPLOYEE_ID}'),
          ('00000000-0000-4000-8000-00000000a407', '00000000-0000-4000-8000-00000000a206', 1, 'Unfinished route', null, null, '2026-11-22T06:00:00Z', '${EMPLOYEE_ID}')
      `);
      await tx.exec(`
        insert into scans (id, company_id, item_id, trip_stop_id, scanned_by, scanned_at) values
          ('00000000-0000-4000-8000-00000000a501', '${COMPANY_ID}', '${TEST_BIN_ID}', '00000000-0000-4000-8000-00000000a401', '${EMPLOYEE_ID}', '2026-11-18T16:01:00Z'),
          ('00000000-0000-4000-8000-00000000a502', '${COMPANY_ID}', '${TEST_BIN_ID}', '00000000-0000-4000-8000-00000000a402', '${EMPLOYEE_ID}', '2026-11-18T17:01:00Z'),
          ('00000000-0000-4000-8000-00000000a503', '${COMPANY_ID}', '${TEST_BIN_ID}', '00000000-0000-4000-8000-00000000a404', '${EMPLOYEE_ID}', '2026-11-22T04:06:00Z'),
          ('00000000-0000-4000-8000-00000000a504', '${COMPANY_ID}', '${TEST_BIN_ID}', '00000000-0000-4000-8000-00000000a405', '${EMPLOYEE_ID}', '2026-11-22T04:11:00Z'),
          ('00000000-0000-4000-8000-00000000a505', '${COMPANY_ID}', '${TEST_BIN_ID}', '00000000-0000-4000-8000-00000000a406', '${EMPLOYEE_ID}', '2026-11-22T04:21:00Z'),
          ('00000000-0000-4000-8000-00000000a506', '${COMPANY_ID}', '${TEST_BIN_ID}', '00000000-0000-4000-8000-00000000a407', '${EMPLOYEE_ID}', '2026-11-22T06:01:00Z')
      `);
    });
    await db.exec(`
      update items
      set data = '{"location":"Changed truck name","street":"999 Changed St"}'::jsonb
      where id = '00000000-0000-4000-8000-00000000a103'
    `);

    const { rows } = await db.query<{
      trip_id: string;
      id: string;
      label: string;
      latitude: number | null;
      longitude: number | null;
      recorded_at: string;
    }>(
      `select trip_id::text, id::text, label, latitude, longitude, recorded_at::text
       from public.trace_stops($1)
       order by recorded_at`,
      [TEST_BIN_ID]
    );
    expect(rows).toEqual([
      {
        trip_id: "00000000-0000-4000-8000-00000000a203",
        id: "00000000-0000-4000-8000-00000000a404",
        label: "Pickup location",
        latitude: 38.5,
        longitude: -121.4,
        recorded_at: "2026-11-22 04:05:00+00",
      },
      {
        trip_id: "00000000-0000-4000-8000-00000000a204",
        id: "00000000-0000-4000-8000-00000000a405",
        label: "UCSC",
        latitude: null,
        longitude: null,
        recorded_at: "2026-11-22 04:10:00+00",
      },
      {
        trip_id: "00000000-0000-4000-8000-00000000a205",
        id: "00000000-0000-4000-8000-00000000a406",
        label: "UCLA",
        latitude: null,
        longitude: null,
        recorded_at: "2026-11-22 04:20:00+00",
      },
    ]);

    const routeItemId = "00000000-0000-4000-8000-00000000a602";
    const routeStops = await db.query<{ label: string }>(
      `select label from public.trace_route_item_stops($1) order by recorded_at`,
      [routeItemId]
    );
    expect(routeStops.rows.map(({ label }) => label)).toEqual([
      "Current home",
      "Pickup location",
      "UCSC",
      "UCLA",
    ]);

    const routeDetails = await db.query<{
      finalized_at: string;
      scans: { id: string; label: string; scanned_at: string }[];
    }>(
      `select finalized_at::text, scans
       from public.trace_route_item_stops($1)
       where label = 'Pickup location'`,
      [routeItemId]
    );
    expect(routeDetails.rows[0]).toMatchObject({
      finalized_at: expect.any(String),
      scans: [{
        id: "00000000-0000-4000-8000-00000000a503",
        label: "North Orchard Bin 01",
        scanned_at: expect.any(String),
      }],
    });

    const draftStops = await db.query(
      `select id from public.trace_route_item_stops($1)`,
      ["00000000-0000-4000-8000-00000000a603"]
    );
    expect(draftStops.rows).toEqual([]);
  });

});
