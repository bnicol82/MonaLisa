import { describe, expect, it } from 'vitest';
import { encodeMentions, isKlipyUrl, mentionQuery, mentionedTeams, mentionsAsText, splitMentions } from '../src/shared/chat';
import { lineupProblems, lineupProblemsText } from '../src/shared/lineup-check';
import { readAlertPrefs } from '../src/shared/alerts';
import type { GameStatus, PlayerInfo } from '../src/shared/types';

const teams = [
  { id: 1, name: 'Easels' },
  { id: 2, name: 'Easels United' },
  { id: 3, name: 'Sfumato' },
];

describe('chat mentions', () => {
  it('turns typed @names into mention tokens, longest name first', () => {
    expect(encodeMentions('@Easels United you lost to @easels', teams)).toBe('<@2> you lost to <@1>');
    expect(encodeMentions('hey @league, draft at 8', teams)).toBe('hey <@all>, draft at 8');
    expect(encodeMentions('email@Sfumato and @Sfumatos', teams)).toBe('email@Sfumato and @Sfumatos');
  });

  it('reads mentions back', () => {
    expect(mentionedTeams('<@1> and <@9> and <@3>', [1, 3])).toEqual([1, 3]);
    expect(mentionedTeams('<@1> <@all>', [1])).toBe('all');
    expect(splitMentions('hi <@3>!')).toEqual([{ text: 'hi ' }, { mention: 3 }, { text: '!' }]);
    expect(mentionsAsText('<@3> vs <@all>', (id) => teams.find((t) => t.id === id)?.name)).toBe('@Sfumato vs @league');
    expect(mentionQuery('nice pick @sfu')).toBe('sfu');
    expect(mentionQuery('nice pick')).toBeNull();
    expect(mentionQuery('a@b')).toBeNull();
  });

  it('only accepts KLIPY media links', () => {
    expect(isKlipyUrl('https://static.klipy.com/ii/x/a.webp')).toBe(true);
    expect(isKlipyUrl('http://static.klipy.com/ii/x/a.webp')).toBe(false);
    expect(isKlipyUrl('https://klipy.com.evil.example/x.gif')).toBe(false);
    expect(isKlipyUrl('https://evilklipy.com/x.gif')).toBe(false);
    expect(isKlipyUrl('not a url')).toBe(false);
  });
});

describe('lineup check', () => {
  const p = (id: string, positions: string[], team: string | null, injury: string | null = null): PlayerInfo => ({
    id, name: id, position: positions[0]!, positions, team, status: null, injury, rank: null,
  });
  const players = Object.fromEntries(
    [
      p('QB', ['QB'], 'KC'),
      p('RB', ['RB'], 'BUF', 'Out'),
      p('WR', ['WR'], 'DET'),
      p('TE', ['TE'], 'KC', 'Questionable'),
      p('WR2', ['WR'], 'KC'),
      p('K', ['K'], 'BUF'),
    ].map((x) => [x.id, x]),
  );
  const game = (home: string, away: string) => ({ home, away, state: 'pre' }) as GameStatus;
  const games = { KC: game('KC', 'DEN'), DEN: game('KC', 'DEN'), BUF: game('BUF', 'NE'), NE: game('BUF', 'NE') };

  it('flags empty slots, players who are out or on bye, and suggests a bench swap', () => {
    const problems = lineupProblems({
      slots: ['QB', 'RB', 'WR', 'TE'],
      roster: ['QB', 'RB', 'WR', 'TE', 'WR2', 'K'],
      players,
      games,
      projected: { WR2: 9, K: 7 },
    });
    expect(problems.map((x) => [x.kind, x.slot, x.severity, x.swapId])).toEqual([
      ['out', 1, 'high', 'WR2'],
      ['no-game', 2, 'high', 'K'],
      ['questionable', 3, 'low', null],
    ]);
    expect(lineupProblemsText(problems.filter((x) => x.severity === 'high'))).toBe('RB is Out · WR’s team doesn’t play this week');
  });

  it('skips players whose games started and needs a schedule to call a bye', () => {
    const problems = lineupProblems({ slots: ['QB', 'RB', 'WR', null], roster: ['QB', 'RB', 'WR'], players, games: null, lockedIds: ['RB'] });
    expect(problems.map((x) => x.kind)).toEqual(['empty']);
  });
});

describe('alert settings', () => {
  it('fills in defaults and ignores junk', () => {
    expect(readAlertPrefs(null)).toEqual({ draft: true, joins: true, waivers: true, trades: true, lineup: true, results: true, mentions: true, dms: true, chat: false });
    expect(readAlertPrefs('{"chat":true,"draft":"no"}')).toMatchObject({ chat: true, draft: true });
    expect(readAlertPrefs('not json').lineup).toBe(true);
  });
});
