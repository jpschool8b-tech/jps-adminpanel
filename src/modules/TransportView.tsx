import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { Plus, RefreshCw } from 'lucide-react';

import { TransportMap } from '../components/transport/TransportMap';
import { DataTable, type ColumnDef } from '../components/ui/DataTable';
import { ErrorBanner } from '../components/ui/ErrorBanner';
import { Modal } from '../components/ui/Modal';
import { PageHeader } from '../components/ui/PageHeader';
import { StatusText } from '../components/ui/StatusText';

import { getDisplayName, getIsActive, formatDateTime } from '../lib/erpHelpers';
import { formatSupabaseError, requireSupabase } from '../lib/supabase';
import type { ErpRow } from '../types/erp';

type TransportTab = 'gps' | 'buses' | 'routes' | 'assignments' | 'trips';

export function TransportView() {
  const [tab, setTab] = useState<TransportTab>('gps');

  const [buses, setBuses] = useState<ErpRow[]>([]);
  const [routes, setRoutes] = useState<ErpRow[]>([]);
  const [trips, setTrips] = useState<ErpRow[]>([]);
  const [locations, setLocations] = useState<ErpRow[]>([]);
  const [assignments, setAssignments] = useState<ErpRow[]>([]);
  const [students, setStudents] = useState<ErpRow[]>([]);

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionNotice, setActionNotice] = useState<string | null>(null);

  const [busModalOpen, setBusModalOpen] = useState(false);
  const [editingBus, setEditingBus] = useState<ErpRow | null>(null);

  const [busForm, setBusForm] = useState({
    bus_number: '',
    bus_code: '',
    registration_number: '',
    route_id: '',
    is_active: true,
  });

  const [routeModalOpen, setRouteModalOpen] = useState(false);
  const [routeForm, setRouteForm] = useState({
    route_name: '',
    start_location: '',
    destination: '',
  });

  const [assignModalOpen, setAssignModalOpen] = useState(false);
  const [assignForm, setAssignForm] = useState({
    student_id: '',
    bus_id: '',
  });

  // ---------------------------------------------------------
  // LOAD DATA FROM SUPABASE
  // ---------------------------------------------------------

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);

    try {
      const client = requireSupabase();

      const [
        busesResult,
        routesResult,
        tripsResult,
        locationsResult,
        assignmentsResult,
        studentsResult,
      ] = await Promise.all([
        client.from('buses').select('*').order('id'),
        client.from('bus_routes').select('*').order('id'),
        client.from('bus_trips').select('*').order('created_at', { ascending: false }),
        client.from('bus_locations').select('*').order('created_at', { ascending: false }).limit(50),
        client.from('student_bus_assignments').select('*'),
        client.from('students').select('*'),
      ]);

      if (busesResult.error) throw busesResult.error;
      if (routesResult.error) throw routesResult.error;
      if (tripsResult.error) throw tripsResult.error;
      if (locationsResult.error) throw locationsResult.error;
      if (assignmentsResult.error) throw assignmentsResult.error;
      if (studentsResult.error) throw studentsResult.error;

      setBuses(busesResult.data ?? []);
      setRoutes(routesResult.data ?? []);
      setTrips(tripsResult.data ?? []);
      setLocations(locationsResult.data ?? []);
      setAssignments(assignmentsResult.data ?? []);
      setStudents(studentsResult.data ?? []);
    } catch (err) {
      setError(formatSupabaseError(err, 'load transport records'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  // ---------------------------------------------------------
  // LOOKUP MAPS
  // ---------------------------------------------------------

  const busMap = useMemo(
    () => new Map(buses.map((bus) => [String(bus.id), bus])),
    [buses],
  );

  const routeMap = useMemo(
    () => new Map(routes.map((route) => [String(route.id), route])),
    [routes],
  );

  const studentMap = useMemo(
    () => new Map(students.map((student) => [String(student.id), student])),
    [students],
  );

  // IMPORTANT:
  // Actual relationship:
  // buses.route_id = bus_routes.id
  //
  // bus_routes does NOT have a bus_id column.

  const routesByBusId = useMemo(() => {
    const result = new Map<string, ErpRow[]>();

    for (const bus of buses) {
      if (bus.route_id == null) continue;

      const route = routeMap.get(String(bus.route_id));
      if (!route) continue;

      result.set(String(bus.id), [route]);
    }

    return result;
  }, [buses, routeMap]);

  const busesByRouteId = useMemo(() => {
    const result = new Map<string, ErpRow[]>();

    for (const bus of buses) {
      if (bus.route_id == null) continue;

      const routeId = String(bus.route_id);
      const existing = result.get(routeId) ?? [];

      existing.push(bus);
      result.set(routeId, existing);
    }

    return result;
  }, [buses]);

  // ---------------------------------------------------------
  // BUS FORM
  // ---------------------------------------------------------

  const openAddBusModal = () => {
    setEditingBus(null);
    setActionError(null);

    setBusForm({
      bus_number: '',
      bus_code: '',
      registration_number: '',
      route_id: '',
      is_active: true,
    });

    setBusModalOpen(true);
  };

  const openEditBusModal = (bus: ErpRow) => {
    setEditingBus(bus);
    setActionError(null);

    setBusForm({
      bus_number: String(bus.bus_number ?? ''),
      bus_code: String(bus.bus_code ?? ''),
      registration_number: String(bus.registration_number ?? ''),
      route_id: bus.route_id == null ? '' : String(bus.route_id),
      is_active: getIsActive(bus),
    });

    setBusModalOpen(true);
  };

  const handleSaveBus = async (event: FormEvent) => {
    event.preventDefault();

    setSaving(true);
    setActionError(null);
    setActionNotice(null);

    try {
      const client = requireSupabase();

      const busNumber = busForm.bus_number.trim();

      if (!busNumber) {
        throw new Error('Bus number is required.');
      }

      const duplicate = buses.find(
        (bus) =>
          String(bus.bus_number ?? '').trim().toLowerCase() === busNumber.toLowerCase() &&
          (!editingBus || String(bus.id) !== String(editingBus.id)),
      );

      if (duplicate) {
        throw new Error(`Bus number ${busNumber} already exists.`);
      }

      const payload = {
        bus_number: busNumber,
        bus_code: busForm.bus_code.trim() || null,
        registration_number: busForm.registration_number.trim() || null,
        route_id: busForm.route_id ? Number(busForm.route_id) : null,
        is_active: busForm.is_active,
      };

      if (editingBus) {
        const { error: updateError } = await client
          .from('buses')
          .update(payload)
          .eq('id', editingBus.id);

        if (updateError) throw updateError;

        setActionNotice(`Bus ${busNumber} updated successfully.`);
      } else {
        const { error: insertError } = await client
          .from('buses')
          .insert(payload);

        if (insertError) throw insertError;

        setActionNotice(`Bus ${busNumber} added successfully.`);
      }

      setBusModalOpen(false);
      await loadData();
    } catch (err) {
      setActionError(formatSupabaseError(err, 'save bus'));
    } finally {
      setSaving(false);
    }
  };

  const handleToggleBusActive = async (bus: ErpRow) => {
    setActionError(null);
    setActionNotice(null);

    try {
      const client = requireSupabase();
      const nextActive = !getIsActive(bus);

      const { error: updateError } = await client
        .from('buses')
        .update({ is_active: nextActive })
        .eq('id', bus.id);

      if (updateError) throw updateError;

      setActionNotice(
        `Bus ${bus.bus_number} is now ${nextActive ? 'Active' : 'Inactive'}.`,
      );

      await loadData();
    } catch (err) {
      setActionError(formatSupabaseError(err, 'update bus status'));
    }
  };

  // ---------------------------------------------------------
  // ROUTE FORM
  // ---------------------------------------------------------

  const openAddRouteModal = () => {
    setActionError(null);

    setRouteForm({
      route_name: '',
      start_location: '',
      destination: '',
    });

    setRouteModalOpen(true);
  };

  const handleAddRoute = async (event: FormEvent) => {
    event.preventDefault();

    setSaving(true);
    setActionError(null);
    setActionNotice(null);

    try {
      const client = requireSupabase();

      const routeName = routeForm.route_name.trim();

      if (!routeName) {
        throw new Error('Route name is required.');
      }

      const { error: insertError } = await client
        .from('bus_routes')
        .insert({
          route_name: routeName,
          start_location: routeForm.start_location.trim() || null,
          destination: routeForm.destination.trim() || null,
        });

      if (insertError) throw insertError;

      setRouteModalOpen(false);
      setActionNotice(`Route "${routeName}" created successfully.`);

      await loadData();
    } catch (err) {
      setActionError(formatSupabaseError(err, 'add bus route'));
    } finally {
      setSaving(false);
    }
  };

  // ---------------------------------------------------------
  // STUDENT ASSIGNMENT
  // ---------------------------------------------------------

  const handleAssignStudent = async (event: FormEvent) => {
    event.preventDefault();

    setSaving(true);
    setActionError(null);
    setActionNotice(null);

    try {
      const client = requireSupabase();

      if (!assignForm.student_id) {
        throw new Error('Please select a student.');
      }

      if (!assignForm.bus_id) {
        throw new Error('Please select a bus.');
      }

      const selectedBus = busMap.get(assignForm.bus_id);

      if (!selectedBus || selectedBus.is_active !== true) {
        throw new Error('Selected bus is not active or does not exist.');
      }

      // One assignment per student.
      // The database has a unique index on student_id.
      const { error: saveError } = await client
        .from('student_bus_assignments')
        .upsert(
          {
            student_id: Number(assignForm.student_id),
            bus_id: Number(assignForm.bus_id),
            assigned_at: new Date().toISOString(),
          },
          { onConflict: 'student_id' },
        );

      if (saveError) throw saveError;

      setAssignModalOpen(false);
      setAssignForm({ student_id: '', bus_id: '' });

      setActionNotice('Student bus assignment saved successfully.');

      await loadData();
    } catch (err) {
      setActionError(formatSupabaseError(err, 'assign student to bus'));
    } finally {
      setSaving(false);
    }
  };

  // ---------------------------------------------------------
  // BUS TABLE
  // ---------------------------------------------------------

  const busColumns: ColumnDef<ErpRow>[] = [
    {
      key: 'number',
      header: 'Bus Number & Code',
      render: (bus) => (
        <div>
          <span className="font-mono font-medium text-erp-ink">
            {bus.bus_number ?? `Bus #${bus.id}`}
          </span>

          {bus.bus_code && (
            <span className="ml-2 font-mono text-xs text-erp-muted">
              ({bus.bus_code})
            </span>
          )}
        </div>
      ),
    },
    {
      key: 'registration',
      header: 'Registration',
      render: (bus) => (
        <span className="font-mono text-xs text-erp-ink-2">
          {bus.registration_number ?? '—'}
        </span>
      ),
    },
    {
      key: 'routes',
      header: 'Assigned Routes',
      render: (bus) => {
        const assignedRoutes = routesByBusId.get(String(bus.id)) ?? [];

        return (
          <span className="text-xs text-erp-ink-2">
            {assignedRoutes.length
              ? assignedRoutes.map((route) => route.route_name).join(', ')
              : 'No routes'}
          </span>
        );
      },
    },
    {
      key: 'status',
      header: 'Status',
      render: (bus) => (
        <StatusText
          label={getIsActive(bus) ? 'Active' : 'Inactive'}
          tone={getIsActive(bus) ? 'success' : 'neutral'}
        />
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (bus) => {
        const active = getIsActive(bus);

        return (
          <div className="inline-flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => openEditBusModal(bus)}
              className="rounded-lg border border-erp-border bg-erp-surface px-2.5 py-1 text-xs font-medium text-erp-ink-2 hover:bg-erp-surface-hover"
            >
              Edit
            </button>

            <button
              type="button"
              onClick={() => void handleToggleBusActive(bus)}
              className={`rounded-lg px-2.5 py-1 text-xs font-medium ${
                active
                  ? 'text-red-700 dark:text-red-300 hover:bg-red-50 dark:hover:bg-red-950/50'
                  : 'text-emerald-700 dark:text-emerald-300 hover:bg-emerald-50 dark:hover:bg-emerald-950/50'
              }`}
            >
              {active ? 'Deactivate' : 'Activate'}
            </button>
          </div>
        );
      },
    },
  ];

  // ---------------------------------------------------------
  // ROUTE TABLE
  // ---------------------------------------------------------

  const routeColumns: ColumnDef<ErpRow>[] = [
    {
      key: 'name',
      header: 'Route Name',
      render: (route) => (
        <span className="font-medium text-erp-ink">
          {route.route_name ?? '—'}
        </span>
      ),
    },
    {
      key: 'bus',
      header: 'Assigned Bus',
      render: (route) => {
        const assignedBuses = busesByRouteId.get(String(route.id)) ?? [];

        return (
          <span className="font-mono text-xs text-erp-ink-2">
            {assignedBuses.length
              ? assignedBuses.map((bus) => bus.bus_number).join(', ')
              : 'No Bus Assigned'}
          </span>
        );
      },
    },
    {
      key: 'path',
      header: 'Endpoints',
      render: (route) => (
        <span className="text-erp-ink-2">
          {[route.start_location, route.destination]
            .filter(Boolean)
            .join(' → ') || '—'}
        </span>
      ),
    },
  ];

  // ---------------------------------------------------------
  // STUDENT ASSIGNMENT TABLE
  // ---------------------------------------------------------

  const assignmentColumns: ColumnDef<ErpRow>[] = [
    {
      key: 'student',
      header: 'Student',
      render: (assignment) => {
        const student = studentMap.get(String(assignment.student_id));

        return (
          <span className="font-medium text-erp-ink">
            {student
              ? getDisplayName(student)
              : `Student #${assignment.student_id}`}
          </span>
        );
      },
    },
    {
      key: 'bus',
      header: 'Bus',
      render: (assignment) => {
        const bus = busMap.get(String(assignment.bus_id));

        return (
          <span className="font-mono text-xs text-erp-ink-2">
            {bus?.bus_number ?? '—'}
          </span>
        );
      },
    },
    {
      key: 'route',
      header: 'Route',
      render: (assignment) => {
        const bus = busMap.get(String(assignment.bus_id));
        const route = bus?.route_id
          ? routeMap.get(String(bus.route_id))
          : undefined;

        return (
          <span className="text-erp-ink-2">
            {route?.route_name ?? 'Route Not Assigned'}
          </span>
        );
      },
    },
    {
      key: 'assigned',
      header: 'Assigned At',
      render: (assignment) => (
        <span className="text-xs text-erp-ink-2">
          {assignment.assigned_at
            ? formatDateTime(assignment.assigned_at)
            : '—'}
        </span>
      ),
    },
  ];

  // ---------------------------------------------------------
  // TRIP TABLE
  // ---------------------------------------------------------

  const tripColumns: ColumnDef<ErpRow>[] = [
    {
      key: 'bus',
      header: 'Bus',
      render: (trip) => {
        const bus = busMap.get(String(trip.bus_id));

        return (
          <span className="font-mono font-medium text-erp-ink">
            {bus?.bus_number ?? `Bus #${trip.bus_id ?? '—'}`}
          </span>
        );
      },
    },
    {
      key: 'route',
      header: 'Route',
      render: (trip) => {
        const bus = busMap.get(String(trip.bus_id));
        const route = bus?.route_id
          ? routeMap.get(String(bus.route_id))
          : undefined;

        return (
          <span className="text-erp-ink-2">
            {route?.route_name ?? '—'}
          </span>
        );
      },
    },
    {
      key: 'started',
      header: 'Started At',
      render: (trip) => (
        <span className="font-mono text-xs text-erp-ink-2">
          {formatDateTime(trip.started_at ?? trip.created_at)}
        </span>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (trip) => {
        const status = String(trip.status ?? 'unknown').toLowerCase();

        const isLive = [
          'active',
          'in_progress',
          'ongoing',
          'started',
        ].includes(status);

        return (
          <StatusText
            label={status.replace(/^\w/, (character) => character.toUpperCase())}
            tone={isLive ? 'success' : 'neutral'}
          />
        );
      },
    },
  ];

  // ---------------------------------------------------------
  // PAGE
  // ---------------------------------------------------------

  return (
    <div>
      <PageHeader
        title="Transport Management & GPS"
        subtitle="Manage buses, routes, student transport assignments, trips, and live GPS coordinates."
        actions={
          <>
            <button
              type="button"
              onClick={() => void loadData()}
              className="inline-flex items-center gap-2 rounded-lg border border-erp-border bg-erp-surface px-3.5 py-2 text-sm font-medium text-erp-ink-2 hover:bg-erp-surface-hover"
            >
              <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
              Refresh
            </button>

            <button
              type="button"
              onClick={() => {
                if (tab === 'routes') {
                  openAddRouteModal();
                } else if (tab === 'assignments') {
                  setActionError(null);
                  setAssignForm({ student_id: '', bus_id: '' });
                  setAssignModalOpen(true);
                } else {
                  openAddBusModal();
                }
              }}
              className="inline-flex items-center gap-2 rounded-lg bg-erp-accent px-4 py-2 text-sm font-medium text-erp-accent-fg hover:bg-erp-accent-hover"
            >
              <Plus className="h-4 w-4" />
              {tab === 'routes'
                ? 'Add Route'
                : tab === 'assignments'
                  ? 'Assign Student'
                  : 'Add Bus'}
            </button>
          </>
        }
      />

      <div className="mb-5 flex w-fit flex-wrap items-center gap-1 rounded-lg border border-erp-border bg-erp-surface-2 p-1">
        {[
          { id: 'gps', label: `Live GPS (${locations.length})` },
          { id: 'buses', label: `Buses (${buses.length})` },
          { id: 'routes', label: `Routes (${routes.length})` },
          { id: 'assignments', label: `Student Assignments (${assignments.length})` },
          { id: 'trips', label: `Trips (${trips.length})` },
        ].map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setTab(item.id as TransportTab)}
            className={`rounded-md px-3 py-1.5 text-sm font-medium ${
              tab === item.id
                ? 'bg-erp-surface text-erp-ink shadow-sm'
                : 'text-erp-ink-2'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {actionError && (
        <div className="mb-4">
          <ErrorBanner
            message={actionError}
            onDismiss={() => setActionError(null)}
          />
        </div>
      )}

      {actionNotice && (
        <div className="mb-4 rounded-xl border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50 dark:bg-emerald-950/45 px-4 py-3 text-sm text-emerald-900 dark:text-emerald-100">
          {actionNotice}
        </div>
      )}

      {error && (
        <div className="mb-4">
          <ErrorBanner
            message={error}
            onRetry={() => void loadData()}
          />
        </div>
      )}

      {tab === 'gps' && (
        <div className="space-y-4">
          <TransportMap locations={locations} buses={buses} />

          <DataTable
            rows={locations}
            columns={[
              {
                key: 'bus',
                header: 'Bus',
                render: (location) => {
                  const bus = busMap.get(String(location.bus_id));

                  return (
                    <span className="font-mono font-medium">
                      {bus?.bus_number ?? `Bus #${location.bus_id ?? '—'}`}
                    </span>
                  );
                },
              },
              {
                key: 'coordinates',
                header: 'Coordinates',
                render: (location) => (
                  <span className="font-mono text-xs">
                    {location.latitude ?? location.lat ?? '—'},{' '}
                    {location.longitude ?? location.lng ?? location.lon ?? '—'}
                  </span>
                ),
              },
              {
                key: 'time',
                header: 'Recorded At',
                render: (location) => (
                  <span className="font-mono text-xs text-erp-muted">
                    {formatDateTime(location.recorded_at ?? location.created_at)}
                  </span>
                ),
              },
            ]}
            rowKey={(location, index) => String(location.id ?? index)}
            loading={loading}
            pageSize={6}
            emptyTitle="No GPS location logs"
            emptyDescription="No rows exist in bus_locations yet."
          />
        </div>
      )}

      {tab === 'buses' && (
        <DataTable
          rows={buses}
          columns={busColumns}
          rowKey={(bus, index) => String(bus.id ?? index)}
          loading={loading}
          emptyTitle="No buses registered"
        />
      )}

      {tab === 'routes' && (
        <DataTable
          rows={routes}
          columns={routeColumns}
          rowKey={(route, index) => String(route.id ?? index)}
          loading={loading}
          emptyTitle="No bus routes created"
        />
      )}

      {tab === 'assignments' && (
        <DataTable
          rows={assignments}
          columns={assignmentColumns}
          rowKey={(assignment, index) => String(assignment.id ?? index)}
          loading={loading}
          emptyTitle="No student bus assignments"
        />
      )}

      {tab === 'trips' && (
        <DataTable
          rows={trips}
          columns={tripColumns}
          rowKey={(trip, index) => String(trip.id ?? index)}
          loading={loading}
          emptyTitle="No bus trips logged"
        />
      )}

      {/* ADD / EDIT BUS MODAL */}

      <Modal
        open={busModalOpen}
        title={editingBus ? 'Edit Bus Record' : 'Add Bus'}
        onClose={() => setBusModalOpen(false)}
      >
        <form onSubmit={handleSaveBus} className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-medium text-erp-ink-2">
                Bus Number *
              </label>
              <input
                type="text"
                required
                value={busForm.bus_number}
                onChange={(event) =>
                  setBusForm({ ...busForm, bus_number: event.target.value })
                }
                className="mt-1 w-full rounded-lg border border-erp-border px-3 py-2 text-sm"
                placeholder="e.g. 29"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-erp-ink-2">
                Bus Code
              </label>
              <input
                type="text"
                value={busForm.bus_code}
                onChange={(event) =>
                  setBusForm({ ...busForm, bus_code: event.target.value })
                }
                className="mt-1 w-full rounded-lg border border-erp-border px-3 py-2 text-sm"
                placeholder="e.g. BUS-001"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-erp-ink-2">
                Registration Number
              </label>
              <input
                type="text"
                value={busForm.registration_number}
                onChange={(event) =>
                  setBusForm({
                    ...busForm,
                    registration_number: event.target.value,
                  })
                }
                className="mt-1 w-full rounded-lg border border-erp-border px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-erp-ink-2">
                Assigned Route
              </label>
              <select
                value={busForm.route_id}
                onChange={(event) =>
                  setBusForm({ ...busForm, route_id: event.target.value })
                }
                className="mt-1 w-full rounded-lg border border-erp-border bg-erp-surface px-3 py-2 text-sm"
              >
                <option value="">No Route</option>
                {routes.map((route) => (
                  <option key={String(route.id)} value={String(route.id)}>
                    {route.route_name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="flex items-center gap-2 pt-2">
            <input
              type="checkbox"
              id="bus-active"
              checked={busForm.is_active}
              onChange={(event) =>
                setBusForm({ ...busForm, is_active: event.target.checked })
              }
              className="rounded border-erp-border"
            />
            <label htmlFor="bus-active" className="text-sm text-erp-ink-2">
              Bus Active in Fleet
            </label>
          </div>

          <div className="flex justify-end gap-3 border-t border-erp-border-subtle pt-4">
            <button
              type="button"
              onClick={() => setBusModalOpen(false)}
              className="rounded-lg border border-erp-border px-4 py-2 text-sm font-medium text-erp-ink-2"
            >
              Cancel
            </button>

            <button
              type="submit"
              disabled={saving}
              className="rounded-lg bg-erp-accent px-4 py-2 text-sm font-medium text-erp-accent-fg disabled:opacity-50"
            >
              {saving ? 'Saving...' : 'Save Bus'}
            </button>
          </div>
        </form>
      </Modal>

      {/* ADD ROUTE MODAL */}

      <Modal
        open={routeModalOpen}
        title="Add Bus Route"
        onClose={() => setRouteModalOpen(false)}
      >
        <form onSubmit={handleAddRoute} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-erp-ink-2">
              Route Name *
            </label>
            <input
              type="text"
              required
              value={routeForm.route_name}
              onChange={(event) =>
                setRouteForm({ ...routeForm, route_name: event.target.value })
              }
              className="mt-1 w-full rounded-lg border border-erp-border px-3 py-2 text-sm"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-erp-ink-2">
              Start Location
            </label>
            <input
              type="text"
              value={routeForm.start_location}
              onChange={(event) =>
                setRouteForm({
                  ...routeForm,
                  start_location: event.target.value,
                })
              }
              className="mt-1 w-full rounded-lg border border-erp-border px-3 py-2 text-sm"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-erp-ink-2">
              Destination
            </label>
            <input
              type="text"
              value={routeForm.destination}
              onChange={(event) =>
                setRouteForm({
                  ...routeForm,
                  destination: event.target.value,
                })
              }
              className="mt-1 w-full rounded-lg border border-erp-border px-3 py-2 text-sm"
            />
          </div>

          <div className="flex justify-end gap-3 border-t border-erp-border-subtle pt-4">
            <button
              type="button"
              onClick={() => setRouteModalOpen(false)}
              className="rounded-lg border border-erp-border px-4 py-2 text-sm font-medium text-erp-ink-2"
            >
              Cancel
            </button>

            <button
              type="submit"
              disabled={saving}
              className="rounded-lg bg-erp-accent px-4 py-2 text-sm font-medium text-erp-accent-fg disabled:opacity-50"
            >
              {saving ? 'Saving...' : 'Save Route'}
            </button>
          </div>
        </form>
      </Modal>

      {/* ASSIGN STUDENT MODAL */}

      <Modal
        open={assignModalOpen}
        title="Assign Student to Bus"
        onClose={() => setAssignModalOpen(false)}
      >
        <form onSubmit={handleAssignStudent} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-erp-ink-2">
              Student *
            </label>
            <select
              required
              value={assignForm.student_id}
              onChange={(event) =>
                setAssignForm({
                  ...assignForm,
                  student_id: event.target.value,
                })
              }
              className="mt-1 w-full rounded-lg border border-erp-border bg-erp-surface px-3 py-2 text-sm"
            >
              <option value="">Select student</option>
              {students
                .filter((student) => getIsActive(student))
                .map((student) => (
                  <option key={String(student.id)} value={String(student.id)}>
                    {getDisplayName(student)}
                  </option>
                ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-erp-ink-2">
              Bus *
            </label>
            <select
              required
              value={assignForm.bus_id}
              onChange={(event) =>
                setAssignForm({ ...assignForm, bus_id: event.target.value })
              }
              className="mt-1 w-full rounded-lg border border-erp-border bg-erp-surface px-3 py-2 text-sm"
            >
              <option value="">Select bus</option>
              {buses
                .filter((bus) => bus.is_active === true)
                .map((bus) => (
                  <option key={String(bus.id)} value={String(bus.id)}>
                    {bus.bus_number}
                  </option>
                ))}
            </select>
          </div>

          <p className="text-xs text-erp-muted">
            The route linked to the selected bus will be displayed automatically.
            A route is not required to assign a bus.
          </p>

          <div className="flex justify-end gap-3 border-t border-erp-border-subtle pt-4">
            <button
              type="button"
              onClick={() => setAssignModalOpen(false)}
              className="rounded-lg border border-erp-border px-4 py-2 text-sm font-medium text-erp-ink-2"
            >
              Cancel
            </button>

            <button
              type="submit"
              disabled={saving}
              className="rounded-lg bg-erp-accent px-4 py-2 text-sm font-medium text-erp-accent-fg disabled:opacity-50"
            >
              {saving ? 'Saving...' : 'Assign'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}