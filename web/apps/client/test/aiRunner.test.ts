import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { WorkerAiRunner } from '../src/room/aiRunner';

/** A stand-in for the browser's Worker: records what it is sent; the test raises its events. */
class FakeWorker {
  static last: FakeWorker | null = null;
  onmessage: ((e: MessageEvent) => void) | null = null;
  onerror: ((e: ErrorEvent) => void) | null = null;
  onmessageerror: ((e: MessageEvent) => void) | null = null;
  readonly posted: unknown[] = [];
  constructor() { FakeWorker.last = this; }
  postMessage(m: unknown): void { this.posted.push(m); }
  terminate(): void {}
}

const real = (globalThis as { Worker?: unknown }).Worker;
beforeEach(() => { (globalThis as { Worker?: unknown }).Worker = FakeWorker; });
afterEach(() => { (globalThis as { Worker?: unknown }).Worker = real; });

describe('WorkerAiRunner', () => {
  it('rejects later requests at once after the worker fails to load', async () => {
    const runner = new WorkerAiRunner();
    const w = FakeWorker.last!;
    const early = runner.draftPick(1, null as never, 0, 1n);
    w.onerror!({ message: 'load failed' } as ErrorEvent);
    await expect(early).rejects.toThrow('load failed');
    const sentBefore = w.posted.length;
    await expect(runner.draftPick(1, null as never, 0, 1n)).rejects.toThrow('load failed');
    expect(w.posted.length).toBe(sentBefore);
  });

  it('treats a message error like a load failure', async () => {
    const runner = new WorkerAiRunner();
    const w = FakeWorker.last!;
    const early = runner.draftPick(1, null as never, 0, 1n);
    w.onmessageerror!({} as MessageEvent);
    await expect(early).rejects.toThrow();
    await expect(runner.draftPick(1, null as never, 0, 1n)).rejects.toThrow();
  });
});
