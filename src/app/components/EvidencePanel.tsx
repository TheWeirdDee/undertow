'use client';

import { GitBranch } from 'lucide-react';
import type { EvidenceEntry } from '@/query/actions';

export function EvidencePanel({ entry }: { entry: EvidenceEntry | null }) {
  return (
    <div>
      <h2 className="mb-3 flex items-center gap-2 text-xs font-semibold tracking-wide text-[var(--color-ink-faint)] uppercase">
        <GitBranch size={13} /> Evidence
      </h2>
      {!entry ? (
        <p className="text-xs text-[var(--color-ink-faint)]">
          Select a service to see the traversal that proves it, hop by hop.
        </p>
      ) : (
        <div>
          <div className="font-data mb-3 text-sm text-[var(--color-ink)]">{entry.service}</div>
          <ol className="flex flex-col gap-0">
            {entry.hops.map((hop, i) => (
              <li key={i}>
                <div className="font-data rounded border border-[var(--color-border)] bg-[var(--color-surface-2)] px-3 py-2 text-xs">
                  <div className="text-[var(--color-ink-faint)]">{hop.label}</div>
                  <div className="text-[var(--color-ink)]">
                    {(hop.properties.name ?? hop.properties.package_name ?? hop.properties.handle ?? hop.properties.path ?? hop.properties.key) as string}
                  </div>
                </div>
                {i < entry.rels.length && (
                  <div className="font-data py-1 pl-2 text-[11px] text-[var(--color-accent)]">
                    ↓ {entry.rels[i]!.type}
                  </div>
                )}
              </li>
            ))}
          </ol>
        </div>
      )}
    </div>
  );
}
