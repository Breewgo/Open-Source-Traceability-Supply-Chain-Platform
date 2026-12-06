-- Sample data. Run AFTER schema.sql.
-- Step 1 (Supabase dashboard → Authentication → Users → Add user), create:
--   admin@test.com     (check "Auto Confirm User")
--   employee@test.com  (check "Auto Confirm User")
-- Step 2: run this file in the SQL editor.

insert into companies (id, name) values
  ('00000000-0000-0000-0000-000000000001', 'Demo Pomegranate Farm');

insert into profiles (id, company_id, full_name, role, email)
select id, '00000000-0000-0000-0000-000000000001', 'Demo Admin', 'admin', lower(email)
from auth.users where email = 'admin@test.com';

insert into profiles (id, company_id, full_name, role, email)
select id, '00000000-0000-0000-0000-000000000001', 'Demo Employee', 'employee', lower(email)
from auth.users where email = 'employee@test.com';

-- Item types: Bin is the base; Field, Truck contain Bins; Route contains Trucks.
insert into item_types (id, company_id, name, child_type_id) values
  ('00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-000000000001', 'Bin',         null),
  ('00000000-0000-0000-0000-0000000000f1', '00000000-0000-0000-0000-000000000001', 'Field',       '00000000-0000-0000-0000-0000000000b1'),
  ('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-000000000001', 'Truck',       '00000000-0000-0000-0000-0000000000b1'),
  ('00000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-000000000001', 'Route',       '00000000-0000-0000-0000-0000000000a1'),
  ('00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-000000000001', 'Juice Batch', '00000000-0000-0000-0000-0000000000a1');

insert into field_definitions (item_type_id, key, label, field_type, options, required, is_public, sort_order) values
  -- Field
  ('00000000-0000-0000-0000-0000000000f1', 'field_name',   'Field Name',   'text',   '[]', true,  true,  0),
  ('00000000-0000-0000-0000-0000000000f1', 'section',      'Section',      'text',   '[]', false, false, 1),
  ('00000000-0000-0000-0000-0000000000f1', 'variety',      'Variety',      'select', '["Wonderful","Granada","Parfianka"]', true, true, 2),
  -- Bin
  ('00000000-0000-0000-0000-0000000000b1', 'harvest_date', 'Harvest Date', 'date',   '[]', true,  true,  0),
  ('00000000-0000-0000-0000-0000000000b1', 'weight_lbs',   'Weight (lbs)', 'number', '[]', false, false, 1),
  ('00000000-0000-0000-0000-0000000000b1', 'bin_name',     'Bin Name',     'text',   '[]', false, false, 2),
  -- Truck
  ('00000000-0000-0000-0000-0000000000a1', 'plate',        'License Plate','text',   '[]', true,  false, 0),
  ('00000000-0000-0000-0000-0000000000a1', 'location',  'Location Name',  'text',   '[]', true,  true,  1),
  ('00000000-0000-0000-0000-0000000000a1', 'street',  'Street',  'text',   '[]', true,  false,  2),
  ('00000000-0000-0000-0000-0000000000a1', 'state',  'State',  'text',   '[]', true,  false,  3),
  ('00000000-0000-0000-0000-0000000000a1', 'city', 'City', 'text', '[]', true, false, 4),
  ('00000000-0000-0000-0000-0000000000a1', 'postal',  'Postal/Zip Code',  'text',   '[]', true,  false,  5),
  ('00000000-0000-0000-0000-0000000000a1', 'country',  'Country',  'text',   '[]', true,  false,  6),

  -- Route shipment
  ('00000000-0000-0000-0000-0000000000d1', 'route_name', 'Route Name', 'text', '[]', true, false, 0),

  -- Juice Batch
  ('00000000-0000-0000-0000-0000000000c1', 'batch_number', 'Batch #',      'text',   '[]', true,  true,  0),
  ('00000000-0000-0000-0000-0000000000c1', 'volume_l',     'Volume (L)',   'number', '[]', false, false, 1),
  ('00000000-0000-0000-0000-0000000000c1', 'bottling_date','Bottling Date','date',   '[]', true,  true,  2);

-- Lab 4.1: one registered Bin to put on a printed test QR code.
-- Its QR code holds the consumer URL  <app-url>/trace/00000000-0000-0000-0000-0000000b1001
-- (generate it with: npm run qr -- <app-url>).
insert into items (id, company_id, item_type_id, data, created_by)
select '00000000-0000-0000-0000-0000000b1001',
       '00000000-0000-0000-0000-000000000001',
       '00000000-0000-0000-0000-0000000000b1',
       '{"harvest_date": "2026-10-01", "weight_lbs": 850, "bin_name": "North Orchard Bin 01"}'::jsonb,
       id
from auth.users where email = 'admin@test.com';
