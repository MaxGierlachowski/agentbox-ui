# Design changes: onboarding "Final 2"

Source: Doop canvas "Agentbox UI · Design System" (ALAjzhpB8M), page main: frames **Onboarding · Handy**
(`wvD4tuRLdE`, 390 × 844) and **Onboarding · Desktop** (`0yU9cRErkI`, 1440 × 900), header frame `u6ruPtG0pM`.
Approved by the owner on 2026-12-19 ("wirklich 1:1 so umgesetzt, mit den Motions"). Both frames carry the same
responsive HTML (breakpoint 800 px); it is saved verbatim in [onboarding-final-2/frame.html](onboarding-final-2/frame.html)
(22 545 characters, identical for both frames). Tokens: the canvas's dark theme (`data-doop-theme="dark"`).

Implemented in `app/src/app/onboarding.tsx` (steps, what is saved), `shared/ace/scene.ts`
(the stage), `SceneHost.tsx` (iOS / Android, WebView) and `SceneHost.web.tsx` (web, desktop app), released in 0.15.0.

## How the frame became the app
The frame is a 39.2 s loop whose `draw(t)` is a pure function of time. `scene.ts` is that code, with the frame's
markup, CSS, curves (`eo`, `eio`), springs (`spr` with the frame's ζ / ω per element), timings and particle maths
unchanged. What changed:

- **Two clocks.** `t` (timeline) drives intros, outros and the Ace story; `a` (wall time) drives what never stops:
  particles drifting and twinkling, the sphere turning and wobbling, the blobs, the CTA shimmer, the dots on the
  helper lines. In the frame both are the same `t`; while a step plays they still advance together.
- **Steps instead of a loop.** Each step plays its intro from its scene start and holds where its outro would
  begin; the CTA (after the app has saved the step) plays the outro and the next intro. No auto-advance, no loop.
  A tap during an intro plays the rest of it at triple speed, then the frame's outro.
- **Scale.** The frame is drawn at its design size (390 × 844 below 800 px, 1440 × 900 above) and scaled
  uniformly to the window, so a smaller phone or a narrow desktop window keeps the composition.
- **Safe areas.** Progress bar `top: max(58px, inset + 11px)`, CTA `bottom: max(40px, inset + 6px)` (identical to the
  frame on a 390 × 844 phone); on macOS the progress bar starts right of the traffic lights.
- **Tokens** are literal values on the stage's root (no Doop runtime). The web build uses the app's Geist; the
  phone WebView gets Geist (latin) embedded.

## Steps
| Step (`testID onboarding-…`) | Frame scene | Hold at | CTA | Saved |
|---|---|---|---|---|
| `welcome` | 1 "Dein Assistent. Denkt mit." [0, 5.6] | 5.0 | Los geht's | – |
| `how` | 2 "Du sagst, was du brauchst." [5.6, 11.2] | 10.2 | Fortfahren | – |
| `ace` (only with Ace settings) | 3 "Das ist Ace." [11.2, 23.2] | 17.7 | {name} einschalten | `systemBot.enabled = true`, `autonomy` |
| `labels` | 4 "Ordnung von Anfang an." [23.2, 28.4] | 27.4 | Fortfahren | – |
| `notifications` | 5 "Nur wenn es wirklich zählt." [28.4, 33.6] | 32.6 | Fortfahren | push categories (current values), system permission |
| `ready` | 6 "Startklar." [33.6, 39.2] | 38.0 | Aufgabe starten | opens *Neuer Chat* with "Plan unser Wochenende in Lissabon", flag `hk_onboarded` |

"Überspringen" (top right) ends the onboarding at any step (flag set, board). Entry points unchanged: after the
first connection, Settings → About → "Noch einmal ansehen", demo `/demo?onboarding=1&bot=1`.

### Ace
The intro plays the frame's Ace story up to the autonomy choice: particles gather into the sphere, it speaks
caption 1 and 2 (karaoke), the segmented control rises and the pill glides to the saved level (the frame: to
"Normal"). There it waits and the control is live: a tap moves the pill with the frame's lead/trail curves (0.9 s)
and swaps the description (slide 30 px, 0.6 s), in either direction. "Voll" gets the third description "Handelt
selbst und sagt dir danach Bescheid." in the same style. "Ace einschalten" saves and then plays the rest of the
story as the transition: caption 3, the three helpers (Hotels, Flug, Tisch) with their lines, the green check,
particles floating free again, then scene 4. "Ohne Ace weiter" (quiet text under the description on the phone, next
to the CTA on the desktop, appears with the control) switches Ace off and plays the same transition. Without Ace
settings on the backend the step is left out (five progress segments) and the particles never gather.

## Changed on 2026-12-26 (approved prototype of the whole journey)
- Ace's sphere is a part of its own (`shared/ace/sphere.ts`, `components/ace/AceSphere`) and stands wherever someone
  waits for Ace or the Agentbox. The stage turns its points with the same function.
- The desktop layout needs a landscape window: an upright tablet shows the phone's composition, larger.
- "Überspringen" lies above the notifications; the title may be 900 px wide, so its last line does not break into
  the button.
- `init.build` shows a notice above the steps while the Agentbox is still being built (Agentbox Cloud).

## Changed on 2026-12-27 (feedback from the test video)
- `how` says what a card is and has one short sentence per column of the board (New, Doing, Waiting, Done); the
  cards on the stage name the same columns.
- The introduction and the talk with Ace are dark on every device, also before the app has loaded; the owner's own
  setting counts from the board on. The sphere stands there from the first moment.

## Deviations from the frame
- Progress segments fill as in the frame (over the scene's length); while a step holds, its segment stays where
  the hold point is and completes during the transition.
- The CTA, "Überspringen", the segments and "Ohne Ace weiter" are buttons (role, keyboard) and the copy goes
  through `t()` (English translations added); Ace's name comes from its settings.
- The frame's static first moments (`run(…, START 1.4)`) are not used: the welcome intro plays from 0.
- Reduced motion: every step shows its hold frame, transitions and the pill move are instant (the frame shows one
  still frame).
- The 0.14 steps without a scene in this frame are gone: connected, tour, project creation, add-ons, second
  device; the "Darf fertige Chats lesen" switch is no longer asked. The tour came back in 0.16.2 as coach marks on the real
  tabs after the last step ([onboarding-tour.md](onboarding-tour.md)).
