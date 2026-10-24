-- Manual check for the scans table and trace_item(). Paste into the SQL Editor
-- after schema.sql + seed.sql. Everything runs in a transaction and is rolled back.
begin;

-- Same scan id sent twice (a retried sync) → still exactly one row.
insert into scans (id, company_id, item_id, scanned_by, scanned_at)
select '99999999-0000-4000-8000-000000000001', p.company_id, '00000000-0000-0000-0000-0000000b1001', p.id, now()
from profiles p where p.role = 'employee' limit 1
on conflict (id) do nothing;

insert into scans (id, company_id, item_id, scanned_by, scanned_at)
select '99999999-0000-4000-8000-000000000001', p.company_id, '00000000-0000-0000-0000-0000000b1001', p.id, now()
from profiles p where p.role = 'employee' limit 1
on conflict (id) do nothing;

select count(*) as rows_for_one_scan_id   -- expect 1
from scans where id = '99999999-0000-4000-8000-000000000001';

-- Public trace: expect item_type "Bin", public Harvest Date only (no Weight), one scan.
select public.trace_item('00000000-0000-0000-0000-0000000b1001');

-- Unknown item → null.
select public.trace_item('00000000-0000-0000-0000-000000000000');

rollback;
