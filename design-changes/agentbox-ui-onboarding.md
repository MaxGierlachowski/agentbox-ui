# Design changes: agentbox-ui-onboarding

> Superseded in 0.15.0 by [onboarding-final-2.md](onboarding-final-2.md); kept as the record of 0.14.

Source: Doop canvas "Agentbox UI · Design System" (ALAjzhpB8M), branch page `feature/agentbox-ui-onboarding`
(hqI2FMKZBY). Approved by the owners on 2026-12-19 ("so wie es ist mergen und implementieren"). The page and the
frames below are no longer on the canvas; the IDs are kept as the record.
Implemented in `app/src/app/onboarding.tsx`, `app/src/components/onboarding/parts.tsx`, `app/src/lib/onboarding.ts`.

## Goal
A first-start onboarding for everyone who needs an assistant, not only developers: what Agentbox does, Ace and
its autonomy, the tabs, a first project with labels, add-ons, notifications, a second device and a first task.
Phone and desktop get the same eleven steps.

## Frames (all new, none changed on main)
| Step | Phone frame | Desktop frame | In code (`step.id`) |
|---|---|---|---|
| 0 Welcome | m2o0GRr7eQ | FJlH0ktFJX | `welcome` |
| 1 Connected | vsjPpVAjL_ | UjFY0knHnn | `connected` |
| 2 How it works | S8WyXvUS1U | 2wt4Zzu25b | `how` |
| 3 Ace | Zgp4kZ1O3h | I116WzGm9A | `ace` |
| 4 Autonomy | G_xc3j2ygd | EYvUU0E1wF | `autonomy` |
| 5 Tour (5 tabs) | 7JzG1hQiYM | XUW0VgNfwJ, ZZelcFYL75, Oyc5jdQYzv, wmwcV_rPlg, J7tznjQZPX | `tour` (cycles the tabs) |
| 6 Project & labels | Ea7BqXBkTi | wS58FRxb-F | `project` |
| 7 Add-ons | LK-2hM3V8_ | MawlNR1ftN | `tools` |
| 8 Notifications | nlxP0tcGpO (+ iOS overlay 8cAamoGNvQ) | JjgkwQOLUh (+ macOS overlay p3F6rLgh0N) | `notifications` |
| 9 Second device | QRqNO14xAE, 7Kdszli_iK | wCtkdiUuun, nLXztzeQaQ | `devices` |
| 10 Ready | x3hPj_V0fB | HeXuh8_hlz | `ready` |

## Components → code
| Doop | Code |
|---|---|
| OnbShell, OnbShellDesktop | layout in `onboarding.tsx` (phone: picture over text; desktop: text left, picture right) |
| OnbProgress | `Progress` |
| AceOrb | `Orb` |
| ChoiceCard | `Choice` |
| OnbFeature | `Feature` |
| NotifBanner | `Banner` |
| CoachMark, ConnectBeam | `Tour` highlight, the line in the `devices` picture |

## Tokens
`--color-onb-stage #07070c`, `--color-onb-glow #8b89ff` → Tailwind `onb.stage`, `onb.glow`. `--text-onb-hero 28`,
`--text-onb-display 40` → title size on phone / desktop. Motion: 240 ms, cubic-bezier(.2,.8,.2,1), 60 ms stagger
(`Rise`), respects reduced motion.

## Behaviour (what the design implies, made real)
- Shown once per device after its first connection on the pairing screen (iroh pairing, token sign-in, local
  backend); flag `hk_onboarded`. Settings → About → "Einführung: Noch einmal ansehen". Demo: `/demo?onboarding=1`.
- Step 3/4 write `systemBot.enabled`, `autonomy` and `events.turn` (`PUT /api/settings`); "Ohne Ace weiter"
  switches Ace off and skips step 4. Hidden when the backend has no Ace settings.
- Step 6 creates the project and the picked labels (`POST /api/projects`, `/api/labels`) and switches the board to
  it. Hidden when the backend has no projects.
- Step 7 lists the plugins that are off; picked ones are switched on with consent to the capabilities shown on the
  card.
- Step 8 saves the push categories and asks the system for permission ("Später" skips both).
- Step 10 opens *Neuer Chat* with the picked task as draft; "Zum Board" just closes.

## Deviations from the design
- Step 9 has no in-app QR code: the app cannot mint pairing codes, so the step explains where to pair (Agentbox
  "Gerät koppeln" or `agentbox-ui pair`). The "Gekoppelt" success frames are not shown.
- The OS permission overlays are the real system dialogs.
- The desktop tour is one animated panel instead of five separate screens.
