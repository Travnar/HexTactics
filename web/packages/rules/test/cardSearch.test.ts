// Ported from tests/Tactics.Rules.Tests/CardSearchTests.cs
import { describe, expect, it } from 'vitest';
import { type CardQuery, findCards } from '../src/cardSearch';
import { cards as loadTestCards } from './helpers/testGames';

const cards = loadTestCards();
const ids = (q: Partial<CardQuery>) => findCards(cards, q).map((c) => c.id);
const ci = (a: string, b: string) => (a.toUpperCase() < b.toUpperCase() ? -1 : a.toUpperCase() > b.toUpperCase() ? 1 : 0);

describe('CardSearchTests', () => {
  it('EmptyQuery_ReturnsEveryCard_ByCost', () => {
    const found = findCards(cards, {});
    expect(found.length).toBe(cards.size);
    for (let i = 1; i < found.length; i++) expect(found[i - 1]!.points).toBeLessThanOrEqual(found[i]!.points);
    expect(found[0]!.points).toBe(Math.min(...[...cards.values()].map((c) => c.points)));
  });

  it('Text_MatchesNameIgnoringCaseAndSpaces', () => {
    expect(ids({ text: '  KESH ' })).toEqual(['kesh_brokenchain']);
  });

  it('Text_MatchesAbilityText', () => {
    expect(ids({ text: 'disengage' })).toContain('vell_thornwise');
  });

  it('Text_MatchesKinAndCalling', () => {
    const ashborn = findCards(cards, { text: 'ashborn' });
    for (const c of ashborn) expect(c.kin).toBe('Ashborn');
    expect(ashborn.some((c) => c.id === 'kesh_brokenchain')).toBe(true);
    expect(ids({ text: 'mystic' })).toContain('chainspeaker_orra');
  });

  it('Factions_AreAlternatives', () => {
    expect(ids({ factions: new Set(['Ironbound', 'Unfettered']) }).length).toBe(cards.size);
    for (const c of findCards(cards, { factions: new Set(['Ironbound']) })) expect(c.faction).toBe('Ironbound');
  });

  it('Groups_AllMustHold', () => {
    const found = findCards(cards, { factions: new Set(['Unfettered']), kinds: new Set(['Squad']) });
    for (const c of found) {
      expect(c.faction).toBe('Unfettered');
      expect(c.kind).toBe('Squad');
    }
    expect(found.some((c) => c.id === 'ashmark_skirmishers')).toBe(true);
  });

  it('Ranged_IsRangeAboveOne', () => {
    const found = findCards(cards, { ranged: true });
    for (const c of found) expect(c.range).toBeGreaterThan(1);
    expect(found.some((c) => c.id === 'chainspeaker_orra')).toBe(true);
  });

  it('Special_HasSpecialAttack', () => {
    const r = ids({ special: true });
    expect(r).toContain('ruinmaw');
    expect(r).toContain('master_grell');
    expect(r).not.toContain('warden_halveth');
  });

  it('Flying_IncludesWingsAndFlying', () => {
    const r = ids({ flying: true });
    expect(r).toContain('ruinmaw');
    expect(r).toContain('gallows_kite');
  });

  it('MaxCost_IsInclusive', () => {
    const r = ids({ maxCost: 70 });
    expect(r).toContain('chainspeaker_orra');
    expect(r).not.toContain('warden_halveth');
  });

  it('NothingMatches_ReturnsEmpty', () => {
    expect(ids({ text: 'zzzz' })).toEqual([]);
  });

  it('Sorts_BreakTiesByName', () => {
    const byName = findCards(cards, { sort: 'Name' }).map((c) => c.name);
    expect(byName).toEqual([...byName].sort(ci));

    const seventy = findCards(cards, {}).filter((c) => c.points === 70).map((c) => c.name);
    expect(seventy.length).toBeGreaterThan(1);
    expect(seventy).toEqual([...seventy].sort(ci));

    const byLife = ids({ sort: 'Life' });
    expect(byLife.indexOf('ruinmaw')).toBeLessThan(byLife.indexOf('chainspeaker_orra'));
  });

  // ---- tests this port adds ----
  it('[web] Faction sort goes by faction, then cost, then name, then id', () => {
    const found = findCards(cards, { sort: 'Faction' });
    for (let i = 1; i < found.length; i++) {
      const a = found[i - 1]!, b = found[i]!;
      const f = ci(a.faction, b.faction);
      expect(f < 0 || (f === 0 && (a.points < b.points || (a.points === b.points && ci(a.name, b.name) <= 0)))).toBe(true);
    }
  });

  it('[web] input order does not change the result (the sort key is total)', () => {
    const reversed = new Map([...cards].reverse());
    for (const sort of ['Cost', 'Name', 'Faction', 'Life'] as const)
      expect(findCards(reversed, { sort }).map((c) => c.id)).toEqual(ids({ sort }));
  });

  it('[web] an explicit undefined field falls back to its default', () => {
    const all = ids({});
    expect(ids({ maxCost: undefined, text: undefined, sort: undefined, factions: undefined, ranged: undefined })).toEqual(all);
    expect(all.length).toBe(cards.size);
  });
});
