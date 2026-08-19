'use client';

import { PackageX } from 'lucide-react';
import type { CompromisedVersion } from '@/query/discover';

function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

export function IncidentPicker({
  incidents,
  incidentWindow,
  selected,
  onSelect,
}: {
  incidents: CompromisedVersion[];
  incidentWindow: { start: string; end: string } | null;
  selected: CompromisedVersion | null;
  onSelect: (incident: CompromisedVersion) => void;
}) {
  return (
    <div>
      <h2 className="mb-3 text-xs font-semibold tracking-wide text-[var(--color-ink-faint)] uppercase">Incidents</h2>
      <ul className="flex flex-col gap-2">
        {incidents.length === 0 && (
          <li className="rounded border border-[var(--color-border)] px-3 py-4 text-xs text-[var(--color-ink-faint)]">
            No compromised versions found. Run <code className="font-data">npm run ingest</code>.
          </li>
        )}
        {incidents.map((incident) => {
          const isSelected = selected?.key === incident.key;
          return (
            <li key={incident.key}>
              <button
                onClick={() => onSelect(incident)}
                className={`w-full rounded border px-3 py-3 text-left transition-colors ${
                  isSelected
                    ? 'border-[var(--color-exposed)]/50 bg-[var(--color-exposed-dim)]'
                    : 'border-[var(--color-border)] bg-[var(--color-surface-2)] hover:border-[var(--color-ink-faint)]'
                }`}
              >
                <div className="flex items-center gap-2">
                  <PackageX size={14} className="shrink-0 text-[var(--color-exposed)]" />
                  <span className="font-data text-sm text-[var(--color-ink)]">
                    {incident.packageName}@{incident.version}
                  </span>
                </div>
                <div className="mt-1 text-xs text-[var(--color-ink-dim)]">
                  {incidentWindow ? (
                    <>
                      active {formatDate(incidentWindow.start)} – {formatDate(incidentWindow.end)}
                    </>
                  ) : (
                    'loading incident window…'
                  )}
                </div>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
