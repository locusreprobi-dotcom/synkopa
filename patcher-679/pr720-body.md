Closes #679. This is the whole plan from the issue, **PRs 1–5**, combined on one branch as asked:

1. **One locator** for "where is effect *N*". No behavior change.
2. **The graph as data:** model, `editPatch`, undo, files and browser-mock parity.
3. **Graph DSP:** the Patcher runs its graph. Branches are lined up, rewiring while playing is click-free, and the audio thread does not allocate.
4. **Effects inside a Patcher work like any other:** editors, parameters, presets, meters, automation, MIDI learn, Listen and hosted plugins.
5. **The map:** UI, FX picker entry, CLI, user guide, e2e, screenshots, bench and UI perf.

Commits, one per part: `61fb90d` (1) and `80431a5` (2) are unchanged from the earlier review; then `0eb235c` (3), `f72b923` (4) and `d70f741` (5). After those: `fd16179` fixes the 7 Greptile findings, `9113e82` merges `main` (#721 added a caller of `fx_latency`, which broke the merged build in CI), and `734aff9` adds effect icons and flow arrows to the map, from the maintainer's comment. The engine crate builds at every commit. The detailed write-up of parts 1–2 [is unchanged](https://github.com/locusreprobi-dotcom/synkopa/blob/19e63ed466940de043d6eec0910d9c2a4e04aa56/patcher-679/pr2-body.md): the caller audit, the `editPatch` rules, ids and undo, and mock parity. It is summarized below only where parts 3–5 changed it.

| Before: no Patcher anywhere | After: found by what people call it |
|---|---|
| ![before](https://raw.githubusercontent.com/locusreprobi-dotcom/synkopa/069b3b46da01a59a887be1defc6a582ed67c557c/patcher-679/before-picker.png) | ![after](https://raw.githubusercontent.com/locusreprobi-dotcom/synkopa/069b3b46da01a59a887be1defc6a582ed67c557c/patcher-679/after-picker.png) |

![The map](https://raw.githubusercontent.com/locusreprobi-dotcom/synkopa/1124537013403fe776825cbde72c53744fb39289/patcher-679/after-map.png)

**Add effect** on the map opens the same effect picker, pointed at the Patcher: built-in effects, Community effects and installed plugins. The Patcher itself, the notebook and Chords are left out.

![Picker into a Patcher](https://raw.githubusercontent.com/locusreprobi-dotcom/synkopa/1124537013403fe776825cbde72c53744fb39289/patcher-679/after-picker-into.png)

<details><summary>The gesture (7 s): add an effect, wire it beside the dry sound, a refused loop, and the dry cable turned down</summary>

![journey](https://raw.githubusercontent.com/locusreprobi-dotcom/synkopa/1124537013403fe776825cbde72c53744fb39289/patcher-679/patcher-journey.gif)

[mp4](https://raw.githubusercontent.com/locusreprobi-dotcom/synkopa/1124537013403fe776825cbde72c53744fb39289/patcher-679/patcher-journey.mp4)
</details>

<details><summary>The module menu, and an effect's own window naming its Patcher</summary>

![menu](https://raw.githubusercontent.com/locusreprobi-dotcom/synkopa/1124537013403fe776825cbde72c53744fb39289/patcher-679/after-menu.png)
![inner](https://raw.githubusercontent.com/locusreprobi-dotcom/synkopa/1124537013403fe776825cbde72c53744fb39289/patcher-679/after-inner.png)
</details>

## Review fixes
Greptile's 7 findings on `d70f741`, each with a test that fails without the fix where one could be written:

| Finding | Fix | Test |
|---|---|---|
| A module carried across a rebuild kept its old settings | `take_over` applies the rebuild's parameters to the carried processor, as the outer swap does | `rt::patcher` `a_carried_module_takes_the_new_settings_of_the_rebuild` |
| A copied Patcher kept its inner ids | `copyWithNewIds` gives every module and cable a new id; hosted modules keep their live state | `patcherInner.test.ts` |
| Moving a Patcher deleted its inner automation | Targets are dropped once per batch, for inner effects that are gone after it (engine `apply_all` and mock `applyAll`) | `patch::tests` move, replace and remove cases |
| A knob on an inner effect added a slot in the UI mirror | `applyInPlace` `putFx` also looks inside Patchers | `patcherInner.test.ts` (fails on the old store) |
| Unplugging a hosted module lost its plugin state | `Disconnect` snapshots state first, only when the Patcher hosts a plugin | `tests/patcher_inner.rs` |
| A graph whose ids clash with another effect still ran | `patch::runnable` checks the whole project for the build and the latency | `tests/patcher.rs` (fails on the old check) |
| The map's Add/Replace offered only built-ins | Both open the shared picker with a Patcher destination (`putIntoPatcher`) | `PatcherMap.test.tsx`, `e2e/patcher.spec.ts` |

From the maintainer's comment ("logos of the effects… better visualise how it flows… a better menu for adding effects"):
- each box shows its effect's icon, the same one as in the mixer and the picker;
- each cable has an arrow halfway showing which way the sound goes;
- while playing, a pulse runs along every cable that isn't muted; with reduced motion it is off;
- adding goes through the full picker, as above.

## PR 3: the graph is processed
`patch::plan` lays out a valid graph:
- **Which modules run.** Only the modules on a From Synkopa → To Synkopa path run, each after every module that feeds it. A module off every such path makes nothing anyone hears, so it does not run.
- **Compensation delay per cable.** Each cable is delayed so its branch arrives together with the latest branch at the same inlet. This is the mixer's longest-arrival rule, applied inside a patch.
- **The patch latency.** The latest arrival at To Synkopa is the delay the Patcher reports to the mixer's compensation, like any latent effect.
- **A muted cable still counts** for the alignment. Unmuting it re-plans nothing.
- **A delay budget.** The cables of one Patcher may hold at most `PATCH_MAX_DELAY_S` (20 s at the running rate) for compensation. Past that, the Patcher reports the error and passes its input through, with its data kept.

`rt/patcher.rs`, `PatcherRt` is the Patcher's processor on the audio thread:
- **Modules are ordinary `FxSlot`s**, run by the same `run_slot` as an insert chain: Mix, bypass declick, dry-path delay and sanitation all behave as in a chain.
- **Cable levels glide** over 5 ms toward their target.
- **A graph swap hands over** (`adopt`):
  - modules that stay keep their processor and tail;
  - cables that stay keep their level and the audio in their delay line;
  - new cables fade in;
  - removed cables fade out on the old graph first.
  - When the alignment moves (a compensation or the latency changes, or a new cable runs against the old order), the whole patch output dips and comes back up over 5 ms each way, instead of jumping.
  - The retired graph is trashed off the audio thread.
- **Nothing allocates, locks or frees on the audio thread.** Every buffer is sized when the graph is built.
- **Low-latency monitoring** (while recording) passes the latent modules' input and drops the cable delays. When monitoring ends, the lines are cleared.
- **Silence skipping** uses the longest tail along any path, so a reverb after a delay is not cut.

### Bench
`cargo run -p wave-engine --example bench --release` plays 20 s at 48 kHz / 128 frames (a 2.67 ms period) on a shared 4-core VM. It ran 3 times; the range of the 3 runs is shown ([raw output](https://github.com/locusreprobi-dotcom/synkopa/blob/069b3b46da01a59a887be1defc6a582ed67c557c/patcher-679/bench679.txt)).
- **Patcher at its limits:** 32 modules and 128 cables in 4 rows of 8. Each row feeds four modules of the next, with skip cables, and look-ahead limiters so the branches need lining up. It plays all 8 tracks.
- **Rewired twice a second:** the same Patcher with a skip cable removed and put back every 0.5 s. Each edit is a structural swap on the audio thread.

| Case | Average block | 99.9th percentile | Worst block | Late blocks |
|---|---|---|---|---|
| Mixer (8 × EQ + Comp + Reverb), for reference | 0.33–0.35 ms (12–13 %) | 0.44–0.48 ms | 0.62–0.73 ms | 0 / 7500 |
| Patcher at its limits, still | 0.57–0.58 ms (21–22 %) | 0.80–0.87 ms | 1.33–1.72 ms | 0 / 7500 |
| Patcher at its limits, rewired twice a second | 0.56 ms (21 %) | 0.77–0.97 ms | 1.10–1.49 ms | 0 / 7500 |

- **Rewiring costs nothing measurable.** The rewired case matches the still one within noise.
- **The worst block is the VM, not the Patcher.** I timed every block after each edit: the slow blocks land at random points, including in the mixer and still cases, which have no edits at all.

## PR 4: effects inside a Patcher work like any other
The **C** callers from the PR 1 audit move to the addressable locator, so an effect inside a Patcher is reached by its id everywhere:
- **Editors and meters.** A module's window gets its own readings: gain reduction, meters and FX data. A watched module copies its inlet into a preallocated tap, so the audio thread still does not allocate.
- **Parameters and presets:** `set_param`, presets, `reload_plugin`, and `putFx` on an inner effect.
- **Automation and MIDI learn.** `resolve_target_with` and `midi_cc` find inner modules.
- **Listen and other input renders.** `patch::heard_by` keeps what is upstream of the module and ends the cables into it at the output, so the effect hears its own lined-up inlet. Master Listen, chord audition and analysis find inner modules too.
- **Hosted plugins as modules:**
  - they are vetted on open and on `editPatch` add/replace;
  - a missing one is passed through, with an error on the module;
  - their state is snapshotted before a remove, replace or duplicate, so undo and duplicate carry the live state.
- **The app side:** sidechain, master listen, preset, plugin hold, chords and community-store digest lookups all moved to the locator.
- **UI:**
  - `findFx` in `store.ts` searches `patch.modules` and returns the `owner`;
  - Swap type on an inner effect commits an `editPatch` replace;
  - Move is filtered out for inner effects;
  - sidechain key pickers are hidden inside a Patcher (an inner key is refused).

## PR 5: the map, the picker, the CLI and the guide
- **FX picker:** **Patcher** is under a new **Routing** group. In English it is found by *patcher*, *parallel*, *split*, *routing* and *blend*. Polish, German, Spanish and Russian each have their own keywords.
- **The map** (`views/fx/PatcherMap.tsx`) is the Patcher's window: From Synkopa and To Synkopa as fixed ends, effects as boxes, cables as curves.
  - **Mouse:**
    - drag from an outlet to an inlet to connect;
    - drag a box to move it (one edit when it is let go);
    - click a cable for its level slider, **Mute** and **Unplug**;
    - double-click a box to open the effect's window.
    - The right-click menu has Open, Bypass, Replace with, Rename, Duplicate and Delete.
    - **+ Add effect** places the effect beside the selected box. With a cable selected, the effect is put on that cable.
  - **Keyboard:**
    - **Tab** walks the boxes and cables;
    - **arrows** move a box or change a cable's level;
    - **L** starts a cable: Tab picks the inlet, Enter lays it and Esc cancels;
    - **Enter** opens, **B** bypasses, **M** mutes, **Delete** removes.
    - Every step is announced.
  - **Refusals.** Every edit is dry-run through the same `editPatch` checks first. A loop, or anything else the engine would refuse, is said in the status bar, and no cable is left behind.
  - **Undo.** Every change is one undo step with a named label, for example "Patcher: connect".
- **The effect window** of an inner effect names its Patcher ("Patcher · Ins 1 · Drums"). The mixer slot reads "Patcher · Effects inside: 3".
- **FX chain presets:** **Save FX chain** is disabled, with a reason, on an insert that holds a Patcher. The mock now refuses it the way `fx_chains.rs` does.
- **CLI and agents:**
  - `refuse_unreleased` is removed;
  - `add-fx --type patcher` works;
  - `apply` takes `editPatch`;
  - `context` shows each Patcher's `patch`;
  - `schema` explains it, with an example.
- **Docs:**
  - `site/docs/mix.html` gains "Run effects side by side: the Patcher", with steps, gestures, keys, limits and a picture;
  - `docs/cli.md` gains an `editPatch` example;
  - both note the `.wavechain` refusal.

### UI perf
`pnpm --dir ui perf --label before` on `80431a5` (this PR's previous head) and `--label after` on this branch: production build, 3 runs each, the scenarios this PR touches (`boot`, `replace`, `fxParam`, `windows`, `fader`), then `perf:compare`.

**0 regressions, 0 improvements: all 238 metrics are within noise.** `findFx` now also looks inside Patchers, and that costs nothing measurable on the large fixture.

<details><summary>perf:compare</summary>

| metric | base | new | change | tolerance | |
|---|---:|---:|---:|---:|---|
| **boot_large.toInteractive.median** | 637.6 ms | 629.7 ms | -1 % | ±153.02 ms |  |
| **boot_large.toInteractive.p95** | 679.6 ms | 708 ms | +4 % | ±295.63 ms |  |
| **boot_small.toInteractive.median** | 508.7 ms | 500.5 ms | -2 % | ±83.94 ms |  |
| **fader_drag.pointermove.frame.median** | 4.4 ms | 3.6 ms | -18 % | ±2.38 ms |  |
| **fader_drag.pointermove.frame.p95** | 80.7 ms | 52.5 ms | -35 % | ±69 ms |  |
| **fader_drag.scriptMsPerInteraction** | 0.65 ms | 0.61 ms | -6 % | ±0.5 ms |  |
| **fx_param.pointermove.frame.median** | 8.1 ms | 8.25 ms | +2 % | ±7.78 ms |  |
| **fx_param.pointermove.frame.p95** | 157.1 ms | 180.8 ms | +15 % | ±377.04 ms |  |
| **fx_param.scriptMsPerInteraction** | 0.96 ms | 0.87 ms | -9 % | ±0.5 ms |  |
| **replace_load.replaceSync.median** | 33.45 ms | 36.65 ms | +10 % | ±8.03 ms |  |
| **replace_load.replaceToFrame.median** | 79.8 ms | 83.35 ms | +4 % | ±11.97 ms |  |
| **replace_oneClip.replaceToFrame.median** | 12.95 ms | 13.2 ms | +2 % | ±1.3 ms |  |
| **replace_same.replaceSync.median** | 2.75 ms | 2.1 ms | -24 % | ±2.06 ms |  |
| **replace_same.replaceToFrame.median** | 14.05 ms | 14.05 ms | 0 % | ±1.9 ms |  |
| **win_fxWindow.close.median** | 10.1 ms | 11.55 ms | +14 % | ±13.33 ms |  |
| **win_fxWindow.open.median** | 25.6 ms | 25.75 ms | +1 % | ±6.91 ms |  |
| **win_mixer.close.median** | 18.7 ms | 19.1 ms | +2 % | ±1.87 ms |  |
| **win_mixer.open.median** | 60.7 ms | 54 ms | -11 % | ±33.69 ms |  |
| **win_pianoRoll.close.median** | 16.6 ms | 13.45 ms | -19 % | ±5.98 ms |  |
| **win_pianoRoll.open.median** | 25.55 ms | 24 ms | -6 % | ±4.6 ms |  |
</details>

## Verification
- **New tests:**
  - **PR 3:**
    - `rt::patcher` unit tests (8): parallel branches with different latencies line up; level glide and mute; a kept module keeps its tail while a new cable fades in; a removed cable fades out on the old graph; an alignment move fades down and up; monitoring skips only the latent module, then lines up again; the tail is the longest path; routed-nowhere is silent and a passthrough is unity.
    - `tests/patcher_dsp.rs` (4): a one-module patch renders exactly like the effect in the slot; a split is the sum of its branches, lined up, in export at 44.1 and 48 kHz; cable level and mute; silence skipping cannot be heard with long tails.
    - `tests/patcher_live.rs` (2): rewiring while playing is click-free and allocation-free (with an allocation counter on the audio thread); the last of a burst of edits is what plays.
  - **PR 4:** `tests/patcher_inner.rs` (5): a module's own readings; automation reaches an inner module; a learned controller moves one; Listen hears the lined-up inlet; a hosted plugin module is vetted, passed through when missing, and its state kept across duplicate and undo. In the UI, `state/patcherInner.test.ts` (4) covers `findFx`, the store paths, swap type and move.
  - **PR 5:**
    - `PatcherMap.test.tsx` (10): placement; drawing; icons and flow arrows; keyboard connect and a loop refusal; level, mute and undo; arrows and delete; adding through the picker onto a cable; a Community effect inside and a replace from the picker.
    - `verb_tests.rs`: `the_patcher_is_made_rewired_shown_and_its_effects_addressed_from_the_cli` replaces the old refusal test. It covers `add_fx`, `apply editPatch`, a refused loop that leaves the revision unchanged, `context`, `set_param` and `load_preset` on an inner effect.
    - `e2e/patcher.spec.ts`: the whole journey in the browser. Picker search, the map, add an effect through the picker, drag-wire it, the loop refused, move a box, mute and set a cable, then open the inner window.
- **Gates** (on `734aff9`, merged with current `main`):
  - `cargo test --workspace`: **2562 passed, 0 failed**.
  - `cargo fmt --all --check`: clean.
  - `cargo clippy --workspace --all-targets -- -D warnings`: clean **except `needless_range_loop`**, a lint that is new in the container's clippy (Rust 1.97). It fires in 6 files this PR does not touch, such as `dsp/strip_eq.rs`, `resonator.rs` and `dsp/vocoder.rs`. It also fired in the new `rt/patcher.rs`, and I fixed that one. With that lint allowed, clippy is clean.
  - `pnpm --dir ui test`: **3320 passed** (305 files). `ccLearn.test.tsx` failed once while cargo was building alongside it, then passed 4 times in a row alone.
  - `pnpm --dir ui build`: builds.
  - `pnpm --dir ui test:e2e`: **203 passed**, `patcher.spec.ts` included.
- **Render equivalence:** the harness used for PRs 1–2 renders 5 projects (the demo, Obsidian, the sketch, a v1 fixture, and the sketch with effect chains), plus 3 variants edited through the refactored op paths (move and put in place, removing a key's insert, removing an effect). All 8 renders are bit-identical to the baseline taken before this branch (re-run after the review fixes).

## Known, not from this PR
Opening a project after the audio runtime exists clears `fx_errors` but keeps `live_fx`. A plugin's "missing" error, on a slot or a module, is then not shown again until the next graph change. This happens on `main` too, so I left it out of this PR. The hosted-plugin test opens its project before the runtime starts.
