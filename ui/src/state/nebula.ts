// Nebula (issue #569): find a factory sound by how it sounds and hear it play the selected
// channel's notes before keeping it. The map (ui/src/data/nebula.json) is measured offline by
// `node scripts/nebula-data.mjs`; here it is joined with the instruments this build has, checked
// for drift, searched, and auditioned through `soundAudition` (an offline render on the preview
// voice: nothing in the project changes, no undo step, until Add channel or Replace).
import { createStore } from '../lib/reactive';
import { be } from '../api/backend';
import type { Id, SoundAuditionResult, SoundFallback, SoundMode } from '../api/types';
import { t, tName } from '../lib/i18n';
import { keysInstrument } from '../lib/keysCatalog';
import { fold, liveSoundsOf, parseQuery, rank, staleness, type Hit, type NebData, type NebSound, type Role, type Source } from '../lib/nebulaSearch';
export { fnv, staleness, type NebData } from '../lib/nebulaSearch';
import { addPicked, automationLostOnReplace, chanById, curPat, pickedChannel, replaceChannel, type InstrumentPick } from './pattern';
import { stop } from './actions';
import { S } from './store';
import { say, U } from './ui';

export type NebStatus =
  | { kind: 'idle' }
  | { kind: 'rendering'; id: string }
  | { kind: 'playing'; id: string; r: SoundAuditionResult; ms: number }
  | { kind: 'error'; id: string; msg: string };

interface NebState {
  open: boolean;
  data: NebData | null;
  /** Why the map cannot be trusted for this build (then only the list shows). */
  stale: string | null;
  q: string;
  role: Role | null;
  src: Source | 'all';
  favsOnly: boolean;
  favs: string[];
  sel: string | null;
  mode: SoundMode;
  /** The channel whose notes play and that Replace swaps (null: none, Add only). */
  target: Id | null;
  status: NebStatus;
  /** Replace was asked and would orphan automation: the warning is showing. */
  confirm: boolean;
  /** Map zoom and pan: the centre in map units (0..1) and the zoom factor. */
  view: { cx: number; cy: number; k: number };
}

const FAVS = 'wave.nebula.favs';
const readFavs = (): string[] => { try { const v = JSON.parse(localStorage.getItem(FAVS) ?? '[]'); return Array.isArray(v) ? v.filter(x => typeof x === 'string') : []; } catch { return []; } };

const [st, setSt] = createStore<NebState>({
  open: false, data: null, stale: null, q: '', role: null, src: 'all', favsOnly: false, favs: [], sel: null, mode: 'pattern', target: null,
  status: { kind: 'idle' }, confirm: false, view: { cx: 0.5, cy: 0.5, k: 1 },
});
export const NEB = st;

/** The sounds this build can make (the synth and Hybrid presets come with the engine's catalog). */
export const liveSounds = () => liveSoundsOf((S.catalog?.synth.presets ?? []).map(p => p.name), (S.catalog?.hybrid?.presets ?? []).map(p => p.name));

/** A sound's name as its own menus show it. */
export function soundName(s: Pick<NebSound, 'id' | 'src' | 'name'>): string {
  if (s.src === 'keys') return keysInstrument(s.id.slice(5))?.name ?? s.name;
  if (s.src === 'musicbox') return t('d.neb.src.musicbox');
  if (s.src === 'resonator') return s.name;
  return tName(s.name);
}

/** What Add channel / Replace make for a sound. */
export function pickOf(s: Pick<NebSound, 'id' | 'src' | 'name'>): InstrumentPick {
  switch (s.src) {
    case 'synth': return { kind: 'synth', preset: s.name };
    case 'hybrid': return { kind: 'hybrid', preset: s.name };
    case 'keys': return { kind: 'keys', instrument: s.id.slice(5) };
    case 'resonator': return { kind: 'resonator', preset: s.name };
    case 'musicbox': return { kind: 'musicbox' };
  }
}

export const soundById = (id: string | null) => (id ? st.data?.sounds.find(s => s.id === id) ?? null : null);

/** The sounds the search, the role chip, the instrument filter and favourites leave, best first. */
export function results(): { hits: Hit[]; unknown: string[] } {
  const d = st.data; if (!d) return { hits: [], unknown: [] };
  const names = d.sounds.map(s => fold(`${soundName(s)} ${s.name} ${s.cat}`));
  const parsed = parseQuery(st.q, w => names.some(n => n.includes(w)));
  let pool = d.sounds.filter(s => (st.src === 'all' || s.src === st.src) && (!st.role || s.role === st.role || s.roles?.includes(st.role)) && (!st.favsOnly || st.favs.includes(s.id)));
  if (!st.q.trim()) {
    pool = [...pool].sort((a, b) => soundName(a).localeCompare(soundName(b)));
    return { hits: pool.map(s => ({ s, score: 0, matched: [] })), unknown: [] };
  }
  return { hits: rank(pool, parsed, soundName), unknown: parsed.unknown };
}

/** Opens Nebula. `replace`: the channel the Replace menu was opened on (else the selected one). */
export async function openNebula(replace?: Id) {
  // any channel, as the Replace menu: a sampler can become an instrument and keep its notes
  const target = replace ?? (chanById(U.selCh ?? -1) ? U.selCh! : null);
  setSt({ open: true, target, sel: null, confirm: false, favs: readFavs(), status: { kind: 'idle' } });
  // auditions start from silence: the song or a pattern playing would double the notes
  if (U.playing || U.patPlaying) { await stop(); say(t('d.neb.stopped')); }
  if (!st.data) {
    const data = (await import('../data/nebula.json')).default as unknown as NebData;
    setSt({ data, stale: staleness(data, liveSounds()) });
  } else setSt('stale', staleness(st.data, liveSounds()));
}

export function closeNebula() {
  stopAudition();
  setSt({ open: false, confirm: false });
}

let seq = 0;
let timer: ReturnType<typeof setTimeout> | undefined;

/** Selects a sound and hears it. `soon`: from the arrow keys, which may pass many sounds quickly (the last one wins). */
export function selectSound(id: string | null, hear = true, soon = false) {
  setSt({ sel: id, confirm: false });
  clearTimeout(timer);
  if (!id || !hear) return;
  if (soon) timer = setTimeout(() => void audition(id), 120);
  else void audition(id);
}

/** Plays `id` on the target channel's notes (or one note): the latest request wins, older renders are cancelled. */
export async function audition(id: string) {
  const s = soundById(id); if (!s) return;
  const candidate = pickedChannel(pickOf(s));
  if (!candidate) return;
  const my = ++seq, began = performance.now();
  setSt('status', { kind: 'rendering', id });
  try {
    const r = await be().soundAudition({ candidate, channel: st.target, pattern: curPat()?.id ?? null, mode: st.mode });
    if (my !== seq) return;
    setSt('status', { kind: 'playing', id, r, ms: Math.round(performance.now() - began) });
  } catch (e) {
    if (my !== seq) return;
    const msg = String((e as Error)?.message ?? e);
    setSt('status', /cancel/i.test(msg) ? { kind: 'idle' } : { kind: 'error', id, msg });
  }
}

/** Esc / Stop: silence, and nothing pending starts later. Changes nothing in the project. */
export function stopAudition() {
  seq++;
  clearTimeout(timer);
  if (st.status.kind !== 'idle') void be().previewStop().catch(() => {});
  setSt('status', { kind: 'idle' });
}

export function setNebMode(mode: SoundMode) {
  setSt('mode', mode);
  if (st.sel && st.status.kind !== 'idle') void audition(st.sel);
}
export const setNebQuery = (q: string) => setSt('q', q);
export const setNebRole = (role: Role | null) => setSt('role', role);
export const setNebSource = (src: Source | 'all') => setSt('src', src);
export const setNebFavsOnly = (on: boolean) => setSt('favsOnly', on);
export const setNebView = (v: NebState['view']) => setSt('view', v);

export function toggleFav(id: string) {
  const favs = st.favs.includes(id) ? st.favs.filter(x => x !== id) : [...st.favs, id];
  setSt('favs', favs);
  try { localStorage.setItem(FAVS, JSON.stringify(favs)); } catch { /* private mode: favourites last this session */ }
}

/** The fallback reason, worded, for the status line. */
export function fallbackText(f: SoundFallback): string {
  if (f === 'noNotes') return t('d.neb.fb.noNotes', { channel: chanById(st.target ?? -1)?.name ?? '?', pattern: curPat()?.name ?? '?' });
  return t(f === 'noChannel' ? 'd.neb.fb.noChannel' : 'd.neb.fb.noPattern');
}

/** Add channel: the exact patch heard, as a new channel (one undo step). */
export function addSelected() {
  const s = soundById(st.sel); if (!s) return;
  stopAudition();
  const id = addPicked(pickOf(s));
  if (id != null) setSt('target', id);
}

/** Lanes that would stop working if the target became the selected sound. */
export function lostAutomation(): number {
  const s = soundById(st.sel), c = chanById(st.target ?? -1);
  if (!s || !c) return 0;
  const made = pickedChannel(pickOf(s));
  return made ? automationLostOnReplace(c, made.kind) : 0;
}

/** Replace: the target channel plays the selected sound; notes, level, pan, routing stay (one undo step). Asks first when automation would be orphaned. */
export function replaceSelected(force = false) {
  const s = soundById(st.sel), c = chanById(st.target ?? -1);
  if (!s || !c) return;
  if (!force && lostAutomation() > 0) { setSt('confirm', true); return; }
  stopAudition();
  setSt('confirm', false);
  replaceChannel(c, pickOf(s));
}
export const cancelReplace = () => setSt('confirm', false);
