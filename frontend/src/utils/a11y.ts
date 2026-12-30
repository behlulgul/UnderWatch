import type { KeyboardEvent } from 'react';

/** Lets Enter/Space activate a focusable non-button element that already has an onClick. */
export const activateOnKey = (event: KeyboardEvent<HTMLElement>) => {
  if ((event.key === 'Enter' || event.key === ' ') && event.target === event.currentTarget) {
    event.preventDefault();
    event.currentTarget.click();
  }
};
