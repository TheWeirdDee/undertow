'use client';

import { useCallback, useEffect, useState } from 'react';
import type { CompromisedVersion } from '@/query/discover';
import type { VerifyRemediationResult, EvidenceEntry } from '@/query/actions';
import { IncidentPicker } from './IncidentPicker';
import { VerdictStage } from './VerdictStage';
import { EvidencePanel } from './EvidencePanel';
import { SecondaryTabs } from './SecondaryTabs';

export type Stage = 'idle' | 'loading' | 'ready' | 'remediating' | 'remediated' | 'error';

export function Console() {
  const [incidents, setIncidents] = useState<CompromisedVersion[]>([]);
  const [selected, setSelected] = useState<CompromisedVersion | null>(null);
  const [stage, setStage] = useState<Stage>('idle');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [preExposure, setPreExposure] = useState<EvidenceEntry[]>([]);
  const [result, setResult] = useState<VerifyRemediationResult | null>(null);
  const [selectedEvidence, setSelectedEvidence] = useState<EvidenceEntry | null>(null);

  useEffect(() => {
    fetch('/api/incidents')
      .then((r) => r.json())
      .then((data: { incidents: CompromisedVersion[] }) => {
        setIncidents(data.incidents);
        if (data.incidents.length > 0) setSelected(data.incidents[0]!);
      })
      .catch((err: unknown) => setErrorMessage(String(err)));
  }, []);

  const loadExposure = useCallback((incident: CompromisedVersion) => {
    setStage('loading');
    setResult(null);
    setSelectedEvidence(null);
    fetch(`/api/blast-radius?packageName=${encodeURIComponent(incident.packageName)}`)
      .then((r) => r.json())
      .then((data: { exposedServices?: EvidenceEntry[]; error?: string }) => {
        if (data.error) {
          setErrorMessage(data.error);
          setStage('error');
          return;
        }
        setPreExposure(data.exposedServices ?? []);
        setStage('ready');
      })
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
        <IncidentPicker incidents={incidents} selected={selected} onSelect={setSelected} />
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
