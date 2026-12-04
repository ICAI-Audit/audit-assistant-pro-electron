import { useEffect, type ReactNode } from 'react';
import { ThemeProvider, useTheme } from 'next-themes';

/** Not 'vera-theme': Financial Statement Review already stores its colour scheme under that key. public/theme-init.js reads this key too. */
export const THEME_STORAGE_KEY = 'vera-color-mode';

/** Mirrors the chosen theme on <html data-theme>; next-themes sets the "dark" class that Tailwind reads. */
function DataThemeAttribute() {
  const { theme } = useTheme();
  useEffect(() => {
    if (theme) document.documentElement.setAttribute('data-theme', theme);
  }, [theme]);
  return null;
}

export function AppTheme({ children }: { children: ReactNode }) {
  return (
    <ThemeProvider attribute="class" defaultTheme="light" enableSystem={false} storageKey={THEME_STORAGE_KEY} disableTransitionOnChange>
      <DataThemeAttribute />
      {children}
    </ThemeProvider>
  );
}
