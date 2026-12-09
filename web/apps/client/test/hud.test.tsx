// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/preact';
import { afterEach, describe, expect, it } from 'vitest';
import { type GameState, viewFor } from '@shackle/rules';
import { allOrders, endUntilActive, three } from '../../../packages/rules/test/helpers/driver';
import { P, flat, twoPlayer } from '../../../packages/rules/test/helpers/testGames';
import { ERROR_WAY_OUT, Hud, playingTurn, statusLines } from '../src/ui/Hud';
import { tableLayout } from '../src/ui/layout';
import { resultSubtitle, resultTitle } from '../src/ui/Result';

afterEach(cleanup);

const name = (p: number): string => (p === 0 ? 'You' : `Computer ${p}`);

describe('HUD status during playback', () => {
  it('follows the latest turn banner while a batch plays, then the view again', () => {
    let s = twoPlayer(1n, flat(14, 10));
    [s] = allOrders(s, three('warden_halveth'), three('kesh_brokenchain'));
    [s] = endUntilActive(s, P(0));
    const v = viewFor(s, 0);
    const kesh = [...v.units.values()].find((u) => u.owner === 1 && u.cardId === 'kesh_brokenchain')!;
    expect(statusLines(v, 0).line).toMatch(/^Your turn: Order I, Warden Halveth/);
    const reveals = [
      { player: P(0), orderIndex: 0, skipped: false, unitId: v.current!.unitId },
      { player: P(1), orderIndex: 0, skipped: true, unitId: kesh.id },
      { player: P(1), orderIndex: 1, skipped: false, unitId: kesh.id },
    ];
    const playing = playingTurn(true, reveals);
    expect(playing).toEqual({ player: 1, orderIndex: 1, unitId: kesh.id });
    expect(statusLines(v, 0, playing).line).toBe("Computer's turn: Order II, Kesh Brokenchain");
    // no batch playing (or no started turn in it yet): the view's own line
    expect(playingTurn(false, reveals)).toBeNull();
    expect(playingTurn(true, [reveals[1]!])).toBeNull();
  });

  it('a room error says how to get out of the match', () => {
    const s = viewFor(twoPlayer(1n, flat(14, 10)), 0);
    const { container } = render(
      <Hud view={s} me={0} layout={tableLayout(1600, 900, 2)} playerName={name} banner={null} thinking={null}
        refusal={null} error="The computer player failed." canEnd={false} onEnd={() => {}} canUndo={false} onUndo={() => {}} />,
    );
    expect(container.querySelector('.hud-note')!.textContent).toBe(`The computer player failed. ${ERROR_WAY_OUT}`);
  });
});

describe('Result', () => {
  const over = (winner: number): GameState => {
    const s = twoPlayer(1n, flat(14, 10));
    return { ...s, phase: 'GameOver', winningTeam: s.players[winner]!.team, isDraw: false };
  };

  it('Defeat names who won; Victory and watching need no subtitle', () => {
    expect([resultTitle(over(1), 0, name), resultSubtitle(over(1), 0, name)]).toEqual(['Defeat', 'Computer 1 wins']);
    expect([resultTitle(over(0), 0, name), resultSubtitle(over(0), 0, name)]).toEqual(['Victory', null]);
    expect([resultTitle(over(1), null, name), resultSubtitle(over(1), null, name)]).toEqual(['Computer 1 wins', null]);
    const draw = { ...over(0), winningTeam: null, isDraw: true };
    expect([resultTitle(draw, 0, name), resultSubtitle(draw, 0, name)]).toEqual(['Draw', null]);
  });
});
