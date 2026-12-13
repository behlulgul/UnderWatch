import { sameAnalysis, type AnalysisMetadata, type AnalysisResult } from '../engine/advisorContext';
import type { EconomyAdvice } from './economyAdvice';

export function guardEconomyAdvice(
  advice: AnalysisResult<EconomyAdvice | null>, current: AnalysisMetadata,
): EconomyAdvice | null {
  const problems = [...current.blockingWarnings];
  if (!sameAnalysis(advice.metadata, current)) problems.unshift('Analysis belongs to an older snapshot or build.');
  if (problems.length) return {
    action: 'wait', headline: 'WAIT FOR FRESH DATA',
    reasons: [problems[0]!],
    limitations: problems.slice(1),
  };
  return advice.value;
}

export function economyConflict(current: EconomyAdvice | null, build: EconomyAdvice | null): string | null {
  if (!current || !build || current.action === build.action || current.action === 'wait' || build.action === 'wait') return null;
  return `Different goals: your current board suggests ${current.action.toUpperCase()}, while the build plan suggests ${build.action.toUpperCase()}. These are alternatives, not two consecutive instructions.`;
}
