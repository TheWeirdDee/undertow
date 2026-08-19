import Link from 'next/link';
import { Waves, Code, ScrollText } from 'lucide-react';

export function Footer() {
  return (
    <footer className="border-t border-[var(--color-border)] bg-[var(--color-surface-1)]">
      <div className="mx-auto grid max-w-5xl grid-cols-2 gap-8 px-6 py-12 sm:grid-cols-4">
        <div className="col-span-2 sm:col-span-1">
          <div className="flex items-center gap-2 text-sm font-semibold text-[var(--color-ink)]">
            <Waves size={16} className="text-[var(--color-accent)]" />
            Undertow
          </div>
          <p className="mt-2 text-xs text-[var(--color-ink-faint)]">
            Supply-chain remediation verification on HydraDB. Built for Hack Hydra 2026, Track 02A.
          </p>
        </div>

        <div>
          <div className="text-xs font-semibold tracking-wide text-[var(--color-ink-faint)] uppercase">Product</div>
          <ul className="mt-3 flex flex-col gap-2 text-sm text-[var(--color-ink-dim)]">
            <li>
              <Link href="/console?incident=color-name" className="hover:text-[var(--color-ink)]">
                Console
              </Link>
            </li>
            <li>
              <Link href="/docs" className="hover:text-[var(--color-ink)]">
                Docs
              </Link>
            </li>
            <li>
              <Link href="/faq" className="hover:text-[var(--color-ink)]">
                FAQ
              </Link>
            </li>
          </ul>
        </div>

        <div>
          <div className="text-xs font-semibold tracking-wide text-[var(--color-ink-faint)] uppercase">Resources</div>
          <ul className="mt-3 flex flex-col gap-2 text-sm text-[var(--color-ink-dim)]">
            <li>
              <a
                href="https://github.com/TheWeirdDee/undertow"
                target="_blank"
                rel="noreferrer"
                className="flex items-center gap-1.5 hover:text-[var(--color-ink)]"
              >
                <Code size={14} /> GitHub repo
              </a>
            </li>
            <li>
              <a
                href="https://github.com/TheWeirdDee/undertow/blob/main/LICENSE"
                target="_blank"
                rel="noreferrer"
                className="flex items-center gap-1.5 hover:text-[var(--color-ink)]"
              >
                <ScrollText size={14} /> MIT License
              </a>
            </li>
            <li>
              <a
                href="https://github.com/hydra-db/hydradb"
                target="_blank"
                rel="noreferrer"
                className="hover:text-[var(--color-ink)]"
              >
                HydraDB
              </a>
            </li>
          </ul>
        </div>

        <div>
          <div className="text-xs font-semibold tracking-wide text-[var(--color-ink-faint)] uppercase">Track</div>
          <p className="mt-3 text-sm text-[var(--color-ink-dim)]">
            2A — Supply-chain blast radius
            <br />
            npm, real registry data
          </p>
        </div>
      </div>

      <div className="border-t border-[var(--color-border)] px-6 py-4">
        <p className="mx-auto max-w-5xl text-xs text-[var(--color-ink-faint)]">
          Undertow is an MIT-licensed client that talks to stock HydraDB over Bolt — it does not modify or fork the
          engine (HydraDB itself is AGPL-3.0).
        </p>
      </div>
    </footer>
  );
}
