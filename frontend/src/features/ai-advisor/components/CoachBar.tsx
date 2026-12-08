import { useMemo, useState } from 'react';
import { Check, ClipboardCopy, Info } from 'lucide-react';
import { buildCoachPrompt } from '../engine/coachPrompt';
import { analyzeEnemy } from '../engine/enemy';
import { analyzeMyBuild } from '../engine/scoring';
import { dataGaps, rankStrategies } from '../engine/strategy';
import { disabledAbilityNames, underlordAbilitySummary } from '../engine/underlords';
import type { AdvisorEngine } from '../engine/useAdvisorEngine';

/** Shows what the advisor can't see and copies an LLM prompt grounded in the engine's results. */
export const CoachBar = ({ engine }: { engine: AdvisorEngine }) => {
  const { ctx, team, savedBuilds } = engine;
  const [question, setQuestion] = useState('');
  const [copied, setCopied] = useState(false);
  const gaps = useMemo(
    () =>
      dataGaps(ctx, {
        inMatch: engine.inMatch,
        usingSavedBuild: engine.source !== 'live',
        hasTeam: team.units.length > 0,
        savedBuilds: savedBuilds.length,
      }),
    [ctx, engine.inMatch, engine.source, team, savedBuilds]
  );

  const copyPrompt = async () => {
    const prompt = buildCoachPrompt({
      ctx,
      units: team.units,
      myBuild: team.units.length ? analyzeMyBuild(team.units, ctx) : null,
      strategies: team.units.length ? rankStrategies(team.units, ctx, savedBuilds, team.owned, team.boardIds) : null,
      enemies: ctx.enemies.map((e) => analyzeEnemy(e, ctx)),
      gaps,
      question,
      underlords: engine.underlords.length
        ? {
            summary: underlordAbilitySummary(engine.underlords),
            disabled: disabledAbilityNames(engine.underlords),
            mine: team.underlordName ?? null,
          }
        : undefined,
    });
    try {
      await navigator.clipboard.writeText(prompt);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div className="adv-coach">
      {gaps.length > 0 && (
        <details className="adv-gaps">
          <summary>
            <Info size={14} /> Limited information ({gaps.length})
          </summary>
          <ul>
            {gaps.map((g) => (
              <li key={g}>{g}</li>
            ))}
          </ul>
        </details>
      )}
      <div className="adv-coach__ask">
        <input
          type="text"
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          placeholder="Optional question for ChatGPT, e.g. Which hero should I replace?"
        />
        <button type="button" className="adv-weights-btn" onClick={copyPrompt} title="Copy a ChatGPT prompt containing the engine's analysis">
          {copied ? <Check size={14} /> : <ClipboardCopy size={14} />} {copied ? 'Copied!' : 'Copy coach prompt'}
        </button>
      </div>
    </div>
  );
};
