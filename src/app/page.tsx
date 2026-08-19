import Link from 'next/link';
import { ShieldCheck, FileWarning, ArrowRight, MousePointerClick, ListChecks, PlayCircle } from 'lucide-react';

export default function LandingPage() {
  return (
    <div className="mx-auto flex min-h-dvh max-w-3xl flex-col justify-center px-6 py-16">
      <div className="mb-3 text-xs font-semibold tracking-widest text-[var(--color-ink-faint)] uppercase">
        Undertow
      </div>

      <h1 className="text-2xl leading-snug font-semibold text-[var(--color-ink)] sm:text-3xl">
        Everyone computes supply-chain blast radius before the fix. Undertow verifies the fix actually
        worked — and finds the exposure that survived <code className="font-data text-xl">npm uninstall</code>.
      </h1>

      <p className="mt-4 text-sm leading-relaxed text-[var(--color-ink-dim)]">
        A compromised npm package can persist in <code className="font-data">.claude/</code> or{' '}
        <code className="font-data">.vscode/</code> — a foothold the package manager never touches. So your
        lockfile says clean while the malware is still reachable, and nothing checks that but Undertow.
      </p>

      <div className="mt-10 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-1)] px-6 py-5">
        <div className="flex flex-wrap items-center gap-3 text-base sm:text-lg">
          <span className="flex items-center gap-2 text-[var(--color-cleared)]">
            <ShieldCheck size={20} /> npm uninstall: clean
          </span>
          <span className="text-[var(--color-ink-faint)]">—</span>
          <span className="flex items-center gap-2 font-semibold text-[var(--color-exposed)]">
            <FileWarning size={20} /> Undertow: 2 services still reachable
          </span>
        </div>
        <p className="mt-2 text-xs text-[var(--color-ink-faint)]">
          Real query results on a real seeded incident — not a mockup. The console computes this live.
        </p>
      </div>

      <div className="mt-10">
        <Link
          href="/console?incident=color-name"
          className="inline-flex items-center gap-2 rounded bg-[var(--color-accent)] px-5 py-3 text-sm font-semibold text-[var(--color-surface-0)] transition-opacity hover:opacity-90"
        >
          See it on a live incident <ArrowRight size={16} />
        </Link>
      </div>

      <div className="mt-14 border-t border-[var(--color-border)] pt-8">
        <div className="mb-4 text-xs font-semibold tracking-wide text-[var(--color-ink-faint)] uppercase">
          How to read the console
        </div>
        <ol className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <li className="flex gap-3">
            <ListChecks size={18} className="mt-0.5 shrink-0 text-[var(--color-accent)]" />
            <span className="text-sm text-[var(--color-ink-dim)]">
              <strong className="text-[var(--color-ink)]">Pick an incident</strong> — a compromised package,
              already loaded on the left.
            </span>
          </li>
          <li className="flex gap-3">
            <MousePointerClick size={18} className="mt-0.5 shrink-0 text-[var(--color-accent)]" />
            <span className="text-sm text-[var(--color-ink-dim)]">
              <strong className="text-[var(--color-ink)]">See exposed services</strong> — every service whose
              dependency chain reaches it, with the evidence path.
            </span>
          </li>
          <li className="flex gap-3">
            <PlayCircle size={18} className="mt-0.5 shrink-0 text-[var(--color-accent)]" />
            <span className="text-sm text-[var(--color-ink-dim)]">
              <strong className="text-[var(--color-ink)]">Run remediation</strong> and watch which services stay
              reachable anyway — that's the part nothing else checks.
            </span>
          </li>
        </ol>
      </div>
    </div>
  );
}
