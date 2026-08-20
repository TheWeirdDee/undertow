'use client';

import { useEffect, useState } from 'react';
import { Fingerprint, Radar, Clock, Filter, ChevronRight, Layers } from 'lucide-react';
import type { CompromisedVersion } from '@/query/discover';
import type { MaintainerRingResult, TyposquatScanResult, EvidenceEntry } from '@/query/actions';

type Tab = 'ring' | 'typosquats' | 'timeline' | 'live-window';

const TABS: { id: Tab; label: string; icon: typeof Fingerprint }[] = [
  { id: 'ring', label: 'Maintainer ring', icon: Fingerprint },
  { id: 'typosquats', label: 'Typosquats', icon: Radar },
  { id: 'timeline', label: 'Version timeline', icon: Clock },
  { id: 'live-window', label: 'Live-window filter', icon: Filter },
];

/**
 * Corroborating evidence, not the headline -- collapsed by default so the
 * verdict stage stays the screen's center of gravity. A viewer who wants the
 * other four brief answers opens this deliberately; it never competes with
 * the remediate transition for attention on first render.
 */
export function SecondaryTabs({ incident }: { incident: CompromisedVersion }) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState<Tab>('ring');

  return (
    <div className="rounded border border-[var(--color-border)] bg-[var(--color-surface-1)]/40">
      <button
        onClick={() => setOpen((o) => !o)}
        className="flex w-full items-center gap-2 px-4 py-3 text-left"
      >
        <ChevronRight
          size={14}
          className={`shrink-0 text-[var(--color-ink-faint)] transition-transform ${open ? 'rotate-90' : ''}`}
        />
        <Layers size={13} className="shrink-0 text-[var(--color-ink-faint)]" />
        <span className="text-xs font-semibold tracking-wide text-[var(--color-ink-faint)] uppercase">
          Supporting evidence
        </span>
        <span className="text-xs text-[var(--color-ink-faint)]">
          — maintainer ring, typosquats, version timeline, live-window filter
        </span>
      </button>

      {open && (
        <div className="border-t border-[var(--color-border)] px-4 py-4">
          <div className="mb-4 flex gap-1 border-b border-[var(--color-border)]">
            {TABS.map((tab) => (
              <button
                key={tab.id}
                onClick={() => setActive(tab.id)}
                className={`flex items-center gap-1.5 border-b-2 px-3 py-2 text-xs ${
                  active === tab.id
                    ? 'border-[var(--color-accent)] text-[var(--color-ink)]'
                    : 'border-transparent text-[var(--color-ink-faint)] hover:text-[var(--color-ink-dim)]'
                }`}
              >
                <tab.icon size={13} /> {tab.label}
              </button>
            ))}
          </div>

          {active === 'ring' && <RingTab />}
          {active === 'typosquats' && <TyposquatsTab />}
          {active === 'timeline' && <TimelineTab incident={incident} />}
          {active === 'live-window' && <LiveWindowTab incident={incident} />}
        </div>
      )}
    </div>
  );
}

function RingTab() {
  const [data, setData] = useState<MaintainerRingResult | null>(null);
  useEffect(() => {
    fetch('/api/maintainer-ring')
      .then((r) => r.json())
      .then(setData);
  }, []);
  if (!data) return <p className="text-xs text-[var(--color-ink-faint)]">Loading…</p>;
  if (data.error) return <p className="text-xs text-[var(--color-abstain)]">{data.error}</p>;
  return (
    <div>
      <p className="font-data mb-3 text-sm text-[var(--color-ink)]">maintainer: {data.maintainer}</p>
      <ul className="flex flex-col gap-1">
        {(data.paths ?? []).map((p, i) => (
          <li key={i} className="font-data rounded border border-[var(--color-border)] bg-[var(--color-surface-2)] px-3 py-2 text-xs text-[var(--color-ink-dim)]">
            {p.path}
          </li>
        ))}
      </ul>
    </div>
  );
}

function TyposquatsTab() {
  const [data, setData] = useState<TyposquatScanResult | null>(null);
  useEffect(() => {
    fetch('/api/typosquat-scan')
      .then((r) => r.json())
      .then(setData);
  }, []);
  if (!data) return <p className="text-xs text-[var(--color-ink-faint)]">Loading…</p>;
  if (data.error) return <p className="text-xs text-[var(--color-abstain)]">{data.error}</p>;
  return (
    <div>
      <p className="font-data mb-3 text-sm text-[var(--color-ink)]">target: {data.targetPackage}</p>
      <ul className="flex flex-col gap-1">
        {(data.typosquats ?? []).map((t, i) => (
          <li key={i} className="font-data rounded border border-[var(--color-border)] bg-[var(--color-surface-2)] px-3 py-2 text-xs text-[var(--color-ink-dim)]">
            {t.path}
          </li>
        ))}
        {(data.typosquats ?? []).length === 0 && (
          <p className="text-xs text-[var(--color-ink-faint)]">Not reachable in the graph.</p>
        )}
      </ul>
    </div>
  );
}

function TimelineTab({ incident }: { incident: CompromisedVersion }) {
  return (
    <div className="font-data text-xs text-[var(--color-ink-dim)]">
      <p>
        introducing version: <span className="text-[var(--color-ink)]">{incident.packageName}@{incident.version}</span>
      </p>
      <p className="mt-1">published (real registry data): {incident.publishedAt}</p>
      <p className="mt-1">
        everything downstream of this version via <span className="text-[var(--color-accent)]">DEPENDS_ON</span> inherits
        exposure; earlier versions do not.
      </p>
    </div>
  );
}

function LiveWindowTab({ incident }: { incident: CompromisedVersion }) {
  const [entries, setEntries] = useState<EvidenceEntry[]>([]);
  const [window, setWindow] = useState<{ start: string; end: string } | null>(null);
  useEffect(() => {
    fetch(`/api/blast-radius?packageName=${encodeURIComponent(incident.packageName)}`)
      .then((r) => r.json())
      .then((data: { exposedServices?: EvidenceEntry[]; incidentWindow?: { start: string; end: string } }) => {
        setEntries(data.exposedServices ?? []);
        setWindow(data.incidentWindow ?? null);
      });
  }, [incident]);

  if (!window) return <p className="text-xs text-[var(--color-ink-faint)]">Loading…</p>;
  const windowStart = new Date(window.start).getTime();
  const windowEnd = new Date(window.end).getTime();

  return (
    <div>
      <p className="font-data mb-3 text-xs text-[var(--color-ink-dim)]">
        incident window: {window.start} .. {window.end}
      </p>
      <ul className="flex flex-col gap-1">
        {entries.map((entry) => {
          const resolvedTo = entry.rels[0];
          const validFrom = resolvedTo?.properties.valid_from as string | undefined;
          const validTo = resolvedTo?.properties.valid_to as string | undefined;
          const live =
            validFrom !== undefined &&
            validTo !== undefined &&
            new Date(validFrom).getTime() <= windowEnd &&
            new Date(validTo).getTime() >= windowStart;
          return (
            <li
              key={entry.service}
              className="font-data flex items-center justify-between rounded border border-[var(--color-border)] bg-[var(--color-surface-2)] px-3 py-2 text-xs"
            >
              <span className="text-[var(--color-ink)]">{entry.service}</span>
              <span style={{ color: live ? 'var(--color-exposed)' : 'var(--color-ink-faint)' }}>
                {live ? 'resolved while live' : 'not live'}
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
