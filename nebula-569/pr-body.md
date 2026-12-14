Closes #569

Nebula puts every factory sound in one window. Type what you want to hear, click a result, and it plays the selected channel's notes on that exact patch, looped at the project tempo. Browsing changes nothing until you press **Add channel** or **Replace**.

![Nebula at 1366×768: "warm soft keys without bells", Cloud Keys selected, playing the Velvet bass line of Night Tram](https://raw.githubusercontent.com/locusreprobi-dotcom/synkopa/9b05ff730431ab256e3d86f6c1b21d140a87c249/nebula-569/nebula.png)

**Demo with sound (46 s, mp4):** [nebula-demo.mp4](https://raw.githubusercontent.com/locusreprobi-dotcom/synkopa/9b05ff730431ab256e3d86f6c1b21d140a87c249/nebula-569/nebula-demo.mp4). It shows one phrase on three engines, cancelling with zero edits, and Replace followed by Undo. A silent preview is below.

![Demo: the Velvet bass line on Synth, Hybrid and Resonator; Esc twice leaves Undo empty; Replace then Ctrl+Z](https://raw.githubusercontent.com/locusreprobi-dotcom/synkopa/9b05ff730431ab256e3d86f6c1b21d140a87c249/nebula-569/nebula-demo.gif)

The UI in the video is the browser build (mock backend). The audio is the Synkopa engine rendering the same 16 notes of Night Tram's *Velvet bass* (Low road, 91 BPM) on each sound, level-matched. Each sound starts after the render time measured below, and the loop position carries across switches as the engine does it. The three renders on their own: [Synth · Warm Bass](https://raw.githubusercontent.com/locusreprobi-dotcom/synkopa/9b05ff730431ab256e3d86f6c1b21d140a87c249/nebula-569/audio/velvet-bass-line-synth_Warm-Bass.mp3), [Hybrid · Wood Bass](https://raw.githubusercontent.com/locusreprobi-dotcom/synkopa/9b05ff730431ab256e3d86f6c1b21d140a87c249/nebula-569/audio/velvet-bass-line-hybrid_Wood-Bass.mp3), [Resonator · Log Drum Bass](https://raw.githubusercontent.com/locusreprobi-dotcom/synkopa/9b05ff730431ab256e3d86f6c1b21d140a87c249/nebula-569/audio/velvet-bass-line-resonator_Log-Drum-Bass.mp3).

## What changed

### Where to open it
- **View → Find a sound…**
- **Channel Rack → + Channel → Find a sound…** (adds a channel)
- **Channel → Replace → Find a sound…** (replaces that channel)

The existing preset menus are unchanged; only the new entry is added at the top.

| Before (main) | After |
|---|---|
| ![Replace submenu on main](https://raw.githubusercontent.com/locusreprobi-dotcom/synkopa/9b05ff730431ab256e3d86f6c1b21d140a87c249/nebula-569/before-replace.png) | ![Replace submenu with Find a sound…](https://raw.githubusercontent.com/locusreprobi-dotcom/synkopa/9b05ff730431ab256e3d86f6c1b21d140a87c249/nebula-569/after-replace.png) |
| ![+ Channel menu on main](https://raw.githubusercontent.com/locusreprobi-dotcom/synkopa/9b05ff730431ab256e3d86f6c1b21d140a87c249/nebula-569/before-channel.png) | ![+ Channel menu with Find a sound…](https://raw.githubusercontent.com/locusreprobi-dotcom/synkopa/9b05ff730431ab256e3d86f6c1b21d140a87c249/nebula-569/after-channel.png) |

### Catalog and map (`crates/engine/src/nebula.rs`, `crates/engine/examples/nebula_gen.rs`, `scripts/nebula-data.mjs`)
- **Sources:** Synth and Hybrid banks, Synkopa Instruments, the Resonator `RES_PRESETS` (read from the UI module, so there is no second copy) and Music Box. Plugins are not included.
- **Per sound:** a stable id `<source>/<patch>`, the localized name the menus already use, a primary role plus secondary roles, 15 descriptor scores, and a hash of the patch definition.
- **Probe:** every sound is rendered offline through the real engine (`Engine::render_probe`, a dry one-channel project). Each probe plays three held keys (C3, C4, C5, or G1/D2/A2 for basses), moved into the instrument's range, at velocity 0.8 and 120 BPM. Each render is measured at matched loudness; a silent render is listed as omitted with the reason.
- **Features (hand-built, no trained model):** a 24-band log-mel spectrum, envelope (attack, ring, sustain, decay slope), motion (spectral flux, AM and FM), and spectral centroid, spread, flatness, chance-corrected harmonicity and stereo width.
  - No pretrained audio embedding is used: the app downloads nothing at runtime, and the generator downloads nothing either.
- **Neighbours:** the five nearest sounds in the standardized feature space, across all engines.
- **Map:**
  - a seeded 2D projection (classical MDS, then SMACOF weighted toward near pairs), spread per axis, with collisions pushed apart;
  - regions labelled from seeded k-means, with distinct labels;
  - dots coloured by role;
  - positions stay fixed while filtering, and only matching dots stay lit.
- **Data file:** `ui/src/data/nebula.json` (138 KB, loaded lazily the first time Nebula opens). It stores a fingerprint of the catalog, the seed and the generator command.
  - The UI recomputes the fingerprint from the live Synth and Hybrid banks. If they differ, Nebula says the map is out of date and shows only the list.
  - An engine test checks that the shipped file matches the factory catalog.

### Search (`ui/src/lib/nebulaSearch.ts`)
- **Vocabulary:** roles, descriptors with synonyms, and the instrument names, in English and Polish (stemmed, diacritics folded).
- **Exclusions:** *without / no / bez*. "Without bells" also excludes sounds that measure as metallic.
- **Filters:** role chips, an instrument menu and Favourites.
- **Feedback:** each result shows the words it matched. Words Nebula did not understand are listed. A query in which nothing was understood returns no results instead of the whole list.

### Audition (`crates/engine/src/engine/sound_audition.rs`, Tauri command `sound_audition`)
- **My pattern** loops the selected channel's unmuted notes in the open pattern at the project tempo, on the candidate patch alone (no inserts, sends or EQ), at −18 LUFS (peak ≤ 0.98).
  - When you switch sounds, the new loop keeps the old one's position, with a 12 ms crossfade.
  - With no channel, no pattern or no notes it plays **Note** (one held C4) and the status line says why.
- **Safety:**
  - Opening Nebula stops the transport. An audition is refused while the song plays, so nothing ever sounds twice.
  - Renders are bounded (one loop plus its tail folded onto the start) and can be cancelled. Arrow-key browsing is debounced, and the most recent selection wins.
- **Cache:** an 8-entry LRU, keyed on project revision, patch, notes, mode, loop length and recordings.
- **Esc** stops; a second Esc closes.
- **No edits while browsing:** no undo entry and no dirty flag. **Add channel** creates exactly the patch you heard, as one undo step.
- **Replace** keeps the channel's notes, id, colour, level, pan, insert and routing, as one undo step. If automation or MIDI links point to knobs the new instrument does not have, Nebula asks first.

### Also fixed
- **Esc closing the window behind a dialog:** the Esc that closes a modal dialog also reached the app's handler, which then closed the window behind it (for example, the Channel Rack behind Nebula).
  - `ui/modal.ts` now keeps that key as the dialog's.
  - Regression test in `modal.test.tsx`; it fails on main.

### Guide
- New section [Find a sound by describing it: Nebula](https://github.com/locusreprobi-dotcom/synkopa/blob/feat/nebula-sound-finder/site/docs/instruments.html) in *Instruments*, with the screenshot above.

## Review checkpoints

### Coverage
| Source | In catalog | On the map | Left out |
|---|---:|---:|---|
| Synth | 112 | 112 | — |
| Hybrid | 41 | 40 | **Reverse Shimmer**: renders silent in every probe, even with long holds. This looks like a bug in the factory preset and is worth a separate look. |
| Synkopa Instruments | 17 | 17 | — |
| Resonator | 22 | 22 | — |
| Music Box | 1 | 1 | — |
| **Total** | **193** | **192** | |

### How well the map keeps neighbours
- **5-NN preserved** (of each sound's five nearest neighbours in feature space, the share that are also among its five nearest on the 2D map): **43 %**. Chance is 2.6 %.
- **10-NN preserved:** 55 %.
- **Cross-engine neighbours:** 36 % of all neighbours come from a different engine.
- **Read this honestly:** the list of five neighbours comes from the full feature space. The 2D picture loses the rest.
- Generation takes about 100 s on 4 cores. Re-running `node scripts/nebula-data.mjs --kits <dir>` produces the same file, except for the timing field.

### Held-out descriptions (20 queries, 10 English and 10 Polish, top 5)
These were written after the vocabulary was frozen. The test is `ui/src/lib/nebulaEval.test.ts`; setting `NEBULA_EVAL_OUT` writes this table.

**Caveat:** "relevant" is judged by the catalog role plus the same measured descriptors (score ≥ 60). So this table checks parsing and ranking. It does **not** check whether "warm" matches what a listener hears; the blind clips below are for that.

| Lang | Query | Top 5 (✓ relevant) | P@5 | Matched | Not understood |
|---|---|---|---|---|---|
| en | warm, soft keys with a little movement | ✓ Boards VHS (synth)<br>✓ Cloud Keys (hybrid)<br>✓ Glass Keys (hybrid)<br>✓ Tape Piano (hybrid)<br>✓ Dust Piano (hybrid) | 5/5 | keys, warm, soft, evolving | — |
| en | soft keys without bells | ✓ Cloud Keys (hybrid)<br>✓ Starlight Keys (synth)<br>✓ Keys Soft (synth)<br>✓ Lo-fi Pad (synth)<br>✓ Boards VHS (synth) | 5/5 | keys, soft | — |
| en | short bright pluck | ✓ Pluck Vocal (synth)<br>✓ Pluck Future (synth)<br>✓ Ladder Pluck (synth)<br>✓ Arp Sync (synth)<br>✓ Pluck Glass (synth) | 5/5 | pluck, short, bright | — |
| en | deep dark bass | ✓ Formant Bass (synth)<br>✓ Click Bass (synth)<br>✓ 808 Deep (synth)<br>✓ Sync Bass (synth)<br>✓ Breath Sub (hybrid) | 5/5 | bass, deep, dark | — |
| en | airy evolving pad | ✓ Flume Shimmer (synth)<br>✓ Uplifter (synth)<br>✓ Analog Pad (synth)<br>✓ Chrysalis Pad (synth)<br>✗ Pad Warm (synth) | 4/5 | pad, airy, evolving | — |
| en | glassy chime that rings for a long time | ✓ Glockenspiel (keys)<br>✗ Dark Chime (hybrid)<br>✗ FM Bell (synth)<br>✓ Subterranean Gong (resonator)<br>✓ Temple Bell (resonator) | 3/5 | bell, metallic, long | time |
| en | mellow electric piano | ✓ Wurlitzer EP200 (keys)<br>✓ Electric Grand CP80 (keys)<br>✗ Pianet T (keys)<br>✗ FM Electric Piano (keys)<br>✓ Tape Piano (hybrid) | 3/5 | keys, warm | — |
| en | gentle strings | ✓ Cello Horizon (resonator)<br>✓ Flute (synth)<br>✓ Strings (synth)<br>✓ String Section (keys)<br>✓ Flute (keys) | 5/5 | orchestral, soft | — |
| en | gritty lo-fi texture | ✓ Crystal Cascade (synth)<br>✓ Glass Shimmer (synth)<br>✓ Microcosm Pad (synth)<br>✓ Cloud Drift (synth)<br>✓ Wind Noise (synth) | 5/5 | texture, noisy | — |
| en | something nostalgic for a film score | — (no sound matches) | not readable | — | nostalgic, film, score |
| pl | ciepłe miękkie klawisze | ✓ Lo-fi Pad (synth)<br>✓ Cloud Keys (hybrid)<br>✓ Boards VHS (synth)<br>✓ Felt Ghost (hybrid)<br>✓ Glass Keys (hybrid) | 5/5 | keys, warm, soft | — |
| pl | krótki jasny pluck | ✓ Pluck Vocal (synth)<br>✓ Pluck Future (synth)<br>✓ Ladder Pluck (synth)<br>✓ Arp Sync (synth)<br>✓ Pluck Glass (synth) | 5/5 | pluck, short, bright | — |
| pl | głęboki ciężki bas | ✓ Click Bass (synth)<br>✓ Formant Bass (synth)<br>✓ Sync Bass (synth)<br>✓ Growl Bass (synth)<br>✓ Warm Bass (synth) | 5/5 | bass, deep | — |
| pl | pad bez dzwonków | ✓ Analog Pad (synth)<br>✓ Bowed Glass Pad (resonator)<br>✓ Chrysalis Pad (synth)<br>✓ Dusk Tape Pad (synth)<br>✓ Pad Choir (synth) | 5/5 | pad | — |
| pl | metaliczne dzwonki | ✓ FM Bell (synth)<br>✓ Glass Bell (hybrid)<br>✓ Warehouse Pipe Stab (resonator)<br>✓ Dark Chime (hybrid)<br>✓ Tubular Bells (keys) | 5/5 | bell, metallic | — |
| pl | delikatne smyczki | ✓ Cello Horizon (resonator)<br>✓ Flute (synth)<br>✓ String Section (keys)<br>✓ Flute (keys)<br>✓ Solo Violin (keys) | 5/5 | orchestral, soft | — |
| pl | szeroki pad z ruchem | ✓ Piano Pad (hybrid)<br>✓ Pad Warm (synth)<br>✓ Pad Choir (synth)<br>✓ String Machine (hybrid)<br>✓ Uplifter (synth) | 5/5 | pad, wide, evolving | — |
| pl | mocny krótki bas | ✓ Log Drum Bass (resonator)<br>✓ Tom Bass (resonator)<br>✓ Wood Bass (hybrid)<br>✓ Glass 808 (hybrid)<br>✓ Click Bass (synth) | 5/5 | bass, punchy, short | — |
| pl | ciemna tekstura | ✓ Bowed Steel (hybrid)<br>✓ Dark Matter (hybrid)<br>✓ Vinyl Bed (hybrid)<br>✓ Rain on Glass (resonator)<br>✓ Microcosm Pad (synth) | 5/5 | texture, dark | — |
| pl | coś jak deszcz za oknem | — (no sound matches) | not readable | — | deszcz, za, oknem |

Mean P@5 over the 18 readable queries: 0.94; 18/18 have at least 3 relevant in the top 5.

**Misses and weak spots:**
- The two paraphrases about mood and imagery are not understood. Nebula says so and shows nothing.
- "glassy chime that rings for a long time" includes Dark Chime and FM Bell, which score 49 and 48 on "long", just under the cut.
- "mellow electric piano" ranks Pianet T and FM Electric Piano, which score 51 and 34 on "warm".
- "gentle strings" returns flutes, because the role is *Strings & winds*.

### Blind A/X/Y listening set (12 anchors)
- **Set:** [blind/](https://github.com/locusreprobi-dotcom/synkopa/blob/9b05ff730431ab256e3d86f6c1b21d140a87c249/nebula-569/blind) has 12 anchors spread over the roles, three clips each (A = the anchor, then X and Y): the same 2-bar phrase, level-matched to −18 LUFS.
- **What X and Y are:** one is A's nearest neighbour. The other is a sound **of the same role** at median distance. (A "farthest" sound would be a pad against a bass, which is too easy.)
- **How to listen:** pick which of X/Y sounds closer to A, then check [key.json](https://github.com/locusreprobi-dotcom/synkopa/blob/9b05ff730431ab256e3d86f6c1b21d140a87c249/nebula-569/blind/key.json).
- **My limit:** I couldn't listen to these myself, so this is for the review.
- **Doubtful pairs by name:** 08 Crystal Cascade → Fanfare Brass, 09 Uplifter → Razor Brass and 12 Worn Tape → Flute are pairs I would expect listeners to reject.

### Latency (release build, 4-core Xeon)
Measured through `Engine::audition_sound` with the Velvet bass line (16 notes, 4 bars at 91 BPM, about 10.5 s of audio). A Synkopa Instruments bank is loaded once and kept, as the app's `keys::audition_bank` does.

| Sound | Engine | First play (cold) | Again (warm) | Notes |
|---|---|---|---|---|
| Warm Bass | synth | 590 ms | 0.0 ms (from memory) | 16 notes |
| Wood Bass | hybrid | 592 ms | 0.1 ms (from memory) | 16 notes |
| Log Drum Bass | resonator | 310 ms | 0.0 ms (from memory) | 16 notes |
| Grand Piano | keys | 679 ms (incl. 631 ms loading the recordings) | 0.1 ms (from memory) | 16 notes |
| String Section | keys | 257 ms (incl. 207 ms loading the recordings) | 0.0 ms (from memory) | 16 notes |
| Cloud Keys | hybrid | 1338 ms (incl. 638 ms loading the recordings) | 0.1 ms (from memory) | 16 notes |

Cold time is one 4-bar render; a shorter pattern is proportionally faster. Arrow-key browsing is debounced (120 ms), and an older render is cancelled when you move on.

### More screenshots (1366×768)
| Polish query | Query it does not understand |
|---|---|
| ![ciepłe miękkie klawisze](https://raw.githubusercontent.com/locusreprobi-dotcom/synkopa/9b05ff730431ab256e3d86f6c1b21d140a87c249/nebula-569/nebula-pl.png) | ![Not understood: nostalgic, film, score; 0 of 193; map dimmed](https://raw.githubusercontent.com/locusreprobi-dotcom/synkopa/9b05ff730431ab256e3d86f6c1b21d140a87c249/nebula-569/nebula-not-understood.png) |

## Tests
- **Engine** (`cargo test -p wave-engine`: 756 lib tests plus the integration tests, all pass):
  - `nebula::tests` (11): features on synthetic tones, noise, sweeps and tremolo; the seeded map is stable; neighbours; k-means; the shipped JSON matches the factory catalog (drift).
  - `sound_audition::tests` (6): plays the channel's notes without touching the project; falls back to Note with a reason; the loop position carries across a switch, sample-exact after the crossfade; level matching; the cache is dropped when tempo changes; cancellation.
- **UI** (`vitest`: 2978 tests, all pass):
  - `nebulaSearch.test.ts` (9): EN/PL vocabulary, negation, unknown words, ranking, names, coverage, resonator hashing, drift detection, FNV.
  - `nebulaEval.test.ts` (1): the held-out table.
  - `Nebula.test.tsx` (9):
    1. auditioning is read-only (same revision, nothing to undo);
    2. arrow keys, with the latest selection winning;
    3. the no-channel and Note fallbacks;
    4. Esc stops, then closes, and cancels a pending audition;
    5. opening stops playback;
    6. Add channel is one undo step with the exact patch;
    7. Replace keeps id, level, pan, insert, colour and notes, survives save/load as JSON, and undo restores the channel;
    8. the automation warning;
    9. favourites, role filter, and the stale-map fallback.
  - `modal.test.tsx`: the closing Esc stays with the dialog.
  - `replaceMenu.test.tsx`: Replace still lists exactly what + Channel lists.
- **Other checks:** `tsc`, `vite build`, `cargo check -p wave-app`, `cargo fmt`. `cargo clippy` reports no warnings in the new code.
- **e2e** (contextMenus, channelRack, dialogs, pluginStore, localization, boot, legibility): 29 of 30 pass.
  - **The failure:** `legibility.spec.ts › 1366 × 768` fails with "crowded targets under 24 px (F6)".
  - **Not from this branch:** it fails the same way on main at 76af75d.

## Limits
- **Descriptors:** a fixed vocabulary, not free-form language understanding. Moods and comparisons are reported as not understood.
- **Descriptor scores:** percentile ranks of hand-built features across this catalog. "Metallic" on a bass means "more inharmonic than most sounds here", not a listener's judgement.
- **Synkopa Instruments:** need their recordings downloaded. Without them, the audition reports the same error as the instrument does.
- **Web demo:** `sound_audition` is wired for the desktop app (Tauri) and the browser mock only, not the web demo backend.
