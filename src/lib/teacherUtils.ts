import { filterPayloadBySchema, getTableColumnSet } from './erpHelpers';
import type { ErpRow, SchemaInspectionResult } from '../types/erp';

export interface TeacherFormState {
  full_name: string;
  email: string;
  phone: string;
  specialization: string;
  is_active: boolean;
}

export function extractTeacherFirstName(fullName: string | null | undefined): string {
  if (typeof fullName !== 'string') return '';
  const trimmed = fullName.trim();
  if (!trimmed) return '';
  return trimmed.split(/\s+/)[0] ?? '';
}

export function getTeacherCode(teacher: ErpRow | null | undefined): string {
  if (!teacher) return '';
  const raw = teacher.teacher_code ?? teacher.code;
  if (typeof raw === 'string' || typeof raw === 'number') {
    return String(raw).trim();
  }
  return '';
}

export function formatTeacherLoginId(
  fullName: string | null | undefined,
  teacherCode: string | null | undefined,
): string {
  const firstName = extractTeacherFirstName(fullName);
  const code = typeof teacherCode === 'string' ? teacherCode.trim() : '';
  if (!firstName || !code) return '';
  return `${firstName}${code}`;
}

/**
 * Generates the next sequential Teacher Code in the format TCH001, TCH002, TCH003, ...
 */
export function generateNextTeacherCode(existingTeachers: ErpRow[]): string {
  let maxNumber = 0;

  for (const teacher of existingTeachers) {
    const candidates = [teacher.teacher_code, teacher.code];
    for (const raw of candidates) {
      if (typeof raw !== 'string') continue;
      const match = raw.trim().match(/^TCH(\d+)$/i);
      if (!match) continue;
      const num = Number.parseInt(match[1], 10);
      if (Number.isFinite(num) && num > maxNumber) {
        maxNumber = num;
      }
    }
  }

  return `TCH${String(maxNumber + 1).padStart(3, '0')}`;
}

/**
 * Builds a schema-safe teachers insert/update payload with only active teacher fields.
 */
export function buildTeacherMutationPayload(params: {
  form: TeacherFormState;
  teacherCode: string;
  schema: SchemaInspectionResult | null;
  existingRows?: ErpRow[];
}): Record<string, any> {
  const { form, teacherCode, schema, existingRows = [] } = params;
  const trimmedName = form.full_name.trim();
  const trimmedSpec = form.specialization.trim();

  const basePayload: Record<string, any> = {
    full_name: trimmedName,
    name: trimmedName,
    email: form.email.trim() || null,
    phone: form.phone.trim() || null,
    specialization: trimmedSpec || null,
    subject_specialization: trimmedSpec || null,
    is_active: form.is_active,
    status: form.is_active ? 'active' : 'inactive',
  };

  const schemaCols = getTableColumnSet('teachers', schema);
  if (schemaCols) {
    if (schemaCols.has('teacher_code')) {
      basePayload.teacher_code = teacherCode;
    } else if (schemaCols.has('code')) {
      basePayload.code = teacherCode;
    }
    return filterPayloadBySchema('teachers', basePayload, schema);
  }

  // Infer actual table columns from existing rows when OpenAPI column list is unavailable
  const inferredCols = new Set<string>();
  for (const row of existingRows) {
    if (!row || typeof row !== 'object') continue;
    for (const key of Object.keys(row)) {
      inferredCols.add(key);
    }
  }

  if (inferredCols.size > 0) {
    if (inferredCols.has('teacher_code')) {
      basePayload.teacher_code = teacherCode;
    } else if (inferredCols.has('code')) {
      basePayload.code = teacherCode;
    }
    const filtered: Record<string, any> = {};
    for (const [key, value] of Object.entries(basePayload)) {
      if (value !== undefined && inferredCols.has(key)) {
        filtered[key] = value;
      }
    }
    return filtered;
  }

  return {
    full_name: trimmedName,
    teacher_code: teacherCode,
    email: form.email.trim() || null,
    phone: form.phone.trim() || null,
    specialization: trimmedSpec || null,
    is_active: form.is_active,
  };
}
