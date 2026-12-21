import { describe, expect, it } from 'vitest';
import {
  buildGroundedContext,
  classifyMatchQuestion,
  parseAskResponse,
} from '../modules/ai/askMatchService';
import { CommentaryService, sanitizeCommentaryLine } from '../modules/ai/commentaryService';
import { GeminiServiceError, type GeminiClient } from '../modules/ai/geminiClient';
import type { VerifiedMatchStats } from '../modules/ai/matchStatsService';
import { parseInningsSummaryResponse } from '../modules/ai/inningsSummaryService';
import { ModerationService, parseModerationResponse } from '../modules/ai/moderationService';

const SAMPLE_STATS: VerifiedMatchStats = {
  matchId: 'match-1',
  title: 'India vs Australia',
  teamA: 'India',
  teamB: 'Australia',
  venue: 'Bengaluru',
  status: 'LIVE',
  oversLimit: 20,
  currentInnings: 1,
  totalDeliveries: 12,
  activeInnings: {
    inningsNumber: 1,
    battingTeam: 'India',
    bowlingTeam: 'Australia',
    totalRuns: 24,
    wickets: 1,
    legalBalls: 12,
    overs: '2.0',
    runRate: 12,
    isCompleted: false,
    target: null,
    extras: { total: 3, wide: 2, noBall: 1, bye: 0, legBye: 0 },
    batters: [
      { name: 'Virat Kohli', runs: 14, balls: 6, fours: 2, sixes: 1, strikeRate: 233.33, inningsNumbers: [1] },
      { name: 'Rohit Sharma', runs: 7, balls: 4, fours: 1, sixes: 0, strikeRate: 175, inningsNumbers: [1] },
    ],
    bowlers: [
      { name: 'Pat Cummins', legalBalls: 6, overs: '1.0', runsConceded: 15, wickets: 1, economy: 15, inningsNumbers: [1] },
      { name: 'Mitchell Starc', legalBalls: 6, overs: '1.0', runsConceded: 9, wickets: 0, economy: 9, inningsNumbers: [1] },
    ],
    oversSummary: [
      { overNumber: 1, runs: 9, extras: 1, wickets: 0, legalBalls: 6, deliveries: ['1', '4', 'Wd', '0', '2', '1', '0'] },
      { overNumber: 2, runs: 15, extras: 2, wickets: 1, legalBalls: 6, deliveries: ['6', '4', 'Nb+1', 'Wd', 'W', '2', '0'] },
    ],
  },
  allInnings: [],
  overallBatters: [
    { name: 'Virat Kohli', runs: 14, balls: 6, fours: 2, sixes: 1, strikeRate: 233.33, inningsNumbers: [1] },
    { name: 'Rohit Sharma', runs: 7, balls: 4, fours: 1, sixes: 0, strikeRate: 175, inningsNumbers: [1] },
  ],
  overallBowlers: [
    { name: 'Pat Cummins', legalBalls: 6, overs: '1.0', runsConceded: 15, wickets: 1, economy: 15, inningsNumbers: [1] },
  ],
  topScorer: { name: 'Virat Kohli', runs: 14, balls: 6, fours: 2, sixes: 1, strikeRate: 233.33, inningsNumbers: [1] },
  topWicketTaker: { name: 'Pat Cummins', legalBalls: 6, overs: '1.0', runsConceded: 15, wickets: 1, economy: 15, inningsNumbers: [1] },
  lastOver: { overNumber: 2, runs: 15, extras: 2, wickets: 1, legalBalls: 6, deliveries: ['6', '4', 'Nb+1', 'Wd', 'W', '2', '0'] },
  lastCompletedOver: { overNumber: 2, runs: 15, extras: 2, wickets: 1, legalBalls: 6, deliveries: ['6', '4', 'Nb+1', 'Wd', 'W', '2', '0'] },
  previousOver: { overNumber: 1, runs: 9, extras: 1, wickets: 0, legalBalls: 6, deliveries: ['1', '4', 'Wd', '0', '2', '1', '0'] },
};

describe('AI services (unit, mocked Gemini client)', () => {
  it('parses valid moderation JSON and strips code fences', () => {
    expect(parseModerationResponse('{"allowed":true,"reason":"Clean banter"}')).toEqual({
      allowed: true,
      reason: 'Clean banter',
    });
    expect(parseModerationResponse('```json\n{"allowed":false,"reason":"Abusive slur"}\n```')).toEqual({
      allowed: false,
      reason: 'Abusive slur',
    });
  });

  it('rejects malformed moderation JSON (fail closed)', () => {
    expect(() => parseModerationResponse('not json at all')).toThrow(GeminiServiceError);
    expect(() => parseModerationResponse('{"allowed":"yes"}')).toThrow(GeminiServiceError);
  });

  it('fails closed when moderation client is unconfigured or times out', async () => {
    const unconfigured: GeminiClient = {
      isConfigured: () => false,
      generateText: async () => '',
    };
    const mod = new ModerationService(unconfigured);
    await expect(mod.moderateMessage('hello')).rejects.toThrow(GeminiServiceError);

    const timedOut: GeminiClient = {
      isConfigured: () => true,
      generateText: async () => {
        throw new GeminiServiceError('AI_TIMEOUT', 'Timed out', true);
      },
    };
    mod.setClient(timedOut);
    await expect(mod.moderateMessage('hello')).rejects.toThrow('Timed out');
  });

  it('sanitizes commentary to one concise line using only provided ball facts', async () => {
    expect(sanitizeCommentaryLine('  "FOUR!\nCracked past cover!"  ')).toBe(
      'FOUR! Cracked past cover!',
    );

    let capturedPrompt = '';
    const mockClient: GeminiClient = {
      isConfigured: () => true,
      generateText: async (opts) => {
        capturedPrompt = opts.prompt;
        return 'FOUR! Virat Kohli drives Pat Cummins to the boundary.';
      },
    };

    const service = new CommentaryService(mockClient);
    const line = await service.generateBallCommentary({
      seq: 5,
      overNumber: 1,
      ballNumber: 5,
      isLegal: true,
      runs: 4,
      extras: 0,
      extraType: null,
      wicket: false,
      dismissalType: null,
      batsman: 'Virat Kohli',
      bowler: 'Pat Cummins',
    });

    expect(line).toBe('FOUR! Virat Kohli drives Pat Cummins to the boundary.');
    expect(capturedPrompt).toContain('Virat Kohli');
    expect(capturedPrompt).toContain('Pat Cummins');
    expect(capturedPrompt).toContain('"batsmanRuns":4');
    // Must not fabricate match totals into prompt
    expect(capturedPrompt).not.toContain('totalRuns');
  });

  it('classifies match questions and refuses out-of-scope questions', () => {
    expect(classifyMatchQuestion('Who is the top scorer?')).toBe('top_scorer');
    expect(classifyMatchQuestion('What is the current run rate?')).toBe('run_rate');
    expect(classifyMatchQuestion('How many runs were scored in the last over?')).toBe('last_over');
    expect(classifyMatchQuestion('Who took the most wickets?')).toBe('most_wickets');
    expect(classifyMatchQuestion('How many runs has Virat Kohli scored?')).toBe('batter_runs');
    expect(classifyMatchQuestion('What is the weather forecast tomorrow?')).toBe('unsupported');
    expect(classifyMatchQuestion('Who won the 2011 World Cup?')).toBe('unsupported');
    expect(classifyMatchQuestion('What is Virat Kohli salary?')).toBe('unsupported');
  });

  it('builds verified grounded contexts without fabricating unavailable stats', () => {
    const topScorerCtx = buildGroundedContext('Who is the top scorer?', 'top_scorer', SAMPLE_STATS);
    expect(topScorerCtx.supported).toBe(true);
    expect((topScorerCtx.verifiedFacts?.topScorer as { name: string; runs: number }).name).toBe('Virat Kohli');
    expect((topScorerCtx.verifiedFacts?.topScorer as { runs: number }).runs).toBe(14);

    const rrCtx = buildGroundedContext('What is the current run rate?', 'run_rate', SAMPLE_STATS);
    expect(rrCtx.supported).toBe(true);
    expect((rrCtx.verifiedFacts?.activeInnings as { runRate: number }).runRate).toBe(12);

    const lastOverCtx = buildGroundedContext('How many runs in the last over?', 'last_over', SAMPLE_STATS);
    expect(lastOverCtx.supported).toBe(true);
    expect((lastOverCtx.verifiedFacts?.requestedOver as { runs: number }).runs).toBe(15);

    const explicitOverCtx = buildGroundedContext('How many runs in over 1?', 'last_over', SAMPLE_STATS);
    expect(explicitOverCtx.supported).toBe(true);
    expect((explicitOverCtx.verifiedFacts?.requestedOver as { runs: number }).runs).toBe(9);

    const futureOverCtx = buildGroundedContext('What happened in over 9?', 'last_over', SAMPLE_STATS);
    expect(futureOverCtx.supported).toBe(false);

    const unknownBatter = buildGroundedContext(
      'How many runs has MS Dhoni scored?',
      'batter_runs',
      SAMPLE_STATS,
    );
    expect(unknownBatter.supported).toBe(false);

    const unsupported = buildGroundedContext('What is the weather?', 'unsupported', SAMPLE_STATS);
    expect(unsupported.supported).toBe(false);

    const emptyCtx = buildGroundedContext('Who is the top scorer?', 'top_scorer', {
      ...SAMPLE_STATS,
      totalDeliveries: 0,
      activeInnings: null,
    });
    expect(emptyCtx.supported).toBe(false);
  });

  it('rejects malformed Ask the Match JSON', () => {
    expect(parseAskResponse('{"answer":"Virat Kohli leads with 14 runs.","supported":true}')).toEqual({
      answer: 'Virat Kohli leads with 14 runs.',
      supported: true,
    });
    expect(() => parseAskResponse('plain unformatted text')).toThrow(GeminiServiceError);
  });

  it('validates 3-highlight AI innings summary JSON strictly', () => {
    const valid = parseInningsSummaryResponse(
      JSON.stringify({
        highlights: [
          'Virat Kohli scored 42 off 24 balls.',
          'Pat Cummins took 2 wickets for 18 runs in 2.0 overs.',
          'India finished at 88/3 in 8.0 overs (CRR 11.00).',
        ],
      }),
    );
    expect(valid).toHaveLength(3);
    expect(() =>
      parseInningsSummaryResponse(JSON.stringify({ highlights: ['Only one line'] })),
    ).toThrow(GeminiServiceError);
  });

  // Optional live Gemini integration test — runs ONLY when GEMINI_API_KEY is actually set.
  const hasRealGeminiKey = Boolean(process.env.GEMINI_API_KEY?.trim());
  it.skipIf(!hasRealGeminiKey)(
    'live Gemini API smoke test (runs only when GEMINI_API_KEY is configured)',
    async () => {
      const mod = new ModerationService();
      const safe = await mod.moderateMessage('What a cracking six over long on!');
      expect(safe.allowed).toBe(true);
    },
    15_000,
  );
});
