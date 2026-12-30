import type { PlayerState, PrivatePlayerState, RoundInfo } from '@/types';
import { getHeroNameById, type HeroesData } from '@/utils/heroHelpers';
import type { DecisionPlan } from '../engine/decisionEngine';
import './DecisionHero.css';
import { ownedCopies } from '../engine/buildPlanning';
import { HeroIcon } from './common';

/** The one thing to do now, readable at a glance, with the shop it refers to. */
export function DecisionHero({ plan, player, privatePlayer, round, heroesData, buildIds }: {
  plan: DecisionPlan;
  player: PlayerState | undefined;
  privatePlayer: PrivatePlayerState | null;
  round: RoundInfo;
  heroesData: HeroesData | null;
  buildIds: Set<number>;
}) {
  const { main } = plan;
  const paused = plan.metadata.blockingWarnings.length > 0;
  const inCombat = round.round_phase === 'combat';
  const tone = paused ? 'wait' : main.type.toLowerCase();
  const subjects = main.type === 'ROLL' ? (main.targetIds ?? []).slice(0, 3) : main.unitId !== undefined ? [main.unitId] : [];
  const title = paused ? 'Advice paused' : main.title;
  const copies = ownedCopies(player);
  const streak = (player?.win_streak ?? 0) > 1 ? `${player!.win_streak} wins` : (player?.lose_streak ?? 0) > 1 ? `${player!.lose_streak} losses` : '–';
  const shop = !paused ? privatePlayer?.shop_units?.slice(0, 5) : undefined;
  const buyId = main.type === 'BUY' ? main.unitId : undefined;
  let buyMarked = false;

  return (
    <section className={`adv-decision adv-decision--${tone}`} aria-label="Recommended action">
      <div className="adv-decision__main">
        {!paused && (subjects.length > 0 || main.targetLevel) && (
          <div className="adv-decision__visual" aria-hidden="true">
            {subjects.length > 0
              ? subjects.map((id) => <HeroIcon key={id} unitId={id} heroesData={heroesData} label={false} />)
              : <span className="adv-decision__level">Lv{main.targetLevel}</span>}
          </div>
        )}
        <div className="adv-decision__text" aria-live="polite" aria-atomic="true">
          <p className="adv-decision__eyebrow">{inCombat && !paused ? 'For next preparation' : 'Recommended action'}</p>
          {/* Keyed so the highlight animation replays whenever the advice changes. */}
          <h2 className="adv-decision__title" key={title}>{title}</h2>
          <p className="adv-decision__reason">{paused ? plan.metadata.blockingWarnings[0] : main.reasons.at(-1)}</p>
          {!paused && <ul className="adv-decision__chips">
            <li>Cost <strong>{main.goldCost ?? '?'}g</strong></li>
            {main.goldReleased !== undefined && <li>Sale <strong>+{main.goldReleased}g</strong></li>}
            {main.reserveGold !== undefined && <li>Stay above <strong>{main.reserveGold}g</strong></li>}
            <li className={`adv-decision__risk--${main.risk}`} hidden={main.risk !== 'high'}><strong>Low health: act now</strong></li>
          </ul>}
          {!paused && privatePlayer?.oldest_unclaimed_reward?.choices?.some((choice) => choice.available !== false) &&
            <p className="adv-decision__items"><a href="#advisor-items">Item offer waiting: see which to take ↓</a></p>}
          <p className="adv-decision__next">{paused ? main.next : `Then: ${main.next}`}</p>
        </div>
        {player && (
          <dl className="adv-decision__stats">
            <div><dt>Health</dt><dd className={player.health <= 30 ? 'is-danger' : ''}>{player.health}</dd></div>
            <div><dt>Gold</dt><dd className="is-gold">{player.gold}</dd></div>
            <div><dt>Level</dt><dd>{player.level}{player.level < 10 && <small> {player.xp}/{player.next_level_xp} XP</small>}</dd></div>
            <div><dt>Streak</dt><dd>{streak}</dd></div>
            <div><dt>Round</dt><dd>{round.round_number}<small> {round.round_phase}</small></dd></div>
          </dl>
        )}
      </div>
      {shop && shop.length > 0 && (
        <ol className="adv-shop" aria-label="Current shop">
          {shop.map((offer, index) => {
            const empty = offer.unit_id === -1;
            const owned = copies.get(offer.unit_id) ?? 0;
            const buy = !empty && !buyMarked && offer.unit_id === buyId;
            if (buy) buyMarked = true;
            const tag = empty ? null : buy ? 'BUY' : offer.will_combine_three_stars ? 'MAKES 3★' : offer.will_combine_two_stars ? 'MAKES 2★'
              : buildIds.has(offer.unit_id) ? 'IN BUILD' : null;
            const unaffordable = !empty && player && offer.gold_cost !== undefined && offer.gold_cost > player.gold;
            return (
              <li key={index} className={`adv-shop__slot ${buy ? 'adv-shop__slot--buy' : ''} ${empty ? 'adv-shop__slot--empty' : ''} ${unaffordable ? 'adv-shop__slot--unaffordable' : ''}`}>
                {empty ? <span className="adv-shop__name">Sold</span> : <>
                  <HeroIcon unitId={offer.unit_id} heroesData={heroesData} label={false} />
                  <span className="adv-shop__name">{getHeroNameById(offer.unit_id, heroesData)}</span>
                  <span className="adv-shop__meta">{[offer.gold_cost !== undefined && `${offer.gold_cost}g`, owned > 0 && `have ${owned}`].filter(Boolean).join(' · ')}</span>
                  {tag && <span className={`adv-shop__tag ${buy ? 'adv-shop__tag--buy' : ''}`}>{tag}</span>}
                </>}
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}
