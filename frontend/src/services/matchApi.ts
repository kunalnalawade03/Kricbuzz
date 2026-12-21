import { apiRequest } from './api';
import type { BallRecord, MatchDetailResponse, MatchSummaryItem } from '../types/match';

export function fetchMatches(): Promise<{ matches: MatchSummaryItem[] }> {
  return apiRequest<{ matches: MatchSummaryItem[] }>('/matches');
}

export function fetchMatchDetail(matchId: string): Promise<MatchDetailResponse> {
  return apiRequest<MatchDetailResponse>(`/matches/${encodeURIComponent(matchId)}`);
}

export function fetchMatchBallsSince(
  matchId: string,
  since: number,
  limit = 100,
): Promise<{ balls: BallRecord[] }> {
  return apiRequest<{ balls: BallRecord[] }>(
    `/matches/${encodeURIComponent(matchId)}/balls?since=${since}&limit=${limit}`,
  );
}
