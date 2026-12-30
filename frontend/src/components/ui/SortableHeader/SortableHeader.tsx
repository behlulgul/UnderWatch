import { Text } from '@/components/ui';
import './SortableHeader.css';
import { activateOnKey } from '@/utils/a11y';

export interface SortableHeaderProps {
  label: string;
  field: string;
  currentSortField?: string;
  sortDirection?: 'asc' | 'desc';
  onSort: (field: string) => void;
  className?: string;
}

export const SortableHeader = ({ 
  label, 
  field, 
  currentSortField,
  sortDirection = 'desc',
  onSort,
  className = '' 
}: SortableHeaderProps) => {
  const isActive = currentSortField === field;
  const arrow = sortDirection === 'desc' ? '▼' : '▲';

  return (
    <div 
      className={`sortable-header ${isActive ? 'sortable-header--active' : ''} ${className}`}
      onClick={() => onSort(field)}
      role="button"
      tabIndex={0}
      onKeyDown={activateOnKey}
    >
      <Text variant="label" className="sortable-header__label">
        {label} {isActive && arrow}
      </Text>
    </div>
  );
};

