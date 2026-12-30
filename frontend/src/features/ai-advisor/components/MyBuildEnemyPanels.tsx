import { useMemo } from 'react';
import { analyzeEnemy as analyzeEnemyReport } from '../engine/enemy';
import { analyzeMyBuild } from '../engine/scoring';
import { rankStrategies } from '../engine/strategy';
import type { AdvisorEngine } from '../engine/useAdvisorEngine';
import { Card, Empty, EstimateNote, HeroIcon, NeedsTeam, Reasons, ScorePill, TeamSourcePicker, TraitTags } from './common';

const ProsCons = ({ pros, cons, max = 3 }: { pros: string[]; cons: string[]; max?: number }) => (
  <div className="adv-proscons">
    {pros.slice(0, max).map((p) => (
      <div key={p} className="adv-pro">+ {p}</div>
    ))}
    {cons.slice(0, max).map((c) => (
      <div key={c} className="adv-con">− {c}</div>
    ))}
    {!pros.length && !cons.length && <span className="adv-muted">-</span>}
  </div>
);

export const MyBuildPanel = ({ engine }: { engine: AdvisorEngine }) => {
  const { heroesData, ctx, team, savedBuilds } = engine;
  const result = useMemo(() => (team.units.length ? analyzeMyBuild(team.units, ctx) : null), [team, ctx]);
  const strategies = useMemo(
    () => (team.units.length ? rankStrategies(team.units, ctx, savedBuilds, team.owned, team.boardIds) : null),
    [team, ctx, savedBuilds]
  );

  return (
    <div className="adv-stack">
      <TeamSourcePicker engine={engine} />
      {!result ? (
        <NeedsTeam engine={engine} what="its analysis" />
      ) : (
        <>
          <Card title="Top 3 strategies">
            {strategies?.options.length ? (
              <>
                <ol className="adv-strategies">
                  {strategies.options.map((o, i) => (
                    <li key={o.title} className={i === 0 ? 'is-best' : ''}>
                      <div className="adv-strategies__head">
                        <span className="adv-rank__pos">{i + 1}</span>
                        <strong>{o.title}</strong>
                        <ScorePill value={o.score} />
                        {i === 0 && <span className="adv-best">Best</span>}
                      </div>
                      <div className="adv-muted">{o.why.join(' · ')}</div>
                      <ProsCons pros={o.pros} cons={o.cons} />
                      {o.shortTerm.length > 0 && (
                        <div className="adv-term">
                          <strong>Short term:</strong> {o.shortTerm.join(' ')}
                        </div>
                      )}
                      <div className="adv-term">
                        <strong>Long term:</strong> {o.longTerm}
                      </div>
                    </li>
                  ))}
                </ol>
                {strategies.verdict && <p className="adv-verdict">{strategies.verdict}</p>}
              </>
            ) : (
              <Empty>Not enough information to compare strategies: save builds in the Build Creator or add more heroes.</Empty>
            )}
          </Card>

          <div className="adv-grid2">
            <Card title="Board improvements (after the main action)">
              {result.nextSteps.length ? (
                <ol className="adv-steps">
                  {result.nextSteps.map((s) => (
                    <li key={s}>{s}</li>
                  ))}
                </ol>
              ) : (
                <Empty>No urgent change - keep rolling for upgrades of your best heroes.</Empty>
              )}
            </Card>
            <Card title="Long term - goal">
              {strategies?.options[0] ? (
                <>
                  <p className="adv-desc">{strategies.options[0].longTerm}</p>
                  <p className="adv-note">Full plan and alternatives in the Build Advisor tab.</p>
                </>
              ) : (
                <Empty>No long-term goal found yet.</Empty>
              )}
            </Card>
          </div>

          <div className="adv-grid2">
            <Card title="Active alliances">
              {result.analysis.activeAlliances.length ? (
                <ul className="adv-list">
                  {result.analysis.activeAlliances.map((a) => (
                    <li key={a.keyword}>
                      <strong>{a.name}</strong> {a.count}/{a.thresholds.join('/')} · level {a.level}
                      {a.next && <span className="adv-muted"> · {a.missing} more for the next level</span>}
                    </li>
                  ))}
                </ul>
              ) : (
                <Empty>No alliance active yet.</Empty>
              )}
              {result.analysis.nearAlliances.length > 0 && (
                <>
                  <h4 className="adv-sub">One hero away</h4>
                  <ul className="adv-list">
                    {result.analysis.nearAlliances.map((a) => (
                      <li key={a.keyword}>
                        {a.name} {a.count}/{a.next}
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </Card>
            <Card title="Strengths & weaknesses">
              <Reasons items={result.analysis.strengths} max={5} />
              {result.analysis.weaknesses.length > 0 && <h4 className="adv-sub">Weaknesses</h4>}
              <Reasons items={result.analysis.weaknesses} max={5} />
              {!result.analysis.strengths.length && !result.analysis.weaknesses.length && <Empty>Add more heroes for an analysis.</Empty>}
            </Card>
          </div>

          <Card title="Value of your heroes" aside={<span className="adv-muted">Highest first · stars count as investment</span>}>
            <table className="adv-table">
              <tbody>
                {result.values.map((v) => (
                  <tr key={v.hero.id} className={result.replace.includes(v) ? 'is-weak' : ''}>
                    <td>
                      <HeroIcon unitId={v.hero.id} heroesData={heroesData} rank={v.rank} />
                    </td>
                    <td>
                      <ScorePill value={v.total} />
                    </td>
                    <td>
                      <TraitTags profile={v.hero} />
                      <Reasons items={v.reasons} max={2} />
                    </td>
                    <td className="adv-muted">{result.replace.includes(v) ? 'Replace candidate' : ''}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>

          <Card title="Best heroes to add">
            <table className="adv-table">
              <tbody>
                {result.add.map((a) => (
                  <tr key={a.hero.id}>
                    <td>
                      <HeroIcon unitId={a.hero.id} heroesData={heroesData} />
                      <div className="adv-muted">
                        Tier {a.hero.tier}
                        {a.availability !== null && ` · ${Math.round(a.availability * 100)}% left`}
                        {a.inShop && <span className="adv-good"> · in shop</span>}
                      </div>
                    </td>
                    <td>
                      <ScorePill value={a.total} />
                    </td>
                    <td>
                      <ProsCons pros={a.pros} cons={a.cons} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {result.add.length > 1 && (
              <p className="adv-note">
                Alternatives are ranked below the first pick; prefer a lower pick when it is in your shop or the top pick is out of the pool.
              </p>
            )}
          </Card>
          <EstimateNote />
        </>
      )}
    </div>
  );
};

export const EnemyPanel = ({ engine }: { engine: AdvisorEngine }) => {
  const { heroesData, ctx } = engine;
  const reports = useMemo(() => ctx.enemies.map((e) => analyzeEnemyReport(e, ctx, engine.savedBuilds))
    .sort((a, b) => (b.danger ?? -1) - (a.danger ?? -1)), [ctx, engine.savedBuilds]);

  if (!engine.inMatch) return <Empty>Enemy analysis needs a live match - opponents' boards come from the game.</Empty>;
  if (!reports.length) return <Empty>No opponent boards yet. They appear once the round's boards are known.</Empty>;

  const details = (r: (typeof reports)[number]) => (
    <>
      <p className="adv-note">
        Data: {r.dataStatus}. {r.matchedBuild ?? 'No saved build match confirmed.'}
      </p>
      {r.contested.length > 0 && <p className="adv-note">Contested: {r.contested.map((hero) => `${hero.name} (${hero.copies} copies)`).join(', ')}</p>}
      {r.observedItems.length > 0 && <p className="adv-note">Observed items: {r.observedItems.map((item) => item.name).join(', ')}</p>}
      <div className="adv-grid3">
        <div>
          <h4 className="adv-sub">Core heroes</h4>
          <div className="adv-heroes">
            {r.coreHeroes.map((u) => (
              <HeroIcon key={u.profile.id} unitId={u.profile.id} heroesData={heroesData} rank={u.rank} />
            ))}
          </div>
          <h4 className="adv-sub">Active alliances</h4>
          <div className="adv-muted">
            {r.enemy.analysis.activeAlliances.map((a) => `${a.name} ${a.level}`).join(', ') || 'None'}
          </div>
        </div>
        <div>
          <h4 className="adv-sub">Main threats</h4>
          <Reasons items={r.enemy.analysis.threats.map((t) => t.threat)} max={5} />
          {!r.enemy.analysis.threats.length && <Empty>No major threat detected.</Empty>}
          <h4 className="adv-sub">Weaknesses</h4>
          <Reasons items={r.enemy.analysis.weaknesses} max={4} />
          {!r.enemy.analysis.weaknesses.length && <Empty>No obvious weakness.</Empty>}
        </div>
        <div>
          <h4 className="adv-sub">Counter heroes</h4>
          {r.counters.length ? (
            <ul className="adv-list">
              {r.counters.map((c, i) => (
                <li key={c.hero.id}>
                  <HeroIcon unitId={c.hero.id} heroesData={heroesData} /> <ScorePill value={c.total} />{' '}
                  <span className="adv-muted">{c.match.confidence} confidence</span>
                  {/* Counters often share a reason; say it once. */}
                  {c.match.reasons[0] !== r.counters[i - 1]?.match.reasons[0] && <Reasons items={c.match.reasons} max={1} />}
                </li>
              ))}
            </ul>
          ) : (
            <Empty>No specific counter needed.</Empty>
          )}
          {r.items.length > 0 && (
            <>
              <h4 className="adv-sub">Item adjustments</h4>
              <div className="adv-muted">{r.items.map((i) => i.name).join(', ')}</div>
            </>
          )}
          {r.positioning.length > 0 && (
            <>
              <h4 className="adv-sub">Positioning</h4>
              <Reasons items={r.positioning} />
            </>
          )}
        </div>
      </div>
    </>
  );

  return (
    <div className="adv-stack">
      {reports.map((r, index) => index === 0 ? (
        <Card
          key={r.enemy.name}
          title={
            <>
              {r.enemy.name} <span className="adv-muted">· {r.enemy.health} HP{r.danger !== null && ' · hardest opponent for your board'}</span>
            </>
          }
          aside={<span className="adv-muted">Damage: {r.mainDamage}</span>}
        >
          {details(r)}
        </Card>
      ) : (
        <details key={r.enemy.name} className="adv-card adv-more">
          <summary><strong>{r.enemy.name}</strong> <span className="adv-muted">· {r.enemy.health} HP · Damage: {r.mainDamage}</span></summary>
          {details(r)}
        </details>
      ))}
      <EstimateNote />
    </div>
  );
};

