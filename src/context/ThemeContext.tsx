import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';

export type ErpThemeId =
  | 'light'
  | 'silk-blush'
  | 'aurora-mint'
  | 'peach-gold'
  | 'lavender'
  | 'sunset'
  | 'emerald'
  | 'dark'
  | 'neon';

export interface ErpThemeOption {
  id: ErpThemeId;
  label: string;
  tagline: string;
  isDark: boolean;
  previewBg: string;
  previewSidebar: string;
  previewAccent: string;
  previewSwatch?: string;
  backdropHex: number;
  enamelHex: number;
}

export const ERP_THEMES: ErpThemeOption[] = [
  {
    id: 'light',
    label: 'Light',
    tagline: 'Royal Sapphire & Alabaster',
    isDark: false,
    previewBg: '#f2f5fa',
    previewSidebar: '#0b1936',
    previewAccent: '#1d4ed8',
    backdropHex: 0x0b1936,
    enamelHex: 0x122959,
  },
  {
    id: 'silk-blush',
    label: 'Purple Peach',
    tagline: 'Light Purple & Skin Gradient',
    isDark: false,
    previewBg: 'linear-gradient(135deg, #efe4ff 0%, #faf2f1 50%, #ffe5d2 100%)',
    previewSidebar: 'linear-gradient(180deg, #3b175e 0%, #7c385e 100%)',
    previewAccent: '#7e22ce',
    previewSwatch: 'linear-gradient(135deg, #9333ea 0%, #f5b995 100%)',
    backdropHex: 0x2f124d,
    enamelHex: 0x6b2f56,
  },
  {
    id: 'aurora-mint',
    label: 'Sky Mint',
    tagline: 'Sky Blue & Mint Gradient',
    isDark: false,
    previewBg: 'linear-gradient(135deg, #e2f1ff 0%, #f4fbff 52%, #dafce8 100%)',
    previewSidebar: 'linear-gradient(180deg, #0b2b4a 0%, #0f5e6e 100%)',
    previewAccent: '#0284c7',
    previewSwatch: 'linear-gradient(135deg, #0ea5e9 0%, #34d399 100%)',
    backdropHex: 0x0b2b4a,
    enamelHex: 0x0f5e6e,
  },
  {
    id: 'peach-gold',
    label: 'Rose Cream',
    tagline: 'Warm Skin & Rose Gradient',
    isDark: false,
    previewBg: 'linear-gradient(135deg, #ffe8d6 0%, #fff8f3 52%, #ffe2eb 100%)',
    previewSidebar: 'linear-gradient(180deg, #3b131e 0%, #752938 100%)',
    previewAccent: '#be123c',
    previewSwatch: 'linear-gradient(135deg, #f5b995 0%, #e11d48 100%)',
    backdropHex: 0x3b131e,
    enamelHex: 0x752938,
  },
  {
    id: 'lavender',
    label: 'Lavender',
    tagline: 'Soft Lilac & Royal Violet',
    isDark: false,
    previewBg: '#f6f4ff',
    previewSidebar: '#291a52',
    previewAccent: '#6d28d9',
    backdropHex: 0x160e2c,
    enamelHex: 0x37236e,
  },
  {
    id: 'sunset',
    label: 'Sunset',
    tagline: 'Warm Apricot & Amber',
    isDark: false,
    previewBg: '#fdf7f0',
    previewSidebar: '#451e0e',
    previewAccent: '#c2410c',
    backdropHex: 0x241007,
    enamelHex: 0x5c2813,
  },
  {
    id: 'emerald',
    label: 'Emerald',
    tagline: 'Forest Pine & Ivory',
    isDark: false,
    previewBg: '#f2f8f5',
    previewSidebar: '#063727',
    previewAccent: '#047857',
    backdropHex: 0x04241a,
    enamelHex: 0x084a34,
  },
  {
    id: 'dark',
    label: 'Dark',
    tagline: 'Midnight Slate & Cobalt',
    isDark: true,
    previewBg: '#090e1a',
    previewSidebar: '#050914',
    previewAccent: '#3b82f6',
    backdropHex: 0x050914,
    enamelHex: 0x111827,
  },
  {
    id: 'neon',
    label: 'Neon',
    tagline: 'Cyber Volt & Deep Obsidian',
    isDark: true,
    previewBg: '#050811',
    previewSidebar: '#040710',
    previewAccent: '#00f5d4',
    backdropHex: 0x040710,
    enamelHex: 0x0a1a35,
  },
];

const STORAGE_KEY = 'jps-erp-theme';

function isValidTheme(val: unknown): val is ErpThemeId {
  return (
    val === 'light' ||
    val === 'silk-blush' ||
    val === 'aurora-mint' ||
    val === 'peach-gold' ||
    val === 'lavender' ||
    val === 'sunset' ||
    val === 'emerald' ||
    val === 'dark' ||
    val === 'neon'
  );
}

function applyThemeToDom(themeId: ErpThemeId) {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  const meta = ERP_THEMES.find((t) => t.id === themeId) ?? ERP_THEMES[0];
  root.setAttribute('data-theme', themeId);
  root.classList.toggle('dark', meta.isDark);
  root.style.colorScheme = meta.isDark ? 'dark' : 'light';
}

function readInitialTheme(): ErpThemeId {
  if (typeof window === 'undefined') return 'light';
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY);
    if (saved === 'pink') {
      applyThemeToDom('emerald');
      return 'emerald';
    }
    if (isValidTheme(saved)) {
      applyThemeToDom(saved);
      return saved;
    }
  } catch {
    // Ignore storage access errors in restricted environments
  }
  applyThemeToDom('light');
  return 'light';
}

interface ThemeContextValue {
  theme: ErpThemeId;
  themeMeta: ErpThemeOption;
  setTheme: (next: ErpThemeId) => void;
}

const ThemeContext = createContext<ThemeContextValue | undefined>(undefined);

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setThemeState] = useState<ErpThemeId>(() => readInitialTheme());

  useLayoutEffect(() => {
    applyThemeToDom(theme);
  }, [theme]);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY, theme);
    } catch {
      // Ignore storage write errors
    }
  }, [theme]);

  const setTheme = (next: ErpThemeId) => {
    applyThemeToDom(next);
    setThemeState(next);
  };

  const value = useMemo<ThemeContextValue>(() => {
    const themeMeta = ERP_THEMES.find((t) => t.id === theme) ?? ERP_THEMES[0];
    return { theme, themeMeta, setTheme };
  }, [theme]);

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme() {
  const ctx = useContext(ThemeContext);
  if (!ctx) {
    throw new Error('useTheme must be used inside ThemeProvider');
  }
  return ctx;
}
