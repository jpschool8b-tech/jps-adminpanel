import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  History,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';
import { ErrorBanner } from '../components/ui/ErrorBanner';
import { PageHeader } from '../components/ui/PageHeader';
import { StatusText } from '../components/ui/StatusText';
import { useAuth } from '../context/AuthContext';
import {
  filterPayloadBySchema,
  formatDateTime,
  getClassLabel,
  getDisplayName,
  getIsActive,
} from '../lib/erpHelpers';
import { formatSupabaseError, requireSupabase } from '../lib/supabase';
import { OPTIONAL_PROMOTION_TABLES, type ErpRow } from '../types/erp';

export function PromotionView() {
  const { user, schema } = useAuth();
  const [classes, setClasses] = useState<ErpRow[]>([]);
  const [students, setStudents] = useState<ErpRow[]>([]);
  const [assignments, setAssignments] = useState<ErpRow[]>([]);
  const [teachers, setTeachers] = useState<ErpRow[]>([]);
  const [promotionHistory, setPromotionHistory] = useState<ErpRow[]>([]);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionNotice, setActionNotice] = useState<string | null>(null);

  const [sourceGrade, setSourceGrade] = useState('');
  const [targetYear, setTargetYear] = useState('');
  const [defaultDestClassId, setDefaultDestClassId] = useState('');
  const [searchAvailable, setSearchAvailable] = useState('');

  // Map of studentId -> destination classId
  const [selectedMap, setSelectedMap] = useState<Record<string, string>>({});
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [executing, setExecuting] = useState(false);

  // Detect if an existing promotion history table is present in the live Supabase schema
  const promotionAuditTable = useMemo(() => {
    if (!schema) return null;
    for (const candidate of ['academic_year_promotions', 'promotion_history', 'student_promotions']) {
      if (schema.tables[candidate]?.exists) return candidate;
    }
    return null;
  }, [schema]);

  const missingBackendNotes = useMemo(() => {
    if (!schema) return [];
    const notes: string[] = [];
    const hasAudit = OPTIONAL_PROMOTION_TABLES.slice(0, 3).some(
      (t) => schema.tables[t]?.exists,
    );
    if (!hasAudit) {
      notes.push(
        'No dedicated promotion audit table (e.g. academic_year_promotions or promotion_history) was detected in the existing Supabase schema. Student class updates will apply directly to the students table, while persistent promotion audit history requires creating an audit table in Supabase.',
      );
    }
    const studentCols = schema.tables['students']?.columns ?? [];
    if (
      studentCols.length > 0 &&
      !studentCols.some((c) => c.name === 'academic_year')
    ) {
      notes.push(
        'The students table does not expose an academic_year column; promotion will update class_id and section.',
      );
    }
    return notes;
  }, [schema]);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const client = requireSupabase();
      const [cRes, sRes, aRes, tRes] = await Promise.all([
        client.from('classes').select('*'),
        client.from('students').select('*'),
        client.from('class_teacher_assignments').select('*'),
        client.from('teachers').select('*'),
      ]);

      if (cRes.error) throw cRes.error;
      if (sRes.error) throw sRes.error;

      setClasses(cRes.data ?? []);
      setStudents(sRes.data ?? []);
      setAssignments(aRes.data ?? []);
      setTeachers(tRes.data ?? []);

      if (promotionAuditTable) {
        const histRes = await client
          .from(promotionAuditTable)
          .select('*')
          .order('created_at', { ascending: false })
          .limit(50);
        if (!histRes.error) {
          setPromotionHistory(histRes.data ?? []);
        }
      } else {
        setPromotionHistory([]);
      }
    } catch (err) {
      setError(formatSupabaseError(err, 'load academic promotion data'));
    } finally {
      setLoading(false);
    }
  }, [promotionAuditTable]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const classMap = useMemo(() => new Map(classes.map((c) => [String(c.id), c])), [classes]);
  const teacherMap = useMemo(() => new Map(teachers.map((t) => [String(t.id), t])), [teachers]);
  const studentMap = useMemo(() => new Map(students.map((s) => [String(s.id), s])), [students]);

  const getGradeName = (cls: ErpRow): string =>
    String(cls.class_name ?? cls.name ?? cls.grade ?? cls.standard ?? 'Class').trim();

  const distinctGrades = useMemo(() => {
    const set = new Set<string>();
    for (const c of classes) set.add(getGradeName(c));
    return Array.from(set).sort();
  }, [classes]);

  // All class IDs across every section of the selected source grade
  const sourceClassIds = useMemo(() => {
    if (!sourceGrade) return new Set<string>();
    return new Set(
      classes.filter((c) => getGradeName(c) === sourceGrade).map((c) => String(c.id)),
    );
  }, [classes, sourceGrade]);

  const sourceStudents = useMemo(() => {
    if (!sourceGrade) return [];
    const q = searchAvailable.trim().toLowerCase();
    return students.filter((s) => {
      if (!getIsActive(s)) return false;
      if (!sourceClassIds.has(String(s.class_id ?? ''))) return false;
      if (!q) return true;
      return `${getDisplayName(s)} ${s.admission_number ?? ''} ${s.sr_number ?? ''}`
        .toLowerCase()
        .includes(q);
    });
  }, [students, sourceGrade, sourceClassIds, searchAvailable]);

  const availableStudents = useMemo(
    () => sourceStudents.filter((s) => !(String(s.id) in selectedMap)),
    [sourceStudents, selectedMap],
  );

  const selectedStudents = useMemo(
    () =>
      Object.keys(selectedMap)
        .map((id) => studentMap.get(id))
        .filter((s): s is ErpRow => Boolean(s)),
    [selectedMap, studentMap],
  );

  const selectStudent = (studentId: string) => {
    setSelectedMap((prev) => {
      if (studentId in prev) return prev; // Prevent duplicate assignment
      return { ...prev, [studentId]: defaultDestClassId };
    });
  };

  const deselectStudent = (studentId: string) => {
    setSelectedMap((prev) => {
      const next = { ...prev };
      delete next[studentId];
      return next;
    });
  };

  const selectAllAvailable = () => {
    setSelectedMap((prev) => {
      const next = { ...prev };
      for (const s of availableStudents) {
        const sid = String(s.id);
        if (!(sid in next)) next[sid] = defaultDestClassId;
      }
      return next;
    });
  };

  const clearAllSelected = () => setSelectedMap({});

  const updateStudentDestination = (studentId: string, destClassId: string) => {
    setSelectedMap((prev) => ({ ...prev, [studentId]: destClassId }));
  };

  const applyDefaultDestinationToAll = (destClassId: string) => {
    setDefaultDestClassId(destClassId);
    setSelectedMap((prev) => {
      const next: Record<string, string> = {};
      for (const sid of Object.keys(prev)) {
        next[sid] = destClassId;
      }
      return next;
    });
  };

  const missingDestinations = selectedStudents.some((s) => !selectedMap[String(s.id)]);

  const handleExecutePromotion = async () => {
    if (selectedStudents.length === 0 || missingDestinations) return;
    setExecuting(true);
    setActionError(null);
    setActionNotice(null);

    try {
      const client = requireSupabase();

      for (const stu of selectedStudents) {
        const sid = String(stu.id);
        const destClassId = selectedMap[sid];
        const destClass = classMap.get(destClassId);

        const updatePayload = filterPayloadBySchema(
          'students',
          {
            class_id: destClassId,
            academic_year: targetYear.trim() || destClass?.academic_year || undefined,
          },
          schema,
        );

        const { error: updErr } = await client
          .from('students')
          .update(updatePayload)
          .eq('id', stu.id);
        if (updErr) throw updErr;

        if (promotionAuditTable) {
          const auditPayload = filterPayloadBySchema(
            promotionAuditTable,
            {
              student_id: stu.id,
              from_class_id: stu.class_id,
              to_class_id: destClassId,
              academic_year: targetYear.trim() || destClass?.academic_year || null,
              promoted_by: user?.id ?? null,
              status: 'activated',
            },
            schema,
          );
          await client.from(promotionAuditTable).insert(auditPayload);
        }
      }

      setActionNotice(
        `Academic year promotion completed for ${selectedStudents.length} student${
          selectedStudents.length > 1 ? 's' : ''
        }. Post-activation section revisions remain available directly from the roster or this console.`,
      );
      setSelectedMap({});
      setConfirmOpen(false);
      await loadData();
    } catch (err) {
      setActionError(formatSupabaseError(err, 'execute academic year promotion'));
    } finally {
      setExecuting(false);
    }
  };

  const handleReviseActiveStudentSection = async (student: ErpRow, newClassId: string) => {
    if (!newClassId || String(student.class_id ?? '') === newClassId) return;
    setActionError(null);
    try {
      const client = requireSupabase();
      const dest = classMap.get(newClassId);
      const payload = filterPayloadBySchema(
        'students',
        {
          class_id: newClassId,
        },
        schema,
      );
      const { error: err } = await client.from('students').update(payload).eq('id', student.id);
      if (err) throw err;
      setActionNotice(
        `Revised section allocation for ${getDisplayName(student)} to ${getClassLabel(dest)}.`,
      );
      await loadData();
    } catch (err) {
      setActionError(formatSupabaseError(err, 'revise student section allocation'));
    }
  };

  return (
    <div>
      <PageHeader
        title="Academic Year Promotion"
        subtitle="School Admin controlled transition across all source sections, duplicate-safe allocation, and post-activation revisions."
        actions={
          <>
            <button
              type="button"
              onClick={() => void loadData()}
              className="inline-flex items-center gap-2 rounded-lg border border-erp-border bg-erp-surface px-3.5 py-2 text-sm font-medium text-erp-ink-2 hover:bg-erp-surface-hover whitespace-nowrap shrink-0"
            >
              <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
              <span>Reload</span>
            </button>
            <button
              type="button"
              disabled={selectedStudents.length === 0 || missingDestinations}
              onClick={() => setConfirmOpen(true)}
              className="inline-flex items-center gap-2 rounded-lg bg-erp-accent px-4 py-2 text-sm font-medium text-erp-accent-fg hover:bg-erp-accent-hover disabled:opacity-45 whitespace-nowrap shrink-0"
            >
              <ShieldCheck className="h-4 w-4" />
              <span>Start New Academic Year ({selectedStudents.length})</span>
            </button>
          </>
        }
      />

      {missingBackendNotes.length > 0 && (
        <div className="mb-5 rounded-xl border border-amber-200 dark:border-amber-800/70 bg-amber-50 dark:bg-amber-950/45 p-4 text-sm text-amber-900 dark:text-amber-100">
          <div className="flex items-start gap-3">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-700 dark:text-amber-300" />
            <div>
              <p className="font-semibold">Schema Inspection Report — Backend Notes</p>
              <ul className="mt-1.5 list-disc space-y-1 pl-4 text-xs text-amber-800 dark:text-amber-200">
                {missingBackendNotes.map((n, i) => (
                  <li key={i}>{n}</li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      )}

      {error && (
        <div className="mb-4">
          <ErrorBanner message={error} onRetry={() => void loadData()} />
        </div>
      )}
      {actionError && (
        <div className="mb-4">
          <ErrorBanner message={actionError} onDismiss={() => setActionError(null)} />
        </div>
      )}
      {actionNotice && (
        <div className="mb-4 flex items-center gap-2 rounded-xl border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50 dark:bg-emerald-950/45 px-4 py-3 text-sm text-emerald-900 dark:text-emerald-100">
          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-700 dark:text-emerald-300" />
          <span>{actionNotice}</span>
        </div>
      )}

      {/* Configuration Controls */}
      <div className="mb-6 grid grid-cols-1 gap-4 rounded-xl border border-erp-border bg-erp-surface p-5 md:grid-cols-3">
        <div>
          <label className="block text-xs font-semibold text-erp-ink-2">
            1. Source Grade (All Sections)
          </label>
          <select
            value={sourceGrade}
            onChange={(e) => {
              setSourceGrade(e.target.value);
              setSelectedMap({});
            }}
            className="mt-1.5 w-full rounded-lg border border-erp-border bg-erp-surface px-3 py-2 text-sm focus:border-erp-accent focus:outline-none"
          >
            <option value="">Select source grade...</option>
            {distinctGrades.map((g) => (
              <option key={g} value={g}>
                {g}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-xs font-semibold text-erp-ink-2">
            2. Default Destination Class &amp; Section
          </label>
          <select
            value={defaultDestClassId}
            onChange={(e) => applyDefaultDestinationToAll(e.target.value)}
            className="mt-1.5 w-full rounded-lg border border-erp-border bg-erp-surface px-3 py-2 text-sm focus:border-erp-accent focus:outline-none"
          >
            <option value="">Select destination section...</option>
            {classes.map((c) => (
              <option key={String(c.id)} value={String(c.id)}>
                {getClassLabel(c)} {c.academic_year ? `(${c.academic_year})` : ''}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-xs font-semibold text-erp-ink-2">
            3. New Academic Year Label
          </label>
          <input
            type="text"
            value={targetYear}
            onChange={(e) => setTargetYear(e.target.value)}
            placeholder="e.g. 2027-2028"
            className="mt-1.5 w-full rounded-lg border border-erp-border px-3 py-2 font-mono text-sm focus:border-erp-accent focus:outline-none"
          />
        </div>
      </div>

      {/* Dual-Pane Immediate Transfer Interface */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* Available Students */}
        <section className="flex flex-col rounded-xl border border-erp-border bg-erp-surface">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-erp-border px-5 py-4">
            <div>
              <h2 className="text-base font-semibold text-erp-ink">
                Available Students ({availableStudents.length})
              </h2>
              <p className="text-xs text-erp-muted">
                Click a student to move immediately to Selected for Promotion
              </p>
            </div>
            <button
              type="button"
              disabled={availableStudents.length === 0}
              onClick={selectAllAvailable}
              className="rounded-lg border border-erp-border bg-erp-surface px-3 py-1.5 text-xs font-medium text-erp-ink-2 hover:bg-erp-surface-hover disabled:opacity-40"
            >
              Select All
            </button>
          </div>
          <div className="border-b border-erp-border-subtle px-4 py-2.5">
            <input
              type="search"
              value={searchAvailable}
              onChange={(e) => setSearchAvailable(e.target.value)}
              placeholder="Filter available students..."
              className="w-full rounded-lg border border-erp-border bg-erp-surface-2 px-3 py-1.5 text-sm focus:border-erp-accent focus:bg-erp-surface focus:outline-none"
            />
          </div>
          <div className="max-h-[420px] divide-y divide-erp-border-subtle overflow-y-auto">
            {!sourceGrade ? (
              <p className="px-5 py-12 text-center text-sm text-erp-muted">
                Select a source grade above to list students across all sections.
              </p>
            ) : availableStudents.length === 0 ? (
              <p className="px-5 py-12 text-center text-sm text-erp-muted">
                No remaining active students in this grade.
              </p>
            ) : (
              availableStudents.map((s) => {
                const curClass = classMap.get(String(s.class_id));
                const classAssign = assignments.find(
                  (a) => String(a.class_id) === String(s.class_id) && a.is_active !== false,
                );
                const ct = classAssign ? teacherMap.get(String(classAssign.teacher_id)) : null;
                return (
                  <button
                    key={String(s.id)}
                    type="button"
                    onClick={() => selectStudent(String(s.id))}
                    className="flex w-full items-center justify-between gap-3 px-5 py-3 text-left transition-colors hover:bg-erp-surface-hover"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-erp-ink">
                        {getDisplayName(s)}
                      </p>
                      <p className="text-xs text-erp-muted">
                        {getClassLabel(curClass)} · Adm: {s.admission_number ?? '—'}
                        {ct ? ` · Class Teacher: ${getDisplayName(ct)}` : ''}
                      </p>
                    </div>
                    <ArrowRight className="h-4 w-4 shrink-0 text-erp-accent-text" />
                  </button>
                );
              })
            )}
          </div>
        </section>

        {/* Selected Students */}
        <section className="flex flex-col rounded-xl border border-erp-border bg-erp-surface">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-erp-border px-5 py-4">
            <div>
              <h2 className="text-base font-semibold text-erp-ink">
                Selected for Promotion ({selectedStudents.length})
              </h2>
              <p className="text-xs text-erp-muted">
                Assign individual destination sections or deselect back to Available
              </p>
            </div>
            <button
              type="button"
              disabled={selectedStudents.length === 0}
              onClick={clearAllSelected}
              className="rounded-lg border border-erp-border bg-erp-surface px-3 py-1.5 text-xs font-medium text-erp-ink-2 hover:bg-erp-surface-hover disabled:opacity-40"
            >
              Deselect All
            </button>
          </div>
          <div className="max-h-[470px] divide-y divide-erp-border-subtle overflow-y-auto">
            {selectedStudents.length === 0 ? (
              <p className="px-5 py-12 text-center text-sm text-erp-muted">
                No students selected yet. Click students from the Available list to stage them.
              </p>
            ) : (
              selectedStudents.map((s) => {
                const sid = String(s.id);
                const destVal = selectedMap[sid] ?? '';
                return (
                  <div
                    key={sid}
                    className="flex flex-col gap-2 px-5 py-3 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <button
                        type="button"
                        onClick={() => deselectStudent(sid)}
                        className="rounded-md border border-erp-border p-1 text-erp-muted hover:bg-erp-surface-hover hover:text-erp-ink"
                        title="Return to Available"
                      >
                        <ArrowLeft className="h-3.5 w-3.5" />
                      </button>
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-erp-ink">
                          {getDisplayName(s)}
                        </p>
                        <p className="text-xs text-erp-muted">
                          From {getClassLabel(classMap.get(String(s.class_id)))}
                        </p>
                      </div>
                    </div>
                    <select
                      value={destVal}
                      onChange={(e) => updateStudentDestination(sid, e.target.value)}
                      className={`rounded-lg border px-2.5 py-1.5 text-xs focus:border-erp-accent focus:outline-none ${
                        destVal ? 'border-erp-border bg-erp-surface text-erp-ink' : 'border-amber-300 dark:border-amber-700/70 bg-amber-50 dark:bg-amber-950/45 text-amber-900 dark:text-amber-100'
                      }`}
                    >
                      <option value="">Choose destination...</option>
                      {classes.map((c) => (
                        <option key={String(c.id)} value={String(c.id)}>
                          {getClassLabel(c)}
                        </option>
                      ))}
                    </select>
                  </div>
                );
              })
            )}
          </div>
        </section>
      </div>

      {/* Post-Activation Section Revision & Audit Section */}
      <section className="mt-6 rounded-xl border border-erp-border bg-erp-surface">
        <div className="flex items-center justify-between border-b border-erp-border px-5 py-4">
          <div className="flex items-center gap-2">
            <History className="h-4 w-4 text-erp-accent-text" />
            <h2 className="text-base font-semibold text-erp-ink">
              Post-Activation Section Revisions &amp; Audit History
            </h2>
          </div>
          <StatusText
            label={promotionAuditTable ? `Audit Table: ${promotionAuditTable}` : 'Direct Roster Revision Mode'}
            tone={promotionAuditTable ? 'success' : 'warning'}
          />
        </div>

        {promotionHistory.length > 0 ? (
          <div className="divide-y divide-erp-border-subtle">
            {promotionHistory.map((h, i) => {
              const stu = studentMap.get(String(h.student_id));
              return (
                <div key={String(h.id ?? i)} className="flex flex-wrap items-center justify-between gap-4 px-5 py-3 text-sm">
                  <div>
                    <p className="font-medium text-erp-ink">
                      {stu ? getDisplayName(stu) : `Student #${h.student_id}`}
                    </p>
                    <p className="text-xs text-erp-muted">
                      {getClassLabel(classMap.get(String(h.from_class_id)))} →{' '}
                      {getClassLabel(classMap.get(String(h.to_class_id)))} ·{' '}
                      {formatDateTime(h.created_at)}
                    </p>
                  </div>
                  {stu && (
                    <select
                      value={String(stu.class_id ?? '')}
                      onChange={(e) => void handleReviseActiveStudentSection(stu, e.target.value)}
                      className="rounded-lg border border-erp-border bg-erp-surface px-2.5 py-1.5 text-xs text-erp-ink-2"
                    >
                      {classes.map((c) => (
                        <option key={String(c.id)} value={String(c.id)}>
                          Revise: {getClassLabel(c)}
                        </option>
                      ))}
                    </select>
                  )}
                </div>
              );
            })}
          </div>
        ) : (
          <div className="px-5 py-6 text-sm text-erp-muted">
            {sourceGrade && sourceStudents.length > 0 ? (
              <div className="space-y-2">
                <p className="text-xs font-medium text-erp-ink-2">
                  Authorized Admin Post-Activation Revision for {sourceGrade}:
                </p>
                <div className="divide-y divide-erp-border-subtle rounded-lg border border-erp-border">
                  {sourceStudents.slice(0, 8).map((stu) => (
                    <div key={String(stu.id)} className="flex items-center justify-between gap-3 px-4 py-2 text-xs">
                      <span className="font-medium text-erp-ink">{getDisplayName(stu)}</span>
                      <select
                        value={String(stu.class_id ?? '')}
                        onChange={(e) => void handleReviseActiveStudentSection(stu, e.target.value)}
                        className="rounded-md border border-erp-border bg-erp-surface px-2 py-1 text-xs"
                      >
                        {classes.map((c) => (
                          <option key={String(c.id)} value={String(c.id)}>
                            {getClassLabel(c)}
                          </option>
                        ))}
                      </select>
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              'Select a source grade or complete a promotion batch to review or revise section allocations.'
            )}
          </div>
        )}
      </section>

      <ConfirmDialog
        open={confirmOpen}
        title="Confirm Start New Academic Year"
        description={`Promote ${selectedStudents.length} selected student(s) to their assigned destination classes${
          targetYear.trim() ? ` for academic year ${targetYear.trim()}` : ''
        }? Authorized admins can revise section assignments afterward if needed.`}
        confirmLabel="Confirm Promotion"
        loading={executing}
        onConfirm={handleExecutePromotion}
        onCancel={() => setConfirmOpen(false)}
      />
    </div>
  );
}
