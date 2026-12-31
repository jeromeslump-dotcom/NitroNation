/*
# Add vmax reference data to cars

1. Modified Tables
- `cars`: two new nullable columns:
  - `vmax_kmh` (numeric): top speed measured in the game, used to derive the wheel circumference
  - `rpm_at_vmax` (numeric): engine RPM at which that top speed is reached (redline in top gear)
2. Security
- No policy changes; existing table-level grants already cover the new columns.
*/

ALTER TABLE cars ADD COLUMN IF NOT EXISTS vmax_kmh numeric;
ALTER TABLE cars ADD COLUMN IF NOT EXISTS rpm_at_vmax numeric;
