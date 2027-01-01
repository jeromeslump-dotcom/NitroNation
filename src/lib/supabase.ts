import { createClient } from '@supabase/supabase-js';

export const supabase = createClient(import.meta.env.VITE_SUPABASE_URL, import.meta.env.VITE_SUPABASE_ANON_KEY);

export interface TorquePoint { rpm: number; nm: number }
export interface PowerPoint { rpm: number; kw: number }
export type CarCategory = 'series' | 'course' | 'fun';
export interface Car {
  id: string; name: string; category?: CarCategory; class_code?: string | null;
  power_kw: number | null; torque_nm: number | null; power_curve?: PowerPoint[];
  gears_count: number; final_drive: number | null; ratios: number[];
  torque_curve: TorquePoint[]; max_ecu_rpm?: number | null;
  shift_time_ms: number | null; wheel_diameter_in: number | null;
  reference_speed_1st_kmh?: number | null; optimal_min_rpm?: number | null; optimal_max_rpm?: number | null; engine_curves_image_path?: string | null; mass_kg?: number | null; grip_rating?: number | null; created_at?: string;
}
export interface ShiftPoint { gear: number; time_s: number; speed_kmh: number; rpm?: number }
export interface Run {
  id: string; car_id: string | null; label: string; shifts: ShiftPoint[];
  final_time_s: number | null; vmax_kmh: number | null;
  launch_rpm?: number | null; launch_feedback?: 'spin' | 'good' | 'wheelie' | 'weak' | null; arrival_rpm?: number | null; max_ecu_rpm?: number | null;
  car_snapshot?: Partial<Car>; performance_metrics?: { zero_to_100_s?: number | null; zero_to_160_s?: number | null; sixty_ft_s?: number | null; quarter_mile_s?: number | null; half_mile_s?: number | null }; created_at?: string;
}
