'use client';

import React, { useSyncExternalStore } from 'react';
import { Sun, Moon } from 'lucide-react';

interface ThemeToggleProps {
  variant?: 'compact' | 'full';
}

function subscribeTheme(refresh: () => void) {
  const observer = new MutationObserver(refresh);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  return () => observer.disconnect();
}

export function ThemeToggle({ variant = 'compact' }: ThemeToggleProps) {
  const theme = useSyncExternalStore(
    subscribeTheme,
    () => document.documentElement.getAttribute('data-theme') || 'dark',
    () => 'dark'
  );

  const toggleTheme = () => {
    const newTheme = theme === 'dark' ? 'light' : 'dark';
    localStorage.setItem('theme', newTheme);
    document.documentElement.setAttribute('data-theme', newTheme);
  };

  if (variant === 'full') {
    return (
      <button
        onClick={toggleTheme}
        className="w-full flex items-center justify-between px-3.5 py-2.5 rounded-lg text-sm text-text-secondary hover:text-text-primary hover:bg-glass-3 border border-transparent hover:border-glass-4 transition-all duration-150 font-medium cursor-pointer"
      >
        <div className="flex items-center gap-3">
          {theme === 'dark' ? (
            <Sun className="h-4 w-4 text-amber-400" />
          ) : (
            <Moon className="h-4 w-4 text-blue-500" />
          )}
          <span>Tema do Sistema</span>
        </div>
        <span className="text-[10px] uppercase font-bold text-text-tertiary">
          {theme === 'dark' ? 'Black' : 'Light'}
        </span>
      </button>
    );
  }

  return (
    <button
      onClick={toggleTheme}
      title={theme === 'dark' ? 'Mudar para tema claro' : 'Mudar para tema escuro'}
      className="p-2 rounded-lg bg-glass-2 hover:bg-glass-4 border border-border-subtle hover:border-text-secondary text-text-secondary hover:text-text-primary transition-all duration-150 flex items-center justify-center cursor-pointer"
    >
      {theme === 'dark' ? (
        <Sun className="h-4 w-4 text-amber-400" />
      ) : (
        <Moon className="h-4 w-4 text-blue-500" />
      )}
    </button>
  );
}
