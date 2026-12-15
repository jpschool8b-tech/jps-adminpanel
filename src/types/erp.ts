export type AppRoute =
  | 'dashboard'
  | 'students'
  | 'roll-numbers'
  | 'student-accounts'
  | 'teachers'
  | 'teacher-accounts'
  | 'classes'
  | 'attendance'
  | 'homework'
  | 'parents'
  | 'communication'
  | 'pin-resets'
  | 'announcements'
  | 'timetable'
  | 'transport'
  | 'sick-room'
  | 'parliament'
  | 'promotion'
  | 'settings'
  | 'about-us';

export type ErpRow = Record<string, any>;

export interface ProfileRecord extends ErpRow {
  id: string;
  email?: string;
  full_name?: string;
  name?: string;
  role?: string;
  is_active?: boolean;
  status?: string;
  phone?: string;
  avatar_url?: string;
  created_at?: string;
}

export interface TableSchemaInfo {
  tableName: string;
  exists: boolean;
  columns: Array<{
    name: string;
    type: string;
    format?: string;
    required: boolean;
    description?: string;
    foreignKey?: string;
  }>;
  readable?: boolean;
  rowCount?: number | null;
  error?: string | null;
}

export interface SchemaInspectionResult {
  inspectedAt: string;
  source: 'openapi' | 'probe';
  tables: Record<string, TableSchemaInfo>;
  missingTables: string[];
  error?: string;
}

export const EXPECTED_SUPABASE_TABLES = [
  'profiles',
  'students',
  'parents',
  'teachers',
  'classes',
  'subjects',
  'class_teacher_assignments',
  'attendance',
  'timetable',
  'homework',
  'announcements',
  'events',
  'student_guardians',
  'messages',
  'parent_message_pin_reset_requests',
  'parent_message_pins',
  'buses',
  'bus_routes',
  'bus_trips',
  'bus_locations',
  'student_bus_assignments',
  'sick_room_visits',
  'medicines',
  'medicine_issues',
  'parliament_members',
  'responsibilities',
] as const;

export const OPTIONAL_PROMOTION_TABLES = [
  'academic_year_promotions',
  'promotion_history',
  'student_promotions',
  'academic_years',
  'school_settings',
] as const;
