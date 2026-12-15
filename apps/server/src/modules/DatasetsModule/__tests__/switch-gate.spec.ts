import { describe, expect, it, jest } from '@jest/globals';
import { EventEmitter } from 'node:events';
import { Logger } from '@nestjs/common';
import type { Request, Response } from 'express';
import { SwitchGate, switchGateMiddleware } from '../switch-gate';

// A switch of the active dataset closes the connection and opens it on
// another schema (issue #527): requests and the switch take turns

const tick = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));

describe('SwitchGate', () => {
  it('lets requests through while nothing is switched', async () => {
    const gate = new SwitchGate();
    await gate.enter();
    await gate.enter();
    expect(gate.busy).toBe(2);
    gate.leave();
    gate.leave();
    gate.leave();
    expect(gate.busy).toBe(0);
  });

  it('waits for the requests under way before the switch begins', async () => {
    const gate = new SwitchGate();
    const order: string[] = [];
    await gate.enter();
    await gate.enter();

    const held = gate.hold(async () => {
      order.push('switch');
      return 'done';
    });
    await tick();
    expect(order).toEqual([]);
    gate.leave();
    await tick();
    expect(order).toEqual([]);
    gate.leave();

    await expect(held).resolves.toEqual({ result: 'done', abandoned: 0 });
    expect(order).toEqual(['switch']);
  });

  it('holds the requests that arrive during the switch until it is over', async () => {
    const gate = new SwitchGate();
    const order: string[] = [];
    let finish!: () => void;

    const held = gate.hold(
      () =>
        new Promise<void>((resolve) => {
          finish = () => {
            order.push('switched');
            resolve();
          };
        }),
    );
    await tick();
    const arrived = gate.enter().then(() => order.push('request'));
    await tick();
    expect(order).toEqual([]);
    expect(gate.busy).toBe(0);

    finish();
    await held;
    await arrived;
    expect(order).toEqual(['switched', 'request']);
    expect(gate.busy).toBe(1);
  });

  it('goes ahead without a request that does not finish, and says how many it left behind', async () => {
    const gate = new SwitchGate();
    await gate.enter();

    await expect(gate.hold(async () => 'done', 20)).resolves.toEqual({ result: 'done', abandoned: 1 });
  });

  it('opens again when the switch fails', async () => {
    const gate = new SwitchGate();

    await expect(
      gate.hold(async () => {
        throw new Error('no connection');
      }),
    ).rejects.toThrow('no connection');
    await gate.enter();
    expect(gate.busy).toBe(1);
  });
});

describe('switchGateMiddleware', () => {
  it.each(['destroyed', 'writableFinished'] as const)(
    'does not retain a response that was already %s before middleware ran',
    async (state) => {
      const gate = new SwitchGate();
      const res = Object.assign(new EventEmitter(), { [state]: true });
      const next = jest.fn();
      switchGateMiddleware(gate)(
        { originalUrl: '/api/en/changes', method: 'GET' } as Request,
        res as unknown as Response,
        next,
      );
      await tick();
      expect(gate.busy).toBe(0);
      expect(next).not.toHaveBeenCalled();
    },
  );

  const call = (gate: SwitchGate, path: string, method = 'GET') => {
    const res = new EventEmitter();
    const next = jest.fn();
    switchGateMiddleware(gate)(
      { originalUrl: path, url: path, path, method } as Request,
      res as unknown as Response,
      next,
    );
    return { res, next };
  };

  it('counts a request in and, when its response closes, out', async () => {
    const gate = new SwitchGate();
    const { res, next } = call(gate, '/api/v1/words/lamp');
    await tick();
    expect(next).toHaveBeenCalledTimes(1);
    expect(gate.busy).toBe(1);

    res.emit('close');
    expect(gate.busy).toBe(0);
  });

  it('does not count the request that asks for the switch, nor make it wait', async () => {
    const gate = new SwitchGate();
    let finish!: () => void;
    const held = gate.hold(() => new Promise<void>((resolve) => (finish = resolve)));
    await tick();

    const apply = call(gate, '/api/en/datasets/wiktionary/reconciliation/plan/apply', 'POST');
    const other = call(gate, '/api/en/datasets');
    await tick();
    expect(apply.next).toHaveBeenCalledTimes(1);
    expect(other.next).not.toHaveBeenCalled();
    expect(gate.busy).toBe(0);

    finish();
    await held;
    await tick();
    expect(other.next).toHaveBeenCalledTimes(1);
  });

  it('releases a completed keep-alive response once, without waiting for its close', async () => {
    const gate = new SwitchGate();
    const first = call(gate, '/api/en/datasets');
    const second = call(gate, '/api/v1/meta');
    await tick();
    expect(gate.busy).toBe(2);
    first.res.emit('finish');
    expect(gate.busy).toBe(1);
    first.res.emit('close');
    expect(gate.busy).toBe(1);
    second.res.emit('finish');
    expect(gate.busy).toBe(0);
  });

  it('reports only pending request paths when draining times out', async () => {
    const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const gate = new SwitchGate();
    const completed = call(gate, '/api/en/changes');
    const pending = call(gate, '/api/v1/search?search=private-query');
    try {
      await tick();
      completed.res.emit('finish');
      await gate.hold(async () => undefined, 10);
      expect(warn).toHaveBeenCalledWith({
        message: 'Timed out waiting for dataset requests to finish',
        busy: 1,
        requests: [
          expect.objectContaining({ method: 'GET', path: '/api/v1/search', ageMs: expect.any(Number) }),
        ],
      });
      pending.res.emit('close');
      warn.mockClear();
      await gate.hold(async () => undefined, 10);
      expect(warn).not.toHaveBeenCalled();
    } finally {
      pending.res.emit('close');
      warn.mockRestore();
    }
  });

  it('does not count the publication request itself', async () => {
    const gate = new SwitchGate();
    const apply = call(gate, '/api/en/datasets/default/reconciliation/plan/apply', 'POST');
    await tick();
    expect(apply.next).toHaveBeenCalledTimes(1);
    expect(gate.busy).toBe(0);
  });

  it('forgets a client that gave up while it waited', async () => {
    const gate = new SwitchGate();
    let finish!: () => void;
    const held = gate.hold(() => new Promise<void>((resolve) => (finish = resolve)));
    await tick();
    const { res, next } = call(gate, '/api/v1/words/lamp');
    res.emit('close');

    finish();
    await held;
    await tick();
    expect(next).not.toHaveBeenCalled();
    expect(gate.busy).toBe(0);
  });

  it('keeps apply progress readable while publication holds the gate, without admitting dictionary reads', async () => {
    const gate = new SwitchGate();
    let release!: () => void;
    const held = gate.hold(
      () =>
        new Promise<void>((resolve) => {
          release = resolve;
        }),
    );
    await tick();
    const progress = call(gate, '/api/en/datasets/default/reconciliation/application');
    const start = call(gate, '/api/en/datasets/default/reconciliation/plan/apply/start', 'POST');
    const dictionary = call(gate, '/api/v1/words/test');
    const mutation = call(gate, '/api/en/datasets/default/reconciliation/application', 'POST');
    await tick();
    expect(progress.next).toHaveBeenCalledTimes(1);
    expect(start.next).toHaveBeenCalledTimes(1);
    expect(dictionary.next).not.toHaveBeenCalled();
    expect(mutation.next).not.toHaveBeenCalled();
    expect(gate.busy).toBe(0);
    release();
    await held;
    await tick();
    dictionary.res.emit('finish');
    mutation.res.emit('finish');
  });
});
