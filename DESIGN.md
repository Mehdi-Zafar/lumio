# Lumio design system

Idea: "light on the speaker". Calm ink surfaces, one warm amber glow that shows who is talking and what to do next.

## Color tokens

| Token         | Dark    | Light   | Use                           |
| ------------- | ------- | ------- | ----------------------------- |
| --bg          | #0E1116 | #F4F6F9 | App background                |
| --surface     | #171B22 | #FFFFFF | Panels, dock                  |
| --raised      | #222833 | #EBEEF3 | Buttons, cards                |
| --line        | #2E3542 | #D8DDE6 | Borders                       |
| --text        | #F2F4F8 | #141821 | Primary text                  |
| --muted       | #A3ACBD | #545D6E | Secondary text                |
| --accent      | #FFB547 | #FFB547 | Primary fills, speaker glow   |
| --accent-text | #FFB547 | #8A5200 | Amber text on surfaces        |
| --on-accent   | #1C1202 | #1C1202 | Text on amber                 |
| --teal        | #3DD6C6 | #0B6F66 | Healthy and confirmed states  |
| --danger      | #C9243F | #C9243F | Leave, recording (white text) |

Video tile placeholders (dark / light): #243247 / #D5E0F2, #2F2A45 / #E2DCF4, #1F3A38 / #D0EBE7, #3A2C2A / #F3E0D8.

## Type, shape, motion

- Headings: Space Grotesk 500/600. Body and controls: Inter 400/500/600.
- Sizes: 12, 13, 14, 16, 18, 22, 40.
- Radius: controls 14, cards 16, tiles and panels 22, dock 24.
- Spacing: 4px base; screen padding 20 desktop, 16 mobile.
- Touch targets at least 44px.
- Motion: 180-240ms ease-out; the speaker glow fades, never flashes. Respect reduced motion.

## Screens

**In call (desktop):** top bar (logo, title, agenda pill with progress, recording and connection state); stage with a large active speaker and a 4-tile strip; 340px side panel with Outcomes, Chat, Notes, People; floating centered dock.
Dock order: Mute, Stop video, Share screen, React, Raise hand, Save moment, Catch me up, More, Leave.

**Pre-join:** large camera preview with mic, camera and blur toggles; right column with title, who is present, device pickers, network check, Join.

**Mobile:** speaker tile, 3-tile strip, suggestion card as a bottom sheet, 4-button dock (Mute, Video, More, Leave).

Add icons (one consistent stroke set) beside the dock labels. Names and meeting content in the mockups are sample data.
