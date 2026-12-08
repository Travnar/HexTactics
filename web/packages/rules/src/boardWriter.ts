// Ported from src/Tactics.Rules/BoardWriter.cs. Writes a board as map JSON that loadBoard reads back. The rows cover the
// smallest odd-r offset rectangle holding every tile ('.' marks holes). Coordinates are normalized, not preserved: the
// written rectangle starts at offset (0,0). A board whose top tile sits on an odd row is written with one blank row above it.
import type { Board } from './board';
import { COFFER_LETTER, featureLetter, shrineLetter, terrainLetter } from './boardLoader';
import { fromOffsetOddR, hexKey, toOffsetOddR } from './hex';

/** System.Text.Json's default string escaping: ASCII-only output, HTML-sensitive characters as \uXXXX. */
function jsonString(s: string): string {
  let out = '"';
  for (let i = 0; i < s.length; i++) {
    const ch = s[i]!;
    const code = s.charCodeAt(i);
    if (ch === '"') out += '\\"';
    else if (ch === '\\') out += '\\\\';
    else if (ch === '\n') out += '\\n';
    else if (ch === '\r') out += '\\r';
    else if (ch === '\t') out += '\\t';
    else if (ch === '\b') out += '\\b';
    else if (ch === '\f') out += '\\f';
    else if (code < 0x20 || code > 0x7e || '<>&\'+`'.includes(ch))
      out += '\\u' + code.toString(16).toUpperCase().padStart(4, '0');
    else out += ch;
  }
  return out + '"';
}

function appendRows(key: string, rows: string[]): string {
  let sb = ` "${key}": [\n`;
  for (let i = 0; i < rows.length; i++) sb += `  "${rows[i]}${i + 1 < rows.length ? '",\n' : '"\n'}`;
  return sb + ' ]';
}

export function boardToJson(board: Board): string {
  if (board.tiles.size === 0) throw new Error('Board has no tiles.');

  let minCol = Infinity;
  let maxCol = -Infinity;
  let minRow = Infinity;
  let maxRow = -Infinity;
  for (const t of board.tiles.values()) {
    const [col, row] = toOffsetOddR(t.hex);
    minCol = Math.min(minCol, col);
    maxCol = Math.max(maxCol, col);
    minRow = Math.min(minRow, row);
    maxRow = Math.max(maxRow, row);
  }
  minRow -= minRow & 1; // keep row parity so shifting rows does not reshape the board
  const width = maxCol - minCol + 1;
  const height = maxRow - minRow + 1;

  const heights: string[] = [];
  const terrain: string[] = [];
  const features: string[] = [];
  const shrines: string[] = [];
  for (let r = 0; r < height; r++) {
    let hs = '';
    let ts = '';
    let fs = '';
    let ss = '';
    for (let c = 0; c < width; c++) {
      const tile = board.tiles.get(hexKey(fromOffsetOddR(c + minCol, r + minRow)));
      if (tile !== undefined) {
        hs += String.fromCharCode(48 + tile.height);
        ts += terrainLetter(tile.terrain);
        fs += featureLetter(tile.feature);
        ss += tile.coffer ? COFFER_LETTER : shrineLetter(tile.shrine);
      } else {
        hs += '.';
        ts += '.';
        fs += '.';
        ss += '.';
      }
    }
    heights.push(hs);
    terrain.push(ts);
    features.push(fs);
    shrines.push(ss);
  }

  const tiles = [...board.tiles.values()];
  let sb = '{\n';
  sb += ` "name": ${jsonString(board.name)},\n`;
  sb += appendRows('heights', heights) + ',\n';
  sb += appendRows('terrain', terrain) + ',\n';
  if (tiles.some((t) => t.feature !== 'None')) sb += appendRows('features', features) + ',\n';
  if (tiles.some((t) => t.shrine !== 'None' || t.coffer)) sb += appendRows('shrines', shrines) + ',\n';
  sb += ' "startZones": [';
  for (let z = 0; z < board.startZones.length; z++) {
    sb += z === 0 ? '\n  [' : ',\n  [';
    sb += board.startZones[z]!
      .map((h) => {
        const [col, row] = toOffsetOddR(h);
        return `[${col - minCol},${row - minRow}]`;
      })
      .join(',');
    sb += ']';
  }
  sb += board.startZones.length === 0 ? ']\n' : '\n ]\n';
  sb += '}\n';
  return sb;
}
