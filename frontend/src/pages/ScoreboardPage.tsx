import { useCallback, useState } from 'react';
import { MainContentTemplate } from '@/components/layout';
import { ScoreboardTable } from '@/features/scoreboard/components/ScoreboardTable/ScoreboardTable';
import { NoMatchState } from '@/components/shared';
import { useAppSelector } from '@/hooks/redux';

export const ScoreboardPage = () => {
  const currentMatch = useAppSelector((state) => state.match.currentMatch);
  const players = useAppSelector((state) => state.match.players);
  
  // Local state for unit selection
  const [selectedUnitIds, setSelectedUnitIds] = useState<Set<number>>(new Set());
  
  // Local state for synergy selection
  const [selectedSynergyKeyword, setSelectedSynergyKeyword] = useState<number | null>(null);
  
  // Handler for unit clicks
  const handleUnitClick = useCallback((unitId: number) => {
    // Clear synergy selection when clicking a unit
    setSelectedSynergyKeyword(null);
    setSelectedUnitIds(prev => {
      const next = new Set(prev);
      if (next.has(unitId)) {
        next.delete(unitId);
      } else {
        next.add(unitId);
      }
      return next;
    });
  }, []);
  
  // Handler for synergy clicks
  const handleSynergyClick = useCallback((keyword: number | null) => {
    // Clear unit selection when clicking a synergy
    setSelectedUnitIds(new Set());
    // Toggle synergy selection: if same keyword clicked, deselect; otherwise select
    setSelectedSynergyKeyword(prev => prev === keyword ? null : keyword);
  }, []);

  return (
    <>
      <MainContentTemplate centered>
        <div style={{ padding: '20px', overflow: 'auto', minWidth: 0 }}>
          <h1 style={{ marginBottom: '20px', fontSize: '24px', fontWeight: 600 }}>Scoreboard</h1>
          {!currentMatch ? (
            <NoMatchState />
          ) : (
            <ScoreboardTable 
              players={players || []} 
              widgetId="scoreboard-isolated"
              selectedUnitIds={selectedUnitIds}
              onUnitClick={handleUnitClick}
              selectedSynergyKeyword={selectedSynergyKeyword}
              onSynergyClick={handleSynergyClick}
            />
          )}
        </div>
      </MainContentTemplate>
    </>
  );
};


