import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';
import { DataTable, type ColumnDef } from '../components/ui/DataTable';
import { ErrorBanner } from '../components/ui/ErrorBanner';
import { PageHeader } from '../components/ui/PageHeader';
import { StatusText } from '../components/ui/StatusText';
import { formatDate, formatDateTime, getDisplayName } from '../lib/erpHelpers';
import { formatSupabaseError, requireSupabase } from '../lib/supabase';
import type { ErpRow } from '../types/erp';

export function SickRoomView() {
  const [tab, setTab] = useState<'visits' | 'medicines' | 'issues'>('visits');
  const [visits, setVisits] = useState<ErpRow[]>([]);
  const [medicines, setMedicines] = useState<ErpRow[]>([]);
  const [issues, setIssues] = useState<ErpRow[]>([]);
  const [students, setStudents] = useState<ErpRow[]>([]);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const client = requireSupabase();
      const [vRes, mRes, iRes, sRes] = await Promise.all([
        client.from('sick_room_visits').select('*').order('created_at', { ascending: false }),
        client.from('medicines').select('*'),
        client.from('medicine_issues').select('*').order('created_at', { ascending: false }),
        client.from('students').select('*'),
      ]);

      if (vRes.error && mRes.error && iRes.error) {
        throw vRes.error;
      }

      setVisits(vRes.data ?? []);
      setMedicines(mRes.data ?? []);
      setIssues(iRes.data ?? []);
      setStudents(sRes.data ?? []);

      const firstErr = vRes.error ?? mRes.error ?? iRes.error;
      if (firstErr) {
        setError(formatSupabaseError(firstErr, 'read infirmary records'));
      }
    } catch (err) {
      setError(formatSupabaseError(err, 'load sick room and medicine inventory'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const studentMap = useMemo(() => new Map(students.map((s) => [String(s.id), s])), [students]);
  const medicineMap = useMemo(() => new Map(medicines.map((m) => [String(m.id), m])), [medicines]);

  const lowStockMedicines = useMemo(() => {
    return medicines.filter((m) => {
      const qty = Number(m.stock_quantity ?? m.quantity ?? m.stock ?? 0);
      const min = Number(m.min_stock_level ?? m.reorder_level ?? 10);
      return !Number.isNaN(qty) && qty <= min;
    });
  }, [medicines]);

  const filteredVisits = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return visits;
    return visits.filter((v) => {
      const st = studentMap.get(String(v.student_id));
      return `${st ? getDisplayName(st) : ''} ${v.reason ?? v.symptoms ?? ''} ${v.treatment ?? ''}`
        .toLowerCase()
        .includes(q);
    });
  }, [visits, search, studentMap]);

  const filteredMedicines = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return medicines;
    return medicines.filter((m) =>
      `${m.name ?? ''} ${m.batch_number ?? ''} ${m.category ?? ''}`.toLowerCase().includes(q),
    );
  }, [medicines, search]);

  const filteredIssues = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return issues;
    return issues.filter((i) => {
      const med = medicineMap.get(String(i.medicine_id));
      const st = studentMap.get(String(i.student_id));
      return `${med?.name ?? ''} ${st ? getDisplayName(st) : ''} ${i.notes ?? ''}`
        .toLowerCase()
        .includes(q);
    });
  }, [issues, search, medicineMap, studentMap]);

  const visitColumns: ColumnDef<ErpRow>[] = [
    {
      key: 'date',
      header: 'Visit Timestamp',
      render: (v) => (
        <span className="font-mono text-xs text-erp-ink-2 tabular-nums">
          {formatDateTime(v.visit_date ?? v.created_at)}
        </span>
      ),
    },
    {
      key: 'student',
      header: 'Student',
      render: (v) => {
        const st = studentMap.get(String(v.student_id));
        return <span className="font-medium text-erp-ink">{st ? getDisplayName(st) : `Student #${v.student_id}`}</span>;
      },
    },
    {
      key: 'reason',
      header: 'Symptoms / Reason',
      render: (v) => <span className="text-erp-ink-2">{v.reason ?? v.symptoms ?? '—'}</span>,
    },
    {
      key: 'treatment',
      header: 'Action / Treatment',
      render: (v) => <span className="text-erp-ink-2">{v.treatment ?? v.action_taken ?? '—'}</span>,
    },
  ];

  const medicineColumns: ColumnDef<ErpRow>[] = [
    {
      key: 'name',
      header: 'Medicine Name',
      render: (m) => (
        <div>
          <p className="font-medium text-erp-ink">{m.name ?? 'Unnamed'}</p>
          {m.batch_number && <p className="font-mono text-xs text-erp-muted">Batch: {m.batch_number}</p>}
        </div>
      ),
    },
    {
      key: 'stock',
      header: 'Stock Quantity',
      align: 'right',
      render: (m) => (
        <span className="font-mono font-medium tabular-nums">
          {m.stock_quantity ?? m.quantity ?? m.stock ?? 0} {m.unit ?? ''}
        </span>
      ),
    },
    {
      key: 'expiry',
      header: 'Expiry Date',
      render: (m) => (
        <span className="font-mono text-xs text-erp-ink-2 tabular-nums">
          {formatDate(m.expiry_date)}
        </span>
      ),
    },
    {
      key: 'alert',
      header: 'Inventory Alert',
      render: (m) => {
        const qty = Number(m.stock_quantity ?? m.quantity ?? m.stock ?? 0);
        const min = Number(m.min_stock_level ?? m.reorder_level ?? 10);
        const low = !Number.isNaN(qty) && qty <= min;
        return <StatusText label={low ? 'Low Stock' : 'Adequate'} tone={low ? 'danger' : 'success'} />;
      },
    },
  ];

  const issueColumns: ColumnDef<ErpRow>[] = [
    {
      key: 'date',
      header: 'Issued At',
      render: (i) => (
        <span className="font-mono text-xs text-erp-ink-2 tabular-nums">
          {formatDateTime(i.issued_at ?? i.created_at)}
        </span>
      ),
    },
    {
      key: 'medicine',
      header: 'Medicine',
      render: (i) => {
        const med = medicineMap.get(String(i.medicine_id));
        return <span className="font-medium text-erp-ink">{med?.name ?? `Medicine #${i.medicine_id}`}</span>;
      },
    },
    {
      key: 'student',
      header: 'Student',
      render: (i) => {
        const st = studentMap.get(String(i.student_id));
        return <span className="text-erp-ink-2">{st ? getDisplayName(st) : `Student #${i.student_id ?? '—'}`}</span>;
      },
    },
    {
      key: 'qty',
      header: 'Quantity Issued',
      align: 'right',
      render: (i) => (
        <span className="font-mono tabular-nums">{i.quantity ?? i.dosage ?? 1}</span>
      ),
    },
  ];

  return (
    <div>
      <PageHeader
        title="Sick Room & Infirmary"
        subtitle="Authorized medical visit records, medicine inventory, low-stock alerts, and dispensing logs."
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

      {lowStockMedicines.length > 0 && (
        <div className="mb-5 flex items-start gap-3 rounded-xl border border-amber-200 dark:border-amber-800/70 bg-amber-50 dark:bg-amber-950/45 px-4 py-3.5 text-sm text-amber-900 dark:text-amber-100">
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-700 dark:text-amber-300" />
          <div>
            <p className="font-semibold">
              Low-Stock Medicine Alert ({lowStockMedicines.length} item{lowStockMedicines.length > 1 ? 's' : ''})
            </p>
            <p className="mt-0.5 text-xs text-amber-800 dark:text-amber-200">
              Restock required for:{' '}
              {lowStockMedicines
                .map((m) => `${m.name ?? 'Medicine'} (${m.stock_quantity ?? m.quantity ?? 0})`)
                .join(', ')}
            </p>
          </div>
        </div>
      )}

      {error && (
        <div className="mb-4">
          <ErrorBanner message={error} onRetry={() => void loadData()} />
        </div>
      )}

      <div className="mb-5 flex items-center gap-1 rounded-lg border border-erp-border bg-erp-surface-2 p-1 w-fit">
        <button
          type="button"
          onClick={() => setTab('visits')}
          className={`rounded-md px-3.5 py-1.5 text-sm font-medium transition-colors whitespace-nowrap ${
            tab === 'visits' ? 'bg-erp-surface text-erp-ink shadow-sm' : 'text-erp-ink-2'
          }`}
        >
          Sick Room Visits ({visits.length})
        </button>
        <button
          type="button"
          onClick={() => setTab('medicines')}
          className={`rounded-md px-3.5 py-1.5 text-sm font-medium transition-colors whitespace-nowrap ${
            tab === 'medicines' ? 'bg-erp-surface text-erp-ink shadow-sm' : 'text-erp-ink-2'
          }`}
        >
          Medicine Inventory ({medicines.length})
        </button>
        <button
          type="button"
          onClick={() => setTab('issues')}
          className={`rounded-md px-3.5 py-1.5 text-sm font-medium transition-colors whitespace-nowrap ${
            tab === 'issues' ? 'bg-erp-surface text-erp-ink shadow-sm' : 'text-erp-ink-2'
          }`}
        >
          Medicine Issues ({issues.length})
        </button>
      </div>

      {tab === 'visits' && (
        <DataTable
          rows={filteredVisits}
          columns={visitColumns}
          rowKey={(v, i) => String(v.id ?? i)}
          loading={loading}
          searchValue={search}
          onSearchChange={setSearch}
          searchPlaceholder="Search student, symptoms, treatment..."
          emptyTitle="No sick room visits recorded"
        />
      )}
      {tab === 'medicines' && (
        <DataTable
          rows={filteredMedicines}
          columns={medicineColumns}
          rowKey={(m, i) => String(m.id ?? i)}
          loading={loading}
          searchValue={search}
          onSearchChange={setSearch}
          searchPlaceholder="Search medicine name or batch..."
          emptyTitle="No medicines in inventory"
        />
      )}
      {tab === 'issues' && (
        <DataTable
          rows={filteredIssues}
          columns={issueColumns}
          rowKey={(i, idx) => String(i.id ?? idx)}
          loading={loading}
          searchValue={search}
          onSearchChange={setSearch}
          searchPlaceholder="Search medicine or student..."
          emptyTitle="No medicine issues logged"
        />
      )}
    </div>
  );
}
