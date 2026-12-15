import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { Edit3, Plus, Trash2 } from 'lucide-react';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';
import { DataTable, type ColumnDef } from '../components/ui/DataTable';
import { ErrorBanner } from '../components/ui/ErrorBanner';
import { Modal } from '../components/ui/Modal';
import { PageHeader } from '../components/ui/PageHeader';
import { StatusText } from '../components/ui/StatusText';
import { useAuth } from '../context/AuthContext';
import {
  filterPayloadBySchema,
  formatDate,
  getClassLabel,
  getDisplayName,
} from '../lib/erpHelpers';
import { formatSupabaseError, requireSupabase } from '../lib/supabase';
import type { ErpRow } from '../types/erp';

export function HomeworkView() {
  const { schema } = useAuth();
  const [homework, setHomework] = useState<ErpRow[]>([]);
  const [classes, setClasses] = useState<ErpRow[]>([]);
  const [subjects, setSubjects] = useState<ErpRow[]>([]);
  const [teachers, setTeachers] = useState<ErpRow[]>([]);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionNotice, setActionNotice] = useState<string | null>(null);

  const [search, setSearch] = useState('');
  const [classFilter, setClassFilter] = useState('all');
  const [subjectFilter, setSubjectFilter] = useState('all');
  const [teacherFilter, setTeacherFilter] = useState('all');

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<ErpRow | null>(null);
  const [saving, setSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<ErpRow | null>(null);
  const [deleting, setDeleting] = useState(false);

  const [form, setForm] = useState({
    title: '',
    description: '',
    class_id: '',
    subject_id: '',
    teacher_id: '',
    due_date: '',
    status: 'active',
  });

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const client = requireSupabase();
      const [hRes, cRes, sRes, tRes] = await Promise.all([
        client.from('homework').select('*'),
        client.from('classes').select('*'),
        client.from('subjects').select('*'),
        client.from('teachers').select('*'),
      ]);
      if (hRes.error) throw hRes.error;
      setHomework(hRes.data ?? []);
      setClasses(cRes.data ?? []);
      setSubjects(sRes.data ?? []);
      setTeachers(tRes.data ?? []);
    } catch (err) {
      setError(formatSupabaseError(err, 'load homework records'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const classMap = useMemo(() => new Map(classes.map((c) => [String(c.id), c])), [classes]);
  const subjectMap = useMemo(() => new Map(subjects.map((s) => [String(s.id), s])), [subjects]);
  const teacherMap = useMemo(() => new Map(teachers.map((t) => [String(t.id), t])), [teachers]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return homework.filter((hw) => {
      if (classFilter !== 'all' && String(hw.class_id ?? '') !== classFilter) return false;
      if (subjectFilter !== 'all' && String(hw.subject_id ?? '') !== subjectFilter) return false;
      if (teacherFilter !== 'all' && String(hw.teacher_id ?? '') !== teacherFilter) return false;
      if (!q) return true;
      return `${hw.title ?? ''} ${hw.description ?? ''}`.toLowerCase().includes(q);
    });
  }, [homework, classFilter, subjectFilter, teacherFilter, search]);

  const openAdd = () => {
    setEditing(null);
    setActionError(null);
    setForm({
      title: '',
      description: '',
      class_id: '',
      subject_id: '',
      teacher_id: '',
      due_date: '',
      status: 'active',
    });
    setModalOpen(true);
  };

  const openEdit = (hw: ErpRow) => {
    setEditing(hw);
    setActionError(null);
    setForm({
      title: String(hw.title ?? ''),
      description: String(hw.description ?? hw.instructions ?? ''),
      class_id: String(hw.class_id ?? ''),
      subject_id: String(hw.subject_id ?? ''),
      teacher_id: String(hw.teacher_id ?? ''),
      due_date: String(hw.due_date ?? hw.submission_date ?? '').slice(0, 10),
      status: String(hw.status ?? 'active'),
    });
    setModalOpen(true);
  };

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    setActionError(null);
    if (!form.title.trim()) {
      setActionError('Homework title is required.');
      return;
    }

    setSaving(true);
    try {
      const client = requireSupabase();
      const payload = filterPayloadBySchema(
        'homework',
        {
          title: form.title.trim(),
          description: form.description.trim() || null,
          instructions: form.description.trim() || null,
          class_id: form.class_id || null,
          subject_id: form.subject_id || null,
          teacher_id: form.teacher_id || null,
          due_date: form.due_date || null,
          submission_date: form.due_date || null,
          status: form.status,
        },
        schema,
      );

      if (editing) {
        const { error: err } = await client.from('homework').update(payload).eq('id', editing.id);
        if (err) throw err;
        setActionNotice('Homework assignment updated.');
      } else {
        const { error: err } = await client.from('homework').insert(payload);
        if (err) throw err;
        setActionNotice('Homework assignment created.');
      }
      setModalOpen(false);
      await loadData();
    } catch (err) {
      setActionError(formatSupabaseError(err, 'save homework'));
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
      const { error: err } = await client.from('homework').delete().eq('id', deleteTarget.id);
      if (err) throw err;
      setDeleteTarget(null);
      setActionNotice('Homework entry deleted.');
      await loadData();
    } catch (err) {
      setActionError(formatSupabaseError(err, 'delete homework'));
    } finally {
      setDeleting(false);
    }
  };

  const columns: ColumnDef<ErpRow>[] = [
    {
      key: 'title',
      header: 'Assignment',
      sortable: true,
      sortValue: (h) => String(h.title ?? ''),
      render: (h) => (
        <div className="max-w-md">
          <p className="font-medium text-erp-ink">{h.title ?? 'Untitled Homework'}</p>
          {(h.description || h.instructions) && (
            <p className="truncate text-xs text-erp-muted">{h.description ?? h.instructions}</p>
          )}
        </div>
      ),
    },
    {
      key: 'class',
      header: 'Class',
      render: (h) => (
        <span className="text-erp-ink-2">
          {h.class_id ? getClassLabel(classMap.get(String(h.class_id))) : '—'}
        </span>
      ),
    },
    {
      key: 'subject',
      header: 'Subject',
      render: (h) => {
        const sub = subjectMap.get(String(h.subject_id));
        return <span className="text-erp-ink-2">{sub?.name ?? sub?.subject_name ?? '—'}</span>;
      },
    },
    {
      key: 'teacher',
      header: 'Assigned By',
      render: (h) => {
        const t = teacherMap.get(String(h.teacher_id));
        return <span className="text-erp-ink-2">{t ? getDisplayName(t) : '—'}</span>;
      },
    },
    {
      key: 'due',
      header: 'Due Date',
      sortable: true,
      sortValue: (h) => String(h.due_date ?? h.submission_date ?? ''),
      render: (h) => (
        <span className="font-mono text-xs text-erp-ink-2 tabular-nums">
          {formatDate(h.due_date ?? h.submission_date)}
        </span>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (h) => {
        const st = String(h.status ?? 'active').toLowerCase();
        return (
          <StatusText
            label={st.replace(/^\w/, (c) => c.toUpperCase())}
            tone={st === 'completed' || st === 'closed' ? 'success' : 'info'}
          />
        );
      },
    },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (h) => (
        <div className="inline-flex items-center gap-1">
          <button
            type="button"
            onClick={() => openEdit(h)}
            className="rounded-lg p-1.5 text-erp-muted hover:bg-erp-surface-hover hover:text-erp-accent-text"
            title="Edit homework"
          >
            <Edit3 className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => setDeleteTarget(h)}
            className="rounded-lg p-1.5 text-erp-muted hover:bg-red-50 dark:hover:bg-red-950/50 hover:text-red-700 dark:hover:text-red-300"
            title="Delete homework"
          >
            <Trash2 className="h-4 w-4" />
          </button>
        </div>
      ),
    },
  ];

  return (
    <div>
      <PageHeader
        title="Homework Management"
        subtitle="Filter assignments by class, subject, and teacher, with RLS-enforced management."
        actions={
          <button
            type="button"
            onClick={openAdd}
            className="inline-flex items-center gap-2 rounded-lg bg-erp-accent px-4 py-2 text-sm font-medium text-erp-accent-fg hover:bg-erp-accent-hover whitespace-nowrap shrink-0"
          >
            <Plus className="h-4 w-4" />
            <span>Assign Homework</span>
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
        rowKey={(h, idx) => String(h.id ?? idx)}
        loading={loading}
        error={error}
        onRetry={() => void loadData()}
        searchPlaceholder="Search homework title or instructions..."
        searchValue={search}
        onSearchChange={setSearch}
        filterControls={
          <>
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
              value={subjectFilter}
              onChange={(e) => setSubjectFilter(e.target.value)}
              className="rounded-lg border border-erp-border bg-erp-surface px-3 py-2 text-sm text-erp-ink-2 focus:border-erp-accent focus:outline-none"
            >
              <option value="all">All Subjects</option>
              {subjects.map((s) => (
                <option key={String(s.id)} value={String(s.id)}>
                  {s.name ?? s.subject_name}
                </option>
              ))}
            </select>
            <select
              value={teacherFilter}
              onChange={(e) => setTeacherFilter(e.target.value)}
              className="rounded-lg border border-erp-border bg-erp-surface px-3 py-2 text-sm text-erp-ink-2 focus:border-erp-accent focus:outline-none"
            >
              <option value="all">All Teachers</option>
              {teachers.map((t) => (
                <option key={String(t.id)} value={String(t.id)}>
                  {getDisplayName(t)}
                </option>
              ))}
            </select>
          </>
        }
        emptyTitle="No homework found"
        emptyDescription="No homework assignments match the active filters."
      />

      <Modal
        open={modalOpen}
        title={editing ? 'Edit Homework' : 'Assign Homework'}
        onClose={() => setModalOpen(false)}
      >
        <form onSubmit={handleSave} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-erp-ink-2">Title *</label>
            <input
              type="text"
              required
              value={form.title}
              onChange={(e) => setForm({ ...form, title: e.target.value })}
              className="mt-1 w-full rounded-lg border border-erp-border px-3 py-2 text-sm focus:border-erp-accent focus:outline-none"
            />
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-medium text-erp-ink-2">Class</label>
              <select
                value={form.class_id}
                onChange={(e) => setForm({ ...form, class_id: e.target.value })}
                className="mt-1 w-full rounded-lg border border-erp-border bg-erp-surface px-3 py-2 text-sm focus:border-erp-accent focus:outline-none"
              >
                <option value="">Select class</option>
                {classes.map((c) => (
                  <option key={String(c.id)} value={String(c.id)}>
                    {getClassLabel(c)}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-erp-ink-2">Subject</label>
              <select
                value={form.subject_id}
                onChange={(e) => setForm({ ...form, subject_id: e.target.value })}
                className="mt-1 w-full rounded-lg border border-erp-border bg-erp-surface px-3 py-2 text-sm focus:border-erp-accent focus:outline-none"
              >
                <option value="">Select subject</option>
                {subjects.map((s) => (
                  <option key={String(s.id)} value={String(s.id)}>
                    {s.name ?? s.subject_name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-erp-ink-2">Teacher</label>
              <select
                value={form.teacher_id}
                onChange={(e) => setForm({ ...form, teacher_id: e.target.value })}
                className="mt-1 w-full rounded-lg border border-erp-border bg-erp-surface px-3 py-2 text-sm focus:border-erp-accent focus:outline-none"
              >
                <option value="">Select teacher</option>
                {teachers.map((t) => (
                  <option key={String(t.id)} value={String(t.id)}>
                    {getDisplayName(t)}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-erp-ink-2">Due Date</label>
              <input
                type="date"
                value={form.due_date}
                onChange={(e) => setForm({ ...form, due_date: e.target.value })}
                className="mt-1 w-full rounded-lg border border-erp-border px-3 py-2 text-sm focus:border-erp-accent focus:outline-none"
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-erp-ink-2">Instructions</label>
            <textarea
              rows={3}
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
              className="mt-1 w-full rounded-lg border border-erp-border px-3 py-2 text-sm focus:border-erp-accent focus:outline-none"
            />
          </div>
          <div className="flex justify-end gap-3 border-t border-erp-border-subtle pt-4">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="rounded-lg border border-erp-border bg-erp-surface px-4 py-2 text-sm font-medium text-erp-ink-2 hover:bg-erp-surface-hover"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-lg bg-erp-accent px-4 py-2 text-sm font-medium text-erp-accent-fg hover:bg-erp-accent-hover disabled:opacity-60"
            >
              {saving ? 'Saving...' : editing ? 'Save Changes' : 'Create Homework'}
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete Homework Assignment"
        description={`Delete "${deleteTarget?.title ?? 'this homework'}" permanently?`}
        confirmLabel="Delete"
        variant="danger"
        loading={deleting}
        onConfirm={handleDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
