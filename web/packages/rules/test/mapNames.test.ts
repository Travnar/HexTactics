import { describe, expect, it } from 'vitest';
import { MAX_SLUG_LENGTH, slug } from '../src/mapNames';

const BUILT_IN = ['ridge', 'emberfrost'];

describe('MapNamesTests', () => {
  it.each([
    ['My Map!', 'my-map'],
    ['../evil', 'evil'],
    ['../../evil', 'evil'],
    ['..\\evil', 'evil'],
    ['/etc/passwd', 'etc-passwd'],
    ['C:\\x\\y', 'c-x-y'],
    ['a/b\\c:d', 'a-b-c-d'],
    ['  Frost  Pass 2 ', 'frost-pass-2'],
  ])('Slug_SeparatorsAndDots_StayInOneFileName(%j)', (name, expected) => {
    const s = slug(name, BUILT_IN);
    expect(s).toBe(expected);
    expect(s).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
  });

  it.each([
    ['Con', 'con-1'],
    ['PRN', 'prn-1'],
    ['aux', 'aux-1'],
    ['Nul', 'nul-1'],
    ['com1', 'com1-1'],
    ['LPT9', 'lpt9-1'],
  ])('Slug_WindowsReservedName_GetsSuffix(%j)', (name, expected) => {
    expect(slug(name, BUILT_IN)).toBe(expected);
  });

  it('Slug_NotReservedLookalikes_Unchanged', () => {
    expect(slug('Console', BUILT_IN)).toBe('console');
    expect(slug('com10', BUILT_IN)).toBe('com10');
    expect(slug('com0', BUILT_IN)).toBe('com0');
  });

  it('Slug_LongName_CappedAt48', () => {
    const s = slug('a'.repeat(200), BUILT_IN);
    expect(MAX_SLUG_LENGTH).toBe(48);
    expect(s).toBe('a'.repeat(48));
  });

  it('Slug_CapNeverEndsOnDash', () => {
    // 47 letters, a space, then more: cutting at 48 would leave a trailing dash.
    const s = slug('b'.repeat(47) + ' tail of the name', BUILT_IN);
    expect(s).toBe('b'.repeat(47));
  });

  it('Slug_BuiltInId_GetsSuffix', () => {
    expect(slug('ridge', BUILT_IN)).toBe('ridge-1');
  });

  it('Slug_BuiltInId_CaseInsensitive', () => {
    expect(slug('RIDGE', ['Ridge'])).toBe('ridge-1');
  });

  it('Slug_DisplayNameOfBuiltIn_IsFree', () => {
    expect(slug('Chainridge', BUILT_IN)).toBe('chainridge');
  });

  it('Slug_SuffixedSlug_StaysWithinCap', () => {
    const s = slug('c'.repeat(200), ['c'.repeat(48)]);
    expect(s.length, s).toBeLessThanOrEqual(MAX_SLUG_LENGTH);
    expect(s.endsWith('-1')).toBe(true);
  });

  it.each([[''], ['   '], ['...'], ['/\\:'], [null]])('Slug_NothingLeft_Throws(%j)', (name) => {
    expect(() => slug(name, BUILT_IN)).toThrow(Error);
  });
});
