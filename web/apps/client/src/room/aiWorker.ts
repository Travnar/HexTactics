// The Web Worker that runs the computer opponent off the main thread. Structured clone carries the Maps, Sets and
// bigints of a GameState, so requests need no codec.
import { AiCore, type AiReply, type AiRequest, handleAiRequest } from './aiCore';

type WorkerScope = { onmessage: ((e: MessageEvent<AiRequest>) => void) | null; postMessage(m: AiReply): void };
const scope = self as unknown as WorkerScope;
const core = new AiCore();

scope.onmessage = (e) => {
  scope.postMessage(handleAiRequest(core, e.data));
};
