// Nebula's search vocabulary (English and Polish, synonyms, inflections, negation) and the shipped
// map's agreement with the instruments this build has.
import { describe, expect, it } from 'vitest';
import data from '../data/nebula.json';
import { RES_PRESETS } from './resonator';
import { KEYS_CATALOG } from './keysCatalog';
import { fnv, fold, liveSoundsOf, parseQuery, rank, ROLES, SOURCES, staleness, TRAITS, type NebData, type NebSound } from './nebulaSearch';

const D = data as unknown as NebData;
const sounds = D.sounds;
// the engine's presets as the map has them (the engine-side test checks those against the engine)
const liveSounds = () => liveSoundsOf(sounds.filter(s => s.src === 'synth').map(s => s.name), sounds.filter(s => s.src === 'hybrid').map(s => s.name));
const label = (s: NebSound) => s.name;
const terms = (q: string) => {
  const p = parseQuery(q);
  return { want: p.want.map(x => `${x.kind}:${x.v}`), avoid: p.avoid.map(x => `${x.kind}:${x.v}`), unknown: p.unknown };
};
const top = (q: string, n = 5) => rank(sounds, parseQuery(q, w => sounds.some(s => fold(s.name).includes(w))), label).slice(0, n);
const tr = (s: NebSound, x: string) => (s.t ? s.t[TRAITS.indexOf(x as never)] : 0);

describe('Nebula vocabulary', () => {
  it('reads roles, traits and exclusions in English', () => {
    expect(terms('warm, soft keys with a little movement')).toEqual({ want: ['trait:warm', 'trait:soft', 'role:keys', 'trait:evolving'], avoid: [], unknown: [] });
    expect(terms('soft keys without bells')).toEqual({ want: ['trait:soft', 'role:keys'], avoid: ['role:bell'], unknown: [] });
    expect(terms('no bright or noisy, but deep').avoid).toEqual(['trait:bright', 'trait:noisy']);
    expect(terms('no bright or noisy, but deep').want).toEqual(['trait:deep']);
  });

  it('reads Polish with its endings and without diacritics', () => {
    expect(terms('ciepłe miękkie klawisze').want).toEqual(['trait:warm', 'trait:soft', 'role:keys']);
    expect(terms('cieple miekkie klawisze').want).toEqual(['trait:warm', 'trait:soft', 'role:keys']);
    expect(terms('pad bez dzwonków')).toEqual({ want: ['role:pad'], avoid: ['role:bell'], unknown: [] });
    expect(terms('głęboki bas, nie jasny')).toEqual({ want: ['trait:deep', 'role:bass'], avoid: ['trait:bright'], unknown: [] });
  });

  it('reports the words it does not understand instead of guessing', () => {
    expect(terms('nostalgic film score').unknown).toEqual(['nostalgic', 'film', 'score']);
    expect(terms('lo-fi keys').want).toEqual(['trait:noisy', 'role:keys']);
  });

  it('exclusions keep matching sounds out; a role filters; traits rank', () => {
    const hits = rank(sounds, parseQuery('keys without bells'), label);
    expect(hits.length).toBeGreaterThan(5);
    expect(hits.every(h => h.s.role !== 'bell')).toBe(true);
    expect(hits.every(h => h.s.role === 'keys' || h.s.roles?.includes('keys'))).toBe(true);
    expect(hits.every(h => tr(h.s, 'metallic') <= 80)).toBe(true);
    const bright = top('bright pluck');
    expect(bright.every(h => h.s.role === 'pluck' || h.s.roles?.includes('pluck'))).toBe(true);
    expect(bright.every(h => h.matched.includes('trait:bright'))).toBe(true);
    // a source asked for filters like a role: only Resonators, all of them
    const res = rank(sounds, parseQuery('resonator'), label);
    expect(res.length).toBe(sounds.filter(s => s.src === 'resonator').length);
    expect(res.every(h => h.s.src === 'resonator')).toBe(true);
  });

  it('finds sounds by name, even when the name word is also a descriptor', () => {
    expect(top('rhodes')[0]?.s.name.toLowerCase()).toContain('rhodes');
    // "soft" in "warm soft keys" is a descriptor first: the name alone does not win
    const keysSoft = top('warm soft keys').findIndex(h => h.s.id === 'synth/Keys Soft');
    expect(keysSoft === -1 || top('warm soft keys')[keysSoft].matched.includes('trait:warm') || keysSoft > 0).toBe(true);
  });
});

describe('the shipped map', () => {
  it('covers every factory sound of this build, with stable unique ids', () => {
    expect(staleness(D, liveSounds())).toBeNull();
    const ids = sounds.map(s => s.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const src of SOURCES) expect(D.coverage.find(c => c.source === src)?.total).toBeGreaterThan(0);
    expect(D.coverage.find(c => c.source === 'keys')?.total).toBe(KEYS_CATALOG.length);
    expect(D.coverage.find(c => c.source === 'resonator')?.total).toBe(RES_PRESETS.length);
  });

  it('hashes each Resonator preset as the generator did, and notices a changed one', () => {
    for (const p of RES_PRESETS) expect(sounds.find(s => s.id === `resonator/${p.name}`)?.def).toBe(fnv(JSON.stringify(p.state)));
    const live = liveSounds();
    live.set(`resonator/${RES_PRESETS[0].name}`, fnv(JSON.stringify({ ...RES_PRESETS[0].state, decay: 9 })));
    expect(staleness(D, live)).toMatch(/changed: resonator\//);
    live.set('synth/Brand New', null);
    expect(staleness(D, live)).toMatch(/new: synth\/Brand New/);
  });

  it('places every valid sound with five neighbours, flags the rest, and says how well the map keeps neighbours', () => {
    for (const s of sounds) {
      expect(ROLES).toContain(s.role);
      if (s.flag) { expect(s.x).toBeUndefined(); continue; }
      expect(s.x).toBeGreaterThanOrEqual(0); expect(s.x).toBeLessThanOrEqual(1);
      expect(s.nn).toHaveLength(5);
      expect(s.t).toHaveLength(TRAITS.length);
      for (const [id] of s.nn!) expect(sounds.some(o => o.id === id)).toBe(true);
      const ids = s.nn!.map(([id]) => id);
      expect(new Set(ids).size, `${s.id}: five different neighbours`).toBe(5);
      expect(ids, `${s.id} is not its own neighbour`).not.toContain(s.id);
    }
    expect(D.eval.knn5).toBeGreaterThan(D.eval.chance5 * 5);
  });

  it('FNV-1a matches the engine reference values', () => {
    expect(fnv('')).toBe('811c9dc5');
    expect(fnv('a')).toBe('e40c292c');
  });
});
