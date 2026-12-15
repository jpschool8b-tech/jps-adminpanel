import type { SupabaseClient } from '@supabase/supabase-js';
import { filterPayloadBySchema, getTableColumnSet } from './erpHelpers';
import type { ErpRow, SchemaInspectionResult } from '../types/erp';

/**
 * Class Teacher assignments in `public.class_teacher_assignments` have `subject_id IS NULL`.
 * Rows with a non-null `subject_id` represent subject-specific assignments and are excluded.
 */
export function isClassTeacherAssignmentRow(row: ErpRow | null | undefined): boolean {
  if (!row) return false;
  if (row.is_active === false) return false;
  const sub = row.subject_id;
  return sub === null || sub === undefined || String(sub).trim() === '';
}

export function getClassNameValue(cls: ErpRow | null | undefined): string {
  if (!cls) return '';
  const raw = cls.class_name ?? cls.name ?? cls.grade ?? cls.standard ?? '';
  return typeof raw === 'string' || typeof raw === 'number' ? String(raw).trim() : '';
}

/**
 * Builds a `public.classes` insert/update payload mapped strictly to actual existing columns
 * (`class_name`, `section`, `academic_year`) without ever sending a nonexistent `grade` column.
 */
export function buildClassPayload(params: {
  className: string;
  section?: string;
  academicYear?: string;
  roomNumber?: string;
  schema: SchemaInspectionResult | null;
}): Record<string, any> {
  const { className, section = '', academicYear = '', roomNumber = '', schema } = params;
  const cols = getTableColumnSet('classes', schema);

  const payload: Record<string, any> = {
    class_name: className.trim(),
    section: section.trim() || null,
    academic_year: academicYear.trim() || null,
  };

  if (cols?.has('room_number')) {
    payload.room_number = roomNumber.trim() || null;
  }

  return cols ? filterPayloadBySchema('classes', payload, schema) : payload;
}

/**
 * Builds a `public.class_teacher_assignments` payload using only the existing columns
 * (`teacher_id`, `class_id`, `subject_id`), with `subject_id: null` for Class Teachers.
 */
export function buildClassTeacherAssignmentPayload(params: {
  classId: string | number;
  teacherId: string | number;
  schema: SchemaInspectionResult | null;
}): Record<string, any> {
  const { classId, teacherId, schema } = params;
  const cols = getTableColumnSet('class_teacher_assignments', schema);

  const payload: Record<string, any> = {
    teacher_id: teacherId,
    class_id: classId,
    subject_id: null,
  };

  return cols ? filterPayloadBySchema('class_teacher_assignments', payload, schema) : payload;
}

/**
 * Enforces the single-Class-Teacher-per-class rule in `public.class_teacher_assignments`
 * using `classes.id` as `class_id` and `subject_id = NULL`.
 */
export async function syncSingleClassTeacher(params: {
  client: SupabaseClient;
  classId: string | number;
  teacherId: string | number | null | undefined;
  schema: SchemaInspectionResult | null;
}): Promise<'assigned' | 'updated' | 'unchanged' | 'cleared'> {
  const { client, classId, teacherId, schema } = params;
  const normalizedTeacherId =
    teacherId !== null && teacherId !== undefined ? String(teacherId).trim() : '';

  const { data: existingRows, error: fetchErr } = await client
    .from('class_teacher_assignments')
    .select('*')
    .eq('class_id', classId)
    .is('subject_id', null);

  if (fetchErr) throw fetchErr;

  const classTeacherRows = (existingRows ?? []).filter((r) => isClassTeacherAssignmentRow(r));

  if (!normalizedTeacherId) {
    if (classTeacherRows.length === 0) return 'unchanged';
    const { error: delErr } = await client
      .from('class_teacher_assignments')
      .delete()
      .eq('class_id', classId)
      .is('subject_id', null);
    if (delErr) throw delErr;
    return 'cleared';
  }

  if (
    classTeacherRows.length === 1 &&
    String(classTeacherRows[0].teacher_id ?? '') === normalizedTeacherId
  ) {
    return 'unchanged';
  }

  const payload = buildClassTeacherAssignmentPayload({
    classId,
    teacherId: normalizedTeacherId,
    schema,
  });

  if (classTeacherRows.length >= 1) {
    const primary = classTeacherRows[0];
    if (classTeacherRows.length > 1) {
      const extraIds = classTeacherRows.slice(1).map((r) => r.id);
      const { error: cleanupErr } = await client
        .from('class_teacher_assignments')
        .delete()
        .in('id', extraIds);
      if (cleanupErr) throw cleanupErr;
    }

    const { error: updErr } = await client
      .from('class_teacher_assignments')
      .update(payload)
      .eq('id', primary.id);
    if (updErr) throw updErr;
    return 'updated';
  }

  const { error: insErr } = await client.from('class_teacher_assignments').insert(payload);
  if (insErr) throw insErr;
  return 'assigned';
}
