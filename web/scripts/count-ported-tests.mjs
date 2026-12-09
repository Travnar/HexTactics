// Compares the xUnit cases of each C# test project with its ported vitest cases: tests/Tactics.Rules.Tests with
// web/packages/rules/test, and tests/Tactics.Ai.Tests with web/packages/ai/test, and the LobbyTests of tests/Tactics.Net.Tests with web/packages/lobby/test
// (its other classes are `notApplicable`: printed with their reason and left out of both totals).
//
// C#: each [Fact] counts 1 and each [InlineData] row counts 1, attributed to the enclosing test class.
// TS: each `it(` counts 1 and each `it.each([...])` counts one per row of its table, attributed to the enclosing
// top-level `describe('<C# class>')`. An `it.todo` counts as a ported case but is also reported as pending, and fails the run unless listed in the project's `pendingTodo`. Not counted: tests or describes named with the `[web] ` prefix (tests this port
// adds), and each project's excluded files below, which are not ports of C# test classes.
//
// Prints both totals per project and, for each C# file whose counts differ, the per-class comparison. Exits 1 if, in
// either project, the totals differ or any class differs (so a shortfall in one class can't hide behind extras in another).
// Usage (from web/): node scripts/count-ported-tests.mjs
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const repo = join(here, '..', '..');

const PROJECTS = [
  {
    name: 'Tactics.Rules.Tests',
    csDir: join(repo, 'tests', 'Tactics.Rules.Tests'),
    tsDir: join(here, '..', 'packages', 'rules', 'test'),
    /** Files that port no C# test class: number-semantics checks and the replay parity test. */
    excludedTs: new Set(['numbers.test.ts', 'replay.test.ts']),
    pendingCs: new Set(),
  },
  {
    name: 'Tactics.Ai.Tests',
    csDir: join(repo, 'tests', 'Tactics.Ai.Tests'),
    tsDir: join(here, '..', 'packages', 'ai', 'test'),
    /** The AI replay parity test ports no C# test class. */
    excludedTs: new Set(['aiReplay.test.ts']),
    /** C# classes not ported yet, left out of both totals and listed as pending (each must be a class in the C# project). */
    pendingCs: new Set(),
  },
  {
    name: 'Tactics.Net.Tests',
    csDir: join(repo, 'tests', 'Tactics.Net.Tests'),
    tsDir: join(here, '..', 'packages', 'lobby', 'test'),
    excludedTs: new Set(),
    pendingCs: new Set(),
    /** C# classes with no port, each with why: printed as "not ported: <reason>" and left out of both totals. */
    notApplicable: new Map([
      ['HashTests', 'lockstep wire replaced by the server-held design (spec section 5)'],
      ['WireTests', 'lockstep wire replaced by the server-held design (spec section 5)'],
      ['SessionTests', 'the host/client lockstep session is replaced by apps/server; the cases that still apply are ported as named server tests in Tasks 3-7'],
    ]),
    /** it.todo names allowed to stay pending, with why. Task 2 empties this. */
    pendingTodo: new Map([
      ['LobbyMessages_RoundTrip', 'wire codec arrives in Task 2'],
      ['Lobby_RoundTripsRules', 'wire codec arrives in Task 2'],
      ['Lobby_RoundTripsTurnDraft', 'wire codec arrives in Task 2'],
    ]),
  },
];

// ---------- C# ----------

/** class name -> { file, count } */
function countCs(csDir) {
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
  return csClasses;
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
function countTs(tsDir, excludedTs, todos) {
  const tsClasses = new Map();
  const add = (cls, file, n) => {
    const entry = tsClasses.get(cls) ?? { files: new Set(), count: 0 };
    entry.files.add(file);
    entry.count += n;
    tsClasses.set(cls, entry);
  };

  for (const file of readdirSync(tsDir).filter((f) => f.endsWith('.test.ts') && !excludedTs.has(f)).sort()) {
    const src = readFileSync(join(tsDir, file), 'utf8');
    const token = /^(\s*)(describe|it\.each|it\.todo|it)\(/gm;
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
      if (m[2] === 'it.todo') todos.push(name);
      add(describeName, file, rows);
    }
  }
  return tsClasses;
}

// ---------- compare ----------

/** Prints one project's comparison; returns true if it matches class for class. */
function compare({ name, csDir, tsDir, excludedTs, pendingCs, notApplicable = new Map(), pendingTodo = new Map() }) {
  const csClasses = countCs(csDir);
  for (const [cls, reason] of notApplicable) {
    if (!csClasses.has(cls)) throw new Error(`${name}: notApplicable names '${cls}', which is not a class in ${csDir}`);
    csClasses.delete(cls);
    console.log(`${name}: ${cls}: not ported: ${reason}`);
  }
  for (const cls of pendingCs) {
    if (!csClasses.has(cls)) throw new Error(`${name}: pendingCs names '${cls}', which is not a class in ${csDir}`);
    csClasses.delete(cls);
  }
  const todos = [];
  const tsClasses = countTs(tsDir, excludedTs, todos);

  const total = (m) => [...m.values()].reduce((sum, e) => sum + e.count, 0);
  const csTotal = total(csClasses);
  const tsTotal = total(tsClasses);
  console.log(`${name}:`);
  console.log(`  C# xUnit cases (each [Fact] and [InlineData] row): ${csTotal}`);
  console.log(`  Ported vitest cases (each it and it.each row, without [web] tests):  ${tsTotal}`);
  if (pendingCs.size > 0) console.log(`  Pending C# classes, not counted: ${[...pendingCs].join(', ')}`);

  const byFile = new Map();
  for (const [cls, e] of csClasses) byFile.set(e.file, [...(byFile.get(e.file) ?? []), cls]);
  const lines = [];
  for (const [file, classes] of [...byFile].sort()) {
    const rows = classes.map((cls) => [cls, csClasses.get(cls).count, tsClasses.get(cls)?.count ?? 0]);
    if (rows.some(([, cs, ts]) => cs !== ts))
      for (const [cls, cs, ts] of rows) lines.push(`    ${file} ${cls}: C# ${cs}, TS ${ts}`);
  }
  for (const [cls, e] of tsClasses)
    if (!csClasses.has(cls)) lines.push(`    (no C# class) ${cls} in ${[...e.files].join(', ')}: TS ${e.count}`);
  if (lines.length > 0) {
    console.log('  Differences:');
    for (const l of lines) console.log(l);
  }
  console.log(`${name}: ${tsTotal}/${csTotal}`);
  console.log(`  ${todos.length} todo (pending)${todos.length > 0 ? `: ${todos.map((t) => `${t} (${pendingTodo.get(t) ?? 'NOT ALLOWED'})`).join(', ')}` : ''}`);
  const stray = todos.filter((t) => !pendingTodo.has(t));
  if (stray.length > 0) {
    console.log(`FAIL: the ${name} project has todo cases not listed in pendingTodo: ${stray.join(', ')}.`);
    return false;
  }
  if (csTotal !== tsTotal) {
    console.log(`FAIL: the ${name} totals differ.`);
    return false;
  }
  if (lines.length > 0) {
    console.log(`FAIL: the ${name} totals match, but some classes differ.`);
    return false;
  }
  return true;
}

let ok = true;
for (const project of PROJECTS) ok = compare(project) && ok;
if (!ok) process.exit(1);
console.log('OK: every C# test class is ported case for case.');
