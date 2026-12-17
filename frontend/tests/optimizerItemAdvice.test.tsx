import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import type { ComponentProps } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import heroData from '../public/underlords_heroes.json';
import itemsData from '../public/items.json';
import abilitiesData from '../public/localization/abilities.json';
import type { Build, PlayerState, PrivatePlayerState, Unit } from '../src/types';
import type { HeroesData } from '../src/utils/heroHelpers';
import type { ItemsData } from '../src/utils/itemHelpers';
import { OptimizerItemAdvice } from '../src/features/ai-advisor/components/OptimizerItemAdvice';
import { buildAbilityFacts, DEFAULT_ITEM_WEIGHTS } from '../src/features/ai-advisor/engine/itemAdvisor';
import { getLegalItems } from '../src/features/ai-advisor/engine/items';
import { buildHeroProfiles } from '../src/features/ai-advisor/engine/profiles';

type Engine = ComponentProps<typeof OptimizerItemAdvice>['engine'];
const data = heroData as HeroesData;
const profiles = buildHeroProfiles(data);
const items = getLegalItems(itemsData as ItemsData);
const item = (name: string) => {
  const found = items.find((entry) => entry.name === name);
  assert(found, name);
  return found;
};
const unit = (id: number, x: number, y = 3): Unit => ({
  unit_id: id, entindex: id, rank: 2, position: { x, y }, gold_value: 2,
});
const build = (name = 'Mages', ids = [13, 52], wanted = ['Scythe of Vyse', 'Refresher Orb']): Build => ({
  id: name, name, createdAt: '', updatedAt: '', items: wanted,
  units: ids.map((id, x) => ({ unit_id: id, rank: 2, position: { x, y: 0 } })),
});
function engine(player: Partial<PlayerState> = {}): Engine {
  return {
    me: { units: [unit(4, 0), unit(13, 1)], item_slots: [], level: 7, ...player } as PlayerState,
    heroesData: data, allItems: items, liveItemChoices: [], abilityFacts: buildAbilityFacts(profiles.values(), abilitiesData.set_balance),
    itemWeights: DEFAULT_ITEM_WEIGHTS,
    liveCtx: { profiles, allProfiles: [...profiles.values()], items, enemies: [], privatePlayer: null },
  };
}
const render = (source: Engine, selected: Build | null = null, warnings: string[] = []) =>
  renderToStaticMarkup(<OptimizerItemAdvice engine={source} build={selected} blockingWarnings={warnings} />);

test('shows a live choice and a non-conflicting post-pick equipment assignment', () => {
  const source = engine({
    item_slots: [
      { item_id: item('Chainmail').id, slot_index: 0, assigned_unit_entindex: 4 },
      { item_id: item('Void Stone').id, slot_index: 1, assigned_unit_entindex: 13 },
    ],
  });
  source.liveItemChoices = [item('Heart of Tarrasque')];
  const html = render(source);
  assert.match(html, /adv-optimizer-items__pick/);
  assert.match(html, /Equip after choosing Heart of Tarrasque/);
  const placement = html.slice(html.indexOf('<h4>Equip after choosing'));
  assert.match(placement, /Heart of Tarrasque/);
  assert.match(placement, /Keep unequipped/);
  assert.equal((placement.match(/class="adv-hero /g) ?? []).length, 2);
  assert.doesNotMatch(html, /Equip owned items now/);
});

test('separates live board holders from future build heroes and follows build changes', () => {
  const source = engine({ units: [unit(4, 0), unit(13, 1, -1)] });
  source.liveItemChoices = [item('Claymore')];
  const html = render(source, build());
  const current = html.slice(0, html.indexOf('<details open'));
  const future = html.slice(html.indexOf('<details open'));
  assert.match(current, /Tusk/);
  assert.doesNotMatch(current, /Crystal Maiden/);
  assert.match(future, /Future plan, not live offers/);
  assert.match(future, /Crystal Maiden|Lich/);
  const changed = render(source, build('Knights', [24], ['Mask of Madness']));
  const changedFuture = changed.slice(changed.indexOf('<details open'));
  assert.match(changedFuture, /Knights/);
  assert.match(changedFuture, /Luna/);
  assert.doesNotMatch(changedFuture, /Refresher Orb|Crystal Maiden|Lich/);
});

test('pauses stale live advice without hiding the explicitly labelled build guide', () => {
  const source = engine();
  source.liveItemChoices = [item('Claymore')];
  const html = render(source, build(), ['Snapshot is stale.']);
  assert.match(html, /Live item advice paused: Snapshot is stale/);
  assert.doesNotMatch(html, /adv-optimizer-items__pick|Equip after choosing|Equip owned items now/);
  assert.match(html, /Build guide targets/);
  assert.match(html, /Future plan, not live offers/);
});

test('does not make live recommendations with unknown owned or offered items', () => {
  const source = engine({
    item_slots: [{ item_id: 999999, slot_index: 0, assigned_unit_entindex: null }],
  });
  source.liveItemChoices = [item('Claymore')];
  assert.match(render(source), /Unknown owned or offered items/);
  source.me = { ...source.me!, item_slots: [] };
  source.liveCtx.privatePlayer = {
    oldest_unclaimed_reward: { choices: [{ item_id: 999999 }] },
  } as PrivatePlayerState;
  assert.match(render(source), /Unknown owned or offered items/);
  assert.doesNotMatch(render(source), /adv-optimizer-items__pick/);
});

test('keeps board items out of hero assignment and does not invent an offer', () => {
  const source = engine();
  source.liveItemChoices = [item('Barricade')];
  const html = render(source, build('Hunters', [5], ['Barricade']));
  assert.match(html, /Board items only/);
  assert.match(html, /Place on board/);
  assert.doesNotMatch(html, /adv-optimizer-items__pick|Equip after choosing Barricade/);
  source.liveItemChoices = [];
  assert.match(render(source, build()), /No live item offer right now/);
  source.me = { ...source.me!, units: [] };
  assert.match(render(source, build()), /Deploy heroes for live item recommendations/);
});

test('does not silently treat an invalid or unknown deployed hero as an empty slot', () => {
  const source = engine({ units: [unit(4, 0), unit(13, 99)] });
  source.liveItemChoices = [item('Claymore')];
  assert.match(render(source), /Board hero positions or identities are incomplete/);
  assert.doesNotMatch(render(source), /adv-optimizer-items__pick/);
  source.me = { ...source.me!, units: [unit(4, 0), unit(777, 1)] };
  assert.match(render(source), /Board hero positions or identities are incomplete/);
});
