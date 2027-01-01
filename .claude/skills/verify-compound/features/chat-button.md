# Chat button and quick chat

A small mochi button floats over the app. Tapping it opens the Ask Compound sheet, which shows which screen it was opened from and a `Close` button. The button can be dragged and snaps to a screen edge. It is hidden on the Chat tab, Settings, the sign-in screens, the task screens (New routine and its exercise picker, New exercise, Workout done, Save as a day, Set up budgets), and while a workout is in progress or a past one is being edited, and fades while the keyboard is up.

## Sub-features

- `chat-button-shown` shows the button on Today, Train, Money and Trends.
- `chat-button-hidden` hides the button on the Chat tab, on Settings and its Apple Health page (`/settings/apple-health`), on the sign-in screens, on New routine and its exercise picker (`/train/new-routine`, `/train/routine-exercise`), on New exercise (`/exercises/new`), on Workout done (`/train/workout-finished`), on Save as a day (`/train/save-day`), on Set up budgets (`/money/set-up-budgets`), and while a past workout is open in the editor (`/train/edit-workout`, `/train/add-exercise`, and an exercise's page opened from it). On Android `Ask Compound` is never exposed to Maestro (see Gotchas), so absence is proven by inspecting screenshots from `flows/routines.yaml`, `flows/workouts.yaml`, `flows/custom-exercises.yaml` and `flows/past-workouts.yaml`, plus `apps/mobile/src/chatButton/visibility.test.ts` and `apps/mobile/src/workout/editPastWorkout.test.tsx`.
- `chat-sheet-open` opens the sheet from the button and says which screen it came from.
- `chat-sheet-close` closes the sheet with `Close` and the button comes back.
- `chat-button-drag` moves the button and snaps it to an edge, remembered after a restart.

## How to get to it (user POV)

- Tap the floating button on any tab except Chat. Its accessibility label is `Ask Compound` (iPhone only; see Gotchas).
- Drag the button to move it.

## Driving it with Maestro (`flows/chat-button.yaml`)

Preconditions:

- Launch is `READY`, Doctor passes, and `$EMAIL` is signed in on the Today tab.
- Run `bash .claude/skills/verify-compound/scripts/run-flow.sh chat-button`.

Steps covered by `flows/chat-button.yaml` (screenshots only; inspect each one):

- **Shown.** Parks `Tools`, then captures the button on `Today` (`chat-button-today`), `Train` (`chat-button-train`), `Money` (`chat-button-money`) and `Trends` (`chat-button-trends`).
- **Hidden.** Taps `Chat` and captures the screen with no button (`chat-button-hidden-chat`). Returns to `Today`, opens `Settings` and captures it with no button (`chat-button-hidden-settings`), then presses back and captures `chat-button-back-on-today`.

Not covered on Android, so check on the iPhone: the `Ask Compound` accessibility label and VoiceOver reading and activating the button, tapping it to open the sheet with `About: <screen>` and closing it with `Close`, and dragging it to an edge and finding it there after a restart.

## Gotchas

- On Android, Maestro's hierarchy has ChatButton's `Animated.View` at its untransformed bounds `[0,0][154,154]` with `important-for-accessibility=false` and no label, because the button is placed with `translateX`/`translateY`. It cannot be selected by `Ask Compound` or tapped by label. A likely Android accessibility bug, for a later app ticket.
- Check on the iPhone: how the drag feels, meaning the finger tracking, the spring snap and the haptics. A dev build on an emulator runs extra debug code and can't tell you.
- Check on the iPhone: how the sheet looks and behaves as a native iOS sheet, including swiping it down to dismiss and the glass `Close` button. On Android the same route renders as a different kind of modal.
- Check on the iPhone: that the button sits clear of the tab bar and the home indicator, and that it fades when the keyboard comes up.
- The button waits `splashFadeMs` (200 ms) and fades in over 300 ms on first appearance (500 ms total), fades back in over 200 ms after the sheet closes, and switches instantly between tabs. A screenshot taken right after launch or closing the sheet can show it half drawn; wait before capturing.
- The button leaves the accessibility tree while it is faded (`accessibilityElementsHidden`), so a find failing right after the keyboard closes is a timing issue, not a missing button.
- Pages opened from a tab that aren't task screens, such as Personal records and the [past workouts calendar](./past-workouts.md), show the button, and the sheet opened from them says `About: this screen`. No flow checks that line yet.
- The sheet has no chat content yet: only the header and the source line exist. Don't assert a message box.
