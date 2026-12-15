import { useState, type FormEvent } from 'react';
import { Database, LogOut, Palette, RefreshCw, Save, ShieldCheck } from 'lucide-react';
import { ErrorBanner } from '../components/ui/ErrorBanner';
import { PageHeader } from '../components/ui/PageHeader';
import { StatusText } from '../components/ui/StatusText';
import { ThemeSwitcher } from '../components/ui/ThemeSwitcher';
import { useAuth } from '../context/AuthContext';
import { filterPayloadBySchema, formatDateTime, getDisplayName } from '../lib/erpHelpers';
import { formatSupabaseError, requireSupabase } from '../lib/supabase';
import { EXPECTED_SUPABASE_TABLES, OPTIONAL_PROMOTION_TABLES } from '../types/erp';

export function SettingsView() {
  const { user, profile, schema, schemaLoading, refreshSchema, refreshProfile, signOut } =
    useAuth();
  const [tab, setTab] = useState<'profile' | 'appearance' | 'schema' | 'preferences'>('profile');

  const [fullName, setFullName] = useState(getDisplayName(profile, ''));
  const [phone, setPhone] = useState(String(profile?.phone ?? ''));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [notifPrefs, setNotifPrefs] = useState({
    pinResetAlerts: true,
    lowStockAlerts: true,
    transportTripAlerts: true,
  });

  const handleSaveProfile = async (e: FormEvent) => {
    e.preventDefault();
    if (!profile) return;
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const client = requireSupabase();
      const payload = filterPayloadBySchema(
        'profiles',
        {
          full_name: fullName.trim(),
          name: fullName.trim(),
          phone: phone.trim() || null,
        },
        schema,
      );
      const { error: err } = await client.from('profiles').update(payload).eq('id', profile.id);
      if (err) throw err;
      await refreshProfile();
      setNotice('Administrator profile updated in Supabase.');
    } catch (err) {
      setError(formatSupabaseError(err, 'update administrator profile'));
    } finally {
      setSaving(false);
    }
  };

  const allInspectedTables = [...EXPECTED_SUPABASE_TABLES, ...OPTIONAL_PROMOTION_TABLES];

  return (
    <div>
      <PageHeader
        title="Admin Settings & Schema Inspector"
        subtitle="Manage your administrator profile, switch ERP color themes, inspect live Supabase tables, or sign out."
        actions={
          <button
            type="button"
            onClick={() => void signOut()}
            className="inline-flex items-center gap-2 rounded-lg border border-red-200 bg-erp-surface px-4 py-2 text-sm font-medium text-red-700 hover:bg-red-50 dark:border-red-900/60 dark:text-red-300 dark:hover:bg-red-950/40 whitespace-nowrap shrink-0"
          >
            <LogOut className="h-4 w-4" />
            <span>Secure Logout</span>
          </button>
        }
      />

      <div className="mb-6 flex flex-wrap items-center gap-1 rounded-lg border border-erp-border bg-erp-surface-2 p-1 w-fit">
        <button
          type="button"
          onClick={() => setTab('profile')}
          className={`rounded-md px-3.5 py-1.5 text-sm font-medium transition-colors whitespace-nowrap ${
            tab === 'profile'
              ? 'bg-erp-surface text-erp-ink shadow-sm'
              : 'text-erp-muted hover:text-erp-ink'
          }`}
        >
          Admin &amp; School Info
        </button>
        <button
          type="button"
          onClick={() => setTab('appearance')}
          className={`inline-flex items-center gap-1.5 rounded-md px-3.5 py-1.5 text-sm font-medium transition-colors whitespace-nowrap ${
            tab === 'appearance'
              ? 'bg-erp-surface text-erp-ink shadow-sm'
              : 'text-erp-muted hover:text-erp-ink'
          }`}
        >
          <Palette className="h-3.5 w-3.5" />
          <span>Appearance &amp; Themes</span>
        </button>
        <button
          type="button"
          onClick={() => setTab('schema')}
          className={`rounded-md px-3.5 py-1.5 text-sm font-medium transition-colors whitespace-nowrap ${
            tab === 'schema'
              ? 'bg-erp-surface text-erp-ink shadow-sm'
              : 'text-erp-muted hover:text-erp-ink'
          }`}
        >
          Supabase Schema &amp; RLS
        </button>
        <button
          type="button"
          onClick={() => setTab('preferences')}
          className={`rounded-md px-3.5 py-1.5 text-sm font-medium transition-colors whitespace-nowrap ${
            tab === 'preferences'
              ? 'bg-erp-surface text-erp-ink shadow-sm'
              : 'text-erp-muted hover:text-erp-ink'
          }`}
        >
          Notifications
        </button>
      </div>

      {error && (
        <div className="mb-4">
          <ErrorBanner message={error} onDismiss={() => setError(null)} />
        </div>
      )}
      {notice && (
        <div className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900 dark:border-emerald-800/70 dark:bg-emerald-950/45 dark:text-emerald-200">
          {notice}
        </div>
      )}

      {tab === 'appearance' && (
        <section className="rounded-xl border border-erp-border bg-erp-surface p-6">
          <div className="mb-5">
            <h2 className="text-base font-semibold text-erp-ink">ERP Color &amp; Gradient Themes</h2>
            <p className="mt-1 text-xs text-erp-muted">
              Choose between light gradient themes (Purple Peach, Sky Mint, Rose Cream) as well as Light, Lavender, Sunset, Emerald, Dark, and Neon. Changes apply immediately across all modules and stay saved on this device.
            </p>
          </div>
          <ThemeSwitcher variant="cards" />
        </section>
      )}

      {tab === 'profile' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <section className="rounded-xl border border-erp-border bg-erp-surface p-6">
            <h2 className="text-base font-semibold text-erp-ink">Administrator Profile</h2>
            <p className="mt-1 text-xs text-erp-muted">
              Authenticated via Supabase Auth · Role verified in <code className="font-mono">profiles</code>
            </p>
            <form onSubmit={handleSaveProfile} className="mt-5 space-y-4">
              <div>
                <label className="block text-xs font-medium text-erp-ink-2">Email Address</label>
                <input
                  type="email"
                  disabled
                  value={user?.email ?? ''}
                  className="mt-1 w-full rounded-lg border border-erp-border bg-erp-surface-2 px-3 py-2 text-sm text-erp-muted"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-erp-ink-2">Full Name</label>
                <input
                  type="text"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-erp-border bg-erp-surface px-3 py-2 text-sm text-erp-ink focus:border-erp-accent focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-erp-ink-2">Phone</label>
                <input
                  type="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-erp-border bg-erp-surface px-3 py-2 text-sm text-erp-ink focus:border-erp-accent focus:outline-none"
                />
              </div>
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-2 rounded-lg bg-erp-accent px-4 py-2 text-sm font-medium text-erp-accent-fg hover:bg-erp-accent-hover disabled:opacity-60"
              >
                <Save className="h-4 w-4" />
                <span>{saving ? 'Saving...' : 'Save Profile'}</span>
              </button>
            </form>
          </section>

          <section className="rounded-xl border border-erp-border bg-erp-surface p-6">
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-5 w-5 text-erp-accent-text" />
              <h2 className="text-base font-semibold text-erp-ink">
                Security &amp; Academic Session Info
              </h2>
            </div>
            <dl className="mt-5 divide-y divide-erp-border-subtle text-sm">
              <div className="flex justify-between py-3">
                <dt className="text-erp-muted">Profile Role</dt>
                <dd className="font-mono font-medium text-erp-ink">
                  {String(profile?.role ?? 'admin')}
                </dd>
              </div>
              <div className="flex justify-between py-3">
                <dt className="text-erp-muted">Account Status</dt>
                <dd>
                  <StatusText label="Active Administrator" tone="success" />
                </dd>
              </div>
              <div className="flex justify-between py-3">
                <dt className="text-erp-muted">User ID</dt>
                <dd className="font-mono text-xs text-erp-ink-2">{user?.id}</dd>
              </div>
              <div className="flex justify-between py-3">
                <dt className="text-erp-muted">Optional school_settings table</dt>
                <dd className="text-xs text-erp-ink-2">
                  {schema?.tables['school_settings']?.exists
                    ? 'Connected'
                    : 'Not present in existing schema'}
                </dd>
              </div>
              <div className="flex justify-between py-3">
                <dt className="text-erp-muted">Last Schema Inspection</dt>
                <dd className="font-mono text-xs text-erp-ink-2">
                  {schema ? formatDateTime(schema.inspectedAt) : 'Pending'}
                </dd>
              </div>
            </dl>
          </section>
        </div>
      )}

      {tab === 'schema' && (
        <section className="rounded-xl border border-erp-border bg-erp-surface">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-erp-border px-5 py-4">
            <div className="flex items-center gap-2">
              <Database className="h-4 w-4 text-erp-accent-text" />
              <div>
                <h2 className="text-base font-semibold text-erp-ink">
                  Live Supabase Schema &amp; RLS Verification
                </h2>
                <p className="text-xs text-erp-muted">
                  Inspects existing tables, PostgREST columns, foreign keys, and authenticated read access.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => void refreshSchema()}
              disabled={schemaLoading}
              className="inline-flex items-center gap-2 rounded-lg border border-erp-border bg-erp-surface px-3.5 py-2 text-xs font-medium text-erp-ink-2 hover:bg-erp-surface-hover"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${schemaLoading ? 'animate-spin' : ''}`} />
              <span>Re-Inspect Schema</span>
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-erp-border bg-erp-surface-2 text-xs font-semibold text-erp-muted">
                  <th className="px-4 py-3">Table Name</th>
                  <th className="px-4 py-3">Presence</th>
                  <th className="px-4 py-3">RLS Read Access</th>
                  <th className="px-4 py-3 text-right">Rows</th>
                  <th className="px-4 py-3">Discovered Columns</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-erp-border-subtle">
                {allInspectedTables.map((tableName) => {
                  const info = schema?.tables[tableName];
                  return (
                    <tr key={tableName} className="hover:bg-erp-surface-hover/70">
                      <td className="px-4 py-3 font-mono text-xs font-medium text-erp-ink">
                        {tableName}
                      </td>
                      <td className="px-4 py-3">
                        <StatusText
                          label={info?.exists ? 'Exists' : 'Missing'}
                          tone={info?.exists ? 'success' : 'warning'}
                        />
                      </td>
                      <td className="px-4 py-3">
                        {info?.readable ? (
                          <StatusText label="Readable" tone="success" />
                        ) : info?.exists ? (
                          <StatusText label="Restricted" tone="danger" />
                        ) : (
                          <span className="text-xs text-erp-muted">—</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-xs tabular-nums text-erp-ink-2">
                        {info?.rowCount === null || info?.rowCount === undefined ? '—' : info.rowCount}
                      </td>
                      <td className="px-4 py-3 text-xs text-erp-muted">
                        {info?.columns && info.columns.length > 0
                          ? info.columns.map((c) => c.name).join(', ')
                          : info?.error ?? '—'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {tab === 'preferences' && (
        <section className="max-w-xl rounded-xl border border-erp-border bg-erp-surface p-6">
          <h2 className="text-base font-semibold text-erp-ink">Notification Preferences</h2>
          <p className="mt-1 text-xs text-erp-muted">
            Configure which operational alerts appear in your top bar action queue.
          </p>
          <div className="mt-5 space-y-4">
            <label className="flex items-center justify-between gap-4 border-b border-erp-border-subtle pb-3">
              <div>
                <p className="text-sm font-medium text-erp-ink">Parent PIN Reset Requests</p>
                <p className="text-xs text-erp-muted">Alert when new reset requests await approval</p>
              </div>
              <input
                type="checkbox"
                checked={notifPrefs.pinResetAlerts}
                onChange={(e) =>
                  setNotifPrefs({ ...notifPrefs, pinResetAlerts: e.target.checked })
                }
                className="h-4 w-4 rounded border-erp-border accent-erp-accent"
              />
            </label>
            <label className="flex items-center justify-between gap-4 border-b border-erp-border-subtle pb-3">
              <div>
                <p className="text-sm font-medium text-erp-ink">Low-Stock Medicine Alerts</p>
                <p className="text-xs text-erp-muted">Highlight infirmary medicines below reorder level</p>
              </div>
              <input
                type="checkbox"
                checked={notifPrefs.lowStockAlerts}
                onChange={(e) =>
                  setNotifPrefs({ ...notifPrefs, lowStockAlerts: e.target.checked })
                }
                className="h-4 w-4 rounded border-erp-border accent-erp-accent"
              />
            </label>
            <label className="flex items-center justify-between gap-4">
              <div>
                <p className="text-sm font-medium text-erp-ink">Active Transport Trips</p>
                <p className="text-xs text-erp-muted">Display active bus trip counter in header</p>
              </div>
              <input
                type="checkbox"
                checked={notifPrefs.transportTripAlerts}
                onChange={(e) =>
                  setNotifPrefs({ ...notifPrefs, transportTripAlerts: e.target.checked })
                }
                className="h-4 w-4 rounded border-erp-border accent-erp-accent"
              />
            </label>
          </div>
        </section>
      )}
    </div>
  );
}
