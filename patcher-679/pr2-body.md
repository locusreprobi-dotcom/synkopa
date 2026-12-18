Part of #679: **PRs 1–2 of the 5** the plan splits the Patcher into. They are combined here as asked.
- **PR 1** adds a shared effect locator and audits its callers. No behavior change.
- **PR 2** adds the Patcher's graph as data, `editPatch`, undo, and browser-mock parity. The graph is **not processed yet**: a Patcher passes its input through, so no existing project sounds different.

PRs 3–5 (graph processing, inner-effect addressing, map UI and docs) build on this. The Patcher stays out of the FX picker, the desktop app and the CLI until PR 5.

Commits: `61fb90d` (PR 1, unchanged) and `80431a5` (PR 2 plus the review fixes below).

## Review fixes (CodeRabbit)
- **`moveFx` with duplicate insert ids.** `FxAt` / `FxAtMut` now carry `pos`, the insert's index in `Project::inserts`. `MoveFx` writes through that index instead of looking the insert up again by id, which picked the wrong insert when two inserts shared an id.
- **Cached sends that were never sent.** `send` now returns whether the audio queue accepted the command.
  - `live_fx`, `sent_params`, `sent_maps` and the FX data cache are updated only after a successful send.
  - When the queue is full and a graph, mix or parameter command is dropped, `graph_retry` / `mix_retry` make the next housekeeping sync send it again.
  - Test: `a_dropped_graph_and_dropped_params_go_out_again` fills the queue, makes an edit, drains the queue, and checks that the graph and the parameters arrive.

## PR 1: one locator for "where is effect *N*"
`crates/engine/src/fx_locate.rs` gives every "where is effect *N*" question one home. Each caller states which of two questions it asks:

| Question | Read | Mutable | Iterate |
|---|---|---|---|
| **Addressable**: any effect the project can name by id (identity, id collisions, key and error bookkeeping) | `locate_fx` | `locate_fx_mut` | `addressable_fx`, `for_each_addressable_mut` |
| **Slot**: an effect directly in an insert's serial chain (move, remove, put in place, per-slot processors) | `fx_slot` | `fx_slot_mut` | `chain_fx` |

Each answer is an `FxAt { insert, pos, slot, owner, module, fx }`, or an `FxAtMut` that holds the insert's id.
- `owner` and `module` name the Patcher and the module index of an inner effect. Both are `None` for a slot.
- **API changes since the first push:**
  - `addressable_fx_mut` (an iterator) is replaced by `for_each_addressable_mut` (a callback), because it now reaches into patches.
  - `pos` and `module` are new fields.
- An id found more than once, with at least one copy inside a patch, is ambiguous: `locate_fx` returns `None`.
- `Project::find_fx` keeps its signature and stays slot-only. It now lives in `fx_locate.rs`.

The caller audit from the first push still holds:

<details><summary>Caller audit (A: addressable, B: slot for good, C: becomes addressable in PR 4)</summary>

**A: identity.** These callers moved to `locate_fx` / `addressable_fx`:
- `ops.rs` `PutFx` existence check
- `ops.rs` `RemoveInsert` key clearing
- `engine/graph.rs` `fx_errors` presence
- `project_key.rs` `current_key`
- `engine/render.rs` `decay_hold_s`

**B: slot operations.** These stay on slot traversal permanently:
- `ops.rs`: `MoveFx`, `RemoveFx`, the `PutFx` slot paths, `PutInsert`
- `routing.rs` sidechain ordering
- `build_graph`: the slot loop and latency sums
- render chain truncation and stems
- `variation.rs`, `sound_audition.rs`, `masking.rs`
- legacy migrations, `demo.rs`, `project_zip.rs`
- app chains and slots: sidechain-to, mastering replace, project context, `fx_chains.rs`, `mix_assist.rs`, `midi_actions.rs`, `plugins.rs` clears

**C: PR 4 opt-in.** These stay slot-only until their runtime support lands:
- `midi_cc.rs`
- `resolve_target_with`
- the automation plugin-target check
- processor id and kind sets, `sent_params`, `sent_maps` and warp maps
- the hosted-plugin lifecycle
- `vet_project`
- chord audition
- watch detail
- Master Listen `exclude_fx`
- fx-input render
- the app actions on an effect by id

**TypeScript:** `findFx` in `store.ts` (75 call sites) is **C** and moves to addressable lookup in PR 4.
</details>

## PR 2: the Patcher's graph as data
### Model (`model.rs`)
- `FxKind::Patcher`, with no parameters and no presets. `dsp::create` gives it a passthrough processor until PR 3.
- `Fx.patch: Option<Patch>` is serialized only on a Patcher. It holds two lists:
  - `modules: [{ fx, label, x, y }]`
  - `cables: [{ id, from, to, gain, mute }]`
- A cable end (`PatchEnd`) is `input` (From Synkopa), `output` (To Synkopa) or `module { id }`.
- Limits: `PATCH_MAX_MODULES = 32`, `PATCH_MAX_CABLES = 128`, `PATCH_MAX_GAIN = 2.0`.

### Ops (`ops.rs`, `patch.rs`)
- **`putFx` creating a Patcher** starts it with one unity cable from `input` to `output`. The cable's id comes from `nextId`.
- **`putFx` on an existing Patcher** edits only the slot's own controls: bypass, mix and preset. The graph stays as it is.
- **`putFx` on an inner effect** names the owning insert and gives no `index`. The effect keeps its insert and type, and its plugin or community package.
- **`removeFx` / `moveFx` on an inner effect** are refused with "effect *N* is inside Patcher *O*: remove it with editPatch".
- **`editPatch { patcherId, changes }`**: `add`, `remove`, `replace`, `duplicate`, `rename`, `move`, `connect`, `disconnect`, `level` and `mute`. The changes are applied to a copy. The final graph is checked as a whole, and the batch is applied completely or not at all. The checks, in order:
  1. the module and cable limits;
  2. ids: unique within the patch and unused anywhere else in the project;
  3. each module passes the ordinary effect checks, is not a Patcher, has no sidechain key, has a finite position, and has a name of at most 64 characters;
  4. each cable starts at From Synkopa or a module and ends at To Synkopa or a module, its modules exist, its level is 0–2, it does not repeat a route, and it does not loop back on itself;
  5. the graph has no cycle. A refusal names the cable that would close the loop.
- **`replace`** keeps the module's position and cable ids. It refuses to keep the old id, and it clears the name.
- **`duplicate`** makes an unconnected copy, offset by 40 px unless a position is given.
- **Dirty flags**:
  - structural changes (add, remove, replace, duplicate, connect, disconnect) re-plan the mixer;
  - `level` and `mute` only resend parameters;
  - `rename` and `move` change nothing at runtime.
- **Removing a module, a Patcher, or the insert that holds it** also drops, in the same undo step:
  - its cables;
  - automation lanes targeting it, and their clips;
  - MIDI bindings targeting it.
- **Nested Patchers and inner sidechain keys are refused on every write path:** `putFx`, `editPatch`, `putInsert` with embedded effects, and `set_project` (whole-project replacement). On a new insert, hosted plugin modules are dropped, the same rule ordinary plugin slots already follow.

### Ids, undo and files
- **The id high-water mark** (`nextId`):
  - covers patch ids on load;
  - advances on every valid edit;
  - is **kept across undo, redo and `set_project`**, so an id handed out before an undo is never handed out again.
  - Four existing tests compared the whole project after an undo. They now compare everything except `nextId` and assert that the mark did not move back.
- **A broken graph in a file** (a loop, a bad level, and so on) still opens:
  - the graph is kept as it is;
  - the owner shows "this Patcher's graph cannot be used: …" in `fx_errors`;
  - the Patcher passes its input through until a complete, valid `editPatch` repairs it.
  - The error is refreshed at every mixer sync, also headless.
- **`.wavechain` presets** refuse a chain that holds a Patcher, both on save and on load, with a clear message. Chains are rows of effects.
- **Not available yet in the app:** `refuse_unreleased` in `actions.rs` blocks creating a Patcher, and `editPatch`, from:
  - the desktop app;
  - the web bridge;
  - the CLI `apply` verb;
  - `add_fx`.

  An existing Patcher (from a file) can still have its own controls edited.

### Browser mock parity
- `ui/src/lib/patch.ts` is a port of `patch.rs` and the locator. It uses the same checks in the same order, with the same messages.
- `applyOps.ts` uses it for:
  - `putFx`: inner effects, Patcher creation, the "used more than once" check, keeping the graph;
  - `removeFx` / `moveFx` refusals and target drops;
  - `putInsert` / `removeInsert`;
  - `editPatch`.
- The store mirrors `editPatch` optimistically.
- The mock's undo, redo and history jumps keep the id high-water mark.
- `types.ts` adds `Patch`, `PatchModule`, `Cable`, `PatchEnd`, `PatchChange` and the `editPatch` op.
- **`ops.json`** gains a `patcher` base project and **41 rows (13 accepted, 28 refused)**. The rows cover:
  - creation;
  - an embedded insert with a hosted module dropped;
  - every change kind;
  - target drops on module, Patcher and insert removal;
  - inner `putFx`;
  - each refusal: loop, self-loop, repeated route, both directions, level, missing module or cable, project and in-batch id clashes, same-id replace, nested Patcher, inner key, the effect rules, name length, the 33rd module, a failing batch, a non-Patcher owner, a module as owner, inner index, inner insert change, inner key on `putFx`, inner `removeFx` / `moveFx`.
  - The fixture diff is purely additive.

## Verification
- **New tests:**
  - `patch::tests` (11): passthrough creation, a split graph, dirty flags, inner `putFx` rules, every refusal rule, limits at the boundary, replace/duplicate, target drops, keeping and repairing a broken graph, nested/keyed graphs on every path, embedded inserts.
  - `tests/patcher.rs` (5):
    - one undo step, with ids kept across undo and redo;
    - save and reopen;
    - a broken graph from a file is kept, reported and repaired;
    - `set_project` rules;
    - a Patcher renders bit-identical to the same insert without it.
  - `fx_locate::tests` (9): 3 new, covering modules after their Patcher, ambiguous inner ids, and duplicate insert ids.
  - `a_dropped_graph_and_dropped_params_go_out_again`.
  - `a_chain_with_a_patcher_is_neither_saved_nor_loaded`.
  - `the_patcher_cannot_be_made_from_the_app_or_the_cli_yet`.
  - A mock test: a Patcher edit is one undo step, and the id high-water mark survives undo and redo.
- **Render equivalence against `origin/main` 57d68fe** (the PR 1 harness, rerun on this commit):
  - the demo, obsidian and sketch projects;
  - the v1 fixture;
  - the sketch with keyed and chained effects, before and after `MoveFx`, in-place `PutFx`, `RemoveInsert` of the key source, and `RemoveFx`;
  - an fx-input render.

  All **9 renders are bit-identical** (same hashes; the 5 raw files are byte-equal).
- `cargo test --workspace`: 2539 passed, 0 failed, 41 ignored. The four post-undo comparisons above were updated and rerun.
- `cargo test --workspace --test ui_ops_fixture`: passes. It was regenerated with `WAVE_WRITE_FIXTURES=1`, then rerun without the variable.
- `pnpm --dir ui test`: 303 files, 3301 tests passed. This includes `mockParity.test.ts`: 267 tests, with the kind count now 34.
- `pnpm --dir ui build` (`tsc --noEmit` and `vite build`): clean.
- `cargo clippy --workspace --all-targets -- -D warnings -A clippy::needless_range_loop`: clean. With the local clippy (0.1.97), `needless_range_loop` fires in 6 DSP files this PR does not touch (`dsp/patina.rs`, `dsp/strip_eq.rs`, `dsp/vocoder.rs`, `poly/analog.rs`, `resonator.rs`, `sample_info.rs`), the same as on `main`.
- `cargo fmt --all --check`: clean.

**Not run:**
- `pnpm --dir ui test:e2e` (Playwright);
- the Windows and macOS CI jobs. No platform code was touched.
