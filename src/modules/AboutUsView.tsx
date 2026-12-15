import { motion } from 'motion/react';
import { ArrowRight, Compass, Lightbulb, Quote, Sparkles } from 'lucide-react';
import { PageHeader } from '../components/ui/PageHeader';
import type { AppRoute } from '../types/erp';

interface AboutUsViewProps {
  onNavigate?: (route: AppRoute) => void;
}

const CREATORS = [
  {
    name: 'HARSHVARDHAN',
    initials: 'HV',
    subtitle: 'Class 8 · Co-Creator & Young Innovator',
    accentClass: 'from-[#1d4ed8] to-[#1e3a8a]',
  },
  {
    name: 'YUGANK VISHNOI',
    initials: 'YV',
    subtitle: 'Class 8 · Co-Creator & Young Innovator',
    accentClass: 'from-[#0284c7] to-[#1d4ed8]',
  },
  {
    name: 'ARNAV TYAGI',
    initials: 'AT',
    subtitle: 'Class 8 · Co-Creator & Young Innovator',
    accentClass: 'from-[#d97706] to-[#b45309]',
  },
] as const;

export function AboutUsContent({ compact = false }: { compact?: boolean }) {
  return (
    <div className={compact ? 'space-y-6' : 'space-y-8'}>
      {/* Hero Banner */}
      <section
        className="relative overflow-hidden rounded-2xl border border-erp-border p-6 text-white shadow-lg sm:p-9"
        style={{
          background:
            'linear-gradient(135deg, var(--erp-sidebar-from) 0%, var(--erp-sidebar-via) 52%, var(--erp-sidebar-to) 100%)',
        }}
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-16 -top-16 h-64 w-64 rounded-full bg-sky-400/15 blur-3xl"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-20 left-10 h-56 w-56 rounded-full bg-amber-400/15 blur-3xl"
        />

        <div className="relative z-10 max-w-3xl">
          <p className="text-xs font-semibold tracking-[0.16em] text-amber-300">
            ABOUT US
          </p>
          <h2 className="mt-2.5 font-display text-2xl font-bold leading-tight tracking-tight text-white sm:text-4xl">
            Three Young Minds. One Big Vision. A Smarter Future.
          </h2>
          <p className="mt-4 text-sm leading-relaxed text-blue-100/90 sm:text-base">
            Class 8 Innovators{' '}
            <span aria-hidden="true" className="mx-1.5 text-amber-300">
              ·
            </span>{' '}
            School ERP Project{' '}
            <span aria-hidden="true" className="mx-1.5 text-amber-300">
              ·
            </span>{' '}
            Age is never a limit to innovation.
          </p>
        </div>
      </section>

      {/* Creators Strip */}
      <section aria-label="Project Creators" className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        {CREATORS.map((creator, idx) => (
          <motion.div
            key={creator.name}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.25, delay: idx * 0.05, ease: [0.16, 1, 0.3, 1] }}
            className="flex items-center gap-4 rounded-xl border border-erp-border bg-erp-surface p-4 shadow-xs"
          >
            <div
              className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br ${creator.accentClass} font-display text-sm font-bold tracking-wide text-white shadow-sm`}
            >
              {creator.initials}
            </div>
            <div className="min-w-0">
              <p className="truncate font-display text-sm font-bold tracking-tight text-erp-ink">
                {creator.name}
              </p>
              <p className="mt-0.5 text-xs text-erp-muted">{creator.subtitle}</p>
            </div>
          </motion.div>
        ))}
      </section>

      {/* Story Section */}
      <section className="rounded-2xl border border-erp-border bg-erp-surface p-6 shadow-xs sm:p-8">
        <div className="mx-auto max-w-3xl space-y-5 text-[15px] leading-[1.75] text-erp-ink-2 sm:text-base">
          <p className="text-lg font-medium leading-relaxed text-erp-ink">
            We are{' '}
            <strong className="font-bold text-erp-accent-text">
              HARSHVARDHAN, YUGANK VISHNOI, and ARNAV TYAGI
            </strong>{' '}
            — three young innovators, aspiring entrepreneurs, and technology enthusiasts from{' '}
            <strong className="font-semibold text-erp-ink">Class 8</strong>, united by one
            belief:{' '}
            <strong className="font-semibold text-erp-ink">
              Age is never a limit to innovation.
            </strong>
          </p>

          <p className="font-medium text-erp-ink">
            While most people see technology as something to use, we see it as something to create.
          </p>

          <p>
            Driven by curiosity, creativity, and a passion for technology, we set out on a mission
            to transform the way our school works. Our vision was ambitious: to build a smart,
            connected, and digitally organised school ecosystem that brings students, parents,
            teachers, and school management together on one platform.
          </p>

          <p className="font-semibold text-erp-accent-text">
            And that&apos;s how our <span className="font-bold">School ERP Project</span> began.
          </p>

          <p>
            We are not just building a website; we are working towards creating a complete digital
            school management ecosystem. From simplifying everyday school operations and reducing
            paperwork to strengthening communication and making information accessible, our goal is
            to turn ideas into meaningful solutions.
          </p>

          <p>
            Our journey is built on{' '}
            <strong className="font-semibold text-erp-ink">learning by doing</strong> — exploring
            new technologies, writing code, solving real-world problems, experimenting with ideas,
            and continuously pushing beyond what we thought was possible.
          </p>

          <p>
            We may be young, but our ambition is not small. We believe that innovation
            doesn&apos;t require a certain age, a big company, or a professional title. It begins
            with an idea, the courage to start, and the determination to make it real.
          </p>

          <div className="border-t border-erp-border-subtle pt-5">
            <p className="font-display text-base font-bold text-erp-ink sm:text-lg">
              We are three students today, but we dream of becoming the innovators and entrepreneurs
              of tomorrow.
            </p>
          </div>
        </div>
      </section>

      {/* Our Vision & Our Motto */}
      <section className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <div className="flex flex-col justify-between rounded-2xl border border-erp-border bg-erp-surface p-6 shadow-xs sm:p-7">
          <div>
            <div className="flex items-center gap-2.5 text-erp-accent-text">
              <Compass className="h-5 w-5" />
              <h3 className="font-display text-sm font-bold tracking-[0.12em]">OUR VISION</h3>
            </div>
            <p className="mt-4 font-display text-lg font-semibold leading-relaxed text-erp-ink sm:text-xl">
              To make education smarter through technology, innovation, and creativity — one
              solution at a time.
            </p>
          </div>
          <div className="mt-6 flex items-center gap-2 text-xs font-medium text-erp-muted">
            <Lightbulb className="h-4 w-4 text-erp-accent-text" />
            <span>Building a connected school platform for everyone</span>
          </div>
        </div>

        <div className="flex flex-col justify-between rounded-2xl border border-amber-200/90 bg-gradient-to-br from-amber-50/75 via-white to-orange-50/40 p-6 shadow-xs dark:border-amber-800/50 dark:from-amber-950/30 dark:via-erp-surface dark:to-erp-surface sm:p-7">
          <div>
            <div className="flex items-center gap-2.5 text-amber-700 dark:text-amber-300">
              <Quote className="h-5 w-5" />
              <h3 className="font-display text-sm font-bold tracking-[0.12em]">OUR MOTTO</h3>
            </div>
            <p className="mt-4 font-display text-xl font-bold leading-snug text-erp-ink sm:text-2xl">
              &ldquo;Think Smart. Build Smart. Make a Difference.&rdquo;
            </p>
            <p className="mt-3 text-base font-medium italic text-amber-800 dark:text-amber-200">
              We don&apos;t wait for the future. We build it.
            </p>
          </div>
          <div className="mt-6 flex items-center gap-2 text-xs font-medium text-erp-muted">
            <Sparkles className="h-4 w-4 text-amber-600 dark:text-amber-400" />
            <span>Class 8 Innovation Initiative</span>
          </div>
        </div>
      </section>
    </div>
  );
}

export function AboutUsView({ onNavigate }: AboutUsViewProps) {
  return (
    <div>
      <PageHeader
        title="About Us"
        subtitle="Meet the Class 8 students behind this School ERP Project."
        actions={
          onNavigate ? (
            <button
              type="button"
              onClick={() => onNavigate('dashboard')}
              className="inline-flex items-center gap-2 rounded-lg bg-erp-accent px-4 py-2 text-sm font-medium text-erp-accent-fg shadow-xs transition-colors hover:bg-erp-accent-hover whitespace-nowrap shrink-0"
            >
              <span>Back to Dashboard</span>
              <ArrowRight className="h-4 w-4" />
            </button>
          ) : undefined
        }
      />

      <AboutUsContent />
    </div>
  );
}
