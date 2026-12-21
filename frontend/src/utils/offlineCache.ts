import type { MatchDetailResponse } from '../types/match';

const CACHE_PREFIX = 'krikbuzz_scorecard_cache_v1_';

export interface CachedScorecard {
  savedAt: string;
  detail: MatchDetailResponse;
}

/**
 * Stores ONLY public non-sensitive match scorecard snapshots for offline fallback display.
 * Never stores JWT tokens, user emails, or authenticated responses.
 */
export function saveCachedScorecard(matchId: string, detail: MatchDetailResponse): void {
  try {
    const payload: CachedScorecard = {
      savedAt: new Date().toISOString(),
      detail,
    };
    window.localStorage.setItem(`${CACHE_PREFIX}${matchId}`, JSON.stringify(payload));
  } catch {
    // Ignore storage quota / privacy mode errors safely.
  }
}

export function loadCachedScorecard(matchId: string): CachedScorecard | null {
  try {
    const raw = window.localStorage.getItem(`${CACHE_PREFIX}${matchId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CachedScorecard>;
    if (!parsed.savedAt || !parsed.detail?.match) return null;
    return parsed as CachedScorecard;
  } catch {
    return null;
  }
}

export function getTeamAbbreviation(teamName: string): string {
  const clean = teamName.trim();
  if (!clean) return 'TM';
  const words = clean.split(/\s+/);
  if (words.length >= 2) {
    return words
      .slice(0, 3)
      .map((w) => w[0]?.toUpperCase() ?? '')
      .join('');
  }
  return clean.slice(0, 3).toUpperCase();
}
