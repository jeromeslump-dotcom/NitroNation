/*
# Gearbox tuning assistant (single-tenant, no auth)

1. New Tables
- `cars`: one row per car. Stores the engine/vehicle data:
  - `name` (text, not null): car name/label
  - `power_kw` (numeric): max power in kW
  - `torque_nm` (numeric): max torque in Nm
  - `torque_rpm_min` / `torque_rpm_max` (numeric): RPM range at min torque curve values
  - `torque_min_rpm` / `torque_max_rpm` (numeric): torque curve values at min RPM points
  - `torque_curve_rpm` / `torque_curve_nm` (jsonb): curve sampling (RPM -> Nm) points
  - `gears_count` (int): number of gears (4 to 9)
- `gear_settings`: gearbox settings for a car:
  - `car_id` (uuid, FK to cars, cascade delete)
  - `final_drive` (numeric): final drive ratio
  - `ratios` (jsonb): array of gear ratios, index 0 = gear 1
  - `created_at` (timestamp)
- `runs`: drag run results used to analyze the setup:
  - `car_id` (uuid, FK to cars, cascade delete)
  - `gear_settings_id` (uuid, nullable FK to gear_settings, set null on delete)
  - `shifts` (jsonb): array of { gear, time_s, speed_kmh } at each shift
  - `final_time_s` (numeric): final time at 1 mile
  - `vmax_kmh` (numeric): top speed
  - `created_at` (timestamp)
2. Security
- Enable RLS on all three tables.
- Grant SELECT/INSERT/UPDATE/DELETE to `anon` + `authenticated` (single-tenant, no sign-in).
- Policies allow anon + authenticated because the app has no sign-in screen.
*/

CREATE TABLE IF NOT EXISTS cars (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  power_kw numeric,
  torque_nm numeric,
  gears_count integer NOT NULL DEFAULT 6 CHECK (gears_count >= 4 AND gears_count <= 9),
  final_drive numeric,
  ratios jsonb NOT NULL DEFAULT '[]'::jsonb,
  torque_curve jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at timestamptz DEFAULT now()
);

CREATE TABLE IF NOT EXISTS runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  car_id uuid REFERENCES cars(id) ON DELETE CASCADE,
  label text NOT NULL DEFAULT 'Run',
  shifts jsonb NOT NULL DEFAULT '[]'::jsonb,
  final_time_s numeric,
  vmax_kmh numeric,
  created_at timestamptz DEFAULT now()
);

ALTER TABLE cars ENABLE ROW LEVEL SECURITY;
ALTER TABLE runs ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE, DELETE ON cars TO anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON runs TO anon, authenticated;

DROP POLICY IF EXISTS "cars_select" ON cars;
CREATE POLICY "cars_select" ON cars FOR SELECT TO anon, authenticated USING (true);

DROP POLICY IF EXISTS "cars_insert" ON cars;
CREATE POLICY "cars_insert" ON cars FOR INSERT TO anon, authenticated WITH CHECK (true);

DROP POLICY IF EXISTS "cars_update" ON cars;
CREATE POLICY "cars_update" ON cars FOR UPDATE TO anon, authenticated USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "cars_delete" ON cars;
CREATE POLICY "cars_delete" ON cars FOR DELETE TO anon, authenticated USING (true);

DROP POLICY IF EXISTS "runs_select" ON runs;
CREATE POLICY "runs_select" ON runs FOR SELECT TO anon, authenticated USING (true);

DROP POLICY IF EXISTS "runs_insert" ON runs;
CREATE POLICY "runs_insert" ON runs FOR INSERT TO anon, authenticated WITH CHECK (true);

DROP POLICY IF EXISTS "runs_update" ON runs;
CREATE POLICY "runs_update" ON runs FOR UPDATE TO anon, authenticated USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "runs_delete" ON runs;
CREATE POLICY "runs_delete" ON runs FOR DELETE TO anon, authenticated USING (true);
