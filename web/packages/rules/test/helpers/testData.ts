// Test helper (C# counterpart: tests/Tactics.Rules.Tests/TestData.cs). Reads files from the repo's data/ folder.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

// this file is web/packages/rules/test/helpers; the repo root is five levels up
const DATA_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..', '..', 'data');

export function readData(...parts: string[]): string {
  return readFileSync(join(DATA_DIR, ...parts), 'utf8');
}
