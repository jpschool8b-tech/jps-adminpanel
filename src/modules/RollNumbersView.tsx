import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Reorder, useDragControls } from 'motion/react';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Check,
  GripVertical,
  Hash,
  ListOrdered,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Undo2,
} from 'lucide-react';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';
import { ErrorBanner } from '../components/ui/ErrorBanner';
import { PageHeader } from '../components/ui/PageHeader';
import { useAuth } from '../context/AuthContext';
import { getClassLabel, getIsActive } from '../lib/erpHelpers';
import {
  assignRollNumbersForOrder,
  assignSequentialRollNumbers,
  buildRollStudentItems,
  computeRollChanges,
  getClassRowName,
  getClassRowSection,
  getInactiveClassRollSet,
  moveItemAndRecalculate,
  parsePositiveRollNumber,
  saveRollNumberChangesToSupabase,
  sortStudentsByRollNumber,
  validateRollNumbers,
  type RollChange,
  type RollStudentItem,
} from '../lib/rollNumberUtils';
import { formatSupabaseError, requireSupabase } from '../lib/supabase';
import type { ErpRow } from '../types/erp';

interface DraggableRollRowProps {
  id: string;
  item: RollStudentItem;
  index: number;
  total: number;
  classLabel: string;
  draftRoll: string;
  manualMode: boolean;
  canReorder: boolean;
  autoSaveOnDrop: boolean;
  isDuplicate: boolean;
  isInvalid: boolean;
  hasInactiveConflict: boolean;
  saving: boolean;
  onDraftRollChange: (id: string, value: string) => void;
  onMoveBy: (index: number, delta: -1 | 1) => void;
  onDragFinish: () => void;
}

function DraggableRollRow({
  id,
  item,
  index,
  total,
  classLabel,
  draftRoll,
  manualMode,
  canReorder,
  autoSaveOnDrop,
  isDuplicate,
  isInvalid,
  hasInactiveConflict,
  saving,
  onDraftRollChange,
  onMoveBy,
  onDragFinish,
}: DraggableRollRowProps) {
  const dragControls = useDragControls();
  const parsedDraft = parsePositiveRollNumber(draftRoll);
  const changed = parsedDraft !== null && item.originalRoll !== parsedDraft;

  return (
    <Reorder.Item
      value={id}
      as="li"
      dragListener={false}
      dragControls={dragControls}
      onDragEnd={onDragFinish}
      whileDrag={{
        scale: 1.01,
        boxShadow: '0 14px 30px -10px rgba(15, 41, 66, 0.24)',
        zIndex: 20,
      }}
      className={`list-none border-b border-erp-border-subtle last:border-b-0 transition-colors ${
        isDuplicate || isInvalid
          ? 'bg-red-50/70 dark:bg-red-950/40'
          : changed
          ? 'bg-amber-50/60 dark:bg-amber-950/40'
          : 'bg-erp-surface hover:bg-erp-surface-hover/80'
      }`}
    >
      <div className="flex flex-col gap-2.5 px-3 py-3 sm:px-4 md:grid md:grid-cols-[44px_112px_minmax(0,1.6fr)_minmax(0,1fr)_minmax(0,1fr)_96px] md:items-center md:gap-3">
        {/* Mobile top row / Desktop col 1 & 2 */}
        <div className="flex items-center justify-between gap-2 md:contents">
          <div className="flex items-center gap-2.5 md:contents">
            {/* Drag Handle */}
            <div className="flex items-center justify-center">
              {manualMode && canReorder ? (
                <button
                  type="button"
                  onPointerDown={(e) => {
                    if (!saving) dragControls.start(e);
                  }}
                  disabled={saving}
                  style={{ touchAction: 'none' }}
                  title="Drag to reorder"
                  aria-label={`Drag handle for ${item.name}`}
                  className="flex h-9 w-9 cursor-grab items-center justify-center rounded-lg border border-erp-border bg-erp-surface-2 text-erp-muted transition-colors hover:border-erp-accent/50 hover:bg-erp-surface-hover hover:text-erp-accent-text active:cursor-grabbing disabled:opacity-40"
                >
                  <GripVertical className="h-4 w-4" />
                </button>
              ) : (
                <span className="flex h-9 w-9 items-center justify-center text-xs font-mono text-erp-muted tabular-nums">
                  {index + 1}
                </span>
              )}
            </div>

            {/* Roll Number */}
            <div className="flex items-center gap-2">
              {manualMode && canReorder && !autoSaveOnDrop ? (
                <input
                  type="number"
                  min={1}
                  step={1}
                  value={draftRoll}
                  disabled={saving}
                  onChange={(e) => onDraftRollChange(id, e.target.value)}
                  aria-label={`Roll number for ${item.name}`}
                  className={`w-20 rounded-lg border px-2.5 py-1.5 font-mono text-sm font-semibold tabular-nums focus:outline-none ${
                    isDuplicate || isInvalid
                      ? 'border-red-400 bg-erp-surface text-red-700 dark:text-red-300 focus:border-red-600'
                      : 'border-erp-border bg-erp-surface text-erp-accent-text focus:border-erp-accent'
                  }`}
                />
              ) : (
                <span
                  className={`inline-flex min-w-[44px] items-center justify-center rounded-lg border px-2.5 py-1 font-mono text-sm font-bold tabular-nums ${
                    isDuplicate || isInvalid
                      ? 'border-red-300 dark:border-red-800/70 bg-red-50 dark:bg-red-950/45 text-red-700 dark:text-red-300'
                      : changed
                      ? 'border-amber-300 dark:border-amber-700/70 bg-amber-100/80 dark:bg-amber-900/50 text-amber-900 dark:text-amber-100'
                      : draftRoll
                      ? 'border-erp-border bg-erp-surface-2 text-erp-accent-text'
                      : 'border-dashed border-erp-border bg-erp-surface text-erp-muted'
                  }`}
                >
                  {draftRoll || '—'}
                </span>
              )}
              {changed && (
                <span className="font-mono text-[11px] font-medium text-amber-800 dark:text-amber-200 whitespace-nowrap tabular-nums">
                  was {item.originalRoll ?? '—'}
                </span>
              )}
            </div>
          </div>

          {/* Mobile quick move controls */}
          {manualMode && canReorder && (
            <div className="flex items-center gap-1 md:hidden">
              <button
                type="button"
                onClick={() => onMoveBy(index, -1)}
                disabled={saving || index === 0}
                aria-label={`Move ${item.name} up`}
                className="rounded-lg border border-erp-border bg-erp-surface p-1.5 text-erp-ink-2 hover:bg-erp-surface-hover disabled:opacity-35"
              >
                <ArrowUp className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => onMoveBy(index, 1)}
                disabled={saving || index === total - 1}
                aria-label={`Move ${item.name} down`}
                className="rounded-lg border border-erp-border bg-erp-surface p-1.5 text-erp-ink-2 hover:bg-erp-surface-hover disabled:opacity-35"
              >
                <ArrowDown className="h-4 w-4" />
              </button>
            </div>
          )}
        </div>

        {/* Student Name */}
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold text-erp-ink">{item.name}</p>
          {(isDuplicate || isInvalid || hasInactiveConflict) && (
            <p className="mt-0.5 text-[11px] font-medium text-red-700 dark:text-red-300">
              {isInvalid
                ? 'Roll number must be a positive whole number.'
                : isDuplicate
                ? 'Duplicate roll number in this class/section.'
                : 'Matches roll number of an inactive student in this class/section.'}
            </p>
          )}
        </div>

        {/* Admission Number */}
        <div className="flex items-center justify-between text-xs md:block">
          <span className="font-medium text-erp-muted md:hidden">Admission No.</span>
          <span className="font-mono text-xs text-erp-ink-2 tabular-nums">
            {item.admissionNumber || '—'}
          </span>
        </div>

        {/* Class / Section */}
        <div className="flex items-center justify-between text-xs md:block">
          <span className="font-medium text-erp-muted md:hidden">Class &amp; Section</span>
          <span className="text-xs font-medium text-erp-ink-2">{classLabel}</span>
        </div>

        {/* Desktop quick move buttons */}
        <div className="hidden md:flex md:items-center md:justify-end md:gap-1">
          {manualMode && canReorder ? (
            <>
              <button
                type="button"
                onClick={() => onMoveBy(index, -1)}
                disabled={saving || index === 0}
                title="Move up one position"
                aria-label={`Move ${item.name} up`}
                className="rounded-lg border border-erp-border bg-erp-surface p-1.5 text-erp-ink-2 transition-colors hover:bg-erp-surface-hover hover:text-erp-accent-text disabled:opacity-35"
              >
                <ArrowUp className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => onMoveBy(index, 1)}
                disabled={saving || index === total - 1}
                title="Move down one position"
                aria-label={`Move ${item.name} down`}
                className="rounded-lg border border-erp-border bg-erp-surface p-1.5 text-erp-ink-2 transition-colors hover:bg-erp-surface-hover hover:text-erp-accent-text disabled:opacity-35"
              >
                <ArrowDown className="h-3.5 w-3.5" />
              </button>
            </>
          ) : (
            <span className="text-[11px] text-erp-muted">Locked</span>
          )}
        </div>
      </div>
    </Reorder.Item>
  );
}

export function RollNumbersView() {
  const { schema, profile, isAuthorizedAdmin } = useAuth();

  const [students, setStudents] = useState<ErpRow[]>([]);
  const [classes, setClasses] = useState<ErpRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionNotice, setActionNotice] = useState<string | null>(null);

  const [classFilter, setClassFilter] = useState('all');
  const [sectionFilter, setSectionFilter] = useState('all');
  const [search, setSearch] = useState('');

  const [manualMode, setManualMode] = useState(false);
  const [autoSaveOnDrop, setAutoSaveOnDrop] = useState(true);
  const [confirmSaveOpen, setConfirmSaveOpen] = useState(false);

  const [orderedIds, setOrderedIds] = useState<string[]>([]);
  const [draftRollMap, setDraftRollMap] = useState<Record<string, string>>({});

  const latestOrderedIdsRef = useRef<string[]>([]);
  const latestRollMapRef = useRef<Record<string, string>>({});
  const committedIdsRef = useRef<string[]>([]);
  const savingRef = useRef(false);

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
      if (cRes.error) throw cRes.error;
      setStudents(sRes.data ?? []);
      setClasses(cRes.data ?? []);
    } catch (err) {
      setError(formatSupabaseError(err, 'load roll number records'));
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

  const distinctClassNames = useMemo(() => {
    const set = new Set<string>();
    for (const c of classes) {
      const cname = getClassRowName(c);
      if (cname) set.add(cname);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  }, [classes]);

  const availableSections = useMemo(() => {
    if (classFilter === 'all') return [];
    const set = new Set<string>();
    for (const c of classes) {
      if (getClassRowName(c) === classFilter) {
        const sec = getClassRowSection(c);
        if (sec) set.add(sec);
      }
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  }, [classes, classFilter]);

  const matchingClasses = useMemo(() => {
    if (classFilter === 'all') return classes;
    return classes.filter((c) => {
      if (getClassRowName(c) !== classFilter) return false;
      if (sectionFilter !== 'all' && getClassRowSection(c) !== sectionFilter) return false;
      return true;
    });
  }, [classes, classFilter, sectionFilter]);

  const targetClassId = useMemo(() => {
    if (classFilter === 'all') return null;
    if (matchingClasses.length === 1) return String(matchingClasses[0].id);
    if (sectionFilter !== 'all') {
      const exact = matchingClasses.find((c) => getClassRowSection(c) === sectionFilter);
      return exact ? String(exact.id) : null;
    }
    return null;
  }, [classFilter, sectionFilter, matchingClasses]);

  const matchingClassIdsSet = useMemo(() => {
    const set = new Set<string>();
    for (const c of matchingClasses) set.add(String(c.id));
    return set;
  }, [matchingClasses]);

  const activeStudentsInScope = useMemo(() => {
    const filtered = students.filter((s) => {
      if (!getIsActive(s)) return false;
      if (classFilter !== 'all') {
        const cid = String(s.class_id ?? '');
        if (!matchingClassIdsSet.has(cid)) return false;
      }
      return true;
    });
    return sortStudentsByRollNumber(filtered);
  }, [students, classFilter, matchingClassIdsSet]);

  const baselineItems = useMemo(
    () => buildRollStudentItems(activeStudentsInScope),
    [activeStudentsInScope],
  );

  const itemById = useMemo(() => {
    const map = new Map<string, RollStudentItem>();
    for (const item of baselineItems) map.set(item.id, item);
    return map;
  }, [baselineItems]);

  // Synchronize working state whenever underlying scope or DB data refreshes
  const resetWorkingStateToBaseline = useCallback((items: RollStudentItem[]) => {
    const ids = items.map((i) => i.id);
    const map: Record<string, string> = {};
    for (const item of items) {
      map[item.id] = item.draftRoll;
    }
    latestOrderedIdsRef.current = ids;
    latestRollMapRef.current = map;
    committedIdsRef.current = ids;
    setOrderedIds(ids);
    setDraftRollMap(map);
  }, []);

  useEffect(() => {
    resetWorkingStateToBaseline(baselineItems);
  }, [baselineItems, resetWorkingStateToBaseline]);

  const workingItems = useMemo(() => {
    return orderedIds
      .map((id) => {
        const base = itemById.get(id);
        if (!base) return null;
        return {
          ...base,
          draftRoll: draftRollMap[id] ?? base.draftRoll,
        };
      })
      .filter((x): x is RollStudentItem => x !== null);
  }, [orderedIds, itemById, draftRollMap]);

  const inactiveRollSet = useMemo(() => {
    if (!targetClassId) return new Set<number>();
    return getInactiveClassRollSet(students, targetClassId);
  }, [students, targetClassId]);

  const validation = useMemo(() => {
    if (!targetClassId) {
      return {
        valid: true,
        duplicateValues: new Set<number>(),
        invalidIds: new Set<string>(),
        inactiveConflictIds: new Set<string>(),
        errorMessage: null,
      };
    }
    return validateRollNumbers(workingItems, inactiveRollSet);
  }, [targetClassId, workingItems, inactiveRollSet]);

  const pendingChanges = useMemo(
    () => computeRollChanges(workingItems),
    [workingItems],
  );

  const hasOrderChanged = useMemo(() => {
    if (orderedIds.length !== committedIdsRef.current.length) return true;
    return orderedIds.some((id, idx) => id !== committedIdsRef.current[idx]);
  }, [orderedIds]);

  const hasUnsavedChanges = pendingChanges.length > 0 || hasOrderChanged;

  const displayedIds = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return orderedIds;
    return orderedIds.filter((id) => {
      const item = itemById.get(id);
      if (!item) return false;
      const clsLabel = item.classId ? getClassLabel(classMap.get(item.classId)) : '';
      const roll = draftRollMap[id] ?? item.draftRoll;
      return [item.name, item.admissionNumber, item.srNumber, roll, clsLabel]
        .filter(Boolean)
        .join(' ')
        .toLowerCase()
        .includes(q);
    });
  }, [orderedIds, search, itemById, classMap, draftRollMap]);

  const canReorder =
    manualMode &&
    Boolean(targetClassId) &&
    search.trim().length === 0 &&
    isAuthorizedAdmin &&
    String(profile?.role ?? '').toLowerCase().trim() === 'admin';

  const handleClassFilterChange = (nextClass: string) => {
    setActionError(null);
    setActionNotice(null);
    setClassFilter(nextClass);
    if (nextClass === 'all') {
      setSectionFilter('all');
      return;
    }
    const matching = classes.filter((c) => getClassRowName(c) === nextClass);
    const secs = Array.from(new Set(matching.map(getClassRowSection).filter(Boolean))).sort();
    setSectionFilter(secs.length === 1 ? secs[0] : 'all');
  };

  const handleToggleManualMode = () => {
    setActionError(null);
    setActionNotice(null);

    if (!isAuthorizedAdmin || String(profile?.role ?? '').toLowerCase().trim() !== 'admin') {
      setActionError('Only authenticated School Admin users with the admin role can rearrange roll numbers.');
      return;
    }

    if (manualMode) {
      if (hasUnsavedChanges) {
        resetWorkingStateToBaseline(baselineItems);
      }
      setManualMode(false);
      return;
    }

    // Ensure a single Class & Section is selected before enabling drag-and-drop
    if (!targetClassId) {
      let chosen: ErpRow | undefined;
      if (classFilter !== 'all') {
        chosen = classes.find((c) => getClassRowName(c) === classFilter);
      }
      if (!chosen) {
        chosen =
          classes.find((c) =>
            students.some((s) => getIsActive(s) && String(s.class_id ?? '') === String(c.id)),
          ) ?? classes[0];
      }
      if (!chosen) {
        setActionError('Create at least one class and section before managing roll numbers.');
        return;
      }
      const nextClassName = getClassRowName(chosen);
      const nextSection = getClassRowSection(chosen);
      setClassFilter(nextClassName);
      setSectionFilter(nextSection || 'all');
      setActionNotice(
        `Manual sorting enabled for ${getClassLabel(chosen)}. Grab any drag handle to reorder.`,
      );
    }

    if (search.trim()) setSearch('');
    setManualMode(true);
  };

  const persistChanges = useCallback(
    async (changes: RollChange[], successSummary?: string) => {
      if (!targetClassId || changes.length === 0) return;
      if (!isAuthorizedAdmin || String(profile?.role ?? '').toLowerCase().trim() !== 'admin') {
        setActionError('Authorization denied: only authenticated School Admin users can update roll numbers.');
        return;
      }
      if (savingRef.current) return;

      savingRef.current = true;
      setSaving(true);
      setActionError(null);
      setActionNotice(null);

      try {
        const classStudentsAllStatuses = students.filter(
          (s) => String(s.class_id ?? '') === targetClassId,
        );
        const { updatedCount } = await saveRollNumberChangesToSupabase({
          changes,
          classStudentsAllStatuses,
          schema,
        });

        await loadData();
        setActionNotice(
          successSummary ??
            `Saved updated roll numbers for ${updatedCount} ${
              updatedCount === 1 ? 'student' : 'students'
            } in ${getClassLabel(classMap.get(targetClassId))}.`,
        );
      } catch (err) {
        setActionError(formatSupabaseError(err, 'save updated roll numbers'));
      } finally {
        savingRef.current = false;
        setSaving(false);
      }
    },
    [targetClassId, isAuthorizedAdmin, profile, students, schema, loadData, classMap],
  );

  const handleReorder = (nextIds: string[]) => {
    if (!canReorder || saving) return;

    const prevIds = latestOrderedIdsRef.current;
    if (
      nextIds.length === prevIds.length &&
      nextIds.every((id, i) => id === prevIds[i])
    ) {
      return;
    }

    const prevItems: RollStudentItem[] = prevIds
      .map((id) => {
        const base = itemById.get(id);
        if (!base) return null;
        return { ...base, draftRoll: latestRollMapRef.current[id] ?? base.draftRoll };
      })
      .filter((x): x is RollStudentItem => x !== null);

    const nextItems: RollStudentItem[] = nextIds
      .map((id) => {
        const base = itemById.get(id);
        if (!base) return null;
        return { ...base, draftRoll: latestRollMapRef.current[id] ?? base.draftRoll };
      })
      .filter((x): x is RollStudentItem => x !== null);

    const recalculated = assignRollNumbersForOrder(nextItems, prevItems);
    const nextRollMap: Record<string, string> = {};
    for (const item of recalculated) {
      nextRollMap[item.id] = item.draftRoll;
    }

    latestOrderedIdsRef.current = nextIds;
    latestRollMapRef.current = nextRollMap;
    setOrderedIds(nextIds);
    setDraftRollMap(nextRollMap);
  };

  const commitDropAutoSaveIfNeeded = useCallback(() => {
    if (!canReorder || !autoSaveOnDrop || savingRef.current) return;

    const ids = latestOrderedIdsRef.current;
    const rollMap = latestRollMapRef.current;
    const items = ids
      .map((id) => {
        const base = itemById.get(id);
        if (!base) return null;
        return { ...base, draftRoll: rollMap[id] ?? base.draftRoll };
      })
      .filter((x): x is RollStudentItem => x !== null);

    const check = validateRollNumbers(items, inactiveRollSet);
    if (!check.valid) {
      setActionError(check.errorMessage);
      return;
    }

    const changes = computeRollChanges(items);
    if (changes.length === 0) return;

    const summaryList = changes
      .slice(0, 4)
      .map((c) => `${c.name} (#${c.previousRoll ?? '—'} → #${c.nextRoll})`)
      .join(', ');
    const more = changes.length > 4 ? ` and ${changes.length - 4} more` : '';

    void persistChanges(
      changes,
      `Auto-saved ${changes.length} roll number ${
        changes.length === 1 ? 'update' : 'updates'
      }: ${summaryList}${more}.`,
    );
  }, [canReorder, autoSaveOnDrop, itemById, inactiveRollSet, persistChanges]);

  const handleMoveBy = (index: number, delta: -1 | 1) => {
    if (!canReorder || saving) return;
    const toIndex = index + delta;
    if (toIndex < 0 || toIndex >= orderedIds.length) return;

    const currentItems = orderedIds
      .map((id) => {
        const base = itemById.get(id);
        if (!base) return null;
        return { ...base, draftRoll: draftRollMap[id] ?? base.draftRoll };
      })
      .filter((x): x is RollStudentItem => x !== null);

    const recalculated = moveItemAndRecalculate(currentItems, index, toIndex);
    const nextIds = recalculated.map((i) => i.id);
    const nextMap: Record<string, string> = {};
    for (const item of recalculated) nextMap[item.id] = item.draftRoll;

    latestOrderedIdsRef.current = nextIds;
    latestRollMapRef.current = nextMap;
    setOrderedIds(nextIds);
    setDraftRollMap(nextMap);

    if (autoSaveOnDrop) {
      const check = validateRollNumbers(recalculated, inactiveRollSet);
      if (!check.valid) {
        setActionError(check.errorMessage);
        return;
      }
      const changes = computeRollChanges(recalculated);
      if (changes.length > 0) {
        const moved = currentItems[index];
        const newRoll = nextMap[moved.id];
        void persistChanges(
          changes,
          `Saved roll numbers: moved ${moved.name} to Roll #${newRoll} (${changes.length} students updated).`,
        );
      }
    }
  };

  const handleDraftRollChange = (id: string, value: string) => {
    setActionError(null);
    setActionNotice(null);
    const nextMap = { ...draftRollMap, [id]: value };
    latestRollMapRef.current = nextMap;
    setDraftRollMap(nextMap);
  };

  const handleAutoAssignSequential = () => {
    if (!canReorder || workingItems.length === 0) return;
    setActionError(null);
    setActionNotice(null);

    const assigned = assignSequentialRollNumbers(workingItems);
    const nextMap: Record<string, string> = {};
    for (const item of assigned) nextMap[item.id] = item.draftRoll;

    latestRollMapRef.current = nextMap;
    setDraftRollMap(nextMap);

    const changes = computeRollChanges(assigned);
    if (changes.length === 0) {
      setActionNotice('Roll numbers are already sequentially numbered 1 to ' + assigned.length + '.');
    } else {
      setActionNotice(
        `Prepared sequential roll numbers 1–${assigned.length} (${changes.length} student updates staged). Click "Save Changes" to confirm.`,
      );
    }
  };

  const handleResetToRollOrder = () => {
    setActionError(null);
    setActionNotice(null);
    const sorted = sortStudentsByRollNumber(activeStudentsInScope);
    const resetItems = buildRollStudentItems(sorted);
    resetWorkingStateToBaseline(resetItems);
    setActionNotice('List reset to ascending database roll number order.');
  };

  const handleCancelChanges = () => {
    setActionError(null);
    resetWorkingStateToBaseline(baselineItems);
    setActionNotice('Discarded unsaved roll number changes.');
  };

  const handleRequestSaveChanges = () => {
    setActionError(null);
    if (!targetClassId) {
      setActionError('Select a specific Class and Section before saving roll numbers.');
      return;
    }
    if (!validation.valid) {
      setActionError(validation.errorMessage ?? 'Please resolve duplicate or invalid roll numbers first.');
      return;
    }
    if (pendingChanges.length === 0) {
      resetWorkingStateToBaseline(baselineItems);
      setActionNotice('No roll number changes to save.');
      return;
    }
    setConfirmSaveOpen(true);
  };

  const handleConfirmBulkSave = async () => {
    setConfirmSaveOpen(false);
    await persistChanges(pendingChanges);
  };

  const selectedClassLabel = targetClassId
    ? getClassLabel(classMap.get(targetClassId))
    : classFilter === 'all'
    ? 'All Classes'
    : `${classFilter}${sectionFilter !== 'all' ? ` · ${sectionFilter}` : ' · All Sections'}`;

  return (
    <div>
      <PageHeader
        title="Roll Number Management"
        subtitle="View students in ascending roll number order, filter by class and section, and rearrange roll numbers safely."
        actions={
          <>
            <button
              type="button"
              onClick={() => void loadData()}
              disabled={loading || saving}
              className="inline-flex items-center gap-2 rounded-lg border border-erp-border bg-erp-surface px-3.5 py-2 text-sm font-medium text-erp-ink-2 transition-colors hover:bg-erp-surface-hover disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>
            <button
              type="button"
              onClick={handleToggleManualMode}
              disabled={loading || saving}
              className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                manualMode
                  ? 'bg-amber-500 text-[#091a2c] hover:bg-amber-400 font-semibold'
                  : 'bg-erp-accent text-erp-accent-fg hover:bg-erp-accent-hover'
              } disabled:opacity-50`}
            >
              <ArrowUpDown className="h-4 w-4" />
              <span>{manualMode ? 'Exit Manual Sorting' : 'Manual Sorting Mode'}</span>
            </button>
          </>
        }
      />

      {error && (
        <div className="mb-4">
          <ErrorBanner message={error} onRetry={() => void loadData()} />
        </div>
      )}
      {actionError && (
        <div className="mb-4">
          <ErrorBanner message={actionError} />
        </div>
      )}
      {actionNotice && (
        <div className="mb-4 flex items-center justify-between gap-3 rounded-xl border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50 dark:bg-emerald-950/45 px-4 py-3 text-sm text-emerald-900 dark:text-emerald-100">
          <span>{actionNotice}</span>
          <button
            type="button"
            onClick={() => setActionNotice(null)}
            className="text-xs font-semibold text-emerald-800 dark:text-emerald-200 hover:underline whitespace-nowrap shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Filters & Sorting Toolbar */}
      <div className="mb-4 rounded-xl border border-erp-border bg-erp-surface p-4 shadow-[0_1px_2px_rgba(15,41,66,0.03)]">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 lg:flex lg:flex-wrap lg:items-end">
            <div className="min-w-[170px]">
              <label
                htmlFor="roll-class-filter"
                className="mb-1 block text-xs font-semibold text-erp-ink-2"
              >
                Class
              </label>
              <select
                id="roll-class-filter"
                value={classFilter}
                disabled={saving}
                onChange={(e) => handleClassFilterChange(e.target.value)}
                className="w-full rounded-lg border border-erp-border bg-erp-surface-2 px-3 py-2 text-sm text-erp-ink focus:border-erp-accent focus:bg-erp-surface focus:outline-none"
              >
                <option value="all">All Classes</option>
                {distinctClassNames.map((cname) => (
                  <option key={cname} value={cname}>
                    {cname}
                  </option>
                ))}
              </select>
            </div>

            <div className="min-w-[150px]">
              <label
                htmlFor="roll-section-filter"
                className="mb-1 block text-xs font-semibold text-erp-ink-2"
              >
                Section
              </label>
              <select
                id="roll-section-filter"
                value={sectionFilter}
                disabled={saving || classFilter === 'all' || availableSections.length === 0}
                onChange={(e) => {
                  setActionError(null);
                  setActionNotice(null);
                  setSectionFilter(e.target.value);
                }}
                className="w-full rounded-lg border border-erp-border bg-erp-surface-2 px-3 py-2 text-sm text-erp-ink focus:border-erp-accent focus:bg-erp-surface focus:outline-none disabled:opacity-50"
              >
                <option value="all">
                  {classFilter === 'all'
                    ? 'Select a class first'
                    : availableSections.length === 0
                    ? 'No sections'
                    : 'All Sections'}
                </option>
                {availableSections.map((sec) => (
                  <option key={sec} value={sec}>
                    Section {sec}
                  </option>
                ))}
              </select>
            </div>

            <div className="min-w-[210px]">
              <label
                htmlFor="roll-search"
                className="mb-1 block text-xs font-semibold text-erp-ink-2"
              >
                Search Student
              </label>
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-erp-muted" />
                <input
                  id="roll-search"
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Name, admission no., roll no..."
                  className="w-full rounded-lg border border-erp-border bg-erp-surface-2 py-2 pl-9 pr-3 text-sm text-erp-ink placeholder:text-erp-muted focus:border-erp-accent focus:bg-erp-surface focus:outline-none"
                />
              </div>
            </div>
          </div>

          {/* Manual Sorting & Bulk Controls */}
          <div className="flex flex-wrap items-center gap-2">
            {manualMode && (
              <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-erp-border bg-erp-surface-2 px-3 py-2 text-xs font-medium text-erp-ink-2 select-none">
                <input
                  type="checkbox"
                  checked={autoSaveOnDrop}
                  disabled={saving}
                  onChange={(e) => setAutoSaveOnDrop(e.target.checked)}
                  className="h-4 w-4 rounded border-erp-border text-erp-accent-text focus:ring-erp-accent"
                />
                <span>Auto-save on drop</span>
              </label>
            )}

            {manualMode && canReorder && (
              <button
                type="button"
                onClick={handleAutoAssignSequential}
                disabled={saving || workingItems.length === 0}
                className="inline-flex items-center gap-1.5 rounded-lg border border-erp-border bg-erp-surface px-3 py-2 text-xs font-medium text-erp-ink-2 transition-colors hover:bg-erp-surface-hover disabled:opacity-45 whitespace-nowrap"
              >
                <Hash className="h-3.5 w-3.5 text-erp-accent-text" />
                <span>Renumber 1–{workingItems.length}</span>
              </button>
            )}

            <button
              type="button"
              onClick={handleResetToRollOrder}
              disabled={saving || baselineItems.length === 0}
              className="inline-flex items-center gap-1.5 rounded-lg border border-erp-border bg-erp-surface px-3 py-2 text-xs font-medium text-erp-ink-2 transition-colors hover:bg-erp-surface-hover disabled:opacity-45 whitespace-nowrap"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Reset to Roll Number Order</span>
            </button>

            {manualMode && (
              <>
                <button
                  type="button"
                  onClick={handleCancelChanges}
                  disabled={saving || !hasUnsavedChanges}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-erp-border bg-erp-surface px-3 py-2 text-xs font-medium text-erp-ink-2 transition-colors hover:bg-erp-surface-hover disabled:opacity-45 whitespace-nowrap"
                >
                  <Undo2 className="h-3.5 w-3.5" />
                  <span>Cancel Changes</span>
                </button>
                <button
                  type="button"
                  onClick={handleRequestSaveChanges}
                  disabled={saving || !hasUnsavedChanges || !validation.valid}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-erp-accent px-3.5 py-2 text-xs font-semibold text-erp-accent-fg transition-colors hover:bg-erp-accent-hover disabled:opacity-45 whitespace-nowrap"
                >
                  <Save className="h-3.5 w-3.5" />
                  <span>
                    {saving
                      ? 'Saving...'
                      : pendingChanges.length > 0
                      ? `Save Changes (${pendingChanges.length})`
                      : 'Save Changes'}
                  </span>
                </button>
              </>
            )}
          </div>
        </div>

        {/* Status / Instruction Strip */}
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-erp-border-subtle pt-3 text-xs text-erp-ink-2">
          <div className="flex flex-wrap items-center gap-2">
            <ListOrdered className="h-4 w-4 text-erp-accent-text" />
            <span>
              Showing <strong className="text-erp-ink tabular-nums">{displayedIds.length}</strong>{' '}
              active {displayedIds.length === 1 ? 'student' : 'students'} in{' '}
              <strong className="text-erp-ink">{selectedClassLabel}</strong> (ascending roll order)
            </span>
          </div>

          {manualMode ? (
            !targetClassId ? (
              <span className="font-medium text-amber-800 dark:text-amber-200">
                Select a specific Class and Section above to enable drag-and-drop reordering.
              </span>
            ) : search.trim().length > 0 ? (
              <span className="font-medium text-amber-800 dark:text-amber-200">
                Clear the search filter to drag and reorder the full class roster.
              </span>
            ) : !validation.valid ? (
              <span className="font-semibold text-red-700 dark:text-red-300">{validation.errorMessage}</span>
            ) : pendingChanges.length > 0 ? (
              <span className="font-semibold text-amber-800 dark:text-amber-200 tabular-nums">
                {pendingChanges.length} roll number{' '}
                {pendingChanges.length === 1 ? 'change' : 'changes'} pending
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 font-medium text-emerald-700 dark:text-emerald-300">
                <Check className="h-3.5 w-3.5" />
                {autoSaveOnDrop
                  ? 'Drag a handle to reorder — roll numbers auto-save to Supabase'
                  : 'Batch edit mode — click Save Changes when finished'}
              </span>
            )
          ) : (
            <span className="text-erp-muted">
              Turn on <strong>Manual Sorting Mode</strong> to drag and drop students.
            </span>
          )}
        </div>
      </div>

      {/* Roll Number Wise Student List */}
      <div className="overflow-hidden rounded-xl border border-erp-border bg-erp-surface shadow-[0_1px_2px_rgba(15,41,66,0.03)]">
        {/* Desktop Column Headers */}
        <div className="hidden border-b border-erp-border bg-erp-surface-2/80 px-4 py-3 text-xs font-semibold text-erp-ink-2 md:grid md:grid-cols-[44px_112px_minmax(0,1.6fr)_minmax(0,1fr)_minmax(0,1fr)_96px] md:items-center md:gap-3">
          <div className="text-center">{manualMode && canReorder ? 'Drag' : '#'}</div>
          <div>Roll Number</div>
          <div>Student Name</div>
          <div>Admission Number</div>
          <div>Class / Section</div>
          <div className="text-right">{manualMode && canReorder ? 'Move' : 'Order'}</div>
        </div>

        {loading ? (
          <div className="divide-y divide-erp-border-subtle p-4">
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="flex items-center gap-4 py-3">
                <div className="h-6 w-12 animate-pulse rounded bg-erp-surface-2" />
                <div className="h-5 w-1/3 animate-pulse rounded bg-erp-surface-2" />
                <div className="h-5 w-1/4 animate-pulse rounded bg-erp-surface-2" />
                <div className="h-5 flex-1 animate-pulse rounded bg-erp-surface-2" />
              </div>
            ))}
          </div>
        ) : displayedIds.length === 0 ? (
          <div className="px-6 py-12 text-center">
            <p className="text-base font-semibold text-erp-ink">
              No active students found for {selectedClassLabel}
            </p>
            <p className="mt-1 text-sm text-erp-muted">
              Select another class or section, or verify active students in Student Management.
            </p>
          </div>
        ) : (
          <Reorder.Group
            axis="y"
            as="ul"
            values={displayedIds}
            onReorder={handleReorder}
            className="m-0 divide-y divide-erp-border-subtle p-0"
          >
            {displayedIds.map((id, idx) => {
              const item = itemById.get(id);
              if (!item) return null;
              const currentDraft = draftRollMap[id] ?? item.draftRoll;
              const parsedDraft = parsePositiveRollNumber(currentDraft);
              const isDuplicate =
                Boolean(targetClassId) &&
                parsedDraft !== null &&
                validation.duplicateValues.has(parsedDraft);
              const isInvalid = Boolean(targetClassId) && validation.invalidIds.has(id);
              const hasInactiveConflict =
                Boolean(targetClassId) && validation.inactiveConflictIds.has(id);
              const clsLabel = item.classId
                ? getClassLabel(classMap.get(item.classId))
                : 'Unassigned';

              return (
                <DraggableRollRow
                  key={id}
                  id={id}
                  item={item}
                  index={idx}
                  total={displayedIds.length}
                  classLabel={clsLabel}
                  draftRoll={currentDraft}
                  manualMode={manualMode}
                  canReorder={canReorder}
                  autoSaveOnDrop={autoSaveOnDrop}
                  isDuplicate={isDuplicate}
                  isInvalid={isInvalid}
                  hasInactiveConflict={hasInactiveConflict}
                  saving={saving}
                  onDraftRollChange={handleDraftRollChange}
                  onMoveBy={handleMoveBy}
                  onDragFinish={commitDropAutoSaveIfNeeded}
                />
              );
            })}
          </Reorder.Group>
        )}
      </div>

      {/* Confirmation Dialog for Bulk Save */}
      <ConfirmDialog
        open={confirmSaveOpen}
        title="Confirm Bulk Roll Number Update"
        description={`Save ${pendingChanges.length} roll number ${
          pendingChanges.length === 1 ? 'change' : 'changes'
        } in ${selectedClassLabel}? Preview: ${pendingChanges
          .slice(0, 4)
          .map((c) => `${c.name} (#${c.previousRoll ?? '—'} → #${c.nextRoll})`)
          .join(', ')}${pendingChanges.length > 4 ? ` (+${pendingChanges.length - 4} more)` : ''}.`}
        confirmLabel="Save Roll Numbers"
        loading={saving}
        onCancel={() => setConfirmSaveOpen(false)}
        onConfirm={() => void handleConfirmBulkSave()}
      />
    </div>
  );
}
