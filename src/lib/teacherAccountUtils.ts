import { getDisplayName, getIsActive } from './erpHelpers';
import { requireSupabase } from './supabase';
import { formatTeacherLoginId, getTeacherCode } from './teacherUtils';
import type { ErpRow } from '../types/erp';

export type TeacherAccountStatus = 'Not Created' | 'Active' | 'Inactive';

export interface TeacherAuthMetaStatus {
  mustChangePassword: boolean;
  lastSignInAt: string | null;
  isBanned: boolean;
  loginId: string | null;
  authEmail: string | null;
}

export interface CreateTeacherLoginResponse {
  success: boolean;
  teacherId: string;
  userId: string;
  authUserVerified?: boolean;
  profileVerified?: boolean;
  teacherLinked?: boolean;
  fullName: string;
  teacherCode: string;
  loginId: string;
  authEmail: string;
  mustChangePassword: boolean;
  isActive: boolean;
}

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type BulkTeacherItemStatus =
  | 'created'
  | 'linked_existing'
  | 'already_linked'
  | 'failed';

export interface BulkTeacherAccountItem {
  teacherId: string;
  fullName: string;
  teacherCode: string;
  loginId: string;
  userId: string | null;
  authEmail: string | null;
  temporaryPassword: string | null;
  status: BulkTeacherItemStatus;
  message: string;
}

export interface BulkTeacherAccountsSummary {
  totalExistingTeachers: number;
  processedCount: number;
  createdCount: number;
  linkedExistingCount: number;
  alreadyLinkedVerifiedCount: number;
  failedCount: number;
}

export const EXPECTED_TEACHER_EDGE_VERSION = '2026-12-06-v4';

export interface BulkTeacherAccountsResponse {
  success: boolean;
  version?: string;
  summary: BulkTeacherAccountsSummary;
  results: BulkTeacherAccountItem[];
}

export interface ResetTeacherPasswordResponse {
  success: boolean;
  teacherId: string;
  userId: string;
  fullName: string;
  teacherCode: string;
  loginId: string;
  authEmail: string;
  mustChangePassword: boolean;
}

export interface SetTeacherStatusResponse {
  success: boolean;
  teacherId: string;
  userId: string;
  fullName: string;
  isActive: boolean;
}

export interface ListTeacherAuthStatusResponse {
  success: boolean;
  version?: string;
  supportedActions?: string[];
  statusByUserId: Record<string, TeacherAuthMetaStatus>;
}

export interface TeacherEdgeCapabilities {
  statusByUserId: Record<string, TeacherAuthMetaStatus>;
  version: string | null;
  supportedActions: string[];
  supportsBulkCreate: boolean;
  supportsTeacherLogin: boolean;
  isLatestVersion: boolean;
}

export interface TeacherLoginEdgeResponse {
  success: boolean;
  version?: string;
  access_token?: string;
  refresh_token?: string;
  mustChangePassword?: boolean;
  loginId?: string;
  fullName?: string;
  error?: string;
}

export interface EdgeTeacherAccountError extends Error {
  isEdgeFunctionMissing?: boolean;
  isEdgeFunctionOutdated?: boolean;
  status?: number;
}

export interface TeacherAccountSummary {
  totalTeachers: number;
  notCreatedCount: number;
  activeCount: number;
  inactiveCount: number;
  missingCodeCount: number;
}

/**
 * Resolves the teacher's account status:
 * - "Not Created" when teachers.user_id is NULL / empty
 * - "Inactive" when linked but deactivated in Auth, profiles, or teachers
 * - "Active" when linked and active
 */
export function resolveTeacherAccountStatus(
  teacher: ErpRow,
  profileByUserId: Map<string, ErpRow>,
  authStatusByUserId?: Record<string, TeacherAuthMetaStatus>,
): TeacherAccountStatus {
  const userId = String(teacher.user_id ?? '').trim();
  if (!userId) return 'Not Created';

  const authMeta = authStatusByUserId?.[userId];
  if (authMeta?.isBanned) return 'Inactive';

  const matchedProfile = profileByUserId.get(userId);
  if (matchedProfile && !getIsActive(matchedProfile)) {
    return 'Inactive';
  }

  if (!getIsActive(teacher)) {
    return 'Inactive';
  }

  return 'Active';
}

export function getTeacherLoginIdForRow(teacher: ErpRow): string {
  return formatTeacherLoginId(getDisplayName(teacher, ''), getTeacherCode(teacher));
}

export function analyzeTeacherAccounts(
  teachers: ErpRow[],
  profileByUserId: Map<string, ErpRow>,
  authStatusByUserId?: Record<string, TeacherAuthMetaStatus>,
): TeacherAccountSummary {
  let notCreatedCount = 0;
  let activeCount = 0;
  let inactiveCount = 0;
  let missingCodeCount = 0;

  for (const t of teachers) {
    const code = getTeacherCode(t);
    if (!code) missingCodeCount += 1;

    const status = resolveTeacherAccountStatus(t, profileByUserId, authStatusByUserId);
    if (status === 'Not Created') notCreatedCount += 1;
    else if (status === 'Active') activeCount += 1;
    else inactiveCount += 1;
  }

  return {
    totalTeachers: teachers.length,
    notCreatedCount,
    activeCount,
    inactiveCount,
    missingCodeCount,
  };
}

/**
 * Generates a cryptographically random temporary password (12 chars) for Admin convenience.
 * Admin can also type any custom temporary password (>= 8 chars).
 */
export function generateTemporaryPassword(length = 12): string {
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

  // Fisher-Yates shuffle using random values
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

async function getFreshAccessToken(forceRefresh = false): Promise<string> {
  const client = requireSupabase();
  if (forceRefresh) {
    const { data, error } = await client.auth.refreshSession();
    if (error || !data.session?.access_token) {
      throw new Error('Active administrator session expired. Please sign in again.');
    }
    return data.session.access_token;
  }

  const {
    data: { session },
  } = await client.auth.getSession();

  if (!session?.access_token) {
    throw new Error('Active administrator session expired. Please sign in again.');
  }

  const expiresAtMs = (session.expires_at ?? 0) * 1000;
  if (expiresAtMs > 0 && expiresAtMs - Date.now() < 60_000) {
    const { data: refreshed } = await client.auth.refreshSession();
    if (refreshed.session?.access_token) {
      return refreshed.session.access_token;
    }
  }

  return session.access_token;
}

async function extractEdgeErrorDetails(
  error: unknown,
): Promise<{ message: string; status?: number; isMissing: boolean; isOutdated: boolean }> {
  const errObj = error as { message?: string; context?: Response } | null;
  let detailedMessage =
    errObj?.message || 'Failed to invoke manage-teacher-accounts Edge Function.';
  let status: number | undefined;
  let isMissing = false;
  let isOutdated = false;

  const context = errObj?.context;
  if (context && typeof context.status === 'number') {
    status = context.status;
    if (status === 404) isMissing = true;
    try {
      const cloned = context.clone();
      const rawText = await cloned.text();
      if (rawText.trim()) {
        try {
          const errBody = JSON.parse(rawText) as { error?: unknown; message?: unknown };
          if (typeof errBody.error === 'string' && errBody.error.trim()) {
            detailedMessage = errBody.error.trim();
          } else if (typeof errBody.message === 'string' && errBody.message.trim()) {
            detailedMessage = errBody.message.trim();
          } else {
            detailedMessage = `HTTP ${status}: ${rawText.slice(0, 240)}`;
          }
        } catch {
          detailedMessage = `HTTP ${status}: ${rawText.slice(0, 240)}`;
        }
      }
    } catch {
      // Keep original message if response body cannot be read
    }
  }

  const msgLower = detailedMessage.toLowerCase();
  if (
    msgLower.includes('failed to send a request to the edge function') ||
    msgLower.includes('requested function was not found') ||
    status === 404
  ) {
    isMissing = true;
  }
  if (msgLower.includes('unsupported action')) {
    isOutdated = true;
  }

  return { message: detailedMessage, status, isMissing, isOutdated };
}

async function invokeManageTeacherEdge<T extends { success?: boolean; error?: string }>(
  body: Record<string, unknown>,
): Promise<T> {
  const client = requireSupabase();
  let accessToken = await getFreshAccessToken(false);

  let invokeRes = await client.functions.invoke<T | string>('manage-teacher-accounts', {
    body,
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
  });

  if (invokeRes.error) {
    const firstDetails = await extractEdgeErrorDetails(invokeRes.error);
    if (firstDetails.status === 401) {
      accessToken = await getFreshAccessToken(true);
      invokeRes = await client.functions.invoke<T | string>('manage-teacher-accounts', {
        body,
        headers: {
          Authorization: `Bearer ${accessToken}`,
        },
      });
    }
  }

  if (invokeRes.error) {
    const { message, status, isMissing, isOutdated } = await extractEdgeErrorDetails(
      invokeRes.error,
    );
    const richErr = new Error(message) as EdgeTeacherAccountError;
    richErr.isEdgeFunctionMissing = isMissing;
    richErr.isEdgeFunctionOutdated = isOutdated;
    richErr.status = status;
    throw richErr;
  }

  let parsed: unknown = invokeRes.data;
  if (typeof parsed === 'string') {
    const rawStr = parsed;
    try {
      parsed = JSON.parse(rawStr);
    } catch {
      throw new Error(
        `manage-teacher-accounts returned an unexpected non-JSON response: ${rawStr.slice(0, 160)}`,
      );
    }
  }

  if (!parsed || typeof parsed !== 'object') {
    throw new Error('Unexpected empty response from manage-teacher-accounts Edge Function.');
  }

  const typed = parsed as T;
  if (typeof typed.error === 'string' && typed.error.trim()) {
    const errText = typed.error.trim();
    const richErr = new Error(errText) as EdgeTeacherAccountError;
    if (errText.toLowerCase().includes('unsupported action')) {
      richErr.isEdgeFunctionOutdated = true;
    }
    throw richErr;
  }

  if (typed.success !== true) {
    throw new Error(
      'manage-teacher-accounts did not confirm operation success. No changes were verified.',
    );
  }

  return typed;
}

function findProfileForUserId(
  profiles: ErpRow[],
  userId: string,
): ErpRow | undefined {
  return profiles.find(
    (p) => String(p.id ?? '').trim() === userId || String(p.user_id ?? '').trim() === userId,
  );
}

export async function createTeacherLoginAccount(params: {
  teacherId: string | number;
  temporaryPassword: string;
}): Promise<CreateTeacherLoginResponse> {
  const res = await invokeManageTeacherEdge<CreateTeacherLoginResponse>({
    action: 'create',
    teacherId: params.teacherId,
    temporaryPassword: params.temporaryPassword,
  });

  const createdUserId = String(res.userId ?? '').trim();
  if (!createdUserId || !UUID_REGEX.test(createdUserId)) {
    throw new Error(
      'Account creation failed: Edge Function did not return a valid Supabase Auth user UUID.',
    );
  }

  if (
    res.authUserVerified !== true ||
    res.profileVerified !== true ||
    res.teacherLinked !== true
  ) {
    throw new Error(
      'Account creation could not be verified across Auth, public.profiles, and public.teachers. Deploy the latest manage-teacher-accounts Edge Function and try again.',
    );
  }

  // 1. Verify live public.teachers.user_id persistence
  const client = requireSupabase();
  const { data: teacherRow, error: teacherVerifyErr } = await client
    .from('teachers')
    .select('id, user_id')
    .eq('id', params.teacherId)
    .single();

  if (teacherVerifyErr) {
    throw new Error(
      `Unable to verify public.teachers.user_id after account creation: ${teacherVerifyErr.message}`,
    );
  }

  const savedUserId = String(teacherRow?.user_id ?? '').trim();
  if (!savedUserId || savedUserId !== createdUserId) {
    throw new Error(
      'Verification failed: public.teachers.user_id is still NULL or does not match the Auth user ID.',
    );
  }

  // 2. Verify live public.profiles record (role = 'teacher', active)
  const { data: profileRows, error: profileVerifyErr } = await client
    .from('profiles')
    .select('*')
    .eq('id', createdUserId);

  if (profileVerifyErr) {
    throw new Error(
      `Unable to verify public.profiles after account creation: ${profileVerifyErr.message}`,
    );
  }

  const profileRow = findProfileForUserId(profileRows ?? [], createdUserId);
  if (!profileRow) {
    throw new Error(
      `Verification failed: no public.profiles row exists for Auth user ID ${createdUserId}.`,
    );
  }
  if (String(profileRow.role ?? '').trim().toLowerCase() !== 'teacher') {
    throw new Error(
      `Verification failed: public.profiles.role is "${String(profileRow.role ?? '')}" instead of "teacher".`,
    );
  }
  if (profileRow.is_active === false || profileRow.active === false) {
    throw new Error(
      'Verification failed: public.profiles.is_active is false for newly created teacher account.',
    );
  }

  // 3. Verify live Auth user via list_status
  const authCaps = await fetchTeacherEdgeCapabilities();
  if (!authCaps.statusByUserId[createdUserId]) {
    throw new Error(
      `Verification failed: Auth user ID ${createdUserId} was not found in Supabase Auth (auth.users).`,
    );
  }

  return res;
}

export async function bulkProvisionTeacherAccounts(params?: {
  teacherIds?: Array<string | number>;
  temporaryPassword?: string;
}): Promise<BulkTeacherAccountsResponse> {
  const res = await invokeManageTeacherEdge<BulkTeacherAccountsResponse>({
    action: 'bulk_create',
    ...(params?.teacherIds && params.teacherIds.length > 0
      ? { teacherIds: params.teacherIds }
      : {}),
    ...(params?.temporaryPassword?.trim()
      ? { temporaryPassword: params.temporaryPassword }
      : {}),
  });

  if (!res.summary || !Array.isArray(res.results)) {
    throw new Error(
      'Bulk provisioning returned an invalid payload from manage-teacher-accounts.',
    );
  }

  // Verify live public.teachers.user_id, public.profiles, AND auth.users for every non-failed row
  const client = requireSupabase();
  const [teachersRes, profilesRes, authCaps] = await Promise.all([
    client.from('teachers').select('id, user_id'),
    client.from('profiles').select('*'),
    fetchTeacherEdgeCapabilities(),
  ]);

  if (teachersRes.error) {
    throw new Error(
      `Unable to verify public.teachers after bulk provisioning: ${teachersRes.error.message}`,
    );
  }
  if (profilesRes.error) {
    throw new Error(
      `Unable to verify public.profiles after bulk provisioning: ${profilesRes.error.message}`,
    );
  }

  const liveUserIdByTeacherId = new Map<string, string>();
  for (const row of teachersRes.data ?? []) {
    liveUserIdByTeacherId.set(
      String(row.id),
      String(row.user_id ?? '').trim(),
    );
  }

  const liveProfiles = profilesRes.data ?? [];

  let createdCount = 0;
  let linkedExistingCount = 0;
  let alreadyLinkedVerifiedCount = 0;
  let failedCount = 0;

  const verifiedResults: BulkTeacherAccountItem[] = res.results.map((item) => {
    if (item.status === 'failed') {
      failedCount += 1;
      return item;
    }

    const expectedUid = String(item.userId ?? '').trim();
    const persistedUid = liveUserIdByTeacherId.get(String(item.teacherId)) ?? '';
    if (!expectedUid || !UUID_REGEX.test(expectedUid) || persistedUid !== expectedUid) {
      failedCount += 1;
      return {
        ...item,
        status: 'failed',
        temporaryPassword: null,
        message: `Verification failed: public.teachers.user_id (${persistedUid || 'NULL'}) does not match expected Auth UUID (${expectedUid || 'none'}).`,
      };
    }

    const liveAuthMeta = authCaps.statusByUserId[expectedUid];
    if (!liveAuthMeta) {
      failedCount += 1;
      return {
        ...item,
        status: 'failed',
        temporaryPassword: null,
        message: `Verification failed: Auth user ${expectedUid} was not found in live auth.users.`,
      };
    }

    const liveProfile = findProfileForUserId(liveProfiles, expectedUid);
    if (!liveProfile) {
      failedCount += 1;
      return {
        ...item,
        status: 'failed',
        temporaryPassword: null,
        message: `Verification failed: No public.profiles record exists for Auth UUID ${expectedUid}.`,
      };
    }

    const profileRole = String(liveProfile.role ?? '').trim().toLowerCase();
    if (profileRole !== 'teacher') {
      failedCount += 1;
      return {
        ...item,
        status: 'failed',
        temporaryPassword: null,
        message: `Verification failed: public.profiles.role is "${profileRole || 'empty'}" instead of "teacher".`,
      };
    }

    if (
      (item.status === 'created' || item.status === 'linked_existing') &&
      (liveProfile.is_active === false || liveProfile.active === false)
    ) {
      failedCount += 1;
      return {
        ...item,
        status: 'failed',
        temporaryPassword: null,
        message:
          'Verification failed: public.profiles.is_active is false for newly provisioned teacher account.',
      };
    }

    if (item.status === 'created') createdCount += 1;
    else if (item.status === 'linked_existing') linkedExistingCount += 1;
    else alreadyLinkedVerifiedCount += 1;

    return item;
  });

  const succeededTotal =
    createdCount + linkedExistingCount + alreadyLinkedVerifiedCount;

  return {
    success: failedCount === 0 && succeededTotal > 0,
    version: res.version,
    summary: {
      totalExistingTeachers: res.summary.totalExistingTeachers,
      processedCount: verifiedResults.length,
      createdCount,
      linkedExistingCount,
      alreadyLinkedVerifiedCount,
      failedCount,
    },
    results: verifiedResults,
  };
}

export async function resetTeacherLoginPassword(params: {
  teacherId: string | number;
  temporaryPassword: string;
}): Promise<ResetTeacherPasswordResponse> {
  return invokeManageTeacherEdge<ResetTeacherPasswordResponse>({
    action: 'reset_password',
    teacherId: params.teacherId,
    temporaryPassword: params.temporaryPassword,
  });
}

export async function setTeacherAccountActiveStatus(params: {
  teacherId: string | number;
  isActive: boolean;
}): Promise<SetTeacherStatusResponse> {
  return invokeManageTeacherEdge<SetTeacherStatusResponse>({
    action: 'set_status',
    teacherId: params.teacherId,
    isActive: params.isActive,
  });
}

export async function authenticateTeacherByLoginId(params: {
  loginId: string;
  password: string;
}): Promise<{ mustChangePassword: boolean; loginId: string; fullName: string }> {
  const client = requireSupabase();
  const cleanLoginId = params.loginId.trim();
  if (!cleanLoginId || !params.password) {
    throw new Error('Enter both your Teacher Login ID and password.');
  }

  const { data, error } = await client.functions.invoke<TeacherLoginEdgeResponse | string>(
    'manage-teacher-accounts',
    {
      body: {
        action: 'teacher_login',
        loginId: cleanLoginId,
        password: params.password,
      },
    },
  );

  if (error) {
    const details = await extractEdgeErrorDetails(error);
    const richErr = new Error(details.message) as EdgeTeacherAccountError;
    richErr.isEdgeFunctionMissing = details.isMissing;
    richErr.isEdgeFunctionOutdated = details.isOutdated;
    richErr.status = details.status;
    throw richErr;
  }

  let parsed: unknown = data;
  if (typeof parsed === 'string') {
    const rawStr = parsed;
    try {
      parsed = JSON.parse(rawStr);
    } catch {
      throw new Error('Teacher authentication returned an unexpected response.');
    }
  }

  if (!parsed || typeof parsed !== 'object') {
    throw new Error('Empty response from teacher authentication service.');
  }

  const typed = parsed as TeacherLoginEdgeResponse;
  if (typeof typed.error === 'string' && typed.error.trim()) {
    const errText = typed.error.trim();
    const richErr = new Error(errText) as EdgeTeacherAccountError;
    if (errText.toLowerCase().includes('unsupported action')) {
      richErr.isEdgeFunctionOutdated = true;
    }
    throw richErr;
  }

  if (
    typed.success !== true ||
    typeof typed.access_token !== 'string' ||
    !typed.access_token ||
    typeof typed.refresh_token !== 'string' ||
    !typed.refresh_token
  ) {
    throw new Error('Teacher authentication did not return a verified Supabase session.');
  }

  const { error: sessionErr } = await client.auth.setSession({
    access_token: typed.access_token,
    refresh_token: typed.refresh_token,
  });

  if (sessionErr) {
    throw new Error(sessionErr.message || 'Unable to activate authenticated teacher session.');
  }

  return {
    mustChangePassword: typed.mustChangePassword === true,
    loginId: typed.loginId ?? cleanLoginId,
    fullName: typed.fullName ?? '',
  };
}

export async function fetchTeacherEdgeCapabilities(): Promise<TeacherEdgeCapabilities> {
  const res = await invokeManageTeacherEdge<ListTeacherAuthStatusResponse>({
    action: 'list_status',
  });
  const version = typeof res.version === 'string' ? res.version : null;
  const supportedActions = Array.isArray(res.supportedActions)
    ? res.supportedActions.map((a) => String(a))
    : [];
  const supportsBulkCreate = supportedActions.includes('bulk_create');
  const supportsTeacherLogin = supportedActions.includes('teacher_login');
  const isLatestVersion =
    version === EXPECTED_TEACHER_EDGE_VERSION &&
    supportsBulkCreate &&
    supportsTeacherLogin;

  return {
    statusByUserId: res.statusByUserId ?? {},
    version,
    supportedActions,
    supportsBulkCreate,
    supportsTeacherLogin,
    isLatestVersion,
  };
}

export async function fetchTeacherAuthStatusMap(): Promise<
  Record<string, TeacherAuthMetaStatus>
> {
  const caps = await fetchTeacherEdgeCapabilities();
  return caps.statusByUserId;
}
