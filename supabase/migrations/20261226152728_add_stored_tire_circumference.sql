/*
# Freeze wheel circumference on the car

1. Modified Tables
- `cars`: new nullable column `tire_circumference_m` (numeric). The wheel
  circumference is derived once from the measured vmax and the rpm at that vmax
  (with the top gear ratio at that moment), then stored. All speed/rpm
  calculations use this stored value afterwards, so it no longer drifts when
  gear ratios change — the physical wheel does not change.
2. Security
- No policy changes; existing table-level grants already cover the new column.
*/

ALTER TABLE cars ADD COLUMN IF NOT EXISTS tire_circumference_m numeric;
