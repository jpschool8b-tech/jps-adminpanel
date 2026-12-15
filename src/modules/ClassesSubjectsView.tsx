import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { AlertTriangle, Edit3, Loader2, Plus, Shield, Trash2 } from 'lucide-react';
import { DataTable, type ColumnDef } from '../components/ui/DataTable';
import { ErrorBanner } from '../components/ui/ErrorBanner';
import { Modal } from '../components/ui/Modal';
import { PageHeader } from '../components/ui/PageHeader';
import { useAuth } from '../context/AuthContext';
import {
  buildClassPayload,
  getClassNameValue,
  isClassTeacherAssignmentRow,
  syncSingleClassTeacher,
} from '../lib/classTeacherUtils';
import {
  filterPayloadBySchema,
  getClassLabel,
  getDisplayName,
  getTableColumnSet,
} from '../lib/erpHelpers';
import {
  checkSubjectUsage,
  deleteSubjectSafely,
  getSubjectDisplayName,
  type SubjectReferenceCount,
} from '../lib/subjectDeleteUtils';
import { formatSupabaseError, requireSupabase } from '../lib/supabase';
import { getTeacherCode } from '../lib/teacherUtils';
import type { ErpRow } from '../types/erp';

export function ClassesSubjectsView() {
  const { schema, profile, isAuthorizedAdmin } = useAuth();
  const isAdmin =
    isAuthorizedAdmin && String(profile?.role ?? '').toLowerCase().trim() === 'admin';
  const [tab, setTab] = useState<'classes' | 'subjects'>('classes');

  const [classes, setClasses] = useState<ErpRow[]>([]);
  const [subjects, setSubjects] = useState<ErpRow[]>([]);
  const [teachers, setTeachers] = useState<ErpRow[]>([]);
  const [assignments, setAssignments] = useState<ErpRow[]>([]);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionNotice, setActionNotice] = useState<string | null>(null);

  const [search, setSearch] = useState('');
  const [yearFilter, setYearFilter] = useState('all');

  const [classModalOpen, setClassModalOpen] = useState(false);
  const [editingClass, setEditingClass] = useState<ErpRow | null>(null);
  const [classForm, setClassForm] = useState({
    class_name: '',
    section: '',
    academic_year: '',
    room_number: '',
    class_teacher_id: '',
  });
  const hasRoomColumn = Boolean(getTableColumnSet('classes', schema)?.has('room_number'));

  const [subjectModalOpen, setSubjectModalOpen] = useState(false);
  const [editingSubject, setEditingSubject] = useState<ErpRow | null>(null);
  const [subjectForm, setSubjectForm] = useState({
    name: '',
    code: '',
    class_id: '',
    description: '',
  });

  const [saving, setSaving] = useState(false);

  const [deleteSubjectTarget, setDeleteSubjectTarget] = useState<ErpRow | null>(null);
  const [checkingUsage, setCheckingUsage] = useState(false);
  const [usageReferences, setUsageReferences] = useState<SubjectReferenceCount[]>([]);
  const [usageCheckError, setUsageCheckError] = useState<string | null>(null);
  const [deletingSubject, setDeletingSubject] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const client = requireSupabase();
      const [cRes, sRes, tRes, aRes] = await Promise.all([
        client.from('classes').select('*'),
        client.from('subjects').select('*'),
        client.from('teachers').select('*'),
        client.from('class_teacher_assignments').select('*'),
      ]);
      if (cRes.error) throw cRes.error;
      if (sRes.error) throw sRes.error;
      setClasses(cRes.data ?? []);
      setSubjects(sRes.data ?? []);
      setTeachers(tRes.data ?? []);
      setAssignments(aRes.data ?? []);
    } catch (err) {
      setError(formatSupabaseError(err, 'load classes and subjects'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const teacherMap = useMemo(() => {
    const m = new Map<string, ErpRow>();
    for (const t of teachers) m.set(String(t.id), t);
    return m;
  }, [teachers]);

  const classMap = useMemo(() => {
    const m = new Map<string, ErpRow>();
    for (const c of classes) m.set(String(c.id), c);
    return m;
  }, [classes]);

  const assignmentByClass = useMemo(() => {
    const m = new Map<string, ErpRow>();
    for (const a of assignments) {
      if (!isClassTeacherAssignmentRow(a)) continue;
      if (a.class_id) m.set(String(a.class_id), a);
    }
    return m;
  }, [assignments]);

  const academicYears = useMemo(() => {
    const set = new Set<string>();
    for (const c of classes) {
      if (c.academic_year) set.add(String(c.academic_year));
    }
    return Array.from(set).sort();
  }, [classes]);

  const filteredClasses = useMemo(() => {
    const q = search.trim().toLowerCase();
    return classes.filter((c) => {
      if (yearFilter !== 'all' && String(c.academic_year ?? '') !== yearFilter) return false;
      if (!q) return true;
      return [getClassLabel(c), c.academic_year, c.room_number]
        .filter(Boolean)
        .join(' ')
        .toLowerCase()
        .includes(q);
    });
  }, [classes, yearFilter, search]);

  const filteredSubjects = useMemo(() => {
    const q = search.trim().toLowerCase();
    return subjects.filter((s) => {
      if (!q) return true;
      return [s.name, s.subject_name, s.code, s.subject_code]
        .filter(Boolean)
        .join(' ')
        .toLowerCase()
        .includes(q);
    });
  }, [subjects, search]);

  const openAddClass = () => {
    setEditingClass(null);
    setActionError(null);
    setClassForm({
      class_name: '',
      section: '',
      academic_year: academicYears[academicYears.length - 1] ?? '',
      room_number: '',
      class_teacher_id: '',
    });
    setClassModalOpen(true);
  };

  const openEditClass = (cls: ErpRow) => {
    setEditingClass(cls);
    setActionError(null);
    const currentAssign = assignmentByClass.get(String(cls.id));
    setClassForm({
      class_name: getClassNameValue(cls),
      section: String(cls.section ?? cls.section_name ?? ''),
      academic_year: String(cls.academic_year ?? ''),
      room_number: String(cls.room_number ?? cls.room ?? ''),
      class_teacher_id: currentAssign ? String(currentAssign.teacher_id ?? '') : '',
    });
    setClassModalOpen(true);
  };

  const handleSaveClass = async (e: FormEvent) => {
    e.preventDefault();
    setActionError(null);
    if (!classForm.class_name.trim()) {
      setActionError('Class / grade name is required.');
      return;
    }

    // Prevent duplicate class_name + section + academic_year
    const duplicate = classes.find((c) => {
      if (editingClass && String(c.id) === String(editingClass.id)) return false;
      return (
        getClassNameValue(c).toLowerCase() === classForm.class_name.trim().toLowerCase() &&
        String(c.section ?? c.section_name ?? '').toLowerCase() ===
          classForm.section.trim().toLowerCase() &&
        String(c.academic_year ?? '').toLowerCase() ===
          classForm.academic_year.trim().toLowerCase()
      );
    });
    if (duplicate) {
      setActionError('A class with this name, section, and academic year already exists.');
      return;
    }

    setSaving(true);
    try {
      const client = requireSupabase();
      const payload = buildClassPayload({
        className: classForm.class_name,
        section: classForm.section,
        academicYear: classForm.academic_year,
        roomNumber: classForm.room_number,
        schema,
      });

      let classId = editingClass?.id;
      if (editingClass) {
        const { error: err } = await client.from('classes').update(payload).eq('id', editingClass.id);
        if (err) throw err;
      } else {
        const { data, error: err } = await client.from('classes').insert(payload).select('*').single();
        if (err) throw err;
        classId = data?.id;
      }

      // Sync single Class Teacher assignment in class_teacher_assignments (subject_id = NULL)
      if (classId && (classForm.class_teacher_id || editingClass)) {
        await syncSingleClassTeacher({
          client,
          classId,
          teacherId: classForm.class_teacher_id || null,
          schema,
        });
      }

      setClassModalOpen(false);
      setActionNotice(
        editingClass
          ? classForm.class_teacher_id
            ? 'Class and Class Teacher assignment updated.'
            : 'Class updated.'
          : classForm.class_teacher_id
          ? 'Class created and Class Teacher assigned.'
          : 'Class created.',
      );
      await loadData();
    } catch (err) {
      setActionError(formatSupabaseError(err, 'save class and Class Teacher assignment'));
    } finally {
      setSaving(false);
    }
  };

  const openAddSubject = () => {
    setEditingSubject(null);
    setActionError(null);
    setSubjectForm({ name: '', code: '', class_id: '', description: '' });
    setSubjectModalOpen(true);
  };

  const openEditSubject = (sub: ErpRow) => {
    setEditingSubject(sub);
    setActionError(null);
    setSubjectForm({
      name: String(sub.name ?? sub.subject_name ?? ''),
      code: String(sub.code ?? sub.subject_code ?? ''),
      class_id: String(sub.class_id ?? ''),
      description: String(sub.description ?? ''),
    });
    setSubjectModalOpen(true);
  };

  const handleSaveSubject = async (e: FormEvent) => {
    e.preventDefault();
    setActionError(null);
    if (!subjectForm.name.trim()) {
      setActionError('Subject name is required.');
      return;
    }

    const duplicate = subjects.find((s) => {
      if (editingSubject && String(s.id) === String(editingSubject.id)) return false;
      const sameName =
        String(s.name ?? s.subject_name ?? '').toLowerCase() ===
        subjectForm.name.trim().toLowerCase();
      const sameClass = String(s.class_id ?? '') === subjectForm.class_id;
      return sameName && sameClass;
    });
    if (duplicate) {
      setActionError('Duplicate subject for this class is not permitted.');
      return;
    }

    setSaving(true);
    try {
      const client = requireSupabase();
      const payload = filterPayloadBySchema(
        'subjects',
        {
          name: subjectForm.name.trim(),
          subject_name: subjectForm.name.trim(),
          code: subjectForm.code.trim() || null,
          subject_code: subjectForm.code.trim() || null,
          class_id: subjectForm.class_id || null,
          description: subjectForm.description.trim() || null,
        },
        schema,
      );

      if (editingSubject) {
        const { error: err } = await client
          .from('subjects')
          .update(payload)
          .eq('id', editingSubject.id);
        if (err) throw err;
        setActionNotice('Subject updated.');
      } else {
        const { error: err } = await client.from('subjects').insert(payload);
        if (err) throw err;
        setActionNotice('Subject created.');
      }

      setSubjectModalOpen(false);
      await loadData();
    } catch (err) {
      setActionError(formatSupabaseError(err, 'save subject'));
    } finally {
      setSaving(false);
    }
  };

  const inspectUsageForSubject = async (sub: ErpRow) => {
    setCheckingUsage(true);
    setUsageReferences([]);
    setUsageCheckError(null);
    try {
      const client = requireSupabase();
      const usage = await checkSubjectUsage(client, sub.id, schema);
      setUsageReferences(usage.references);
    } catch (err) {
      setUsageCheckError(
        err instanceof Error
          ? err.message
          : formatSupabaseError(err, 'inspect subject references'),
      );
    } finally {
      setCheckingUsage(false);
    }
  };

  const openDeleteSubject = (sub: ErpRow) => {
    setActionError(null);
    setActionNotice(null);
    if (!isAdmin) {
      setActionError('Only authorized ERP Admin users are allowed to delete subjects.');
      return;
    }
    if (sub.id === undefined || sub.id === null || String(sub.id).trim() === '') {
      setActionError('Unable to delete subject because its record ID is missing.');
      return;
    }
    setDeleteSubjectTarget(sub);
    void inspectUsageForSubject(sub);
  };

  const closeDeleteSubjectModal = () => {
    if (deletingSubject) return;
    setDeleteSubjectTarget(null);
    setUsageReferences([]);
    setUsageCheckError(null);
    setCheckingUsage(false);
  };

  const handleDeleteSubject = async () => {
    if (!deleteSubjectTarget) return;
    if (!isAdmin) {
      setActionError('Only authorized ERP Admin users are allowed to delete subjects.');
      closeDeleteSubjectModal();
      return;
    }
    if (checkingUsage || usageCheckError || usageReferences.length > 0) return;

    const subjectName = getSubjectDisplayName(deleteSubjectTarget);
    setDeletingSubject(true);
    setActionError(null);
    setActionNotice(null);

    try {
      const client = requireSupabase();
      const result = await deleteSubjectSafely({
        client,
        subjectId: deleteSubjectTarget.id,
        subjectName,
        schema,
      });

      if (!result.deleted) {
        if (result.blockedByReferences.length > 0) {
          setUsageReferences(result.blockedByReferences);
        } else {
          setUsageCheckError(result.reason);
        }
        setActionError(result.reason);
        return;
      }

      setDeleteSubjectTarget(null);
      setUsageReferences([]);
      setUsageCheckError(null);
      setActionNotice(`Subject "${subjectName}" deleted successfully.`);
      await loadData();
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : formatSupabaseError(err, 'delete subject');
      setActionError(msg);
      setUsageCheckError(msg);
    } finally {
      setDeletingSubject(false);
    }
  };

  const classColumns: ColumnDef<ErpRow>[] = [
    {
      key: 'label',
      header: 'Class & Section',
      sortable: true,
      sortValue: (c) => getClassLabel(c),
      render: (c) => <span className="font-medium text-erp-ink">{getClassLabel(c)}</span>,
    },
    {
      key: 'year',
      header: 'Academic Year',
      sortable: true,
      sortValue: (c) => String(c.academic_year ?? ''),
      render: (c) => (
        <span className="font-mono text-xs text-erp-ink-2 tabular-nums">
          {c.academic_year ?? '—'}
        </span>
      ),
    },
    {
      key: 'teacher',
      header: 'Assigned Class Teacher',
      render: (c) => {
        const assign = assignmentByClass.get(String(c.id));
        const teacher = assign ? teacherMap.get(String(assign.teacher_id)) : null;
        if (!teacher) return <span className="text-xs text-amber-700 dark:text-amber-300">Unassigned</span>;
        return (
          <div className="inline-flex items-center gap-1.5 text-sm text-erp-ink">
            <Shield className="h-3.5 w-3.5 text-erp-accent-text" />
            <span>{getDisplayName(teacher)}</span>
          </div>
        );
      },
    },
    ...(hasRoomColumn
      ? [
          {
            key: 'room',
            header: 'Room',
            render: (c: ErpRow) => (
              <span className="text-xs text-erp-muted">{c.room_number ?? c.room ?? '—'}</span>
            ),
          } satisfies ColumnDef<ErpRow>,
        ]
      : []),
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (c) => (
        <button
          type="button"
          onClick={() => openEditClass(c)}
          className="inline-flex items-center gap-1 rounded-lg border border-erp-border bg-erp-surface px-2.5 py-1 text-xs font-medium text-erp-ink-2 hover:bg-erp-surface-hover"
        >
          <Edit3 className="h-3.5 w-3.5" />
          <span>Edit</span>
        </button>
      ),
    },
  ];

  const subjectColumns: ColumnDef<ErpRow>[] = [
    {
      key: 'code',
      header: 'Code',
      sortable: true,
      sortValue: (s) => String(s.code ?? s.subject_code ?? ''),
      render: (s) => (
        <span className="font-mono text-xs text-erp-ink-2 tabular-nums">
          {s.code ?? s.subject_code ?? '—'}
        </span>
      ),
    },
    {
      key: 'name',
      header: 'Subject Name',
      sortable: true,
      sortValue: (s) => String(s.name ?? s.subject_name ?? ''),
      render: (s) => (
        <span className="font-medium text-erp-ink">{s.name ?? s.subject_name ?? '—'}</span>
      ),
    },
    {
      key: 'class',
      header: 'Class Scope',
      render: (s) => (
        <span className="text-erp-ink-2">
          {s.class_id ? getClassLabel(classMap.get(String(s.class_id))) : 'All / General'}
        </span>
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (s) => (
        <div className="inline-flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={() => openEditSubject(s)}
            className="inline-flex items-center gap-1 rounded-lg border border-erp-border bg-erp-surface px-2.5 py-1 text-xs font-medium text-erp-ink-2 hover:bg-erp-surface-hover"
          >
            <Edit3 className="h-3.5 w-3.5" />
            <span>Edit</span>
          </button>
          {isAdmin && (
            <button
              type="button"
              onClick={() => openDeleteSubject(s)}
              className="inline-flex items-center gap-1 rounded-lg border border-red-200 dark:border-red-900/70 bg-erp-surface px-2.5 py-1 text-xs font-medium text-red-700 dark:text-red-300 hover:bg-red-50 dark:hover:bg-red-950/50"
              aria-label={`Delete ${getSubjectDisplayName(s)}`}
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>Delete</span>
            </button>
          )}
        </div>
      ),
    },
  ];

  return (
    <div>
      <PageHeader
        title="Classes & Subjects"
        subtitle="Configure grade sections, academic years, subjects, and single Class Teacher designations."
        actions={
          <button
            type="button"
            onClick={tab === 'classes' ? openAddClass : openAddSubject}
            className="inline-flex items-center gap-2 rounded-lg bg-erp-accent px-4 py-2 text-sm font-medium text-erp-accent-fg hover:bg-erp-accent-hover whitespace-nowrap shrink-0"
          >
            <Plus className="h-4 w-4" />
            <span>{tab === 'classes' ? 'Create Class' : 'Add Subject'}</span>
          </button>
        }
      />

      <div className="mb-5 flex items-center gap-1 rounded-lg border border-erp-border bg-erp-surface-2 p-1 w-fit">
        <button
          type="button"
          onClick={() => setTab('classes')}
          className={`rounded-md px-4 py-1.5 text-sm font-medium transition-colors whitespace-nowrap ${
            tab === 'classes' ? 'bg-erp-surface text-erp-ink shadow-sm' : 'text-erp-ink-2 hover:text-erp-ink'
          }`}
        >
          Classes &amp; Sections ({classes.length})
        </button>
        <button
          type="button"
          onClick={() => setTab('subjects')}
          className={`rounded-md px-4 py-1.5 text-sm font-medium transition-colors whitespace-nowrap ${
            tab === 'subjects' ? 'bg-erp-surface text-erp-ink shadow-sm' : 'text-erp-ink-2 hover:text-erp-ink'
          }`}
        >
          Subjects ({subjects.length})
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

      {tab === 'classes' ? (
        <DataTable
          rows={filteredClasses}
          columns={classColumns}
          rowKey={(c, idx) => String(c.id ?? idx)}
          loading={loading}
          error={error}
          onRetry={() => void loadData()}
          searchPlaceholder="Search class, section, room..."
          searchValue={search}
          onSearchChange={setSearch}
          filterControls={
            academicYears.length > 0 ? (
              <select
                value={yearFilter}
                onChange={(e) => setYearFilter(e.target.value)}
                className="rounded-lg border border-erp-border bg-erp-surface px-3 py-2 text-sm text-erp-ink-2 focus:border-erp-accent focus:outline-none"
              >
                <option value="all">All Academic Years</option>
                {academicYears.map((y) => (
                  <option key={y} value={y}>
                    {y}
                  </option>
                ))}
              </select>
            ) : undefined
          }
          emptyTitle="No classes configured"
          emptyDescription="Create your first class and section to assign students and teachers."
        />
      ) : (
        <DataTable
          rows={filteredSubjects}
          columns={subjectColumns}
          rowKey={(s, idx) => String(s.id ?? idx)}
          loading={loading}
          error={error}
          onRetry={() => void loadData()}
          searchPlaceholder="Search subject name or code..."
          searchValue={search}
          onSearchChange={setSearch}
          emptyTitle="No subjects configured"
          emptyDescription="Add subjects to connect them to timetables and homework."
        />
      )}

      <Modal
        open={classModalOpen}
        title={editingClass ? 'Edit Class & Section' : 'Create Class & Section'}
        subtitle="Prevent duplicate class-section entries and designate at most one Class Teacher."
        onClose={() => setClassModalOpen(false)}
      >
        <form onSubmit={handleSaveClass} className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-medium text-erp-ink-2">Class / Grade *</label>
              <input
                type="text"
                required
                value={classForm.class_name}
                onChange={(e) => setClassForm({ ...classForm, class_name: e.target.value })}
                placeholder="e.g. Grade 8"
                className="mt-1 w-full rounded-lg border border-erp-border px-3 py-2 text-sm focus:border-erp-accent focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-erp-ink-2">Section</label>
              <input
                type="text"
                value={classForm.section}
                onChange={(e) => setClassForm({ ...classForm, section: e.target.value })}
                placeholder="e.g. A"
                className="mt-1 w-full rounded-lg border border-erp-border px-3 py-2 text-sm focus:border-erp-accent focus:outline-none"
              />
            </div>
            <div className={hasRoomColumn ? '' : 'sm:col-span-2'}>
              <label className="block text-xs font-medium text-erp-ink-2">Academic Year</label>
              <input
                type="text"
                value={classForm.academic_year}
                onChange={(e) => setClassForm({ ...classForm, academic_year: e.target.value })}
                placeholder="e.g. 2026-2027"
                className="mt-1 w-full rounded-lg border border-erp-border px-3 py-2 font-mono text-sm focus:border-erp-accent focus:outline-none"
              />
            </div>
            {hasRoomColumn && (
              <div>
                <label className="block text-xs font-medium text-erp-ink-2">Room Number</label>
                <input
                  type="text"
                  value={classForm.room_number}
                  onChange={(e) => setClassForm({ ...classForm, room_number: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-erp-border px-3 py-2 text-sm focus:border-erp-accent focus:outline-none"
                />
              </div>
            )}
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-erp-ink-2">
                Designated Class Teacher (Optional)
              </label>
              <select
                value={classForm.class_teacher_id}
                onChange={(e) => setClassForm({ ...classForm, class_teacher_id: e.target.value })}
                className="mt-1 w-full rounded-lg border border-erp-border bg-erp-surface px-3 py-2 text-sm focus:border-erp-accent focus:outline-none"
              >
                <option value="">No Class Teacher assigned</option>
                {teachers.map((t) => {
                  const code = getTeacherCode(t);
                  return (
                    <option key={String(t.id)} value={String(t.id)}>
                      {getDisplayName(t)} {code ? `(${code})` : ''}
                    </option>
                  );
                })}
              </select>
            </div>
          </div>
          <div className="flex justify-end gap-3 border-t border-erp-border-subtle pt-4">
            <button
              type="button"
              onClick={() => setClassModalOpen(false)}
              className="rounded-lg border border-erp-border bg-erp-surface px-4 py-2 text-sm font-medium text-erp-ink-2 hover:bg-erp-surface-hover"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-lg bg-erp-accent px-4 py-2 text-sm font-medium text-erp-accent-fg hover:bg-erp-accent-hover disabled:opacity-60"
            >
              {saving ? 'Saving...' : editingClass ? 'Save Class' : 'Create Class'}
            </button>
          </div>
        </form>
      </Modal>

      <Modal
        open={subjectModalOpen}
        title={editingSubject ? 'Edit Subject' : 'Add Subject'}
        onClose={() => setSubjectModalOpen(false)}
      >
        <form onSubmit={handleSaveSubject} className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-medium text-erp-ink-2">Subject Name *</label>
              <input
                type="text"
                required
                value={subjectForm.name}
                onChange={(e) => setSubjectForm({ ...subjectForm, name: e.target.value })}
                placeholder="e.g. Mathematics"
                className="mt-1 w-full rounded-lg border border-erp-border px-3 py-2 text-sm focus:border-erp-accent focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-erp-ink-2">Subject Code</label>
              <input
                type="text"
                value={subjectForm.code}
                onChange={(e) => setSubjectForm({ ...subjectForm, code: e.target.value })}
                placeholder="e.g. MATH-101"
                className="mt-1 w-full rounded-lg border border-erp-border px-3 py-2 font-mono text-sm focus:border-erp-accent focus:outline-none"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-erp-ink-2">Class Scope</label>
              <select
                value={subjectForm.class_id}
                onChange={(e) => setSubjectForm({ ...subjectForm, class_id: e.target.value })}
                className="mt-1 w-full rounded-lg border border-erp-border bg-erp-surface px-3 py-2 text-sm focus:border-erp-accent focus:outline-none"
              >
                <option value="">All / General Curriculum</option>
                {classes.map((c) => (
                  <option key={String(c.id)} value={String(c.id)}>
                    {getClassLabel(c)}
                  </option>
                ))}
              </select>
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-erp-ink-2">Description</label>
              <textarea
                rows={2}
                value={subjectForm.description}
                onChange={(e) => setSubjectForm({ ...subjectForm, description: e.target.value })}
                className="mt-1 w-full rounded-lg border border-erp-border px-3 py-2 text-sm focus:border-erp-accent focus:outline-none"
              />
            </div>
          </div>
          <div className="flex justify-end gap-3 border-t border-erp-border-subtle pt-4">
            <button
              type="button"
              onClick={() => setSubjectModalOpen(false)}
              className="rounded-lg border border-erp-border bg-erp-surface px-4 py-2 text-sm font-medium text-erp-ink-2 hover:bg-erp-surface-hover"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-lg bg-erp-accent px-4 py-2 text-sm font-medium text-erp-accent-fg hover:bg-erp-accent-hover disabled:opacity-60"
            >
              {saving ? 'Saving...' : editingSubject ? 'Save Subject' : 'Add Subject'}
            </button>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(deleteSubjectTarget)}
        title="Delete Subject"
        subtitle={
          deleteSubjectTarget
            ? `Review linked timetable and assignment records for "${getSubjectDisplayName(deleteSubjectTarget)}".`
            : undefined
        }
        maxWidthClass="max-w-lg"
        onClose={closeDeleteSubjectModal}
      >
        {deleteSubjectTarget && (
          <div className="space-y-4">
            <div className="rounded-lg border border-erp-border bg-erp-surface-2 p-3.5 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-erp-ink">
                  {getSubjectDisplayName(deleteSubjectTarget)}
                </span>
                {(deleteSubjectTarget.code || deleteSubjectTarget.subject_code) && (
                  <span className="rounded bg-erp-surface px-2 py-0.5 font-mono text-xs text-erp-ink-2 border border-erp-border">
                    {String(deleteSubjectTarget.code ?? deleteSubjectTarget.subject_code)}
                  </span>
                )}
              </div>
              <p className="mt-1 text-xs text-erp-ink-2">
                Class Scope:{' '}
                {deleteSubjectTarget.class_id
                  ? getClassLabel(classMap.get(String(deleteSubjectTarget.class_id)))
                  : 'All / General'}
              </p>
            </div>

            {checkingUsage ? (
              <div className="flex items-center gap-2.5 rounded-lg border border-erp-border bg-erp-surface px-4 py-3 text-sm text-erp-ink-2">
                <Loader2 className="h-4 w-4 animate-spin text-erp-accent-text" />
                <span>
                  Checking <code className="font-mono text-xs">timetable</code>,{' '}
                  <code className="font-mono text-xs">class_teacher_assignments</code>, and linked
                  records...
                </span>
              </div>
            ) : usageCheckError ? (
              <div className="rounded-lg border border-red-200 dark:border-red-900/70 bg-red-50 dark:bg-red-950/45 p-4 text-sm text-red-900 dark:text-red-200">
                <div className="flex items-start gap-2.5">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-700 dark:text-red-300" />
                  <div className="space-y-2">
                    <p className="font-semibold">Unable to safely delete subject</p>
                    <p className="text-xs leading-relaxed text-red-800 dark:text-red-200">{usageCheckError}</p>
                    <button
                      type="button"
                      onClick={() => void inspectUsageForSubject(deleteSubjectTarget)}
                      className="rounded-md border border-red-300 dark:border-red-800/70 bg-erp-surface px-2.5 py-1 text-xs font-medium text-red-800 dark:text-red-200 hover:bg-red-100 dark:hover:bg-red-900/55"
                    >
                      Retry Dependency Check
                    </button>
                  </div>
                </div>
              </div>
            ) : usageReferences.length > 0 ? (
              <div className="rounded-lg border border-amber-300 dark:border-amber-700/70 bg-amber-50 dark:bg-amber-950/45 p-4 text-sm text-amber-950 dark:text-amber-100">
                <div className="flex items-start gap-2.5">
                  <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-700 dark:text-amber-300" />
                  <div>
                    <p className="font-semibold">
                      Deletion Prevented — Subject Is Currently In Use
                    </p>
                    <p className="mt-1 text-xs leading-relaxed text-amber-900 dark:text-amber-100">
                      Deleting <strong>{getSubjectDisplayName(deleteSubjectTarget)}</strong> is
                      blocked so existing school records are not broken. Reassign or remove the
                      linked records below first:
                    </p>
                    <ul className="mt-2.5 space-y-1 text-xs text-amber-950 dark:text-amber-100">
                      {usageReferences.map((ref) => (
                        <li
                          key={`${ref.tableName}.${ref.columnName}`}
                          className="flex items-center justify-between rounded border border-amber-200 dark:border-amber-800/70 bg-erp-surface/80 px-2.5 py-1.5"
                        >
                          <span>
                            <strong>{ref.label}</strong>{' '}
                            <code className="font-mono text-[11px] text-erp-muted">
                              ({ref.tableName}.{ref.columnName})
                            </code>
                          </span>
                          <span className="font-mono font-semibold tabular-nums">
                            {ref.count} record{ref.count === 1 ? '' : 's'}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>
              </div>
            ) : (
              <div className="rounded-lg border border-red-200 dark:border-red-900/70 bg-red-50/70 dark:bg-red-950/40 p-4 text-sm text-erp-ink">
                <p className="font-medium text-red-900 dark:text-red-200">
                  Are you sure you want to permanently delete{' '}
                  <strong>{getSubjectDisplayName(deleteSubjectTarget)}</strong>?
                </p>
                <p className="mt-1 text-xs leading-relaxed text-erp-ink-2">
                  No linked records were found in <code className="font-mono">timetable</code>,{' '}
                  <code className="font-mono">class_teacher_assignments</code>, or other inspected
                  tables. This action cannot be undone.
                </p>
              </div>
            )}

            <div className="flex items-center justify-end gap-3 border-t border-erp-border-subtle pt-4">
              <button
                type="button"
                onClick={closeDeleteSubjectModal}
                disabled={deletingSubject}
                className="rounded-lg border border-erp-border bg-erp-surface px-4 py-2 text-sm font-medium text-erp-ink-2 hover:bg-erp-surface-hover disabled:opacity-50"
              >
                {usageReferences.length > 0 || usageCheckError ? 'Close' : 'Cancel'}
              </button>
              {!checkingUsage && !usageCheckError && usageReferences.length === 0 && (
                <button
                  type="button"
                  onClick={() => void handleDeleteSubject()}
                  disabled={deletingSubject || !isAdmin}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-red-700 px-4 py-2 text-sm font-medium text-white hover:bg-red-800 disabled:opacity-60"
                >
                  <Trash2 className="h-4 w-4" />
                  <span>{deletingSubject ? 'Deleting...' : 'Delete Subject'}</span>
                </button>
              )}
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
