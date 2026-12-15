import type { ErpRow, SchemaInspectionResult } from '../types/erp';
import { getDisplayName, getIsActive } from './erpHelpers';
import { requireSupabase } from './supabase';

export interface RollStudentItem {
  id: string;
  student: ErpRow;
  name: string;
  admissionNumber: string;
  srNumber: string;
  classId: string;
  originalRoll: number | null;
  draftRoll: string;
}

export interface RollChange {
  id: string;
  name: string;
  admissionNumber: string;
  previousRoll: number | null;
  nextRoll: number;
}

export function getClassRowName(cls: ErpRow | null | undefined): string {
  if (!cls) return '';
  return String(cls.class_name ?? cls.name ?? cls.grade ?? cls.standard ?? '').trim();
}

export function getClassRowSection(cls: ErpRow | null | undefined): string {
  if (!cls) return '';
  return String(cls.section ?? cls.section_name ?? '').trim();
}

export function parsePositiveRollNumber(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  const raw = String(value).trim();
  if (!raw) return null;
  if (!/^\d+$/.test(raw)) return null;
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isSafeInteger(parsed) || parsed <= 0) return null;
  return parsed;
}

export function sortStudentsByRollNumber(rows: ErpRow[]): ErpRow[] {
  return [...rows].sort((a, b) => {
    const rollA = parsePositiveRollNumber(a.roll_number);
    const rollB = parsePositiveRollNumber(b.roll_number);

    if (rollA !== null && rollB !== null) {
      if (rollA !== rollB) return rollA - rollB;
    } else if (rollA !== null) {
      return -1;
    } else if (rollB !== null) {
      return 1;
    } else {
      const rawA = String(a.roll_number ?? '').trim();
      const rawB = String(b.roll_number ?? '').trim();
      if (rawA && rawB) {
        const cmp = rawA.localeCompare(rawB, undefined, { numeric: true });
        if (cmp !== 0) return cmp;
      } else if (rawA) {
        return -1;
      } else if (rawB) {
        return 1;
      }
    }

    const nameCmp = getDisplayName(a).localeCompare(getDisplayName(b));
    if (nameCmp !== 0) return nameCmp;

    const admCmp = String(a.admission_number ?? '').localeCompare(
      String(b.admission_number ?? ''),
      undefined,
      { numeric: true },
    );
    if (admCmp !== 0) return admCmp;

    return String(a.id ?? '').localeCompare(String(b.id ?? ''));
  });
}

export function buildRollStudentItems(sortedStudents: ErpRow[]): RollStudentItem[] {
  return sortedStudents.map((student) => {
    const parsed = parsePositiveRollNumber(student.roll_number);
    return {
      id: String(student.id),
      student,
      name: getDisplayName(student),
      admissionNumber: String(student.admission_number ?? '').trim(),
      srNumber: String(student.sr_number ?? '').trim(),
      classId: String(student.class_id ?? '').trim(),
      originalRoll: parsed,
      draftRoll: parsed !== null ? String(parsed) : String(student.roll_number ?? '').trim(),
    };
  });
}

/**
 * Given a reordered list of students within the same class & section,
 * assigns updated roll numbers cleanly without duplicates.
 *
 * - If every student before the reorder had a distinct valid positive integer roll number
 *   (e.g. [1,2,3,4,5] or [1,2,4,5,6] where #3 belongs to an inactive record),
 *   those sorted slots are reassigned in the new visual order.
 * - Otherwise (if any student had a blank/null or duplicate roll number),
 *   sequential 1..N roll numbers are assigned.
 */
export function assignRollNumbersForOrder(
  reorderedItems: RollStudentItem[],
  previousItems: RollStudentItem[],
): RollStudentItem[] {
  if (reorderedItems.length === 0) return [];

  const prevRolls = previousItems.map((item) => parsePositiveRollNumber(item.draftRoll));
  const allValid = prevRolls.every((r): r is number => r !== null);
  const distinctCount = new Set(prevRolls.filter((r): r is number => r !== null)).size;
  const canPreserveSlotPool = allValid && distinctCount === previousItems.length;

  const slotPool = canPreserveSlotPool
    ? [...(prevRolls as number[])].sort((a, b) => a - b)
    : reorderedItems.map((_, idx) => idx + 1);

  return reorderedItems.map((item, idx) => ({
    ...item,
    draftRoll: String(slotPool[idx]),
  }));
}

export function moveItemAndRecalculate(
  items: RollStudentItem[],
  fromIndex: number,
  toIndex: number,
): RollStudentItem[] {
  if (
    fromIndex === toIndex ||
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= items.length ||
    toIndex >= items.length
  ) {
    return items;
  }
  const next = [...items];
  const [moved] = next.splice(fromIndex, 1);
  next.splice(toIndex, 0, moved);
  return assignRollNumbersForOrder(next, items);
}

export function assignSequentialRollNumbers(items: RollStudentItem[]): RollStudentItem[] {
  return items.map((item, idx) => ({
    ...item,
    draftRoll: String(idx + 1),
  }));
}

export function validateRollNumbers(
  items: RollStudentItem[],
  inactiveRollSet: Set<number> = new Set(),
): {
  valid: boolean;
  duplicateValues: Set<number>;
  invalidIds: Set<string>;
  inactiveConflictIds: Set<string>;
  errorMessage: string | null;
} {
  const counts = new Map<number, number>();
  const invalidIds = new Set<string>();
  const inactiveConflictIds = new Set<string>();

  for (const item of items) {
    const parsed = parsePositiveRollNumber(item.draftRoll);
    if (parsed === null) {
      invalidIds.add(item.id);
      continue;
    }
    counts.set(parsed, (counts.get(parsed) ?? 0) + 1);
    if (inactiveRollSet.has(parsed)) {
      inactiveConflictIds.add(item.id);
    }
  }

  const duplicateValues = new Set<number>();
  for (const [roll, count] of counts.entries()) {
    if (count > 1) duplicateValues.add(roll);
  }

  if (invalidIds.size > 0) {
    return {
      valid: false,
      duplicateValues,
      invalidIds,
      inactiveConflictIds,
      errorMessage: 'Every student must have a positive whole number roll number (1 or higher).',
    };
  }

  if (duplicateValues.size > 0) {
    const list = Array.from(duplicateValues)
      .sort((a, b) => a - b)
      .join(', ');
    return {
      valid: false,
      duplicateValues,
      invalidIds,
      inactiveConflictIds,
      errorMessage: `Duplicate roll numbers are not allowed within the same class and section (duplicate: ${list}).`,
    };
  }

  return {
    valid: true,
    duplicateValues,
    invalidIds,
    inactiveConflictIds,
    errorMessage: null,
  };
}

export function computeRollChanges(items: RollStudentItem[]): RollChange[] {
  const changes: RollChange[] = [];
  for (const item of items) {
    const nextRoll = parsePositiveRollNumber(item.draftRoll);
    if (nextRoll === null) continue;
    if (item.originalRoll !== nextRoll) {
      changes.push({
        id: item.id,
        name: item.name,
        admissionNumber: item.admissionNumber,
        previousRoll: item.originalRoll,
        nextRoll,
      });
    }
  }
  return changes;
}

function getRollColumnKind(
  schema: SchemaInspectionResult | null,
  sampleStudents: ErpRow[],
): 'number' | 'string' {
  const cols = schema?.tables?.['students']?.columns;
  const col = cols?.find((c) => c.name === 'roll_number');
  if (col) {
    const t = String(col.type ?? '').toLowerCase();
    if (
      t.includes('int') ||
      t.includes('numeric') ||
      t.includes('decimal') ||
      t === 'number'
    ) {
      return 'number';
    }
    if (t.includes('char') || t.includes('text') || t === 'string') {
      return 'string';
    }
  }
  for (const s of sampleStudents) {
    if (typeof s.roll_number === 'number') return 'number';
    if (typeof s.roll_number === 'string' && s.roll_number.trim()) return 'string';
  }
  return 'number';
}

function allocateSafeTempValues(usedRolls: Set<number>, count: number): number[] {
  const values: number[] = [];
  let maxUsed = 0;
  for (const r of usedRolls) {
    if (r > maxUsed) maxUsed = r;
  }

  // Prefer values safely above existing roll numbers while staying under SMALLINT max (32767)
  let candidate = maxUsed + 1000 < 30000 ? Math.max(1000, maxUsed + 100) : 1;
  while (values.length < count) {
    if (!usedRolls.has(candidate)) {
      values.push(candidate);
      usedRolls.add(candidate);
    }
    candidate++;
  }
  return values;
}

export async function saveRollNumberChangesToSupabase(params: {
  changes: RollChange[];
  classStudentsAllStatuses: ErpRow[];
  schema: SchemaInspectionResult | null;
}): Promise<{ updatedCount: number }> {
  const { changes, classStudentsAllStatuses, schema } = params;
  if (changes.length === 0) return { updatedCount: 0 };

  const client = requireSupabase();
  const colKind = getRollColumnKind(schema, classStudentsAllStatuses);
  const formatRoll = (n: number): number | string => (colKind === 'number' ? n : String(n));

  if (changes.length === 1) {
    const single = changes[0];
    const { error } = await client
      .from('students')
      .update({ roll_number: formatRoll(single.nextRoll) })
      .eq('id', single.id);
    if (error) throw error;
    return { updatedCount: 1 };
  }

  // Two-phase update avoids transient duplicate-key errors on cycle shifts (e.g. 2->3->4->5->2)
  // when Postgres enforces a non-deferrable unique index on (class_id, roll_number).
  const usedRolls = new Set<number>();
  for (const s of classStudentsAllStatuses) {
    const r = parsePositiveRollNumber(s.roll_number);
    if (r !== null) usedRolls.add(r);
  }
  for (const c of changes) {
    usedRolls.add(c.nextRoll);
  }

  const tempValues = allocateSafeTempValues(usedRolls, changes.length);

  // Phase 1: move affected rows to disjoint temporary roll numbers
  const parkedIds: RollChange[] = [];
  try {
    const phase1Results = await Promise.all(
      changes.map((c, idx) =>
        client
          .from('students')
          .update({ roll_number: formatRoll(tempValues[idx]) })
          .eq('id', c.id),
      ),
    );
    for (let i = 0; i < phase1Results.length; i++) {
      if (phase1Results[i].error) {
        throw phase1Results[i].error;
      }
      parkedIds.push(changes[i]);
    }

    // Phase 2: assign final target roll numbers
    const phase2Results = await Promise.all(
      changes.map((c) =>
        client
          .from('students')
          .update({ roll_number: formatRoll(c.nextRoll) })
          .eq('id', c.id),
      ),
    );
    for (const res of phase2Results) {
      if (res.error) throw res.error;
    }

    return { updatedCount: changes.length };
  } catch (err) {
    // Best-effort rollback of any rows parked in Phase 1
    if (parkedIds.length > 0) {
      await Promise.all(
        parkedIds.map((c) =>
          client
            .from('students')
            .update({ roll_number: c.previousRoll !== null ? formatRoll(c.previousRoll) : null })
            .eq('id', c.id),
        ),
      ).catch(() => {
        // Ignore secondary rollback failure; original error surfaces to admin
      });
    }
    throw err;
  }
}

export function getInactiveClassRollSet(
  allStudents: ErpRow[],
  classId: string,
): Set<number> {
  const set = new Set<number>();
  for (const s of allStudents) {
    if (String(s.class_id ?? '') !== classId) continue;
    if (getIsActive(s)) continue;
    const r = parsePositiveRollNumber(s.roll_number);
    if (r !== null) set.add(r);
  }
  return set;
}
