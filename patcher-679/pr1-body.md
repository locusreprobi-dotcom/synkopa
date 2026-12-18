Part of #679 — PR 1 of the 5 the plan splits the Patcher into: **shared effect locator and caller audit, no behavior change.** No Patcher data, no editing command, no UI. PRs 2–5 (model and `editPatch`, graph processing, inner-effect addressing, map UI and docs) build on this.

## What changes

A new module, `crates/engine/src/fx_locate.rs`, gives every "where is effect *N*" question one home, and makes each caller say which of two questions it is asking:

| Question | Read | Mutable | Iterate |
|---|---|---|---|
| **Addressable** — any effect the project can name by id (identity, id collisions, key and error bookkeeping) | `locate_fx` | `locate_fx_mut` | `addressable_fx`, `addressable_fx_mut` |
| **Slot** — an effect sitting directly in an insert's serial chain, with its position (move, remove, put in place, per-slot processors) | `fx_slot` | `fx_slot_mut` | `chain_fx` |

Each answer is an `FxAt { insert, slot, owner, fx }` (or `FxAtMut`, which holds the insert's id so the effect can be borrowed mutably). `owner` names the slot effect that holds an inner effect; it is always `None` here, because today every addressable effect is a slot. PR 2 widens only the addressable set. The slot API stays slot-only for good.

`Project::find_fx` keeps its signature and stays slot-only (it now delegates to `fx_slot`). It is **not** silently widened: its production callers are exactly the ones that opt into inner lookup in PR 4, listed below.

The Rust callers were moved onto the helpers according to the audit. Every cross-insert `inserts.iter().flat_map(|m| m.fx…)` lookup or traversal of the project's effects in production code became `chain_fx` / `addressable_fx` / `fx_slot(_mut)` (net −23 lines outside the new module). The one exception is the legacy-file migration in `model.rs` (B). The runtime graph's own slot lookups in `rt.rs` (`Graph.inserts[].fx`) are untouched: processing a patch is PR 3. No UI code changes: the TypeScript audit is below, and the UI moves in PRs 4–5.

## Caller audit

### A — identity: addressable lookup (moved to `locate_fx` / `addressable_fx`)
Once a patch holds effects of its own, these must see them too. Today they get the same answer.

| Site | Why addressable |
|---|---|
| `ops.rs` `PutFx` existence check | An id already in the project, wherever it is, is this effect, so a second effect with that id is never inserted. Now also refuses an id whose `owner` is set (unreachable today; PR 2 gives inner effects their own edit path). |
| `ops.rs` `RemoveInsert` key clearing | Every effect keyed from a removed insert goes back to its own signal. |
| `engine/graph.rs` `fx_errors` presence check | A load error is kept for any effect still in the project. |
| `project_key.rs` `current_key` | A Tune with a scale states the key wherever it sits. |
| `engine/render.rs` `decay_hold_s` | Every Delay can extend the decaying tail of a render. |

### B — slot operations: stay on explicit slot traversal (`fx_slot` / `m.fx`), permanently
| Site | |
|---|---|
| `ops.rs` `MoveFx` (now via `fx_slot`), `RemoveFx`, `PutFx` insert-at-index and update in place (now via `fx_slot_mut`) | Slot order and slot edits. |
| `ops.rs` `PutInsert` (`fx` carried across, plugin slots dropped on a new insert) | Insert-level chain. |
| `routing.rs` sidechain-key ordering and validation | Mixer routing between inserts. |
| `engine/graph.rs` `build_graph` slot loop and latency sums | One processor per slot; a patch's inner graph and its delay compensation are PR 3. |
| `engine/render.rs` chain truncation for fx input, fx clears for stems and bounces, key handling | Slot ranges of one insert. |
| `engine/variation.rs`, `engine/sound_audition.rs`, `masking.rs` `keyed_from` | Per-insert chains. |
| `model.rs` legacy migrations (Reverb ids and others) | Old files have no patches. |
| `demo.rs`, `project_zip.rs` | Construction and packaging of whole chains. |
| app `actions.rs` sidechain-to (`keyed` / free Compressor on an insert), mastering-chain replace, project context JSON (`fx` of each insert), `fx_chains.rs` (.wavechain save and load), `mix_assist.rs`, `midi_actions.rs` free-insert check, `plugins.rs` clears | Chains and slots of one insert as the user sees them. |

### C — PR 4 opt-in: inner effects become addressable for editors, meters, automation and hosted plugins
These stay slot-only here (`find_fx`, `fx_slot(_mut)`, `chain_fx`). PR 4 moves each one to `locate_fx` / `addressable_fx` together with the runtime support that makes the inner effect reachable. Until then, widening them would point at effects with no processor, so it would be wrong to do it early.

| Site | Becomes addressable in PR 4 for |
|---|---|
| `engine/midi_cc.rs` value read (`find_fx`) and write (`fx_slot_mut`) of Mix / Fx targets | MIDI bindings and automation of inner parameters |
| `engine/graph.rs` `resolve_target_with` (3 sites) | automation targets |
| `engine.rs` automation plugin-target check | automation of hosted plugins inside a patch |
| `engine/graph.rs` processor id and kind sets, `sent_params`, `sent_maps`, warp maps (`chain_fx`) | parameter and map delivery to inner processors (their processors arrive in PR 3) |
| `engine/graph.rs` `snapshot_plugin_states`, plugin reload (`find_fx` + `fx_slot_mut`), hosted `retain` | hosted plugin lifecycle |
| `engine.rs` `vet_project` (`chain_fx`) | vetting hosted plugins inside a patch |
| `engine/chord_audition.rs` plugin state collection (`chain_fx`) | same |
| `engine.rs` watch detail (`fx_slot`) | meters and analysers on inner effects |
| `engine/analysis.rs` Master Listen `exclude_fx` | excluding an inner effect |
| `engine/render.rs` fx-input render (`find_fx` ×2) | rendering an inner effect's input |
| app `actions.rs`: `sidechain --fx`, Master Listen, `set_param`, `preset`, `hosted_plugin`, plugin hosting reload (`chain_fx`); `chords_actions.rs`; `plugins.rs` `hold_project` (`chain_fx`); `fx_chains.rs` failed-load report | CLI and app actions on an inner effect by id |

### TypeScript (audit only; no change in this PR)
- `ui/src/state/store.ts` `findFx(fxId)` is slot-only (inserts → `m.fx`). It has 75 call sites outside tests: `FxWindow.tsx` 26, `fx/warp.ts` 9, `fx/eqEdit.tsx` 8, `state/actions.ts` 8, `App.tsx` 6, `pluginHeader.ts` 3, `PumpFollow.tsx`, `sidechain.ts`, `pluginWindows.ts` 2 each, and one each in `eqStrips`, `PumpCurves`, `ChordsCoach`, `BloomPanel`, `MusicDialog`, `MidiMapsDialog`. All of them are **C**: effect windows, editors, meters, plugin windows and MIDI maps open on an effect id. They move to an addressable `findFx` in PR 4.
- Slot-order code stays **B**: mixer strip slot rendering and drag order, `MoveFx` / sidechain selection on an insert, chain save and load.
- `ui/src/api/mock.ts` mirrors the engine. Its private `findFx` and its `inserts.flatMap(m => m.fx)` traversals (plugin held, errors, presence, Master Listen, fx input) get the same A/C split for mock parity in PR 2 (addressable model) and PR 4 (addressing).

## Verification
- **New unit tests** (`fx_locate::tests`, 6): slot lookup names insert and position; missing ids (including insert ids and an empty project) are `None` in every helper; mutation through `fx_slot_mut` / `locate_fx_mut` changes only the named effect; `chain_fx`, `addressable_fx` and `addressable_fx_mut` visit effects in exactly the old `inserts → fx` order; slot and addressable lookup return the same reference while every effect is a slot; mutable iteration reaches every effect.
- **Render equivalence against the pre-change checkout** (`origin/main` 57d68fe vs this branch). A scratch example (not committed) rendered 8 s plus a 2 s tail at 48 kHz from:
  - `demo`, `obsidian`, `sketch`, and the old-format fixture `tests/fixtures/demo_v1.wave` loaded through `Engine::open`;
  - the sketch with an EQ, a Compressor keyed from Drums and a Delay on Bass and a Reverb on Master, before and after each refactored op: `MoveFx`, `PutFx` in place, `RemoveInsert` of the key source (the key goes back to `None`), and `RemoveFx`;
  - `render_fx_input` of the keyed Compressor.

  All 9 renders are **bit-identical** (FNV-1a of every sample's bits, plus `cmp` of the raw f32 files). The baseline itself was rendered twice and matched itself.
- `cargo test -p wave-engine`: 1614 passed, 0 failed, 6 ignored.
- `cargo test -p wave-app`: 350 passed, 0 failed, 12 ignored (under `xvfb-run`).
- `cargo clippy --workspace --all-targets -- -D warnings`: clean for everything this PR touches. With the local toolchain (clippy 0.1.97), `needless_range_loop` fires in 6 untouched DSP files (`dsp/patina.rs`, `dsp/strip_eq.rs`, `dsp/vocoder.rs`, `poly/analog.rs`, `resonator.rs`, `sample_info.rs`), the same on `main`. With that one lint allowed, the whole workspace passes `-D warnings`.
- `cargo fmt --all --check`: clean.

Not run: the UI gates (no UI file changes), and the Windows and macOS CI jobs (no platform code touched).
