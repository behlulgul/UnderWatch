import React from 'react';
import { Text as UIText, HeroPortrait } from '@/components/ui';
import { BaseChange } from './BaseChange';
import { useItemsData } from '@/hooks/useItemsData';
import { findItemByItemId, getItemIconPath } from '@/utils/itemHelpers';
import type { Change } from '@/types';
import type { HeroesData } from '@/utils/heroHelpers';
import { getItemName } from '@/components/ui/ItemDisplay/utils';

export interface ItemReassignedChangeProps {
  change: Change;
  playerName: string;
  timeDisplay: string;
  heroesData: HeroesData | null;
  player?: any;
}

export const ItemReassignedChange: React.FC<ItemReassignedChangeProps> = ({
  change,
  playerName,
  timeDisplay,
  heroesData,
  player
}) => {
  const { itemsData } = useItemsData();
  
  const item = change.item_id ? findItemByItemId(itemsData, change.item_id) : null;
  const itemIconPath = item?.icon ? getItemIconPath(item.icon) : null;

  // Try to find the units involved
  const previousUnit = player?.units?.find(
    (u: any) => u.entindex === change.previous_assigned_unit_entindex
  );
  const newUnit = player?.units?.find(
    (u: any) => u.entindex === change.new_assigned_unit_entindex
  );

  const icon = itemIconPath ? (
    <div className="unit-changes-widget__item-icon">
      <img 
        src={itemIconPath} 
        alt={item?.icon || 'Item'} 
        className="unit-changes-widget__item-image"
      />
    </div>
  ) : (
    <div className="unit-changes-widget__item-icon">
      <span className="unit-changes-widget__icon">📦</span>
    </div>
  );

  const getItemDisplayName = () => getItemName(change.item_id ?? 0, item?.displayName, null);

  const content = (
    <div className="unit-changes-widget__item-change-info">
      {change.item_id && (
        <UIText variant="label" className="unit-changes-widget__item-name">
          {getItemDisplayName()}
        </UIText>
      )}
      {change.previous_assigned_unit_entindex !== null && change.new_assigned_unit_entindex !== undefined && (
        <div className="unit-changes-widget__item-assignment">
          {previousUnit && heroesData ? (
            <HeroPortrait
              unitId={previousUnit.unit_id}
              rank={previousUnit.rank || 0}
              heroesData={heroesData}
              className="unit-changes-widget__assignment-portrait"
            />
          ) : (
            <UIText variant="label" className="unit-changes-widget__assignment-text">
              Unit {change.previous_assigned_unit_entindex}
            </UIText>
          )}
          <span className="unit-changes-widget__assignment-arrow"> → </span>
          {newUnit && heroesData ? (
            <HeroPortrait
              unitId={newUnit.unit_id}
              rank={newUnit.rank || 0}
              heroesData={heroesData}
              className="unit-changes-widget__assignment-portrait"
            />
          ) : (
            <UIText variant="label" className="unit-changes-widget__assignment-text">
              Unit {change.new_assigned_unit_entindex}
            </UIText>
          )}
        </div>
      )}
    </div>
  );

  return (
    <BaseChange
      change={change}
      playerName={playerName}
      timeDisplay={timeDisplay}
      heroesData={heroesData}
      icon={icon}
      content={content}
    />
  );
};

