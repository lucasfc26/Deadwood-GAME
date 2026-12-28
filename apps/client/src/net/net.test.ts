import { describe, expect, it } from 'vitest';
import { ServerClock } from './clock';
import { sendCommand, type Transport } from './socket';

const FAST = { timeoutMs: 5, retryDelayMs: 1 };
/** Each entry answers one request; an Error means the answer never came. */
function fake(answers: unknown[], connected = true) {
  const sent: { event: string; payload: { nonce: string } }[] = [];
  const tr: Transport = {
    connected,
    request: (event, payload) => {
      sent.push({ event, payload: payload as { nonce: string } });
      const a = answers.shift();
      return a instanceof Error ? Promise.reject(a) : Promise.resolve(a);
    },
    volatile: () => undefined,
  };
  return { tr, sent };
}

describe('sendCommand', () => {
  it('passes the answer through', async () => {
    const { tr, sent } = fake([{ ok: true, data: 7 }]);
    expect(await sendCommand(tr, 'vote:cast', { targetId: 'a' }, FAST)).toEqual({ ok: true, data: 7 });
    expect(sent[0]?.payload).toMatchObject({ targetId: 'a' });
  });
  it('retries a lost answer once, with the same nonce', async () => {
    const { tr, sent } = fake([new Error('timeout'), { ok: true }]);
    expect((await sendCommand(tr, 'x', {}, FAST)).ok).toBe(true);
    expect(sent).toHaveLength(2);
    expect(sent[1]?.payload.nonce).toBe(sent[0]?.payload.nonce);
  });
  it('gives up after two timeouts', async () => {
    const { tr, sent } = fake([new Error(), new Error(), { ok: true }]);
    expect(await sendCommand(tr, 'x', {}, FAST)).toEqual({ ok: false, error: { key: 'error.timeout' } });
    expect(sent).toHaveLength(2);
  });
  it('uses a new nonce for each command', async () => {
    const { tr, sent } = fake([{ ok: true }, { ok: true }]);
    await sendCommand(tr, 'x', {}, FAST);
    await sendCommand(tr, 'x', {}, FAST);
    expect(sent[0]?.payload.nonce).not.toBe(sent[1]?.payload.nonce);
  });
  it('fails cleanly when offline or when the answer makes no sense', async () => {
    expect(await sendCommand(fake([], false).tr, 'x', {}, FAST)).toEqual({ ok: false, error: { key: 'error.offline' } });
    expect(await sendCommand(fake(['??']).tr, 'x', {}, FAST)).toEqual({ ok: false, error: { key: 'error.unknown' } });
    expect(await sendCommand(fake([{ ok: false, error: 3 }]).tr, 'x', {}, FAST)).toEqual({ ok: false, error: { key: 'error.unknown' } });
    expect(await sendCommand(fake([{ ok: false, error: { key: 'room.full' } }]).tr, 'x', {}, FAST)).toEqual({ ok: false, error: { key: 'room.full' } });
  });
});

describe('ServerClock', () => {
  it('trusts the fastest message and ignores late ones', () => {
    let local = 1000;
    const clock = new ServerClock(() => local);
    expect(clock.synced).toBe(false);
    expect(clock.now()).toBe(1000);
    clock.observe(6000 - 80); // 80 ms on the way
    clock.observe(6000 - 20);
    expect(clock.now()).toBe(5980);
    local = 2000;
    clock.observe(7000 - 900);
    expect(Math.abs(clock.now() - 6980)).toBeLessThan(3);
  });
  it('follows a computer clock that jumps', () => {
    let local = 1000;
    const clock = new ServerClock(() => local);
    clock.observe(5000);
    local = 100000;
    clock.observe(6000);
    expect(clock.now()).toBe(6000);
  });
});
