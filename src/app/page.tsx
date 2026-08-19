import Link from 'next/link';
import {
  ShieldCheck,
  FileWarning,
  ArrowRight,
  ListChecks,
  MousePointerClick,
  PlayCircle,
  GitBranch,
  Database,
  Fingerprint,
  HelpCircle,
} from 'lucide-react';
import { Navbar } from './components/Navbar';
import { Footer } from './components/Footer';

const STEPS = [
  {
    icon: ListChecks,
    title: 'Pick an incident',
    body: 'A compromised package, already loaded on the left. Real npm registry data, real dependency graph.',
  },
  {
    icon: MousePointerClick,
    title: 'See exposed services',
    body: "Every service whose dependency chain reaches it, with the exact evidence path — not a similarity score.",
  },
  {
    icon: PlayCircle,
    title: 'Run remediation',
    body: 'Watch declared exposure clear, and see which services stay reachable anyway — the part nothing else checks.',
  },
];

const FAQ_PREVIEW = [
  {
    q: 'Is the data real?',
    a: 'The dependency graph is real npm registry data. The service/deployment layer is synthetic, clearly labeled as such.',
  },
  {
    q: 'Why not a vector index?',
    a: '"Which services reach this version" is a path fact, not a similarity fact — a vector index cannot answer it at all.',
  },
  {
    q: 'Is this a fork of HydraDB?',
    a: 'No. Undertow is an MIT-licensed client that talks to stock HydraDB over Bolt.',
  },
];

export default function LandingPage() {
  return (
    <div className="flex min-h-dvh flex-col">
      <Navbar />

      {/* Hero */}
      <section className="relative overflow-hidden border-b border-[var(--color-border)] px-6 py-20 sm:py-28">
        <div
          aria-hidden
          className="animate-drift pointer-events-none absolute -top-24 -right-24 h-96 w-96 rounded-full bg-[var(--color-exposed)]/10 blur-3xl"
        />
        <div
          aria-hidden
          className="animate-drift pointer-events-none absolute -bottom-32 -left-16 h-96 w-96 rounded-full bg-[var(--color-accent)]/10 blur-3xl"
          style={{ animationDirection: 'alternate-reverse' }}
        />

        <div className="relative mx-auto max-w-3xl">
          <div className="animate-fade-in-up mb-4 text-xs font-semibold tracking-widest text-[var(--color-ink-faint)] uppercase">
            Undertow · Hack Hydra 2026 · Track 02A
          </div>

          <h1 className="animate-fade-in-up stagger-1 text-3xl leading-snug font-semibold text-[var(--color-ink)] sm:text-4xl">
            Everyone computes supply-chain blast radius before the fix. Undertow verifies the fix actually
            worked — and finds the exposure that survived <code className="font-data text-2xl sm:text-3xl">npm uninstall</code>.
          </h1>

          <p className="animate-fade-in-up stagger-2 mt-5 text-sm leading-relaxed text-[var(--color-ink-dim)] sm:text-base">
            A compromised npm package can persist in <code className="font-data">.claude/</code> or{' '}
            <code className="font-data">.vscode/</code> — a foothold the package manager never touches. So your
            lockfile says clean while the malware is still reachable, and nothing checks that but Undertow.
          </p>

          <div className="animate-fade-in-up stagger-3 animate-pulse-glow mt-10 rounded-lg border border-[var(--color-exposed)]/60 bg-[var(--color-surface-1)] px-6 py-5">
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

          <div className="animate-fade-in-up stagger-4 mt-10 flex flex-wrap items-center gap-4">
            <Link
              href="/console?incident=color-name"
              className="inline-flex items-center gap-2 rounded bg-[var(--color-accent)] px-5 py-3 text-sm font-semibold text-[var(--color-surface-0)] transition-opacity hover:opacity-90"
            >
              See it on a live incident <ArrowRight size={16} />
            </Link>
            <Link
              href="/docs"
              className="text-sm text-[var(--color-ink-dim)] underline decoration-[var(--color-border)] underline-offset-4 transition-colors hover:text-[var(--color-ink)]"
            >
              Read the docs
            </Link>
          </div>
        </div>
      </section>

      {/* How it works */}
      <section className="border-b border-[var(--color-border)] px-6 py-16">
        <div className="mx-auto max-w-5xl">
          <div className="mb-10 text-xs font-semibold tracking-wide text-[var(--color-ink-faint)] uppercase">
            How to read the console
          </div>
          <ol className="grid grid-cols-1 gap-8 sm:grid-cols-3">
            {STEPS.map((step, i) => (
              <li key={step.title} className="relative list-none">
                <div className="mb-4 flex h-10 w-10 items-center justify-center rounded-full border border-[var(--color-accent)]/40 bg-[var(--color-accent)]/10 text-sm font-semibold text-[var(--color-accent)]">
                  {i + 1}
                </div>
                <div className="mb-2 flex items-center gap-2 text-sm font-semibold text-[var(--color-ink)]">
                  <step.icon size={16} className="text-[var(--color-accent)]" />
                  {step.title}
                </div>
                <p className="text-sm leading-relaxed text-[var(--color-ink-dim)]">{step.body}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* Under the hood */}
      <section className="border-b border-[var(--color-border)] px-6 py-16">
        <div className="mx-auto max-w-5xl">
          <div className="mb-10 text-xs font-semibold tracking-wide text-[var(--color-ink-faint)] uppercase">
            Under the hood
          </div>
          <div className="grid grid-cols-1 gap-8 sm:grid-cols-3">
            <div>
              <GitBranch size={20} className="mb-3 text-[var(--color-accent)]" />
              <div className="mb-1 text-sm font-semibold text-[var(--color-ink)]">Two reachability passes</div>
              <p className="text-sm leading-relaxed text-[var(--color-ink-dim)]">
                Exposure over <code className="font-data text-xs">RESOLVED_TO + DEPENDS_ON</code>, persistence over{' '}
                <code className="font-data text-xs">HOSTS + PERSISTED_IN</code>. The money shot is the client-side
                difference between two real traversals.
              </p>
            </div>
            <div>
              <Database size={20} className="mb-3 text-[var(--color-accent)]" />
              <div className="mb-1 text-sm font-semibold text-[var(--color-ink)]">Why not a vector index</div>
              <p className="text-sm leading-relaxed text-[var(--color-ink-dim)]">
                &ldquo;Which services reach this version after the edge is gone&rdquo; is a path fact, not a
                similarity fact. Strip the graph out and there is no traversal — just a flat table that misses the
                foothold entirely.
              </p>
            </div>
            <div>
              <Fingerprint size={20} className="mb-3 text-[var(--color-accent)]" />
              <div className="mb-1 text-sm font-semibold text-[var(--color-ink)]">Real dependency data</div>
              <p className="text-sm leading-relaxed text-[var(--color-ink-dim)]">
                The dependency graph is pulled live from the npm registry. The service/deployment layer is
                synthetic and labeled as such — every traversal result is still computed, never scripted.
              </p>
            </div>
          </div>
          <Link
            href="/docs"
            className="mt-8 inline-flex items-center gap-1.5 text-sm text-[var(--color-accent)] hover:underline"
          >
            Full architecture and query cookbook <ArrowRight size={14} />
          </Link>
        </div>
      </section>

      {/* FAQ preview */}
      <section className="px-6 py-16">
        <div className="mx-auto max-w-5xl">
          <div className="mb-10 flex items-center gap-2 text-xs font-semibold tracking-wide text-[var(--color-ink-faint)] uppercase">
            <HelpCircle size={13} /> Questions
          </div>
          <div className="grid grid-cols-1 gap-6 sm:grid-cols-3">
            {FAQ_PREVIEW.map((item) => (
              <div key={item.q}>
                <div className="mb-1 text-sm font-semibold text-[var(--color-ink)]">{item.q}</div>
                <p className="text-sm leading-relaxed text-[var(--color-ink-dim)]">{item.a}</p>
              </div>
            ))}
          </div>
          <Link href="/faq" className="mt-8 inline-flex items-center gap-1.5 text-sm text-[var(--color-accent)] hover:underline">
            See the full FAQ <ArrowRight size={14} />
          </Link>
        </div>
      </section>

      {/* Final CTA */}
      <section className="border-t border-[var(--color-border)] bg-[var(--color-surface-1)] px-6 py-16 text-center">
        <div className="mx-auto max-w-2xl">
          <h2 className="text-xl font-semibold text-[var(--color-ink)] sm:text-2xl">
            See the gap every other tool misses.
          </h2>
          <p className="mt-3 text-sm text-[var(--color-ink-dim)]">
            One seeded incident, real data, computed live — not a recording.
          </p>
          <Link
            href="/console?incident=color-name"
            className="mt-6 inline-flex items-center gap-2 rounded bg-[var(--color-accent)] px-5 py-3 text-sm font-semibold text-[var(--color-surface-0)] transition-opacity hover:opacity-90"
          >
            See it on a live incident <ArrowRight size={16} />
          </Link>
        </div>
      </section>

      <Footer />
    </div>
  );
}
