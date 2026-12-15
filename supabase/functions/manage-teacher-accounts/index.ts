// Supabase Edge Function: manage-teacher-accounts
// Securely provisions, resets passwords, and activates/deactivates teacher Supabase Auth accounts.
// Only authenticated School Admin users (profiles.role = 'admin', active) may invoke admin actions.
// Automatically links Auth UUID to public.teachers.user_id and creates/updates public.profiles (role = 'teacher').

import { createClient, type User } from 'https://esm.sh/@supabase/supabase-js@2.49.8';

type ActionType =
  | 'teacher_login'
  | 'create'
  | 'bulk_create'
  | 'reset_password'
  | 'set_status'
  | 'list_status'
  | 'complete_first_password_change';

interface ManageTeacherRequestBody {
  action?: ActionType;
  loginId?: string;
  password?: string;
  teacherId?: string | number;
  teacherIds?: Array<string | number>;
  temporaryPassword?: string;
  isActive?: boolean;
  newPassword?: string;
}

interface TeacherRow {
  id: string | number;
  user_id?: string | null;
  teacher_code?: string | null;
  code?: string | null;
  full_name?: string | null;
  teacher_name?: string | null;
  name?: string | null;
  first_name?: string | null;
  middle_name?: string | null;
  last_name?: string | null;
  email?: string | null;
  phone?: string | null;
  is_active?: boolean | null;
  active?: boolean | null;
  status?: string | null;
}

function buildCorsHeaders(req: Request): Record<string, string> {
  const origin = req.headers.get('origin');
  return {
    'Access-Control-Allow-Origin': origin || '*',
    'Access-Control-Allow-Headers':
      'authorization, x-client-info, apikey, content-type, x-supabase-api-version',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    Vary: 'Origin',
  };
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

function getTeacherFullName(teacher: TeacherRow): string {
  if (typeof teacher.full_name === 'string' && teacher.full_name.trim()) {
    return teacher.full_name.trim();
  }
  if (typeof teacher.name === 'string' && teacher.name.trim()) {
    return teacher.name.trim();
  }
  if (typeof teacher.teacher_name === 'string' && teacher.teacher_name.trim()) {
    return teacher.teacher_name.trim();
  }
  return [teacher.first_name, teacher.middle_name, teacher.last_name]
    .filter((p): p is string => typeof p === 'string' && p.trim().length > 0)
    .join(' ')
    .trim();
}

function getTeacherFirstName(teacher: TeacherRow): string {
  const fullName = getTeacherFullName(teacher);
  if (!fullName) return '';
  return fullName.split(/\s+/)[0] ?? '';
}

function getTeacherCode(teacher: TeacherRow): string {
  const raw = teacher.teacher_code ?? teacher.code;
  if (typeof raw === 'string' || typeof raw === 'number') {
    return String(raw).trim();
  }
  return '';
}

function formatTeacherLoginId(teacher: TeacherRow): string {
  const firstName = getTeacherFirstName(teacher);
  const code = getTeacherCode(teacher);
  if (!firstName || !code) return '';
  return `${firstName}${code}`;
}

function fnv1aHex(input: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0').slice(0, 6);
}

function buildTeacherAuthEmail(
  loginId: string,
  teacherCode: string,
  teacherEmail: string | null | undefined,
  authByEmail: Map<string, User>,
  teacherId: string,
): string {
  // Prefer deterministic login-based teacher email or unique valid teacher email if unused
  const trimmedEmail = typeof teacherEmail === 'string' ? teacherEmail.trim().toLowerCase() : '';
  if (trimmedEmail && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
    const existing = authByEmail.get(trimmedEmail);
    if (!existing) {
      return trimmedEmail;
    }
    const existingTeacherId = String(existing.user_metadata?.teacher_id ?? '');
    if (existingTeacherId === teacherId) {
      return trimmedEmail;
    }
  }

  const safeLocal =
    loginId
      .toLowerCase()
      .replace(/[^a-z0-9._-]+/g, '-')
      .replace(/^-+|-+$/g, '') ||
    teacherCode.toLowerCase().replace(/[^a-z0-9._-]+/g, '-') ||
    'teacher';

  const primary = `tch.${safeLocal}@teachers.jps.app`;
  const existingPrimary = authByEmail.get(primary);
  if (!existingPrimary) return primary;

  const existingTeacherId = String(existingPrimary.user_metadata?.teacher_id ?? '');
  if (existingTeacherId === teacherId) return primary;

  return `tch.${safeLocal}-${fnv1aHex(`${teacherId}:${loginId}`)}@teachers.jps.app`;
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

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function generateSecureTempPassword(length = 12): string {
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const lower = 'abcdefghijkmnopqrstuvwxyz';
  const digits = '23456789';
  const symbols = '@#$%&*!';
  const all = `${upper}${lower}${digits}${symbols}`;

  const buf = new Uint32Array(length);
  crypto.getRandomValues(buf);

  const chars: string[] = [
    upper[buf[0] % upper.length],
    lower[buf[1] % lower.length],
    digits[buf[2] % digits.length],
    symbols[buf[3] % symbols.length],
  ];

  for (let i = 4; i < length; i += 1) {
    chars.push(all[buf[i] % all.length]);
  }

  const shuffleBuf = new Uint32Array(chars.length);
  crypto.getRandomValues(shuffleBuf);
  for (let i = chars.length - 1; i > 0; i -= 1) {
    const j = shuffleBuf[i] % (i + 1);
    const tmp = chars[i];
    chars[i] = chars[j];
    chars[j] = tmp;
  }

  return chars.join('');
}

const EDGE_FUNCTION_VERSION = '2026-12-06-v4';
const SUPPORTED_ACTIONS: ActionType[] = [
  'teacher_login',
  'create',
  'bulk_create',
  'reset_password',
  'set_status',
  'list_status',
  'complete_first_password_change',
];

interface DbErrorLike {
  code?: string;
  message?: string;
  details?: string;
  hint?: string;
}

function formatDbError(err: DbErrorLike | null | undefined, fallback: string): string {
  if (!err) return fallback;
  const parts: string[] = [];
  if (err.code) parts.push(`[${err.code}]`);
  if (err.message) parts.push(err.message);
  if (err.details) parts.push(`Details: ${err.details}`);
  if (err.hint) parts.push(`Hint: ${err.hint}`);
  return parts.length > 0 ? parts.join(' ') : fallback;
}

function formatAuthError(err: unknown, fallback: string): string {
  if (!err || typeof err !== 'object') return fallback;
  const e = err as { code?: unknown; status?: unknown; message?: unknown };
  const parts: string[] = [];
  if (e.status !== undefined && e.status !== null) parts.push(`HTTP ${String(e.status)}`);
  if (typeof e.code === 'string' && e.code.trim()) parts.push(`[${e.code.trim()}]`);
  if (typeof e.message === 'string' && e.message.trim()) parts.push(e.message.trim());
  return parts.length > 0 ? parts.join(' ') : fallback;
}

function isMissingColumnError(err: DbErrorLike | null | undefined): boolean {
  if (!err) return false;
  const code = String(err.code ?? '');
  const msg = String(err.message ?? '').toLowerCase();
  return (
    code === 'PGRST204' ||
    code === '42703' ||
    msg.includes('could not find the') ||
    (msg.includes('column') && msg.includes('does not exist'))
  );
}

async function fetchSchemaColumnMap(
  supabaseUrl: string,
  serviceRoleKey: string,
): Promise<{ profilesCols: Set<string> | null; teachersCols: Set<string> | null }> {
  try {
    const res = await fetch(`${supabaseUrl.replace(/\/$/, '')}/rest/v1/`, {
      headers: {
        apikey: serviceRoleKey,
        Authorization: `Bearer ${serviceRoleKey}`,
        Accept: 'application/openapi+json, application/json',
      },
    });
    if (!res.ok) {
      return { profilesCols: null, teachersCols: null };
    }
    const openapi = (await res.json()) as {
      definitions?: Record<string, { properties?: Record<string, unknown> }>;
      components?: { schemas?: Record<string, { properties?: Record<string, unknown> }> };
    };
    const defs = openapi?.definitions ?? openapi?.components?.schemas ?? {};
    const extractCols = (table: string): Set<string> | null => {
      const props = defs[table]?.properties;
      if (!props || typeof props !== 'object') return null;
      return new Set(Object.keys(props));
    };
    return {
      profilesCols: extractCols('profiles'),
      teachersCols: extractCols('teachers'),
    };
  } catch {
    return { profilesCols: null, teachersCols: null };
  }
}

async function upsertTeacherProfile(
  supabaseAdmin: ReturnType<typeof createClient>,
  params: {
    userId: string;
    email: string;
    fullName: string;
    isActive: boolean;
    phone?: string | null;
    profilesCols?: Set<string> | null;
  },
): Promise<{ createdNewProfile: boolean }> {
  const { profilesCols } = params;
  const { data: byId, error: selectErr } = await supabaseAdmin
    .from('profiles')
    .select('*')
    .eq('id', params.userId)
    .maybeSingle();

  if (selectErr) {
    throw new Error(
      `Failed to inspect public.profiles: ${formatDbError(selectErr, 'select error')}`,
    );
  }

  let existingProfile = byId as Record<string, unknown> | null;
  let matchColumn: 'id' | 'user_id' = 'id';

  if (!existingProfile && (!profilesCols || profilesCols.has('user_id'))) {
    const { data: byUserId, error: byUidErr } = await supabaseAdmin
      .from('profiles')
      .select('*')
      .eq('user_id', params.userId)
      .maybeSingle();
    if (!byUidErr && byUserId) {
      existingProfile = byUserId as Record<string, unknown>;
      matchColumn = 'user_id';
    }
  }

  if (existingProfile) {
    const updatePayload: Record<string, unknown> = {
      role: 'teacher',
    };

    const hasCol = (col: string) =>
      col in existingProfile! || Boolean(profilesCols?.has(col));

    if (hasCol('full_name')) updatePayload.full_name = params.fullName;
    if (hasCol('name')) updatePayload.name = params.fullName;
    if (hasCol('is_active')) updatePayload.is_active = params.isActive;
    if (hasCol('active')) updatePayload.active = params.isActive;
    if (hasCol('status')) updatePayload.status = params.isActive ? 'active' : 'inactive';
    if (hasCol('email') && params.email) updatePayload.email = params.email;
    if (hasCol('user_id') && matchColumn === 'id') updatePayload.user_id = params.userId;

    let { error: updateErr } = await supabaseAdmin
      .from('profiles')
      .update(updatePayload)
      .eq(matchColumn, params.userId);

    if (updateErr && isMissingColumnError(updateErr)) {
      const retryPayload: Record<string, unknown> = {
        full_name: params.fullName,
        role: 'teacher',
        is_active: params.isActive,
      };
      const retry = await supabaseAdmin
        .from('profiles')
        .update(retryPayload)
        .eq(matchColumn, params.userId);
      updateErr = retry.error;
    }

    if (updateErr) {
      throw new Error(
        `Failed to update public.profiles: ${formatDbError(updateErr, 'update error')}`,
      );
    }

    const { data: verifiedExisting, error: verifyErr } = await supabaseAdmin
      .from('profiles')
      .select('*')
      .eq(matchColumn, params.userId)
      .single();

    if (
      verifyErr ||
      !verifiedExisting ||
      String(verifiedExisting.role ?? '').toLowerCase() !== 'teacher'
    ) {
      throw new Error(
        verifyErr
          ? `Failed to verify updated public.profiles row: ${formatDbError(verifyErr, 'verify error')}`
          : 'public.profiles row update could not be verified.',
      );
    }

    return { createdNewProfile: false };
  }

  // Build schema-matched insert payload for public.profiles:
  // Always includes id = Auth UUID, full_name, role = 'teacher', is_active = params.isActive
  const fullPayload: Record<string, unknown> = {
    id: params.userId,
    role: 'teacher',
  };

  if (!profilesCols || profilesCols.has('full_name')) {
    fullPayload.full_name = params.fullName;
  }
  if (profilesCols?.has('name')) {
    fullPayload.name = params.fullName;
  }
  if (!profilesCols || profilesCols.has('is_active')) {
    fullPayload.is_active = params.isActive;
  }
  if (profilesCols?.has('active')) {
    fullPayload.active = params.isActive;
  }
  if (profilesCols?.has('status')) {
    fullPayload.status = params.isActive ? 'active' : 'inactive';
  }
  if (profilesCols?.has('user_id')) {
    fullPayload.user_id = params.userId;
  }
  if ((!profilesCols || profilesCols.has('email')) && params.email) {
    fullPayload.email = params.email;
  }
  if ((!profilesCols || profilesCols.has('phone')) && params.phone) {
    fullPayload.phone = params.phone;
  }

  let { error: insertErr } = await supabaseAdmin.from('profiles').insert(fullPayload);

  if (insertErr && isMissingColumnError(insertErr)) {
    const minimalWithEmail: Record<string, unknown> = {
      id: params.userId,
      full_name: params.fullName,
      role: 'teacher',
      is_active: params.isActive,
      ...(params.email ? { email: params.email } : {}),
    };
    const retry1 = await supabaseAdmin.from('profiles').insert(minimalWithEmail);
    insertErr = retry1.error;

    if (insertErr && isMissingColumnError(insertErr)) {
      const retry2 = await supabaseAdmin.from('profiles').insert({
        id: params.userId,
        full_name: params.fullName,
        role: 'teacher',
        is_active: params.isActive,
      });
      insertErr = retry2.error;
    }
  }

  if (insertErr) {
    throw new Error(
      `Failed to insert public.profiles record: ${formatDbError(insertErr, 'insert error')}`,
    );
  }

  const { data: verifiedInserted, error: verifyInsertErr } = await supabaseAdmin
    .from('profiles')
    .select('*')
    .eq('id', params.userId)
    .single();

  if (
    verifyInsertErr ||
    !verifiedInserted ||
    String(verifiedInserted.id) !== params.userId ||
    String(verifiedInserted.role ?? '').toLowerCase() !== 'teacher'
  ) {
    throw new Error(
      verifyInsertErr
        ? `Failed to verify inserted public.profiles row: ${formatDbError(verifyInsertErr, 'verify error')}`
        : 'public.profiles row insertion could not be verified.',
    );
  }

  return { createdNewProfile: true };
}

async function updateTeacherActiveColumns(
  supabaseAdmin: ReturnType<typeof createClient>,
  teacher: TeacherRow,
  isActive: boolean,
  teachersCols?: Set<string> | null,
): Promise<void> {
  const updateFields: Record<string, unknown> = {};
  if ('is_active' in teacher || teachersCols?.has('is_active')) updateFields.is_active = isActive;
  if ('active' in teacher || teachersCols?.has('active')) updateFields.active = isActive;
  if ('status' in teacher || teachersCols?.has('status')) {
    updateFields.status = isActive ? 'active' : 'inactive';
  }

  if (Object.keys(updateFields).length === 0) {
    updateFields.is_active = isActive;
  }

  const { error } = await supabaseAdmin
    .from('teachers')
    .update(updateFields)
    .eq('id', teacher.id);

  if (error) {
    throw new Error(`Failed to update teacher status: ${formatDbError(error, 'update error')}`);
  }
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: buildCorsHeaders(req) });
  }

  try {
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

  const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });

  // Parse request body first so action routing can distinguish login vs JWT-protected actions
  let body: ManageTeacherRequestBody = {};
  try {
    const rawText = await req.text();
    if (rawText.trim()) {
      body = JSON.parse(rawText) as ManageTeacherRequestBody;
    }
  } catch {
    return jsonResponse(req, 400, { error: 'Invalid JSON request payload.' });
  }

  const action = body.action;
  if (!action) {
    return jsonResponse(req, 400, { error: 'Missing required "action" field.' });
  }

  // Action: teacher_login — Secure server-side Teacher Login ID + password authentication
  // Resolves FirstName + teacher_code (and full_name + teacher_code) case-insensitively,
  // verifies password via Supabase Auth, enforces active status, and NEVER returns teacher email/password.
  if (action === 'teacher_login') {
    const rawLoginId = typeof body.loginId === 'string' ? body.loginId.trim() : '';
    const rawPassword = typeof body.password === 'string' ? body.password : '';
    if (!rawLoginId || !rawPassword) {
      return jsonResponse(req, 400, {
        error: 'Teacher Login ID and password are required.',
      });
    }

    const anonKey =
      Deno.env.get('SUPABASE_ANON_KEY')?.trim() ||
      req.headers.get('apikey')?.trim() ||
      '';
    if (!anonKey) {
      return jsonResponse(req, 500, {
        error: 'Server configuration error: Supabase anon key is unavailable for authentication.',
      });
    }

    const { data: teachersData, error: teachersErr } = await supabaseAdmin
      .from('teachers')
      .select('*');

    if (teachersErr) {
      return jsonResponse(req, 500, {
        error: `Unable to verify Teacher Login ID: ${formatDbError(teachersErr, 'query error')}`,
      });
    }

    const normalizedInput = rawLoginId.replace(/\s+/g, '').toLowerCase();
    const allTeacherRows = (teachersData ?? []) as TeacherRow[];

    const primaryMatches = allTeacherRows.filter((row) => {
      const firstName = getTeacherFirstName(row);
      const code = getTeacherCode(row);
      if (!firstName || !code) return false;
      const candidate = `${firstName}${code}`.replace(/\s+/g, '').toLowerCase();
      return candidate === normalizedInput;
    });

    const matches =
      primaryMatches.length > 0
        ? primaryMatches
        : allTeacherRows.filter((row) => {
            const fullName = getTeacherFullName(row);
            const code = getTeacherCode(row);
            if (!fullName || !code) return false;
            const candidate = `${fullName}${code}`.replace(/\s+/g, '').toLowerCase();
            return candidate === normalizedInput;
          });

    if (matches.length === 0) {
      return jsonResponse(req, 401, {
        error: 'Invalid Teacher Login ID or password.',
      });
    }

    if (matches.length > 1) {
      return jsonResponse(req, 409, {
        error: 'Multiple teacher records match this Login ID. Contact your School Administrator.',
      });
    }

    const matchedTeacher = matches[0];
    const linkedUserId = String(matchedTeacher.user_id ?? '').trim();
    if (!linkedUserId || !UUID_REGEX.test(linkedUserId)) {
      return jsonResponse(req, 401, {
        error: 'Invalid Teacher Login ID or password.',
      });
    }

    const { data: authLookup, error: authLookupErr } =
      await supabaseAdmin.auth.admin.getUserById(linkedUserId);

    const authUser = authLookup?.user;
    const authEmail = authUser?.email?.trim();
    if (authLookupErr || !authUser || !authEmail) {
      return jsonResponse(req, 401, {
        error: 'Invalid Teacher Login ID or password.',
      });
    }

    // Verify password via Supabase Auth without returning email or password to client
    const supabaseAuthClient = createClient(supabaseUrl, anonKey, {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
      },
    });

    const { data: signInData, error: signInErr } =
      await supabaseAuthClient.auth.signInWithPassword({
        email: authEmail,
        password: rawPassword,
      });

    if (signInErr) {
      if (signInErr.message.toLowerCase().includes('banned')) {
        return jsonResponse(req, 403, {
          error: 'Your teacher account is currently inactive. Contact the School Administrator.',
        });
      }
      return jsonResponse(req, 401, {
        error: 'Invalid Teacher Login ID or password.',
      });
    }

    if (!signInData?.session?.access_token || !signInData?.session?.refresh_token || !signInData.user) {
      return jsonResponse(req, 401, {
        error: 'Unable to establish an authenticated teacher session.',
      });
    }

    const isTeacherRowActive =
      matchedTeacher.is_active !== false &&
      matchedTeacher.active !== false &&
      String(matchedTeacher.status ?? 'active').trim().toLowerCase() !== 'inactive';

    if (!isTeacherRowActive) {
      return jsonResponse(req, 403, {
        error: 'Your teacher account is currently inactive. Contact the School Administrator.',
      });
    }

    const { data: teacherProfileById, error: teacherProfErr } = await supabaseAdmin
      .from('profiles')
      .select('*')
      .eq('id', linkedUserId)
      .maybeSingle();

    if (teacherProfErr) {
      return jsonResponse(req, 500, {
        error: `Unable to verify teacher profile: ${formatDbError(teacherProfErr, 'profile error')}`,
      });
    }

    const teacherProfile = teacherProfileById as Record<string, unknown> | null;
    const profileRole = String(teacherProfile?.role ?? '').trim().toLowerCase();
    const isProfileActive =
      teacherProfile !== null &&
      teacherProfile.is_active !== false &&
      teacherProfile.active !== false &&
      String(teacherProfile.status ?? 'active').trim().toLowerCase() !== 'inactive';

    if (!teacherProfile || profileRole !== 'teacher' || !isProfileActive) {
      return jsonResponse(req, 403, {
        error: 'Your teacher account is inactive or lacks teacher access. Contact the School Administrator.',
      });
    }

    const signedInUser = signInData.user;
    const mustChangePassword =
      signedInUser.app_metadata?.must_change_password === true ||
      signedInUser.user_metadata?.must_change_password === true ||
      signedInUser.app_metadata?.force_password_change === true ||
      signedInUser.user_metadata?.force_password_change === true;

    return jsonResponse(req, 200, {
      success: true,
      version: EDGE_FUNCTION_VERSION,
      access_token: signInData.session.access_token,
      refresh_token: signInData.session.refresh_token,
      expires_in: signInData.session.expires_in,
      expires_at: signInData.session.expires_at,
      mustChangePassword,
      loginId: formatTeacherLoginId(matchedTeacher) || rawLoginId,
      fullName: getTeacherFullName(matchedTeacher),
    });
  }

  // All remaining actions require an authenticated Bearer JWT
  const authHeader = req.headers.get('authorization') ?? '';
  const tokenMatch = authHeader.match(/^Bearer\s+(.+)$/i);
  const jwt = tokenMatch?.[1]?.trim();
  if (!jwt) {
    return jsonResponse(req, 401, {
      error: 'Authentication required. Provide a valid Bearer access token.',
    });
  }

  // 1. Verify caller JWT
  const { data: callerData, error: callerErr } = await supabaseAdmin.auth.getUser(jwt);
  if (callerErr || !callerData?.user) {
    return jsonResponse(req, 401, {
      error: 'Invalid or expired authentication session.',
    });
  }

  const callerUser = callerData.user;
  const callerId = callerUser.id;

  // Fetch caller profile
  let callerProfile: Record<string, unknown> | null = null;
  const { data: byId, error: profErr } = await supabaseAdmin
    .from('profiles')
    .select('*')
    .eq('id', callerId)
    .maybeSingle();

  if (profErr) {
    return jsonResponse(req, 500, {
      error: `Unable to verify user profile: ${profErr.message}`,
    });
  }

  if (byId) {
    callerProfile = byId as Record<string, unknown>;
  } else {
    const { data: byUserId } = await supabaseAdmin
      .from('profiles')
      .select('*')
      .eq('user_id', callerId)
      .maybeSingle();
    if (byUserId) callerProfile = byUserId as Record<string, unknown>;
  }

  const callerRole = String(callerProfile?.role ?? '').trim().toLowerCase();
  const isCallerActive =
    callerProfile !== null &&
    callerProfile.is_active !== false &&
    callerProfile.active !== false &&
    String(callerProfile.status ?? 'active').trim().toLowerCase() !== 'inactive';

  // Special self-service action strictly for teachers completing mandatory first-login password change
  if (action === 'complete_first_password_change') {
    if (!callerProfile || callerRole !== 'teacher' || !isCallerActive) {
      return jsonResponse(req, 403, {
        error: 'Only active teacher accounts may complete a teacher password change.',
      });
    }

    const newPassword =
      typeof body.newPassword === 'string' ? body.newPassword : '';
    if (newPassword.length < 8) {
      return jsonResponse(req, 400, {
        error: 'New password must be at least 8 characters long.',
      });
    }

    const { error: updErr } = await supabaseAdmin.auth.admin.updateUserById(callerId, {
      password: newPassword,
      user_metadata: {
        ...(callerUser.user_metadata ?? {}),
        must_change_password: false,
        force_password_change: false,
      },
      app_metadata: {
        ...(callerUser.app_metadata ?? {}),
        must_change_password: false,
        force_password_change: false,
      },
    });

    if (updErr) {
      return jsonResponse(req, 400, {
        error: updErr.message || 'Unable to update password.',
      });
    }

    return jsonResponse(req, 200, {
      success: true,
      mustChangePassword: false,
    });
  }

  // All account-management actions below are strictly restricted to active School Admin users
  if (!callerProfile || callerRole !== 'admin' || !isCallerActive) {
    return jsonResponse(req, 403, {
      error: 'Authorization denied. Active School Admin role is required.',
    });
  }

  // Action: list_status — return live Auth account state for all linked teachers
  if (action === 'list_status') {
    const authUsers = await listAllAuthUsers(supabaseAdmin);
    const statusByUserId: Record<
      string,
      {
        mustChangePassword: boolean;
        lastSignInAt: string | null;
        isBanned: boolean;
        loginId: string | null;
        authEmail: string | null;
      }
    > = {};

    for (const u of authUsers) {
      const roleMeta = String(u.app_metadata?.role ?? u.user_metadata?.role ?? '').toLowerCase();
      if (roleMeta && roleMeta !== 'teacher') continue;
      const mustChange =
        u.app_metadata?.must_change_password === true ||
        u.user_metadata?.must_change_password === true ||
        u.app_metadata?.force_password_change === true ||
        u.user_metadata?.force_password_change === true;
      const bannedUntil = (u as unknown as { banned_until?: string | null }).banned_until;
      const isBanned = Boolean(bannedUntil && new Date(bannedUntil).getTime() > Date.now());
      statusByUserId[u.id] = {
        mustChangePassword: mustChange,
        lastSignInAt: u.last_sign_in_at ?? null,
        isBanned,
        loginId:
          typeof u.user_metadata?.login_id === 'string'
            ? u.user_metadata.login_id
            : typeof u.app_metadata?.login_id === 'string'
            ? u.app_metadata.login_id
            : null,
        authEmail: u.email ?? null,
      };
    }

    return jsonResponse(req, 200, {
      success: true,
      version: EDGE_FUNCTION_VERSION,
      supportedActions: SUPPORTED_ACTIONS,
      statusByUserId,
    });
  }

  const { profilesCols, teachersCols } = await fetchSchemaColumnMap(
    supabaseUrl,
    serviceRoleKey,
  );

  if (teachersCols && !teachersCols.has('user_id')) {
    return jsonResponse(req, 500, {
      error:
        'Database schema error: public.teachers does not have a user_id column to store the Supabase Auth UUID.',
    });
  }

  // Action: bulk_create — Create/verify Supabase Auth accounts, profiles, and teachers.user_id for all existing teachers
  if (action === 'bulk_create') {
    const rawProvidedPwd =
      typeof body.temporaryPassword === 'string' ? body.temporaryPassword : '';
    const useSharedPassword = rawProvidedPwd.trim().length > 0;
    if (useSharedPassword && rawProvidedPwd.trim().length < 8) {
      return jsonResponse(req, 400, {
        error: 'Temporary password must be at least 8 characters long when provided.',
      });
    }

    const { data: allTeachersData, error: teachersFetchErr } = await supabaseAdmin
      .from('teachers')
      .select('*');
    if (teachersFetchErr) {
      return jsonResponse(req, 500, {
        error: `Failed to fetch existing teachers: ${formatDbError(teachersFetchErr, 'fetch error')}`,
      });
    }

    const allTeachers = (allTeachersData ?? []) as TeacherRow[];
    const filterIds =
      Array.isArray(body.teacherIds) && body.teacherIds.length > 0
        ? new Set(body.teacherIds.map((id) => String(id).trim()).filter(Boolean))
        : null;

    const targetTeachers = [...allTeachers]
      .filter((t) => !filterIds || filterIds.has(String(t.id)))
      .sort((a, b) => {
        const codeA = getTeacherCode(a);
        const codeB = getTeacherCode(b);
        if (codeA && codeB) return codeA.localeCompare(codeB, undefined, { numeric: true });
        if (codeA) return -1;
        if (codeB) return 1;
        return getTeacherFullName(a).localeCompare(getTeacherFullName(b));
      });

    const linkedAuthUserIds = new Set<string>();
    const teacherCodeCounts = new Map<string, number>();
    for (const row of allTeachers) {
      const uid = String(row.user_id ?? '').trim();
      if (uid) linkedAuthUserIds.add(uid);
      const codeNorm = getTeacherCode(row).toLowerCase();
      if (codeNorm) {
        teacherCodeCounts.set(codeNorm, (teacherCodeCounts.get(codeNorm) ?? 0) + 1);
      }
    }

    const existingAuthUsers = await listAllAuthUsers(supabaseAdmin);
    const authById = new Map<string, User>();
    const authByEmail = new Map<string, User>();
    const authByTeacherId = new Map<string, User>();
    const authByLoginId = new Map<string, User>();

    for (const u of existingAuthUsers) {
      authById.set(u.id, u);
      if (u.email) {
        authByEmail.set(u.email.trim().toLowerCase(), u);
      }
      const metaTeacherId = String(u.user_metadata?.teacher_id ?? '').trim();
      if (metaTeacherId && !authByTeacherId.has(metaTeacherId)) {
        authByTeacherId.set(metaTeacherId, u);
      }
      const metaLoginId = String(
        u.user_metadata?.login_id ?? u.app_metadata?.login_id ?? '',
      )
        .trim()
        .toLowerCase();
      if (metaLoginId && !authByLoginId.has(metaLoginId)) {
        authByLoginId.set(metaLoginId, u);
      }
    }

    const results: Array<{
      teacherId: string;
      fullName: string;
      teacherCode: string;
      loginId: string;
      userId: string | null;
      authEmail: string | null;
      temporaryPassword: string | null;
      status: 'created' | 'linked_existing' | 'already_linked' | 'failed';
      message: string;
    }> = [];

    let createdCount = 0;
    let linkedExistingCount = 0;
    let alreadyLinkedVerifiedCount = 0;
    let failedCount = 0;

    for (const teacher of targetTeachers) {
      const tid = String(teacher.id);
      const fullName = getTeacherFullName(teacher) || `Teacher #${tid}`;
      const teacherCode = getTeacherCode(teacher);
      const loginId = formatTeacherLoginId(teacher);
      const existingLinkedUid = String(teacher.user_id ?? '').trim();

      try {
        // Case 1: Existing linked account — verify Auth user & profile without creating duplicates
        if (existingLinkedUid) {
          let existingAuth = authById.get(existingLinkedUid) ?? null;
          if (!existingAuth) {
            const { data: fetchedAuth } =
              await supabaseAdmin.auth.admin.getUserById(existingLinkedUid);
            existingAuth = fetchedAuth?.user ?? null;
          }

          if (!existingAuth) {
            failedCount += 1;
            results.push({
              teacherId: tid,
              fullName,
              teacherCode,
              loginId,
              userId: existingLinkedUid,
              authEmail: null,
              temporaryPassword: null,
              status: 'failed',
              message: `Linked teachers.user_id (${existingLinkedUid}) was not found in auth.users.`,
            });
            continue;
          }

          const { data: existingProf } = await supabaseAdmin
            .from('profiles')
            .select('id, role, is_active')
            .eq('id', existingLinkedUid)
            .maybeSingle();

          const preserveActive =
            existingProf && typeof existingProf.is_active === 'boolean'
              ? existingProf.is_active
              : teacher.is_active !== false;

          await upsertTeacherProfile(supabaseAdmin, {
            userId: existingLinkedUid,
            email: existingAuth.email ?? '',
            fullName,
            isActive: preserveActive,
            phone: teacher.phone,
            profilesCols,
          });

          alreadyLinkedVerifiedCount += 1;
          results.push({
            teacherId: tid,
            fullName,
            teacherCode,
            loginId,
            userId: existingLinkedUid,
            authEmail: existingAuth.email ?? null,
            temporaryPassword: null,
            status: 'already_linked',
            message: 'Verified existing Auth account and public.profiles (no duplicate created).',
          });
          continue;
        }

        // Case 2: Unlinked teacher (teachers.user_id IS NULL) — validate prerequisites
        if (!teacherCode) {
          failedCount += 1;
          results.push({
            teacherId: tid,
            fullName,
            teacherCode: '',
            loginId: '',
            userId: null,
            authEmail: null,
            temporaryPassword: null,
            status: 'failed',
            message: `Teacher "${fullName}" is missing a Teacher Code (e.g. TCH001).`,
          });
          continue;
        }

        if ((teacherCodeCounts.get(teacherCode.toLowerCase()) ?? 0) > 1) {
          failedCount += 1;
          results.push({
            teacherId: tid,
            fullName,
            teacherCode,
            loginId,
            userId: null,
            authEmail: null,
            temporaryPassword: null,
            status: 'failed',
            message: `Duplicate Teacher Code "${teacherCode}" exists across multiple teacher records.`,
          });
          continue;
        }

        if (!loginId) {
          failedCount += 1;
          results.push({
            teacherId: tid,
            fullName,
            teacherCode,
            loginId: '',
            userId: null,
            authEmail: null,
            temporaryPassword: null,
            status: 'failed',
            message: `Cannot generate Login ID for "${fullName}". First Name and Teacher Code are required.`,
          });
          continue;
        }

        const loginIdLower = loginId.toLowerCase();
        const candidateByMeta =
          authByTeacherId.get(tid) ?? authByLoginId.get(loginIdLower);

        if (candidateByMeta && linkedAuthUserIds.has(candidateByMeta.id)) {
          failedCount += 1;
          results.push({
            teacherId: tid,
            fullName,
            teacherCode,
            loginId,
            userId: null,
            authEmail: null,
            temporaryPassword: null,
            status: 'failed',
            message: `Duplicate Auth account blocked: Login ID "${loginId}" is already linked to another teacher.`,
          });
          continue;
        }

        const authEmail = buildTeacherAuthEmail(
          loginId,
          teacherCode,
          teacher.email,
          authByEmail,
          tid,
        );
        const existingCandidate =
          candidateByMeta ?? authByEmail.get(authEmail.toLowerCase());

        const tempPassword = useSharedPassword
          ? rawProvidedPwd
          : generateSecureTempPassword(12);

        let authUserId = '';
        let authEmailUsed = authEmail;
        let isNewAuth = false;

        if (existingCandidate) {
          if (linkedAuthUserIds.has(existingCandidate.id)) {
            failedCount += 1;
            results.push({
              teacherId: tid,
              fullName,
              teacherCode,
              loginId,
              userId: null,
              authEmail: null,
              temporaryPassword: null,
              status: 'failed',
              message: `Duplicate Auth conflict: "${existingCandidate.email}" is already linked to another teacher.`,
            });
            continue;
          }

          const existingRole = String(
            existingCandidate.app_metadata?.role ??
              existingCandidate.user_metadata?.role ??
              '',
          )
            .trim()
            .toLowerCase();
          const existingTeacherMeta = String(
            existingCandidate.user_metadata?.teacher_id ?? '',
          ).trim();
          const existingLoginMeta = String(
            existingCandidate.user_metadata?.login_id ??
              existingCandidate.app_metadata?.login_id ??
              '',
          )
            .trim()
            .toLowerCase();

          const matchesSameTeacher =
            existingTeacherMeta === tid ||
            (existingRole === 'teacher' && existingLoginMeta === loginIdLower);

          if ((existingRole && existingRole !== 'teacher') || !matchesSameTeacher) {
            failedCount += 1;
            results.push({
              teacherId: tid,
              fullName,
              teacherCode,
              loginId,
              userId: null,
              authEmail: null,
              temporaryPassword: null,
              status: 'failed',
              message: `Duplicate Auth conflict: "${existingCandidate.email ?? existingCandidate.id}" belongs to another account.`,
            });
            continue;
          }

          // Re-sync unlinked orphaned Auth user belonging to this exact teacher
          const { data: updatedAuth, error: updErr } =
            await supabaseAdmin.auth.admin.updateUserById(existingCandidate.id, {
              password: tempPassword,
              email_confirm: true,
              ban_duration: 'none',
              user_metadata: {
                ...(existingCandidate.user_metadata ?? {}),
                role: 'teacher',
                teacher_id: teacher.id,
                teacher_code: teacherCode,
                login_id: loginId,
                full_name: fullName,
                must_change_password: true,
                force_password_change: true,
              },
              app_metadata: {
                ...(existingCandidate.app_metadata ?? {}),
                role: 'teacher',
                teacher_code: teacherCode,
                login_id: loginId,
                must_change_password: true,
                force_password_change: true,
              },
            });

          if (updErr || !updatedAuth?.user?.id) {
            failedCount += 1;
            results.push({
              teacherId: tid,
              fullName,
              teacherCode,
              loginId,
              userId: null,
              authEmail: null,
              temporaryPassword: null,
              status: 'failed',
              message: updErr?.message ?? 'Failed to sync existing orphaned Auth user.',
            });
            continue;
          }

          authUserId = updatedAuth.user.id;
          authEmailUsed = updatedAuth.user.email ?? authEmail;
        } else {
          // Create brand-new Auth user
          const { data: createdAuth, error: createErr } =
            await supabaseAdmin.auth.admin.createUser({
              email: authEmail,
              password: tempPassword,
              email_confirm: true,
              user_metadata: {
                role: 'teacher',
                teacher_id: teacher.id,
                teacher_code: teacherCode,
                login_id: loginId,
                full_name: fullName,
                must_change_password: true,
                force_password_change: true,
              },
              app_metadata: {
                role: 'teacher',
                teacher_code: teacherCode,
                login_id: loginId,
                must_change_password: true,
                force_password_change: true,
              },
            });

          if (createErr) {
            failedCount += 1;
            results.push({
              teacherId: tid,
              fullName,
              teacherCode,
              loginId,
              userId: null,
              authEmail: null,
              temporaryPassword: null,
              status: 'failed',
              message: `Supabase Auth createUser failed: ${formatAuthError(createErr, 'createUser error')}`,
            });
            continue;
          }

          authUserId = String(createdAuth?.user?.id ?? '').trim();
          if (!authUserId || !UUID_REGEX.test(authUserId)) {
            failedCount += 1;
            results.push({
              teacherId: tid,
              fullName,
              teacherCode,
              loginId,
              userId: null,
              authEmail: null,
              temporaryPassword: null,
              status: 'failed',
              message: 'Supabase Auth did not return a valid Auth user UUID.',
            });
            continue;
          }

          const { data: verifiedAuthData, error: verifyAuthErr } =
            await supabaseAdmin.auth.admin.getUserById(authUserId);
          if (
            verifyAuthErr ||
            !verifiedAuthData?.user ||
            verifiedAuthData.user.id !== authUserId
          ) {
            failedCount += 1;
            results.push({
              teacherId: tid,
              fullName,
              teacherCode,
              loginId,
              userId: null,
              authEmail: null,
              temporaryPassword: null,
              status: 'failed',
              message: verifyAuthErr
                ? `Auth user verification failed: ${verifyAuthErr.message}`
                : 'Created Auth user could not be verified in auth.users.',
            });
            continue;
          }

          authEmailUsed = verifiedAuthData.user.email ?? authEmail;
          isNewAuth = true;
          authById.set(authUserId, verifiedAuthData.user);
          authByEmail.set(authEmailUsed.toLowerCase(), verifiedAuthData.user);
          authByTeacherId.set(tid, verifiedAuthData.user);
          authByLoginId.set(loginIdLower, verifiedAuthData.user);
        }

        // Upsert public.profiles (role = 'teacher', is_active = true) after Auth creation succeeds
        let createdNewProfile = false;
        const rollbackTeacherProvision = async () => {
          if (createdNewProfile || isNewAuth) {
            await supabaseAdmin.from('profiles').delete().eq('id', authUserId);
          }
          if (isNewAuth) {
            await supabaseAdmin.auth.admin.deleteUser(authUserId);
            authById.delete(authUserId);
            authByEmail.delete(authEmailUsed.toLowerCase());
            authByTeacherId.delete(tid);
            authByLoginId.delete(loginIdLower);
          }
        };

        try {
          const profRes = await upsertTeacherProfile(supabaseAdmin, {
            userId: authUserId,
            email: authEmailUsed,
            fullName,
            isActive: true,
            phone: teacher.phone,
            profilesCols,
          });
          createdNewProfile = profRes.createdNewProfile;
        } catch (profileErr) {
          await rollbackTeacherProvision();
          failedCount += 1;
          results.push({
            teacherId: tid,
            fullName,
            teacherCode,
            loginId,
            userId: null,
            authEmail: null,
            temporaryPassword: null,
            status: 'failed',
            message:
              profileErr instanceof Error
                ? profileErr.message
                : 'Failed to create/update public.profiles.',
          });
          continue;
        }

        // Link Auth UUID to existing public.teachers.user_id without touching other columns
        const { data: linkedRows, error: linkErr } = await supabaseAdmin
          .from('teachers')
          .update({ user_id: authUserId })
          .eq('id', teacher.id)
          .is('user_id', null)
          .select('id, user_id');

        if (
          linkErr ||
          !linkedRows ||
          linkedRows.length === 0 ||
          String(linkedRows[0].user_id ?? '').trim() !== authUserId
        ) {
          await rollbackTeacherProvision();
          failedCount += 1;
          results.push({
            teacherId: tid,
            fullName,
            teacherCode,
            loginId,
            userId: null,
            authEmail: null,
            temporaryPassword: null,
            status: 'failed',
            message: linkErr
              ? `Failed to link public.teachers.user_id: ${formatDbError(linkErr, 'update error')}`
              : 'Teacher user_id was not updated (already linked concurrently).',
          });
          continue;
        }

        linkedAuthUserIds.add(authUserId);
        if (isNewAuth) {
          createdCount += 1;
          results.push({
            teacherId: tid,
            fullName,
            teacherCode,
            loginId,
            userId: authUserId,
            authEmail: authEmailUsed,
            temporaryPassword: tempPassword,
            status: 'created',
            message: 'Auth user created, public.profiles set to teacher, and teachers.user_id linked.',
          });
        } else {
          linkedExistingCount += 1;
          results.push({
            teacherId: tid,
            fullName,
            teacherCode,
            loginId,
            userId: authUserId,
            authEmail: authEmailUsed,
            temporaryPassword: tempPassword,
            status: 'linked_existing',
            message: 'Orphaned Auth user verified, public.profiles set to teacher, and teachers.user_id linked.',
          });
        }
      } catch (rowErr) {
        failedCount += 1;
        results.push({
          teacherId: tid,
          fullName,
          teacherCode,
          loginId,
          userId: null,
          authEmail: null,
          temporaryPassword: null,
          status: 'failed',
          message: rowErr instanceof Error ? rowErr.message : String(rowErr),
        });
      }
    }

    return jsonResponse(req, 200, {
      success: true,
      version: EDGE_FUNCTION_VERSION,
      summary: {
        totalExistingTeachers: allTeachers.length,
        processedCount: targetTeachers.length,
        createdCount,
        linkedExistingCount,
        alreadyLinkedVerifiedCount,
        failedCount,
      },
      results,
    });
  }

  const teacherIdRaw = body.teacherId !== undefined && body.teacherId !== null
    ? String(body.teacherId).trim()
    : '';
  if (!teacherIdRaw) {
    return jsonResponse(req, 400, { error: 'teacherId is required.' });
  }

  // Fetch target teacher & all teachers to guard against duplicate links
  const { data: allTeachersData, error: teachersFetchErr } = await supabaseAdmin
    .from('teachers')
    .select('*');
  if (teachersFetchErr) {
    return jsonResponse(req, 500, {
      error: `Failed to fetch teachers: ${teachersFetchErr.message}`,
    });
  }

  const allTeachers = (allTeachersData ?? []) as TeacherRow[];
  const teacher = allTeachers.find((t) => String(t.id) === teacherIdRaw);
  if (!teacher) {
    return jsonResponse(req, 404, {
      error: `Teacher record (${teacherIdRaw}) was not found.`,
    });
  }

  const fullName = getTeacherFullName(teacher) || `Teacher #${teacherIdRaw}`;
  const teacherCode = getTeacherCode(teacher);
  const loginId = formatTeacherLoginId(teacher);

  // Action: create — create Supabase Auth account, verify UUID, upsert profiles, link teachers.user_id
  if (action === 'create') {
    const tempPassword =
      typeof body.temporaryPassword === 'string' ? body.temporaryPassword : '';
    if (tempPassword.trim().length < 8) {
      return jsonResponse(req, 400, {
        error: 'Temporary password must be at least 8 characters long.',
      });
    }

    if (String(teacher.user_id ?? '').trim()) {
      return jsonResponse(req, 409, {
        error: `Account already exists for ${fullName} (user_id is already linked). Use Reset Password or Deactivate instead.`,
      });
    }

    if (!teacherCode) {
      return jsonResponse(req, 400, {
        error: `Teacher "${fullName}" does not have a Teacher Code (e.g. TCH001).`,
      });
    }

    if (!loginId) {
      return jsonResponse(req, 400, {
        error: `Cannot generate Login ID for "${fullName}". Ensure First Name and Teacher Code are present.`,
      });
    }

    // Index existing Auth users & linked teacher UUIDs to prevent duplicates
    const linkedAuthUserIds = new Set<string>();
    for (const row of allTeachers) {
      const uid = String(row.user_id ?? '').trim();
      if (uid) linkedAuthUserIds.add(uid);
    }

    const existingAuthUsers = await listAllAuthUsers(supabaseAdmin);
    const authByEmail = new Map<string, User>();
    const authByTeacherId = new Map<string, User>();
    const authByLoginId = new Map<string, User>();

    for (const u of existingAuthUsers) {
      if (u.email) {
        authByEmail.set(u.email.trim().toLowerCase(), u);
      }
      const metaTeacherId = String(u.user_metadata?.teacher_id ?? '').trim();
      if (metaTeacherId && !authByTeacherId.has(metaTeacherId)) {
        authByTeacherId.set(metaTeacherId, u);
      }
      const metaLoginId = String(
        u.user_metadata?.login_id ?? u.app_metadata?.login_id ?? '',
      )
        .trim()
        .toLowerCase();
      if (metaLoginId && !authByLoginId.has(metaLoginId)) {
        authByLoginId.set(metaLoginId, u);
      }
    }

    const loginIdLower = loginId.toLowerCase();
    const candidateByMeta =
      authByTeacherId.get(teacherIdRaw) ?? authByLoginId.get(loginIdLower);

    if (candidateByMeta && linkedAuthUserIds.has(candidateByMeta.id)) {
      return jsonResponse(req, 409, {
        error: `Duplicate Auth account blocked: Login ID "${loginId}" is already linked to another teacher record.`,
      });
    }

    const authEmail = buildTeacherAuthEmail(
      loginId,
      teacherCode,
      teacher.email,
      authByEmail,
      teacherIdRaw,
    );

    const existingCandidate = candidateByMeta ?? authByEmail.get(authEmail.toLowerCase());
    if (existingCandidate) {
      if (linkedAuthUserIds.has(existingCandidate.id)) {
        return jsonResponse(req, 409, {
          error: `Duplicate Auth account blocked: "${existingCandidate.email}" is already linked to a teacher.`,
        });
      }

      const existingRole = String(
        existingCandidate.app_metadata?.role ?? existingCandidate.user_metadata?.role ?? '',
      )
        .trim()
        .toLowerCase();
      const existingTeacherMeta = String(
        existingCandidate.user_metadata?.teacher_id ?? '',
      ).trim();

      if (existingRole && existingRole !== 'teacher') {
        return jsonResponse(req, 409, {
          error: `Duplicate Auth conflict: email "${existingCandidate.email}" is already used by a "${existingRole}" account.`,
        });
      }

      if (existingTeacherMeta && existingTeacherMeta !== teacherIdRaw) {
        return jsonResponse(req, 409, {
          error: `Duplicate Auth conflict: Auth user "${existingCandidate.email}" belongs to another teacher.`,
        });
      }

      return jsonResponse(req, 409, {
        error: `An Auth account already exists in auth.users for "${existingCandidate.email ?? loginId}" (Auth ID: ${existingCandidate.id}), but teachers.user_id is NULL. Resolve or remove the orphaned Auth user before creating a new login.`,
      });
    }

    // 1. Create Supabase Auth user via Auth Admin API
    const { data: createdAuth, error: createErr } =
      await supabaseAdmin.auth.admin.createUser({
        email: authEmail,
        password: tempPassword,
        email_confirm: true,
        user_metadata: {
          role: 'teacher',
          teacher_id: teacher.id,
          teacher_code: teacherCode,
          login_id: loginId,
          full_name: fullName,
          must_change_password: true,
          force_password_change: true,
        },
        app_metadata: {
          role: 'teacher',
          teacher_code: teacherCode,
          login_id: loginId,
          must_change_password: true,
          force_password_change: true,
        },
      });

    if (createErr) {
      return jsonResponse(req, 400, {
        error: `Supabase Auth createUser failed: ${formatAuthError(createErr, 'createUser error')}`,
      });
    }

    const authUserId = String(createdAuth?.user?.id ?? '').trim();
    if (!authUserId || !UUID_REGEX.test(authUserId)) {
      return jsonResponse(req, 500, {
        error: 'Supabase Auth did not return a valid Auth user UUID.',
      });
    }

    // 2. Verify the Auth user actually exists in auth.users
    const { data: verifiedAuthData, error: verifyAuthErr } =
      await supabaseAdmin.auth.admin.getUserById(authUserId);
    if (
      verifyAuthErr ||
      !verifiedAuthData?.user ||
      verifiedAuthData.user.id !== authUserId
    ) {
      return jsonResponse(req, 500, {
        error: verifyAuthErr
          ? `Auth user verification failed: ${formatAuthError(verifyAuthErr, 'verification error')}`
          : 'Created Auth user could not be verified in auth.users.',
      });
    }

    const authEmailUsed = verifiedAuthData.user.email ?? authEmail;
    let createdNewProfile = false;

    const rollbackAuthAndProfile = async () => {
      if (createdNewProfile || authUserId) {
        await supabaseAdmin.from('profiles').delete().eq('id', authUserId);
      }
      await supabaseAdmin.auth.admin.deleteUser(authUserId);
    };

    // 3. Only after successful Auth creation & ID check: create/update public.profiles
    try {
      const profileRes = await upsertTeacherProfile(supabaseAdmin, {
        userId: authUserId,
        email: authEmailUsed,
        fullName,
        isActive: true,
        phone: teacher.phone,
        profilesCols,
      });
      createdNewProfile = profileRes.createdNewProfile;
    } catch (profileErr) {
      await rollbackAuthAndProfile();
      return jsonResponse(req, 500, {
        error:
          profileErr instanceof Error
            ? profileErr.message
            : 'Failed to create or update public.profiles for teacher.',
      });
    }

    // 4. Update public.teachers.user_id with the same Auth UUID without changing other teacher data
    const { data: linkedRows, error: linkErr } = await supabaseAdmin
      .from('teachers')
      .update({ user_id: authUserId })
      .eq('id', teacher.id)
      .is('user_id', null)
      .select('id, user_id');

    if (
      linkErr ||
      !linkedRows ||
      linkedRows.length === 0 ||
      String(linkedRows[0].user_id ?? '').trim() !== authUserId
    ) {
      await rollbackAuthAndProfile();
      return jsonResponse(req, 409, {
        error: linkErr
          ? `Failed to link public.teachers.user_id: ${formatDbError(linkErr, 'update error')}`
          : 'Failed to save public.teachers.user_id (teacher may already have a linked account).',
      });
    }

    return jsonResponse(req, 200, {
      success: true,
      teacherId: String(teacher.id),
      userId: authUserId,
      authUserVerified: true,
      profileVerified: true,
      teacherLinked: true,
      fullName,
      teacherCode,
      loginId,
      authEmail: authEmailUsed,
      mustChangePassword: true,
      isActive: true,
    });
  }

  // Actions below require an existing linked user_id
  const linkedUserId = String(teacher.user_id ?? '').trim();
  if (!linkedUserId) {
    return jsonResponse(req, 400, {
      error: `Teacher "${fullName}" does not have a login account yet. Create a login account first.`,
    });
  }

  // Action: reset_password — Admin sets a new temporary password and forces change on next login
  if (action === 'reset_password') {
    const tempPassword =
      typeof body.temporaryPassword === 'string' ? body.temporaryPassword : '';
    if (tempPassword.trim().length < 8) {
      return jsonResponse(req, 400, {
        error: 'New temporary password must be at least 8 characters long.',
      });
    }

    const { data: existingAuthData, error: getAuthErr } =
      await supabaseAdmin.auth.admin.getUserById(linkedUserId);
    if (getAuthErr || !existingAuthData?.user) {
      return jsonResponse(req, 404, {
        error: `Linked Supabase Auth user (${linkedUserId}) was not found.`,
      });
    }

    const existingAuthUser = existingAuthData.user;
    const { data: updatedAuth, error: resetErr } =
      await supabaseAdmin.auth.admin.updateUserById(linkedUserId, {
        password: tempPassword,
        email_confirm: true,
        user_metadata: {
          ...(existingAuthUser.user_metadata ?? {}),
          role: 'teacher',
          teacher_id: teacher.id,
          teacher_code: teacherCode,
          login_id: loginId || existingAuthUser.user_metadata?.login_id,
          full_name: fullName,
          must_change_password: true,
          force_password_change: true,
        },
        app_metadata: {
          ...(existingAuthUser.app_metadata ?? {}),
          role: 'teacher',
          teacher_code: teacherCode,
          login_id: loginId || existingAuthUser.app_metadata?.login_id,
          must_change_password: true,
          force_password_change: true,
        },
      });

    if (resetErr || !updatedAuth?.user) {
      return jsonResponse(req, 400, {
        error: resetErr?.message ?? 'Failed to reset teacher password in Supabase Auth.',
      });
    }

    return jsonResponse(req, 200, {
      success: true,
      teacherId: String(teacher.id),
      userId: linkedUserId,
      fullName,
      teacherCode,
      loginId,
      authEmail: updatedAuth.user.email ?? '',
      mustChangePassword: true,
    });
  }

  // Action: set_status — Activate or deactivate teacher account without deleting records/assignments
  if (action === 'set_status') {
    if (typeof body.isActive !== 'boolean') {
      return jsonResponse(req, 400, {
        error: 'isActive boolean is required when action is "set_status".',
      });
    }

    const nextActive = body.isActive;
    const { data: existingAuthData, error: getAuthErr } =
      await supabaseAdmin.auth.admin.getUserById(linkedUserId);

    if (getAuthErr || !existingAuthData?.user) {
      return jsonResponse(req, 404, {
        error: `Linked Supabase Auth user (${linkedUserId}) was not found.`,
      });
    }

    const { error: banErr } = await supabaseAdmin.auth.admin.updateUserById(linkedUserId, {
      ban_duration: nextActive ? 'none' : '876000h',
    });
    if (banErr) {
      return jsonResponse(req, 500, {
        error: `Failed to update Auth account access status: ${banErr.message}`,
      });
    }

    try {
      await updateTeacherActiveColumns(supabaseAdmin, teacher, nextActive, teachersCols);
      await upsertTeacherProfile(supabaseAdmin, {
        userId: linkedUserId,
        email: existingAuthData.user.email ?? '',
        fullName,
        isActive: nextActive,
        phone: teacher.phone,
        profilesCols,
      });
    } catch (statusErr) {
      return jsonResponse(req, 500, {
        error:
          statusErr instanceof Error
            ? statusErr.message
            : 'Failed to update teacher/profile status records.',
      });
    }

    return jsonResponse(req, 200, {
      success: true,
      teacherId: String(teacher.id),
      userId: linkedUserId,
      fullName,
      isActive: nextActive,
    });
  }

  return jsonResponse(req, 400, {
    error: `Unsupported action "${String(action)}".`,
  });
  } catch (unhandledErr) {
    const message =
      unhandledErr instanceof Error
        ? unhandledErr.message
        : typeof unhandledErr === 'string'
        ? unhandledErr
        : 'Unexpected Edge Function error in manage-teacher-accounts.';
    return jsonResponse(req, 500, {
      error: `manage-teacher-accounts internal error: ${message}`,
      version: EDGE_FUNCTION_VERSION,
    });
  }
});
