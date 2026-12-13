import { useCallback, useRef, useState } from 'react';
import { appendDecision, decodeJournal, JOURNAL_KEY, JOURNAL_LIMIT, journalSummary, observedChanges, replayDecision, type DecisionRecord } from '../engine/matchAnalytics';
import type { AdvisorEngine } from '../engine/useAdvisorEngine';

export function useDecisionJournal() {
  const [initial] = useState(() => {
    try { return { records: decodeJournal(localStorage.getItem(JOURNAL_KEY)), error: null }; }
    catch (error) {
      console.error('Could not load advisor journal:', error);
      return { records: [] as DecisionRecord[], error: error instanceof Error ? error.message : 'Journal could not be loaded.' };
    }
  });
  const [records, setRecords] = useState(initial.records);
  const recordsRef = useRef(records);
  const [enabled, setEnabled] = useState(false);
  const [error, setError] = useState<string | null>(initial.error);
  const record = useCallback((entry: DecisionRecord) => {
    if (!enabled || error) return;
    const next = appendDecision(recordsRef.current, entry);
    if (next === recordsRef.current) return;
    try {
      decodeJournal(JSON.stringify({ version: 1, records: [entry] }));
      localStorage.setItem(JOURNAL_KEY, JSON.stringify({ version: 1, records: next }));
      recordsRef.current = next;
      setRecords(next);
    } catch (failure) {
      console.error('Could not persist advisor decision:', failure);
      setEnabled(false);
      setError(failure instanceof Error ? failure.message : 'Journal storage failed. Recording stopped.');
    }
  }, [enabled, error]);
  const clear = () => {
    try {
      localStorage.removeItem(JOURNAL_KEY);
      recordsRef.current = []; setRecords([]); setError(null);
    } catch (failure) {
      console.error('Could not clear advisor journal:', failure);
      setError(failure instanceof Error ? failure.message : 'Journal could not be cleared.');
    }
  };
  return { records, enabled, setEnabled, error, record, clear };
}

export function AdvisorAnalytics({ engine, journal }: { engine: AdvisorEngine; journal: ReturnType<typeof useDecisionJournal> }) {
  const [selectedId, setSelectedId] = useState('');
  const [result, setResult] = useState<{ id: string; version: string; status: string; title: string } | null>(null);
  const [regression, setRegression] = useState<string | null>(null);
  const selected = journal.records.find((entry) => entry.id === selectedId) ?? journal.records.at(-1);
  const previous = selected ? journal.records[journal.records.indexOf(selected) - 1] : undefined;
  const summary = journalSummary(journal.records);
  const replay = () => {
    if (!selected || !engine.heroesData) return;
    try {
      const replayed = replayDecision(selected, engine.liveCtx, engine.heroesData, engine.allItems, engine.abilityFacts);
      setResult({ id: selected.id, version: engine.live.metadata.gameDataVersion, status: replayed.status, title: replayed.plan?.main.title ?? 'Engine or game data changed; not comparable.' });
    } catch (failure) {
      console.error('Advisor replay failed:', failure);
      setResult({ id: selected.id, version: engine.live.metadata.gameDataVersion, status: 'error', title: failure instanceof Error ? failure.message : 'Replay failed.' });
    }
  };
  return <section className="adv-card">
    <h2>Decision history &amp; replay</h2>
    <label><input type="checkbox" checked={journal.enabled} disabled={!!journal.error} onChange={(event) => journal.setEnabled(event.target.checked)} />
      Record locally while Team Optimizer is open</label>
    <p className="adv-note">Opt-in each visit. Last {JOURNAL_LIMIT} meaningful snapshots only, in this browser; no analytics upload. Account IDs and player names are removed. Turning recording off keeps existing history.</p>
    {journal.error && <p role="alert" className="adv-con">{journal.error}</p>}
    <button type="button" className="adv-weights-btn" onClick={() => { journal.clear(); setResult(null); setRegression(null); }}>Clear local history</button>
    <p>{journal.records.length} snapshots · {summary.inconsistentInputs} identical-input groups with different recommendations.</p>
    <p className="adv-note">Weights are not calibrated. {summary.outcomes.length} observed finishes; finish associations are not proof that an action was correct. Missing finishes and unobserved player actions remain unknown.</p>
    {summary.outcomes.map((outcome) => <p className="adv-muted" key={outcome.matchId}>Observed finish #{outcome.place}: recommended action types {outcome.actions.join(', ')}.</p>)}
    <label className="adv-source">Snapshot:
      <select value={selected?.id ?? ''} onChange={(event) => { setSelectedId(event.target.value); setResult(null); }}>
        {!selected && <option value="">No recorded data</option>}
        {[...journal.records].reverse().map((entry) => <option key={entry.id} value={entry.id}>
          R{entry.round.round_number} · {entry.round.round_phase} · {entry.main.title} · {new Date(entry.recordedAt).toLocaleTimeString()}
        </option>)}
      </select>
    </label>
    {selected && <>
      <p className="adv-muted">Recorded: {selected.main.title} · {selected.build?.name ?? 'Automatic / current board'}</p>
      <p className="adv-note">Opponents observed: {selected.players.filter((player) => player.player_slot !== selected.privatePlayer.player_slot && player.health > 0).length}. Replay uses the original freshness decision, stored build, pins, weights and owned-team inputs, not today’s clock or board.</p>
      <button type="button" className="adv-weights-btn" disabled={!engine.heroesData} onClick={replay}>Replay selected snapshot</button>
      {result?.id === selected.id && result.version === engine.live.metadata.gameDataVersion &&
        <p role={result.status === 'error' ? 'alert' : 'status'}>{result.status}: {result.title}</p>}
      {previous && <p className="adv-muted">Observed since previous snapshot: {observedChanges(previous, selected).join(' · ') || 'No tracked economy or hero change'}.</p>}
    </>}
    <button type="button" className="adv-weights-btn" disabled={!engine.heroesData || !journal.records.length} onClick={() => {
      try {
        const counts = { same: 0, changed: 0, 'not-comparable': 0 };
        for (const entry of journal.records) counts[replayDecision(entry, engine.liveCtx, engine.heroesData!, engine.allItems, engine.abilityFacts).status]++;
        setRegression(`Same: ${counts.same} · Changed: ${counts.changed} · Not comparable: ${counts['not-comparable']}`);
      } catch (failure) {
        console.error('Advisor regression replay failed:', failure);
        setRegression(`Replay failed: ${failure instanceof Error ? failure.message : 'Unknown error'}`);
      }
    }}>Replay history for regressions</button>
    {regression && <p role="status">{regression}</p>}
  </section>;
}
