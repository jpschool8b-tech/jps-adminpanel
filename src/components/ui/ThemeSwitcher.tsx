import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Check,
  CloudSun,
  Feather,
  Flower2,
  Gem,
  Moon,
  Palette,
  Sparkles,
  Sun,
  Sunset,
  Zap,
} from 'lucide-react';
import { ERP_THEMES, useTheme, type ErpThemeId } from '../../context/ThemeContext';

const THEME_ICONS: Record<ErpThemeId, typeof Sun> = {
  light: Sun,
  'silk-blush': Feather,
  'aurora-mint': CloudSun,
  'peach-gold': Flower2,
  lavender: Sparkles,
  sunset: Sunset,
  emerald: Gem,
  dark: Moon,
  neon: Zap,
};

interface ThemeSwitcherProps {
  variant?: 'header' | 'login' | 'cards';
}

export function ThemeSwitcher({ variant = 'header' }: ThemeSwitcherProps) {
  const { theme, themeMeta, setTheme } = useTheme();
  const [open, setOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const handleOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    window.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      window.removeEventListener('keydown', handleEsc);
    };
  }, [open]);

  if (variant === 'cards') {
    return (
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {ERP_THEMES.map((item) => {
          const active = theme === item.id;
          const Icon = THEME_ICONS[item.id];
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTheme(item.id)}
              aria-pressed={active}
              className={`group relative flex flex-col overflow-hidden rounded-xl border p-3.5 text-left transition-all ${
                active
                  ? 'border-erp-accent ring-2 ring-erp-accent/25 bg-erp-surface'
                  : 'border-erp-border bg-erp-surface hover:border-erp-accent/50'
              }`}
            >
              {/* Live Mini UI Preview */}
              <div
                className="flex h-20 w-full overflow-hidden rounded-lg border border-black/10"
                style={{ background: item.previewBg }}
              >
                <div
                  className="flex w-8 shrink-0 flex-col gap-1.5 p-1.5"
                  style={{ background: item.previewSidebar }}
                >
                  <span
                    className="h-2 w-full rounded-xs"
                    style={{ background: item.previewSwatch ?? item.previewAccent }}
                  />
                  <span className="h-1.5 w-3/4 rounded-xs bg-white/25" />
                  <span className="h-1.5 w-4/5 rounded-xs bg-white/20" />
                </div>
                <div className="flex flex-1 flex-col justify-between p-2">
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className="h-2 w-12 rounded-xs"
                      style={{
                        backgroundColor: item.isDark
                          ? 'rgba(248, 250, 252, 0.78)'
                          : 'rgba(15, 23, 42, 0.72)',
                      }}
                    />
                    <span
                      className="h-3 w-7 rounded-xs"
                      style={{ backgroundColor: item.previewAccent }}
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    <span
                      className="h-6 rounded-sm border"
                      style={{
                        backgroundColor: item.isDark
                          ? 'rgba(255,255,255,0.06)'
                          : 'rgba(255,255,255,0.88)',
                        borderColor: item.isDark
                          ? 'rgba(255,255,255,0.12)'
                          : 'rgba(15,23,42,0.08)',
                      }}
                    />
                    <span
                      className="h-6 rounded-sm border"
                      style={{
                        backgroundColor: item.isDark
                          ? 'rgba(255,255,255,0.06)'
                          : 'rgba(255,255,255,0.88)',
                        borderColor: item.isDark
                          ? 'rgba(255,255,255,0.12)'
                          : 'rgba(15,23,42,0.08)',
                      }}
                    />
                  </div>
                </div>
              </div>

              <div className="mt-3 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <Icon className="h-4 w-4 shrink-0 text-erp-accent-text" />
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-erp-ink truncate">{item.label}</p>
                    <p className="text-[11px] text-erp-muted truncate">{item.tagline}</p>
                  </div>
                </div>
                {active && (
                  <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-erp-accent text-erp-accent-fg">
                    <Check className="h-3 w-3" />
                  </span>
                )}
              </div>
            </button>
          );
        })}
      </div>
    );
  }

  if (variant === 'login') {
    return (
      <div
        role="group"
        aria-label="Color theme selector"
        className="inline-flex max-w-[94vw] flex-wrap items-center justify-center gap-1 rounded-xl border border-white/15 bg-black/35 p-1 backdrop-blur-md shadow-lg"
      >
        {ERP_THEMES.map((item) => {
          const active = theme === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTheme(item.id)}
              aria-pressed={active}
              className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                active
                  ? 'bg-erp-accent text-erp-accent-fg shadow-xs'
                  : 'text-slate-200/90 hover:bg-white/10 hover:text-white'
              }`}
            >
              <span
                aria-hidden="true"
                className="h-2.5 w-2.5 shrink-0 rounded-full border border-white/40"
                style={{ background: item.previewSwatch ?? item.previewAccent }}
              />
              <span>{item.label}</span>
            </button>
          );
        })}
      </div>
    );
  }

  return (
    <div ref={menuRef} className="relative flex items-center">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="inline-flex items-center gap-2 rounded-lg border border-erp-border bg-erp-surface px-2.5 py-1.5 text-xs font-semibold text-erp-ink transition-colors hover:bg-erp-surface-2 whitespace-nowrap shrink-0"
        aria-label="Change color theme"
        aria-expanded={open}
      >
        <Palette className="h-3.5 w-3.5 text-erp-accent-text" />
        <span className="hidden sm:inline">{themeMeta.label}</span>
        <span
          aria-hidden="true"
          className="h-2.5 w-2.5 shrink-0 rounded-full border border-black/20"
          style={{ background: themeMeta.previewSwatch ?? themeMeta.previewAccent }}
        />
      </button>

      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0, y: 6, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 4, scale: 0.97 }}
            transition={{ duration: 0.14 }}
            className="absolute right-0 top-full mt-2 w-72 sm:w-[24rem] max-h-[75vh] overflow-y-auto rounded-xl border border-erp-border bg-erp-surface p-2.5 shadow-xl z-50"
          >
            <p className="px-2 py-1 text-[11px] font-semibold text-erp-muted">
              Color &amp; Gradient Themes ({ERP_THEMES.length})
            </p>
            <div className="mt-1 grid grid-cols-1 gap-1 sm:grid-cols-2">
              {ERP_THEMES.map((item) => {
                const active = theme === item.id;
                const Icon = THEME_ICONS[item.id];
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setTheme(item.id);
                      setOpen(false);
                    }}
                    className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-medium transition-colors ${
                      active
                        ? 'bg-erp-accent text-erp-accent-fg'
                        : 'text-erp-ink-2 hover:bg-erp-surface-hover hover:text-erp-ink'
                    }`}
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      <span
                        aria-hidden="true"
                        className="h-3 w-3 shrink-0 rounded-full border border-black/20"
                        style={{ background: item.previewSwatch ?? item.previewAccent }}
                      />
                      <Icon className="h-3.5 w-3.5 shrink-0" />
                      <span className="min-w-0">
                        <span className="block truncate font-semibold">{item.label}</span>
                        <span
                          className={`block truncate text-[10px] ${
                            active ? 'opacity-85' : 'text-erp-muted'
                          }`}
                        >
                          {item.tagline.replace(' Gradient', '')}
                        </span>
                      </span>
                    </span>
                    {active && <Check className="h-3.5 w-3.5 shrink-0" />}
                  </button>
                );
              })}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
