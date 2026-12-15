-- Non-destructive migration for Student Profile Photos in Supabase Storage
-- Safe to run multiple times; preserves all existing student records and policies.

-- 1. Link column on existing public.students table (stores storage object path, NULL by default)
ALTER TABLE public.students
  ADD COLUMN IF NOT EXISTS photo_path text;

-- 2. Private Supabase Storage bucket for student profile photos (max 5 MB, JPEG/PNG/WebP only)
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

-- 3. Storage RLS Policies: Admin-only upload/replace/delete; Admin + owning Student read
DROP POLICY IF EXISTS "student_photos_admin_select" ON storage.objects;
CREATE POLICY "student_photos_admin_select"
ON storage.objects
FOR SELECT
TO authenticated
USING (
  bucket_id = 'student-photos'
  AND EXISTS (
    SELECT 1
    FROM public.profiles p
    WHERE p.id = auth.uid()
      AND lower(coalesce(p.role, '')) = 'admin'
      AND coalesce(p.is_active, true) = true
  )
);

DROP POLICY IF EXISTS "student_photos_student_select_own" ON storage.objects;
CREATE POLICY "student_photos_student_select_own"
ON storage.objects
FOR SELECT
TO authenticated
USING (
  bucket_id = 'student-photos'
  AND EXISTS (
    SELECT 1
    FROM public.students s
    WHERE s.user_id = auth.uid()
      AND (
        name = s.photo_path
        OR (storage.foldername(name))[1] = s.id::text
      )
  )
);

DROP POLICY IF EXISTS "student_photos_admin_insert" ON storage.objects;
CREATE POLICY "student_photos_admin_insert"
ON storage.objects
FOR INSERT
TO authenticated
WITH CHECK (
  bucket_id = 'student-photos'
  AND EXISTS (
    SELECT 1
    FROM public.profiles p
    WHERE p.id = auth.uid()
      AND lower(coalesce(p.role, '')) = 'admin'
      AND coalesce(p.is_active, true) = true
  )
);

DROP POLICY IF EXISTS "student_photos_admin_update" ON storage.objects;
CREATE POLICY "student_photos_admin_update"
ON storage.objects
FOR UPDATE
TO authenticated
USING (
  bucket_id = 'student-photos'
  AND EXISTS (
    SELECT 1
    FROM public.profiles p
    WHERE p.id = auth.uid()
      AND lower(coalesce(p.role, '')) = 'admin'
      AND coalesce(p.is_active, true) = true
  )
)
WITH CHECK (
  bucket_id = 'student-photos'
  AND EXISTS (
    SELECT 1
    FROM public.profiles p
    WHERE p.id = auth.uid()
      AND lower(coalesce(p.role, '')) = 'admin'
      AND coalesce(p.is_active, true) = true
  )
);

DROP POLICY IF EXISTS "student_photos_admin_delete" ON storage.objects;
CREATE POLICY "student_photos_admin_delete"
ON storage.objects
FOR DELETE
TO authenticated
USING (
  bucket_id = 'student-photos'
  AND EXISTS (
    SELECT 1
    FROM public.profiles p
    WHERE p.id = auth.uid()
      AND lower(coalesce(p.role, '')) = 'admin'
      AND coalesce(p.is_active, true) = true
  )
);

-- 4. Ensure logged-in students can read their own student row (read-only; no write access)
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'students'
      AND policyname = 'students_select_own_record'
  ) THEN
    CREATE POLICY "students_select_own_record"
    ON public.students
    FOR SELECT
    TO authenticated
    USING (user_id = auth.uid());
  END IF;
END
$$;
