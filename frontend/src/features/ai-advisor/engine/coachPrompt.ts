/**
 * Builds a prompt for an external LLM (e.g. ChatGPT). The Strategy Engine output is the source of
 * truth; the LLM is only asked to reason about it and explain it.
 */
import { allianceName } from './alliances';
import type { EnemyReport } from './enemy';
import type { GameContext, MyBuildAnalysis } from './scoring';
import type { StrategyRanking } from './strategy';
import type { TeamUnit } from './team';

export const COACH_RULES = `You are an expert Dota Underlords competitive strategy coach.

Rules:
- Always prioritize the current game state and actual game mechanics over generic recommendations.
- Never provide generic advice when player-specific data is available.
- For every recommendation: explain WHY, show advantages and disadvantages, provide alternative options, consider current heroes, alliances, items and enemy compositions, and distinguish short-term improvements from long-term strategy.
- Never invent game mechanics or hero abilities. Only use heroes, alliances and items listed in the data below.
- Clearly say when information is insufficient (see "Data gaps").
- When multiple strategies are possible, rank the top 3 options and explain which one is best and why.
- The Strategy Engine data below is the source of truth. Use it for reasoning and explanation; do not override its facts. Scores are estimated strategic rankings, not win probabilities.`;

const stars = (n: number) => '★'.repeat(Math.max(1, n));

export const buildCoachPrompt = (input: {
  ctx: GameContext;
  units: TeamUnit[];
  myBuild: MyBuildAnalysis | null;
  strategies: StrategyRanking | null;
  enemies: EnemyReport[];
  gaps: string[];
  question?: string;
  underlords?: { summary: string; disabled: string[]; mine: string | null };
}): string => {
  const { ctx, units, myBuild, strategies, enemies, gaps } = input;
  const name = (id: number) => ctx.profiles.get(id)?.name ?? `#${id}`;
  const lines: string[] = [COACH_RULES, '', '## Game state (from the Strategy Engine)'];

  if (ctx.analysis) {
    lines.push(`Snapshot: ${ctx.analysis.snapshotId}; selected build: ${ctx.analysis.selectedBuildId ?? 'none'}; data: ${ctx.analysis.gameDataVersion}; config: ${ctx.analysis.configVersion}.`);
    lines.push(...ctx.analysis.warnings.map((warning) => `Data warning: ${warning}`));
    if (ctx.analysis.blockingWarnings.length) lines.push('Live data is unreliable. Do not recommend spending gold until a fresh valid update arrives.');
  }
  lines.push(`Level: ${ctx.level || 'unknown'}`);
  if (input.underlords) {
    lines.push(`My underlord: ${input.underlords.mine ?? 'unknown'}`);
    lines.push('Underlord abilities enabled in this game version:', input.underlords.summary);
    if (input.underlords.disabled.length) lines.push(`Disabled in this version (do not recommend): ${input.underlords.disabled.join(', ')}`);
  }
  lines.push(`My board: ${units.map((u) => `${name(u.unitId)} ${stars(u.rank)}`).join(', ') || 'empty'}`);
  lines.push(`My items: ${ctx.ownedItems.map((i) => i.name).join(', ') || 'none'}`);

  if (myBuild) {
    const a = myBuild.analysis;
    lines.push(`Active alliances: ${a.activeAlliances.map((x) => `${x.name} ${x.count}/${x.thresholds.join('/')} (level ${x.level})`).join(', ') || 'none'}`);
    lines.push(`One hero away: ${a.nearAlliances.map((x) => `${x.name} ${x.count}/${x.next}`).join(', ') || 'none'}`);
    lines.push(`Strengths: ${a.strengths.join('; ') || 'none detected'}`);
    lines.push(`Weaknesses: ${a.weaknesses.join('; ') || 'none detected'}`);
    lines.push('', '### Hero values (0-100)');
    for (const v of myBuild.values) lines.push(`- ${v.hero.name} ${stars(v.rank)}: ${v.total}${myBuild.replace.includes(v) ? ' (replace candidate)' : ''}`);
    lines.push('', '### Best heroes to add (0-100)');
    for (const s of myBuild.add.slice(0, 6)) {
      lines.push(`- ${s.hero.name} (tier ${s.hero.tier}): ${s.total}. Pros: ${s.pros.join('; ') || '-'}. Cons: ${s.cons.join('; ') || '-'}`);
    }
    if (myBuild.nextSteps.length) lines.push('', '### Engine short-term steps', ...myBuild.nextSteps.map((s) => `- ${s}`));
  }

  if (strategies?.options.length) {
    lines.push('', '### Top strategies (engine ranking)');
    strategies.options.forEach((o, i) => {
      lines.push(`${i + 1}. ${o.title} - score ${o.score}`);
      lines.push(`   Why: ${o.why.join('; ')}`);
      lines.push(`   Pros: ${o.pros.join('; ') || '-'}`);
      lines.push(`   Cons: ${o.cons.join('; ') || '-'}`);
      lines.push(`   Short term: ${o.shortTerm.join(' ') || '-'}`);
      lines.push(`   Long term: ${o.longTerm}`);
    });
    if (strategies.verdict) lines.push(`Engine verdict: ${strategies.verdict}`);
  }

  if (enemies.length) {
    lines.push('', '### Opponents');
    for (const e of enemies) {
      const a = e.enemy.analysis;
      lines.push(
        `- ${e.enemy.name} (${e.enemy.health} HP): ${a.units.map((u) => `${u.profile.name} ${stars(u.rank)}`).join(', ')}. ` +
          `Alliances: ${a.activeAlliances.map((x) => `${allianceName(x.keyword)} ${x.level}`).join(', ') || 'none'}. ` +
          `Damage: ${e.mainDamage}. Threats: ${a.threats.map((t) => t.threat).join('; ') || 'none'}. ` +
          `Engine counters: ${e.counters.map((c) => `${c.hero.name} (${c.match.confidence})`).join(', ') || 'none'}.`
      );
    }
  }

  lines.push('', '### Data gaps', ...(gaps.length ? gaps.map((g) => `- ${g}`) : ['- none']));
  lines.push(
    '',
    '## Task',
    input.question?.trim() ||
      'Based only on the data above: rank my top 3 strategies and say which is best and why, give my short-term actions for this round and my long-term plan, list advantages and disadvantages and alternatives, and say what information is missing.'
  );
  return lines.join('\n');
};
