/** User preferences (stored in this browser). Used by the Settings page, the setup pages and the Arena. */
const KEY = "negotiationPreferences";

export const DEFAULT_PREFERENCES = Object.freeze({
  // how agents talk
  responseStyle: "Balanced", // Collaborative | Balanced | Firm
  responseLength: "Medium", // Short | Medium | Detailed
  // negotiation defaults (pre-fill the Review & Start page)
  defaultMode: "human", // human | ai
  maxRounds: 10,
  deadlockEnabled: true,
  noChangeRounds: 3,
  repeatedRejections: 3,
  positionRepeatLimit: 2,
  resolutionEnabled: true,
  // arena
  playbackSpeed: "Normal", // Slow | Normal | Fast
  showReasoning: true,
  showSentiment: true,
});

export function loadPreferences() {
  try {
    const stored = JSON.parse(localStorage.getItem(KEY) || "{}");
    const merged = { ...DEFAULT_PREFERENCES };
    for (const k of Object.keys(DEFAULT_PREFERENCES)) {
      if (stored[k] !== undefined && typeof stored[k] === typeof DEFAULT_PREFERENCES[k]) merged[k] = stored[k];
    }
    return merged;
  } catch {
    return { ...DEFAULT_PREFERENCES };
  }
}

export function savePreferences(prefs) {
  try {
    localStorage.setItem(KEY, JSON.stringify(prefs));
    return true;
  } catch {
    return false;
  }
}

/** The "Advanced settings" object used by the Review & Start page. */
export function advancedFromPreferences(p = loadPreferences()) {
  return {
    maxRounds: String(p.maxRounds),
    noChangeRounds: String(p.noChangeRounds),
    repeatedRejections: String(p.repeatedRejections),
    positionRepeatLimit: String(p.positionRepeatLimit),
    resolutionEnabled: p.resolutionEnabled,
    deadlockEnabled: p.deadlockEnabled,
  };
}
