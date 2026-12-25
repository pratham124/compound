# Design Rules

Project-specific UI, interaction, and motion rules for Compound (`apps/mobile/`).

## Surfaces

- **Primary CTAs use `ClayButton` (never the legacy flat `Button` bar), secondary add-item actions inside lists use `DashedAddTile`, and list rows use blob-free `RowCard`/`LinkRow`.**
  Why: keeps one cohesive visual language across Train, routines, and workouts so no screen looks unfinished or from an older era.
  <!-- 2026-12-15: "The other buttons should match what we have in start workout where u add exercise and hit done" -> "A"; approved Batch 12 Train restyle -->

- **Round and capsule glass chrome buttons always use `GlassIconButton`/`GlassButton` (`expo-glass-effect` with `palette.glass` fallback); never hand-roll glass circles or paint fallback glass inside a native iOS 26 header pill.**
  Why: matches native iOS Liquid Glass and prevents mismatched sizes or double-glass header pills.
  <!-- 2026-12-14: approved Batch 11 shared GlassIconButton matching the native Liquid Glass Edit pencil -->

- **Data and history sheets (such as `LastTimeSheet`) frame rows inside `RowCard` (`palette.card` on `palette.bg`) with a compact 1-line summary above and display-font (`type.headline`, tabular `numberVariant`) values, never bare text rows floating on the sheet background.**
  Why: bare rows on a half-sheet feel plain; framing them in `RowCard` with display numbers matches Compound's card-and-typography rhythm.
  <!-- 2026-12-15: "Feels a bit plain too" -->

## Interaction

- **Never stack a `presentation: 'modal'` screen on top of an already-modal sheet (render detail views in-sheet with `SheetBackButton`, or push normally from non-modal screens); dismiss exercise detail screens with `<` Back (`HeaderBackButton` or native back), never `"Done"`.**
  Why: modal-on-modal creates a stacked double-card popup at the top of the screen, and `"Back"` matches returning to the previous screen better than `"Done"`.
  <!-- 2026-12-15: "when they open the exercise from the routines page it's like a double popup so looks a bit weird and also replace the done with back" -->

- **Single-choice selection controls (`Chip` filter/choice pills, `SegmentedControl`, `DayTabs`) always fire `Haptics.selectionAsync()` when the active choice changes (`!selected`) and stay silent when tapping the already-selected option; pass `haptic="none"` to `PressableScale` so there is no double press-impact buzz.**
  Why: silent choice pills feel flat next to `SegmentedControl` and `DayTabs`, while firing only on change avoids buzzing when re-tapping the active choice.
  <!-- 2026-12-25: "theres no haptic feedback on the pill change, is that fine" -> "yes" -->

## Motion

- **Peer tab and day switches use a side-by-side horizontal track (never overlapping alpha crossfades on opaque cards) synced with a sliding tab pill on a critically damped spring (`{ damping: 33, stiffness: 320, mass: 0.85 }`, zero bounce; Reduce Motion snaps + `120ms` fade).**
  Why: instant cuts feel jarring, overlapping white cards flash/ghost, and short `withTiming` curves feel abrupt and mechanical compared to a critically damped iOS spring.
  <!-- 2026-12-15: "The animation when changing days with the top bar isn't smooth" -> "very sudden... should have a smooth transition that glides across" -> "flashes / a bit slow" -> picked critically damped spring -->

## Copy

- **Never display raw IDs (such as UUIDs) in user-facing UI when a referenced item is missing or not yet downloaded; show only the plain fallback label (such as `"Exercise unavailable"`) and omit any subtitle or metadata line that would otherwise print the raw ID.**
  Why: raw UUIDs look like broken debug output and carry no meaning to a user.
  <!-- 2026-12-25: "1. yes" (hide raw 36-char exercise ID line below "Exercise unavailable" on workout cards, matching routine days) -->

- **Omit section headings and empty-state placeholders (such as `"How to do it"` / `"No instructions listed."`) for fields that an item's kind cannot have; reserve empty-state copy for fields that can exist on that kind of item (such as bundled exercises missing instructions).**
  Why: showing `"No instructions listed."` when a user cannot add instructions makes it look like a missing field they forgot to fill in.
  <!-- 2026-12-25: "u can;t add instructions?" -> picked "2" (hide "No instructions listed." on custom exercises) -->

- **Match `accessibilityHint` copy to what the destination screen actually contains for that item kind (for example, `"Opens exercise details."` for custom exercises, never promising instructions or pictures that kind does not have).**
  Why: announcing content that does not exist misleads VoiceOver users.
  <!-- 2026-12-25: "yes update" (VoiceOver hint on workout cards, routine day pages, and routine editor day cards) -->
