import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import heroData from '../public/underlords_heroes.json';
import { DEFAULT_PRIORITIES } from '../src/features/ai-advisor/utils/advisorCalculator';
import type { ExplorerInMessage, ExplorerProgressMessage, ExplorerStartMessage } from '../src/features/ai-advisor/utils/teamExplorer.worker';

test('the real worker echoes the exact analysis identity for each job, including after a build switch', async () => {
  const previousSelf = Object.getOwnPropertyDescriptor(globalThis, 'self');
  const previousPost = Object.getOwnPropertyDescriptor(globalThis, 'postMessage');
  let receive: (event: { data: ExplorerInMessage }) => void = () => { throw new Error('Worker did not register a handler'); };
  const messages: ExplorerProgressMessage[] = [];
  Object.defineProperty(globalThis, 'self', {
    configurable: true, value: { set onmessage(handler: typeof receive) { receive = handler; } },
  });
  Object.defineProperty(globalThis, 'postMessage', { configurable: true, value: (message: ExplorerProgressMessage) => messages.push(message) });
  try {
    await import('../src/features/ai-advisor/utils/teamExplorer.worker');
    receive({ data: { type: 'data', heroesData: heroData } });
    const start: ExplorerStartMessage = {
      type: 'start', jobId: 1,
      analysis: { matchId: 'match', snapshotId: 'match:1', selectedBuildId: 'knights', gameDataVersion: 'heroes-v1', configVersion: 'pins-v1' },
      team: [4], locked: [0], candidates: [4], poolCounts: [[4, { remaining: 20, total: 30 }]],
      priorities: DEFAULT_PRIORITIES, ownedCopies: [[4, 1]], ownedRanks: [[4, 1]],
      minLevel: 5, rollBudget: 5, isNowMode: true, targetIds: [4], flexibleIds: [], focusScale: 1, temperature: 2,
    };
    receive({ data: start });
    const next = { ...start, jobId: 2, analysis: { ...start.analysis!, snapshotId: 'match:2', selectedBuildId: 'hunters' } };
    receive({ data: next });
    assert.equal(messages.length, 2);
    assert.deepEqual(messages[0]?.analysis, start.analysis);
    assert.deepEqual(messages[1]?.analysis, next.analysis);
    assert.deepEqual(messages.map((message) => [message.jobId, message.done]), [[1, true], [2, true]]);

    // A real search over the same inputs must give the same team, so every screen agrees.
    const search: ExplorerStartMessage = {
      ...start, jobId: 3, team: [4, 81], locked: [], candidates: Object.values(heroData.heroes)
        .filter((h) => h.id < 1000 && h.goldCost > 0).map((h) => h.id),
      targetIds: [], isNowMode: false,
      poolCounts: Object.values(heroData.heroes).map((h) => [h.id, { remaining: 10, total: 30 }]),
    };
    const finalTeam = async (jobId: number) => {
      receive({ data: { ...search, jobId } });
      while (!messages.some((message) => message.jobId === jobId && message.done)) await new Promise((resolve) => setTimeout(resolve, 10));
      return messages.find((message) => message.jobId === jobId && message.done)!.bestTeam;
    };
    assert.deepEqual(await finalTeam(3), await finalTeam(4));
  } finally {
    if (previousSelf) Object.defineProperty(globalThis, 'self', previousSelf);
    else Reflect.deleteProperty(globalThis, 'self');
    if (previousPost) Object.defineProperty(globalThis, 'postMessage', previousPost);
    else Reflect.deleteProperty(globalThis, 'postMessage');
  }
});
