import { useCallback, useEffect, useMemo, useState } from 'react';
import { Check, RefreshCw, X } from 'lucide-react';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';
import { DataTable, type ColumnDef } from '../components/ui/DataTable';
import { ErrorBanner } from '../components/ui/ErrorBanner';
import { PageHeader } from '../components/ui/PageHeader';
import { StatusText, type StatusTone } from '../components/ui/StatusText';
import { useAuth } from '../context/AuthContext';
import { filterPayloadBySchema, formatDateTime, getDisplayName } from '../lib/erpHelpers';
import { formatSupabaseError, requireSupabase } from '../lib/supabase';
import type { ErpRow } from '../types/erp';

export function PinResetsView() {
  const { user, schema } = useAuth();
  const [requests, setRequests] = useState<ErpRow[]>([]);
  const [parents, setParents] = useState<ErpRow[]>([]);
  const [pins, setPins] = useState<ErpRow[]>([]);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionNotice, setActionNotice] = useState<string | null>(null);

  const [statusFilter, setStatusFilter] = useState<'all' | 'pending' | 'approved' | 'rejected'>('all');
  const [search, setSearch] = useState('');

  const [decisionTarget, setDecisionTarget] = useState<{
    row: ErpRow;
    decision: 'approved' | 'rejected';
  } | null>(null);
  const [processing, setProcessing] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const client = requireSupabase();
      const [reqRes, pRes, pinRes] = await Promise.all([
        client.from('parent_message_pin_reset_requests').select('*').order('created_at', { ascending: false }),
        client.from('parents').select('*'),
        client.from('parent_message_pins').select('*'),
      ]);
      if (reqRes.error) throw reqRes.error;
      setRequests(reqRes.data ?? []);
      setParents(pRes.data ?? []);
      setPins(pinRes.data ?? []);
    } catch (err) {
      setError(formatSupabaseError(err, 'load parent PIN reset requests'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const parentMap = useMemo(() => new Map(parents.map((p) => [String(p.id), p])), [parents]);
  const pinByParent = useMemo(() => {
    const m = new Map<string, ErpRow>();
    for (const p of pins) {
      if (p.parent_id) m.set(String(p.parent_id), p);
    }
    return m;
  }, [pins]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return requests.filter((r) => {
      const st = String(r.status ?? 'pending').toLowerCase();
      if (statusFilter !== 'all' && st !== statusFilter) return false;
      if (!q) return true;
      const p = parentMap.get(String(r.parent_id));
      return `${p ? getDisplayName(p) : ''} ${p?.email ?? ''} ${r.reason ?? ''} ${st}`
        .toLowerCase()
        .includes(q);
    });
  }, [requests, statusFilter, search, parentMap]);

  const handleDecision = async () => {
    if (!decisionTarget) return;
    setProcessing(true);
    setActionError(null);
    try {
      const client = requireSupabase();
      const payload = filterPayloadBySchema(
        'parent_message_pin_reset_requests',
        {
          status: decisionTarget.decision,
          reviewed_by: user?.id ?? null,
          reviewed_at: new Date().toISOString(),
        },
        schema,
      );

      const { error: err } = await client
        .from('parent_message_pin_reset_requests')
        .update(payload)
        .eq('id', decisionTarget.row.id);
      if (err) throw err;

      setActionNotice(
        `PIN reset request ${decisionTarget.decision}. The parent can now set a new 4-digit PIN upon login.`,
      );
      setDecisionTarget(null);
      await loadData();
    } catch (err) {
      setActionError(formatSupabaseError(err, 'review parent PIN reset request'));
    } finally {
      setProcessing(false);
    }
  };

  const toneForStatus = (st: string): StatusTone => {
    const s = st.toLowerCase();
    if (s === 'approved') return 'success';
    if (s === 'rejected') return 'danger';
    return 'warning';
  };

  const columns: ColumnDef<ErpRow>[] = [
    {
      key: 'requested',
      header: 'Requested At',
      sortable: true,
      sortValue: (r) => String(r.created_at ?? r.requested_at ?? ''),
      render: (r) => (
        <span className="font-mono text-xs text-erp-ink-2 tabular-nums">
          {formatDateTime(r.created_at ?? r.requested_at)}
        </span>
      ),
    },
    {
      key: 'parent',
      header: 'Parent Account',
      render: (r) => {
        const p = parentMap.get(String(r.parent_id));
        const pin = pinByParent.get(String(r.parent_id));
        return (
          <div>
            <p className="font-medium text-erp-ink">
              {p ? getDisplayName(p) : `Parent #${r.parent_id}`}
            </p>
            <p className="text-xs text-erp-muted">
              {p?.phone ?? p?.email ?? 'No contact info'} ·{' '}
              {pin ? 'Existing PIN record present' : 'No PIN record'}
            </p>
          </div>
        );
      },
    },
    {
      key: 'reason',
      header: 'Reason / Notes',
      render: (r) => (
        <span className="text-sm text-erp-ink-2">{r.reason ?? r.notes ?? 'Forgot 4-digit PIN'}</span>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      sortable: true,
      sortValue: (r) => String(r.status ?? 'pending'),
      render: (r) => {
        const st = String(r.status ?? 'pending');
        return (
          <StatusText
            label={st.replace(/^\w/, (c) => c.toUpperCase())}
            tone={toneForStatus(st)}
          />
        );
      },
    },
    {
      key: 'reviewed',
      header: 'Reviewed At',
      render: (r) => (
        <span className="font-mono text-xs text-erp-muted tabular-nums">
          {formatDateTime(r.reviewed_at)}
        </span>
      ),
    },
    {
      key: 'actions',
      header: 'Decision',
      align: 'right',
      render: (r) => {
        const isPending = String(r.status ?? 'pending').toLowerCase() === 'pending';
        if (!isPending) return <span className="text-xs text-erp-muted">Completed</span>;
        return (
          <div className="inline-flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setDecisionTarget({ row: r, decision: 'approved' })}
              className="inline-flex items-center gap-1 rounded-lg bg-erp-accent px-2.5 py-1 text-xs font-medium text-erp-accent-fg hover:bg-erp-accent-hover"
            >
              <Check className="h-3.5 w-3.5" />
              <span>Approve</span>
            </button>
            <button
              type="button"
              onClick={() => setDecisionTarget({ row: r, decision: 'rejected' })}
              className="inline-flex items-center gap-1 rounded-lg border border-red-200 dark:border-red-900/70 bg-erp-surface px-2.5 py-1 text-xs font-medium text-red-700 dark:text-red-300 hover:bg-red-50 dark:hover:bg-red-950/50"
            >
              <X className="h-3.5 w-3.5" />
              <span>Reject</span>
            </button>
          </div>
        );
      },
    },
  ];

  return (
    <div>
      <PageHeader
        title="Parent PIN Reset Requests"
        subtitle="Review pending 4-digit messaging PIN reset requests. Approved parents create a new 4-digit PIN directly."
        actions={
          <button
            type="button"
            onClick={() => void loadData()}
            className="inline-flex items-center gap-2 rounded-lg border border-erp-border bg-erp-surface px-4 py-2 text-sm font-medium text-erp-ink-2 hover:bg-erp-surface-hover whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
        }
      />

      {actionError && (
        <div className="mb-4">
          <ErrorBanner message={actionError} onDismiss={() => setActionError(null)} />
        </div>
      )}
      {actionNotice && (
        <div className="mb-4 rounded-xl border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50 dark:bg-emerald-950/45 px-4 py-3 text-sm text-emerald-900 dark:text-emerald-100">
          {actionNotice}
        </div>
      )}

      <DataTable
        rows={filtered}
        columns={columns}
        rowKey={(r, idx) => String(r.id ?? idx)}
        loading={loading}
        error={error}
        onRetry={() => void loadData()}
        searchPlaceholder="Search parent name or reason..."
        searchValue={search}
        onSearchChange={setSearch}
        filterControls={
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as any)}
            className="rounded-lg border border-erp-border bg-erp-surface px-3 py-2 text-sm text-erp-ink-2 focus:border-erp-accent focus:outline-none"
          >
            <option value="all">All Requests</option>
            <option value="pending">Pending Only</option>
            <option value="approved">Approved</option>
            <option value="rejected">Rejected</option>
          </select>
        }
        emptyTitle="No PIN reset requests"
        emptyDescription="No parent PIN reset requests match the selected filter."
      />

      <ConfirmDialog
        open={Boolean(decisionTarget)}
        title={
          decisionTarget?.decision === 'approved'
            ? 'Approve Parent PIN Reset'
            : 'Reject Parent PIN Reset'
        }
        description={
          decisionTarget?.decision === 'approved'
            ? 'Approving this request permits the parent to create a new 4-digit messaging PIN.'
            : 'Rejecting this request denies the PIN reset and logs the decision in request history.'
        }
        confirmLabel={decisionTarget?.decision === 'approved' ? 'Approve Request' : 'Reject Request'}
        variant={decisionTarget?.decision === 'rejected' ? 'danger' : 'primary'}
        loading={processing}
        onConfirm={handleDecision}
        onCancel={() => setDecisionTarget(null)}
      />
    </div>
  );
}
