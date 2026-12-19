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

![Keyboard settings](https://raw.githubusercontent.com/locusreprobi-dotcom/synkopa/d30a0c57c20ca3fab5d6a62a3b97f63b9adda819/keymap-723-694/keyboard.png)
![Edit menu showing a remapped key](https://raw.githubusercontent.com/locusreprobi-dotcom/synkopa/d30a0c57c20ca3fab5d6a62a3b97f63b9adda819/keymap-723-694/edit-menu.png)

### Startup project, default template, Mixer slots (#694)
These are in **Settings → General → Project**:

- **Default template:** Empty (the default, as today), one of the shipped song sketches, or one of your own templates. File → New project (Ctrl+Shift+N) starts from it, and the New project dialog selects it first.
- **Open at startup:** Empty project (the default, as today), Default template, or Last project.
  - It only replaces the fresh empty project the app starts with. A file opened at launch, a restored crash copy, or one still waiting to be restored ("later") always wins, so unsaved work is never replaced.
  - If the last project or the template is missing, the app stays on an empty project and says why.
- **Effect slots in the Mixer:** the effect chain shows at least this many numbered slots, and clicking an empty one adds an effect. This is display only: the audio engine and the number of effects an insert holds are untouched.

![General settings](https://raw.githubusercontent.com/locusreprobi-dotcom/synkopa/d30a0c57c20ca3fab5d6a62a3b97f63b9adda819/keymap-723-694/general.png)
![Mixer with 8 slots](https://raw.githubusercontent.com/locusreprobi-dotcom/synkopa/d30a0c57c20ca3fab5d6a62a3b97f63b9adda819/keymap-723-694/mixer-slots.png)

## Review fixes (CodeRabbit)
| Finding | Fix |
|---|---|
| **Major:** a moved shortcut did not work from a plugin's own window | The native key router (`crates/plugin-windows/src/keys.rs`) now has a `HostKeys` list: the new keys of moved Play / stop, Save, typing keyboard, panic and window commands are taken on exactly their modifiers, and the default each one left goes to the plugin. The UI sends the list through a new `plugin_host_keys` command, which also passes it to isolated plugin hosts (and to every window they open). The native key maps gained the extra keys a moved shortcut may use (1, 4, 8, minus, backquote, backslash, F1–F4, F8, F10–F12, Home, End, Insert, Delete). The keyboard button that sends all keys to the plugin still works as before. The mock router follows the same list. |
| **Major:** a translated key could leave a typing-keyboard note held | A key translated to a command's default never starts a note. The typing keyboard's own keys still play notes while it is on. |
| **Major:** startup could replace a project the user opened while startup was waiting | After every wait, startup checks again that the fresh empty project is still the one open (no project loaded, no file, nothing unsaved, no open under way) before replacing it. |
| A template whose folder couldn't be listed was reported missing | A failed listing is no longer treated as "not there": the template is opened by name. |
| QWERTZ: moving Redo took Undo's key | A Latin letter is now named by the letter typed, which is how the key handler reads Ctrl+Z. The new test case has `code` and `key` naming different letters. |
| Aliases stayed active after their command moved | Ctrl+Shift+Z goes with Redo, and Backspace goes with Delete. Both still work while their command keeps its default. |
| Help and the Ctrl K hints showed the default keys | They now show the keys as they are now. A hint is hidden when the palette has no key. |
| Template tips named Ctrl+Shift+N | The shortcut is removed from the tips in all 5 languages. |
| Empty slot numbers were hidden | Shown when Mixer slots is on, so default layouts are unchanged. The e2e test now checks they're visible. |
| New project dialog kept its first pick / selected a missing template | It picks the current default each time it opens. A saved default that is gone falls back to Lo-Fi and says so. |
| Keyboard rows overflowed on a phone | At 480 px and below, the key sits under the name. |
| Screen readers didn't hear the current key | Each key button is described by its current key (or the "Press a key…" prompt), and starting a capture is announced. |

### Screenshots for the review
| Mixer slots: default (unchanged) | 8 slots, numbers shown, hover |
|---|---|
| ![before](https://raw.githubusercontent.com/locusreprobi-dotcom/synkopa/d30a0c57c20ca3fab5d6a62a3b97f63b9adda819/keymap-723-694/mixer-before.png) | ![after](https://raw.githubusercontent.com/locusreprobi-dotcom/synkopa/d30a0c57c20ca3fab5d6a62a3b97f63b9adda819/keymap-723-694/mixer-after.png) |

| Phone (375 px), a moved key and the listening state | Russian, 640 px |
|---|---|
| ![375](https://raw.githubusercontent.com/locusreprobi-dotcom/synkopa/d30a0c57c20ca3fab5d6a62a3b97f63b9adda819/keymap-723-694/keyboard-375.png) | ![ru](https://raw.githubusercontent.com/locusreprobi-dotcom/synkopa/d30a0c57c20ca3fab5d6a62a3b97f63b9adda819/keymap-723-694/keyboard-ru-640.png) |

| Help with moved keys (Metronome → Ctrl+Z, Play → K, Undo cleared) | New project with a missing default template |
|---|---|
| ![help](https://raw.githubusercontent.com/locusreprobi-dotcom/synkopa/d30a0c57c20ca3fab5d6a62a3b97f63b9adda819/keymap-723-694/help-remapped.png) | ![gone](https://raw.githubusercontent.com/locusreprobi-dotcom/synkopa/d30a0c57c20ca3fab5d6a62a3b97f63b9adda819/keymap-723-694/newproj-gone.png) |

## Tests
- **`ui/src/lib/keymap.test.ts`** (15 tests):
  - parsing and normalising saved overrides;
  - conflicts that move a key, reserved keys, reset;
  - the remap decision and the translated event;
  - QWERTZ letters, aliases;
  - the plugin-window key list.
- **`ui/src/state/startup.test.ts`** (8 tests):
  - each startup choice, and what skips startup;
  - fallbacks;
  - a template listing that fails;
  - a project opened while startup waits.
- **`ui/src/state/pluginWindows.test.ts`:** a moved shortcut is taken from a plugin window, and its old key goes to the plugin (mock router).
- **`crates/plugin-windows/src/keys.rs`:**
  - moved shortcuts are taken with exactly their modifiers, and the keys they left go to the plugin;
  - the typing keyboard comes first;
  - the new keys have codes.
- **`app/src/plugins.rs`:** the moved-shortcut list round-trips as the UI sends it, and is capped.
- **`ui/e2e/keymapStartup.spec.ts`** (3 tests):
  - remapping, conflicts, reserved keys, persistence, menus and Help;
  - Mixer slots, with visible numbers;
  - startup with a default template.

## Checks run (on 57ab5d4)
| Check | Result |
|---|---|
| `tsc` | clean |
| `pnpm --dir ui test` | 305 files, 3285 passed |
| `pnpm --dir ui build` | OK |
| Playwright e2e (full suite) | 205 passed |
| `cargo test --workspace` | 2516 passed, 0 failed |
| `cargo fmt --check` | clean |
| `cargo clippy --workspace --all-targets -D warnings` | clean, with `-A clippy::needless_range_loop` (that lint fires in 6 files this PR doesn't touch) |

**Not verified:**
- The native plugin-window routing on real Windows or macOS plugin windows. It is covered by the router and transport unit tests and the mock; Linux can't open those windows here.
- Screen-reader output, beyond checking the markup.

## Docs
- `site/docs/reference.html`: "Change a shortcut", now also covering layout letters, second keys, plugin windows and Help.
- `site/docs/projects.html`: startup and the default template.
- `docs/architecture.md`: `plugin_host_keys` and `HostKeys`.
