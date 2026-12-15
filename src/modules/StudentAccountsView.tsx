import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Copy,
  Download,
  Eye,
  EyeOff,
  KeyRound,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  UserCheck,
  UserPlus,
  XCircle,
} from 'lucide-react';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';
import { DataTable, type ColumnDef } from '../components/ui/DataTable';
import { ErrorBanner } from '../components/ui/ErrorBanner';
import { PageHeader } from '../components/ui/PageHeader';
import { StatusText } from '../components/ui/StatusText';
import { useAuth } from '../context/AuthContext';
import { downloadCsv } from '../lib/csv';
import { getClassLabel, getDisplayName, getIsActive } from '../lib/erpHelpers';
import {
  analyzeStudentAccountReadiness,
  provisionStudentAccounts,
  type EdgeProvisionError,
  type ProvisionAccountFailureItem,
  type ProvisionAccountSuccessItem,
  type ProvisionAccountsSummary,
} from '../lib/studentAccountUtils';
import { formatSupabaseError, requireSupabase } from '../lib/supabase';
import type { AppRoute, ErpRow } from '../types/erp';

interface StudentAccountsViewProps {
  onNavigate?: (route: AppRoute) => void;
}

export function StudentAccountsView({ onNavigate }: StudentAccountsViewProps) {
  const { profile, isAuthorizedAdmin } = useAuth();

  const [students, setStudents] = useState<ErpRow[]>([]);
  const [classes, setClasses] = useState<ErpRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionNotice, setActionNotice] = useState<string | null>(null);
  const [edgeFunctionMissing, setEdgeFunctionMissing] = useState(false);

  const [provisioning, setProvisioning] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);

  // In-memory session results only (never stored in DB or browser storage)
  const [lastSummary, setLastSummary] = useState<ProvisionAccountsSummary | null>(null);
  const [createdResults, setCreatedResults] = useState<ProvisionAccountSuccessItem[]>([]);
  const [failedResults, setFailedResults] = useState<ProvisionAccountFailureItem[]>([]);

  const [showAllPasswords, setShowAllPasswords] = useState(true);
  const [revealedIds, setRevealedIds] = useState<Record<string, boolean>>({});
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<'credentials' | 'failed' | 'directory'>('directory');
  const [directoryFilter, setDirectoryFilter] = useState<'all' | 'unlinked' | 'linked' | 'failed'>(
    'all',
  );
  const [classFilter, setClassFilter] = useState('all');
  const [search, setSearch] = useState('');

  const isAdmin =
    isAuthorizedAdmin && String(profile?.role ?? '').toLowerCase().trim() === 'admin';

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const client = requireSupabase();
      const [sRes, cRes] = await Promise.all([
        client.from('students').select('*'),
        client.from('classes').select('*'),
      ]);
      if (sRes.error) throw sRes.error;
      setStudents(sRes.data ?? []);
      setClasses(cRes.data ?? []);
    } catch (err) {
      setError(formatSupabaseError(err, 'load existing student records'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const classMap = useMemo(() => {
    const map = new Map<string, ErpRow>();
    for (const c of classes) map.set(String(c.id), c);
    return map;
  }, [classes]);

  const readiness = useMemo(() => analyzeStudentAccountReadiness(students), [students]);

  const failedById = useMemo(() => {
    const map = new Map<string, ProvisionAccountFailureItem>();
    for (const f of failedResults) map.set(f.studentId, f);
    return map;
  }, [failedResults]);

  const createdById = useMemo(() => {
    const map = new Map<string, ProvisionAccountSuccessItem>();
    for (const c of createdResults) map.set(c.studentId, c);
    return map;
  }, [createdResults]);

  const filteredDirectory = useMemo(() => {
    const q = search.trim().toLowerCase();
    return students.filter((s) => {
      const sid = String(s.id ?? '');
      const hasUser = Boolean(String(s.user_id ?? '').trim());
      if (directoryFilter === 'unlinked' && (hasUser || !getIsActive(s))) return false;
      if (directoryFilter === 'linked' && !hasUser) return false;
      if (directoryFilter === 'failed' && !failedById.has(sid)) return false;
      if (classFilter !== 'all' && String(s.class_id ?? '') !== classFilter) return false;
      if (!q) return true;
      const hay = [
        getDisplayName(s),
        s.sr_number,
        s.admission_number,
        s.class_id ? getClassLabel(classMap.get(String(s.class_id))) : '',
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });
  }, [students, directoryFilter, classFilter, search, failedById, classMap]);

  const handleBulkProvision = async () => {
    if (!isAdmin) {
      setActionError('Only authenticated School Admin users may create student accounts.');
      setConfirmOpen(false);
      return;
    }

    setProvisioning(true);
    setActionError(null);
    setActionNotice(null);
    setEdgeFunctionMissing(false);

    try {
      const res = await provisionStudentAccounts({ mode: 'bulk' });
      setConfirmOpen(false);
      setLastSummary(res.summary);
      setCreatedResults(res.created);
      setFailedResults(res.failed);

      if (res.created.length > 0) {
        setActiveTab('credentials');
      } else if (res.failed.length > 0) {
        setActiveTab('failed');
      }

      const skippedTotal =
        res.summary.skippedCount ??
        res.summary.accountsAlreadyLinked + (res.summary.skippedInactive ?? 0);

      if (res.summary.eligibleAttempted === 0) {
        setActionNotice(
          `No eligible active unlinked students to provision (${skippedTotal} skipped: ${res.summary.accountsAlreadyLinked} already linked, ${res.summary.skippedInactive ?? 0} inactive).`,
        );
      } else {
        setActionNotice(
          `Processed ${res.summary.eligibleAttempted} active unlinked student(s): ${res.summary.accountsCreated} created, ${skippedTotal} skipped (${res.summary.accountsAlreadyLinked} linked, ${res.summary.skippedInactive ?? 0} inactive), ${res.summary.accountsFailed} failed.`,
        );
      }

      await loadData();
    } catch (err) {
      const richErr = err as EdgeProvisionError;
      if (richErr.isEdgeFunctionMissing) {
        setEdgeFunctionMissing(true);
      }
      setActionError(richErr.message || 'Unable to create student accounts.');
      setConfirmOpen(false);
    } finally {
      setProvisioning(false);
    }
  };

  const handleRetryFailed = async () => {
    if (!isAdmin || failedResults.length === 0) return;

    setProvisioning(true);
    setActionError(null);
    setActionNotice(null);
    setEdgeFunctionMissing(false);

    try {
      const retryIds = failedResults.map((f) => f.studentId);
      const res = await provisionStudentAccounts({
        mode: 'retry',
        studentIds: retryIds,
      });

      const mergedCreatedMap = new Map<string, ProvisionAccountSuccessItem>();
      for (const item of createdResults) mergedCreatedMap.set(item.studentId, item);
      for (const item of res.created) mergedCreatedMap.set(item.studentId, item);
      const nextCreated = Array.from(mergedCreatedMap.values());

      setCreatedResults(nextCreated);
      setFailedResults(res.failed);
      setLastSummary((prev) => {
        const linked = prev?.accountsAlreadyLinked ?? res.summary.accountsAlreadyLinked;
        const inactive = prev?.skippedInactive ?? res.summary.skippedInactive ?? 0;
        return {
          totalExistingStudents: res.summary.totalExistingStudents,
          accountsAlreadyLinked: linked,
          eligibleAttempted: res.summary.eligibleAttempted,
          accountsCreated: nextCreated.length,
          accountsFailed: res.failed.length,
          accountsLinkedTotal: res.summary.accountsLinkedTotal,
          skippedInactive: inactive,
          skippedCount: linked + inactive,
        };
      });

      if (res.created.length > 0 && res.failed.length === 0) {
        setActiveTab('credentials');
      } else if (res.failed.length > 0) {
        setActiveTab('failed');
      }

      setActionNotice(
        `Retry finished: ${res.created.length} recovered, ${res.failed.length} still failing.`,
      );
      await loadData();
    } catch (err) {
      const richErr = err as EdgeProvisionError;
      if (richErr.isEdgeFunctionMissing) {
        setEdgeFunctionMissing(true);
      }
      setActionError(richErr.message || 'Unable to retry failed student accounts.');
    } finally {
      setProvisioning(false);
    }
  };

  const handleCopyCredentials = async (item: ProvisionAccountSuccessItem) => {
    const text = `Student: ${item.fullName}\nLogin ID (SR Number): ${item.srNumber}\nInitial Password: ${item.initialPassword}`;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(item.studentId);
      window.setTimeout(() => {
        setCopiedId((cur) => (cur === item.studentId ? null : cur));
      }, 2000);
    } catch {
      setActionError('Clipboard access was blocked by the browser.');
    }
  };

  const handleExportCredentialsCsv = () => {
    if (createdResults.length === 0) return;
    const headers = [
      'student_name',
      'class_section',
      'sr_number_login_id',
      'initial_password',
      'auth_user_id',
      'provisioning_status',
    ];
    const rows = createdResults.map((item) => [
      item.fullName,
      item.classId ? getClassLabel(classMap.get(item.classId)) : 'Unassigned',
      item.srNumber,
      item.initialPassword,
      item.userId,
      item.status,
    ]);
    downloadCsv(
      `student_initial_credentials_${new Date().toISOString().slice(0, 10)}.csv`,
      headers,
      rows,
    );
  };

  if (!isAdmin) {
    return (
      <div className="rounded-xl border border-red-200 dark:border-red-900/70 bg-red-50 dark:bg-red-950/45 p-6 text-sm text-red-900 dark:text-red-200">
        Access restricted: only authenticated School Admin users with the{' '}
        <code className="font-mono">admin</code> role may access bulk student account provisioning.
      </div>
    );
  }

  const totalExisting = lastSummary?.totalExistingStudents ?? readiness.totalExistingStudents;
  const alreadyLinkedDisplay =
    lastSummary?.accountsAlreadyLinked ?? readiness.alreadyLinkedCount;
  const skippedInactiveDisplay =
    lastSummary?.skippedInactive ?? readiness.inactiveUnlinkedCount;
  const skippedTotalDisplay =
    lastSummary?.skippedCount ?? alreadyLinkedDisplay + skippedInactiveDisplay;
  const createdDisplay = lastSummary?.accountsCreated ?? createdResults.length;
  const failedDisplay = lastSummary?.accountsFailed ?? failedResults.length;

  const credentialColumns: ColumnDef<ProvisionAccountSuccessItem>[] = [
    {
      key: 'name',
      header: 'Student Name',
      sortable: true,
      sortValue: (r) => r.fullName,
      render: (r) => <span className="font-medium text-erp-ink">{r.fullName}</span>,
    },
    {
      key: 'class',
      header: 'Class & Section',
      sortable: true,
      sortValue: (r) => (r.classId ? getClassLabel(classMap.get(r.classId)) : 'Unassigned'),
      render: (r) => (
        <span className="text-erp-ink-2">
          {r.classId ? getClassLabel(classMap.get(r.classId)) : 'Unassigned'}
        </span>
      ),
    },
    {
      key: 'sr_number',
      header: 'SR Number (Login ID)',
      sortable: true,
      sortValue: (r) => r.srNumber,
      render: (r) => (
        <span className="rounded bg-erp-surface-2 px-2 py-0.5 font-mono text-xs font-semibold text-erp-accent-text tabular-nums">
          {r.srNumber}
        </span>
      ),
    },
    {
      key: 'password',
      header: 'Generated Initial Password',
      render: (r) => {
        const visible = showAllPasswords || Boolean(revealedIds[r.studentId]);
        return (
          <div className="inline-flex items-center gap-2">
            <span className="rounded border border-amber-200 dark:border-amber-800/70 bg-amber-50 dark:bg-amber-950/45 px-2.5 py-0.5 font-mono text-xs font-semibold text-amber-950 dark:text-amber-100">
              {visible ? r.initialPassword : '••••••••'}
            </span>
            <button
              type="button"
              onClick={() =>
                setRevealedIds((prev) => ({
                  ...prev,
                  [r.studentId]: !prev[r.studentId],
                }))
              }
              className="rounded p-1 text-erp-muted hover:bg-erp-surface-hover hover:text-erp-ink"
              aria-label={visible ? 'Hide initial password' : 'Show initial password'}
            >
              {visible ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
            </button>
          </div>
        );
      },
    },
    {
      key: 'userId',
      header: 'Linked Auth UUID',
      render: (r) => (
        <span className="font-mono text-xs text-erp-muted" title={r.userId}>
          {r.userId.slice(0, 8)}…{r.userId.slice(-4)}
        </span>
      ),
    },
    {
      key: 'status',
      header: 'Result & Password Policy',
      render: (r) => (
        <div className="space-y-0.5">
          <StatusText
            label={r.status === 'linked_existing' ? 'Linked Existing' : 'Created & Linked'}
            tone="success"
          />
          <p className="text-[11px] text-erp-muted">
            {r.mustChangePassword !== false ? '1st login password change required' : 'Active'}
          </p>
        </div>
      ),
    },
    {
      key: 'copy',
      header: 'Actions',
      align: 'right',
      render: (r) => {
        const isCopied = copiedId === r.studentId;
        return (
          <button
            type="button"
            onClick={() => void handleCopyCredentials(r)}
            className="inline-flex items-center gap-1 rounded-lg border border-erp-border bg-erp-surface px-2.5 py-1 text-xs font-medium text-erp-ink-2 hover:bg-erp-surface-hover"
          >
            {isCopied ? (
              <>
                <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                <span className="text-emerald-700 dark:text-emerald-300">Copied</span>
              </>
            ) : (
              <>
                <Copy className="h-3.5 w-3.5" />
                <span>Copy</span>
              </>
            )}
          </button>
        );
      },
    },
  ];

  const failedColumns: ColumnDef<ProvisionAccountFailureItem>[] = [
    {
      key: 'name',
      header: 'Student Name',
      sortable: true,
      sortValue: (r) => r.fullName,
      render: (r) => <span className="font-medium text-erp-ink">{r.fullName}</span>,
    },
    {
      key: 'class',
      header: 'Class & Section',
      render: (r) => (
        <span className="text-erp-ink-2">
          {r.classId ? getClassLabel(classMap.get(r.classId)) : 'Unassigned'}
        </span>
      ),
    },
    {
      key: 'sr_number',
      header: 'SR Number',
      render: (r) => (
        <span className="font-mono text-xs text-erp-ink-2 tabular-nums">
          {r.srNumber || 'Missing'}
        </span>
      ),
    },
    {
      key: 'reason',
      header: 'Failure Reason',
      render: (r) => <span className="text-xs font-medium text-red-700 dark:text-red-300">{r.reason}</span>,
    },
  ];

  const directoryColumns: ColumnDef<ErpRow>[] = [
    {
      key: 'sr',
      header: 'SR Number (Login ID)',
      sortable: true,
      sortValue: (s) => String(s.sr_number ?? ''),
      render: (s) => {
        const sr = String(s.sr_number ?? '').trim();
        const isDup = sr && readiness.duplicateSrNumbers.has(sr.toLowerCase());
        return (
          <div className="font-mono text-xs tabular-nums">
            <span className={sr ? 'font-medium text-erp-ink' : 'text-amber-700 dark:text-amber-300'}>
              {sr || 'Missing SR'}
            </span>
            {isDup && <div className="text-[11px] font-sans text-red-600 dark:text-red-400">Duplicate SR</div>}
          </div>
        );
      },
    },
    {
      key: 'name',
      header: 'Student Name',
      sortable: true,
      sortValue: (s) => getDisplayName(s),
      render: (s) => (
        <div>
          <p className="font-medium text-erp-ink">{getDisplayName(s)}</p>
          <p className="text-xs text-erp-muted">
            {getIsActive(s) ? 'Active Enrollment' : 'Inactive'}
          </p>
        </div>
      ),
    },
    {
      key: 'class',
      header: 'Class & Section',
      sortable: true,
      sortValue: (s) =>
        s.class_id ? getClassLabel(classMap.get(String(s.class_id))) : 'Unassigned',
      render: (s) => (
        <span className="text-erp-ink-2">
          {s.class_id ? getClassLabel(classMap.get(String(s.class_id))) : 'Unassigned'}
        </span>
      ),
    },
    {
      key: 'auth_status',
      header: 'Auth Account Status',
      sortable: true,
      sortValue: (s) => (s.user_id ? 'Linked' : 'Unlinked'),
      render: (s) => {
        const sid = String(s.id ?? '');
        const hasUser = Boolean(String(s.user_id ?? '').trim());
        const isActive = getIsActive(s);
        const failedItem = failedById.get(sid);
        const createdItem = createdById.get(sid);
        const issue = readiness.issuesByStudentId.get(sid);

        if (createdItem) {
          return <StatusText label="Created & Linked" tone="success" />;
        }
        if (hasUser) {
          return <StatusText label="Already Linked" tone="success" />;
        }
        if (!isActive) {
          return <StatusText label="Inactive (Skipped)" tone="neutral" />;
        }
        if (failedItem) {
          return <StatusText label="Failed" tone="danger" />;
        }
        if (issue) {
          return <StatusText label="Needs Fix" tone="warning" />;
        }
        return <StatusText label="Pending Provisioning" tone="warning" />;
      },
    },
    {
      key: 'details',
      header: 'Notes / Linked UUID',
      render: (s) => {
        const sid = String(s.id ?? '');
        const uid = String(s.user_id ?? '').trim();
        const isActive = getIsActive(s);
        const failedItem = failedById.get(sid);
        const issue = readiness.issuesByStudentId.get(sid);
        if (failedItem) {
          return <span className="text-xs text-red-700 dark:text-red-300">{failedItem.reason}</span>;
        }
        if (uid) {
          return (
            <span className="font-mono text-xs text-erp-muted" title={uid}>
              {uid.slice(0, 8)}…{uid.slice(-4)}
            </span>
          );
        }
        if (!isActive) {
          return (
            <span className="text-xs text-erp-muted">
              Skipped — <code className="font-mono">is_active = false</code>
            </span>
          );
        }
        if (issue) {
          return <span className="text-xs text-amber-800 dark:text-amber-200">{issue}</span>;
        }
        return (
          <span className="text-xs text-erp-muted">
            Ready — <code className="font-mono">user_id IS NULL</code> &amp; active
          </span>
        );
      },
    },
  ];

  return (
    <div>
      <PageHeader
        title="Student Auth Accounts"
        subtitle="Provision Supabase Auth accounts for existing students missing user_id using SR Number as Login ID and First Name + SR Number as initial password."
        actions={
          <>
            <button
              type="button"
              onClick={() => void loadData()}
              disabled={loading || provisioning}
              className="inline-flex items-center gap-2 rounded-lg border border-erp-border bg-erp-surface px-3.5 py-2 text-sm font-medium text-erp-ink-2 hover:bg-erp-surface-hover disabled:opacity-60 whitespace-nowrap shrink-0"
            >
              <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>
            {failedResults.length > 0 && (
              <button
                type="button"
                onClick={() => void handleRetryFailed()}
                disabled={provisioning}
                className="inline-flex items-center gap-2 rounded-lg border border-red-200 dark:border-red-900/70 bg-red-50 dark:bg-red-950/45 px-3.5 py-2 text-sm font-medium text-red-800 dark:text-red-200 hover:bg-red-100 dark:hover:bg-red-900/55 disabled:opacity-60 whitespace-nowrap shrink-0"
              >
                <RotateCcw className={`h-4 w-4 ${provisioning ? 'animate-spin' : ''}`} />
                <span>Retry Failed Accounts ({failedResults.length})</span>
              </button>
            )}
            {createdResults.length > 0 && (
              <button
                type="button"
                onClick={handleExportCredentialsCsv}
                className="inline-flex items-center gap-2 rounded-lg border border-erp-border bg-erp-surface px-3.5 py-2 text-sm font-medium text-erp-ink-2 hover:bg-erp-surface-hover whitespace-nowrap shrink-0"
              >
                <Download className="h-4 w-4" />
                <span>Export Credentials CSV</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setConfirmOpen(true)}
              disabled={loading || provisioning || readiness.pendingUnlinkedCount === 0}
              className="inline-flex items-center gap-2 rounded-lg bg-erp-accent px-4 py-2 text-sm font-medium text-erp-accent-fg hover:bg-erp-accent-hover disabled:opacity-60 whitespace-nowrap shrink-0"
            >
              <UserPlus className="h-4 w-4" />
              <span>
                {provisioning
                  ? 'Provisioning...'
                  : readiness.pendingUnlinkedCount > 0
                  ? `Create Accounts (${readiness.pendingUnlinkedCount} Unlinked)`
                  : 'All Students Linked'}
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
                Supabase Edge Function <code className="font-mono">bulk-create-student-accounts</code> Required
              </p>
              <p className="mt-1 leading-relaxed text-amber-900 dark:text-amber-100">
                Student account creation runs strictly on the server via the{' '}
                <code className="font-mono">bulk-create-student-accounts</code> Edge Function so
                service-role credentials are never exposed in browser code. Deploy{' '}
                <code className="font-mono">
                  supabase/functions/bulk-create-student-accounts/index.ts
                </code>{' '}
                with the exact slug <code className="font-mono">bulk-create-student-accounts</code>{' '}
                (not <code className="font-mono">bulk-create-student-accounts2</code>) and retry.
              </p>
            </div>
          </div>
        </div>
      )}

      {provisioning && (
        <div className="mb-4 rounded-xl border border-erp-border bg-erp-surface px-4 py-3">
          <div className="flex items-center justify-between text-xs font-medium text-erp-ink-2">
            <span>
              Provisioning Auth accounts via{' '}
              <code className="font-mono text-erp-accent-text">bulk-create-student-accounts</code>...
            </span>
            <span className="font-mono tabular-nums text-erp-muted">
              Processing {readiness.pendingUnlinkedCount} active unlinked student(s)
            </span>
          </div>
          <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-erp-surface-2">
            <div className="h-full w-2/3 animate-pulse rounded-full bg-erp-accent" />
          </div>
        </div>
      )}

      {actionNotice && (
        <div className="mb-4 rounded-xl border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50 dark:bg-emerald-950/45 px-4 py-3 text-sm text-emerald-900 dark:text-emerald-100">
          {actionNotice}
        </div>
      )}

      {/* 4 Required KPI Metric Cards */}
      <div className="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-erp-border bg-erp-surface p-5">
          <div className="flex items-center justify-between text-xs font-medium text-erp-muted">
            <span>Total Existing Students</span>
            <UserCheck className="h-4 w-4 text-erp-accent-text" />
          </div>
          <p className="mt-2 font-mono text-2xl font-bold text-erp-ink tabular-nums">
            {totalExisting}
          </p>
          <p className="mt-1 text-xs text-erp-muted tabular-nums">
            {readiness.pendingUnlinkedCount} active missing <code className="font-mono">user_id</code>
          </p>
        </div>

        <div className="rounded-xl border border-erp-border bg-erp-surface p-5">
          <div className="flex items-center justify-between text-xs font-medium text-erp-muted">
            <span>Skipped (Linked / Inactive)</span>
            <ShieldCheck className="h-4 w-4 text-emerald-700 dark:text-emerald-300" />
          </div>
          <p className="mt-2 font-mono text-2xl font-bold text-erp-ink tabular-nums">
            {skippedTotalDisplay}
          </p>
          <p className="mt-1 text-xs text-erp-muted tabular-nums">
            {alreadyLinkedDisplay} already linked · {skippedInactiveDisplay} inactive
          </p>
        </div>

        <div className="rounded-xl border border-erp-border bg-erp-surface p-5">
          <div className="flex items-center justify-between text-xs font-medium text-erp-muted">
            <span>Accounts Successfully Created</span>
            <KeyRound className="h-4 w-4 text-erp-accent-text" />
          </div>
          <p className="mt-2 font-mono text-2xl font-bold text-emerald-700 dark:text-emerald-300 tabular-nums">
            {createdDisplay}
          </p>
          <p className="mt-1 text-xs text-erp-muted">
            Shown once below · password reset on 1st login
          </p>
        </div>

        <div className="rounded-xl border border-erp-border bg-erp-surface p-5">
          <div className="flex items-center justify-between text-xs font-medium text-erp-muted">
            <span>Accounts Failed</span>
            <XCircle className="h-4 w-4 text-red-600 dark:text-red-400" />
          </div>
          <p
            className={`mt-2 font-mono text-2xl font-bold tabular-nums ${
              failedDisplay > 0 ? 'text-red-700 dark:text-red-300' : 'text-erp-ink'
            }`}
          >
            {failedDisplay}
          </p>
          <p className="mt-1 text-xs text-erp-muted">
            {failedDisplay > 0
              ? 'Review failure reasons & Retry Failed Accounts'
              : readiness.preFlightIssueCount > 0
              ? `${readiness.preFlightIssueCount} pre-flight warning(s) detected`
              : 'Zero failures'}
          </p>
        </div>
      </div>

      {/* Security & Compatibility Bar */}
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-erp-border bg-erp-surface px-4 py-3 text-xs text-erp-ink-2">
        <div className="flex flex-wrap items-center gap-x-5 gap-y-1">
          <span>
            Login ID: <strong className="font-mono text-erp-ink">students.sr_number</strong>
          </span>
          <span>
            Initial Password: <strong className="font-mono text-erp-ink">FirstName + SRNumber</strong>
          </span>
          <span>
            Compatible with <code className="font-mono text-erp-accent-text">student-login</code> Edge Function
          </span>
        </div>
        {onNavigate && (
          <button
            type="button"
            onClick={() => onNavigate('students')}
            className="font-medium text-erp-accent-text hover:underline"
          >
            Edit Students / SR Numbers →
          </button>
        )}
      </div>

      {/* View Tabs */}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1 rounded-lg border border-erp-border bg-erp-surface-2 p-1">
          <button
            type="button"
            onClick={() => setActiveTab('directory')}
            className={`rounded-md px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap tabular-nums ${
              activeTab === 'directory'
                ? 'bg-erp-surface text-erp-ink shadow-sm'
                : 'text-erp-ink-2 hover:text-erp-ink'
            }`}
          >
            Existing Students ({students.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('credentials')}
            className={`rounded-md px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap tabular-nums ${
              activeTab === 'credentials'
                ? 'bg-erp-surface text-erp-ink shadow-sm'
                : 'text-erp-ink-2 hover:text-erp-ink'
            }`}
          >
            Created Credentials ({createdResults.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('failed')}
            className={`rounded-md px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap tabular-nums ${
              activeTab === 'failed'
                ? 'bg-erp-surface text-erp-ink shadow-sm'
                : 'text-erp-ink-2 hover:text-erp-ink'
            }`}
          >
            Failed Accounts ({failedResults.length})
          </button>
        </div>

        {activeTab === 'credentials' && createdResults.length > 0 && (
          <button
            type="button"
            onClick={() => setShowAllPasswords((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-erp-border bg-erp-surface px-3 py-1.5 text-xs font-medium text-erp-ink-2 hover:bg-erp-surface-hover"
          >
            {showAllPasswords ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
            <span>{showAllPasswords ? 'Mask Passwords' : 'Reveal All Passwords'}</span>
          </button>
        )}
      </div>

      {activeTab === 'credentials' && (
        <div className="space-y-3">
          {createdResults.length > 0 && (
            <div className="rounded-xl border border-amber-200 dark:border-amber-800/70 bg-amber-50 dark:bg-amber-950/45 px-4 py-3 text-xs text-amber-950 dark:text-amber-100">
              <strong>One-Time Credential Display:</strong> Plaintext initial passwords are never
              saved to Supabase database tables, and accounts are flagged so students must change
              their password on first login. Copy or export the CSV before refreshing this screen.
            </div>
          )}
          <DataTable
            rows={createdResults}
            columns={credentialColumns}
            rowKey={(r) => r.studentId}
            loading={provisioning}
            emptyTitle="No new accounts created in this session yet"
            emptyDescription={
              readiness.pendingUnlinkedCount > 0
                ? `Click "Create Accounts (${readiness.pendingUnlinkedCount} Unlinked)" above to provision Auth accounts and display each student's SR Number and initial password.`
                : 'All existing students already have linked Auth accounts.'
            }
          />
        </div>
      )}

      {activeTab === 'failed' && (
        <div className="space-y-3">
          {failedResults.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-200 dark:border-red-900/70 bg-red-50 dark:bg-red-950/45 px-4 py-3 text-xs text-red-900 dark:text-red-200">
              <span>
                Fix any missing or duplicate SR Numbers in Student Management, then click{' '}
                <strong>Retry Failed Accounts</strong>. Safe to retry without creating duplicates.
              </span>
              <button
                type="button"
                onClick={() => void handleRetryFailed()}
                disabled={provisioning}
                className="inline-flex items-center gap-1.5 rounded-lg bg-red-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-red-800 disabled:opacity-60"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>Retry Failed Accounts</span>
              </button>
            </div>
          )}
          <DataTable
            rows={failedResults}
            columns={failedColumns}
            rowKey={(r) => r.studentId}
            loading={provisioning}
            emptyTitle="No failed student accounts"
            emptyDescription="Every attempted student account was provisioned without errors."
          />
        </div>
      )}

      {activeTab === 'directory' && (
        <DataTable
          rows={filteredDirectory}
          columns={directoryColumns}
          rowKey={(s, idx) => String(s.id ?? idx)}
          loading={loading}
          error={error}
          onRetry={() => void loadData()}
          searchPlaceholder="Search by student name, SR number, or class..."
          searchValue={search}
          onSearchChange={setSearch}
          filterControls={
            <>
              <select
                value={directoryFilter}
                onChange={(e) =>
                  setDirectoryFilter(
                    e.target.value as 'all' | 'unlinked' | 'linked' | 'failed',
                  )
                }
                className="rounded-lg border border-erp-border bg-erp-surface px-3 py-2 text-sm text-erp-ink-2 focus:border-erp-accent focus:outline-none"
                aria-label="Filter by Auth link status"
              >
                <option value="all">All Students ({students.length})</option>
                <option value="unlinked">
                  Unlinked / Pending ({readiness.pendingUnlinkedCount})
                </option>
                <option value="linked">
                  Already Linked ({readiness.alreadyLinkedCount})
                </option>
                <option value="failed">Failed ({failedResults.length})</option>
              </select>
              <select
                value={classFilter}
                onChange={(e) => setClassFilter(e.target.value)}
                className="rounded-lg border border-erp-border bg-erp-surface px-3 py-2 text-sm text-erp-ink-2 focus:border-erp-accent focus:outline-none"
                aria-label="Filter by class"
              >
                <option value="all">All Classes</option>
                {classes.map((c) => (
                  <option key={String(c.id)} value={String(c.id)}>
                    {getClassLabel(c)}
                  </option>
                ))}
              </select>
            </>
          }
          emptyTitle="No students match the selected filter"
          emptyDescription="Adjust your search query or account status filter."
        />
      )}

      <ConfirmDialog
        open={confirmOpen}
        title="Provision Student Auth Accounts"
        description={`Create Supabase Auth accounts for ${readiness.pendingUnlinkedCount} existing student(s) where user_id is NULL? Each eligible student uses their SR Number as Login ID and First Name + SR Number as their initial password. Existing linked students and student records will remain untouched.`}
        confirmLabel="Create Student Accounts"
        variant="primary"
        loading={provisioning}
        onConfirm={handleBulkProvision}
        onCancel={() => setConfirmOpen(false)}
      />
    </div>
  );
}
