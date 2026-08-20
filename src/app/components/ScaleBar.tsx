'use client';

import { Database, Zap } from 'lucide-react';
import type { GraphScale } from '@/query/queries';

function formatCount(n: number): string {
  return n.toLocaleString('en-US');
}

export function ScaleBar({ scale, latencyMs }: { scale: GraphScale | null; latencyMs: number | null }) {
  if (!scale || latencyMs === null) return null;

  return (
    <div className="mb-6 flex flex-wrap items-center gap-x-6 gap-y-2 rounded border border-[var(--color-border)] bg-[var(--color-surface-1)] px-4 py-2.5">
      <span className="flex items-center gap-1.5 text-xs text-[var(--color-ink-dim)]">
        <Database size={13} className="text-[var(--color-ink-faint)]" />
        <span className="font-data text-[var(--color-ink)]">{formatCount(scale.packages)}</span> packages
        <span className="text-[var(--color-ink-faint)]">·</span>
        <span className="font-data text-[var(--color-ink)]">{formatCount(scale.dependsOnEdges)}</span> DEPENDS_ON
        edges
      </span>
      <span className="flex items-center gap-1.5 text-xs text-[var(--color-ink-dim)]">
        <Zap size={13} className="text-[var(--color-accent)]" />
        one <span className="font-data text-[var(--color-ink)]">algo.MSpaths</span> call
        <span className="text-[var(--color-ink-faint)]">·</span>
        <span className="font-data text-[var(--color-accent)]">{latencyMs}ms</span>
      </span>
    </div>
  );
}
