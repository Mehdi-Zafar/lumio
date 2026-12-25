# Progress

Status per phase. "Verified" means it was run, not just written.

## Phase 0: Monorepo, infra, CI, tokens and theming — done

Works (verified):
- pnpm workspaces + Turborepo; `pnpm typecheck`, `pnpm lint`, `pnpm test` pass across 5 packages.
- Docker Compose: Postgres 17, Redis 7, LiveKit 1.13.11, Egress 1.15 (reports "service ready"), SeaweedFS S3.
- Design tokens from DESIGN.md in `packages/ui/src/tokens.css`; unit test parses DESIGN.md's table and checks
  all 11 tokens and 4 tile colors in both themes, plus WCAG AA contrast for text, muted text and accent text.
- Theme: Light, Dark, System (default). Playwright (real Chromium) verifies OS changes are followed live,
  computed token values match in both themes, and a stored theme is applied before first paint (no flash).
- `/styleguide` route shows every token, type size, radius and control in both themes.
- API `/api/health` checks Postgres and Redis (integration test against Compose services).

Not yet / skipped:
- CI workflow written (`.github/workflows/ci.yml`) but never run: nothing has been pushed to the GitHub remote.
- Multi-participant browser check does not apply to Phase 0 (no calls yet).

Setup notes:
- MinIO images are no longer published; SeaweedFS replaces it (decision D2).
- Postgres is on host port 55432 because 5432/5433 are taken by native services on this machine.

## Phase 1: Auth, guest link, pre-join, room, basic grid, leave — done

Works (verified):
- Email + password sign-up/sign-in (Better Auth, HTTP-only cookies, Redis-backed rate limits). Guest join by
  link via anonymous sessions; guests cannot create meetings (API tests).
- Instant meetings with invite codes (`/m/kqd-mvwx-pta`); "Copy invite link" in the call.
- Pre-join: mirrored camera preview, mic/camera toggles, live mic level meter, microphone/camera/speaker pickers
  (speaker hidden where `setSinkId` is unsupported), "Sara and Bilal are already here" from LiveKit, network check
  (latency + throughput to the API), camera/mic denied / missing / busy messages with "Try again".
- LiveKit room with simulcast, dynacast, adaptive stream, RED/DTX; pre-join tracks are published directly.
- Basic grid sized by best fit; speaker glow; name chip with "· speaking" and a muted mic badge; floating dock
  (Mute, Stop video, Leave) that fades when idle and returns on movement or focus; "Click to hear the meeting"
  when autoplay is blocked; Reconnecting / Connection good / poor / lost in the top bar.
- End states: left (with Rejoin), duplicate join from another tab, removed, ended, connection lost.
- LiveKit webhooks keep meeting status and participant history current (checked in Postgres).
- Playwright, two separate browser contexts through the real SFU: video frames keep advancing on both sides over a
  15 s window, mute and stop-video propagate, leave works, second-tab join disconnects the first, fast Join before
  the preview starts still publishes camera and mic. Pixel 7 emulation: guest joins, tiles stack, 44 px targets.

Not verified / known gaps:
- Background blur is wired (`@livekit/track-processors`) but not visually verified: the fake camera is a flat test
  pattern. Verify on a real camera.
- Google sign-in is built behind config and was not run (no credentials). Setup: create an OAuth client at
  https://console.cloud.google.com/apis/credentials with redirect URI `<APP_ORIGIN>/api/auth/callback/google`, then
  set `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`.
- Real iOS Safari / Android Chrome devices were not available; mobile was checked with Chromium Pixel 7 emulation.

## Phase 2: Layouts, screen share, annotations, reactions, hands, host controls, waiting room — done

The user paused the build after this phase to review it, then asked for Phase 3.

### Verified (run, passing)
- `pnpm typecheck`, `pnpm lint`: clean. `pnpm test`: ui 15, shared 3, web 13, api 12 (all passing).
- `pnpm e2e --project=chromium --project=mobile`: 14 passed, 1 skipped (the mobile spec skips itself in the
  chromium project). Re-run from a cold start (fresh Docker, Playwright starting api and web): same result, 15.5 min
  versus about 3 min with warm servers. Real LiveKit SFU, 2–4 browser contexts:
  - `e2e/host-controls.spec.ts`: host mute (with "A host muted you" toast), make co-host (chip + Meeting settings
    for the co-host, no End-for-all), remove (removed screen; rejoin refused); waiting room admit/deny with the host
    toast; wrong then right passcode; lock blocks new joiners; "Let participants unmute" off server-mutes and blocks
    unmute, then "Let them unmute"; End meeting for everyone.
  - `e2e/stage.spec.ts`: Auto/Grid/Speaker/Sidebar/Spotlight; pinning; screen share (headless Chromium fake capture)
    moving to the speaker layout; annotation stroke drawn by the host shows up on the sharer's canvas; reactions
    seen by others; hand queue order 1 and 2, host lowers a hand and the queue renumbers; grid pagination on a short
    window; push-to-talk (Space); Ctrl+D; offline/online shows "Reconnecting…" then "Back in the meeting".
  - `e2e/mobile.spec.ts` (Pixel 7): compact dock (Mute, Video, More, Leave); Raise hand and React from More reach the host.
- Screenshots reviewed (dark): speaker + People panel, More menu, meeting settings, waiting room, host lobby
  toast, screen share, phone More menu. Scripts: scratchpad `phase2-shots.mjs`.

### Fixes made during Phase 2 verification
- Server mutes tracks from a revoked source *before* updating permissions (`moderation.enforce`); muting after
  the permission change never reached the client on LiveKit 1.13.
- The speaker strip keeps 16:9 tiles (a single strip tile used to stretch full-width).
- The main stage no longer sticks to your own tile once someone else is present (`pickMain` `localKey`, unit-tested).
- The pre-join form no longer remounts (losing the typed name) when the guest session is created.
- A failed join stops the handed-off preview tracks and restarts the preview (`failedAttempts`).
- `AUTH_RATE_LIMIT_SCALE` (default 1) multiplies Better Auth per-IP limits; `.env.example`/`.env` use 20 because
  e2e runs sign up many accounts from 127.0.0.1. The API must be restarted after changing `.env`.

Decisions D17–D23 in `docs/decisions.md`. CI sets `AUTH_RATE_LIMIT_SCALE=20` for the e2e job.

### Known gaps (honest)
- Screen share is verified only with Chromium's fake capture; system audio share and Safari/Firefox are untested.
- The device-unplug guard (`useDeviceGuard`) and the in-call device dialog are not covered by e2e (fake devices
  cannot be unplugged).
- Dev-environment note: stopping the background `pnpm --filter @lumio/api dev` can leave the tsx child holding
  port 3001; kill the old `tsx ... src/index.ts` processes before restarting.

## Phase 3: Meeting chat, DMs, channels, files, presence, ringing calls — done

Built at the user's request after the Phase 2 review. The build stops here again: Phases 4–8 are not started.

### Verified (run, passing)
- `pnpm typecheck`, `pnpm lint`: clean. `pnpm test`: ui 15, shared 6, web 18, api 21 (all passing).
  `apps/api/src/routes/chat.test.ts` (9 tests, real Postgres/Redis/S3):
  - DMs with mentions, threads, reactions, edit and delete, and outsiders getting 404.
  - Retried and racing sends with the same `clientId` produce one message.
  - Paging `before`/`after`/`around`, and the send rate limit.
  - Search only covers conversations you belong to.
  - Public and private channels.
  - Upload, presigned download, and the 25 MB limit.
  - Meeting chat with "Let participants chat" off.
  - Calls declined, missed and accepted.
  - Do not disturb, and presence visible only to contacts.
- `pnpm e2e --project=chromium --project=mobile`: 20 passed, 1 skipped (the mobile spec skips itself in the
  chromium project). This includes all Phase 1–2 specs after the call side panel became Chat/People tabs. After the
  last small UI fixes (below), the chat spec and the meeting-chat test were re-run and pass.
  - `e2e/chat.spec.ts`, two accounts: a DM with a mention, a code block, typing indicator, thread reply, reaction and
    PNG upload shown inline. All of it is still there after a reload. Search finds the message. The other person
    shows offline after closing their tab. Separately, a channel created with a member appears for them with its
    unread state, live.
  - `e2e/calls.spec.ts`, 2–4 browsers through the real SFU:
    - A DM call rings, is accepted, and both sides hold a call with video flowing.
    - A declined call shows as declined. An unanswered call rings for 30 s, then shows "Missed call" on both sides,
      with a notification and a call card in the DM.
    - A channel call rings everyone: one person accepts, one declines, and a third joins from the call card.
    - Meeting chat: a guest and the host chat in the call; "Let participants chat" off blocks the guest; the chat
      is still there in Recent meetings after the call.
- Screenshots reviewed, dark and light: DM, search, contacts, incoming call card, outgoing banner, in-call chat
  panel, and on a phone (Pixel 7) the conversation list and a DM.

### Fixes made during Phase 3 verification
- Missed-call and "declined" toasts appeared twice. Toasts were called inside React state updaters, which run twice
  in StrictMode. The missed-call toast also never appeared when the local ring timeout removed the card before the
  server's update arrived. Calls seen ringing are now kept in a ref.
- The outgoing-call banner cancelled the call on StrictMode's test unmount. Cancelling is now deferred, so a
  remount keeps the call.
- Sends are idempotent: a unique index on (author, `clientId`) and a lookup before insert. Before this fix, a retry
  after a lost response posted twice (migration `0003_message_client_id`).
- On touch screens the message toolbar used to show on every message. Now tapping a message shows its toolbar.
  Hidden toolbars ignore taps, and the toolbar stays visible while its menu is open.
- The in-call chat placeholder was clipped in the narrow panel; it now reads "Message everyone".

Decisions D24–D32 in `docs/decisions.md`.

### Known gaps (honest)
- System notifications (`platform().notify`) and the app badge are wired but not verified in a browser (headless Chromium).
- The ringtone (Web Audio) was not listened to; headless runs have no audio output.
- "Away" after 5 minutes idle is implemented but not covered by tests.
- Uploaded files are not scanned for malware. Only PNG, JPEG, GIF and WebP display inline; everything else is
  downloaded as an attachment.
- Search uses the `simple` configuration, with prefix matching and no stemming ("meeting" does not match "meet").
- Guests can use meeting chat only while their guest session lasts. They cannot see DMs or channels.
- On phones, a toast briefly covers part of the conversation header.

## Phase 4: Scheduling, recording, captions, transcript, meeting page — done, with no all-green e2e run

Built at the user's request. The build stops here again: Phases 5–8 are not started.

### Verified (run, passing)
- `pnpm typecheck`, `pnpm lint`: clean. `pnpm test`: ui 15, shared 16, web 22, agent 4, api 33 (all passing).
- The phase goal, "a recording plays back with its transcript", in real browsers through the real SFU, Egress,
  agent and speech-to-text (`e2e/recording.spec.ts`): consent notice for a guest and for a late joiner; a
  recording indicator; captions with the spoken words; a chat message; host ends the meeting; the meeting page
  plays the video, lists the transcript, seeks on click and marks the line, searches transcript and chat; on a
  phone width the transcript comes before the chat; an attendee can open and play it; an outsider cannot; the
  host deletes transcript and recording.
- `e2e/scheduling.spec.ts`: schedule a weekly meeting, download the `.ics`, change its time, see it on the
  pre-join screen, cancel it; a personal room keeps its link.
- Screenshots reviewed (light): meeting page on desktop and phone, captions with indicators in a call.

### End-to-end results (read before trusting "done")
- The recording test passed twice, the second time after the last change to application code. Its last three
  runs failed: the laptop was on battery, short of memory and running the whole stack plus the test browsers.
  In the last one the agent log shows job runners timing out and speech detection running far slower than real
  time, and the second spoken sentence never reached the transcript.
- The last full run (`chromium` and `mobile`): 19 passed, 4 failed, 1 skipped, in 35 minutes. Failed: the
  recording test, the direct-message call, and two host-control tests.
- Those three non-recording tests then passed (3 of 3) with speech-to-text and Egress stopped.
- No single run has passed everything. To confirm on a quieter machine: `pnpm infra:up`, `pnpm db:migrate`,
  `pnpm e2e --project=chromium --project=mobile`, on mains power with other applications closed.
- Not reviewed: dark-theme screenshots of the new screens.

### Fixes made during Phase 4 verification
- Server-side recording had never worked locally: Egress's Chrome could not send media to `127.0.0.1`, so every
  job ended "Start signal not received" (D40).
- Each meeting page showed no chat: a session counted as coming after itself (microseconds in Postgres,
  milliseconds in JavaScript). Covered by an API test.
- Transcript lines still being transcribed when a meeting ended, or when a speaker left, were lost.
- Transcription could silently never start when the agent worker was busy; the API now dispatches again.
- A recording that failed to start just lost its indicator; everyone is now told nothing was saved.
- Speech-to-text took every CPU core for each sentence, which stopped Egress's Chrome from starting
  (`WHISPER__CPU_THREADS=2`).
- Two sibling components shared a React key in `AppServices` (from Phase 3).
- A race in the Phase 3 channel-call test (second contact typed before the first request returned).
- The built API never started (`Cannot find package 'postgres'`): the bundle left it external, but the API did
  not list it as a dependency. The built API and agent were both started after the fix.

### Setup
- `pnpm infra:up` now also runs speech-to-text. The image is about 3 GB and downloads a ~150 MB model on first
  start. `pnpm db:migrate` applies `0004`. `pnpm dev` also starts the agent.
- New `.env` settings: `S3_EGRESS_ENDPOINT`, `STT_PROVIDER`, `STT_BASE_URL`, `STT_API_KEY`, `STT_MODEL`,
  `STT_LANGUAGE` (see `.env.example`). An empty `STT_PROVIDER` hides captions and transcripts.
- A hosted speech provider works by pointing `STT_BASE_URL`, `STT_API_KEY` and `STT_MODEL` at any service with
  the OpenAI transcription API. Not tried: no credentials.

### Known gaps (honest)
- Speech-to-text quality and delay were checked only with one clear synthetic English voice on the small
  `base` model. Real accents, noise, overlapping speakers and other languages are untested, and one
  `STT_LANGUAGE` applies to the whole server.
- Recording is CPU heavy. On an 8-core laptop also running the test browsers, speech detection fell behind,
  captions lagged and sentences were missing from the transcript. Nothing tells the people in the call when this
  happens. Production should run Egress, the agent and speech-to-text on their own machines.
- Transcript times come from when the agent hears speech, so under heavy load they drift later than the video.
- The CI workflow now starts Egress and speech-to-text but has never run.
- Meeting page search covers one meeting at a time. Guests cannot open meeting pages.
- Single occurrences of a repeating meeting cannot be moved or skipped. The `.ics` file describes clock changes
  for three years. Calendar files were parsed by tests but not imported into a calendar app.
- Firefox, Safari and real phones are untested for playback and capture.
- Dev-environment notes: on Windows, stopping `pnpm --filter @lumio/agent dev` (or the API's) can leave child
  processes running, and a second agent then competes for jobs. Docker Desktop's IPv6 forwarding once stopped
  answering, so everything using `localhost` hung while `127.0.0.1` worked; restarting Docker fixed it.

Decisions D33–D41 in `docs/decisions.md`.

## Phase 5: Whiteboard, notes, polls, Q&A, breakouts, side huddle, agenda — done

Built at the user's request. The build stops here again: Phases 6–8 are not started.

### Verified (run, passing)
- `pnpm typecheck`, `pnpm lint`, `pnpm build`: clean. `pnpm test`: ui 15, shared 16, web 26, agent 4, api 40.
- The built API starts and answers its health check.
- The phase goal, "each works with three participants", in three real browser contexts through the real SFU
  (`e2e/together.spec.ts`, 6 tests):
  - Polls: host creates, guests are told, all three vote, counts agree, the host closes it.
  - Q&A: a guest asks, two others upvote, the host marks it answered.
  - Agenda: host adds and runs items, everyone sees the same item and clock, running over is shown, a guest
    cannot run it.
  - Notes: three people type at once in the meeting notes and an item's notes, all converge, cursors are named.
  - Whiteboard: opening it offers it to the others, shapes drawn by two people reach all three, it survives
    closing and reopening, text uses fonts from this app, and no request leaves the machine.
  - Breakout rooms: two guests are moved to a room and see each other but not the host, the host visits and comes
    back, closing the rooms returns everyone with microphone and camera on.
  - Side huddle: invite, accept, a third person joins and leaves; while someone is in it the meeting receives no
    microphone from them; it ends when the last other person leaves.
  - Meeting page: agenda with time taken, notes, whiteboard, poll results, questions, and search across them.
- Phone (Pixel 7 emulation): notes, agenda, polls and the whiteboard open from More and fit the screen.
- Screenshots reviewed (light): notes, whiteboard, huddle with the People panel, meeting page, phone.
- Earlier phases re-run after the call screen changed: call, stage, host controls, theme, ringing calls,
  scheduling, recording with transcript, and mobile all passed.

### Intermittent
- `e2e/chat.spec.ts`, the direct-message test, failed twice in two different places (a code block typed with a
  stray fence; a missing unread badge), then passed three times in a row. No chat code changed in this phase.
  Both failures came early in a run, against freshly started servers. The cause is not known.

### Fixes made during Phase 5 verification
- Reopening the whiteboard showed it blank: the drawing library empties the scene while starting up.
- Names in the People panel were squeezed out of view by the new status chips and huddle button.
- The "Close whiteboard" button covered the drawing tools' undo and redo on a phone.
- The whiteboard offered the drawing library's menu and shape collections, which link to other sites.
- Shared-notes cursors filled the console with warnings about colour format.

### Setup
- `pnpm db:migrate` applies `0005`. No new settings.
- Shared documents use `/ws/collab`, so a reverse proxy must forward WebSocket upgrades under `/ws`, not only the
  exact path.

### Differences from the design
- `DESIGN.md` shows side panel tabs Outcomes, Chat, Notes, People. Outcomes is Phase 6; Agenda and Polls & Q&A are
  tabs of their own, and the five tabs wrap onto two rows.

### Known gaps (honest)
- Nobody listened to the audio. What is verified is permissions and mute state, not how quiet the meeting sounds
  in a huddle.
- Inside a breakout room there are no host controls: the host can move people or close the rooms. Raising a hand
  there shows in the main meeting, not in the room. Screen share, annotations and reactions inside a breakout room
  were not tried.
- Breakout rooms have no timer and no message from the host to all rooms.
- The agenda exists only once the meeting is running (it cannot be prepared when scheduling) and cannot be
  reordered. Polls are always anonymous.
- The whiteboard shows no one else's cursor, takes no images, and uses the drawing library's own styling apart
  from light and dark.
- Notes cannot be exported. A cursor's name label can be cut off at the right edge of the panel.
- The 5 MB document limit and two API instances sharing a whiteboard were not tried in a browser (two instances
  syncing a document is covered by an API test).
- The whiteboard is large (about 1 MB of script, loaded when first opened) and adds its fonts to the web build.
- Dark-theme screenshots of the new screens were not reviewed. Firefox, Safari and real phones are untested.

Decisions D42–D48 in `docs/decisions.md`.

## Phase 6: Assistant, outcomes, catch-up, summary, encryption, command palette, preferences — done, with no all-green e2e run

Built at the user's request. The build stops here: Phases 7–8 are not started.

### Verified (run, passing)
- `pnpm typecheck`, `pnpm lint`, `pnpm build`: clean. `pnpm test` passed twice in a row: ui 15, shared 16, web 43,
  agent 4, api 55. Run it with `pnpm dev` stopped: a running API shares the database and Redis and can take lines
  the test expects to see.
- End to end (Playwright, 41 tests): the first full run had 31 passed, 2 skipped and 8 failed. Every one of the 8
  then passed when run on its own, one at a time (assistant, calls x3, chat, encryption, stage, and recording on its
  second try). The two phone tests passed in the full run. After the clock fixes below, chat, assistant and calls
  were run again from a cold start: 6 of 9 passed, and the 3 that failed (the first test of each of those files:
  assistant, a DM call, the DM chat) all passed on an immediate re-run against the warm servers.
- No single run of all 41 tests has been green. Two full runs hung on the first test (the assistant spec, 37 minutes in
  one, over an hour in the other) although the same spec passes in under four minutes alone. The cause is not known;
  a cold start (model, first page compiles) on a laptop with little free memory is the guess, since the first test of
  a file is the one that fails and the same tests pass when re-run warm. Later tests in the first hung run failed with it.

### Fixes made during Phase 6 verification
- Reactions were shown twice (the command palette mounted a second receiver).
- The meeting page mixed two clocks (D58).
- The chat caret jumped after picking a mention; a message sent before the live subscription never counted as unread.
- A read marker and a session start were stamped by the database while messages and transcript lines were stamped by
  the API, and the database runs 170 ms ahead. A first message soon after joining showed no unread or mention, and a
  catch-up could miss the first lines. This was the intermittent direct-message failure noted in Phase 5 (D59).
- Two assistant API tests gave a CPU-only model too little time (now 60 s waits, 90 s test limits).

### Setup
- `pnpm db:migrate` applies `0006`. `LLM_*` settings are in `.env.example`; the default is `qwen3.5:4b` on Ollama
  (OpenAI-compatible, on `localhost:11434`). Features hide when it is not set.
- Warm the model before an end-to-end run, and use `ollama serve` rather than the tray app.

### Known gaps (honest)
- Only the OpenAI-compatible language model adapter exists; no hosted provider was tried.
- Only instant meetings can be encrypted. The command palette has no per-person actions.
- The connection doctor was tested with stubbed statistics.
- The side panel tabs now wrap onto three rows with Catch me up.
- Screenshots for the workspace, encryption and phone screens were not reviewed (the assistant ones were, and look
  right). Dark theme, Firefox, Safari and real phones are untested.

Decisions D49–D59 in `docs/decisions.md`.

### Hosted-model trial and e2e hang diagnosis (2026-12-21) — unfinished
- Tried Groq (`openai/gpt-oss-20b`, `LLM_REASONING_EFFORT=low`, OpenAI-compatible) in the local `.env`. The endpoint accepted
  the JSON-schema request in ~0.6 s, and the live assistant spec produced suggestions about 30 s after the assistant was
  turned on. Replaying the suggestion prompt directly gave the same two items three times. The API tests do not prove
  this: they run against a stand-in model server. A hosted provider is not yet part of any green run.
- The e2e "first test hangs" has a cause that is not the model: Egress (the recorder) failed to start its Chrome on
  its first recording after a cold start ("page load error: websocket url timeout reached"), so the recording was
  `failed` and the test waited forever for the "Stop recording" menu item. Playwright had no action timeout, so it
  waited until the test's 35-minute limit. Vite alone took 62 s to start cold, over Playwright's 60 s server limit.
- `apps/web/playwright.config.ts` now has `actionTimeout` 30 s, `navigationTimeout` 60 s and a 180 s server start
  (D60). **Verified:** a missing element now fails at 30 s instead of waiting for the test limit (checked old config
  against new on a throwaway spec). **Not verified:** the 180 s cold start, the full 41-test suite under the 30 s
  action limit, and a green assistant spec with Groq. A re-run of the assistant spec was stopped before it finished.
- Next: stop `pnpm dev`, let Playwright start the servers cold, then run the assistant spec and the full suite. Expect
  to see whether any step legitimately needs more than 30 s per action. Warm Egress with one recording first.

### One switch for AI (2026-12-21)
- `AI_ENABLED` in `.env`, off unless set (D61). Off: captions, transcripts and the assistant are refused by the API,
  the agent does not start, and their menu entries, commands, dock button and empty transcript panel are hidden.
  Recording, chat and hand-written outcomes are unaffected. It is `false` in the local `.env`.
- **Verified:** typecheck and lint; all unit tests; all 56 API tests (`meetings.test.ts` failed in the full run and
  passed alone); with AI off, `workspace.spec` (5 passed, 1 phone test skipped) and `encryption.spec` (2 passed
  against warm servers; its first test timed out loading the first page on a cold start).
- **Not verified:** a browser run with `AI_ENABLED=true`, and the meeting page with AI off. `recording.spec` is
  skipped while AI is off, so recording has no browser test in that mode yet.

## Closing gaps from Phases 0–6 (2026-12-22)

Commits `ab1c506` and `e579336`. Decisions D62–D65.

- Password reset and email verification when `SMTP_URL` is set. Web Push for calls, mentions and missed calls when the
  VAPID keys are set. Channel rename, archive and member removal. Recording download and optional automatic deletion.
- Virtual backgrounds, front/back camera switch, screen wake lock, floating captions.
- The API survives a Redis outage, and live updates requested right after a socket opens are no longer lost.
- **Verified 2026-12-25:** the API tests for mail, push, channels and the realtime hub pass.
- **Not verified:** a real mail server, a real push service, and backgrounds on a real camera. `channels.spec` and
  `media.spec` were not re-run on 2026-12-25.

## Phase 7: Electron desktop app — works on Windows; macOS not built

### Verified (run, passing, 2026-12-25, Windows 11)
- `pnpm typecheck`, `pnpm lint`: clean. `pnpm test`: ui 15, shared 19, web 43, agent 4, desktop 12, api 64, in one run.
- `pnpm --filter @lumio/desktop e2e`, 4 tests against the real Electron app and SFU: the page gets the bridge and nothing
  of Node; file links are refused; `lumio://` links open in the running app; tray state, mini window, shortcut
  actions and screen share follow a call.
- The installer from `package:win` (120 MB): silent install, start, a `lumio://` link opened through Windows, a native
  notification in the Windows notification history, quit, and uninstall with nothing left but the settings folder.
- An update: installed 0.1.0 found 0.1.1 in a local folder feed, downloaded it and installed it on quit.
- Installed builds ignore `ELECTRON_RUN_AS_NODE`.
- Web app after the shared changes: `call`, `calls` and `workspace` specs. One of 12 failed in the full run (below) and
  passed after the fix.

### Fixes made during verification
- Every desktop test died at launch: the test passed a path ending in a backslash, which garbled the arguments.
- The mini window stayed blank until something in the call changed.
- Uninstalling left `lumio://` links pointing at the deleted program.
- One refused connection ended a call. LiveKit answers "could not find any available nodes" for a moment when the machine
  is starved, which may also explain some earlier intermittent failures. Joining now tries three times (D69).
- A camera or microphone that failed to start threw the person out of the meeting. They now stay in and are told.
  This path has no test.

### Setup
- `LUMIO_BUILD_SERVER_URL` and `LUMIO_BUILD_UPDATE_URL` when building; signing settings are listed in
  `apps/desktop/electron-builder.config.mjs`.

### Known gaps (honest)
- **macOS has never been built or run.** A CI job for it exists but CI has never run. Linux was not tried either.
- Installers are unsigned, so Windows SmartScreen warns about them. macOS updates need signing to work at all.
- The global shortcuts are registered with Windows, but the tests call their actions; nobody pressed the real keys.
- The source picker for screen share is skipped by the tests, and nobody looked at the mini window, picker or setup
  page in both themes. Google sign-in inside the app was not tried.

## Phase 8: Hardening and deployment — done on a local trial; never installed on a public server

`deploy/` runs a whole Lumio server with Docker Compose (`docs/deployment.md`). Decisions D70–D80.

### Verified (run, passing, 2026-12-26, production images on Windows with Docker Desktop)
- `pnpm typecheck`, `pnpm lint`: clean. Tests: ui 15, shared 19, web 43, desktop 12, agent 4, api 72. The API files ran in two
  halves with separate databases; `chat.test.ts` hit a 10 s setup limit on the busy machine and passed when run again.
- `production.spec.ts` against the stack: a two-person call with video both ways when the browser may use only TURN over TLS on port
  443; the content security policy blocks nothing the app needs; internal addresses do not answer.
- `accessibility.spec.ts`: no WCAG 2.2 AA problems that axe can find, on 21 screens, panels and dialogs in both themes.
- Recording and playback without AI (`recording.spec.ts`, new test).
- The rest of the browser suite against the same stack. Every test that does not need AI passed, but **not in one run**: five failed at
  first. Two were tests that assumed `localhost`, two timed out while the machine was overloaded and passed alone, and one had both.
- Backup, then restore of the database and files, with data that was changed in between.
- API load, on this laptop with the load generator beside it: 200 guests joined and sent 5 messages each with no failures. It was
  slow: with 50 guests sending without a pause, the median send took 1.2 s in one run and 3 s in another.
- Dependencies: no high-severity advisories left in what production uses (5 lower ones remain).

### Security changes
- Old tokens no longer bring back a removed person or withdrawn rights (D73). Passcode guesses are limited per network (D74).
- Logs leave out query strings and reset tokens (D75). Security headers on the API and the web app. WebSocket floods are cut off.

### Defects found by running the stack, fixed
- The web server answered every API request with the web page, and blocked signalling and downloads.
- People who could only use TURN joined without audio or video.
- The first recording after a restart failed, because the recorder's Chrome started too slowly.
- A backup that failed half way left a file that looked complete.
- Two labels did not match their visible text, and the message list was not announced as a list.

### Known gaps (honest)
- **Never run on a real server**: real certificates, a public address, a firewall and a Linux host are untested.
- **Media load was not tested.** 50 participants with video in one call (SPEC.md section 7) has not been tried.
- The transcription agent's image builds but was not started. AI tests were skipped, since AI is off.
- The accessibility audit is automatic only; nobody tried a screen reader. Firefox, Safari and real phones are untested.
- The "Recording" notice shows up to 20 s before the recorder has a picture. Stopping before that saves nothing; the page says so.
- `electron-builder` (build time only) still has high-severity advisories in `tar`.
- CI has never run.
