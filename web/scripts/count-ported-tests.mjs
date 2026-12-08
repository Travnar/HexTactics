// Compares the xUnit cases under tests/Tactics.Rules.Tests with the ported vitest cases in web/packages/rules/test.
//
// C#: each [Fact] counts 1 and each [InlineData] row counts 1, attributed to the enclosing test class.
// TS: each `it(` counts 1 and each `it.each([...])` counts one per row of its table, attributed to the enclosing
// top-level `describe('<C# class>')`. Not counted: tests or describes named with the `[web] ` prefix (tests this port
// adds), and the files below, which are not ports of C# test classes.
//
// Prints both totals and, for each C# file whose counts differ, the per-class comparison. Exits 1 if the totals differ or
// any class differs (so a shortfall in one class can't hide behind extras in another).
// Usage (from web/): node scripts/count-ported-tests.mjs
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const csDir = join(here, '..', '..', 'tests', 'Tactics.Rules.Tests');
const tsDir = join(here, '..', 'packages', 'rules', 'test');

/** Files that port no C# test class: number-semantics checks and the replay parity test. */
const EXCLUDED_TS = new Set(['numbers.test.ts', 'replay.test.ts']);

// ---------- C# ----------

/** class name -> { file, count } */
const csClasses = new Map();
for (const file of readdirSync(csDir).filter((f) => f.endsWith('.cs')).sort()) {
  let current = null;
  for (const line of readFileSync(join(csDir, file), 'utf8').split(/\r?\n/)) {
    const cls = /^\s*(?:public|internal)?\s*(?:static\s+|sealed\s+)*class\s+(\w+)/.exec(line);
    if (cls) current = cls[1];
    const cases = (line.match(/^\s*\[(Fact|InlineData)\b/) ? 1 : 0);
    if (cases === 0) continue;
    if (current === null) throw new Error(`${file}: a test outside any class: ${line.trim()}`);
    const entry = csClasses.get(current) ?? { file, count: 0 };
    entry.count += cases;
    csClasses.set(current, entry);
  }
}

// ---------- TS ----------

/** Reads a JS string literal starting at `i` (a quote); returns [text, index after it]. */
function readString(src, i) {
  const quote = src[i];
  let out = '';
  let j = i + 1;
  while (j < src.length && src[j] !== quote) {
    if (src[j] === '\\') {
      out += src[j + 1];
      j += 2;
    } else out += src[j++];
  }
  return [out, j + 1];
}

/** Counts the top-level elements of the array literal whose `[` is at `i`; returns [count, index after `]`]. */
function countArray(src, i) {
  let depth = 0;
  let count = 0;
  let sawElement = false;
  for (let j = i; j < src.length; j++) {
    const ch = src[j];
    if (ch === "'" || ch === '"' || ch === '`') {
      j = readString(src, j)[1] - 1;
      if (depth === 1) sawElement = true;
      continue;
    }
    if (ch === '/' && src[j + 1] === '/') {
      j = src.indexOf('\n', j);
      continue;
    }
    if (ch === '[' || ch === '(' || ch === '{') {
      if (depth === 1) sawElement = true;
      depth++;
    } else if (ch === ']' || ch === ')' || ch === '}') {
      depth--;
      if (depth === 0) return [count + (sawElement ? 1 : 0), j + 1];
    } else if (ch === ',' && depth === 1) {
      if (sawElement) count++;
      sawElement = false;
    } else if (depth === 1 && !/\s/.test(ch)) sawElement = true;
  }
  throw new Error('unterminated array');
}

/** class (describe) name -> { files, count } */
const tsClasses = new Map();
const add = (cls, file, n) => {
  const entry = tsClasses.get(cls) ?? { files: new Set(), count: 0 };
  entry.files.add(file);
  entry.count += n;
  tsClasses.set(cls, entry);
};

for (const file of readdirSync(tsDir).filter((f) => f.endsWith('.test.ts') && !EXCLUDED_TS.has(f)).sort()) {
  const src = readFileSync(join(tsDir, file), 'utf8');
  const token = /^(\s*)(describe|it\.each|it)\(/gm;
  let describeName = null;
  let m;
  while ((m = token.exec(src)) !== null) {
    let i = m.index + m[0].length;
    if (m[2] === 'describe') {
      [describeName] = readString(src, i);
      continue;
    }
    let rows = 1;
    if (m[2] === 'it.each') {
      [rows, i] = countArray(src, i);
      i = src.indexOf('(', i) + 1; // the `)(` before the test name
    }
    const [name] = readString(src, i);
    if (describeName === null) throw new Error(`${file}: a test outside any describe: ${name}`);
    if (describeName.startsWith('[web] ') || name.startsWith('[web] ')) continue;
    add(describeName, file, rows);
  }
}

// ---------- compare ----------

const total = (m) => [...m.values()].reduce((sum, e) => sum + e.count, 0);
const csTotal = total(csClasses);
const tsTotal = total(tsClasses);
console.log(`C# xUnit cases (each [Fact] and [InlineData] row): ${csTotal}`);
console.log(`Ported vitest cases (each it and it.each row, without [web] tests):  ${tsTotal}`);

const byFile = new Map();
for (const [cls, e] of csClasses) byFile.set(e.file, [...(byFile.get(e.file) ?? []), cls]);
const lines = [];
for (const [file, classes] of [...byFile].sort()) {
  const rows = classes.map((cls) => [cls, csClasses.get(cls).count, tsClasses.get(cls)?.count ?? 0]);
  if (rows.some(([, cs, ts]) => cs !== ts))
    for (const [cls, cs, ts] of rows) lines.push(`  ${file} ${cls}: C# ${cs}, TS ${ts}`);
}
for (const [cls, e] of tsClasses)
  if (!csClasses.has(cls)) lines.push(`  (no C# class) ${cls} in ${[...e.files].join(', ')}: TS ${e.count}`);
if (lines.length > 0) {
  console.log('Differences:');
  for (const l of lines) console.log(l);
}
if (csTotal !== tsTotal) {
  console.log('FAIL: the totals differ.');
  process.exit(1);
}
if (lines.length > 0) {
  console.log('FAIL: the totals match, but some classes differ.');
  process.exit(1);
}
console.log('OK: every C# test class is ported case for case.');
