import { describe, expect, it } from 'vitest';
import { MAX_NAME_LENGTH, validName } from '../src/names';

describe('validName', () => {
  it('takes ordinary names, trimmed, in any script', () => {
    expect(MAX_NAME_LENGTH).toBe(20);
    for (const name of ['Ana', 'Zoë', 'Ana María', '李', 'عمر']) expect(validName(name), name).toBe(name);
    expect(validName('  Ana ')).toBe('Ana');
    expect(validName('x'.repeat(20))).toBe('x'.repeat(20));
  });

  it('refuses a name that is empty, too long, or not a string', () => {
    for (const raw of ['', '   ', 'x'.repeat(21), 5, null, undefined, {}]) expect(validName(raw), String(raw)).toBeNull();
  });

  it('refuses control, bidi and invisible characters', () => {
    const bad = [
      'A\u0000na', 'Ana\u0007', 'A\u001bna', 'An\u007fa', 'A\u0085na', 'An\u009ba', 'A\nna',
      'Ana\u202e', '\u202aAna', 'A\u2066na', 'Ana\u2069',
      'Ana\u200e', 'Ana\u200f', 'Ana\u061c',
      'Ana\u200b', 'Ana\u2060', 'A\ufeffna', 'A\u200bna',
    ];
    for (const name of bad) expect(validName(name), JSON.stringify(name)).toBeNull();
  });
});
