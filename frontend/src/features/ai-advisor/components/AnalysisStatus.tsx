import type { AdvisorEngine } from '../engine/useAdvisorEngine';

export function AnalysisStatus({ engine }: { engine: AdvisorEngine }) {
  const { metadata } = engine.live;
  const firstWarning = metadata.blockingWarnings[0];
  return (
    <div className="adv-analysis-status">
      <p className="adv-note" role={firstWarning ? 'alert' : 'status'}>
        {firstWarning ? `Advice paused: ${firstWarning}` : 'Live snapshot ready · heuristic advice, not a guaranteed outcome.'}
      </p>
      <details className="ai-advisor-page__advice-details">
        <summary>Analysis data</summary>
        <p className="adv-muted">
          Snapshot: {metadata.snapshotId} · Data: {metadata.gameDataVersion} · Config: {metadata.configVersion}
        </p>
        <p className="adv-muted">
          Board/shop age: {metadata.capturedAt === null ? 'unknown' : `${Math.max(0, Math.floor((metadata.generatedAt - metadata.capturedAt) / 1000))}s`}
          {' · '}Selected build: {engine.live.selectedBuild?.name ?? 'None'}
          {' · '}Other-panel team source: {engine.source === 'live' ? 'Live board' : 'Saved build (hypothetical team)'}
        </p>
        <p className="adv-muted">
          Engine: {metadata.engineVersion} · Confidence: {metadata.confidence} (not a win probability).
          {' '}Source times use the backend machine&apos;s local timezone when no offset is supplied.
        </p>
        <p className="adv-muted">
          Public sequences: {Object.entries(metadata.sequences.players).map(([slot, sequence]) => `${slot}:${sequence ?? '?'}`).join(', ') || '?'}
          {' · '}Private sequence: {metadata.sequences.privatePlayer ?? '?'}
        </p>
        <p className="adv-muted">{engine.live.gameMode} · {engine.live.gameVersion}</p>
        <ul className="ai-advisor-page__economy-reasons">
          {metadata.warnings.map((warning) => <li key={warning}>{warning}</li>)}
        </ul>
      </details>
    </div>
  );
}
