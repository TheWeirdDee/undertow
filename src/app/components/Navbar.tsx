import Link from 'next/link';
import { Waves, Code, ArrowRight } from 'lucide-react';

const NAV_LINKS = [
  { href: '/docs', label: 'Docs' },
  { href: '/faq', label: 'FAQ' },
];

export function Navbar() {
  return (
    <header className="sticky top-0 z-20 border-b border-[var(--color-border)] bg-[var(--color-surface-0)]/85 backdrop-blur">
      <div className="mx-auto grid max-w-5xl grid-cols-[1fr_auto_1fr] items-center px-6 py-4">
        <Link href="/" className="flex items-center gap-2 text-sm font-semibold text-[var(--color-ink)]">
          <Waves size={18} className="text-[var(--color-accent)]" />
          Undertow
        </Link>

        <nav className="flex items-center gap-6">
          {NAV_LINKS.map((link) => (
            <Link
              key={link.href}
              href={link.href}
              className="text-sm text-[var(--color-ink-dim)] transition-colors hover:text-[var(--color-ink)]"
            >
              {link.label}
            </Link>
          ))}
          <a
            href="https://github.com/TheWeirdDee/undertow"
            target="_blank"
            rel="noreferrer"
            className="flex items-center gap-1.5 text-sm text-[var(--color-ink-dim)] transition-colors hover:text-[var(--color-ink)]"
          >
            <Code size={15} /> GitHub
          </a>
        </nav>

        <Link
          href="/console?incident=color-name"
          className="flex items-center gap-1.5 justify-self-end rounded bg-[var(--color-accent)] px-3.5 py-1.5 text-sm font-semibold text-[var(--color-surface-0)] transition-opacity hover:opacity-90"
        >
          Console <ArrowRight size={14} />
        </Link>
      </div>
    </header>
  );
}
