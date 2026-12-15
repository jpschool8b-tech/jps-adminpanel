import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  Check,
  Copy,
  Download,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  Power,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  UserCheck,
  UserPlus,
  Users,
  UserX,
  XCircle,
} from 'lucide-react';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';
import { DataTable, type ColumnDef } from '../components/ui/DataTable';
import { ErrorBanner } from '../components/ui/ErrorBanner';
import { Modal } from '../components/ui/Modal';
import { PageHeader } from '../components/ui/PageHeader';
import { StatusText } from '../components/ui/StatusText';
import { useAuth } from '../context/AuthContext';
import { downloadCsv } from '../lib/csv';
import { getDisplayName } from '../lib/erpHelpers';
import { formatSupabaseError, requireSupabase } from '../lib/supabase';
import {
  analyzeTeacherAccounts,
  bulkProvisionTeacherAccounts,
  createTeacherLoginAccount,
  EXPECTED_TEACHER_EDGE_VERSION,
  fetchTeacherEdgeCapabilities,
  generateTemporaryPassword,
  getTeacherLoginIdForRow,
  resetTeacherLoginPassword,
  resolveTeacherAccountStatus,
  setTeacherAccountActiveStatus,
  type BulkTeacherAccountItem,
  type BulkTeacherAccountsResponse,
  type EdgeTeacherAccountError,
  type TeacherAccountStatus,
  type TeacherAuthMetaStatus,
} from '../lib/teacherAccountUtils';
import { getTeacherCode } from '../lib/teacherUtils';
import type { AppRoute, ErpRow } from '../types/erp';

interface TeacherAccountsViewProps {
  onNavigate?: (route: AppRoute) => void;
}

interface OneTimeCredentialCard {
  teacherId: string;
  fullName: string;
  teacherCode: string;
  loginId: string;
  authEmail: string;
  temporaryPassword: string;
  kind: 'created' | 'reset';
}

export function TeacherAccountsView({ onNavigate }: TeacherAccountsViewProps) {
  const { profile, isAuthorizedAdmin } = useAuth();

  const [teachers, setTeachers] = useState<ErpRow[]>([]);
  const [profiles, setProfiles] = useState<ErpRow[]>([]);
  const [authStatusByUserId, setAuthStatusByUserId] = useState<
    Record<string, TeacherAuthMetaStatus>
  >({});

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionNotice, setActionNotice] = useState<string | null>(null);
  const [edgeFunctionMissing, setEdgeFunctionMissing] = useState(false);
  const [edgeFunctionOutdated, setEdgeFunctionOutdated] = useState(false);
  const [deployedEdgeVersion, setDeployedEdgeVersion] = useState<string | null>(null);

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | TeacherAccountStatus>('all');

  // Create Teacher Login Modal
  const [createTarget, setCreateTarget] = useState<ErpRow | null>(null);
  const [tempPassword, setTempPassword] = useState('');
  const [confirmTempPassword, setConfirmTempPassword] = useState('');
  const [showCreatePassword, setShowCreatePassword] = useState(true);
  const [creating, setCreating] = useState(false);

  // Reset Password Modal
  const [resetTarget, setResetTarget] = useState<ErpRow | null>(null);
  const [resetPasswordVal, setResetPasswordVal] = useState('');
  const [confirmResetPasswordVal, setConfirmResetPasswordVal] = useState('');
  const [showResetPassword, setShowResetPassword] = useState(true);
  const [resetting, setResetting] = useState(false);

  // Deactivate / Activate Confirmation
  const [toggleTarget, setToggleTarget] = useState<{
    teacher: ErpRow;
    nextActive: boolean;
  } | null>(null);
  const [toggling, setToggling] = useState(false);

  // In-memory one-time credential card (never persisted to DB or localStorage)
  const [issuedCredential, setIssuedCredential] = useState<OneTimeCredentialCard | null>(null);
  const [showIssuedPassword, setShowIssuedPassword] = useState(true);
  const [copiedIssued, setCopiedIssued] = useState(false);

  // Bulk Provision & Verify Existing Teachers state
  const [bulkModalOpen, setBulkModalOpen] = useState(false);
  const [bulkPasswordMode, setBulkPasswordMode] = useState<'auto' | 'shared'>('auto');
  const [bulkSharedPassword, setBulkSharedPassword] = useState('');
  const [showBulkSharedPassword, setShowBulkSharedPassword] = useState(true);
  const [bulkRunning, setBulkRunning] = useState(false);
  const [bulkReport, setBulkReport] = useState<BulkTeacherAccountsResponse | null>(null);
  const [showBulkReportPasswords, setShowBulkReportPasswords] = useState(true);
  const [copiedBulkTeacherId, setCopiedBulkTeacherId] = useState<string | null>(null);

  const isAdmin =
    isAuthorizedAdmin && String(profile?.role ?? '').toLowerCase().trim() === 'admin';

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const client = requireSupabase();
      const [tRes, pRes] = await Promise.all([
        client.from('teachers').select('*'),
        client.from('profiles').select('*'),
      ]);
      if (tRes.error) throw tRes.error;
      setTeachers(tRes.data ?? []);
      setProfiles(pRes.error ? [] : (pRes.data ?? []));

      // Fetch live Auth metadata & Edge Function version/action capabilities
      try {
        const caps = await fetchTeacherEdgeCapabilities();
        setAuthStatusByUserId(caps.statusByUserId);
        setEdgeFunctionMissing(false);
        setEdgeFunctionOutdated(!caps.isLatestVersion);
        setDeployedEdgeVersion(caps.version);
      } catch (edgeErr) {
        const richErr = edgeErr as EdgeTeacherAccountError;
        if (richErr.isEdgeFunctionMissing) {
          setEdgeFunctionMissing(true);
        }
        if (richErr.isEdgeFunctionOutdated) {
          setEdgeFunctionOutdated(true);
        }
        setAuthStatusByUserId({});
      }
    } catch (err) {
      setError(formatSupabaseError(err, 'load teacher records'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const profileByUserId = useMemo(() => {
    const map = new Map<string, ErpRow>();
    for (const p of profiles) {
      if (p.id) map.set(String(p.id), p);
      if (p.user_id) map.set(String(p.user_id), p);
    }
    return map;
  }, [profiles]);

  const summary = useMemo(
    () => analyzeTeacherAccounts(teachers, profileByUserId, authStatusByUserId),
    [teachers, profileByUserId, authStatusByUserId],
  );

  const sortedAndFiltered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return [...teachers]
      .sort((a, b) => {
        const codeA = getTeacherCode(a);
        const codeB = getTeacherCode(b);
        if (codeA && codeB) return codeA.localeCompare(codeB, undefined, { numeric: true });
        if (codeA) return -1;
        if (codeB) return 1;
        return getDisplayName(a).localeCompare(getDisplayName(b));
      })
      .filter((t) => {
        const status = resolveTeacherAccountStatus(t, profileByUserId, authStatusByUserId);
        if (statusFilter !== 'all' && status !== statusFilter) return false;
        if (!q) return true;
        const code = getTeacherCode(t);
        const loginId = getTeacherLoginIdForRow(t);
        const hay = [getDisplayName(t), code, loginId, t.email, t.phone, status]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        return hay.includes(q);
      });
  }, [teachers, profileByUserId, authStatusByUserId, statusFilter, search]);

  const openCreateModal = (teacher: ErpRow) => {
    setActionError(null);
    setCreateTarget(teacher);
    setTempPassword('');
    setConfirmTempPassword('');
    setShowCreatePassword(true);
  };

  const openResetModal = (teacher: ErpRow) => {
    setActionError(null);
    setResetTarget(teacher);
    setResetPasswordVal('');
    setConfirmResetPasswordVal('');
    setShowResetPassword(true);
  };

  const handleCreateSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!createTarget) return;
    if (!isAdmin) {
      setActionError('Only authenticated School Admin users may create teacher accounts.');
      return;
    }

    setActionError(null);
    if (String(createTarget.user_id ?? '').trim()) {
      setActionError('This teacher already has a linked login account.');
      return;
    }

    const trimmedPwd = tempPassword.trim();
    if (trimmedPwd.length < 8) {
      setActionError('Temporary password must be at least 8 characters long.');
      return;
    }
    if (tempPassword !== confirmTempPassword) {
      setActionError('Temporary password and confirmation password do not match.');
      return;
    }

    setCreating(true);
    setActionNotice(null);
    setEdgeFunctionMissing(false);
    try {
      const res = await createTeacherLoginAccount({
        teacherId: createTarget.id,
        temporaryPassword: tempPassword,
      });

      setCreateTarget(null);
      setIssuedCredential({
        teacherId: res.teacherId,
        fullName: res.fullName,
        teacherCode: res.teacherCode,
        loginId: res.loginId,
        authEmail: res.authEmail,
        temporaryPassword: tempPassword,
        kind: 'created',
      });
      setShowIssuedPassword(true);
      setCopiedIssued(false);
      setActionNotice(
        `Verified Supabase Auth user (${res.userId.slice(0, 8)}…) created for ${res.fullName} (Login ID: ${res.loginId}), linked to teachers.user_id and public.profiles (role = teacher, is_active = true).`,
      );
      await loadData();
    } catch (err) {
      const richErr = err as EdgeTeacherAccountError;
      if (richErr.isEdgeFunctionMissing) {
        setEdgeFunctionMissing(true);
      }
      if (richErr.isEdgeFunctionOutdated) {
        setEdgeFunctionOutdated(true);
      }
      setActionError(richErr.message || 'Failed to create teacher login account.');
    } finally {
      setCreating(false);
    }
  };

  const handleResetSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!resetTarget) return;
    if (!isAdmin) {
      setActionError('Only authenticated School Admin users may reset teacher passwords.');
      return;
    }

    setActionError(null);
    const trimmedPwd = resetPasswordVal.trim();
    if (trimmedPwd.length < 8) {
      setActionError('New temporary password must be at least 8 characters long.');
      return;
    }
    if (resetPasswordVal !== confirmResetPasswordVal) {
      setActionError('New temporary password and confirmation do not match.');
      return;
    }

    setResetting(true);
    setActionNotice(null);
    setEdgeFunctionMissing(false);
    try {
      const res = await resetTeacherLoginPassword({
        teacherId: resetTarget.id,
        temporaryPassword: resetPasswordVal,
      });

      setResetTarget(null);
      setIssuedCredential({
        teacherId: res.teacherId,
        fullName: res.fullName,
        teacherCode: res.teacherCode,
        loginId: res.loginId,
        authEmail: res.authEmail,
        temporaryPassword: resetPasswordVal,
        kind: 'reset',
      });
      setShowIssuedPassword(true);
      setCopiedIssued(false);
      setActionNotice(
        `Temporary password reset for ${res.fullName} (${res.loginId}). Teacher must set a new password on next login.`,
      );
      await loadData();
    } catch (err) {
      const richErr = err as EdgeTeacherAccountError;
      if (richErr.isEdgeFunctionMissing) {
        setEdgeFunctionMissing(true);
      }
      if (richErr.isEdgeFunctionOutdated) {
        setEdgeFunctionOutdated(true);
      }
      setActionError(richErr.message || 'Failed to reset teacher password.');
    } finally {
      setResetting(false);
    }
  };

  const handleConfirmToggleStatus = async () => {
    if (!toggleTarget) return;
    if (!isAdmin) {
      setActionError('Only authenticated School Admin users may change teacher account status.');
      setToggleTarget(null);
      return;
    }

    setToggling(true);
    setActionError(null);
    setEdgeFunctionMissing(false);
    try {
      const res = await setTeacherAccountActiveStatus({
        teacherId: toggleTarget.teacher.id,
        isActive: toggleTarget.nextActive,
      });

      setToggleTarget(null);
      setActionNotice(
        res.isActive
          ? `Teacher account for ${res.fullName} has been reactivated.`
          : `Teacher account for ${res.fullName} has been deactivated. Teacher profile and class assignments remain preserved.`,
      );
      await loadData();
    } catch (err) {
      const richErr = err as EdgeTeacherAccountError;
      if (richErr.isEdgeFunctionMissing) {
        setEdgeFunctionMissing(true);
      }
      if (richErr.isEdgeFunctionOutdated) {
        setEdgeFunctionOutdated(true);
      }
      setActionError(richErr.message || 'Failed to update teacher account status.');
      setToggleTarget(null);
    } finally {
      setToggling(false);
    }
  };

  const handleCopyIssued = async () => {
    if (!issuedCredential) return;
    const text = `Teacher: ${issuedCredential.fullName}\nTeacher Code: ${issuedCredential.teacherCode}\nLogin ID: ${issuedCredential.loginId}\nAuth Email: ${issuedCredential.authEmail}\nTemporary Password: ${issuedCredential.temporaryPassword}\nNote: Password change required on first login.`;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedIssued(true);
      window.setTimeout(() => setCopiedIssued(false), 2000);
    } catch {
      setActionError('Clipboard access was blocked by the browser.');
    }
  };

  const openBulkModal = () => {
    setActionError(null);
    setBulkPasswordMode('auto');
    setBulkSharedPassword('');
    setBulkModalOpen(true);
  };

  const handleBulkSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!isAdmin) {
      setActionError('Only authenticated School Admin users may bulk-provision teacher accounts.');
      return;
    }

    setActionError(null);
    if (bulkPasswordMode === 'shared' && bulkSharedPassword.trim().length < 8) {
      setActionError('Shared temporary password must be at least 8 characters long.');
      return;
    }

    setBulkRunning(true);
    setActionNotice(null);
    setEdgeFunctionMissing(false);
    setEdgeFunctionOutdated(false);
    try {
      const report = await bulkProvisionTeacherAccounts({
        ...(bulkPasswordMode === 'shared'
          ? { temporaryPassword: bulkSharedPassword }
          : {}),
      });

      setBulkModalOpen(false);
      setBulkReport(report);
      setShowBulkReportPasswords(true);

      const { summary: s } = report;
      const verifiedSucceeded =
        s.createdCount + s.linkedExistingCount + s.alreadyLinkedVerifiedCount;

      if (s.failedCount > 0) {
        setActionNotice(null);
        setActionError(
          `Provisioning failed for ${s.failedCount} of ${s.processedCount} teacher(s) (${verifiedSucceeded} verified). Review the exact per-teacher errors below.`,
        );
      } else if (verifiedSucceeded === 0) {
        setActionNotice(null);
        setActionError('No teacher accounts were verified or provisioned.');
      } else {
        setActionError(null);
        setActionNotice(
          `Verified all ${verifiedSucceeded} existing teacher account(s) across auth.users, public.profiles (role = teacher), and public.teachers.user_id: ${s.createdCount} created, ${s.linkedExistingCount} linked existing, ${s.alreadyLinkedVerifiedCount} already linked & verified.`,
        );
      }
      await loadData();
    } catch (err) {
      const richErr = err as EdgeTeacherAccountError;
      if (richErr.isEdgeFunctionMissing) {
        setEdgeFunctionMissing(true);
      }
      if (richErr.isEdgeFunctionOutdated) {
        setEdgeFunctionOutdated(true);
      }
      setActionNotice(null);
      setActionError(richErr.message || 'Failed to provision teacher accounts.');
    } finally {
      setBulkRunning(false);
    }
  };

  const handleRetryBulkFailed = async () => {
    if (!isAdmin || !bulkReport) return;
    const failedIds = bulkReport.results
      .filter((r) => r.status === 'failed')
      .map((r) => r.teacherId);
    if (failedIds.length === 0) return;

    setBulkRunning(true);
    setActionError(null);
    setActionNotice(null);
    setEdgeFunctionMissing(false);
    setEdgeFunctionOutdated(false);
    try {
      const retryRes = await bulkProvisionTeacherAccounts({
        teacherIds: failedIds,
        ...(bulkPasswordMode === 'shared' && bulkSharedPassword.trim().length >= 8
          ? { temporaryPassword: bulkSharedPassword }
          : {}),
      });

      const updatedByTeacherId = new Map<string, BulkTeacherAccountItem>();
      for (const item of retryRes.results) {
        updatedByTeacherId.set(item.teacherId, item);
      }

      const mergedResults = bulkReport.results.map(
        (prev) => updatedByTeacherId.get(prev.teacherId) ?? prev,
      );

      let createdCount = 0;
      let linkedExistingCount = 0;
      let alreadyLinkedVerifiedCount = 0;
      let failedCount = 0;
      for (const r of mergedResults) {
        if (r.status === 'created') createdCount += 1;
        else if (r.status === 'linked_existing') linkedExistingCount += 1;
        else if (r.status === 'already_linked') alreadyLinkedVerifiedCount += 1;
        else failedCount += 1;
      }

      const verifiedTotal =
        createdCount + linkedExistingCount + alreadyLinkedVerifiedCount;

      setBulkReport({
        success: failedCount === 0 && verifiedTotal > 0,
        version: retryRes.version ?? bulkReport.version,
        summary: {
          totalExistingTeachers: bulkReport.summary.totalExistingTeachers,
          processedCount: mergedResults.length,
          createdCount,
          linkedExistingCount,
          alreadyLinkedVerifiedCount,
          failedCount,
        },
        results: mergedResults,
      });

      if (failedCount > 0) {
        setActionNotice(null);
        setActionError(
          `Retry finished with ${failedCount} teacher(s) still failing. Inspect the exact per-teacher error column below.`,
        );
      } else {
        setActionError(null);
        setActionNotice(
          `All ${verifiedTotal} teacher accounts are now verified across auth.users, public.profiles, and public.teachers.user_id.`,
        );
      }
      await loadData();
    } catch (err) {
      const richErr = err as EdgeTeacherAccountError;
      if (richErr.isEdgeFunctionMissing) {
        setEdgeFunctionMissing(true);
      }
      if (richErr.isEdgeFunctionOutdated) {
        setEdgeFunctionOutdated(true);
      }
      setActionNotice(null);
      setActionError(richErr.message || 'Retry failed.');
    } finally {
      setBulkRunning(false);
    }
  };

  const handleCopyBulkCredential = async (item: BulkTeacherAccountItem) => {
    if (!item.temporaryPassword || !item.authEmail) return;
    const text = `Teacher: ${item.fullName}\nTeacher Code: ${item.teacherCode}\nLogin ID: ${item.loginId}\nAuth Email: ${item.authEmail}\nTemporary Password: ${item.temporaryPassword}\nNote: Password change required on first login.`;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedBulkTeacherId(item.teacherId);
      window.setTimeout(() => {
        setCopiedBulkTeacherId((cur) => (cur === item.teacherId ? null : cur));
      }, 2000);
    } catch {
      setActionError('Clipboard access was blocked by the browser.');
    }
  };

  const handleExportBulkCredentialsCsv = () => {
    if (!bulkReport) return;
    const rowsWithCredentials = bulkReport.results.filter(
      (r) => r.status !== 'failed',
    );
    if (rowsWithCredentials.length === 0) return;

    downloadCsv(
      `teacher-accounts-status-${new Date().toISOString().slice(0, 10)}.csv`,
      [
        'Teacher Name',
        'Teacher Code',
        'Login ID',
        'Auth Email',
        'Auth User ID',
        'Temporary Password',
        'Status',
        'Details',
      ],
      rowsWithCredentials.map((r) => [
        r.fullName,
        r.teacherCode,
        r.loginId,
        r.authEmail ?? '',
        r.userId ?? '',
        r.temporaryPassword ?? '(Already Set)',
        r.status,
        r.message,
      ]),
    );
  };

  if (!isAdmin) {
    return (
      <div className="rounded-xl border border-red-200 dark:border-red-900/70 bg-red-50 dark:bg-red-950/45 p-6 text-sm text-red-900 dark:text-red-200">
        Access restricted: only authenticated School Admin users with the{' '}
        <code className="font-mono">admin</code> role may manage teacher login accounts.
      </div>
    );
  }

  const columns: ColumnDef<ErpRow>[] = [
    {
      key: 'name',
      header: 'Teacher Name',
      sortable: true,
      sortValue: (t) => getDisplayName(t),
      render: (t) => (
        <div>
          <p className="font-medium text-erp-ink">{getDisplayName(t)}</p>
          <p className="text-xs text-erp-muted">
            {t.email || t.phone || 'No contact info'}
          </p>
        </div>
      ),
    },
    {
      key: 'teacher_code',
      header: 'Teacher Code',
      sortable: true,
      sortValue: (t) => getTeacherCode(t),
      render: (t) => {
        const code = getTeacherCode(t);
        if (!code) {
          return (
            <span className="inline-flex items-center gap-1 rounded bg-amber-50 dark:bg-amber-950/45 px-2 py-0.5 text-xs font-medium text-amber-800 dark:text-amber-200">
              <AlertTriangle className="h-3 w-3" />
              Missing Code
            </span>
          );
        }
        return (
          <span className="rounded bg-erp-surface-2 px-2 py-0.5 font-mono text-xs font-semibold text-erp-accent-text tabular-nums">
            {code}
          </span>
        );
      },
    },
    {
      key: 'login_id',
      header: 'Login ID',
      sortable: true,
      sortValue: (t) => getTeacherLoginIdForRow(t),
      render: (t) => {
        const loginId = getTeacherLoginIdForRow(t);
        if (!loginId) {
          return <span className="text-xs text-erp-muted">Requires Name &amp; Code</span>;
        }
        return (
          <span className="rounded border border-erp-border bg-erp-surface-2 px-2.5 py-0.5 font-mono text-xs font-semibold text-erp-ink">
            {loginId}
          </span>
        );
      },
    },
    {
      key: 'creation_status',
      header: 'Account Creation Status',
      sortable: true,
      sortValue: (t) => (String(t.user_id ?? '').trim() ? 'Created' : 'Not Created'),
      render: (t) => {
        const userId = String(t.user_id ?? '').trim();
        if (!userId) {
          return (
            <span className="inline-flex items-center gap-1.5 text-xs text-erp-muted">
              <span className="h-1.5 w-1.5 rounded-full bg-erp-border" />
              Not Created
            </span>
          );
        }

        const authMeta = authStatusByUserId[userId];
        return (
          <div className="space-y-0.5">
            <div className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-800 dark:text-emerald-200">
              <ShieldCheck className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
              <span>Account Created</span>
            </div>
            {authMeta?.mustChangePassword ? (
              <p className="text-[11px] font-medium text-amber-700 dark:text-amber-300">
                1st login password change pending
              </p>
            ) : authMeta?.lastSignInAt ? (
              <p className="text-[11px] text-erp-muted">Password verified</p>
            ) : (
              <p className="font-mono text-[10px] text-erp-muted">
                UUID: {userId.slice(0, 8)}…
              </p>
            )}
          </div>
        );
      },
    },
    {
      key: 'account_status',
      header: 'Account Status',
      sortable: true,
      sortValue: (t) => resolveTeacherAccountStatus(t, profileByUserId, authStatusByUserId),
      render: (t) => {
        const status = resolveTeacherAccountStatus(t, profileByUserId, authStatusByUserId);
        const tone =
          status === 'Active' ? 'success' : status === 'Inactive' ? 'danger' : 'neutral';
        return <StatusText label={status} tone={tone} />;
      },
    },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (t) => {
        const status = resolveTeacherAccountStatus(t, profileByUserId, authStatusByUserId);
        const loginId = getTeacherLoginIdForRow(t);

        if (status === 'Not Created') {
          return (
            <button
              type="button"
              onClick={() => openCreateModal(t)}
              disabled={!loginId}
              title={
                loginId
                  ? `Create Supabase Auth login (${loginId})`
                  : 'Teacher requires Full Name and Teacher Code before creating login'
              }
              className="inline-flex items-center gap-1.5 rounded-lg bg-erp-accent px-3 py-1.5 text-xs font-medium text-erp-accent-fg hover:bg-erp-accent-hover disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap"
            >
              <UserPlus className="h-3.5 w-3.5" />
              <span>Create Teacher Login</span>
            </button>
          );
        }

        const isCurrentlyActive = status === 'Active';

        return (
          <div className="inline-flex items-center justify-end gap-1.5">
            <button
              type="button"
              onClick={() => openResetModal(t)}
              className="inline-flex items-center gap-1 rounded-lg border border-erp-border bg-erp-surface px-2.5 py-1.5 text-xs font-medium text-erp-ink-2 hover:bg-erp-surface-hover hover:text-erp-accent-text whitespace-nowrap"
              title="Reset temporary password"
            >
              <KeyRound className="h-3.5 w-3.5 text-erp-muted" />
              <span>Reset Password</span>
            </button>
            <button
              type="button"
              onClick={() =>
                setToggleTarget({ teacher: t, nextActive: !isCurrentlyActive })
              }
              className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-medium whitespace-nowrap ${
                isCurrentlyActive
                  ? 'border-red-200 dark:border-red-900/70 bg-erp-surface text-red-700 dark:text-red-300 hover:bg-red-50 dark:hover:bg-red-950/50'
                  : 'border-emerald-200 dark:border-emerald-800/70 bg-emerald-50 dark:bg-emerald-950/45 text-emerald-800 dark:text-emerald-200 hover:bg-emerald-100 dark:hover:bg-emerald-900/55'
              }`}
              title={
                isCurrentlyActive
                  ? 'Deactivate teacher account without deleting records'
                  : 'Reactivate teacher account'
              }
            >
              <Power className="h-3.5 w-3.5" />
              <span>{isCurrentlyActive ? 'Deactivate' : 'Activate'}</span>
            </button>
          </div>
        );
      },
    },
  ];

  return (
    <div>
      <PageHeader
        title="Teacher Account Management"
        subtitle="Create secure Supabase Auth logins, manage temporary passwords, and activate or deactivate teacher access without altering faculty records."
        actions={
          <>
            {onNavigate && (
              <button
                type="button"
                onClick={() => onNavigate('teachers')}
                className="inline-flex items-center gap-2 rounded-lg border border-erp-border bg-erp-surface px-3.5 py-2 text-sm font-medium text-erp-ink-2 hover:bg-erp-surface-hover whitespace-nowrap shrink-0"
              >
                <span>Teacher Directory</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => void loadData()}
              disabled={loading || bulkRunning}
              className="inline-flex items-center gap-2 rounded-lg border border-erp-border bg-erp-surface px-3.5 py-2 text-sm font-medium text-erp-ink-2 hover:bg-erp-surface-hover disabled:opacity-60 whitespace-nowrap shrink-0"
            >
              <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>
            <button
              type="button"
              onClick={openBulkModal}
              disabled={loading || bulkRunning || teachers.length === 0}
              className="inline-flex items-center gap-2 rounded-lg bg-erp-accent px-4 py-2 text-sm font-medium text-erp-accent-fg hover:bg-erp-accent-hover disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <Users className="h-4 w-4" />
              <span>
                {summary.notCreatedCount > 0
                  ? `Create & Link All Logins (${summary.notCreatedCount})`
                  : `Verify All Accounts (${summary.totalTeachers})`}
              </span>
            </button>
          </>
        }
      />

      {actionError && (
        <div className="mb-4">
          <ErrorBanner message={actionError} onDismiss={() => setActionError(null)} />
        </div>
      )}

      {edgeFunctionMissing && (
        <div className="mb-4 rounded-xl border border-amber-200 dark:border-amber-800/70 bg-amber-50 dark:bg-amber-950/45 p-4 text-sm text-amber-950 dark:text-amber-100">
          <div className="flex items-start gap-3">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-700 dark:text-amber-300" />
            <div>
              <p className="font-semibold">
                Supabase Edge Function <code className="font-mono">manage-teacher-accounts</code>{' '}
                Deployment Required
              </p>
              <p className="mt-1 leading-relaxed text-amber-900 dark:text-amber-100">
                Teacher Auth creation, password resets, and account deactivation run strictly
                server-side via{' '}
                <code className="font-mono">
                  supabase/functions/manage-teacher-accounts/index.ts
                </code>{' '}
                so service-role keys are never exposed in frontend code. Deploy this Edge Function
                with slug <code className="font-mono">manage-teacher-accounts</code> to enable live
                account operations.
              </p>
            </div>
          </div>
        </div>
      )}

      {!edgeFunctionMissing && edgeFunctionOutdated && (
        <div className="mb-4 rounded-xl border border-amber-300 dark:border-amber-700/70 bg-amber-50 dark:bg-amber-950/45 p-4 text-sm text-amber-950 dark:text-amber-100">
          <div className="flex items-start gap-3">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-700 dark:text-amber-300" />
            <div>
              <p className="font-semibold">
                Redeploy <code className="font-mono">manage-teacher-accounts</code> Edge Function
                (Detected {deployedEdgeVersion ? `version ${deployedEdgeVersion}` : 'older version'}
                ; expected <code className="font-mono">{EXPECTED_TEACHER_EDGE_VERSION}</code>)
              </p>
              <p className="mt-1 leading-relaxed text-amber-900 dark:text-amber-100">
                The currently deployed Supabase Edge Function does not match the latest{' '}
                <code className="font-mono">bulk_create</code>, schema-aware{' '}
                <code className="font-mono">public.profiles</code> upsert, and error-reporting build
                in <code className="font-mono">supabase/functions/manage-teacher-accounts/index.ts</code>.
                Deploy the updated Edge Function (<code className="font-mono">supabase functions deploy manage-teacher-accounts</code>) before running bulk provisioning.
              </p>
            </div>
          </div>
        </div>
      )}

      {actionNotice && (
        <div className="mb-4 rounded-xl border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50 dark:bg-emerald-950/45 px-4 py-3 text-sm text-emerald-900 dark:text-emerald-100">
          {actionNotice}
        </div>
      )}

      {/* One-Time Issued Credential Card (in-memory only, never stored in DB) */}
      {issuedCredential && (
        <div className="mb-5 rounded-xl border border-erp-accent/25 bg-erp-surface-2 p-4 shadow-xs">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <span className="rounded-md bg-erp-accent px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-erp-accent-fg">
                  {issuedCredential.kind === 'created'
                    ? 'New Login Created'
                    : 'Temporary Password Reset'}
                </span>
                <span className="text-sm font-semibold text-erp-ink">
                  {issuedCredential.fullName} ({issuedCredential.teacherCode})
                </span>
              </div>
              <p className="text-xs text-erp-ink-2">
                Share these one-time credentials securely with the teacher. They will be forced to
                set a personal password immediately after first login (no skip option).
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void handleCopyIssued()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-erp-border bg-erp-surface px-3 py-1.5 text-xs font-medium text-erp-ink-2 hover:bg-erp-surface-hover"
              >
                {copiedIssued ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                    <span className="text-emerald-700 dark:text-emerald-300">Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" />
                    <span>Copy Credentials</span>
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={() => setIssuedCredential(null)}
                className="rounded-lg border border-erp-border bg-erp-surface px-2.5 py-1.5 text-xs text-erp-muted hover:bg-erp-surface-hover"
              >
                Dismiss
              </button>
            </div>
          </div>

          <div className="mt-3 grid grid-cols-1 gap-3 rounded-lg border border-erp-border bg-erp-surface p-3 text-xs sm:grid-cols-3">
            <div>
              <span className="text-erp-muted">Login ID</span>
              <p className="mt-0.5 font-mono text-sm font-semibold text-erp-accent-text">
                {issuedCredential.loginId}
              </p>
            </div>
            <div>
              <span className="text-erp-muted">Auth Email</span>
              <p className="mt-0.5 truncate font-mono text-xs font-medium text-erp-ink-2">
                {issuedCredential.authEmail}
              </p>
            </div>
            <div>
              <span className="text-erp-muted">Temporary Password (Shown Once)</span>
              <div className="mt-0.5 flex items-center gap-2">
                <span className="rounded border border-amber-200 dark:border-amber-800/70 bg-amber-50 dark:bg-amber-950/45 px-2 py-0.5 font-mono text-xs font-semibold text-amber-950 dark:text-amber-100">
                  {showIssuedPassword ? issuedCredential.temporaryPassword : '••••••••••••'}
                </span>
                <button
                  type="button"
                  onClick={() => setShowIssuedPassword((v) => !v)}
                  className="rounded p-1 text-erp-muted hover:bg-erp-surface-hover hover:text-erp-ink"
                  aria-label={showIssuedPassword ? 'Hide password' : 'Show password'}
                >
                  {showIssuedPassword ? (
                    <EyeOff className="h-3.5 w-3.5" />
                  ) : (
                    <Eye className="h-3.5 w-3.5" />
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Bulk Provisioning Status Report (per-teacher success/failure breakdown) */}
      {bulkReport && (
        <div className="mb-6 rounded-xl border border-erp-border bg-erp-surface p-5 shadow-xs">
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-erp-border-subtle pb-4">
            <div>
              <h2 className="text-base font-semibold text-erp-ink">
                Teacher Account Provisioning &amp; Verification Status
              </h2>
              <p className="mt-0.5 text-xs text-erp-ink-2">
                Processed {bulkReport.summary.processedCount} existing teacher(s):{' '}
                <span className="font-semibold text-emerald-700 dark:text-emerald-300">
                  {bulkReport.summary.createdCount} created
                </span>
                ,{' '}
                <span className="font-semibold text-sky-700 dark:text-sky-300">
                  {bulkReport.summary.linkedExistingCount} linked existing
                </span>
                ,{' '}
                <span className="font-semibold text-erp-ink-2">
                  {bulkReport.summary.alreadyLinkedVerifiedCount} already linked &amp; verified
                </span>
                ,{' '}
                <span
                  className={`font-semibold ${
                    bulkReport.summary.failedCount > 0 ? 'text-red-700 dark:text-red-300' : 'text-erp-ink-2'
                  }`}
                >
                  {bulkReport.summary.failedCount} failed
                </span>
                .
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {bulkReport.summary.failedCount > 0 && (
                <button
                  type="button"
                  onClick={() => void handleRetryBulkFailed()}
                  disabled={bulkRunning}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 dark:border-red-900/70 bg-red-50 dark:bg-red-950/45 px-3 py-1.5 text-xs font-medium text-red-800 dark:text-red-200 hover:bg-red-100 dark:hover:bg-red-900/55 disabled:opacity-50"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>
                    {bulkRunning
                      ? 'Retrying...'
                      : `Retry Failed (${bulkReport.summary.failedCount})`}
                  </span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setShowBulkReportPasswords((v) => !v)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-erp-border bg-erp-surface px-3 py-1.5 text-xs font-medium text-erp-ink-2 hover:bg-erp-surface-hover"
              >
                {showBulkReportPasswords ? (
                  <>
                    <EyeOff className="h-3.5 w-3.5" />
                    <span>Hide Passwords</span>
                  </>
                ) : (
                  <>
                    <Eye className="h-3.5 w-3.5" />
                    <span>Show Passwords</span>
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={handleExportBulkCredentialsCsv}
                className="inline-flex items-center gap-1.5 rounded-lg border border-erp-border bg-erp-surface px-3 py-1.5 text-xs font-medium text-erp-ink-2 hover:bg-erp-surface-hover"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Export CSV</span>
              </button>
              <button
                type="button"
                onClick={() => setBulkReport(null)}
                className="rounded-lg border border-erp-border bg-erp-surface px-2.5 py-1.5 text-xs text-erp-muted hover:bg-erp-surface-hover"
              >
                Dismiss
              </button>
            </div>
          </div>

          <div className="mt-4 overflow-x-auto">
            <table className="w-full min-w-[780px] text-left text-xs">
              <thead>
                <tr className="border-b border-erp-border text-[11px] font-semibold uppercase tracking-wide text-erp-muted">
                  <th className="py-2 pr-3">Teacher</th>
                  <th className="py-2 pr-3">Login ID</th>
                  <th className="py-2 pr-3">Auth Email / UUID</th>
                  <th className="py-2 pr-3">Temporary Password</th>
                  <th className="py-2 pr-3">Status</th>
                  <th className="py-2">Verification Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-erp-border-subtle">
                {bulkReport.results.map((item) => (
                  <tr key={item.teacherId} className="align-top">
                    <td className="py-2.5 pr-3">
                      <p className="font-medium text-erp-ink">{item.fullName}</p>
                      <p className="font-mono text-[11px] text-erp-muted">
                        {item.teacherCode || 'No Code'}
                      </p>
                    </td>
                    <td className="py-2.5 pr-3 font-mono font-semibold text-erp-accent-text">
                      {item.loginId || '—'}
                    </td>
                    <td className="py-2.5 pr-3">
                      <p className="font-mono text-erp-ink-2">{item.authEmail || '—'}</p>
                      {item.userId && (
                        <p className="font-mono text-[10px] text-erp-muted">
                          {item.userId}
                        </p>
                      )}
                    </td>
                    <td className="py-2.5 pr-3">
                      {item.temporaryPassword ? (
                        <div className="flex items-center gap-1.5">
                          <span className="rounded border border-amber-200 dark:border-amber-800/70 bg-amber-50 dark:bg-amber-950/45 px-2 py-0.5 font-mono font-semibold text-amber-950 dark:text-amber-100">
                            {showBulkReportPasswords
                              ? item.temporaryPassword
                              : '••••••••••••'}
                          </span>
                          <button
                            type="button"
                            onClick={() => void handleCopyBulkCredential(item)}
                            className="rounded p-1 text-erp-muted hover:bg-erp-surface-hover hover:text-erp-ink"
                            title="Copy login credentials"
                          >
                            {copiedBulkTeacherId === item.teacherId ? (
                              <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                            ) : (
                              <Copy className="h-3.5 w-3.5" />
                            )}
                          </button>
                        </div>
                      ) : item.status === 'already_linked' ? (
                        <span className="text-erp-muted">Already set</span>
                      ) : (
                        <span className="text-erp-muted">—</span>
                      )}
                    </td>
                    <td className="py-2.5 pr-3 whitespace-nowrap">
                      {item.status === 'created' && (
                        <StatusText label="Created" tone="success" />
                      )}
                      {item.status === 'linked_existing' && (
                        <StatusText label="Linked Existing" tone="info" />
                      )}
                      {item.status === 'already_linked' && (
                        <StatusText label="Verified Existing" tone="neutral" />
                      )}
                      {item.status === 'failed' && (
                        <span className="inline-flex items-center gap-1 font-medium text-red-700 dark:text-red-300">
                          <XCircle className="h-3.5 w-3.5" />
                          <span>Failed</span>
                        </span>
                      )}
                    </td>
                    <td
                      className={`py-2.5 ${
                        item.status === 'failed' ? 'text-red-700 dark:text-red-300' : 'text-erp-ink-2'
                      }`}
                    >
                      {item.message}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* 4 Status KPI Cards */}
      <div className="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-erp-border bg-erp-surface p-5">
          <div className="flex items-center justify-between text-xs font-medium text-erp-muted">
            <span>Total Existing Teachers</span>
            <UserCheck className="h-4 w-4 text-erp-accent-text" />
          </div>
          <p className="mt-2 font-mono text-2xl font-bold text-erp-ink tabular-nums">
            {summary.totalTeachers}
          </p>
          <p className="mt-1 text-xs text-erp-muted">
            Preserved from <code className="font-mono">public.teachers</code>
          </p>
        </div>

        <div className="rounded-xl border border-erp-border bg-erp-surface p-5">
          <div className="flex items-center justify-between text-xs font-medium text-erp-muted">
            <span>Not Created</span>
            <ShieldAlert className="h-4 w-4 text-amber-600 dark:text-amber-400" />
          </div>
          <p className="mt-2 font-mono text-2xl font-bold text-amber-700 dark:text-amber-300 tabular-nums">
            {summary.notCreatedCount}
          </p>
          <p className="mt-1 text-xs text-erp-muted">
            Pending <code className="font-mono">user_id</code> provisioning
          </p>
        </div>

        <div className="rounded-xl border border-erp-border bg-erp-surface p-5">
          <div className="flex items-center justify-between text-xs font-medium text-erp-muted">
            <span>Active Accounts</span>
            <ShieldCheck className="h-4 w-4 text-emerald-700 dark:text-emerald-300" />
          </div>
          <p className="mt-2 font-mono text-2xl font-bold text-emerald-700 dark:text-emerald-300 tabular-nums">
            {summary.activeCount}
          </p>
          <p className="mt-1 text-xs text-erp-muted">
            Linked Auth + <code className="font-mono">role = teacher</code>
          </p>
        </div>

        <div className="rounded-xl border border-erp-border bg-erp-surface p-5">
          <div className="flex items-center justify-between text-xs font-medium text-erp-muted">
            <span>Inactive Accounts</span>
            <UserX className="h-4 w-4 text-red-600 dark:text-red-400" />
          </div>
          <p className="mt-2 font-mono text-2xl font-bold text-erp-ink tabular-nums">
            {summary.inactiveCount}
          </p>
          <p className="mt-1 text-xs text-erp-muted">
            Deactivated without deleting records
          </p>
        </div>
      </div>

      {/* Policy Info Strip */}
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-erp-border bg-erp-surface px-4 py-3 text-xs text-erp-ink-2">
        <div className="flex flex-wrap items-center gap-x-5 gap-y-1">
          <span>
            Login ID Rule:{' '}
            <strong className="font-mono text-erp-ink">FirstName + TeacherCode</strong> (e.g.{' '}
            <code className="font-mono">PawitraTCH001</code>)
          </span>
          <span>
            First Login Policy:{' '}
            <strong className="text-erp-ink">Immediate password change mandatory (no skip)</strong>
          </span>
        </div>
        <span className="text-erp-muted">Admin-only actions · Duplicate accounts blocked</span>
      </div>

      {/* Teachers Table */}
      <DataTable
        rows={sortedAndFiltered}
        columns={columns}
        rowKey={(t, idx) => String(t.id ?? idx)}
        loading={loading}
        error={error}
        onRetry={() => void loadData()}
        searchPlaceholder="Search teacher name, teacher code, or login ID..."
        searchValue={search}
        onSearchChange={setSearch}
        filterControls={
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'all' | TeacherAccountStatus)}
            className="rounded-lg border border-erp-border bg-erp-surface px-3 py-2 text-sm text-erp-ink-2 focus:border-erp-accent focus:outline-none"
            aria-label="Filter by account status"
          >
            <option value="all">All Statuses ({summary.totalTeachers})</option>
            <option value="Not Created">Not Created ({summary.notCreatedCount})</option>
            <option value="Active">Active ({summary.activeCount})</option>
            <option value="Inactive">Inactive ({summary.inactiveCount})</option>
          </select>
        }
        emptyTitle="No teacher records found"
        emptyDescription="No teachers match your search query or account status filter."
      />

      {/* Create Teacher Login Modal */}
      <Modal
        open={Boolean(createTarget)}
        title="Create Teacher Login"
        subtitle="Creates a Supabase Auth user, links teachers.user_id, and provisions profiles (role = teacher)."
        onClose={() => !creating && setCreateTarget(null)}
      >
        {createTarget && (
          <form onSubmit={handleCreateSubmit} className="space-y-4">
            {actionError && (
              <ErrorBanner message={actionError} onDismiss={() => setActionError(null)} />
            )}

            <div className="grid grid-cols-1 gap-3 rounded-xl border border-erp-border bg-erp-surface-2 p-4 text-xs sm:grid-cols-3">
              <div>
                <span className="text-erp-muted">Teacher Name</span>
                <p className="mt-0.5 text-sm font-semibold text-erp-ink">
                  {getDisplayName(createTarget)}
                </p>
              </div>
              <div>
                <span className="text-erp-muted">Teacher Code</span>
                <p className="mt-0.5 font-mono text-sm font-semibold text-erp-accent-text">
                  {getTeacherCode(createTarget) || '—'}
                </p>
              </div>
              <div>
                <span className="text-erp-muted">Generated Login ID</span>
                <p className="mt-0.5 font-mono text-sm font-semibold text-emerald-800 dark:text-emerald-200">
                  {getTeacherLoginIdForRow(createTarget) || '—'}
                </p>
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between">
                <label className="block text-xs font-medium text-erp-ink-2">
                  Temporary Password * (min 8 characters)
                </label>
                <button
                  type="button"
                  onClick={() => {
                    const gen = generateTemporaryPassword();
                    setTempPassword(gen);
                    setConfirmTempPassword(gen);
                    setShowCreatePassword(true);
                  }}
                  className="inline-flex items-center gap-1 text-xs font-medium text-erp-accent-text hover:underline"
                >
                  <Sparkles className="h-3 w-3" />
                  <span>Generate Strong Password</span>
                </button>
              </div>
              <div className="relative mt-1">
                <input
                  type={showCreatePassword ? 'text' : 'password'}
                  required
                  minLength={8}
                  value={tempPassword}
                  onChange={(e) => setTempPassword(e.target.value)}
                  placeholder="Enter temporary password"
                  className="w-full rounded-lg border border-erp-border py-2 pl-3 pr-10 font-mono text-sm focus:border-erp-accent focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowCreatePassword((v) => !v)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-erp-muted hover:text-erp-ink"
                  aria-label={showCreatePassword ? 'Hide password' : 'Show password'}
                >
                  {showCreatePassword ? (
                    <EyeOff className="h-4 w-4" />
                  ) : (
                    <Eye className="h-4 w-4" />
                  )}
                </button>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-erp-ink-2">
                Confirm Temporary Password *
              </label>
              <input
                type={showCreatePassword ? 'text' : 'password'}
                required
                minLength={8}
                value={confirmTempPassword}
                onChange={(e) => setConfirmTempPassword(e.target.value)}
                placeholder="Re-enter temporary password"
                className="mt-1 w-full rounded-lg border border-erp-border px-3 py-2 font-mono text-sm focus:border-erp-accent focus:outline-none"
              />
            </div>

            <div className="rounded-xl border border-amber-200 dark:border-amber-800/70 bg-amber-50 dark:bg-amber-950/45 px-3.5 py-2.5 text-xs leading-relaxed text-amber-950 dark:text-amber-100">
              <strong className="font-semibold">Mandatory First-Login Rule:</strong> This teacher
              account will be flagged so the teacher must immediately change this temporary
              password after their first successful login (no skip option).
            </div>

            <div className="flex justify-end gap-3 border-t border-erp-border-subtle pt-4">
              <button
                type="button"
                onClick={() => setCreateTarget(null)}
                disabled={creating}
                className="rounded-lg border border-erp-border bg-erp-surface px-4 py-2 text-sm font-medium text-erp-ink-2 hover:bg-erp-surface-hover disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={creating}
                className="inline-flex items-center gap-1.5 rounded-lg bg-erp-accent px-4 py-2 text-sm font-medium text-erp-accent-fg hover:bg-erp-accent-hover disabled:opacity-60"
              >
                <Lock className="h-4 w-4" />
                <span>{creating ? 'Creating Account...' : 'Confirm & Create Login'}</span>
              </button>
            </div>
          </form>
        )}
      </Modal>

      {/* Reset Teacher Password Modal */}
      <Modal
        open={Boolean(resetTarget)}
        title="Reset Teacher Password"
        subtitle="Set a new temporary password. The teacher must change it on their next login."
        onClose={() => !resetting && setResetTarget(null)}
      >
        {resetTarget && (
          <form onSubmit={handleResetSubmit} className="space-y-4">
            {actionError && (
              <ErrorBanner message={actionError} onDismiss={() => setActionError(null)} />
            )}

            <div className="grid grid-cols-1 gap-3 rounded-xl border border-erp-border bg-erp-surface-2 p-4 text-xs sm:grid-cols-3">
              <div>
                <span className="text-erp-muted">Teacher Name</span>
                <p className="mt-0.5 text-sm font-semibold text-erp-ink">
                  {getDisplayName(resetTarget)}
                </p>
              </div>
              <div>
                <span className="text-erp-muted">Teacher Code</span>
                <p className="mt-0.5 font-mono text-sm font-semibold text-erp-accent-text">
                  {getTeacherCode(resetTarget) || '—'}
                </p>
              </div>
              <div>
                <span className="text-erp-muted">Login ID</span>
                <p className="mt-0.5 font-mono text-sm font-semibold text-erp-ink">
                  {getTeacherLoginIdForRow(resetTarget) || '—'}
                </p>
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between">
                <label className="block text-xs font-medium text-erp-ink-2">
                  New Temporary Password * (min 8 characters)
                </label>
                <button
                  type="button"
                  onClick={() => {
                    const gen = generateTemporaryPassword();
                    setResetPasswordVal(gen);
                    setConfirmResetPasswordVal(gen);
                    setShowResetPassword(true);
                  }}
                  className="inline-flex items-center gap-1 text-xs font-medium text-erp-accent-text hover:underline"
                >
                  <Sparkles className="h-3 w-3" />
                  <span>Generate Strong Password</span>
                </button>
              </div>
              <div className="relative mt-1">
                <input
                  type={showResetPassword ? 'text' : 'password'}
                  required
                  minLength={8}
                  value={resetPasswordVal}
                  onChange={(e) => setResetPasswordVal(e.target.value)}
                  placeholder="Enter new temporary password"
                  className="w-full rounded-lg border border-erp-border py-2 pl-3 pr-10 font-mono text-sm focus:border-erp-accent focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowResetPassword((v) => !v)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-erp-muted hover:text-erp-ink"
                  aria-label={showResetPassword ? 'Hide password' : 'Show password'}
                >
                  {showResetPassword ? (
                    <EyeOff className="h-4 w-4" />
                  ) : (
                    <Eye className="h-4 w-4" />
                  )}
                </button>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-erp-ink-2">
                Confirm New Temporary Password *
              </label>
              <input
                type={showResetPassword ? 'text' : 'password'}
                required
                minLength={8}
                value={confirmResetPasswordVal}
                onChange={(e) => setConfirmResetPasswordVal(e.target.value)}
                placeholder="Re-enter new temporary password"
                className="mt-1 w-full rounded-lg border border-erp-border px-3 py-2 font-mono text-sm focus:border-erp-accent focus:outline-none"
              />
            </div>

            <div className="flex justify-end gap-3 border-t border-erp-border-subtle pt-4">
              <button
                type="button"
                onClick={() => setResetTarget(null)}
                disabled={resetting}
                className="rounded-lg border border-erp-border bg-erp-surface px-4 py-2 text-sm font-medium text-erp-ink-2 hover:bg-erp-surface-hover disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={resetting}
                className="inline-flex items-center gap-1.5 rounded-lg bg-erp-accent px-4 py-2 text-sm font-medium text-erp-accent-fg hover:bg-erp-accent-hover disabled:opacity-60"
              >
                <KeyRound className="h-4 w-4" />
                <span>{resetting ? 'Updating Password...' : 'Confirm Password Reset'}</span>
              </button>
            </div>
          </form>
        )}
      </Modal>

      {/* Bulk Provision & Verify Modal */}
      <Modal
        open={bulkModalOpen}
        title="Create & Link All Existing Teacher Accounts"
        subtitle="Creates Supabase Auth logins for teachers missing user_id, verifies existing linked accounts without duplicates, and sets role = 'teacher' in public.profiles."
        onClose={() => !bulkRunning && setBulkModalOpen(false)}
      >
        <form onSubmit={handleBulkSubmit} className="space-y-4">
          {actionError && (
            <ErrorBanner message={actionError} onDismiss={() => setActionError(null)} />
          )}

          <div className="grid grid-cols-1 gap-3 rounded-xl border border-erp-border bg-erp-surface-2 p-4 text-xs sm:grid-cols-3">
            <div>
              <span className="text-erp-muted">Existing Teachers</span>
              <p className="mt-0.5 font-mono text-base font-bold text-erp-ink tabular-nums">
                {summary.totalTeachers}
              </p>
            </div>
            <div>
              <span className="text-erp-muted">Pending Login Creation</span>
              <p className="mt-0.5 font-mono text-base font-bold text-amber-700 dark:text-amber-300 tabular-nums">
                {summary.notCreatedCount}
              </p>
            </div>
            <div>
              <span className="text-erp-muted">Already Linked (Verify Only)</span>
              <p className="mt-0.5 font-mono text-base font-bold text-emerald-700 dark:text-emerald-300 tabular-nums">
                {summary.totalTeachers - summary.notCreatedCount}
              </p>
            </div>
          </div>

          <div className="space-y-2.5">
            <p className="text-xs font-medium text-erp-ink-2">
              Temporary Password Policy for Newly Provisioned Teachers
            </p>
            <label className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-erp-border p-3 text-xs hover:bg-erp-surface-hover">
              <input
                type="radio"
                name="bulk-pwd-mode"
                checked={bulkPasswordMode === 'auto'}
                onChange={() => setBulkPasswordMode('auto')}
                className="mt-0.5 text-erp-accent-text"
              />
              <div>
                <p className="font-semibold text-erp-ink">
                  Generate unique strong temporary password per teacher (Recommended)
                </p>
                <p className="mt-0.5 text-erp-muted">
                  Generates a unique 12-character temporary password server-side for each new
                  teacher and displays it once in the status table &amp; CSV export.
                </p>
              </div>
            </label>

            <label className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-erp-border p-3 text-xs hover:bg-erp-surface-hover">
              <input
                type="radio"
                name="bulk-pwd-mode"
                checked={bulkPasswordMode === 'shared'}
                onChange={() => setBulkPasswordMode('shared')}
                className="mt-0.5 text-erp-accent-text"
              />
              <div className="flex-1">
                <p className="font-semibold text-erp-ink">
                  Set a shared initial temporary password
                </p>
                <p className="mt-0.5 text-erp-muted">
                  Applies the temporary password below to newly created accounts only (existing
                  linked accounts are left untouched).
                </p>
              </div>
            </label>

            {bulkPasswordMode === 'shared' && (
              <div className="pt-1">
                <div className="flex items-center justify-between">
                  <label className="block text-xs font-medium text-erp-ink-2">
                    Shared Temporary Password * (min 8 characters)
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      setBulkSharedPassword(generateTemporaryPassword());
                      setShowBulkSharedPassword(true);
                    }}
                    className="inline-flex items-center gap-1 text-xs font-medium text-erp-accent-text hover:underline"
                  >
                    <Sparkles className="h-3 w-3" />
                    <span>Generate Strong Password</span>
                  </button>
                </div>
                <div className="relative mt-1">
                  <input
                    type={showBulkSharedPassword ? 'text' : 'password'}
                    required
                    minLength={8}
                    value={bulkSharedPassword}
                    onChange={(e) => setBulkSharedPassword(e.target.value)}
                    placeholder="Enter temporary password (min 8 chars)"
                    className="w-full rounded-lg border border-erp-border py-2 pl-3 pr-10 font-mono text-sm focus:border-erp-accent focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setShowBulkSharedPassword((v) => !v)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-erp-muted hover:text-erp-ink"
                    aria-label={showBulkSharedPassword ? 'Hide password' : 'Show password'}
                  >
                    {showBulkSharedPassword ? (
                      <EyeOff className="h-4 w-4" />
                    ) : (
                      <Eye className="h-4 w-4" />
                    )}
                  </button>
                </div>
              </div>
            )}
          </div>

          <div className="rounded-xl border border-amber-200 dark:border-amber-800/70 bg-amber-50 dark:bg-amber-950/45 px-3.5 py-2.5 text-xs leading-relaxed text-amber-950 dark:text-amber-100">
            <strong className="font-semibold">Safe Provisioning Guarantee:</strong> No new rows
            will be inserted into <code className="font-mono">public.teachers</code>, duplicate
            Auth accounts are blocked, and all newly created teachers must change their temporary
            password on first login (no skip option).
          </div>

          <div className="flex justify-end gap-3 border-t border-erp-border-subtle pt-4">
            <button
              type="button"
              onClick={() => setBulkModalOpen(false)}
              disabled={bulkRunning}
              className="rounded-lg border border-erp-border bg-erp-surface px-4 py-2 text-sm font-medium text-erp-ink-2 hover:bg-erp-surface-hover disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={bulkRunning}
              className="inline-flex items-center gap-1.5 rounded-lg bg-erp-accent px-4 py-2 text-sm font-medium text-erp-accent-fg hover:bg-erp-accent-hover disabled:opacity-60"
            >
              <ShieldCheck className="h-4 w-4" />
              <span>
                {bulkRunning
                  ? 'Provisioning & Verifying...'
                  : 'Create & Verify Teacher Accounts'}
              </span>
            </button>
          </div>
        </form>
      </Modal>

      {/* Deactivate / Activate Confirmation Dialog */}
      <ConfirmDialog
        open={Boolean(toggleTarget)}
        title={
          toggleTarget?.nextActive ? 'Activate Teacher Account' : 'Deactivate Teacher Account'
        }
        description={
          toggleTarget
            ? toggleTarget.nextActive
              ? `Restore login access for ${getDisplayName(
                  toggleTarget.teacher,
                )} (${getTeacherLoginIdForRow(toggleTarget.teacher)})?`
              : `Deactivate login access for ${getDisplayName(
                  toggleTarget.teacher,
                )} (${getTeacherLoginIdForRow(
                  toggleTarget.teacher,
                )})? The teacher will be blocked from signing in, while their teacher record, class teacher designations, and timetable assignments remain preserved.`
            : ''
        }
        confirmLabel={toggleTarget?.nextActive ? 'Activate Account' : 'Deactivate Account'}
        variant={toggleTarget?.nextActive ? 'primary' : 'danger'}
        loading={toggling}
        onConfirm={handleConfirmToggleStatus}
        onCancel={() => setToggleTarget(null)}
      />
    </div>
  );
}
