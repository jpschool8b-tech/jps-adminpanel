import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';
import { DataTable, type ColumnDef } from '../components/ui/DataTable';
import { ErrorBanner } from '../components/ui/ErrorBanner';
import { Modal } from '../components/ui/Modal';
import { PageHeader } from '../components/ui/PageHeader';
import { StatusText } from '../components/ui/StatusText';
import { useAuth } from '../context/AuthContext';
import { filterPayloadBySchema, formatDate, getDisplayName, getIsActive } from '../lib/erpHelpers';
import { formatSupabaseError, requireSupabase } from '../lib/supabase';
import type { ErpRow } from '../types/erp';

export function ParliamentView() {
  const { schema } = useAuth();
  const [tab, setTab] = useState<'members' | 'responsibilities'>('members');
  const [members, setMembers] = useState<ErpRow[]>([]);
  const [responsibilities, setResponsibilities] = useState<ErpRow[]>([]);
  const [students, setStudents] = useState<ErpRow[]>([]);
  const [teachers, setTeachers] = useState<ErpRow[]>([]);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionNotice, setActionNotice] = useState<string | null>(null);

  const [memberModal, setMemberModal] = useState(false);
  const [memberForm, setMemberForm] = useState({
    student_id: '',
    position: '',
    house: '',
    academic_year: '',
  });

  const [respModal, setRespModal] = useState(false);
  const [respForm, setRespForm] = useState({
    title: '',
    description: '',
    assigned_to: '',
    due_date: '',
    status: 'pending',
  });

  const [saving, setSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<{
    table: 'parliament_members' | 'responsibilities';
    row: ErpRow;
  } | null>(null);
  const [deleting, setDeleting] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const client = requireSupabase();
      const [mRes, rRes, sRes, tRes] = await Promise.all([
        client.from('parliament_members').select('*'),
        client.from('responsibilities').select('*'),
        client.from('students').select('*'),
        client.from('teachers').select('*'),
      ]);
      if (mRes.error) throw mRes.error;
      if (rRes.error) throw rRes.error;
      setMembers(mRes.data ?? []);
      setResponsibilities(rRes.data ?? []);
      setStudents(sRes.data ?? []);
      setTeachers(tRes.data ?? []);
    } catch (err) {
      setError(formatSupabaseError(err, 'load parliament and responsibilities'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const studentMap = useMemo(() => new Map(students.map((s) => [String(s.id), s])), [students]);
  const teacherMap = useMemo(() => new Map(teachers.map((t) => [String(t.id), t])), [teachers]);

  const handleSaveMember = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setActionError(null);
    try {
      const client = requireSupabase();
      const payload = filterPayloadBySchema(
        'parliament_members',
        {
          student_id: memberForm.student_id,
          position: memberForm.position.trim(),
          role: memberForm.position.trim(),
          house: memberForm.house.trim() || null,
          academic_year: memberForm.academic_year.trim() || null,
          is_active: true,
        },
        schema,
      );
      const { error: err } = await client.from('parliament_members').insert(payload);
      if (err) throw err;
      setMemberModal(false);
      setActionNotice('Parliament member appointed.');
      await loadData();
    } catch (err) {
      setActionError(formatSupabaseError(err, 'add parliament member'));
    } finally {
      setSaving(false);
    }
  };

  const handleSaveResponsibility = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setActionError(null);
    try {
      const client = requireSupabase();
      const payload = filterPayloadBySchema(
        'responsibilities',
        {
          title: respForm.title.trim(),
          description: respForm.description.trim() || null,
          assigned_to: respForm.assigned_to || null,
          due_date: respForm.due_date || null,
          status: respForm.status,
        },
        schema,
      );
      const { error: err } = await client.from('responsibilities').insert(payload);
      if (err) throw err;
      setRespModal(false);
      setActionNotice('School responsibility assigned.');
      await loadData();
    } catch (err) {
      setActionError(formatSupabaseError(err, 'create responsibility'));
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    setActionError(null);
    try {
      const client = requireSupabase();
      const { error: err } = await client
        .from(deleteTarget.table)
        .delete()
        .eq('id', deleteTarget.row.id);
      if (err) throw err;
      setDeleteTarget(null);
      setActionNotice('Record removed.');
      await loadData();
    } catch (err) {
      setActionError(formatSupabaseError(err, 'delete record'));
    } finally {
      setDeleting(false);
    }
  };

  const memberColumns: ColumnDef<ErpRow>[] = [
    {
      key: 'student',
      header: 'Student',
      render: (m) => {
        const st = studentMap.get(String(m.student_id));
        return <span className="font-medium text-erp-ink">{st ? getDisplayName(st) : `Student #${m.student_id}`}</span>;
      },
    },
    {
      key: 'position',
      header: 'Parliament Position',
      render: (m) => <span className="font-medium text-erp-accent-text">{m.position ?? m.role ?? 'Member'}</span>,
    },
    {
      key: 'house',
      header: 'House / Council',
      render: (m) => <span className="text-erp-ink-2">{m.house ?? m.council ?? '—'}</span>,
    },
    {
      key: 'status',
      header: 'Status',
      render: (m) => (
        <StatusText label={getIsActive(m) ? 'Active' : 'Inactive'} tone={getIsActive(m) ? 'success' : 'neutral'} />
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (m) => (
        <button
          type="button"
          onClick={() => setDeleteTarget({ table: 'parliament_members', row: m })}
          className="rounded-lg p-1.5 text-erp-muted hover:bg-red-50 dark:hover:bg-red-950/50 hover:text-red-700 dark:hover:text-red-300"
          title="Remove member"
        >
          <Trash2 className="h-4 w-4" />
        </button>
      ),
    },
  ];

  const respColumns: ColumnDef<ErpRow>[] = [
    {
      key: 'title',
      header: 'Duty / Responsibility',
      render: (r) => (
        <div>
          <p className="font-medium text-erp-ink">{r.title ?? r.name ?? 'Duty'}</p>
          {r.description && <p className="text-xs text-erp-muted">{r.description}</p>}
        </div>
      ),
    },
    {
      key: 'assignee',
      header: 'Assigned To',
      render: (r) => {
        const t = teacherMap.get(String(r.assigned_to ?? r.teacher_id));
        const s = studentMap.get(String(r.assigned_to ?? r.student_id));
        return (
          <span className="text-erp-ink-2">
            {t ? getDisplayName(t) : s ? getDisplayName(s) : r.assigned_to ?? '—'}
          </span>
        );
      },
    },
    {
      key: 'due',
      header: 'Due Date',
      render: (r) => <span className="font-mono text-xs tabular-nums">{formatDate(r.due_date)}</span>,
    },
    {
      key: 'status',
      header: 'Status',
      render: (r) => {
        const st = String(r.status ?? 'pending').toLowerCase();
        return (
          <StatusText
            label={st.replace(/^\w/, (c) => c.toUpperCase())}
            tone={st === 'completed' ? 'success' : st === 'in_progress' ? 'info' : 'warning'}
          />
        );
      },
    },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (r) => (
        <button
          type="button"
          onClick={() => setDeleteTarget({ table: 'responsibilities', row: r })}
          className="rounded-lg p-1.5 text-erp-muted hover:bg-red-50 dark:hover:bg-red-950/50 hover:text-red-700 dark:hover:text-red-300"
          title="Delete responsibility"
        >
          <Trash2 className="h-4 w-4" />
        </button>
      ),
    },
  ];

  return (
    <div>
      <PageHeader
        title="Parliament & Responsibilities"
        subtitle="Manage student parliament council members and assigned campus duties."
        actions={
          <button
            type="button"
            onClick={() => (tab === 'members' ? setMemberModal(true) : setRespModal(true))}
            className="inline-flex items-center gap-2 rounded-lg bg-erp-accent px-4 py-2 text-sm font-medium text-erp-accent-fg hover:bg-erp-accent-hover whitespace-nowrap shrink-0"
          >
            <Plus className="h-4 w-4" />
            <span>{tab === 'members' ? 'Add Parliament Member' : 'Assign Responsibility'}</span>
          </button>
        }
      />

      <div className="mb-5 flex items-center gap-1 rounded-lg border border-erp-border bg-erp-surface-2 p-1 w-fit">
        <button
          type="button"
          onClick={() => setTab('members')}
          className={`rounded-md px-3.5 py-1.5 text-sm font-medium transition-colors whitespace-nowrap ${
            tab === 'members' ? 'bg-erp-surface text-erp-ink shadow-sm' : 'text-erp-ink-2'
          }`}
        >
          Parliament Members ({members.length})
        </button>
        <button
          type="button"
          onClick={() => setTab('responsibilities')}
          className={`rounded-md px-3.5 py-1.5 text-sm font-medium transition-colors whitespace-nowrap ${
            tab === 'responsibilities' ? 'bg-erp-surface text-erp-ink shadow-sm' : 'text-erp-ink-2'
          }`}
        >
          School Responsibilities ({responsibilities.length})
        </button>
      </div>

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
        rows={tab === 'members' ? members : responsibilities}
        columns={tab === 'members' ? memberColumns : respColumns}
        rowKey={(r, i) => String(r.id ?? i)}
        loading={loading}
        error={error}
        onRetry={() => void loadData()}
        emptyTitle={tab === 'members' ? 'No parliament members' : 'No responsibilities assigned'}
      />

      <Modal open={memberModal} title="Add Parliament Member" onClose={() => setMemberModal(false)}>
        <form onSubmit={handleSaveMember} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-erp-ink-2">Student *</label>
            <select required value={memberForm.student_id} onChange={(e) => setMemberForm({ ...memberForm, student_id: e.target.value })} className="mt-1 w-full rounded-lg border border-erp-border bg-erp-surface px-3 py-2 text-sm">
              <option value="">Select student</option>
              {students.filter((s) => getIsActive(s)).map((s) => <option key={String(s.id)} value={String(s.id)}>{getDisplayName(s)}</option>)}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-erp-ink-2">Position *</label>
            <input type="text" required value={memberForm.position} onChange={(e) => setMemberForm({ ...memberForm, position: e.target.value })} placeholder="e.g. Head Boy / Sports Captain" className="mt-1 w-full rounded-lg border border-erp-border px-3 py-2 text-sm" />
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-erp-ink-2">House / Wing</label>
              <input type="text" value={memberForm.house} onChange={(e) => setMemberForm({ ...memberForm, house: e.target.value })} className="mt-1 w-full rounded-lg border border-erp-border px-3 py-2 text-sm" />
            </div>
            <div>
              <label className="block text-xs font-medium text-erp-ink-2">Academic Year</label>
              <input type="text" value={memberForm.academic_year} onChange={(e) => setMemberForm({ ...memberForm, academic_year: e.target.value })} className="mt-1 w-full rounded-lg border border-erp-border px-3 py-2 text-sm" />
            </div>
          </div>
          <div className="flex justify-end gap-3 border-t border-erp-border-subtle pt-4">
            <button type="button" onClick={() => setMemberModal(false)} className="rounded-lg border border-erp-border px-4 py-2 text-sm font-medium text-erp-ink-2">Cancel</button>
            <button type="submit" disabled={saving} className="rounded-lg bg-erp-accent px-4 py-2 text-sm font-medium text-erp-accent-fg">Save Member</button>
          </div>
        </form>
      </Modal>

      <Modal open={respModal} title="Assign School Responsibility" onClose={() => setRespModal(false)}>
        <form onSubmit={handleSaveResponsibility} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-erp-ink-2">Title *</label>
            <input type="text" required value={respForm.title} onChange={(e) => setRespForm({ ...respForm, title: e.target.value })} className="mt-1 w-full rounded-lg border border-erp-border px-3 py-2 text-sm" />
          </div>
          <div>
            <label className="block text-xs font-medium text-erp-ink-2">Description</label>
            <textarea rows={2} value={respForm.description} onChange={(e) => setRespForm({ ...respForm, description: e.target.value })} className="mt-1 w-full rounded-lg border border-erp-border px-3 py-2 text-sm" />
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-erp-ink-2">Due Date</label>
              <input type="date" value={respForm.due_date} onChange={(e) => setRespForm({ ...respForm, due_date: e.target.value })} className="mt-1 w-full rounded-lg border border-erp-border px-3 py-2 text-sm" />
            </div>
            <div>
              <label className="block text-xs font-medium text-erp-ink-2">Status</label>
              <select value={respForm.status} onChange={(e) => setRespForm({ ...respForm, status: e.target.value })} className="mt-1 w-full rounded-lg border border-erp-border bg-erp-surface px-3 py-2 text-sm">
                <option value="pending">Pending</option>
                <option value="in_progress">In Progress</option>
                <option value="completed">Completed</option>
              </select>
            </div>
          </div>
          <div className="flex justify-end gap-3 border-t border-erp-border-subtle pt-4">
            <button type="button" onClick={() => setRespModal(false)} className="rounded-lg border border-erp-border px-4 py-2 text-sm font-medium text-erp-ink-2">Cancel</button>
            <button type="submit" disabled={saving} className="rounded-lg bg-erp-accent px-4 py-2 text-sm font-medium text-erp-accent-fg">Save Duty</button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Confirm Removal"
        description="Remove this record from Supabase?"
        confirmLabel="Remove"
        variant="danger"
        loading={deleting}
        onConfirm={handleDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
