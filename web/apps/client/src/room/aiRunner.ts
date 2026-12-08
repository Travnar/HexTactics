// Runs the computer seats. `WorkerAiRunner` does it in a Web Worker (the game); `InlineAiRunner` on the calling thread
// (tests and tools). Both answer asynchronously, so the room treats them alike.
import {
  type Command, type DraftSession, type DraftStyle, type GameState, type PlayerId, type UnitCard,
} from '@shackle/rules';
import { AiCore, type AiReply, type AiRequest } from './aiCore';

export interface AiRunner {
  /** Registers a game's seed: its agents are seeded `seed * 10n + seat`. Call before `decide` for that game. */
  startGame(gameId: number, seed: bigint): void;
  /** Forgets a game's agents. */
  endGame(gameId: number): void;
  /** A computer seat's command, decided only from that seat's view. */
  decide(gameId: number, view: GameState, seat: PlayerId): Promise<Command>;
  /** A computer seat's turn-draft pick, or null to pass. */
  draftPick(gameId: number, session: DraftSession, seat: number, seed: bigint): Promise<string | null>;
  /** A computer seat's army under the budget and its start-zone size. */
  chooseArmy(
    cards: ReadonlyMap<string, UnitCard>, budget: number, zoneSize: number, seed: bigint, style: DraftStyle,
  ): Promise<readonly string[]>;
  dispose(): void;
}

/** Calls `@shackle/ai` directly, answering on a later microtask. */
export class InlineAiRunner implements AiRunner {
  private core = new AiCore();

  startGame(gameId: number, seed: bigint): void { this.core.startGame(gameId, seed); }
  endGame(gameId: number): void { this.core.endGame(gameId); }

  decide(gameId: number, view: GameState, seat: PlayerId): Promise<Command> {
    return Promise.resolve().then(() => this.core.decide(gameId, view, seat));
  }

  draftPick(_gameId: number, session: DraftSession, seat: number, seed: bigint): Promise<string | null> {
    return Promise.resolve().then(() => this.core.draftPick(session, seat, seed));
  }

  chooseArmy(
    cards: ReadonlyMap<string, UnitCard>, budget: number, zoneSize: number, seed: bigint, style: DraftStyle,
  ): Promise<readonly string[]> {
    return Promise.resolve().then(() => this.core.chooseArmy(cards, budget, zoneSize, seed, style));
  }

  dispose(): void { this.core = new AiCore(); }
}

/** A request without its id (the runner numbers them). */
type AiRequestBody<R = AiRequest> = R extends AiRequest ? Omit<R, 'id'> : never;

type Pending = { resolve: (v: unknown) => void; reject: (e: Error) => void };

/** Runs the AI in `aiWorker.ts`. One worker per runner; requests are answered in order. */
export class WorkerAiRunner implements AiRunner {
  private readonly worker: Worker;
  private readonly pending = new Map<number, Pending>();
  private nextId = 1;
  private disposed = false;
  /** Set when the worker failed to load or a reply couldn't be read: every later request fails at once. */
  private failure: Error | null = null;

  constructor() {
    this.worker = new Worker(new URL('./aiWorker.ts', import.meta.url), { type: 'module' });
    this.worker.onmessage = (e: MessageEvent<AiReply>) => {
      const r = e.data;
      const p = this.pending.get(r.id);
      if (p === undefined) return;
      this.pending.delete(r.id);
      if (r.ok) p.resolve(r.value);
      else p.reject(new Error(r.error));
    };
    this.worker.onerror = (e: ErrorEvent) => this.failAll(new Error(`AI worker failed: ${e.message}`));
    this.worker.onmessageerror = () => this.failAll(new Error('AI worker failed: a reply could not be read.'));
  }

  /** The worker is unusable: reject what is waiting and everything asked later. */
  private failAll(error: Error): void {
    this.failure ??= error;
    for (const p of this.pending.values()) p.reject(error);
    this.pending.clear();
  }

  private request<T>(r: AiRequestBody): Promise<T> {
    if (this.disposed) return Promise.reject(new Error('The AI runner was disposed.'));
    if (this.failure !== null) return Promise.reject(this.failure);
    const id = this.nextId++;
    return new Promise<T>((resolve, reject) => {
      this.pending.set(id, { resolve: resolve as (v: unknown) => void, reject });
      this.worker.postMessage({ ...r, id } as AiRequest);
    });
  }

  startGame(gameId: number, seed: bigint): void {
    void this.request({ op: 'startGame', gameId, seed }).catch(() => {});
  }

  endGame(gameId: number): void {
    void this.request({ op: 'endGame', gameId }).catch(() => {});
  }

  decide(gameId: number, view: GameState, seat: PlayerId): Promise<Command> {
    return this.request<Command>({ op: 'decide', gameId, view, seat });
  }

  draftPick(gameId: number, session: DraftSession, seat: number, seed: bigint): Promise<string | null> {
    return this.request<string | null>({ op: 'draftPick', gameId, session, seat, seed });
  }

  chooseArmy(
    cards: ReadonlyMap<string, UnitCard>, budget: number, zoneSize: number, seed: bigint, style: DraftStyle,
  ): Promise<readonly string[]> {
    return this.request<readonly string[]>({ op: 'chooseArmy', cards, budget, zoneSize, seed, style });
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.worker.terminate();
    const error = new Error('The AI runner was disposed.');
    for (const p of this.pending.values()) p.reject(error);
    this.pending.clear();
  }
}
