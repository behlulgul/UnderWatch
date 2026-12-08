import { Link } from 'react-router-dom';
import { Gamepad2, ArrowRight } from 'lucide-react';
import { useSetupStatus } from '@/hooks/useSetupStatus';
import { EmptyState } from '../EmptyState/EmptyState';

export interface NoMatchStateProps {
  className?: string;
}

/** Shown on live-match pages when no match is running. */
export const NoMatchState = ({ className = '' }: NoMatchStateProps) => {
  const { gameLink } = useSetupStatus();
  const needsSetup = gameLink === 'not-configured';

  return (
    <EmptyState
      className={className}
      icon={<Gamepad2 size={28} />}
      title={needsSetup ? 'Connect the game first' : 'No live match yet'}
      message={
        needsSetup
          ? 'Dota Underlords is not set up to send data to Underwatch yet. It only takes a click.'
          : 'Start a match in Dota Underlords - this page fills in automatically.'
      }
      showSpinner={!needsSetup}
      action={
        needsSetup ? (
          <Link to="/dashboard" className="button button--accent button--medium">
            Open setup guide <ArrowRight size={16} />
          </Link>
        ) : undefined
      }
    />
  );
};
