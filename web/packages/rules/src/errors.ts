// Ported from the C# System.FormatException used by BoardLoader.cs (and the card/army loaders).

/** Thrown for malformed map, card or army data; `name` is the C# exception type. */
export class FormatException extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'FormatException';
  }
}
