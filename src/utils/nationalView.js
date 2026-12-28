const VIEW_KEY = 'caip-national-view';

/** The Demand & Capacity view to open: the new one, unless this person chose the old one before. */
export function startsInNewView() {
  try {
    return localStorage.getItem(VIEW_KEY) !== 'old';
  } catch {
    return true;
  }
}

export function rememberView(newView) {
  try {
    localStorage.setItem(VIEW_KEY, newView ? 'new' : 'old');
  } catch {
    // Storage is off, so the choice lasts for this visit only.
  }
}
