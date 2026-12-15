import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { Briefcase, Edit3, Plus, Power, Shield } from 'lucide-react';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';
import { DataTable, type ColumnDef } from '../components/ui/DataTable';
import { ErrorBanner } from '../components/ui/ErrorBanner';
import { Modal } from '../components/ui/Modal';
import { PageHeader } from '../components/ui/PageHeader';
import { StatusText } from '../components/ui/StatusText';
import { useAuth } from '../context/AuthContext';
import {
  filterPayloadBySchema,
  getClassLabel,
  getDisplayName,
  getIsActive,
} from '../lib/erpHelpers';
import {
  isClassTeacherAssignmentRow,
  syncSingleClassTeacher,
} from '../lib/classTeacherUtils';
import { formatSupabaseError, requireSupabase } from '../lib/supabase';
import {
  buildTeacherMutationPayload,
  formatTeacherLoginId,
  generateNextTeacherCode,
  getTeacherCode,
  type TeacherFormState,
} from '../lib/teacherUtils';
import type { ErpRow } from '../types/erp';

interface TeachersViewProps {
  initialSearch?: string;
}

export function TeachersView({ initialSearch = '' }: TeachersViewProps) {
  const { schema } = useAuth();
  const [teachers, setTeachers] = useState<ErpRow[]>([]);
  const [classes, setClasses] = useState<ErpRow[]>([]);
  const [assignments, setAssignments] = useState<ErpRow[]>([]);
  const [timetable, setTimetable] = useState<ErpRow[]>([]);
  const [subjects, setSubjects] = useState<ErpRow[]>([]);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionNotice, setActionNotice] = useState<string | null>(null);

  const [search, setSearch] = useState(initialSearch);
  const [roleFilter, setRoleFilter] = useState<'all' | 'class_teacher' | 'subject_teacher'>('all');

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<ErpRow | null>(null);
  const [saving, setSaving] = useState(false);

  const [workloadTeacher, setWorkloadTeacher] = useState<ErpRow | null>(null);
  const [assignClassId, setAssignClassId] = useState('');
  const [assigning, setAssigning] = useState(false);

  const [toggleTarget, setToggleTarget] = useState<ErpRow | null>(null);
  const [toggling, setToggling] = useState(false);

  const [form, setForm] = useState<TeacherFormState>({
    full_name: '',
    email: '',
    phone: '',
    specialization: '',
    is_active: true,
  });

  useEffect(() => {
    if (initialSearch) setSearch(initialSearch);
  }, [initialSearch]);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const client = requireSupabase();
      const [tRes, cRes, aRes, ttRes, subRes] = await Promise.all([
        client.from('teachers').select('*'),
        client.from('classes').select('*'),
        client.from('class_teacher_assignments').select('*'),
        client.from('timetable').select('*'),
        client.from('subjects').select('*'),
      ]);

      if (tRes.error) throw tRes.error;
      setTeachers(tRes.data ?? []);
      setClasses(cRes.data ?? []);
      setAssignments(aRes.data ?? []);
      setTimetable(ttRes.data ?? []);
      setSubjects(subRes.data ?? []);
    } catch (err) {
      setError(formatSupabaseError(err, 'load teacher directory'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const classMap = useMemo(() => {
    const m = new Map<string, ErpRow>();
    for (const c of classes) m.set(String(c.id), c);
    return m;
  }, [classes]);

  const subjectMap = useMemo(() => {
    const m = new Map<string, ErpRow>();
    for (const s of subjects) m.set(String(s.id), s);
    return m;
  }, [subjects]);

  const classTeacherByTeacher = useMemo(() => {
    const m = new Map<string, ErpRow[]>();
    for (const a of assignments) {
      if (!isClassTeacherAssignmentRow(a)) continue;
      const tid = String(a.teacher_id ?? '');
      if (!tid) continue;
      const arr = m.get(tid) ?? [];
      arr.push(a);
      m.set(tid, arr);
    }
    return m;
  }, [assignments]);

  const periodsByTeacher = useMemo(() => {
    const m = new Map<string, ErpRow[]>();
    for (const entry of timetable) {
      const tid = String(entry.teacher_id ?? '');
      if (!tid) continue;
      const arr = m.get(tid) ?? [];
      arr.push(entry);
      m.set(tid, arr);
    }
    return m;
  }, [timetable]);

  const filteredTeachers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return teachers.filter((t) => {
      const isClassTeacher = (classTeacherByTeacher.get(String(t.id)) ?? []).length > 0;
      if (roleFilter === 'class_teacher' && !isClassTeacher) return false;
      if (roleFilter === 'subject_teacher' && isClassTeacher) return false;
      if (!q) return true;
      const teacherCode = getTeacherCode(t);
      const loginId = formatTeacherLoginId(getDisplayName(t, ''), teacherCode);
      const hay = [
        getDisplayName(t),
        teacherCode,
        loginId,
        t.email,
        t.phone,
        t.specialization,
        t.subject_specialization,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });
  }, [teachers, search, roleFilter, classTeacherByTeacher]);

  const openAdd = () => {
    setEditing(null);
    setActionError(null);
    setForm({
      full_name: '',
      email: '',
      phone: '',
      specialization: '',
      is_active: true,
    });
    setFormOpen(true);
  };

  const openEdit = (teacher: ErpRow) => {
    setEditing(teacher);
    setActionError(null);
    setForm({
      full_name: getDisplayName(teacher, ''),
      email: String(teacher.email ?? ''),
      phone: String(teacher.phone ?? ''),
      specialization: String(teacher.specialization ?? teacher.subject_specialization ?? ''),
      is_active: getIsActive(teacher),
    });
    setFormOpen(true);
  };

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    setActionError(null);
    if (!form.full_name.trim()) {
      setActionError('Teacher full name is required.');
      return;
    }

    setSaving(true);
    try {
      const client = requireSupabase();
      let referenceRows = teachers;

      if (!editing) {
        const { data: latestTeachers, error: fetchErr } = await client
          .from('teachers')
          .select('*');
        if (!fetchErr && latestTeachers) {
          referenceRows = latestTeachers;
        }
      }

      const existingCode = editing ? getTeacherCode(editing) : '';
      const resolvedTeacherCode = existingCode || generateNextTeacherCode(referenceRows);
      const loginId = formatTeacherLoginId(form.full_name, resolvedTeacherCode);

      const payload = buildTeacherMutationPayload({
        form,
        teacherCode: resolvedTeacherCode,
        schema,
        existingRows: referenceRows,
      });

      if (editing) {
        const { error: err } = await client.from('teachers').update(payload).eq('id', editing.id);
        if (err) throw err;
        setActionNotice(
          `Updated teacher record for ${form.full_name.trim()}${
            resolvedTeacherCode ? ` (${resolvedTeacherCode} · Login ID: ${loginId})` : ''
          }.`,
        );
      } else {
        const { error: err } = await client.from('teachers').insert(payload);
        if (err) throw err;
        setActionNotice(
          `Added teacher ${form.full_name.trim()} · Teacher Code: ${resolvedTeacherCode} · Login ID: ${loginId}. Go to Teacher Accounts to create their Supabase Auth login.`,
        );
      }

      setFormOpen(false);
      await loadData();
    } catch (err) {
      setActionError(formatSupabaseError(err, editing ? 'update teacher' : 'add teacher'));
    } finally {
      setSaving(false);
    }
  };

  const handleToggleActive = async () => {
    if (!toggleTarget) return;
    setToggling(true);
    setActionError(null);
    try {
      const client = requireSupabase();
      const nextActive = !getIsActive(toggleTarget);
      const payload = filterPayloadBySchema(
        'teachers',
        { is_active: nextActive, status: nextActive ? 'active' : 'inactive' },
        schema,
      );
      const { error: err } = await client
        .from('teachers')
        .update(payload)
        .eq('id', toggleTarget.id);
      if (err) throw err;
      setActionNotice(
        `${getDisplayName(toggleTarget)} marked as ${nextActive ? 'active' : 'inactive'}.`,
      );
      setToggleTarget(null);
      await loadData();
    } catch (err) {
      setActionError(formatSupabaseError(err, 'update teacher status'));
    } finally {
      setToggling(false);
    }
  };

  const handleDesignateClassTeacher = async (e: FormEvent) => {
    e.preventDefault();
    if (!workloadTeacher || !assignClassId) return;
    setAssigning(true);
    setActionError(null);

    try {
      const client = requireSupabase();
      // Prevent duplicate Class Teacher per class: check existing Class Teacher (subject_id IS NULL)
      const existing = assignments.find(
        (a) => String(a.class_id) === assignClassId && isClassTeacherAssignmentRow(a),
      );
      if (existing && String(existing.teacher_id) === String(workloadTeacher.id)) {
        setActionError('This teacher is already designated as the Class Teacher for that class.');
        setAssigning(false);
        return;
      }

      await syncSingleClassTeacher({
        client,
        classId: assignClassId,
        teacherId: workloadTeacher.id,
        schema,
      });

      setAssignClassId('');
      setActionNotice(
        `Designated ${getDisplayName(workloadTeacher)} as Class Teacher for ${getClassLabel(
          classMap.get(assignClassId),
        )}.`,
      );
      await loadData();
    } catch (err) {
      setActionError(formatSupabaseError(err, 'assign class teacher'));
    } finally {
      setAssigning(false);
    }
  };

  const columns: ColumnDef<ErpRow>[] = [
    {
      key: 'code',
      header: 'Teacher Code',
      sortable: true,
      sortValue: (t) => getTeacherCode(t),
      render: (t) => {
        const code = getTeacherCode(t);
        const loginId = formatTeacherLoginId(getDisplayName(t, ''), code);
        return (
          <div>
            <span className="font-mono text-xs font-medium text-erp-ink tabular-nums">
              {code || '—'}
            </span>
            {loginId && (
              <div className="font-mono text-[11px] text-erp-muted">Login: {loginId}</div>
            )}
          </div>
        );
      },
    },
    {
      key: 'name',
      header: 'Teacher',
      sortable: true,
      sortValue: (t) => getDisplayName(t),
      render: (t) => (
        <div>
          <p className="font-medium text-erp-ink">{getDisplayName(t)}</p>
          <p className="text-xs text-erp-muted">
            {[t.email, t.phone].filter(Boolean).join(' · ') || 'No contact info'}
          </p>
        </div>
      ),
    },
    {
      key: 'role',
      header: 'Designation & Class',
      render: (t) => {
        const assigned = classTeacherByTeacher.get(String(t.id)) ?? [];
        if (assigned.length === 0) {
          return <span className="text-xs text-erp-ink-2">Subject Teacher</span>;
        }
        return (
          <div className="text-xs">
            <span className="font-semibold text-erp-accent-text">Class Teacher</span>
            <span className="text-erp-muted">
              {' · '}
              {assigned.map((a) => getClassLabel(classMap.get(String(a.class_id)))).join(', ')}
            </span>
          </div>
        );
      },
    },
    {
      key: 'workload',
      header: 'Weekly Periods',
      align: 'right',
      sortable: true,
      sortValue: (t) => (periodsByTeacher.get(String(t.id)) ?? []).length,
      render: (t) => (
        <span className="font-mono text-xs text-erp-ink-2 tabular-nums">
          {(periodsByTeacher.get(String(t.id)) ?? []).length}
        </span>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      sortable: true,
      sortValue: (t) => (getIsActive(t) ? 'Active' : 'Inactive'),
      render: (t) => (
        <StatusText
          label={getIsActive(t) ? 'Active' : 'Inactive'}
          tone={getIsActive(t) ? 'success' : 'neutral'}
        />
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (t) => (
        <div className="inline-flex items-center justify-end gap-1.5">
          <button
            type="button"
            onClick={() => setWorkloadTeacher(t)}
            className="rounded-lg p-1.5 text-erp-muted hover:bg-erp-surface-hover hover:text-erp-accent-text"
            title="View workload & class teacher assignment"
          >
            <Briefcase className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => openEdit(t)}
            className="rounded-lg p-1.5 text-erp-muted hover:bg-erp-surface-hover hover:text-erp-accent-text"
            title="Edit teacher"
          >
            <Edit3 className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => setToggleTarget(t)}
            className="rounded-lg p-1.5 text-erp-muted hover:bg-erp-surface-hover hover:text-red-700 dark:hover:text-red-300"
            title={getIsActive(t) ? 'Deactivate teacher' : 'Activate teacher'}
          >
            <Power className="h-4 w-4" />
          </button>
        </div>
      ),
    },
  ];

  const teacherWorkloadPeriods = workloadTeacher
    ? periodsByTeacher.get(String(workloadTeacher.id)) ?? []
    : [];
  const teacherClassAssignments = workloadTeacher
    ? classTeacherByTeacher.get(String(workloadTeacher.id)) ?? []
    : [];

  return (
    <div>
      <PageHeader
        title="Teacher Management"
        subtitle="Manage faculty profiles, auto-generated teacher codes, Class Teacher designations, and timetable workload."
        actions={
          <button
            type="button"
            onClick={openAdd}
            className="inline-flex items-center gap-2 rounded-lg bg-erp-accent px-4 py-2 text-sm font-medium text-erp-accent-fg hover:bg-erp-accent-hover whitespace-nowrap shrink-0"
          >
            <Plus className="h-4 w-4" />
            <span>Add Teacher</span>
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
        rows={filteredTeachers}
        columns={columns}
        rowKey={(t, idx) => String(t.id ?? idx)}
        loading={loading}
        error={error}
        onRetry={() => void loadData()}
        searchPlaceholder="Search teacher name, teacher code, specialization..."
        searchValue={search}
        onSearchChange={setSearch}
        filterControls={
          <select
            value={roleFilter}
            onChange={(e) => setRoleFilter(e.target.value as any)}
            className="rounded-lg border border-erp-border bg-erp-surface px-3 py-2 text-sm text-erp-ink-2 focus:border-erp-accent focus:outline-none"
            aria-label="Filter by designation"
          >
            <option value="all">All Teachers</option>
            <option value="class_teacher">Class Teachers Only</option>
            <option value="subject_teacher">Subject Teachers Only</option>
          </select>
        }
        emptyTitle="No teachers found"
        emptyDescription="No teacher records match your search or filter."
      />

      <Modal
        open={formOpen}
        title={editing ? 'Edit Teacher' : 'Add Teacher'}
        subtitle="Only Admin accounts can manage teacher records and assignments."
        onClose={() => setFormOpen(false)}
      >
        <form onSubmit={handleSave} className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2 rounded-lg border border-erp-border bg-erp-surface-2 px-3.5 py-2.5 text-xs text-erp-ink-2">
              {editing ? (
                <>
                  Teacher Code:{' '}
                  <strong className="font-mono text-erp-ink">
                    {getTeacherCode(editing) || generateNextTeacherCode(teachers)}
                  </strong>
                  {formatTeacherLoginId(
                    form.full_name || getDisplayName(editing, ''),
                    getTeacherCode(editing) || generateNextTeacherCode(teachers),
                  ) && (
                    <>
                      {' · '}Login ID:{' '}
                      <strong className="font-mono text-erp-ink">
                        {formatTeacherLoginId(
                          form.full_name || getDisplayName(editing, ''),
                          getTeacherCode(editing) || generateNextTeacherCode(teachers),
                        )}
                      </strong>
                    </>
                  )}
                </>
              ) : (
                <>
                  Teacher Code (e.g.{' '}
                  <strong className="font-mono text-erp-ink">
                    {generateNextTeacherCode(teachers)}
                  </strong>
                  ) and Login ID (
                  <strong className="font-mono text-erp-ink">FirstName + Teacher Code</strong>)
                  are generated automatically.
                </>
              )}
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-erp-ink-2">Full Name *</label>
              <input
                type="text"
                required
                value={form.full_name}
                onChange={(e) => setForm({ ...form, full_name: e.target.value })}
                className="mt-1 w-full rounded-lg border border-erp-border px-3 py-2 text-sm focus:border-erp-accent focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-erp-ink-2">Email</label>
              <input
                type="email"
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                className="mt-1 w-full rounded-lg border border-erp-border px-3 py-2 text-sm focus:border-erp-accent focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-erp-ink-2">Phone</label>
              <input
                type="tel"
                value={form.phone}
                onChange={(e) => setForm({ ...form, phone: e.target.value })}
                className="mt-1 w-full rounded-lg border border-erp-border px-3 py-2 text-sm focus:border-erp-accent focus:outline-none"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-erp-ink-2">
                Subject Specialization
              </label>
              <input
                type="text"
                value={form.specialization}
                onChange={(e) => setForm({ ...form, specialization: e.target.value })}
                className="mt-1 w-full rounded-lg border border-erp-border px-3 py-2 text-sm focus:border-erp-accent focus:outline-none"
              />
            </div>
            <div className="sm:col-span-2 flex items-center gap-2">
              <input
                id="teacher-active"
                type="checkbox"
                checked={form.is_active}
                onChange={(e) => setForm({ ...form, is_active: e.target.checked })}
                className="h-4 w-4 rounded border-erp-border text-erp-accent-text"
              />
              <label htmlFor="teacher-active" className="text-sm text-erp-ink-2">
                Teacher account is active
              </label>
            </div>
          </div>

          <div className="flex justify-end gap-3 border-t border-erp-border-subtle pt-4">
            <button
              type="button"
              onClick={() => setFormOpen(false)}
              className="rounded-lg border border-erp-border bg-erp-surface px-4 py-2 text-sm font-medium text-erp-ink-2 hover:bg-erp-surface-hover"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-lg bg-erp-accent px-4 py-2 text-sm font-medium text-erp-accent-fg hover:bg-erp-accent-hover disabled:opacity-60"
            >
              {saving ? 'Saving...' : editing ? 'Save Changes' : 'Add Teacher'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Teacher Workload & Class Teacher Assignment Modal */}
      <Modal
        open={Boolean(workloadTeacher)}
        title={workloadTeacher ? `${getDisplayName(workloadTeacher)} — Workload` : 'Workload'}
        subtitle="Class Teacher designation and scheduled timetable periods."
        onClose={() => setWorkloadTeacher(null)}
      >
        {workloadTeacher && (
          <div className="space-y-6">
            <div>
              <h3 className="text-sm font-semibold text-erp-ink">Class Teacher Designation</h3>
              <p className="mt-1 text-xs text-erp-muted">
                One Class Teacher is permitted per class; assigning a new Class Teacher replaces any existing primary assignment for that class.
              </p>
              <div className="mt-3 space-y-2">
                {teacherClassAssignments.length === 0 ? (
                  <p className="text-sm text-erp-muted">
                    Currently a Subject Teacher (no Class Teacher homeroom assigned).
                  </p>
                ) : (
                  teacherClassAssignments.map((a) => (
                    <div
                      key={String(a.id)}
                      className="flex items-center justify-between rounded-lg border border-erp-border bg-erp-surface-2 px-3.5 py-2.5 text-sm"
                    >
                      <span className="font-medium text-erp-ink">
                        {getClassLabel(classMap.get(String(a.class_id)))}
                      </span>
                      <StatusText label="Class Teacher" tone="info" />
                    </div>
                  ))
                )}
              </div>

              <form onSubmit={handleDesignateClassTeacher} className="mt-3 flex gap-2">
                <select
                  value={assignClassId}
                  onChange={(e) => setAssignClassId(e.target.value)}
                  className="flex-1 rounded-lg border border-erp-border bg-erp-surface px-3 py-2 text-sm focus:border-erp-accent focus:outline-none"
                >
                  <option value="">Assign as Class Teacher for...</option>
                  {classes.map((c) => (
                    <option key={String(c.id)} value={String(c.id)}>
                      {getClassLabel(c)}
                    </option>
                  ))}
                </select>
                <button
                  type="submit"
                  disabled={!assignClassId || assigning}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-erp-accent px-4 py-2 text-sm font-medium text-erp-accent-fg hover:bg-erp-accent-hover disabled:opacity-50 whitespace-nowrap"
                >
                  <Shield className="h-4 w-4" />
                  <span>{assigning ? 'Assigning...' : 'Designate'}</span>
                </button>
              </form>
            </div>

            <div>
              <h3 className="text-sm font-semibold text-erp-ink">
                Scheduled Timetable Periods ({teacherWorkloadPeriods.length})
              </h3>
              {teacherWorkloadPeriods.length === 0 ? (
                <p className="mt-2 text-sm text-erp-muted">
                  No timetable periods assigned to this teacher yet.
                </p>
              ) : (
                <div className="mt-2 divide-y divide-erp-border-subtle rounded-xl border border-erp-border">
                  {teacherWorkloadPeriods.map((p, idx) => {
                    const days = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
                    const dayVal = p.day ?? p.day_of_week;
                    const dayStr = typeof dayVal === 'number' ? (days[dayVal - 1] ?? days[dayVal] ?? 'Day') : String(dayVal ?? 'Day');
                    const start = p.start_time ? String(p.start_time).slice(0, 5) : '-----';
                    const end = p.end_time ? String(p.end_time).slice(0, 5) : '-----';
                    const timeStr = (!p.start_time && !p.end_time) ? '-----' : `${start}–${end}`;
                    return (
                      <div
                        key={String(p.id ?? idx)}
                        className="flex items-center justify-between px-4 py-2.5 text-sm"
                      >
                        <div>
                          <span className="font-medium text-erp-ink">
                            {getClassLabel(classMap.get(String(p.class_id)))}
                          </span>
                          <span className="text-erp-muted">
                            {' · '}
                            {subjectMap.get(String(p.subject_id))?.name ?? 'Subject'}
                          </span>
                        </div>
                        <span className="font-mono text-xs text-erp-ink-2 tabular-nums">
                          {dayStr} · Period {p.period ?? p.period_number ?? '—'} · {timeStr}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}
      </Modal>

      <ConfirmDialog
        open={Boolean(toggleTarget)}
        title={
          toggleTarget && getIsActive(toggleTarget)
            ? 'Deactivate Teacher Account'
            : 'Activate Teacher Account'
        }
        description={
          toggleTarget
            ? `Confirm changing ${getDisplayName(toggleTarget)}'s status to ${
                getIsActive(toggleTarget) ? 'inactive' : 'active'
              }.`
            : ''
        }
        confirmLabel={toggleTarget && getIsActive(toggleTarget) ? 'Deactivate' : 'Activate'}
        variant={toggleTarget && getIsActive(toggleTarget) ? 'danger' : 'primary'}
        loading={toggling}
        onConfirm={handleToggleActive}
        onCancel={() => setToggleTarget(null)}
      />
    </div>
  );
}
