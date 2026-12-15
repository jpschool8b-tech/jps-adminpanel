# School ERP — School Admin Department Panel

Production-ready School ERP Admin Department Panel built with React, TypeScript, Vite, Tailwind CSS, Leaflet, and Supabase (Authentication, PostgreSQL, and Row Level Security).

## Environment Setup

1. Configure the public Supabase client variables in your environment (or AI Studio Secrets):

```env
VITE_SUPABASE_URL=https://your-project-ref.supabase.co
VITE_SUPABASE_ANON_KEY=your-supabase-anon-key
```

> Never place `SUPABASE_SERVICE_ROLE_KEY` in frontend code or `.env` `VITE_*` variables. All operations execute under authenticated Supabase Row Level Security (RLS) policies.

2. Install dependencies and start the development server:

```bash
npm install
npm run dev
```

3. Build for production:

```bash
npm run build
```

## Administrator Access

- Public registration is disabled.
- Sign in with an existing Supabase Auth user whose `profiles` row has `role = 'admin'` and an active status (`is_active = true` / `status = 'active'`).
- Once signed in, use **Admin Settings → Supabase Schema & RLS** to verify live PostgREST table availability, discovered columns, foreign keys, and RLS read permissions across your existing Supabase project.
