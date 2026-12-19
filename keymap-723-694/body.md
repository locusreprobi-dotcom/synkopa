Closes #723
Closes #694

## What changes

### Shortcuts you can change (#723)
**Settings → Keyboard** lists the core transport, editing and view commands with their keys. Click a key, press the new one.

- **Esc** cancels. **Backspace** leaves the command without a key. **Default** puts back one key, and **Reset all shortcuts** puts back all of them.
- **Conflicts are clear.** A key another command used moves to the new command. The status line names the command now left without a key.
- **Some keys can't be taken.** Esc, Tab, Enter, the arrows, the tool letters, the number pad, Ctrl+F and the other keys Synkopa keeps for itself are refused, and the message says why.
- **Saved** with the other preferences on this computer. Defaults are unchanged until you change one.
- **Menus show your keys.** The Edit and View menus, the command palette and the Help dialog show the keys as they are now. Help says where to change them.

How it works: bindings are layout-free key codes plus modifiers. A small layer at the front of the app's key handler translates a remapped key into the command's default key. So every existing rule about which panel has the keyboard (piano roll, playlist, typing in a field) applies unchanged. The old key of a moved command does nothing. The typing keyboard keeps its keys while it is on.

![Keyboard settings](https://raw.githubusercontent.com/locusreprobi-dotcom/synkopa/75352bf1f30611d2f3d0d52dad3b5d52cf3e5762/keymap-723-694/keyboard.png)
![Edit menu showing a remapped key](https://raw.githubusercontent.com/locusreprobi-dotcom/synkopa/75352bf1f30611d2f3d0d52dad3b5d52cf3e5762/keymap-723-694/edit-menu.png)

### Startup project, default template, Mixer slots (#694)
These are in **Settings → General → Project**:

- **Default template:** Empty (the default, as today), one of the shipped song sketches, or one of your own templates. File → New project (Ctrl+Shift+N) starts from it, and the New project dialog selects it first.
- **Open at startup:** Empty project (the default, as today), Default template, or Last project.
  - It only replaces the fresh empty project the app starts with. A file opened at launch, a restored crash copy, or one still waiting to be restored ("later") always wins, so unsaved work is never replaced.
  - If the last project or the template is missing, the app stays on an empty project and says why.
- **Effect slots in the Mixer:** the effect chain shows at least this many numbered slots, and clicking an empty one adds an effect. This is display only: the audio engine and the number of effects an insert holds are untouched.

![General settings](https://raw.githubusercontent.com/locusreprobi-dotcom/synkopa/75352bf1f30611d2f3d0d52dad3b5d52cf3e5762/keymap-723-694/general.png)
![Mixer with 8 slots](https://raw.githubusercontent.com/locusreprobi-dotcom/synkopa/75352bf1f30611d2f3d0d52dad3b5d52cf3e5762/keymap-723-694/mixer-slots.png)

## Tests
- `ui/src/lib/keymap.test.ts` (12 tests): parsing and normalising saved overrides, conflicts that move a key, reserved keys, reset, the remap decision (pass, swallow, or translate) and the translated event.
- `ui/src/state/startup.test.ts` (6 tests):
  - each startup choice;
  - a file opened at launch, a pending recovery and unsaved work all skip startup;
  - a missing last project or template falls back to empty.
- `ui/e2e/keymapStartup.spec.ts` (3 tests):
  - remapping in the browser: a conflict, a reserved key, survives a reload, the menu shows the new key, reset all;
  - Mixer slots;
  - startup with a default template.

## Checks run
| Check | Result |
|---|---|
| `tsc` | clean |
| `pnpm --dir ui test` | 305 files, 3279 passed |
| `pnpm --dir ui build` | OK |
| Playwright e2e (full suite) | 205 passed |

Not run: cargo tests, fmt and clippy. This PR does not change any Rust code.

## Docs
- `site/docs/reference.html`: new section "Change a shortcut".
- `site/docs/projects.html`: new startup section and default template; updated the Ctrl+Shift+N sentence.
