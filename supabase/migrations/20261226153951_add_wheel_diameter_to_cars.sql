/*
# Add wheel diameter (inches) to the car

1. Modified Tables
- `cars`: new nullable column `wheel_diameter_in` (numeric): wheel diameter in
  inches as offered by the game (e.g. 15 or 21). No range restriction. The
  rolling circumference used by every speed/rpm calculation is now derived from
  this diameter (pi x diameter) instead of being estimated from the vmax.
- The old `tire_circumference_m` column is kept but no longer used by the app.
2. Security
- No policy changes; existing table-level grants already cover the new column.
*/

ALTER TABLE cars ADD COLUMN IF NOT EXISTS wheel_diameter_in numeric;
