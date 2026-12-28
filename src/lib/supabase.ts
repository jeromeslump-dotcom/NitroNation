import { createClient } from '@supabase/supabase-js';

export const supabase = createClient(
  import.meta.env.VITE_SUPABASE_URL,
  import.meta.env.VITE_SUPABASE_ANON_KEY
);

export interface TorquePoint {
  rpm: number;
  nm: number;
}

export interface ShiftPoint {
  gear: number;
  time_s: number;
  speed_kmh: number;
  rpm?: number;
}

export interface Car {
  id: string;
  name: string;
  power_kw: number | null;
  torque_nm: number | null;
  gears_count: number;
  final_drive: number | null;
  ratios: number[];
  torque_curve: TorquePoint[];
  vmax_kmh: number | null;
  rpm_at_vmax: number | null;
  shift_time_ms: number | null;
  wheel_diameter_in: number | null;
  created_at?: string;
}

export interface Run {
  id: string;
  car_id: string | null;
  label: string;
  shifts: ShiftPoint[];
  final_time_s: number | null;
  vmax_kmh: number | null;
  created_at?: string;
}
