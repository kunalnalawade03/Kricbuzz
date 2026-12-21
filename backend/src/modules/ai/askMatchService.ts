import { z } from 'zod';
import {
  defaultGeminiClient,
  GeminiServiceError,
  type GeminiClient,
} from './geminiClient';
import { getVerifiedMatchStats, type VerifiedMatchStats } from './matchStatsService';

export type QuestionIntent =
  | 'top_scorer'
  | 'batter_runs'
  | 'wickets'
  | 'run_rate'
  | 'last_over'
  | 'most_wickets'
  | 'team_score'
  | 'extras'
  | 'summary'
  | 'unsupported';

const askResponseSchema = z.object({
  answer: z.string().min(1).max(600),
  supported: z.boolean().optional().default(true),
});

const ASK_SYSTEM_INSTRUCTION = `You are "Ask the Match", a strictly grounded cricket statistics assistant.
You are given a user's question and a JSON object of VERIFIED match facts computed directly from PostgreSQL.

ABSOLUTE RULES:
1. Answer ONLY using the exact numbers, names, and facts present in verifiedFacts.
2. NEVER invent, estimate, extrapolate, or recalculate any number. Copy numerical figures verbatim.
3. NEVER use outside cricket knowledge (historical tournaments, career stats, weather, player bios, rankings).
4. If verifiedFacts does not contain enough information to answer the question, set supported: false and honestly state that the available match data cannot answer the question.
5. Keep the answer concise (1-2 clear sentences).

Respond ONLY with strict JSON:
{"answer": "...", "supported": true}`;

export function classifyMatchQuestion(question: string): QuestionIntent {
  const q = question.toLowerCase().trim();

  // Explicit out-of-scope keywords that match delivery records cannot answer.
  const outOfScopePatterns = [
    /\bweather\b/,
    /\brain\b/,
    /\btemperature\b/,
    /\bforecast\b/,
    /\bpitch report\b/,
    /\bworld cup\b/,
    /\bipl\b/,
    /\bcareer\b/,
    /\bnet worth\b/,
    /\bsalary\b/,
    /\bage\b/,
    /\bwife\b/,
    /\bheight\b/,
    /\bbirthday\b/,
    /\bticket/,
    /\bbetting\b/,
    /\bodds\b/,
    /\bprediction for tomorrow\b/,
    /\bwho will win the tournament\b/,
    /\bnext match\b/,
    /\bhistory of cricket\b/,
    /\bpresident\b/,
    /\bstock\b/,
    /\bmovie\b/,
    /\brecipe\b/,
    /\bcapital of\b/,
    /\bcoach\b/,
    /\bumpire\b/,
    /\battendance\b/,
    /\bcrowd size\b/,
    /\btoss\b/,
    /\bwin probability\b/,
    /\bman of the match\b/,
  ];

  if (outOfScopePatterns.some((re) => re.test(q))) {
    return 'unsupported';
  }

  if (/(top scorer|highest scorer|most runs|leading run|who scored the most|best batter|top batter)/.test(q)) {
    return 'top_scorer';
  }
  if (/(most wickets|top wicket|leading wicket|best bowler|highest wicket|who took the most)/.test(q)) {
    return 'most_wickets';
  }
  if (/(run rate|crr|scoring rate|runs per over)/.test(q)) {
    return 'run_rate';
  }
  if (/(last over|previous over|recent over|this over|current over|latest over|what happened in|\bover\s+\d+\b|\b\d+(?:st|nd|rd|th)\s+over\b)/.test(q)) {
    return 'last_over';
  }
  if (/(how many extras|total extras|wides|no.?balls|byes|leg.?byes)/.test(q)) {
    return 'extras';
  }
  if (/(how many wickets|wickets fallen|wickets down|wickets lost|total wickets|wickets taken)/.test(q)) {
    return 'wickets';
  }
  if (/(how many runs|what.*score|did .* score|runs has .* scored|strike rate|fours|sixes)/.test(q)) {
    if (/(team score|current score|match score|overall score|score right now|what is the score|total score)/.test(q)) {
      return 'team_score';
    }
    return 'batter_runs';
  }
  if (/(score|scoreboard|overs|summary|status|who is batting|who is bowling|match update|what.*happening)/.test(q)) {
    return 'team_score';
  }

  return 'unsupported';
}

function findMentionedPlayer<T extends { name: string }>(
  question: string,
  players: T[],
): T | null {
  const q = question.toLowerCase();
  // Prefer full name matches first, then unique surname/first-name token matches.
  const fullMatch = players.find((p) => q.includes(p.name.toLowerCase()));
  if (fullMatch) return fullMatch;

  const tokenMatches = players.filter((p) => {
    const tokens = p.name.toLowerCase().split(/\s+/).filter((t) => t.length >= 3);
    return tokens.some((token) => new RegExp(`\\b${token}\\b`).test(q));
  });

  if (tokenMatches.length === 1) {
    return tokenMatches[0];
  }
  return null;
}

export function buildGroundedContext(
  question: string,
  intent: QuestionIntent,
  stats: VerifiedMatchStats,
): { supported: boolean; reason?: string; verifiedFacts?: Record<string, unknown> } {
  const baseMatch = {
    matchId: stats.matchId,
    title: stats.title,
    teamA: stats.teamA,
    teamB: stats.teamB,
    venue: stats.venue,
    status: stats.status,
    currentInnings: stats.currentInnings,
    totalDeliveries: stats.totalDeliveries,
  };

  if (intent === 'unsupported') {
    return {
      supported: false,
      reason:
        'I can only answer questions about verified data recorded for this match (score, batters, bowlers, wickets, run rate, overs, and extras). The available match data cannot answer that question.',
    };
  }

  if (stats.totalDeliveries === 0 || !stats.activeInnings) {
    return {
      supported: false,
      reason:
        'No deliveries have been recorded for this match yet, so I cannot provide verified match statistics yet.',
    };
  }

  const active = stats.activeInnings;

  switch (intent) {
    case 'top_scorer': {
      if (!stats.topScorer) {
        return {
          supported: false,
          reason: 'No batter scoring records are available for this match yet.',
        };
      }
      return {
        supported: true,
        verifiedFacts: {
          ...baseMatch,
          intent,
          topScorer: stats.topScorer,
          topBatters: stats.overallBatters.slice(0, 5),
        },
      };
    }

    case 'most_wickets': {
      if (!stats.topWicketTaker) {
        return {
          supported: true,
          verifiedFacts: {
            ...baseMatch,
            intent,
            message: 'No bowler-credited wickets have fallen yet in this match.',
            totalWicketsFallenAcrossInnings: stats.allInnings.reduce((s, i) => s + i.wickets, 0),
          },
        };
      }
      return {
        supported: true,
        verifiedFacts: {
          ...baseMatch,
          intent,
          topWicketTaker: stats.topWicketTaker,
          topBowlers: stats.overallBowlers.slice(0, 5),
          note: 'Run-outs are excluded from bowler-credited wickets.',
        },
      };
    }

    case 'run_rate': {
      return {
        supported: true,
        verifiedFacts: {
          ...baseMatch,
          intent,
          activeInnings: {
            inningsNumber: active.inningsNumber,
            battingTeam: active.battingTeam,
            totalRuns: active.totalRuns,
            wickets: active.wickets,
            overs: active.overs,
            legalBalls: active.legalBalls,
            runRate: active.runRate,
            target: active.target,
          },
        },
      };
    }

    case 'wickets': {
      return {
        supported: true,
        verifiedFacts: {
          ...baseMatch,
          intent,
          activeInnings: {
            inningsNumber: active.inningsNumber,
            battingTeam: active.battingTeam,
            wickets: active.wickets,
            totalRuns: active.totalRuns,
            overs: active.overs,
          },
          allInningsWickets: stats.allInnings.map((i) => ({
            inningsNumber: i.inningsNumber,
            battingTeam: i.battingTeam,
            wickets: i.wickets,
          })),
          totalWicketsInMatch: stats.allInnings.reduce((s, i) => s + i.wickets, 0),
        },
      };
    }

    case 'last_over': {
      const lowerQ = question.toLowerCase();
      const explicitOverMatch =
        lowerQ.match(/\bover\s+(\d+)\b/) ?? lowerQ.match(/\b(\d+)(?:st|nd|rd|th)\s+over\b/);
      if (explicitOverMatch) {
        const requestedNum = Number(explicitOverMatch[1]);
        const foundOver = active.oversSummary.find((o) => o.overNumber === requestedNum) ?? null;
        if (!foundOver) {
          return {
            supported: false,
            reason: `Over ${requestedNum} has no recorded deliveries in the current innings yet.`,
          };
        }
        return {
          supported: true,
          verifiedFacts: {
            ...baseMatch,
            intent,
            inningsNumber: active.inningsNumber,
            battingTeam: active.battingTeam,
            requestedOver: foundOver,
          },
        };
      }

      const targetOver =
        /\bprevious over\b/.test(lowerQ) && stats.previousOver
          ? stats.previousOver
          : /\blast completed over\b/.test(lowerQ) && stats.lastCompletedOver
            ? stats.lastCompletedOver
            : stats.lastOver;

      if (!targetOver) {
        return {
          supported: false,
          reason: 'No overs have been bowled yet in the current innings.',
        };
      }

      return {
        supported: true,
        verifiedFacts: {
          ...baseMatch,
          intent,
          inningsNumber: active.inningsNumber,
          battingTeam: active.battingTeam,
          requestedOver: targetOver,
          lastCompletedOver: stats.lastCompletedOver,
          latestOver: stats.lastOver,
        },
      };
    }

    case 'extras': {
      return {
        supported: true,
        verifiedFacts: {
          ...baseMatch,
          intent,
          activeInningsExtras: active.extras,
          inningsNumber: active.inningsNumber,
          battingTeam: active.battingTeam,
        },
      };
    }

    case 'batter_runs': {
      const matchedBatter = findMentionedPlayer(question, stats.overallBatters);
      if (!matchedBatter) {
        const matchedBowler = findMentionedPlayer(question, stats.overallBowlers);
        if (matchedBowler) {
          return {
            supported: true,
            verifiedFacts: {
              ...baseMatch,
              intent: 'bowler_lookup',
              bowler: matchedBowler,
            },
          };
        }
        return {
          supported: false,
          reason:
            'I could not find recorded batting statistics for that player in this match. Available batters are: ' +
            stats.overallBatters.map((b) => b.name).join(', ') +
            '.',
        };
      }

      return {
        supported: true,
        verifiedFacts: {
          ...baseMatch,
          intent,
          batter: matchedBatter,
        },
      };
    }

    case 'team_score':
    case 'summary':
    default: {
      return {
        supported: true,
        verifiedFacts: {
          ...baseMatch,
          intent,
          activeInnings: {
            inningsNumber: active.inningsNumber,
            battingTeam: active.battingTeam,
            bowlingTeam: active.bowlingTeam,
            totalRuns: active.totalRuns,
            wickets: active.wickets,
            overs: active.overs,
            runRate: active.runRate,
            target: active.target,
          },
          allInningsScores: stats.allInnings.map((i) => ({
            inningsNumber: i.inningsNumber,
            battingTeam: i.battingTeam,
            totalRuns: i.totalRuns,
            wickets: i.wickets,
            overs: i.overs,
            isCompleted: i.isCompleted,
          })),
        },
      };
    }
  }
}

export function parseAskResponse(raw: string): { answer: string; supported: boolean } {
  let cleaned = raw.trim();
  if (cleaned.startsWith('```')) {
    cleaned = cleaned.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();
  }

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(cleaned);
  } catch {
    throw new GeminiServiceError(
      'AI_INVALID_RESPONSE',
      'AI assistant returned malformed JSON',
      false,
    );
  }

  const validated = askResponseSchema.safeParse(parsedJson);
  if (!validated.success) {
    throw new GeminiServiceError(
      'AI_INVALID_RESPONSE',
      'AI assistant returned an invalid response payload',
      false,
    );
  }

  return {
    answer: validated.data.answer.trim(),
    supported: validated.data.supported,
  };
}

export class AskMatchService {
  private client: GeminiClient;

  constructor(client: GeminiClient = defaultGeminiClient) {
    this.client = client;
  }

  public setClient(client: GeminiClient): void {
    this.client = client;
  }

  public resetClient(): void {
    this.client = defaultGeminiClient;
  }

  public async ask(
    matchId: string,
    question: string,
  ): Promise<{ answer: string }> {
    const stats = await getVerifiedMatchStats(matchId);
    const intent = classifyMatchQuestion(question);
    const context = buildGroundedContext(question, intent, stats);

    // Refuse unsupported or empty-data questions honestly without risking LLM hallucination.
    if (!context.supported || !context.verifiedFacts) {
      return {
        answer:
          context.reason ??
          'The available match data cannot answer that question.',
      };
    }

    if (!this.client.isConfigured()) {
      throw new GeminiServiceError(
        'AI_NOT_CONFIGURED',
        'Ask the Match AI assistant is unavailable because GEMINI_API_KEY is not configured',
        false,
      );
    }

    const raw = await this.client.generateText({
      systemInstruction: ASK_SYSTEM_INSTRUCTION,
      prompt: JSON.stringify({
        question,
        verifiedFacts: context.verifiedFacts,
      }),
      responseMimeType: 'application/json',
      temperature: 0,
      maxOutputTokens: 200,
    });

    const parsed = parseAskResponse(raw);
    return { answer: parsed.answer };
  }
}

export const askMatchService = new AskMatchService();
