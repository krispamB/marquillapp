'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import MarquillLockup from './brand/MarquillLockup';

export default function Footer() {
  const pathname = usePathname();
  const currentYear = new Date().getFullYear();

  if (pathname === '/checkout') return null;

  return (
    <footer className="border-t border-line bg-surface" role="contentinfo">
      <div className="mx-auto max-w-7xl px-5 py-14 sm:px-6 lg:px-10">
        <div className="grid grid-cols-2 gap-x-6 gap-y-10 md:grid-cols-[1.6fr_1fr_1fr_1fr]">
          <div className="col-span-2 space-y-4 md:col-span-1">
            <MarquillLockup size={28} />
            <p className="max-w-xs text-[14px] leading-relaxed text-ink-500">
              Mark drafts LinkedIn posts, polls, and documents and publishes them on your schedule. In public beta.
            </p>
          </div>

          <div>
            <h3 className="mb-4 text-[13px] font-semibold text-ink-900">Product</h3>
            <ul className="space-y-3 text-[14px]">
              <li><Link href="/#what-mark-makes" className="text-ink-500 transition-colors hover:text-ink-900">What Mark makes</Link></li>
              <li><Link href="/#design-systems" className="text-ink-500 transition-colors hover:text-ink-900">Design Systems</Link></li>
              <li><Link href="/#one-workspace" className="text-ink-500 transition-colors hover:text-ink-900">One workspace</Link></li>
              <li><Link href="/#status" className="text-ink-500 transition-colors hover:text-ink-900">Status board</Link></li>
              <li><Link href="/#changelog" className="text-ink-500 transition-colors hover:text-ink-900">Changelog</Link></li>
              <li><Link href="/#pricing" className="text-ink-500 transition-colors hover:text-ink-900">Pricing</Link></li>
              <li><Link href="/blog" className="text-ink-500 transition-colors hover:text-ink-900">Blog</Link></li>
            </ul>
          </div>

          <div>
            <h3 className="mb-4 text-[13px] font-semibold text-ink-900">Company</h3>
            <ul className="space-y-3 text-[14px]">
              <li><Link href="/privacy-policy" className="text-ink-500 transition-colors hover:text-ink-900">Privacy Policy</Link></li>
              <li><Link href="/tsc" className="text-ink-500 transition-colors hover:text-ink-900">Terms of Service</Link></li>
              <li><Link href="/refund" className="text-ink-500 transition-colors hover:text-ink-900">Refund Policy</Link></li>
              <li><Link href="/pricing" className="text-ink-500 transition-colors hover:text-ink-900">Pricing Details</Link></li>
              <li><a href="https://github.com/krispamB/marquillapp" target="_blank" rel="noopener noreferrer" className="text-ink-500 transition-colors hover:text-ink-900">Source code</a></li>
            </ul>
          </div>

          <div className="col-span-2 md:col-span-1">
            <h3 className="mb-4 text-[13px] font-semibold text-ink-900">Contact</h3>
            <ul className="space-y-3 text-[14px] text-ink-500">
              <li>
                <a href="mailto:hello@marquill.com" className="transition-colors hover:text-ink-900">
                  hello@marquill.com
                </a>
              </li>
              <li><Link href="/#feedback" className="transition-colors hover:text-ink-900">Send beta feedback</Link></li>
            </ul>
          </div>
        </div>

        <div className="mt-12 flex flex-col gap-3 border-t border-line pt-7 text-[12.5px] text-ink-400 sm:flex-row sm:items-center sm:justify-between">
          <span className="ff-mono">© {currentYear} Marquill</span>
          <span>
            Open source under the{' '}
            <a href="https://github.com/krispamB/marquillapp/blob/main/LICENSE" target="_blank" rel="noopener noreferrer" className="underline transition-colors hover:text-ink-900">
              AGPL-3.0
            </a>
          </span>
        </div>
      </div>
    </footer>
  );
}
