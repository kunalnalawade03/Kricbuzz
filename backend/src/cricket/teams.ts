export interface TeamRoster {
  name: string;
  batters: string[];
  bowlers: string[];
}

export const DEMO_TEAMS: Record<string, TeamRoster> = {
  India: {
    name: 'India',
    batters: [
      'Rohit Sharma',
      'Yashasvi Jaiswal',
      'Virat Kohli',
      'Suryakumar Yadav',
      'Rishabh Pant',
      'Hardik Pandya',
      'Ravindra Jadeja',
      'Axar Patel',
      'Jasprit Bumrah',
      'Mohammed Siraj',
      'Arshdeep Singh',
    ],
    bowlers: [
      'Jasprit Bumrah',
      'Arshdeep Singh',
      'Mohammed Siraj',
      'Hardik Pandya',
      'Ravindra Jadeja',
      'Axar Patel',
    ],
  },
  Australia: {
    name: 'Australia',
    batters: [
      'Travis Head',
      'Mitchell Marsh',
      'Steve Smith',
      'Glenn Maxwell',
      'Josh Inglis',
      'Marcus Stoinis',
      'Tim David',
      'Pat Cummins',
      'Mitchell Starc',
      'Adam Zampa',
      'Josh Hazlewood',
    ],
    bowlers: [
      'Mitchell Starc',
      'Josh Hazlewood',
      'Pat Cummins',
      'Adam Zampa',
      'Glenn Maxwell',
      'Marcus Stoinis',
    ],
  },
};

export function getRosterForTeam(teamName: string): TeamRoster {
  const existing = DEMO_TEAMS[teamName];
  if (existing) return existing;

  return {
    name: teamName,
    batters: Array.from({ length: 11 }, (_, i) => `${teamName} Batter ${i + 1}`),
    bowlers: Array.from({ length: 6 }, (_, i) => `${teamName} Bowler ${i + 1}`),
  };
}
