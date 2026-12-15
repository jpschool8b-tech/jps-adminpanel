import type { ErpRow, SchemaInspectionResult } from '../types/erp';

export function getDisplayName(row: ErpRow | null | undefined, fallback = 'Unnamed'): string {
  if (!row) return fallback;
  if (typeof row.student_name === 'string' && row.student_name.trim()) return row.student_name.trim();
  if (typeof row.full_name === 'string' && row.full_name.trim()) return row.full_name.trim();
  if (typeof row.name === 'string' && row.name.trim()) return row.name.trim();
  const combined = [row.first_name, row.middle_name, row.last_name]
    .filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
    .join(' ')
    .trim();
  if (combined) return combined;
  if (typeof row.email === 'string' && row.email.trim()) return row.email.trim();
  return fallback;
}

export function getIsActive(row: ErpRow | null | undefined): boolean {
  if (!row) return false;
  if (typeof row.is_active === 'boolean') return row.is_active;
  if (typeof row.active === 'boolean') return row.active;
  if (typeof row.status === 'string') {
    const s = row.status.toLowerCase();
    return s === 'active' || s === 'enabled' || s === 'approved';
  }
  return true;
}

export function getClassLabel(cls: ErpRow | null | undefined): string {
  if (!cls) return 'Unassigned';
  const grade =
    cls.class_name ?? cls.name ?? cls.grade ?? cls.standard ?? cls.level ?? 'Class';
  const section = cls.section ?? cls.section_name ?? '';
  return section ? `${grade} · ${section}` : String(grade);
}

export interface DateParts {
  year: number;
  month: number;
  day: number;
}

function isValidCalendarDate(year: number, month: number, day: number): boolean {
  if (year < 1900 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) {
    return false;
  }
  const d = new Date(year, month - 1, day);
  return d.getFullYear() === year && d.getMonth() === month - 1 && d.getDate() === day;
}

export function parseDateParts(value: string | null | undefined): DateParts | null {
  if (!value) return null;
  const raw = String(value).trim();
  if (!raw) return null;

  // Match YYYY-MM-DD (or ISO string starting with YYYY-MM-DD)
  const isoMatch = raw.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:$|T|\s)/);
  if (isoMatch) {
    const year = Number(isoMatch[1]);
    const month = Number(isoMatch[2]);
    const day = Number(isoMatch[3]);
    return isValidCalendarDate(year, month, day) ? { year, month, day } : null;
  }

  // Match DD/MM/YYYY or DD-MM-YYYY
  const dmyMatch = raw.match(/^(\d{1,2})[\/-](\d{1,2})[\/-](\d{4})$/);
  if (dmyMatch) {
    const day = Number(dmyMatch[1]);
    const month = Number(dmyMatch[2]);
    const year = Number(dmyMatch[3]);
    return isValidCalendarDate(year, month, day) ? { year, month, day } : null;
  }

  const parsed = new Date(raw);
  if (!Number.isNaN(parsed.getTime())) {
    return {
      year: parsed.getFullYear(),
      month: parsed.getMonth() + 1,
      day: parsed.getDate(),
    };
  }
  return null;
}

export function formatDateDDMMYYYY(
  value: string | null | undefined,
  emptyFallback = '—',
): string {
  const parts = parseDateParts(value);
  if (!parts) return emptyFallback;
  const dd = String(parts.day).padStart(2, '0');
  const mm = String(parts.month).padStart(2, '0');
  const yyyy = String(parts.year).padStart(4, '0');
  return `${dd}/${mm}/${yyyy}`;
}

export function toPostgresDate(value: string | null | undefined): string | null {
  const parts = parseDateParts(value);
  if (!parts) return null;
  const yyyy = String(parts.year).padStart(4, '0');
  const mm = String(parts.month).padStart(2, '0');
  const dd = String(parts.day).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

export function formatDate(value: string | null | undefined): string {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return String(value);
  return d.toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

export function formatDateTime(value: string | null | undefined): string {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return String(value);
  return d.toLocaleString('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function getTodayIsoDate(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Filters a write payload against inspected PostgREST columns if available,
 * preventing unnecessary unknown-column failures while preserving explicit user values
 * when OpenAPI metadata is unavailable.
 */
export function filterPayloadBySchema(
  tableName: string,
  payload: Record<string, any>,
  schema: SchemaInspectionResult | null,
): Record<string, any> {
  const tableInfo = schema?.tables?.[tableName];
  if (!tableInfo || !tableInfo.exists || tableInfo.columns.length === 0) {
    return Object.fromEntries(
      Object.entries(payload).filter(([, value]) => value !== undefined),
    );
  }

  const allowed = new Set(tableInfo.columns.map((c) => c.name));
  const result: Record<string, any> = {};
  for (const [key, value] of Object.entries(payload)) {
    if (value !== undefined && allowed.has(key)) {
      result[key] = value;
    }
  }
  return result;
}

export function getTableColumnSet(
  tableName: string,
  schema: SchemaInspectionResult | null,
): Set<string> | null {
  const tableInfo = schema?.tables?.[tableName];
  if (!tableInfo || !tableInfo.exists || tableInfo.columns.length === 0) {
    return null;
  }
  return new Set(tableInfo.columns.map((c) => c.name));
}
