Closes #696

## Problem
**Fit song** (Shift+4, or the button beside the overview) and resizing the overview were both limited to 4 px per beat. In a 1,600 px view that fits only 100 bars, so a 112-bar song was cut off on the right.

## Fix
- **The zoom-out limit now depends on the song.** It stays at 4 px per beat, or goes lower when that's needed to show the whole song (plus the overview's usual room after it) across the view. It never goes below 0.05 px per beat. Short songs fit exactly as before.
- **All the playlist's zoom controls use the new limit:** Fit song, dragging the overview's ends, Ctrl+wheel over the overview, Ctrl+wheel over the clips, Page Down and the zoom box.
- **Zooming out never zooms in.** If the view is already further out than the limit (for example after clips were deleted), a zoom-out step leaves it where it is (Ctrl+−, the wheel).
- **The grid stays readable when zoomed far out.** Below 4 px per beat, beat lines are left out and bar lines are drawn every 2nd, 4th, … bar, so the grid doesn't turn solid. At 4 px per beat and above the grid draws exactly as before.
- **No new button.** This reuses the existing overview and Fit song controls.
- **A view change, not an edit.** No clip is moved, resized or selected.

A zoom below 4 px per beat isn't restored after a restart: the saved layout still accepts 4–1024. The view falls back to its default zoom, and Shift+4 fits the song again.

## Before / after
A 112-bar song (the last clip ends at beat 448), after Fit song, in a 1920 px window:

| Before: stops at bar 92 | After: bars 1–112 |
|---|---|
| ![before](https://raw.githubusercontent.com/locusreprobi-dotcom/synkopa/1aa255d9db976b7b39dc207bb40b26b29110a27b/fit-696/before.png) | ![after](https://raw.githubusercontent.com/locusreprobi-dotcom/synkopa/1aa255d9db976b7b39dc207bb40b26b29110a27b/fit-696/after.png) |

## Review fixes (CodeRabbit)
| Finding | Fix |
|---|---|
| Ctrl+− and View → Zoom out stopped at the current zoom below 4 px per beat | They now share the Playlist's song-aware limit (`A.setZoomFloor`, set while the Playlist is shown). A zoom-out step still never zooms in. The e2e test does Ctrl+= then Ctrl+− back to the fit zoom. |
| Ruler numbers crowded at very low zoom | Below 4 px per beat, the ruler keeps doubling its interval past every 32nd bar until the numbers are at least 40 px apart. At 4 px per beat and above it is unchanged. |
| Bar-line spacing depended on the repaint rectangle | Lines are thinned by each bar's own meter (`barLinesDrawn`), so a partial repaint draws exactly the lines a full paint draws there. A regression test covers a 4/4 → 3/4 change at beat 100. |
| Short meters were thinned at 4 px per beat and above | Every bar line is drawn at 4 px per beat and above, in any meter. The test includes a 1/16 meter. |

**The e2e failure in CI** (`localization.spec.ts:5`, timed out waiting for the Piano roll window) is in a test this PR doesn't touch. It passed locally twice in a row on this branch (`--repeat-each=2`).

## Tests
- **`ui/src/lib/viewNav.test.ts`:** `zoomFloor`.
  - It keeps 4 px per beat while the song fits.
  - A song whose last clip ends at beat 448 fits in 1,600 px (the old floor cut it off).
  - It never goes below the hard floor.
- **`ui/src/views/playlistDraw.test.ts`:** `barLineStep`, `barLinesDrawn` (full vs partial repaint, short meters) and the ruler's `rulerBarStep`. Every bar line is drawn at the usual zoom; zoomed further out, lines are thinned to stay at least 4 px apart.
- **`ui/e2e/fitView.spec.ts`:** new test "Fit song and the overview show a long song whole (#696)", with the last clip ending at beat 448.
  - Covers the button, Shift+4 after zooming in, Ctrl+= / Ctrl+−, and Ctrl+wheel out over the overview.
  - Checks that the project is unchanged afterwards.
  - It **fails on main** (the zoom stays at 4 px per beat) and passes with this change.

## Checks run (on 3ac8300)
| Check | Result |
|---|---|
| `tsc` | clean |
| `pnpm --dir ui test` | 303 files, 3268 passed |
| `pnpm --dir ui build` | OK |
| Playwright e2e (full suite) | 202 passed. 1 failed under load (takeSlip:35) and passed 3 times in a row when rerun alone. |

Not run: cargo tests, fmt and clippy. This PR does not change any Rust code.

## Docs
`site/docs/arrangement.html`: the Fit whole song paragraph says a long song fits too.
