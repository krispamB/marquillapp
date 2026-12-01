'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import MarquillLockup from './brand/MarquillLockup';
import ThemeToggle from './ThemeToggle';
import { normalizeAppUrl } from '@/config/urls';

const NAV_LINKS = [
  { label: 'What Mark makes', href: '/#what-mark-makes' },
  { label: 'Design Systems', href: '/#design-systems' },
  { label: 'Status', href: '/#status' },
  { label: 'Pricing', href: '/#pricing' },
];

/** Fired on window when the mobile menu opens or closes; the hero video pauses while the menu covers it. */
export const MOBILE_MENU_EVENT = 'marquill:mobile-menu';

const MOBILE_LINKS = [...NAV_LINKS.slice(0, 3), { label: 'Changelog', href: '/#changelog' }, NAV_LINKS[3]];

export default function Header({ showThemeToggle = false }: { showThemeToggle?: boolean }) {
  const pathname = usePathname();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const appUrl = normalizeAppUrl(process.env.NEXT_PUBLIC_APP_URL);

  useEffect(() => {
    window.dispatchEvent(new CustomEvent<boolean>(MOBILE_MENU_EVENT, { detail: mobileMenuOpen }));
  }, [mobileMenuOpen]);

  // The menu and its toggle are hidden from lg up; close it there so it can't stay "open" unseen
  // (for example after rotating a tablet) and keep the hero video paused.
  useEffect(() => {
    const lg = matchMedia('(min-width: 1024px)');
    const onChange = () => {
      if (lg.matches) setMobileMenuOpen(false);
    };
    lg.addEventListener('change', onChange);
    return () => lg.removeEventListener('change', onChange);
  }, []);

  if (pathname === '/checkout') return null;

  return (
    <header className="sticky top-0 z-50 border-b border-line bg-surface/90 backdrop-blur">
      <nav className="mx-auto max-w-7xl px-5 sm:px-6 lg:px-10" aria-label="Main navigation">
        <div className="flex h-16 items-center justify-between">
          <div className="flex items-center gap-2.5">
            <Link href="/" className="flex-shrink-0" aria-label="Marquill home">
              <MarquillLockup size={28} />
            </Link>
            <Link
              href="/#status"
              className="ff-mono hidden rounded-full border border-accent-line bg-accent-soft px-2 py-[2px] text-[10.5px] font-medium uppercase tracking-[0.08em] text-accent-ink transition-colors hover:bg-accent-tint sm:inline-flex"
            >
              Beta
            </Link>
          </div>

          {/* Desktop nav */}
          <div className="hidden items-center gap-7 text-[14px] font-medium text-ink-700 lg:flex">
            {NAV_LINKS.map((link) => (
              <Link
                key={link.label}
                href={link.href}
                className="rounded px-1 py-1 transition-colors hover:text-ink-900"
              >
                {link.label}
              </Link>
            ))}
          </div>

          <div className="hidden items-center gap-3 lg:flex">
            {showThemeToggle && <ThemeToggle />}
            <a
              href={appUrl}
              className="inline-flex min-h-10 items-center gap-2 rounded-[10px] bg-accent-strong px-[18px] text-[14px] font-semibold tracking-[-0.01em] text-on-accent-strong transition-opacity hover:opacity-90"
            >
              Start free →
            </a>
          </div>

          {/* Mobile controls */}
          <div className="flex items-center gap-2 lg:hidden">
            {showThemeToggle && <ThemeToggle />}
            <a
              href={appUrl}
              className="inline-flex min-h-11 items-center rounded-[10px] bg-accent-strong px-4 text-[14px] font-semibold text-on-accent-strong"
            >
              Start free
            </a>
            <button
              onClick={() => setMobileMenuOpen((v) => !v)}
              className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-md text-ink-700 transition-colors hover:bg-canvas-sub hover:text-ink-900"
              aria-expanded={mobileMenuOpen}
              aria-label="Toggle navigation menu"
              aria-controls="mobile-menu"
            >
              <svg className="h-6 w-6" fill="none" viewBox="0 0 24 24" strokeWidth="2" stroke="currentColor" aria-hidden="true">
                {mobileMenuOpen ? (
                  <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                ) : (
                  <path strokeLinecap="round" strokeLinejoin="round" d="M4 6h16M4 12h16M4 18h16" />
                )}
              </svg>
            </button>
          </div>
        </div>

        {mobileMenuOpen && (
          <div
            id="mobile-menu"
            className="absolute inset-x-0 top-full max-h-[calc(100dvh-64px)] overflow-y-auto border-b border-t border-line bg-surface px-5 py-3 shadow-pop lg:hidden"
          >
            <div className="divide-y divide-line-faint">
              {MOBILE_LINKS.map((link) => (
                <Link
                  key={link.label}
                  href={link.href}
                  onClick={() => setMobileMenuOpen(false)}
                  className="flex min-h-12 items-center px-1 text-[16px] font-medium text-ink-700 transition-colors hover:text-ink-900"
                >
                  {link.label}
                </Link>
              ))}
            </div>
          </div>
        )}
      </nav>
    </header>
  );
}
