import { createContext } from 'react';

/** What blocks on the page need to draw themselves: news items by id, and uploads under way. */
export const StudioContext = createContext({ news: new Map(), uploads: new Set() });
