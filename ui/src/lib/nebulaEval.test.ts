// Nebula's search on held-out descriptions (issue #569 review checkpoint): ten English and ten
// Polish queries written after the vocabulary was frozen, including paraphrases it was not built
// for. A result counts as relevant when it fits the query by the catalog's own categories (role)
// and, for perceptual words, by the measured traits (score ≥ 60). Misses are reported, not hidden:
// with NEBULA_EVAL_OUT set the table is written there (the PR's evaluation).
import { writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import data from '../data/nebula.json';
import { fold, parseQuery, rank, TRAITS, type NebData, type NebSound, type Role, type Trait } from './nebulaSearch';

const sounds = (data as unknown as NebData).sounds;
const tr = (s: NebSound, x: Trait) => (s.t ? s.t[TRAITS.indexOf(x)] : 0);
const role = (s: NebSound, ...r: Role[]) => r.includes(s.role) || !!s.roles?.some(x => r.includes(x));
const has = (s: NebSound, ...x: Trait[]) => x.every(y => tr(s, y) >= 60);
const lacks = (s: NebSound, ...x: Trait[]) => x.every(y => tr(s, y) < 60);

/** Each query, its language, and what a relevant result is. `null`: the vocabulary cannot read it (expected miss). */
const QUERIES: [string, 'en' | 'pl', ((s: NebSound) => boolean) | null][] = [
  ['warm, soft keys with a little movement', 'en', s => role(s, 'keys') && has(s, 'warm')],
  ['soft keys without bells', 'en', s => role(s, 'keys') && s.role !== 'bell' && lacks(s, 'metallic')],
  ['short bright pluck', 'en', s => role(s, 'pluck') && has(s, 'bright')],
  ['deep dark bass', 'en', s => role(s, 'bass') && has(s, 'deep')],
  ['airy evolving pad', 'en', s => role(s, 'pad') && (has(s, 'airy') || has(s, 'evolving'))],
  ['glassy chime that rings for a long time', 'en', s => role(s, 'bell') && has(s, 'long')],
  ['mellow electric piano', 'en', s => role(s, 'keys') && has(s, 'warm')],
  ['gentle strings', 'en', s => role(s, 'orchestral') && !has(s, 'punchy')],
  ['gritty lo-fi texture', 'en', s => role(s, 'texture', 'pad', 'fx') && has(s, 'noisy')],
  ['something nostalgic for a film score', 'en', null],
  ['ciepłe miękkie klawisze', 'pl', s => role(s, 'keys') && has(s, 'warm')],
  ['krótki jasny pluck', 'pl', s => role(s, 'pluck') && has(s, 'bright')],
  ['głęboki ciężki bas', 'pl', s => role(s, 'bass') && has(s, 'deep')],
  ['pad bez dzwonków', 'pl', s => role(s, 'pad') && s.role !== 'bell' && lacks(s, 'metallic')],
  ['metaliczne dzwonki', 'pl', s => role(s, 'bell') && has(s, 'metallic')],
  ['delikatne smyczki', 'pl', s => role(s, 'orchestral') && !has(s, 'punchy')],
  ['szeroki pad z ruchem', 'pl', s => role(s, 'pad') && (has(s, 'wide') || has(s, 'evolving'))],
  ['mocny krótki bas', 'pl', s => role(s, 'bass') && (has(s, 'punchy') || has(s, 'short'))],
  ['ciemna tekstura', 'pl', s => role(s, 'texture') && has(s, 'dark')],
  ['coś jak deszcz za oknem', 'pl', null],
];

describe('Nebula held-out queries', () => {
  it('finds relevant sounds for the queries it can read, and says which words it could not', () => {
    const names = sounds.map(s => fold(s.name));
    const rows: string[] = [];
    let readable = 0, good = 0, p5sum = 0;
    for (const [q, lang, ok] of QUERIES) {
      const parsed = parseQuery(q, w => names.some(n => n.includes(w)));
      const top = rank(sounds, parsed, s => s.name).slice(0, 5);
      const hits = ok ? top.filter(h => ok(h.s)).length : 0;
      if (ok) { readable++; p5sum += hits / 5; if (hits >= 3) good++; }
      const matched = [...new Set(top.flatMap(h => h.matched))].filter(x => x !== 'name').map(x => x.split(':')[1]).join(', ');
      rows.push(`| ${lang} | ${q} | ${top.map(h => `${ok?.(h.s) ? '✓' : '✗'} ${h.s.name} (${h.s.src})`).join('<br>') || '— (no sound matches)'} | ${ok ? `${hits}/5` : 'not readable'} | ${matched || '—'} | ${parsed.unknown.join(', ') || '—'} |`);
    }
    const table = ['| Lang | Query | Top 5 (✓ relevant) | P@5 | Matched | Not understood |', '|---|---|---|---|---|---|', ...rows].join('\n')
      + `\n\nMean P@5 over the ${readable} readable queries: ${(p5sum / readable).toFixed(2)}; ${good}/${readable} have at least 3 relevant in the top 5.`;
    if (process.env.NEBULA_EVAL_OUT) writeFileSync(process.env.NEBULA_EVAL_OUT, table + '\n');
    expect(p5sum / readable).toBeGreaterThan(0.6);
    expect(good).toBeGreaterThanOrEqual(readable - 3);
    // the paraphrases it was not built for are reported as not understood, not answered with noise
    for (const [q, , ok] of QUERIES) if (!ok) {
      const parsed = parseQuery(q, w => names.some(n => n.includes(w)));
      expect(parsed.unknown.length).toBeGreaterThan(1);
      expect(rank(sounds, parsed, s => s.name)).toEqual([]);
    }
  });
});
