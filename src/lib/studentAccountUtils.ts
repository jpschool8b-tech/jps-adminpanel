import { getDisplayName, getIsActive } from './erpHelpers';
import { requireSupabase } from './supabase';
import type { ErpRow } from '../types/erp';

export type ProvisionMode = 'bulk' | 'single' | 'retry';

export interface ProvisionAccountSuccessItem {
  studentId: string;
  userId: string;
  fullName: string;
  srNumber: string;
  initialPassword: string;
  classId: string | null;
  status: 'created' | 'linked_existing';
  mustChangePassword?: boolean;
}

export interface ProvisionAccountFailureItem {
  studentId: string;
  fullName: string;
  srNumber: string;
  classId: string | null;
  reason: string;
}

export interface ProvisionAccountsSummary {
  totalExistingStudents: number;
  accountsAlreadyLinked: number;
  eligibleAttempted: number;
  accountsCreated: number;
  accountsFailed: number;
  accountsLinkedTotal: number;
  skippedInactive?: number;
  skippedCount?: number;
}

export interface ProvisionAccountsResponse {
  mode: ProvisionMode;
  summary: ProvisionAccountsSummary;
  created: ProvisionAccountSuccessItem[];
  failed: ProvisionAccountFailureItem[];
  skippedAlreadyLinked: number;
  skippedInactive?: number;
  skippedCount?: number;
}

export interface StudentAccountReadiness {
  totalExistingStudents: number;
  alreadyLinkedCount: number;
  inactiveUnlinkedCount: number;
  pendingUnlinkedCount: number;
  readyCount: number;
  preFlightIssueCount: number;
  duplicateSrNumbers: Set<string>;
  issuesByStudentId: Map<string, string>;
}

/**
 * Extracts the student's first name cleanly from student_name (primary),
 * falling back to first_name, full_name, or name.
 */
export function extractFirstName(student: ErpRow | null | undefined): string {
  if (!student) return '';
  if (typeof student.student_name === 'string' && student.student_name.trim()) {
    return student.student_name.trim().split(/\s+/)[0] ?? '';
  }
  const explicitFirst =
    typeof student.first_name === 'string' ? student.first_name.trim() : '';
  if (explicitFirst) {
    return explicitFirst.split(/\s+/)[0] ?? '';
  }
  const display = getDisplayName(student, '').trim();
  if (!display) return '';
  return display.split(/\s+/)[0] ?? '';
}

/**
 * Initial password rule: First Name + SR Number (no spaces).
 */
export function generateInitialStudentPassword(
  firstName: string,
  srNumber: string,
): string {
  return `${firstName.trim()}${srNumber.trim()}`;
}

/**
 * Detects duplicate SR numbers across all existing student records (case-insensitive).
 */
export function findDuplicateSrNumbers(students: ErpRow[]): Set<string> {
  const counts = new Map<string, number>();
  for (const student of students) {
    const sr = String(student.sr_number ?? '').trim().toLowerCase();
    if (!sr) continue;
    counts.set(sr, (counts.get(sr) ?? 0) + 1);
  }
  const duplicates = new Set<string>();
  for (const [sr, count] of counts.entries()) {
    if (count > 1) duplicates.add(sr);
  }
  return duplicates;
}

/**
 * Analyzes existing students client-side for live dashboard KPIs and pre-flight warnings.
 * Official provisioning, duplicate checks, and password hashing run strictly server-side.
 */
export function analyzeStudentAccountReadiness(
  students: ErpRow[],
): StudentAccountReadiness {
  const duplicateSrNumbers = findDuplicateSrNumbers(students);
  const issuesByStudentId = new Map<string, string>();

  let alreadyLinkedCount = 0;
  let inactiveUnlinkedCount = 0;
  let pendingUnlinkedCount = 0;
  let readyCount = 0;
  let preFlightIssueCount = 0;

  for (const student of students) {
    const id = String(student.id ?? '');
    const userId = String(student.user_id ?? '').trim();
    if (userId) {
      alreadyLinkedCount += 1;
      continue;
    }

    if (!getIsActive(student)) {
      inactiveUnlinkedCount += 1;
      continue;
    }

    pendingUnlinkedCount += 1;
    const sr = String(student.sr_number ?? '').trim();
    const firstName = extractFirstName(student);

    if (!sr) {
      issuesByStudentId.set(id, 'Missing SR Number (required as Login ID)');
      preFlightIssueCount += 1;
      continue;
    }
    if (duplicateSrNumbers.has(sr.toLowerCase())) {
      issuesByStudentId.set(
        id,
        `Duplicate SR Number "${sr}" found in students table`,
      );
      preFlightIssueCount += 1;
      continue;
    }
    if (!firstName) {
      issuesByStudentId.set(
        id,
        'Missing First Name (required to generate initial password)',
      );
      preFlightIssueCount += 1;
      continue;
    }

    readyCount += 1;
  }

  return {
    totalExistingStudents: students.length,
    alreadyLinkedCount,
    inactiveUnlinkedCount,
    pendingUnlinkedCount,
    readyCount,
    preFlightIssueCount,
    duplicateSrNumbers,
    issuesByStudentId,
  };
}

export interface EdgeProvisionError extends Error {
  isEdgeFunctionMissing?: boolean;
  status?: number;
}

/**
 * Invokes the secure server-side Supabase Edge Function to create student Auth accounts
 * and link `students.user_id`. Uses the authenticated Admin JWT only; never exposes service role keys.
 */
export async function provisionStudentAccounts(params: {
  mode: ProvisionMode;
  studentId?: string;
  studentIds?: string[];
}): Promise<ProvisionAccountsResponse> {
  const client = requireSupabase();
  const {
    data: { session },
  } = await client.auth.getSession();

  if (!session?.access_token) {
    throw new Error('Active administrator session expired. Please sign in again.');
  }

  const { data, error } = await client.functions.invoke<ProvisionAccountsResponse>(
    'bulk-create-student-accounts',
    {
      body: params,
      headers: {
        Authorization: `Bearer ${session.access_token}`,
      },
    },
  );

  if (error) {
    let detailedMessage = error.message || 'Failed to invoke student account provisioning.';
    let status: number | undefined;
    let isMissing = false;

    const context = (error as { context?: Response }).context;
    if (context && typeof context.status === 'number') {
      status = context.status;
      if (status === 404) isMissing = true;
      try {
        const cloned = context.clone();
        const body = await cloned.json();
        if (body && typeof body.error === 'string' && body.error.trim()) {
          detailedMessage = body.error.trim();
        }
      } catch {
        // Keep original message if response body is not JSON
      }
    }

    const msgLower = detailedMessage.toLowerCase();
    if (
      msgLower.includes('failed to send a request to the edge function') ||
      msgLower.includes('not found') ||
      status === 404
    ) {
      isMissing = true;
    }

    const richErr = new Error(detailedMessage) as EdgeProvisionError;
    richErr.isEdgeFunctionMissing = isMissing;
    richErr.status = status;
    throw richErr;
  }

  if (!data || !data.summary) {
    throw new Error('Unexpected empty response from bulk-create-student-accounts Edge Function.');
  }

  return data;
}
