import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MockBackend } from '../api/mock';
import type { Fx, Id } from '../api/types';
import { syncEngine } from '../test/engine';
import { newFx } from '../lib/presets';

// Effects inside a Patcher (#679) are addressed by id like a slot's: the lookup finds them with their
// Patcher, edits go through `putFx` on the Patcher's insert, a type swap keeps the module's place and
// cables, and the slot-only gestures (a sidechain from another insert, a drag to another insert) leave
// them alone.
vi.mock('../ui/Confirm', () => ({ confirmUnsaved: async () => 'discard', confirmRecover: async () => 'later' }));
beforeAll(() => {
  const noop = () => {};
  const mem = new Map<string, string>();
  vi.stubGlobal('window', { addEventListener: noop, removeEventListener: noop, innerWidth: 1600, innerHeight: 900, setTimeout, setInterval, clearInterval, clearTimeout });
  vi.stubGlobal('localStorage', { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v), removeItem: (k: string) => void mem.delete(k) });
  vi.stubGlobal('document', { querySelector: () => null, activeElement: null });
  vi.stubGlobal('requestAnimationFrame', (f: () => void) => setTimeout(f, 0));
});

let mock: MockBackend;
let A: typeof import('./actions');
let store: typeof import('./store');
let edit: typeof import('./edit');
let sc: typeof import('./sidechain');
const sync = () => syncEngine(mock, store, edit);

beforeEach(async () => {
  vi.resetModules();
  const backend = await import('../api/backend');
  mock = (await backend.getBackend()) as MockBackend;
  edit = await import('./edit');
  A = await import('./actions');
  store = await import('./store');
  sc = await import('./sidechain');
  store.setS('catalog', await mock.fxCatalog());
  await sync();
});

/** A Patcher on the first non-master insert holding a Compressor wired From → Comp → To. */
async function patched(): Promise<{ ins: Id; owner: Id; comp: Id }> {
  const S = store.S;
  const ins = S.project.inserts[1].id;
  const owner = store.allocId();
  const pfx: Fx = { id: owner, type: 'patcher', bypass: false, preset: null, params: {} };
  await edit.commit([{ op: 'putFx', insertId: ins, fx: pfx }], 'add');
  await sync(); // a new Patcher takes the next id for its passthrough cable
  const comp = store.allocId(), a = store.allocId(), b = store.allocId();
  const cfx = newFx(S.catalog!, comp, 'comp', S.project.bpm);
  await edit.commit([{
    op: 'editPatch', patcherId: owner, changes: [
      { change: 'add', module: { fx: cfx, label: '', x: 0, y: 0 } },
      { change: 'connect', cable: { id: a, from: { kind: 'input' }, to: { kind: 'module', id: comp }, gain: 1, mute: false } },
      { change: 'connect', cable: { id: b, from: { kind: 'module', id: comp }, to: { kind: 'output' }, gain: 1, mute: false } },
    ],
  }], 'wire');
  await sync();
  return { ins, owner, comp };
}

const moduleOf = (owner: Id, id: Id) => store.findFx(owner)?.f.patch?.modules.find(m => m.fx.id === id);

describe('effects inside a Patcher', () => {
  it('are found with their Patcher and the insert it sits on', async () => {
    const { ins, owner, comp } = await patched();
    const ff = store.findFx(comp)!;
    expect(ff.m.id).toBe(ins);
    expect(ff.owner?.id).toBe(owner);
    expect(ff.f.type).toBe('comp');
    expect(store.findFx(owner)?.owner).toBeUndefined();
    expect(store.findFx(987654)).toBeNull();
  });

  it('take edits by id (bypass, preset) on the Patcher’s insert', async () => {
    const { owner, comp } = await patched();
    A.toggleBypass(comp);
    await sync();
    expect(moduleOf(owner, comp)?.fx.bypass).toBe(true);
    A.loadPreset(comp, 1);
    await sync();
    expect(moduleOf(owner, comp)?.fx.preset).toBe(1);
  });

  it('swap type in place: same position and cables, a fresh id', async () => {
    const { owner, comp } = await patched();
    A.swapFxType(comp, 'fet');
    await sync();
    const g = store.findFx(owner)!.f.patch!;
    expect(g.modules.length).toBe(1);
    const now = g.modules[0].fx;
    expect(now.type).toBe('fet');
    expect(now.id).not.toBe(comp);
    expect(g.cables.filter(c => (c.to.kind === 'module' && c.to.id === now.id) || (c.from.kind === 'module' && c.from.id === now.id)).length).toBe(2);
    expect(store.S.project.inserts.some(m => m.fx.some(f => f.type === 'fet'))).toBe(false);
  });

  it('take no sidechain from another insert and do not drag to another insert', async () => {
    const { owner, comp } = await patched();
    expect(sc.keyMenu(comp)).toEqual([]);
    const other = store.S.project.inserts[2].id;
    await sc.setKey(comp, other);
    await sync();
    expect(moduleOf(owner, comp)?.fx.key ?? null).toBeNull();
    const before = structuredClone(store.S.project.inserts.map(m => m.fx.map(f => f.id)));
    expect(await A.moveFxTo([comp], other, false)).toBeUndefined();
    expect(store.S.project.inserts.map(m => m.fx.map(f => f.id))).toEqual(before);
  });
});
