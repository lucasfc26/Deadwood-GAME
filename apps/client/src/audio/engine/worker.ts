/** Synthesis off the main thread: a frame of the game must never wait for a banjo. */
import { bake, type BakeReply, type BakeRequest } from './bake';

/** The DOM lib types `self` as a window; this is the part of a dedicated worker we use. */
interface Scope {
  onmessage: ((e: MessageEvent<BakeRequest>) => void) | null;
  postMessage(reply: BakeReply, transfer: Transferable[]): void;
}
const scope = self as unknown as Scope;
scope.onmessage = (e) => {
  const { key, job, rate } = e.data;
  const channels = bake(job, rate);
  scope.postMessage({ key, channels }, channels.map((c) => c.buffer as ArrayBuffer));
};
