// What a new project and a start of the app begin with (#694), from Settings → General → Project:
// the default template (empty, a song sketch Synkopa ships, or one of the user's templates) and the
// startup choice (an empty project, the default template, or the last project). The defaults are
// what Synkopa always did: an empty project at startup and for File → New project.
import { t } from '../lib/i18n';
import * as A from './actions';
import { prefs, type Prefs } from './prefs';
import { listTemplates, recent, refreshRecent } from './recent';
import { STARTER_CANON_SEED, STYLES, type StarterId } from './starter';
import { S } from './store';
import { say, U } from './ui';

export type DefaultTemplate = { kind: 'empty' } | { kind: 'genre'; id: StarterId } | { kind: 'user'; name: string };

/** The saved choice, read; a sketch Synkopa does not ship (any more) reads as empty. */
export function defaultTemplate(v: string = prefs().defaultTemplate): DefaultTemplate {
  if (v.startsWith('genre:')) { const id = v.slice(6); if (STYLES.some(s => s.id === id)) return { kind: 'genre', id: id as StarterId }; }
  if (v.startsWith('user:') && v.length > 5) return { kind: 'user', name: v.slice(5) };
  return { kind: 'empty' };
}
export const templatePref = (d: DefaultTemplate): Prefs['defaultTemplate'] =>
  d.kind === 'genre' ? 'genre:' + d.id : d.kind === 'user' ? 'user:' + d.name : '';

/** File → New project (Ctrl+Shift+N): a project from the default template, asking about unsaved
 *  changes first as every new project does. A user template that is gone says so and starts
 *  empty; one whose folder cannot be listed is still tried by name. `still` (startup): checked
 *  after every wait, right before the project is replaced; false = leave it. */
export async function projectNewDefault(still: () => boolean = () => true): Promise<boolean> {
  const d = defaultTemplate();
  if (d.kind === 'genre') return still() && A.starterCreate(d.id, STARTER_CANON_SEED);
  if (d.kind === 'user') {
    const list = await listTemplates();
    if (!still()) return false;
    if (!list || list.some(x => x.name === d.name)) return A.templateNew(d.name);
    const ok = await A.projectNew();
    if (ok) say(t('d.act.startTemplateGone', { name: d.name }));
    return ok;
  }
  return still() && A.projectNew();
}

/**
 * A start of the app, once the launch's own project (a double-clicked file) and the crash-copy
 * question are done: opens what Settings → Startup names. Only over the fresh empty project the app
 * starts with, so nothing anyone made is replaced, and never while a crash copy is still waiting to
 * be restored (its question was answered "later"). That is checked again after every wait: a
 * project the user opened meanwhile stays. A last project that is gone, or a template that is,
 * leaves the empty project and says so.
 */
export async function applyStartup(pendingRecovery: boolean): Promise<void> {
  const choice = prefs().startup;
  const loads = A.projectLoadCount();
  const fresh = () => A.projectLoadCount() === loads && !S.path && !S.dirty && !U.openingProject;
  if (choice === 'empty' || pendingRecovery || !fresh()) return;
  if (choice === 'template') {
    if (defaultTemplate().kind === 'empty') return;
    await projectNewDefault(fresh);
    return;
  }
  await refreshRecent();
  if (!fresh()) return;
  const last = recent()[0];
  if (!last) return;
  if (!last.exists) { say(t('d.act.startLastGone', { name: last.name })); return; }
  await A.projectOpen(last.path);
}
