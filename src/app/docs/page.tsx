import type { Metadata } from 'next';
import Link from 'next/link';
import { Navbar } from '../components/Navbar';
import { Footer } from '../components/Footer';

export const metadata: Metadata = { title: 'Docs — Undertow' };

function Code({ children }: { children: React.ReactNode }) {
  return (
    <pre className="font-data overflow-x-auto rounded border border-[var(--color-border)] bg-[var(--color-surface-2)] p-4 text-xs leading-relaxed text-[var(--color-ink-dim)]">
      {children}
    </pre>
  );
}

function Section({ id, title, children }: { id: string; title: string; children: React.ReactNode }) {
  return (
    <section id={id} className="scroll-mt-24 border-t border-[var(--color-border)] py-10 first:border-t-0 first:pt-0">
      <h2 className="mb-4 text-lg font-semibold text-[var(--color-ink)]">{title}</h2>
      <div className="flex flex-col gap-4 text-sm leading-relaxed text-[var(--color-ink-dim)]">{children}</div>
    </section>
  );
}

const TOC = [
  ['overview', 'Overview'],
  ['data-model', 'Data model'],
  ['queries', 'The two core queries'],
  ['brief-questions', 'The other four questions'],
  ['engine-notes', 'Engine notes'],
  ['setup', 'Setup'],
] as const;

export default function DocsPage() {
  return (
    <div className="flex min-h-dvh flex-col">
      <Navbar />
      <main className="mx-auto grid w-full max-w-5xl flex-1 grid-cols-1 gap-10 px-6 py-16 sm:grid-cols-[180px_1fr]">
        <nav className="sm:sticky sm:top-24 sm:self-start">
          <div className="mb-3 text-xs font-semibold tracking-wide text-[var(--color-ink-faint)] uppercase">
            On this page
          </div>
          <ul className="flex flex-col gap-2 text-sm">
            {TOC.map(([id, label]) => (
              <li key={id}>
                <a href={`#${id}`} className="text-[var(--color-ink-dim)] hover:text-[var(--color-accent)]">
                  {label}
                </a>
              </li>
            ))}
          </ul>
          <div className="mt-6 flex flex-col gap-1.5 text-xs">
            <a
              href="https://github.com/TheWeirdDee/undertow/blob/main/UNDERTOW_BUILD_SPEC.md"
              target="_blank"
              rel="noreferrer"
              className="text-[var(--color-accent)] hover:underline"
            >
              Full build spec →
            </a>
            <a
              href="https://github.com/TheWeirdDee/undertow/blob/main/05_UNDERTOW_QUERY_COOKBOOK.md"
              target="_blank"
              rel="noreferrer"
              className="text-[var(--color-accent)] hover:underline"
            >
              Full query cookbook →
            </a>
          </div>
        </nav>

        <div>
          <div className="mb-2 text-xs font-semibold tracking-widest text-[var(--color-ink-faint)] uppercase">Docs</div>
          <h1 className="mb-10 text-2xl font-semibold text-[var(--color-ink)]">Undertow, under the hood</h1>

          <Section id="overview" title="Overview">
            <p>
              Undertow ingests a real npm dependency ecosystem into HydraDB and answers the full supply-chain
              blast-radius question set — which services are transitively exposed, which version introduced it,
              which apps resolved the bad version while it was live, shared maintainers/infrastructure, typosquats,
              complete blast radius. That is the base layer.
            </p>
            <p>
              On top of it sits the inversion: declared dependencies (<code className="font-data">DEPENDS_ON</code>)
              and persistence footholds (<code className="font-data">PERSISTED_IN</code>) are modeled as separate
              edge types, and two reachability passes run over them independently. After remediation, declared
              exposure clears — persistence exposure does not. That gap, computed as a client-side set difference
              between two real graph traversals, is the product.
            </p>
          </Section>

          <Section id="data-model" title="Data model">
            <p>
              Every node carries an integer <code className="font-data">id</code> (a deterministic 53-bit hash of
              its natural key) and a string <code className="font-data">key</code> (
              <code className="font-data">String(id)</code>). Both are required — HydraDB&rsquo;s path procedures do
              strict same-type matching on their source/target values, and a string value never matches an
              integer-typed property.
            </p>
            <div className="grid grid-cols-1 gap-6 sm:grid-cols-2">
              <div>
                <div className="mb-2 text-xs font-semibold text-[var(--color-ink)] uppercase">Nodes</div>
                <ul className="font-data flex flex-col gap-1 text-xs">
                  <li>Package {'{ key, name, ecosystem }'}</li>
                  <li>Version {'{ key, package_name, version, published_at, is_compromised }'}</li>
                  <li>Service {'{ key, name }'}</li>
                  <li>Maintainer {'{ key, handle }'}</li>
                  <li>Infra {'{ key, kind, ref }'}</li>
                  <li>Location {'{ key, path, kind }'}</li>
                </ul>
              </div>
              <div>
                <div className="mb-2 text-xs font-semibold text-[var(--color-ink)] uppercase">Edges</div>
                <ul className="font-data flex flex-col gap-1 text-xs">
                  <li>DEPENDS_ON — Version → Version (removed by remediation)</li>
                  <li>RESOLVED_TO — Service → Version, valid_from/valid_to</li>
                  <li>MAINTAINS, PUBLISHED, SHARES_INFRA — the ring</li>
                  <li>TYPOSQUAT_OF — Package → Package</li>
                  <li>PERSISTED_IN — Version → Location (the foothold)</li>
                  <li>HOSTS — Service → Location (survives remediation)</li>
                </ul>
              </div>
            </div>
          </Section>

          <Section id="queries" title="The two core queries">
            <p>
              Both match on the string <code className="font-data">key</code>, and both set{' '}
              <code className="font-data">targetLabel</code>/<code className="font-data">targetProperty</code>{' '}
              explicitly — <code className="font-data">Service</code> and <code className="font-data">Version</code>{' '}
              are different labels, and omitting either is a silent zero rows, not an error.
            </p>
            <Code>{`CALL algo.MSpaths({
  sourceLabel: 'Service', sourceProperty: 'key',
  sourceValues: [ ...serviceKeys ],
  targetLabel: 'Version', targetProperty: 'key',
  targetValues: [ ...compromisedVersionKeys ],
  relTypes: ['RESOLVED_TO','DEPENDS_ON'],   // exposure
  // or ['HOSTS','PERSISTED_IN']            // persistence
  relDirection: 'outgoing',                 // 'both' for persistence
  maxLen: 8, pathCount: 3, resultLimit: 500
}) YIELD path RETURN path`}</Code>
            <p>
              The money shot is <code className="font-data">services_in(persistence) − services_in(exposure_after_remediation)</code>{' '}
              — computed client-side, since this engine&rsquo;s Cypher subset has no negation.
            </p>
          </Section>

          <Section id="brief-questions" title="The other four questions">
            <ul className="flex flex-col gap-2">
              <li>
                <strong className="text-[var(--color-ink)]">Which version introduced it</strong> — Version
                granularity encodes it directly; the downstream set is a bounded{' '}
                <code className="font-data">SSpaths</code> reverse-dependency walk.
              </li>
              <li>
                <strong className="text-[var(--color-ink)]">Resolved while live</strong> — the exposure pass,
                filtered client-side against an explicit incident window on{' '}
                <code className="font-data">RESOLVED_TO.valid_from/valid_to</code>.
              </li>
              <li>
                <strong className="text-[var(--color-ink)]">Shared maintainers/infra</strong> — one-hop{' '}
                <code className="font-data">SSpaths</code> over{' '}
                <code className="font-data">MAINTAINS/PUBLISHED/SHARES_INFRA</code>, both directions.
              </li>
              <li>
                <strong className="text-[var(--color-ink)]">Typosquats</strong> — precomputed{' '}
                <code className="font-data">TYPOSQUAT_OF</code> edges, one-hop lookup.
              </li>
            </ul>
          </Section>

          <Section id="engine-notes" title="Engine notes">
            <p>
              HydraDB is v0.1.1 and half-built. Every one of these cost real time to find, each confirmed with a
              live round-trip — full detail in the build spec linked in the sidebar:
            </p>
            <ul className="flex list-disc flex-col gap-2 pl-5">
              <li>
                <code className="font-data">MSpaths</code>&rsquo;s <code className="font-data">sourceValues</code>/
                <code className="font-data">targetValues</code> do strict same-type matching — a string never
                matches an integer property, which is why every node carries both <code className="font-data">id</code>{' '}
                and <code className="font-data">key</code>.
              </li>
              <li>
                Omitting <code className="font-data">targetLabel</code> when it differs from{' '}
                <code className="font-data">sourceLabel</code> silently returns zero rows, not an error.
              </li>
              <li>
                <code className="font-data">SSpaths</code>/<code className="font-data">SPpaths</code> reject the
                label-matching form entirely and need a bare <code className="font-data">sourceNode</code> id.
              </li>
              <li>
                <code className="font-data">SSpaths</code>&rsquo;s <code className="font-data">pathCount</code>{' '}
                silently defaults to 1, truncating a real multi-hop reachable set to its shortest path.
              </li>
              <li>
                <code className="font-data">DELETE</code> on a relationship is real and clean, confirmed via
                before/after read-back — and deliberately unused for remediation anyway, which is modeled as a
                client-side filter so the seed graph stays a re-runnable audit record.
              </li>
              <li>On Windows: bring-up needs `MSYS_NO_PATHCONV=1`, and MCP stdio needs `node --import tsx`, not `npx`.</li>
            </ul>
          </Section>

          <Section id="setup" title="Setup">
            <p>Full commands (including durable MinIO storage) are in the README. Short version:</p>
            <Code>{`cp .env.example .env
npm install
npm run ingest            # real npm slice + synthetic layer, MERGE-writes, read-back
npm run build && npm start`}</Code>
            <p>
              <Link href="/" className="text-[var(--color-accent)] hover:underline">
                ← Back to the landing page
              </Link>
            </p>
          </Section>
        </div>
      </main>
      <Footer />
    </div>
  );
}
