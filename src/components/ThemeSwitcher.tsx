import { useState, useRef, useEffect } from 'react';
import { HUD_THEMES, useThemeStore } from '../store/themeStore';

export function ThemeSwitcher() {
  const theme = useThemeStore(s => s.theme);
  const setTheme = useThemeStore(s => s.setTheme);
  const [open, setOpen] = useState(false);
  const wrapperRef = useRef<HTMLDivElement>(null);

  const current = HUD_THEMES.find(t => t.id === theme) ?? HUD_THEMES[0];

  useEffect(() => {
    if (!open) return;
    const handleOutside = (event: MouseEvent) => {
      if (wrapperRef.current && !wrapperRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    window.addEventListener('mousedown', handleOutside);
    window.addEventListener('keydown', handleKey);
    return () => {
      window.removeEventListener('mousedown', handleOutside);
      window.removeEventListener('keydown', handleKey);
    };
  }, [open]);

  return (
    <div ref={wrapperRef} className="kasync-theme-switcher absolute top-5 z-[60] pointer-events-auto">
      <button
        type="button"
        onClick={() => setOpen(prev => !prev)}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={`Switch HUD theme (current: ${current.name})`}
        className="kasync-theme-trigger flex items-center gap-1.5 rounded-md px-2.5 py-1 font-display font-bold uppercase tracking-widest text-[var(--ui-text)] transition-all"
        style={{ fontSize: '10px', lineHeight: 1.2 }}
      >
        <span
          className="h-1.5 w-1.5 rounded-full shrink-0"
          style={{
            background: `linear-gradient(135deg, ${current.swatchPrimary}, ${current.swatchSecondary})`,
            boxShadow: `0 0 6px ${current.swatchSecondary}`,
          }}
        />
        <span>{current.name}</span>
      </button>

      {open && (
        <div
          role="listbox"
          aria-label="HUD Themes"
          className="kasync-theme-menu absolute right-0 top-[calc(100%+6px)] w-52 max-h-[65vh] overflow-y-auto p-1.5 flex flex-col gap-1"
        >
          {HUD_THEMES.map(item => {
            const active = item.id === theme;
            return (
              <button
                key={item.id}
                type="button"
                role="option"
                aria-selected={active}
                onClick={() => {
                  setTheme(item.id);
                  setOpen(false);
                }}
                className={`kasync-theme-option flex items-center gap-2.5 px-2.5 py-2 text-left rounded-lg transition-all ${
                  active ? 'kasync-theme-option--active' : ''
                }`}
              >
                <span
                  className="h-3.5 w-3.5 rounded-full shrink-0 border border-white/25"
                  style={{
                    background: `linear-gradient(135deg, ${item.swatchPrimary} 0%, ${item.swatchSecondary} 100%)`,
                    boxShadow: active ? `0 0 10px ${item.swatchSecondary}` : undefined,
                  }}
                />
                <span className="flex flex-col min-w-0">
                  <span className="font-display text-xs font-bold tracking-wider uppercase text-white leading-tight">
                    {item.name}
                  </span>
                  <span className="font-mono text-[8px] tracking-wider uppercase text-[var(--ui-muted)] truncate">
                    {item.subtitle}
                  </span>
                </span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
