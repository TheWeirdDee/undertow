'use client';

import { ShieldAlert, ShieldCheck, FileWarning, Loader2 } from 'lucide-react';
import type { CompromisedVersion } from '@/query/discover';
import type { VerifyRemediationResult, EvidenceEntry } from '@/query/actions';
import type { Stage } from './Console';

function ServiceRow({
  entry,
  tone,
  onSelect,
}: {
  entry: EvidenceEntry;
  tone: 'exposed' | 'cleared' | 'still-reachable';
  onSelect: (entry: EvidenceEntry) => void;
}) {
  const colorVar =
    tone === 'cleared' ? 'var(--color-cleared)' : tone === 'still-reachable' ? 'var(--color-exposed)' : 'var(--color-ink)';
  return (
    <button
      onClick={() => onSelect(entry)}
      className="flex w-full items-center justify-between rounded border border-[var(--color-border)] bg-[var(--color-surface-2)] px-3 py-2 text-left hover:border-[var(--color-ink-faint)]"
    >
      <span className="font-data text-sm" style={{ color: colorVar }}>
        {entry.service}
      </span>
      <span className="text-xs text-[var(--color-ink-faint)]">view evidence →</span>
    </button>
  );
}

export function VerdictStage({
  incident,
  stage,
  preExposure,
  result,
  onRemediate,
  onSelectEvidence,
}: {
  incident: CompromisedVersion | null;
  stage: Stage;
  preExposure: EvidenceEntry[];
  result: VerifyRemediationResult | null;
  onRemediate: () => void;
  onSelectEvidence: (entry: EvidenceEntry) => void;
}) {
  if (!incident) {
    return <p className="text-sm text-[var(--color-ink-faint)]">Select an incident to begin.</p>;
  }

  if (stage === 'loading') {
    return (
      <div className="flex items-center gap-2 text-sm text-[var(--color-ink-dim)]">
        <Loader2 size={16} className="animate-spin" /> Computing exposure…
      </div>
    );
  }

  const isRemediated = stage === 'remediated' && result;

  return (
    <div>
      <header className="mb-6">
        <div className="text-xs font-semibold tracking-wide text-[var(--color-ink-faint)] uppercase">
          Selected incident
        </div>
        <h1 className="font-data mt-1 text-2xl text-[var(--color-ink)]">
          {incident.packageName}@{incident.version}
        </h1>
      </header>

      {isRemediated ? (
        <>
          <div className="mb-6 flex flex-wrap items-center gap-3 rounded border border-[var(--color-border)] bg-[var(--color-surface-1)] px-5 py-4 text-lg">
            <span className="flex items-center gap-2 text-[var(--color-cleared)]">
              <ShieldCheck size={20} /> npm uninstall: clean
            </span>
            <span className="text-[var(--color-ink-faint)]">·</span>
            <span className="flex items-center gap-2 text-[var(--color-exposed)]">
              <FileWarning size={20} /> Undertow: {result!.stillReachable?.length ?? 0} service
              {result!.stillReachable?.length === 1 ? '' : 's'} still reachable
            </span>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <section className="rounded border border-[var(--color-cleared)]/30 bg-[var(--color-cleared-dim)] p-4">
              <div className="mb-3 flex items-center gap-2 text-sm font-semibold text-[var(--color-cleared)]">
                <ShieldCheck size={16} /> Declared dependencies — CLEAR
              </div>
              <p className="mb-3 text-xs text-[var(--color-ink-dim)]">
                Remediation resolved {result!.cleared?.length ?? 0} exposure
                {result!.cleared?.length === 1 ? '' : 's'}.
              </p>
              <div className="flex flex-col gap-2">
                {(result!.cleared ?? []).map((name) => (
                  <div
                    key={name}
                    className="font-data rounded border border-[var(--color-cleared)]/20 bg-[var(--color-surface-2)] px-3 py-2 text-sm text-[var(--color-cleared)]"
                  >
                    {name}
                  </div>
                ))}
              </div>
            </section>

            <section className="rounded border border-[var(--color-exposed)]/30 bg-[var(--color-exposed-dim)] p-4">
              <div className="mb-3 flex items-center gap-2 text-sm font-semibold text-[var(--color-exposed)]">
                <FileWarning size={16} /> Persistence — STILL REACHABLE
              </div>
              <p className="mb-3 text-xs text-[var(--color-ink-dim)]">
                Survived remediation via a foothold `npm uninstall` never touched.
              </p>
              <div className="flex flex-col gap-2">
                {(result!.stillReachable ?? []).map((entry) => (
                  <ServiceRow key={entry.service} entry={entry} tone="still-reachable" onSelect={onSelectEvidence} />
                ))}
                {(result!.stillReachable ?? []).length === 0 && (
                  <p className="text-xs text-[var(--color-ink-faint)]">Not reachable in the graph.</p>
                )}
              </div>
            </section>
          </div>

          <p className="mt-4 text-xs text-[var(--color-ink-faint)]">
            persistenceUnchangedByRemediation: {String(result!.persistenceUnchangedByRemediation)}
          </p>
        </>
      ) : (
        <>
          <div className="mb-4 flex items-center gap-2 text-sm font-semibold text-[var(--color-exposed)]">
            <ShieldAlert size={16} /> EXPOSED — {preExposure.length} service{preExposure.length === 1 ? '' : 's'}{' '}
            reachable
          </div>
          <div className="mb-6 flex flex-col gap-2">
            {preExposure.map((entry) => (
              <ServiceRow key={entry.service} entry={entry} tone="exposed" onSelect={onSelectEvidence} />
            ))}
            {preExposure.length === 0 && (
              <p className="text-xs text-[var(--color-ink-faint)]">Not reachable in the graph.</p>
            )}
          </div>
          <button
            onClick={onRemediate}
            disabled={stage === 'remediating' || preExposure.length === 0}
            className="flex items-center gap-2 rounded bg-[var(--color-accent)] px-4 py-2 text-sm font-semibold text-[var(--color-surface-0)] disabled:opacity-50"
          >
            {stage === 'remediating' && <Loader2 size={14} className="animate-spin" />}
            Run remediation — remove compromised dependency
          </button>
        </>
      )}
    </div>
  );
}
