import type { SupabaseClient } from '@supabase/supabase-js';
import { formatSupabaseError } from './supabase';
import type { ErpRow, SchemaInspectionResult } from '../types/erp';

export interface SubjectReferenceTarget {
  tableName: string;
  columnName: string;
  label: string;
}

export interface SubjectReferenceCount extends SubjectReferenceTarget {
  count: number;
}

export interface SubjectUsageCheckResult {
  checkedTargets: SubjectReferenceTarget[];
  references: SubjectReferenceCount[];
  totalReferences: number;
  blocked: boolean;
}

const KNOWN_TABLE_LABELS: Record<string, string> = {
  timetable: 'Timetable',
  class_teacher_assignments: 'Class Teacher Assignments',
  homework: 'Homework Assignments',
  attendance: 'Attendance Records',
};

const FALLBACK_SUBJECT_TARGETS: SubjectReferenceTarget[] = [
  { tableName: 'timetable', columnName: 'subject_id', label: 'Timetable' },
  {
    tableName: 'class_teacher_assignments',
    columnName: 'subject_id',
    label: 'Class Teacher Assignments',
  },
  { tableName: 'homework', columnName: 'subject_id', label: 'Homework Assignments' },
];

export function formatTableLabel(tableName: string): string {
  if (KNOWN_TABLE_LABELS[tableName]) return KNOWN_TABLE_LABELS[tableName];
  return tableName
    .split('_')
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

export function getSubjectDisplayName(subject: ErpRow | null | undefined): string {
  if (!subject) return 'Unnamed Subject';
  const raw = subject.name ?? subject.subject_name;
  if (typeof raw === 'string' && raw.trim()) return raw.trim();
  return 'Unnamed Subject';
}

/**
 * Resolves all database table/column pairs that reference `subjects.id` using the
 * live inspected PostgREST schema when available, falling back to core academic tables.
 */
export function resolveSubjectReferenceTargets(
  schema: SchemaInspectionResult | null,
): SubjectReferenceTarget[] {
  const seen = new Set<string>();
  const targets: SubjectReferenceTarget[] = [];

  const addTarget = (tableName: string, columnName: string) => {
    const key = `${tableName}.${columnName}`;
    if (seen.has(key)) return;
    seen.add(key);
    targets.push({
      tableName,
      columnName,
      label: formatTableLabel(tableName),
    });
  };

  if (schema && schema.source === 'openapi') {
    for (const [tableName, tableInfo] of Object.entries(schema.tables)) {
      if (!tableInfo?.exists || tableName === 'subjects') continue;

      for (const col of tableInfo.columns) {
        const fk = col.foreignKey?.toLowerCase().trim() ?? '';
        const isSubjectFk =
          fk === 'subjects.id' || fk.startsWith('subjects.') || col.name === 'subject_id';
        if (isSubjectFk) {
          addTarget(tableName, col.name);
        }
      }
    }

    return targets;
  }

  // Fallback when OpenAPI column metadata is unavailable
  for (const fallback of FALLBACK_SUBJECT_TARGETS) {
    const tableInfo = schema?.tables?.[fallback.tableName];
    if (tableInfo && !tableInfo.exists) continue;
    addTarget(fallback.tableName, fallback.columnName);
  }

  return targets;
}

function isMissingColumnOrTableError(err: { code?: string; message?: string } | null): boolean {
  if (!err) return false;
  const code = err.code ?? '';
  const msg = (err.message ?? '').toLowerCase();
  return (
    code === '42703' ||
    code === 'PGRST204' ||
    code === '42P01' ||
    code === 'PGRST205' ||
    (msg.includes('column') && msg.includes('does not exist')) ||
    (msg.includes('relation') && msg.includes('does not exist')) ||
    msg.includes('could not find the')
  );
}

/**
 * Inspects referencing tables (`timetable`, `class_teacher_assignments`, `homework`,
 * and any other table with a FK to `subjects`) before deleting a subject record.
 */
export async function checkSubjectUsage(
  client: SupabaseClient,
  subjectId: string | number,
  schema: SchemaInspectionResult | null,
): Promise<SubjectUsageCheckResult> {
  const targets = resolveSubjectReferenceTargets(schema);
  const references: SubjectReferenceCount[] = [];

  const results = await Promise.all(
    targets.map(async (target) => {
      const { count, error } = await client
        .from(target.tableName)
        .select('*', { count: 'exact', head: true })
        .eq(target.columnName, subjectId);

      if (error) {
        if (isMissingColumnOrTableError(error)) {
          return null;
        }
        throw new Error(
          formatSupabaseError(
            error,
            `check linked records in ${target.tableName} (${target.columnName})`,
          ),
        );
      }

      const refCount = count ?? 0;
      return refCount > 0 ? { ...target, count: refCount } : null;
    }),
  );

  for (const item of results) {
    if (item) references.push(item);
  }

  const totalReferences = references.reduce((sum, r) => sum + r.count, 0);
  return {
    checkedTargets: targets,
    references,
    totalReferences,
    blocked: totalReferences > 0,
  };
}

export function isForeignKeyViolationError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { code?: string; message?: string };
  const msg = (e.message ?? '').toLowerCase();
  return (
    e.code === '23503' ||
    msg.includes('foreign key constraint') ||
    msg.includes('violates foreign key')
  );
}

/**
 * Safely deletes a subject by its exact `subjects.id` after re-checking references.
 */
export async function deleteSubjectSafely(params: {
  client: SupabaseClient;
  subjectId: string | number;
  subjectName: string;
  schema: SchemaInspectionResult | null;
}): Promise<
  | { deleted: true }
  | { deleted: false; blockedByReferences: SubjectReferenceCount[]; reason: string }
> {
  const { client, subjectId, subjectName, schema } = params;

  const usage = await checkSubjectUsage(client, subjectId, schema);
  if (usage.blocked) {
    const summary = usage.references
      .map((r) => `${r.label} (${r.tableName}: ${r.count})`)
      .join(', ');
    return {
      deleted: false,
      blockedByReferences: usage.references,
      reason: `Cannot delete "${subjectName}" because it is currently referenced in ${summary}. Remove or reassign those records first.`,
    };
  }

  const { data: deletedRows, error: delErr } = await client
    .from('subjects')
    .delete()
    .eq('id', subjectId)
    .select('id');

  if (delErr) {
    if (isForeignKeyViolationError(delErr)) {
      return {
        deleted: false,
        blockedByReferences: [],
        reason: `Cannot delete "${subjectName}" because it is referenced by existing records (for example in timetable or class_teacher_assignments). Reassign or remove those linked records first.`,
      };
    }
    throw new Error(formatSupabaseError(delErr, `delete subject "${subjectName}"`));
  }

  if (!deletedRows || deletedRows.length === 0) {
    throw new Error(
      `Subject "${subjectName}" could not be deleted. It may have already been removed or blocked by database permissions.`,
    );
  }

  return { deleted: true };
}
