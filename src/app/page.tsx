import Link from 'next/link';
import {
  ShieldCheck,
  FileWarning,
  ArrowRight,
  ArrowRightCircle,
  ListChecks,
  MousePointerClick,
  PlayCircle,
  HelpCircle,
} from 'lucide-react';
import { Navbar } from './components/Navbar';
import { Footer } from './components/Footer';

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

function Eyebrow({ children }: { children: React.ReactNode }) {
  return (
    <div className="inline-flex items-center gap-2 rounded-full border border-[var(--color-border)] bg-[var(--color-surface-1)] px-3 py-1 text-xs font-medium text-[var(--color-ink-dim)]">
      <span className="h-1.5 w-1.5 rounded-full bg-[var(--color-accent)]" />
      {children}
    </div>
  );
}

export default function LandingPage() {
  return (
    <div className="flex min-h-dvh flex-col">
      <Navbar />

      {/* Hero */}
      <section className="border-b border-[var(--color-border)] px-6 py-20 sm:py-28">
        <div className="mx-auto grid max-w-5xl grid-cols-1 items-center gap-16 lg:grid-cols-[1.1fr_1fr]">
          <div>
            <div className="animate-fade-in-up">
              <Eyebrow>Hack Hydra 2026 · Track 02A</Eyebrow>
            </div>

            <h1 className="animate-fade-in-up stagger-1 mt-6 text-3xl leading-snug font-semibold text-[var(--color-ink)] sm:text-4xl">
              Everyone computes blast radius before the fix. Undertow{' '}
              <span className="relative inline-block">
                verifies the fix
                <span aria-hidden className="absolute -bottom-1 left-0 h-[3px] w-full bg-[var(--color-accent)]" />
              </span>{' '}
              actually worked.
            </h1>

            <p className="animate-fade-in-up stagger-2 mt-5 text-sm leading-relaxed text-[var(--color-ink-dim)] sm:text-base">
              A compromised npm package can persist in <code className="font-data">.claude/</code> or{' '}
              <code className="font-data">.vscode/</code> — a foothold the package manager never touches. So your
              lockfile says clean while the malware is still reachable, and nothing checks that but Undertow.
            </p>

            <div className="animate-fade-in-up stagger-3 mt-8 flex flex-wrap items-center gap-4">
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

          {/* Product mockup — real console UI, not decoration */}
          <div className="animate-fade-in-up stagger-4 relative mx-auto w-full max-w-md">
            <div
              aria-hidden
              className="absolute -top-5 -right-5 h-full w-full rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-1)]"
              style={{ transform: 'rotate(3deg)' }}
            />
            <div className="relative overflow-hidden rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-1)] shadow-2xl">
              <div className="flex items-center gap-1.5 border-b border-[var(--color-border)] px-4 py-3">
                <span className="h-2.5 w-2.5 rounded-full bg-[var(--color-exposed)]" />
                <span className="h-2.5 w-2.5 rounded-full bg-[var(--color-abstain)]" />
                <span className="h-2.5 w-2.5 rounded-full bg-[var(--color-cleared)]" />
                <span className="font-data ml-3 text-[10px] text-[var(--color-ink-faint)]">
                  console — color-name@1.1.4
                </span>
              </div>
              <div className="p-5">
                <div className="mb-3 flex w-fit items-center gap-1.5 rounded-full bg-[var(--color-cleared-dim)] px-2.5 py-1 text-xs font-semibold text-[var(--color-cleared)]">
                  <ShieldCheck size={13} /> npm uninstall: clean
                </div>
                <div className="mb-4 flex w-fit items-center gap-1.5 rounded-full bg-[var(--color-exposed-dim)] px-2.5 py-1 text-xs font-semibold text-[var(--color-exposed)]">
                  <FileWarning size={13} /> 2 services still reachable
                </div>
                <div className="flex flex-col gap-2">
                  {['checkout-api', 'internal-cli'].map((name) => (
                    <div
                      key={name}
                      className="font-data flex items-center justify-between rounded border border-[var(--color-exposed)]/25 bg-[var(--color-surface-2)] px-3 py-2 text-xs text-[var(--color-exposed)]"
                    >
                      {name}
                      <span className="text-[var(--color-ink-faint)]">→ .claude/</span>
                    </div>
                  ))}
                </div>
                <p className="mt-3 text-[11px] text-[var(--color-ink-faint)]">
                  Real query results on a real seeded incident — the console computes this live.
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Trust row */}
      <div className="border-b border-[var(--color-border)] bg-[var(--color-surface-1)] px-6 py-6">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-center gap-x-8 gap-y-2 text-xs font-semibold tracking-wide text-[var(--color-ink-faint)] uppercase">
          <span>Real npm registry data</span>
          <span aria-hidden>·</span>
          <span>HydraDB / Bolt protocol</span>
          <span aria-hidden>·</span>
          <span>MCP-compatible</span>
          <span aria-hidden>·</span>
          <span>Next.js 16</span>
        </div>
      </div>

      {/* How it works */}
      <section className="border-b border-[var(--color-border)] px-6 py-16">
        <div className="mx-auto max-w-5xl">
          <Eyebrow>How to read the console</Eyebrow>
          <ol className="mt-8 grid grid-cols-1 gap-6 sm:grid-cols-3">
            <li className="list-none rounded-xl border border-[var(--color-accent)]/30 bg-[var(--color-accent)]/10 p-6">
              <div className="mb-4 flex h-10 w-10 items-center justify-center rounded-full bg-[var(--color-surface-0)] text-[var(--color-accent)]">
                <ListChecks size={18} />
              </div>
              <div className="mb-2 text-sm font-semibold text-[var(--color-ink)]">Pick an incident</div>
              <p className="text-sm leading-relaxed text-[var(--color-ink-dim)]">
                A compromised package, already loaded on the left. Real npm registry data, real dependency graph.
              </p>
            </li>
            <li className="list-none rounded-xl border border-[var(--color-abstain)]/30 bg-[var(--color-abstain)]/10 p-6">
              <div className="mb-4 flex h-10 w-10 items-center justify-center rounded-full bg-[var(--color-surface-0)] text-[var(--color-abstain)]">
                <MousePointerClick size={18} />
              </div>
              <div className="mb-2 text-sm font-semibold text-[var(--color-ink)]">See exposed services</div>
              <p className="text-sm leading-relaxed text-[var(--color-ink-dim)]">
                Every service whose dependency chain reaches it, with the exact evidence path — not a similarity
                score.
              </p>
            </li>
            <li className="list-none rounded-xl border border-[var(--color-cleared)]/30 bg-[var(--color-cleared-dim)] p-6">
              <div className="mb-4 flex h-10 w-10 items-center justify-center rounded-full bg-[var(--color-surface-0)] text-[var(--color-cleared)]">
                <PlayCircle size={18} />
              </div>
              <div className="mb-2 text-sm font-semibold text-[var(--color-ink)]">Run remediation</div>
              <p className="text-sm leading-relaxed text-[var(--color-ink-dim)]">
                Watch declared exposure clear, and see which services stay reachable anyway — the part nothing else
                checks.
              </p>
            </li>
          </ol>
        </div>
      </section>

      {/* Under the hood */}
      <section className="border-b border-[var(--color-border)] px-6 py-16">
        <div className="mx-auto max-w-5xl">
          <Eyebrow>Under the hood</Eyebrow>
          <div className="mt-8 grid grid-cols-1 gap-8 lg:grid-cols-[1fr_1fr]">
            <div className="overflow-hidden rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-1)]">
              <div className="flex items-center gap-1.5 border-b border-[var(--color-border)] px-4 py-2.5">
                <span className="h-2 w-2 rounded-full bg-[var(--color-exposed)]" />
                <span className="h-2 w-2 rounded-full bg-[var(--color-abstain)]" />
                <span className="h-2 w-2 rounded-full bg-[var(--color-cleared)]" />
                <span className="font-data ml-2 text-[10px] text-[var(--color-ink-faint)]">query.cypher</span>
              </div>
              <pre className="font-data overflow-x-auto p-4 text-[11px] leading-relaxed text-[var(--color-ink-dim)]">
{`CALL algo.MSpaths({
  sourceLabel: 'Service',
  relTypes: ['HOSTS','PERSISTED_IN'],
  relDirection: 'both',
  targetValues: [...compromisedKeys]
}) YIELD path RETURN path`}
              </pre>
            </div>

            <div className="rounded-lg border border-[var(--color-exposed)]/30 bg-[var(--color-surface-1)] p-5">
              <div className="mb-4 flex items-center justify-between">
                <span className="font-data text-sm text-[var(--color-ink)]">checkout-api</span>
                <span className="rounded-full bg-[var(--color-exposed-dim)] px-2 py-0.5 text-[10px] font-semibold tracking-wide text-[var(--color-exposed)] uppercase">
                  still reachable
                </span>
              </div>
              <div className="font-data flex flex-col gap-2 text-[11px] text-[var(--color-ink-dim)]">
                <div className="flex items-center gap-1.5">
                  <span className="text-[var(--color-ink)]">Service</span>
                  <ArrowRightCircle size={11} /> <span>HOSTS</span>
                </div>
                <div className="flex items-center gap-1.5 pl-5">
                  <ArrowRightCircle size={11} /> <span className="text-[var(--color-ink)]">Location</span>{' '}
                  <ArrowRightCircle size={11} /> <span>PERSISTED_IN</span>
                </div>
                <div className="flex items-center gap-1.5 pl-10">
                  <ArrowRightCircle size={11} /> <span className="text-[var(--color-exposed)]">color-name</span>
                </div>
              </div>
              <p className="mt-4 text-xs leading-relaxed text-[var(--color-ink-faint)]">
                Two independent traversals — exposure over declared dependencies, persistence over what actually got
                written to disk. The money shot is the client-side difference between them.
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
          <Eyebrow>
            <HelpCircle size={13} className="text-[var(--color-accent)]" /> Questions
          </Eyebrow>
          <div className="mt-8 grid grid-cols-1 gap-6 sm:grid-cols-3">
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

      {/* Final CTA — solid band */}
      <section className="border-t border-[var(--color-border)] bg-[var(--color-accent)] px-6 py-16">
        <div className="mx-auto grid max-w-5xl grid-cols-1 items-center gap-10 lg:grid-cols-2">
          <div className="rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-0)] p-6">
            <div className="text-xs font-semibold tracking-wide text-[var(--color-ink-faint)] uppercase">
              After npm uninstall
            </div>
            <div className="font-data mt-2 text-4xl font-bold text-[var(--color-exposed)]">2 / 4</div>
            <p className="mt-1 text-xs text-[var(--color-ink-dim)]">
              services still reachable through a foothold the package manager never touched.
            </p>
          </div>
          <div>
            <h2 className="text-xl font-semibold text-[var(--color-surface-0)] sm:text-2xl">
              See the gap every other tool misses.
            </h2>
            <p className="mt-3 text-sm text-[var(--color-surface-0)]/80">
              One seeded incident, real data, computed live — not a recording.
            </p>
            <Link
              href="/console?incident=color-name"
              className="mt-6 inline-flex items-center gap-2 rounded bg-[var(--color-surface-0)] px-5 py-3 text-sm font-semibold text-[var(--color-accent)] transition-opacity hover:opacity-90"
            >
              See it on a live incident <ArrowRight size={16} />
            </Link>
          </div>
        </div>
      </section>

      <Footer />
    </div>
  );
}
