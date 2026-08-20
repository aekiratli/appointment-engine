CREATE EXTENSION IF NOT EXISTS btree_gist;

DO $role$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'appointment_engine_app') THEN
    CREATE ROLE appointment_engine_app NOLOGIN;
  END IF;
END
$role$;

GRANT appointment_engine_app TO CURRENT_USER;
GRANT USAGE ON SCHEMA public TO appointment_engine_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO appointment_engine_app;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO appointment_engine_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO appointment_engine_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO appointment_engine_app;

-- The stored segments are the database-level source of truth for occupancy.
-- Two active segments for the same resource may touch, but may not overlap.
ALTER TABLE reservation_segments
ADD CONSTRAINT reservation_segments_no_overlap
EXCLUDE USING gist (
  resource_id WITH =,
  tstzrange(starts_at, ends_at, '[)') WITH &&
)
WHERE (blocks_availability);

ALTER TABLE reservation_segments
ADD CONSTRAINT reservation_segments_positive_range CHECK (ends_at > starts_at);

ALTER TABLE time_off
ADD CONSTRAINT time_off_positive_range CHECK (ends_at > starts_at);

ALTER TABLE services
ADD CONSTRAINT services_positive_duration CHECK (duration_min > 0);

-- One location-level row and one resource-level row per weekday. PostgreSQL
-- treats NULLs as distinct in ordinary unique constraints, hence two indexes.
CREATE UNIQUE INDEX weekly_schedules_location_day_unique
ON weekly_schedules (tenant_id, location_id, weekday)
WHERE resource_id IS NULL;

CREATE UNIQUE INDEX weekly_schedules_resource_day_unique
ON weekly_schedules (tenant_id, location_id, resource_id, weekday)
WHERE resource_id IS NOT NULL;

-- All tenant-bearing operational tables use the transaction-local tenant id
-- set by withTenant(). Membership bootstrap and public slug resolution use the
-- privileged server connection before entering a tenant transaction.
DO $security$
DECLARE
  table_name text;
BEGIN
  FOREACH table_name IN ARRAY ARRAY[
    'memberships', 'locations', 'services', 'location_services', 'resources',
    'resource_locations', 'resource_services', 'weekly_schedules',
    'schedule_breaks', 'time_off', 'customers', 'appointments',
    'appointment_items', 'reservation_segments', 'idempotency_records'
  ]
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', table_name);
    EXECUTE format(
      'CREATE POLICY tenant_isolation ON %I USING (tenant_id = nullif(current_setting(''app.tenant_id'', true), '''')::uuid) WITH CHECK (tenant_id = nullif(current_setting(''app.tenant_id'', true), '''')::uuid)',
      table_name
    );
  END LOOP;
END
$security$;

ALTER TABLE tenants ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON tenants
USING (id = nullif(current_setting('app.tenant_id', true), '')::uuid)
WITH CHECK (id = nullif(current_setting('app.tenant_id', true), '')::uuid);
