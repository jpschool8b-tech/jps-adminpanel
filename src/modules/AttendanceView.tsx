import { useCallback, useEffect, useMemo, useState } from 'react';
import { Download, Edit3 } from 'lucide-react';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';
import { DataTable, type ColumnDef } from '../components/ui/DataTable';
import { ErrorBanner } from '../components/ui/ErrorBanner';
import { PageHeader } from '../components/ui/PageHeader';
import { StatusText, type StatusTone } from '../components/ui/StatusText';
import { useAuth } from '../context/AuthContext';
import { downloadCsv } from '../lib/csv';
import {
  filterPayloadBySchema,
  formatDate,
  getClassLabel,
  getDisplayName,
  getTodayIsoDate,
} from '../lib/erpHelpers';
import { formatSupabaseError, requireSupabase } from '../lib/supabase';
import type { ErpRow } from '../types/erp';

export function AttendanceView() {
  const { schema } = useAuth();
  const [records, setRecords] = useState<ErpRow[]>([]);
  const [students, setStudents] = useState<ErpRow[]>([]);
  const [classes, setClasses] = useState<ErpRow[]>([]);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionNotice, setActionNotice] = useState<string | null>(null);

  const [viewMode, setViewMode] = useState<'daily' | 'history'>('daily');
  const [selectedDate, setSelectedDate] = useState(getTodayIsoDate());
  const [classFilter, setClassFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'present' | 'absent' | 'late'>('all');
  const [search, setSearch] = useState('');

  const [pendingChange, setPendingChange] = useState<{
    record: ErpRow;
    nextStatus: 'present' | 'absent' | 'late';
  } | null>(null);
  const [updating, setUpdating] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const client = requireSupabase();
      const [attRes, stuRes, clsRes] = await Promise.all([
        client.from('attendance').select('*'),
        client.from('students').select('*'),
        client.from('classes').select('*'),
      ]);
      if (attRes.error) throw attRes.error;
      setRecords(attRes.data ?? []);
      setStudents(stuRes.data ?? []);
      setClasses(clsRes.data ?? []);
    } catch (err) {
      setError(formatSupabaseError(err, 'load attendance records'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const studentMap = useMemo(() => {
    const m = new Map<string, ErpRow>();
    for (const s of students) m.set(String(s.id), s);
    return m;
  }, [students]);

  const classMap = useMemo(() => {
    const m = new Map<string, ErpRow>();
    for (const c of classes) m.set(String(c.id), c);
    return m;
  }, [classes]);

  const filteredRecords = useMemo(() => {
    const q = search.trim().toLowerCase();
    return records
      .filter((r) => {
        const recDate = String(r.date ?? r.attendance_date ?? r.created_at ?? '').slice(0, 10);
        if (viewMode === 'daily' && selectedDate && recDate !== selectedDate) return false;

        const student = studentMap.get(String(r.student_id));
        const cid = String(r.class_id ?? student?.class_id ?? '');
        if (classFilter !== 'all' && cid !== classFilter) return false;

        const st = String(r.status ?? '').toLowerCase();
        if (statusFilter !== 'all' && st !== statusFilter) return false;

        if (!q) return true;
        const name = student ? getDisplayName(student) : '';
        const adm = student?.admission_number ?? '';
        return `${name} ${adm} ${recDate} ${st}`.toLowerCase().includes(q);
      })
      .sort((a, b) =>
        String(b.date ?? b.attendance_date ?? b.created_at ?? '').localeCompare(
          String(a.date ?? a.attendance_date ?? a.created_at ?? ''),
        ),
      );
  }, [records, viewMode, selectedDate, classFilter, statusFilter, search, studentMap]);

  const summary = useMemo(() => {
    let present = 0;
    let absent = 0;
    let late = 0;
    for (const r of filteredRecords) {
      const s = String(r.status ?? '').toLowerCase();
      if (s === 'present') present++;
      else if (s === 'absent') absent++;
      else if (s === 'late') late++;
    }
    return { present, absent, late, total: filteredRecords.length };
  }, [filteredRecords]);

  const confirmCorrection = async () => {
    if (!pendingChange) return;
    setUpdating(true);
    setActionError(null);
    try {
      const client = requireSupabase();
      const payload = filterPayloadBySchema(
        'attendance',
        { status: pendingChange.nextStatus },
        schema,
      );
      const { error: err } = await client
        .from('attendance')
        .update(payload)
        .eq('id', pendingChange.record.id);
      if (err) throw err;
      setActionNotice(`Attendance updated to "${pendingChange.nextStatus}".`);
      setPendingChange(null);
      await loadData();
    } catch (err) {
      setActionError(formatSupabaseError(err, 'correct attendance status'));
    } finally {
      setUpdating(false);
    }
  };

  const handleExport = () => {
    const headers = ['date', 'student_name', 'admission_number', 'class', 'status', 'remarks'];
    const rows = filteredRecords.map((r) => {
      const stu = studentMap.get(String(r.student_id));
      const cid = String(r.class_id ?? stu?.class_id ?? '');
      return [
        String(r.date ?? r.attendance_date ?? r.created_at ?? '').slice(0, 10),
        stu ? getDisplayName(stu) : String(r.student_id ?? ''),
        stu?.admission_number ?? '',
        cid ? getClassLabel(classMap.get(cid)) : '',
        r.status ?? '',
        r.remarks ?? r.notes ?? '',
      ];
    });
    downloadCsv(`attendance_${viewMode}_${selectedDate}.csv`, headers, rows);
  };

  const toneForStatus = (status: string): StatusTone => {
    const s = status.toLowerCase();
    if (s === 'present') return 'success';
    if (s === 'late') return 'warning';
    if (s === 'absent') return 'danger';
    return 'neutral';
  };

  const columns: ColumnDef<ErpRow>[] = [
    {
      key: 'date',
      header: 'Date',
      sortable: true,
      sortValue: (r) => String(r.date ?? r.attendance_date ?? ''),
      render: (r) => (
        <span className="font-mono text-xs text-erp-ink-2 tabular-nums">
          {formatDate(r.date ?? r.attendance_date ?? r.created_at)}
        </span>
      ),
    },
    {
      key: 'student',
      header: 'Student',
      sortable: true,
      sortValue: (r) => {
        const s = studentMap.get(String(r.student_id));
        return s ? getDisplayName(s) : '';
      },
      render: (r) => {
        const stu = studentMap.get(String(r.student_id));
        return (
          <div>
            <p className="font-medium text-erp-ink">
              {stu ? getDisplayName(stu) : `Student #${r.student_id}`}
            </p>
            {stu?.admission_number && (
              <p className="font-mono text-xs text-erp-muted tabular-nums">
                {stu.admission_number}
              </p>
            )}
          </div>
        );
      },
    },
    {
      key: 'class',
      header: 'Class & Section',
      render: (r) => {
        const stu = studentMap.get(String(r.student_id));
        const cid = String(r.class_id ?? stu?.class_id ?? '');
        return (
          <span className="text-erp-ink-2">
            {cid ? getClassLabel(classMap.get(cid)) : '—'}
          </span>
        );
      },
    },
    {
      key: 'status',
      header: 'Status',
      sortable: true,
      sortValue: (r) => String(r.status ?? ''),
      render: (r) => (
        <StatusText
          label={String(r.status ?? 'Unknown').replace(/^\w/, (c) => c.toUpperCase())}
          tone={toneForStatus(String(r.status ?? ''))}
        />
      ),
    },
    {
      key: 'correct',
      header: 'Admin Correction',
      align: 'right',
      render: (r) => {
        const cur = String(r.status ?? '').toLowerCase();
        return (
          <div className="inline-flex items-center gap-1">
            {(['present', 'absent', 'late'] as const).map((next) => (
              <button
                key={next}
                type="button"
                disabled={cur === next}
                onClick={() => setPendingChange({ record: r, nextStatus: next })}
                className={`rounded-md border px-2 py-1 text-xs font-medium capitalize transition-colors ${
                  cur === next
                    ? 'border-erp-accent bg-erp-accent text-erp-accent-fg'
                    : 'border-erp-border bg-erp-surface text-erp-ink-2 hover:bg-erp-surface-hover'
                }`}
                title={`Mark ${next}`}
              >
                {next}
              </button>
            ))}
          </div>
        );
      },
    },
  ];

  return (
    <div>
      <PageHeader
        title="Attendance Management"
        subtitle="Inspect daily attendance, review history, make authorized corrections, and export reports."
        actions={
          <button
            type="button"
            onClick={handleExport}
            className="inline-flex items-center gap-2 rounded-lg border border-erp-border bg-erp-surface px-4 py-2 text-sm font-medium text-erp-ink-2 hover:bg-erp-surface-hover whitespace-nowrap shrink-0"
          >
            <Download className="h-4 w-4" />
            <span>Export Report CSV</span>
          </button>
        }
      />

      <div className="mb-5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-1 rounded-lg border border-erp-border bg-erp-surface-2 p-1">
          <button
            type="button"
            onClick={() => setViewMode('daily')}
            className={`rounded-md px-3.5 py-1.5 text-sm font-medium transition-colors whitespace-nowrap ${
              viewMode === 'daily' ? 'bg-erp-surface text-erp-ink shadow-sm' : 'text-erp-ink-2'
            }`}
          >
            Daily Register
          </button>
          <button
            type="button"
            onClick={() => setViewMode('history')}
            className={`rounded-md px-3.5 py-1.5 text-sm font-medium transition-colors whitespace-nowrap ${
              viewMode === 'history' ? 'bg-erp-surface text-erp-ink shadow-sm' : 'text-erp-ink-2'
            }`}
          >
            Attendance History
          </button>
        </div>

        <div className="flex items-center gap-6 text-sm">
          <div>
            <span className="text-erp-muted">Present: </span>
            <span className="font-mono font-semibold text-emerald-700 dark:text-emerald-300 tabular-nums">
              {summary.present}
            </span>
          </div>
          <div>
            <span className="text-erp-muted">Absent: </span>
            <span className="font-mono font-semibold text-red-700 dark:text-red-300 tabular-nums">
              {summary.absent}
            </span>
          </div>
          <div>
            <span className="text-erp-muted">Late: </span>
            <span className="font-mono font-semibold text-amber-700 dark:text-amber-300 tabular-nums">
              {summary.late}
            </span>
          </div>
          <div>
            <span className="text-erp-muted">Total: </span>
            <span className="font-mono font-semibold text-erp-ink tabular-nums">
              {summary.total}
            </span>
          </div>
        </div>
      </div>

      {actionError && (
        <div className="mb-4">
          <ErrorBanner message={actionError} onDismiss={() => setActionError(null)} />
        </div>
      )}
      {actionNotice && (
        <div className="mb-4 rounded-xl border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50 dark:bg-emerald-950/45 px-4 py-3 text-sm text-emerald-900 dark:text-emerald-100">
          <Edit3 className="mr-1.5 inline h-4 w-4" />
          {actionNotice}
        </div>
      )}

      <DataTable
        rows={filteredRecords}
        columns={columns}
        rowKey={(r, idx) => String(r.id ?? idx)}
        loading={loading}
        error={error}
        onRetry={() => void loadData()}
        searchPlaceholder="Search student name or admission no..."
        searchValue={search}
        onSearchChange={setSearch}
        filterControls={
          <>
            {viewMode === 'daily' && (
              <input
                type="date"
                value={selectedDate}
                onChange={(e) => setSelectedDate(e.target.value)}
                className="rounded-lg border border-erp-border bg-erp-surface px-3 py-2 text-sm text-erp-ink-2 focus:border-erp-accent focus:outline-none"
                aria-label="Attendance date"
              />
            )}
            <select
              value={classFilter}
              onChange={(e) => setClassFilter(e.target.value)}
              className="rounded-lg border border-erp-border bg-erp-surface px-3 py-2 text-sm text-erp-ink-2 focus:border-erp-accent focus:outline-none"
            >
              <option value="all">All Classes</option>
              {classes.map((c) => (
                <option key={String(c.id)} value={String(c.id)}>
                  {getClassLabel(c)}
                </option>
              ))}
            </select>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as any)}
              className="rounded-lg border border-erp-border bg-erp-surface px-3 py-2 text-sm text-erp-ink-2 focus:border-erp-accent focus:outline-none"
            >
              <option value="all">All Statuses</option>
              <option value="present">Present</option>
              <option value="absent">Absent</option>
              <option value="late">Late</option>
            </select>
          </>
        }
        emptyTitle="No attendance entries found"
        emptyDescription="No attendance records exist for the selected date and filters."
      />

      <ConfirmDialog
        open={Boolean(pendingChange)}
        title="Confirm Attendance Correction"
        description={
          pendingChange
            ? `Update attendance status for ${
                getDisplayName(studentMap.get(String(pendingChange.record.student_id)))
              } to "${pendingChange.nextStatus}"?`
            : ''
        }
        confirmLabel="Update Status"
        loading={updating}
        onConfirm={confirmCorrection}
        onCancel={() => setPendingChange(null)}
      />
    </div>
  );
}
