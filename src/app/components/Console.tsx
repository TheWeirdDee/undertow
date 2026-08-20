'use client';

import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import type { CompromisedVersion } from '@/query/discover';
import type { VerifyRemediationResult, EvidenceEntry } from '@/query/actions';
import type { GraphScale } from '@/query/queries';
import { IncidentPicker } from './IncidentPicker';
import { VerdictStage } from './VerdictStage';
import { EvidencePanel } from './EvidencePanel';
import { SecondaryTabs } from './SecondaryTabs';

export type Stage = 'idle' | 'loading' | 'ready' | 'remediating' | 'remediated' | 'error';

export function Console() {
  const searchParams = useSearchParams();
  const requestedPackage = searchParams.get('incident');

  const [incidents, setIncidents] = useState<CompromisedVersion[]>([]);
  const [incidentWindow, setIncidentWindow] = useState<{ start: string; end: string } | null>(null);
  const [selected, setSelected] = useState<CompromisedVersion | null>(null);
  const [stage, setStage] = useState<Stage>('idle');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [preExposure, setPreExposure] = useState<EvidenceEntry[]>([]);
  const [result, setResult] = useState<VerifyRemediationResult | null>(null);
  const [selectedEvidence, setSelectedEvidence] = useState<EvidenceEntry | null>(null);
  const [graphScale, setGraphScale] = useState<GraphScale | null>(null);
  const [msPathsLatencyMs, setMsPathsLatencyMs] = useState<number | null>(null);

  useEffect(() => {
    fetch('/api/incidents')
      .then((r) => r.json())
      .then((data: { incidents: CompromisedVersion[]; incidentWindow?: { start: string; end: string } }) => {
        setIncidents(data.incidents);
        if (data.incidentWindow) setIncidentWindow(data.incidentWindow);
        // A stranger following the landing page's CTA must never land on a
        // blank picker -- pre-select the requested incident (or the first
        // one) so the screen is never ambiguous.
        const match = requestedPackage
          ? data.incidents.find((i) => i.packageName === requestedPackage)
          : undefined;
        if (match) setSelected(match);
        else if (data.incidents.length > 0) setSelected(data.incidents[0]!);
      })
      .catch((err: unknown) => setErrorMessage(String(err)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const loadExposure = useCallback((incident: CompromisedVersion) => {
    setStage('loading');
    setResult(null);
    setSelectedEvidence(null);
    fetch(`/api/blast-radius?packageName=${encodeURIComponent(incident.packageName)}`)
      .then((r) => r.json())
      .then(
        (data: {
          exposedServices?: EvidenceEntry[];
          error?: string;
          graphScale?: GraphScale;
          msPathsLatencyMs?: number;
        }) => {
          if (data.error) {
            setErrorMessage(data.error);
            setStage('error');
            return;
          }
          const exposed = data.exposedServices ?? [];
          setPreExposure(exposed);
          if (data.graphScale) setGraphScale(data.graphScale);
          if (data.msPathsLatencyMs !== undefined) setMsPathsLatencyMs(data.msPathsLatencyMs);
          // Same reasoning: the evidence rail is never empty on load -- the
          // first exposed service's path is pre-selected automatically.
          if (exposed.length > 0) setSelectedEvidence(exposed[0]!);
          setStage('ready');
        }
      )
      .catch((err: unknown) => {
        setErrorMessage(String(err));
        setStage('error');
      });
  }, []);

  useEffect(() => {
    if (selected) loadExposure(selected);
  }, [selected, loadExposure]);

  const remediate = useCallback(() => {
    setStage('remediating');
    fetch('/api/verify-remediation', { method: 'POST' })
      .then((r) => r.json())
      .then((data: VerifyRemediationResult) => {
        if (data.error) {
          setErrorMessage(data.error);
          setStage('error');
          return;
        }
        setResult(data);
        if (data.graphScale) setGraphScale(data.graphScale);
        if (data.msPathsLatencyMs !== undefined) setMsPathsLatencyMs(data.msPathsLatencyMs);
        // Keep the evidence rail populated through the transition -- point
        // it at a still-reachable service if there is one, since that's the
        // claim a viewer will want to check first.
        const firstStillReachable = data.stillReachable?.[0];
        if (firstStillReachable) setSelectedEvidence(firstStillReachable);
        setStage('remediated');
      })
      .catch((err: unknown) => {
        setErrorMessage(String(err));
        setStage('error');
      });
  }, []);

  return (
    <div className="grid h-dvh grid-cols-[260px_1fr_320px] gap-px bg-[var(--color-border)]">
      <aside className="overflow-y-auto bg-[var(--color-surface-1)] p-4">
        <IncidentPicker
          incidents={incidents}
          incidentWindow={incidentWindow}
          selected={selected}
          onSelect={setSelected}
        />
      </aside>

      <main className="overflow-y-auto bg-[var(--color-surface-0)] p-8">
        {errorMessage && (
          <div className="mb-4 rounded border border-[var(--color-abstain)]/40 bg-[var(--color-abstain-dim)] px-4 py-3 text-sm text-[var(--color-abstain)]">
            {errorMessage}
          </div>
        )}
        <VerdictStage
          incident={selected}
          stage={stage}
          preExposure={preExposure}
          result={result}
          onRemediate={remediate}
          onSelectEvidence={setSelectedEvidence}
          graphScale={graphScale}
          msPathsLatencyMs={msPathsLatencyMs}
        />
        {selected && (
          <div className="mt-10">
            <SecondaryTabs incident={selected} />
          </div>
        )}
      </main>

      <aside className="overflow-y-auto bg-[var(--color-surface-1)] p-4">
        <EvidencePanel entry={selectedEvidence} />
      </aside>
    </div>
  );
}
