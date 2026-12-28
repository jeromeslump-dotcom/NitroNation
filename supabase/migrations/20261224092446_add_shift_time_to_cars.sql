/*
# Move shift time to car gearbox settings

1. Modified Tables
- `cars`: new nullable column `shift_time_ms` (numeric): the gearbox shift time in
  milliseconds given by the game. It is a fixed gearbox property, not a per-run value,
  so it now lives with the gearbox settings.
2. Security
- No policy changes; existing table-level grants already cover the new column.
*/

ALTER TABLE cars ADD COLUMN IF NOT EXISTS shift_time_ms numeric;
