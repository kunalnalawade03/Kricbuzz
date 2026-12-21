import { apiRequest } from './api';
import type {
  BallRecord,
  ChatMessageItem,
  InningsHighlightSummary,
  LeaderboardEntry,
  MatchDetailResponse,
  MatchSummaryItem,
  PredictionBucket,
  PredictionContextResponse,
  PredictionRecord,
} from '../types/match';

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

export function fetchPredictionContext(matchId: string): Promise<PredictionContextResponse> {
  return apiRequest<PredictionContextResponse>(
    `/matches/${encodeURIComponent(matchId)}/predictions`,
  );
}

export function submitPredictionApi(
  matchId: string,
  payload: { innings: number; over: number; bucket: PredictionBucket },
): Promise<{ prediction: PredictionRecord }> {
  return apiRequest<{ prediction: PredictionRecord }>(
    `/matches/${encodeURIComponent(matchId)}/predictions`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
  );
}

export function fetchLeaderboard(
  matchId: string,
): Promise<{ matchId: string; leaderboard: LeaderboardEntry[] }> {
  return apiRequest<{ matchId: string; leaderboard: LeaderboardEntry[] }>(
    `/matches/${encodeURIComponent(matchId)}/leaderboard`,
  );
}

export function fetchChatMessages(
  matchId: string,
  limit = 50,
): Promise<{ matchId: string; messages: ChatMessageItem[] }> {
  return apiRequest<{ matchId: string; messages: ChatMessageItem[] }>(
    `/matches/${encodeURIComponent(matchId)}/chat?limit=${limit}`,
  );
}

export function postChatMessageApi(
  matchId: string,
  text: string,
): Promise<{ message: ChatMessageItem }> {
  return apiRequest<{ message: ChatMessageItem }>(
    `/matches/${encodeURIComponent(matchId)}/chat`,
    {
      method: 'POST',
      body: JSON.stringify({ text }),
    },
  );
}

export function askMatchQuestionApi(
  matchId: string,
  question: string,
): Promise<{ answer: string }> {
  return apiRequest<{ answer: string }>(`/matches/${encodeURIComponent(matchId)}/ask`, {
    method: 'POST',
    body: JSON.stringify({ question }),
  });
}

export function fetchInningsSummaries(
  matchId: string,
): Promise<{ matchId: string; summaries: InningsHighlightSummary[] }> {
  return apiRequest<{ matchId: string; summaries: InningsHighlightSummary[] }>(
    `/matches/${encodeURIComponent(matchId)}/summary`,
  );
}

export function simulateMatchAction(
  matchId: string,
  action: 'step' | 'start' | 'stop',
): Promise<{ action: string; simulator: { matchId: string; running: boolean; intervalMs: number | null } }> {
  return apiRequest(`/matches/${encodeURIComponent(matchId)}/simulate`, {
    method: 'POST',
    body: JSON.stringify({ action }),
  });
}
