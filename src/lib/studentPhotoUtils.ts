import { formatSupabaseError, requireSupabase } from './supabase';
import type { ErpRow } from '../types/erp';

export const STUDENT_PHOTOS_BUCKET = 'student-photos';
export const MAX_STUDENT_PHOTO_BYTES = 5 * 1024 * 1024; // 5 MB
export const SIGNED_URL_EXPIRY_SECONDS = 3600; // 1 hour

const ALLOWED_MIME_TO_EXT: Record<string, 'jpg' | 'png' | 'webp'> = {
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

export interface ValidatedStudentPhoto {
  ext: 'jpg' | 'png' | 'webp';
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp';
}

export interface StudentPhotoStorageError extends Error {
  needsMigration?: boolean;
}

export const STUDENT_PHOTO_SQL_MIGRATION = `-- Run once in Supabase SQL Editor (non-destructive)
ALTER TABLE public.students
  ADD COLUMN IF NOT EXISTS photo_path text;

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'student-photos',
  'student-photos',
  false,
  5242880,
  ARRAY['image/jpeg', 'image/png', 'image/webp']
)
ON CONFLICT (id) DO UPDATE
SET
  public = false,
  file_size_limit = 5242880,
  allowed_mime_types = ARRAY['image/jpeg', 'image/png', 'image/webp'];

DROP POLICY IF EXISTS "student_photos_admin_select" ON storage.objects;
CREATE POLICY "student_photos_admin_select"
ON storage.objects FOR SELECT TO authenticated
USING (
  bucket_id = 'student-photos'
  AND EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id = auth.uid()
      AND lower(coalesce(p.role, '')) = 'admin'
      AND coalesce(p.is_active, true) = true
  )
);

DROP POLICY IF EXISTS "student_photos_student_select_own" ON storage.objects;
CREATE POLICY "student_photos_student_select_own"
ON storage.objects FOR SELECT TO authenticated
USING (
  bucket_id = 'student-photos'
  AND EXISTS (
    SELECT 1 FROM public.students s
    WHERE s.user_id = auth.uid()
      AND (name = s.photo_path OR (storage.foldername(name))[1] = s.id::text)
  )
);

DROP POLICY IF EXISTS "student_photos_admin_insert" ON storage.objects;
CREATE POLICY "student_photos_admin_insert"
ON storage.objects FOR INSERT TO authenticated
WITH CHECK (
  bucket_id = 'student-photos'
  AND EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id = auth.uid()
      AND lower(coalesce(p.role, '')) = 'admin'
      AND coalesce(p.is_active, true) = true
  )
);

DROP POLICY IF EXISTS "student_photos_admin_update" ON storage.objects;
CREATE POLICY "student_photos_admin_update"
ON storage.objects FOR UPDATE TO authenticated
USING (
  bucket_id = 'student-photos'
  AND EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id = auth.uid()
      AND lower(coalesce(p.role, '')) = 'admin'
      AND coalesce(p.is_active, true) = true
  )
)
WITH CHECK (
  bucket_id = 'student-photos'
  AND EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id = auth.uid()
      AND lower(coalesce(p.role, '')) = 'admin'
      AND coalesce(p.is_active, true) = true
  )
);

DROP POLICY IF EXISTS "student_photos_admin_delete" ON storage.objects;
CREATE POLICY "student_photos_admin_delete"
ON storage.objects FOR DELETE TO authenticated
USING (
  bucket_id = 'student-photos'
  AND EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id = auth.uid()
      AND lower(coalesce(p.role, '')) = 'admin'
      AND coalesce(p.is_active, true) = true
  )
);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'students'
      AND policyname = 'students_select_own_record'
  ) THEN
    CREATE POLICY "students_select_own_record"
    ON public.students FOR SELECT TO authenticated
    USING (user_id = auth.uid());
  END IF;
END
$$;`;

/**
 * Extracts the linked photo path (or legacy photo URL) from a student row.
 */
export function getStudentPhotoPath(student: ErpRow | null | undefined): string | null {
  if (!student) return null;
  const candidates = [student.photo_path, student.avatar_url, student.photo_url];
  for (const val of candidates) {
    if (typeof val === 'string' && val.trim().length > 0) {
      return val.trim();
    }
  }
  return null;
}

export function isExternalHttpUrl(value: string): boolean {
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function isSafeStoragePath(path: string): boolean {
  const trimmed = path.trim();
  if (!trimmed || trimmed.startsWith('/') || trimmed.includes('..') || trimmed.includes('\\')) {
    return false;
  }
  return !isExternalHttpUrl(trimmed) && !trimmed.includes(':');
}

function createPhotoError(message: string, needsMigration = false): StudentPhotoStorageError {
  const err = new Error(message) as StudentPhotoStorageError;
  err.needsMigration = needsMigration;
  return err;
}

function checkMigrationHint(message: string, code?: string): boolean {
  const m = message.toLowerCase();
  return (
    code === '42703' ||
    code === 'PGRST204' ||
    m.includes('bucket not found') ||
    m.includes('photo_path') ||
    m.includes('does not exist')
  );
}

/**
 * Validates file size, MIME type, and actual image magic bytes to block non-image or SVG payloads.
 */
export async function validateStudentPhotoFile(file: File): Promise<ValidatedStudentPhoto> {
  if (!file || file.size === 0) {
    throw createPhotoError('Selected file is empty. Choose a valid JPG, PNG, or WebP photo.');
  }

  if (file.size > MAX_STUDENT_PHOTO_BYTES) {
    throw createPhotoError('Photo exceeds the 5 MB size limit. Please choose a smaller image.');
  }

  const normalizedMime = file.type.toLowerCase().trim();
  const mappedExt = ALLOWED_MIME_TO_EXT[normalizedMime];
  if (!mappedExt) {
    throw createPhotoError('Unsupported file format. Only JPG, PNG, and WebP photos are allowed.');
  }

  const headerBuf = await file.slice(0, 12).arrayBuffer();
  const bytes = new Uint8Array(headerBuf);

  const isJpeg =
    bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  const isPng =
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a;
  const isWebp =
    bytes.length >= 12 &&
    bytes[0] === 0x52 && // R
    bytes[1] === 0x49 && // I
    bytes[2] === 0x46 && // F
    bytes[3] === 0x46 && // F
    bytes[8] === 0x57 && // W
    bytes[9] === 0x45 && // E
    bytes[10] === 0x42 && // B
    bytes[11] === 0x50; // P

  if (isJpeg) return { ext: 'jpg', mimeType: 'image/jpeg' };
  if (isPng) return { ext: 'png', mimeType: 'image/png' };
  if (isWebp) return { ext: 'webp', mimeType: 'image/webp' };

  throw createPhotoError(
    'File content does not match a valid JPG, PNG, or WebP image.',
  );
}

export function buildStudentPhotoStoragePath(
  studentId: string | number,
  ext: 'jpg' | 'png' | 'webp',
): string {
  const safeStudentId = String(studentId)
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '');
  if (!safeStudentId) {
    throw createPhotoError('Invalid student identifier for photo storage.');
  }

  const randomBytes = new Uint8Array(6);
  crypto.getRandomValues(randomBytes);
  const randomHex = Array.from(randomBytes, (b) => b.toString(16).padStart(2, '0')).join('');

  return `${safeStudentId}/${Date.now()}_${randomHex}.${ext}`;
}

/**
 * Generates a short-lived signed URL for a single student photo stored in the private bucket.
 */
export async function resolveStudentPhotoSignedUrl(
  photoPath: string | null | undefined,
): Promise<string | null> {
  if (!photoPath || !photoPath.trim()) return null;
  const trimmed = photoPath.trim();

  if (isExternalHttpUrl(trimmed)) {
    return trimmed;
  }
  if (!isSafeStoragePath(trimmed)) {
    return null;
  }

  const client = requireSupabase();
  const { data, error } = await client.storage
    .from(STUDENT_PHOTOS_BUCKET)
    .createSignedUrl(trimmed, SIGNED_URL_EXPIRY_SECONDS);

  if (error || !data?.signedUrl) {
    return null;
  }
  return data.signedUrl;
}

/**
 * Batch-resolves signed URLs for multiple students in a single Supabase Storage request.
 */
export async function resolveStudentPhotoSignedUrls(
  students: ErpRow[],
): Promise<Record<string, string>> {
  const entries: Array<{ studentId: string; path: string }> = [];
  const directUrls: Record<string, string> = {};

  for (const student of students) {
    const sid = String(student.id ?? '').trim();
    const path = getStudentPhotoPath(student);
    if (!sid || !path) continue;
    if (isExternalHttpUrl(path)) {
      directUrls[sid] = path;
    } else if (isSafeStoragePath(path)) {
      entries.push({ studentId: sid, path });
    }
  }

  if (entries.length === 0) {
    return directUrls;
  }

  const client = requireSupabase();
  const uniquePaths = Array.from(new Set(entries.map((e) => e.path)));

  const { data, error } = await client.storage
    .from(STUDENT_PHOTOS_BUCKET)
    .createSignedUrls(uniquePaths, SIGNED_URL_EXPIRY_SECONDS);

  if (error || !Array.isArray(data)) {
    return directUrls;
  }

  const signedByPath = new Map<string, string>();
  for (const item of data) {
    if (item?.path && item?.signedUrl && !item.error) {
      signedByPath.set(item.path, item.signedUrl);
    }
  }

  const resolved: Record<string, string> = { ...directUrls };
  for (const entry of entries) {
    const url = signedByPath.get(entry.path);
    if (url) {
      resolved[entry.studentId] = url;
    }
  }

  return resolved;
}

/**
 * Uploads or replaces a student's profile photo in Supabase Storage and links photo_path
 * on public.students. Strictly restricted to active School Admin users.
 */
export async function uploadOrReplaceStudentPhoto(params: {
  studentId: string | number;
  file: File;
  existingPhotoPath?: string | null;
  isAdmin: boolean;
}): Promise<{ photoPath: string; signedUrl: string | null }> {
  if (!params.isAdmin) {
    throw createPhotoError(
      'Authorization denied: only authenticated School Admin users may upload or replace student photos.',
    );
  }

  const validated = await validateStudentPhotoFile(params.file);
  const newPath = buildStudentPhotoStoragePath(params.studentId, validated.ext);
  const client = requireSupabase();

  // 1. Upload new object first so existing photo stays intact if upload fails
  const { error: uploadErr } = await client.storage
    .from(STUDENT_PHOTOS_BUCKET)
    .upload(newPath, params.file, {
      contentType: validated.mimeType,
      cacheControl: '3600',
      upsert: false,
    });

  if (uploadErr) {
    const msg = uploadErr.message || 'Unable to upload photo to Supabase Storage.';
    throw createPhotoError(
      msg.toLowerCase().includes('row-level security') || msg.toLowerCase().includes('policy')
        ? 'Permission denied by Supabase Storage policy while uploading student photo. Verify the Admin storage policies are applied.'
        : msg,
      checkMigrationHint(msg),
    );
  }

  // 2. Persist the storage path onto public.students.photo_path
  const { error: updateErr } = await client
    .from('students')
    .update({ photo_path: newPath })
    .eq('id', params.studentId);

  if (updateErr) {
    // Roll back orphan storage upload so Storage stays clean
    await client.storage.from(STUDENT_PHOTOS_BUCKET).remove([newPath]);
    const formatted = formatSupabaseError(updateErr, 'link student photo path');
    throw createPhotoError(
      formatted,
      checkMigrationHint(updateErr.message ?? '', updateErr.code),
    );
  }

  // 3. Remove previous storage file if replacing an existing photo
  const prevPath = params.existingPhotoPath?.trim() ?? '';
  if (prevPath && prevPath !== newPath && isSafeStoragePath(prevPath)) {
    await client.storage.from(STUDENT_PHOTOS_BUCKET).remove([prevPath]);
  }

  const signedUrl = await resolveStudentPhotoSignedUrl(newPath);
  return { photoPath: newPath, signedUrl };
}

/**
 * Deletes a student's profile photo from Supabase Storage and clears students.photo_path.
 * Strictly restricted to active School Admin users; preserves all other student fields.
 */
export async function deleteStudentPhoto(params: {
  studentId: string | number;
  existingPhotoPath: string | null;
  isAdmin: boolean;
}): Promise<void> {
  if (!params.isAdmin) {
    throw createPhotoError(
      'Authorization denied: only authenticated School Admin users may delete student photos.',
    );
  }

  const client = requireSupabase();
  const { error: updateErr } = await client
    .from('students')
    .update({ photo_path: null })
    .eq('id', params.studentId);

  if (updateErr) {
    const formatted = formatSupabaseError(updateErr, 'remove student photo link');
    throw createPhotoError(
      formatted,
      checkMigrationHint(updateErr.message ?? '', updateErr.code),
    );
  }

  const prevPath = params.existingPhotoPath?.trim() ?? '';
  if (prevPath && isSafeStoragePath(prevPath)) {
    const { error: removeErr } = await client.storage
      .from(STUDENT_PHOTOS_BUCKET)
      .remove([prevPath]);
    if (removeErr) {
      const msg = removeErr.message || 'Cleared student photo link, but storage cleanup reported an error.';
      throw createPhotoError(msg, checkMigrationHint(msg));
    }
  }
}
