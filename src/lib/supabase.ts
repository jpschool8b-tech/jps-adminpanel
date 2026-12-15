import { createClient, type PostgrestError, type SupabaseClient } from '@supabase/supabase-js';
import {
  EXPECTED_SUPABASE_TABLES,
  OPTIONAL_PROMOTION_TABLES,
  type SchemaInspectionResult,
  type TableSchemaInfo,
} from '../types/erp';

const rawUrl = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.trim() ?? '';
const rawAnonKey = (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined)?.trim() ?? '';

export const isSupabaseConfigured = Boolean(
  rawUrl &&
    rawAnonKey &&
    rawUrl.startsWith('http') &&
    !rawUrl.includes('MY_SUPABASE') &&
    !rawAnonKey.includes('MY_SUPABASE'),
);

export const supabaseUrl = rawUrl;

export const supabase: SupabaseClient | null = isSupabaseConfigured
  ? createClient(rawUrl, rawAnonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: false,
      },
    })
  : null;

export function requireSupabase(): SupabaseClient {
  if (!supabase) {
    throw new Error(
      'Supabase environment variables (VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY) are not configured.',
    );
  }
  return supabase;
}

export function formatSupabaseError(
  error: PostgrestError | Error | unknown,
  actionLabel = 'perform this action',
): string {
  if (!error) return `Unable to ${actionLabel}.`;

  const errObj = error as Partial<PostgrestError> & { message?: string; status?: number };
  const code = errObj.code ?? '';
  const msg = errObj.message ?? String(error);
  const details = errObj.details ? ` (${errObj.details})` : '';

  if (
    code === '42501' ||
    msg.toLowerCase().includes('row-level security') ||
    msg.toLowerCase().includes('permission denied')
  ) {
    return `Authorization denied by Supabase RLS while attempting to ${actionLabel}. Verify that your active admin profile has the required policy permissions.${details}`;
  }

  if (code === '42P01' || code === 'PGRST205' || msg.toLowerCase().includes('does not exist')) {
    return `Required database table or relation is missing in Supabase while attempting to ${actionLabel}: ${msg}`;
  }

  if (code === '42703' || code === 'PGRST204') {
    return `Database column mismatch in Supabase while attempting to ${actionLabel}: ${msg}. Check the Schema Inspector in Admin Settings.`;
  }

  if (code === '23505') {
    return `Duplicate record blocked by database constraint while attempting to ${actionLabel}.${details || ` ${msg}`}`;
  }

  if (code === '23503') {
    return `Linked record constraint prevented this change while attempting to ${actionLabel}.${details || ` ${msg}`}`;
  }

  return `${msg}${details}`;
}

export async function inspectDatabaseSchema(accessToken?: string): Promise<SchemaInspectionResult> {
  const client = requireSupabase();
  const inspectedAt = new Date().toISOString();
  const allTargets = [...EXPECTED_SUPABASE_TABLES, ...OPTIONAL_PROMOTION_TABLES];
  const tables: Record<string, TableSchemaInfo> = {};

  try {
    const headers: Record<string, string> = {
      apikey: rawAnonKey,
      Accept: 'application/openapi+json, application/json',
    };
    if (accessToken) {
      headers.Authorization = `Bearer ${accessToken}`;
    }

    const res = await fetch(`${rawUrl.replace(/\/$/, '')}/rest/v1/`, { headers });
    if (res.ok) {
      const openapi = await res.json();
      const definitions: Record<string, any> = openapi?.definitions ?? openapi?.components?.schemas ?? {};

      for (const tableName of allTargets) {
        const def = definitions[tableName];
        if (!def) {
          tables[tableName] = {
            tableName,
            exists: false,
            columns: [],
            readable: false,
            rowCount: null,
            error: 'Not exposed in PostgREST schema',
          };
          continue;
        }

        const requiredSet = new Set<string>(Array.isArray(def.required) ? def.required : []);
        const props: Record<string, any> = def.properties ?? {};
        const columns = Object.entries(props).map(([colName, meta]) => {
          const desc = typeof meta?.description === 'string' ? meta.description : undefined;
          const fkMatch = desc?.match(/<fk\s+table='([^']+)'\s+column='([^']+)'\s*\/>/i);
          return {
            name: colName,
            type: meta?.type ?? 'unknown',
            format: meta?.format,
            required: requiredSet.has(colName),
            description: desc,
            foreignKey: fkMatch ? `${fkMatch[1]}.${fkMatch[2]}` : undefined,
          };
        });

        tables[tableName] = {
          tableName,
          exists: true,
          columns,
        };
      }

      // Probe read counts on core tables in parallel batches to check actual RLS access
      await Promise.all(
        EXPECTED_SUPABASE_TABLES.map(async (tableName) => {
          if (!tables[tableName]?.exists) return;
          const { count, error } = await client
            .from(tableName)
            .select('*', { count: 'exact', head: true });
          if (error) {
            tables[tableName].readable = false;
            tables[tableName].rowCount = null;
            tables[tableName].error = formatSupabaseError(error, `read ${tableName}`);
          } else {
            tables[tableName].readable = true;
            tables[tableName].rowCount = count ?? 0;
            tables[tableName].error = null;
          }
        }),
      );

      const missingTables = EXPECTED_SUPABASE_TABLES.filter((t) => !tables[t]?.exists);
      return {
        inspectedAt,
        source: 'openapi',
        tables,
        missingTables,
      };
    }
  } catch {
    // Fall back to direct table head probes if OpenAPI metadata endpoint is restricted
  }

  // Fallback direct probe
  await Promise.all(
    allTargets.map(async (tableName) => {
      const { count, error } = await client
        .from(tableName)
        .select('*', { count: 'exact', head: true });
      if (error) {
        const missing =
          error.code === '42P01' ||
          error.code === 'PGRST205' ||
          error.message.toLowerCase().includes('does not exist');
        tables[tableName] = {
          tableName,
          exists: !missing,
          columns: [],
          readable: false,
          rowCount: null,
          error: formatSupabaseError(error, `inspect ${tableName}`),
        };
      } else {
        tables[tableName] = {
          tableName,
          exists: true,
          columns: [],
          readable: true,
          rowCount: count ?? 0,
          error: null,
        };
      }
    }),
  );

  const missingTables = EXPECTED_SUPABASE_TABLES.filter((t) => !tables[t]?.exists);
  return {
    inspectedAt,
    source: 'probe',
    tables,
    missingTables,
  };
}
