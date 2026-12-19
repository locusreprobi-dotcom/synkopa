// What a start of the app and File → New project begin with (#694). The actions themselves are
// covered where they live; here: which one runs, and when nothing may run at all.
import { beforeEach, describe, expect, it, vi } from 'vitest';

const calls: string[] = [];
const state = { path: null as string | null, dirty: false };
const ui = { openingProject: false };
let loads = 0;
let listFails = false;
let onRefresh: () => void = () => {};
const lists = { recent: [] as { path: string; name: string; dir: string; exists: boolean }[], templates: [] as { name: string }[] };
const prefsNow = { startup: 'empty', defaultTemplate: '' };
const said: string[] = [];

vi.mock('./actions', () => ({
  projectNew: vi.fn(async () => { calls.push('empty'); return true; }),
  starterCreate: vi.fn(async (id: string, seed: number) => { calls.push(`genre:${id}:${seed}`); return true; }),
  templateNew: vi.fn(async (name: string) => { calls.push(`user:${name}`); return true; }),
  projectOpen: vi.fn(async (path: string) => { calls.push(`open:${path}`); }),
  projectLoadCount: () => loads,
}));
vi.mock('./prefs', () => ({ prefs: () => prefsNow }));
vi.mock('./recent', () => ({
  recent: () => lists.recent,
  listTemplates: vi.fn(async () => { onRefresh(); return listFails ? null : lists.templates; }),
  refreshRecent: vi.fn(async () => { onRefresh(); }),
}));
vi.mock('./store', () => ({ S: state }));
vi.mock('./ui', () => ({ say: (s: string) => said.push(s), U: ui }));

const { applyStartup, defaultTemplate, projectNewDefault, templatePref } = await import('./startup');

beforeEach(() => {
  calls.length = 0; said.length = 0;
  Object.assign(state, { path: null, dirty: false });
  Object.assign(prefsNow, { startup: 'empty', defaultTemplate: '' });
  lists.recent = []; lists.templates = [];
  ui.openingProject = false; loads = 0; listFails = false; onRefresh = () => {};
});

describe('the default template', () => {
  it('reads the saved choice; a sketch Synkopa does not ship reads as empty', () => {
    expect(defaultTemplate('')).toEqual({ kind: 'empty' });
    expect(defaultTemplate('genre:lofi')).toEqual({ kind: 'genre', id: 'lofi' });
    expect(defaultTemplate('genre:polka')).toEqual({ kind: 'empty' });
    expect(defaultTemplate('user:Vocal chain')).toEqual({ kind: 'user', name: 'Vocal chain' });
    for (const v of ['', 'genre:trap', 'user:Mine']) expect(templatePref(defaultTemplate(v))).toBe(v);
  });
  it('File → New project starts from it, and a user template that is gone starts empty and says so', async () => {
    await projectNewDefault();
    prefsNow.defaultTemplate = 'genre:trap'; await projectNewDefault();
    prefsNow.defaultTemplate = 'user:Mine'; lists.templates = [{ name: 'Mine' }]; await projectNewDefault();
    lists.templates = []; await projectNewDefault();
    expect(calls).toEqual(['empty', 'genre:trap:7', 'user:Mine', 'empty']);
    expect(said.join()).toMatch(/Mine/);
  });
});

describe('a start of the app', () => {
  it('opens nothing by default: the empty project the app starts with stays', async () => {
    lists.recent = [{ path: '/a.wave', name: 'a', dir: '/', exists: true }];
    await applyStartup(false);
    expect(calls).toEqual([]);
  });
  it('opens the last project, or says it is gone and stays empty', async () => {
    prefsNow.startup = 'last';
    await applyStartup(false); // no recent project: nothing
    lists.recent = [{ path: '/gone.wave', name: 'gone', dir: '/', exists: false }];
    await applyStartup(false);
    expect(calls).toEqual([]);
    expect(said.join()).toMatch(/gone/);
    lists.recent = [{ path: '/song.wave', name: 'song', dir: '/', exists: true }];
    await applyStartup(false);
    expect(calls).toEqual(['open:/song.wave']);
  });
  it('opens the default template; with none set the empty project stays', async () => {
    prefsNow.startup = 'template';
    await applyStartup(false);
    prefsNow.defaultTemplate = 'genre:lofi';
    await applyStartup(false);
    expect(calls).toEqual(['genre:lofi:7']);
  });
  it('never over a project someone made, opened or has to restore', async () => {
    prefsNow.startup = 'last';
    lists.recent = [{ path: '/song.wave', name: 'song', dir: '/', exists: true }];
    await applyStartup(true); // a crash copy still waits ("later")
    state.dirty = true; await applyStartup(false);
    Object.assign(state, { dirty: false, path: '/opened.wave' }); await applyStartup(false); // the launch opened a file
    expect(calls).toEqual([]);
  });
});

describe('review fixes', () => {
  it('a template whose folder cannot be listed is still opened by name, not reported gone', async () => {
    prefsNow.defaultTemplate = 'user:Mine'; listFails = true;
    await projectNewDefault();
    expect(calls).toEqual(['user:Mine']);
    expect(said).toEqual([]);
  });
  it('a project the user opens while startup waits stays open', async () => {
    Object.assign(prefsNow, { startup: 'template', defaultTemplate: 'user:Mine' });
    lists.templates = [{ name: 'Mine' }];
    onRefresh = () => { loads++; state.path = '/songs/opened.wave'; }; // the user opened a file meanwhile
    await applyStartup(false);
    Object.assign(prefsNow, { startup: 'last' });
    lists.recent = [{ path: '/songs/last.wave', name: 'last', dir: '/songs', exists: true }];
    state.path = null; onRefresh = () => { loads++; }; // a new unnamed project counts too
    await applyStartup(false);
    onRefresh = () => { ui.openingProject = true; }; // an open still under way
    await applyStartup(false);
    expect(calls).toEqual([]);
  });
});
