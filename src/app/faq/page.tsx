import type { Metadata } from 'next';
import { ChevronDown } from 'lucide-react';
import { Navbar } from '../components/Navbar';
import { Footer } from '../components/Footer';

export const metadata: Metadata = { title: 'FAQ — Undertow' };

const FAQ: { q: string; a: React.ReactNode }[] = [
  {
    q: 'What is Undertow?',
    a: 'A supply-chain remediation verification engine on HydraDB. It answers the usual blast-radius questions, then goes one step further: after you remediate a compromised package, it checks whether the exposure actually closed — or whether it survived through a persistence foothold your fix never touched.',
  },
  {
    q: 'What is the "money shot"?',
    a: (
      <>
        One frame: <code className="font-data">npm uninstall</code> reports clean, and Undertow reports N services
        still reachable through a foothold in <code className="font-data">.claude/</code> or{' '}
        <code className="font-data">.vscode/</code>, with the exact evidence path for each. It leads the demo
        because it is the whole point of the project.
      </>
    ),
  },
  {
    q: 'Is the data real?',
    a: 'The dependency graph is real: package names, versions, declared dependencies, maintainers, and publish timestamps are pulled live from the npm registry. The service/deployment/persistence layer (which services exist, when they resolved which version, which ones have a foothold) is synthetic — clearly labeled as such in the docs and the README. Every traversal result, on either layer, is computed live against the graph, never scripted.',
  },
  {
    q: 'Why does removing the dependency not fix everything?',
    a: 'Because the malware already wrote a foothold to disk before you noticed. Deleting the dependency edge clears the declared-dependency exposure pass, but a separate reachability pass over HOSTS/PERSISTED_IN edges — modeling the .claude//.vscode/ persistence the package manager never touches — stays exactly as reachable as before. Two independent graph traversals, one real gap between them.',
  },
  {
    q: 'Why not a vector index?',
    a: '"Which services reach this version after the dependency edge is removed" is a path fact, not a similarity fact. There is no embedding that answers a reachability question. Strip the graph out and Undertow collapses to a flat table that misses the maintainer ring and misses the foothold entirely.',
  },
  {
    q: 'Is this a fork or modification of HydraDB?',
    a: "No. Undertow is an ordinary Bolt client — the same relationship any Neo4j-compatible application has with any Neo4j-compatible database. It talks to a stock, unmodified HydraDB container over the wire; no engine code is vendored or patched. HydraDB itself is AGPL-3.0; Undertow's own code is MIT, and that's consistent because nothing here is a combined work with the engine.",
  },
  {
    q: 'Can I run this myself?',
    a: 'Yes — clone the repo, bring up HydraDB (memory for dev, MinIO/Tigris/HydraDB Cloud for anything durable), run the one ingest command, and start the app. Full commands are in the README and in /docs.',
  },
  {
    q: 'Is there an MCP server?',
    a: 'Yes — four tools (blast_radius, verify_remediation, maintainer_ring, typosquat_scan) over both stdio and Streamable HTTP, so a coding agent can call Undertow live. They call the exact same query layer the dashboard and the CLI proof scripts use, not a second implementation.',
  },
  {
    q: 'npm or PyPI?',
    a: 'npm. The brief allows either ecosystem; doing one well beats diluting across two.',
  },
  {
    q: "What happens if the graph can't prove a path?",
    a: 'Undertow says "not reachable in the graph" and stops there — never a fabricated result. Abstention is a designed state, not a failure mode.',
  },
];

export default function FaqPage() {
  return (
    <div className="flex min-h-dvh flex-col">
      <Navbar />
      <main className="mx-auto w-full max-w-3xl flex-1 px-6 py-16">
        <div className="mb-2 text-xs font-semibold tracking-widest text-[var(--color-ink-faint)] uppercase">FAQ</div>
        <h1 className="mb-10 text-2xl font-semibold text-[var(--color-ink)]">Frequently asked questions</h1>

        <div className="flex flex-col divide-y divide-[var(--color-border)] border-y border-[var(--color-border)]">
          {FAQ.map((item) => (
            <details key={item.q} className="group py-4">
              <summary className="flex cursor-pointer list-none items-center justify-between text-sm font-semibold text-[var(--color-ink)]">
                {item.q}
                <ChevronDown size={16} className="shrink-0 text-[var(--color-ink-faint)] transition-transform group-open:rotate-180" />
              </summary>
              <p className="mt-3 text-sm leading-relaxed text-[var(--color-ink-dim)]">{item.a}</p>
            </details>
          ))}
        </div>
      </main>
      <Footer />
    </div>
  );
}
