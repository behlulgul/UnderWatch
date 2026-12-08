import type { ReactNode } from 'react';
import { Text, Spinner } from '@/components/ui';
import './EmptyState.css';

export interface EmptyStateProps {
  title: string;
  message: ReactNode;
  showSpinner?: boolean;
  icon?: ReactNode;
  action?: ReactNode;
  className?: string;
}

export const EmptyState = ({
  title,
  message,
  showSpinner = false,
  icon,
  action,
  className = ''
}: EmptyStateProps) => {
  return (
    <div className={`empty-state ${className}`}>
      <div className="empty-state__content">
        {icon && <div className="empty-state__icon">{icon}</div>}
        <Text variant="h3" className="empty-state__title">{title}</Text>
        <p className="empty-state__message">{message}</p>
        {showSpinner && (
          <div className="empty-state__spinner">
            <Spinner size="small" />
          </div>
        )}
        {action && <div className="empty-state__action">{action}</div>}
      </div>
    </div>
  );
};
