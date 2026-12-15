// Supabase Edge Function: bulk-create-student-accounts
// Provisions Supabase Auth accounts for existing and newly added students whose
// public.students.user_id is NULL, linking students.user_id safely without
// duplicating SR numbers/Auth accounts or storing plaintext passwords in DB tables.

import { createClient, type User } from 'https://esm.sh/@supabase/supabase-js@2.49.8';

interface ProvisionRequestBody {
  mode?: 'bulk' | 'single' | 'retry';
  studentId?: string;
  studentIds?: string[];
}

interface StudentRow {
  id: string | number;
  user_id?: string | null;
  sr_number?: string | null;
  admission_number?: string | null;
  student_name?: string | null;
  full_name?: string | null;
  name?: string | null;
  first_name?: string | null;
  middle_name?: string | null;
  last_name?: string | null;
  class_id?: string | number | null;
  is_active?: boolean | null;
  active?: boolean | null;
  status?: string | null;
}

function isStudentActiveRow(student: StudentRow): boolean {
  if (typeof student.is_active === 'boolean') {
    return student.is_active;
  }
  if (typeof student.active === 'boolean') {
    return student.active;
  }
  if (typeof student.status === 'string' && student.status.trim()) {
    const s = student.status.trim().toLowerCase();
    return s === 'active' || s === 'enabled' || s === 'approved';
  }
  return true;
}

function buildCorsHeaders(req: Request): Record<string, string> {
  const origin = req.headers.get('origin');
  const headers: Record<string, string> = {
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    Vary: 'Origin',
  };
  if (origin) {
    headers['Access-Control-Allow-Origin'] = origin;
  }
  return headers;
}

function jsonResponse(
  req: Request,
  status: number,
  payload: Record<string, unknown>,
): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      ...buildCorsHeaders(req),
      'Content-Type': 'application/json',
    },
  });
}

function getStudentFullName(student: StudentRow): string {
  if (typeof student.student_name === 'string' && student.student_name.trim()) {
    return student.student_name.trim();
  }
  if (typeof student.full_name === 'string' && student.full_name.trim()) {
    return student.full_name.trim();
  }
  if (typeof student.name === 'string' && student.name.trim()) {
    return student.name.trim();
  }
  return [student.first_name, student.middle_name, student.last_name]
    .filter((part): part is string => typeof part === 'string' && part.trim().length > 0)
    .join(' ')
    .trim();
}

function getStudentFirstName(student: StudentRow): string {
  if (typeof student.student_name === 'string' && student.student_name.trim()) {
    return student.student_name.trim().split(/\s+/)[0] ?? '';
  }
  if (typeof student.first_name === 'string' && student.first_name.trim()) {
    return student.first_name.trim().split(/\s+/)[0] ?? '';
  }
  const fullName = getStudentFullName(student);
  if (!fullName) return '';
  return fullName.split(/\s+/)[0] ?? '';
}

function fnv1aHex(input: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0').slice(0, 6);
}

function buildStudentAuthEmail(
  srNumber: string,
  authByEmail: Map<string, User>,
  studentId: string,
): string {
  const normalizedSr = srNumber.trim().toLowerCase();
  const safeLocal =
    normalizedSr.replace(/[^a-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '') || 'student';
  const primary = `sr.${safeLocal}@students.jps.app`;

  const existing = authByEmail.get(primary);
  if (!existing) return primary;

  const existingStudentId = String(existing.user_metadata?.student_id ?? '');
  const existingSr = String(
    existing.user_metadata?.sr_number ?? existing.app_metadata?.sr_number ?? '',
  )
    .trim()
    .toLowerCase();

  if (existingStudentId === studentId || existingSr === normalizedSr) {
    return primary;
  }

  return `sr.${safeLocal}-${fnv1aHex(normalizedSr)}@students.jps.app`;
}

async function listAllAuthUsers(
  supabaseAdmin: ReturnType<typeof createClient>,
): Promise<User[]> {
  const users: User[] = [];
  let page = 1;
  const perPage = 1000;

  while (true) {
    const { data, error } = await supabaseAdmin.auth.admin.listUsers({ page, perPage });
    if (error) {
      throw new Error(`Unable to inspect existing Auth users: ${error.message}`);
    }
    const batch = data?.users ?? [];
    users.push(...batch);
    if (batch.length < perPage) break;
    page += 1;
  }

  return users;
}

async function ensureStudentProfile(
  supabaseAdmin: ReturnType<typeof createClient>,
  params: {
    userId: string;
    email: string;
    fullName: string;
    isActive: boolean;
  },
): Promise<void> {
  const { data: existingProfile } = await supabaseAdmin
    .from('profiles')
    .select('id, role')
    .eq('id', params.userId)
    .maybeSingle();

  if (existingProfile) {
    if (!existingProfile.role) {
      await supabaseAdmin
        .from('profiles')
        .update({ role: 'student' })
        .eq('id', params.userId);
    }
    return;
  }

  // Insert matching student profile if no auth trigger already created one
  const fullPayload = {
    id: params.userId,
    email: params.email,
    full_name: params.fullName,
    role: 'student',
    is_active: params.isActive,
  };

  const { error: fullInsertErr } = await supabaseAdmin
    .from('profiles')
    .insert(fullPayload);

  if (fullInsertErr) {
    // Fallback for minimal profiles table schemas (e.g. without email or is_active)
    await supabaseAdmin.from('profiles').insert({
      id: params.userId,
      full_name: params.fullName,
      role: 'student',
    });
  }
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: buildCorsHeaders(req) });
  }

  if (req.method !== 'POST') {
    return jsonResponse(req, 405, { error: 'Method not allowed. Use POST.' });
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL')?.trim();
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')?.trim();
  if (!supabaseUrl || !serviceRoleKey) {
    return jsonResponse(req, 500, {
      error: 'Server configuration error: Supabase service credentials are not configured.',
    });
  }

  const authHeader = req.headers.get('authorization') ?? '';
  const tokenMatch = authHeader.match(/^Bearer\s+(.+)$/i);
  const jwt = tokenMatch?.[1]?.trim();
  if (!jwt) {
    return jsonResponse(req, 401, {
      error: 'Authentication required. Provide a valid Bearer access token.',
    });
  }

  const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });

  // 1. Server-side JWT & Admin role verification
  const { data: callerData, error: callerErr } = await supabaseAdmin.auth.getUser(jwt);
  if (callerErr || !callerData?.user) {
    return jsonResponse(req, 401, {
      error: 'Invalid or expired authentication session.',
    });
  }

  const callerId = callerData.user.id;
  let adminProfile: Record<string, unknown> | null = null;

  const { data: byId, error: profErr } = await supabaseAdmin
    .from('profiles')
    .select('*')
    .eq('id', callerId)
    .maybeSingle();

  if (profErr) {
    return jsonResponse(req, 500, {
      error: `Unable to verify administrator profile: ${profErr.message}`,
    });
  }

  if (byId) {
    adminProfile = byId as Record<string, unknown>;
  } else {
    const { data: byUserId } = await supabaseAdmin
      .from('profiles')
      .select('*')
      .eq('user_id', callerId)
      .maybeSingle();
    if (byUserId) adminProfile = byUserId as Record<string, unknown>;
  }

  const role = String(adminProfile?.role ?? '').trim().toLowerCase();
  const isProfileActive =
    adminProfile !== null &&
    adminProfile.is_active !== false &&
    String(adminProfile.status ?? 'active').trim().toLowerCase() !== 'inactive';

  if (!adminProfile || role !== 'admin' || !isProfileActive) {
    return jsonResponse(req, 403, {
      error: 'Authorization denied. Active School Admin role is required.',
    });
  }

  // 2. Parse & validate request body
  let body: ProvisionRequestBody = {};
  try {
    const rawText = await req.text();
    if (rawText.trim()) {
      body = JSON.parse(rawText) as ProvisionRequestBody;
    }
  } catch {
    return jsonResponse(req, 400, { error: 'Invalid JSON request payload.' });
  }

  const mode = body.mode ?? 'bulk';
  if (mode !== 'bulk' && mode !== 'single' && mode !== 'retry') {
    return jsonResponse(req, 400, {
      error: 'Invalid mode. Expected "bulk", "single", or "retry".',
    });
  }

  const requestedStudentId =
    typeof body.studentId === 'string' || typeof body.studentId === 'number'
      ? String(body.studentId).trim()
      : '';
  const requestedStudentIds = Array.isArray(body.studentIds)
    ? body.studentIds.map((id) => String(id).trim()).filter(Boolean)
    : [];

  if (mode === 'single' && !requestedStudentId) {
    return jsonResponse(req, 400, {
      error: 'studentId is required when mode is "single".',
    });
  }
  if (mode === 'retry' && requestedStudentIds.length === 0) {
    return jsonResponse(req, 400, {
      error: 'studentIds array is required when mode is "retry".',
    });
  }

  // 3. Fetch all existing students from public.students
  const { data: studentRows, error: studentsErr } = await supabaseAdmin
    .from('students')
    .select('*');

  if (studentsErr) {
    return jsonResponse(req, 500, {
      error: `Failed to fetch students: ${studentsErr.message}`,
    });
  }

  const allStudents = (studentRows ?? []) as StudentRow[];
  const totalExistingStudents = allStudents.length;

  // Detect duplicate SR numbers across ALL existing student records
  const srCounts = new Map<string, number>();
  const linkedAuthUserIds = new Set<string>();
  let accountsAlreadyLinked = 0;

  for (const s of allStudents) {
    const uid = String(s.user_id ?? '').trim();
    if (uid) {
      accountsAlreadyLinked += 1;
      linkedAuthUserIds.add(uid);
    }
    const srNorm = String(s.sr_number ?? '').trim().toLowerCase();
    if (srNorm) {
      srCounts.set(srNorm, (srCounts.get(srNorm) ?? 0) + 1);
    }
  }

  // Index existing Auth users to prevent duplicates and make retries idempotent
  const existingAuthUsers = await listAllAuthUsers(supabaseAdmin);
  const authByEmail = new Map<string, User>();
  const authBySrNumber = new Map<string, User>();
  const authByStudentId = new Map<string, User>();

  for (const authUser of existingAuthUsers) {
    if (authUser.email) {
      authByEmail.set(authUser.email.trim().toLowerCase(), authUser);
    }
    const metaSr = String(
      authUser.user_metadata?.sr_number ?? authUser.app_metadata?.sr_number ?? '',
    )
      .trim()
      .toLowerCase();
    if (metaSr && !authBySrNumber.has(metaSr)) {
      authBySrNumber.set(metaSr, authUser);
    }
    const metaStudentId = String(authUser.user_metadata?.student_id ?? '').trim();
    if (metaStudentId && !authByStudentId.has(metaStudentId)) {
      authByStudentId.set(metaStudentId, authUser);
    }
  }

  // 4. Select eligible target students (user_id IS NULL and active)
  let targetStudents: StudentRow[] = [];
  let skippedAlreadyLinked = 0;
  let skippedInactive = 0;

  if (mode === 'single') {
    const match = allStudents.find((s) => String(s.id) === requestedStudentId);
    if (!match) {
      return jsonResponse(req, 404, {
        error: `Student record ${requestedStudentId} was not found.`,
      });
    }
    if (String(match.user_id ?? '').trim()) {
      skippedAlreadyLinked = 1;
    } else if (!isStudentActiveRow(match)) {
      skippedInactive = 1;
    } else {
      targetStudents = [match];
    }
  } else {
    const idFilterSet =
      requestedStudentIds.length > 0 ? new Set(requestedStudentIds) : null;

    for (const s of allStudents) {
      const sid = String(s.id);
      if (idFilterSet && !idFilterSet.has(sid)) continue;
      if (String(s.user_id ?? '').trim()) {
        skippedAlreadyLinked += 1;
        continue;
      }
      if (!isStudentActiveRow(s)) {
        skippedInactive += 1;
        continue;
      }
      targetStudents.push(s);
    }
  }

  const created: Array<{
    studentId: string;
    userId: string;
    fullName: string;
    srNumber: string;
    initialPassword: string;
    classId: string | null;
    status: 'created' | 'linked_existing';
    mustChangePassword: boolean;
  }> = [];

  const failed: Array<{
    studentId: string;
    fullName: string;
    srNumber: string;
    classId: string | null;
    reason: string;
  }> = [];

  // 5. Process each eligible student individually so one failure never halts the batch
  for (const student of targetStudents) {
    const studentId = String(student.id);
    const fullName = getStudentFullName(student) || `Student #${studentId}`;
    const srNumber = String(student.sr_number ?? '').trim();
    const classId =
      student.class_id !== null && student.class_id !== undefined
        ? String(student.class_id)
        : null;

    try {
      if (!srNumber) {
        failed.push({
          studentId,
          fullName,
          srNumber: '',
          classId,
          reason: 'Missing SR Number (required as Login ID).',
        });
        continue;
      }

      const srNorm = srNumber.toLowerCase();
      if ((srCounts.get(srNorm) ?? 0) > 1) {
        failed.push({
          studentId,
          fullName,
          srNumber,
          classId,
          reason: `Duplicate SR Number "${srNumber}" exists across multiple student records.`,
        });
        continue;
      }

      const firstName = getStudentFirstName(student);
      if (!firstName) {
        failed.push({
          studentId,
          fullName,
          srNumber,
          classId,
          reason: 'Missing student First Name (required to generate initial password).',
        });
        continue;
      }

      const initialPassword = `${firstName}${srNumber}`;
      const authEmail = buildStudentAuthEmail(srNumber, authByEmail, studentId);
      const isStudentActive = isStudentActiveRow(student);

      // Check if an unlinked Auth account already exists from an earlier partial run
      const candidateExisting =
        authByStudentId.get(studentId) ??
        authBySrNumber.get(srNorm) ??
        authByEmail.get(authEmail);

      let authUserId = '';
      let authEmailUsed = authEmail;
      let provisionStatus: 'created' | 'linked_existing' = 'created';

      if (candidateExisting) {
        if (linkedAuthUserIds.has(candidateExisting.id)) {
          failed.push({
            studentId,
            fullName,
            srNumber,
            classId,
            reason: `Auth account for SR Number "${srNumber}" is already linked to another student.`,
          });
          continue;
        }

        const existingStudentMeta = String(
          candidateExisting.user_metadata?.student_id ?? '',
        ).trim();
        const existingSrMeta = String(
          candidateExisting.user_metadata?.sr_number ??
            candidateExisting.app_metadata?.sr_number ??
            '',
        )
          .trim()
          .toLowerCase();

        if (
          (existingStudentMeta && existingStudentMeta !== studentId) ||
          (existingSrMeta && existingSrMeta !== srNorm)
        ) {
          failed.push({
            studentId,
            fullName,
            srNumber,
            classId,
            reason: `Existing Auth account conflict for SR Number "${srNumber}".`,
          });
          continue;
        }

        // Safe retry: sync initial password & metadata on the orphaned unlinked Auth user
        const { data: updatedAuth, error: updAuthErr } =
          await supabaseAdmin.auth.admin.updateUserById(candidateExisting.id, {
            password: initialPassword,
            email_confirm: true,
            user_metadata: {
              ...(candidateExisting.user_metadata ?? {}),
              role: 'student',
              student_id: student.id,
              sr_number: srNumber,
              student_name: fullName,
              full_name: fullName,
              must_change_password: true,
              force_password_change: true,
            },
            app_metadata: {
              ...(candidateExisting.app_metadata ?? {}),
              role: 'student',
              sr_number: srNumber,
              must_change_password: true,
              force_password_change: true,
            },
          });

        if (updAuthErr || !updatedAuth?.user) {
          failed.push({
            studentId,
            fullName,
            srNumber,
            classId,
            reason:
              updAuthErr?.message ??
              'Failed to update existing unlinked Auth account for retry.',
          });
          continue;
        }

        authUserId = updatedAuth.user.id;
        authEmailUsed = updatedAuth.user.email ?? authEmail;
        provisionStatus = 'linked_existing';
      } else {
        // Create brand-new Supabase Auth account securely
        const { data: createdAuth, error: createAuthErr } =
          await supabaseAdmin.auth.admin.createUser({
            email: authEmail,
            password: initialPassword,
            email_confirm: true,
            user_metadata: {
              role: 'student',
              student_id: student.id,
              sr_number: srNumber,
              student_name: fullName,
              full_name: fullName,
              must_change_password: true,
              force_password_change: true,
            },
            app_metadata: {
              role: 'student',
              sr_number: srNumber,
              must_change_password: true,
              force_password_change: true,
            },
          });

        if (createAuthErr || !createdAuth?.user) {
          failed.push({
            studentId,
            fullName,
            srNumber,
            classId,
            reason:
              createAuthErr?.message ?? 'Supabase Auth rejected account creation.',
          });
          continue;
        }

        authUserId = createdAuth.user.id;
        authEmailUsed = createdAuth.user.email ?? authEmail;
        authByEmail.set(authEmailUsed.toLowerCase(), createdAuth.user);
        authBySrNumber.set(srNorm, createdAuth.user);
        authByStudentId.set(studentId, createdAuth.user);
      }

      // Link Auth UUID onto existing public.students.user_id without modifying other fields
      const { data: updatedStudents, error: linkErr } = await supabaseAdmin
        .from('students')
        .update({ user_id: authUserId })
        .eq('id', student.id)
        .is('user_id', null)
        .select('id, user_id');

      if (linkErr || !updatedStudents || updatedStudents.length === 0) {
        // Roll back newly created Auth user only if we just created it, preventing orphans
        if (provisionStatus === 'created') {
          await supabaseAdmin.auth.admin.deleteUser(authUserId);
          authByEmail.delete(authEmailUsed.toLowerCase());
          authBySrNumber.delete(srNorm);
          authByStudentId.delete(studentId);
        }

        failed.push({
          studentId,
          fullName,
          srNumber,
          classId,
          reason: linkErr
            ? `Failed to save students.user_id: ${linkErr.message}`
            : 'Student record was already linked by another concurrent process.',
        });
        continue;
      }

      linkedAuthUserIds.add(authUserId);
      await ensureStudentProfile(supabaseAdmin, {
        userId: authUserId,
        email: authEmailUsed,
        fullName,
        isActive: isStudentActive,
      });

      created.push({
        studentId,
        userId: authUserId,
        fullName,
        srNumber,
        initialPassword,
        classId,
        status: provisionStatus,
        mustChangePassword: true,
      });
    } catch (err) {
      failed.push({
        studentId,
        fullName,
        srNumber,
        classId,
        reason: err instanceof Error ? err.message : String(err),
      });
    }
  }

  const skippedCount = skippedAlreadyLinked + skippedInactive;

  return jsonResponse(req, 200, {
    mode,
    summary: {
      totalExistingStudents,
      accountsAlreadyLinked,
      eligibleAttempted: targetStudents.length,
      accountsCreated: created.length,
      accountsFailed: failed.length,
      accountsLinkedTotal: accountsAlreadyLinked + created.length,
      skippedInactive,
      skippedCount,
    },
    created,
    failed,
    skippedAlreadyLinked,
    skippedInactive,
    skippedCount,
  });
});
