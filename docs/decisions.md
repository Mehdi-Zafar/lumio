# Architecture decisions

Short records of choices made while building Lumio. Newest at the bottom of each phase.

## Phase 0

**D1. TypeScript pinned to 6.0.3, not 7.0.** The latest TypeScript (7.0.2, the native Go port) is outside
typescript-eslint 8.75's supported range (`>=4.8.4 <6.1.0`). Type-aware linting matters more than compiler
speed here, so the toolchain uses 6.0.3. Revisit when typescript-eslint supports 7.x.

**D2. SeaweedFS instead of MinIO for local S3.** The spec asks for MinIO locally, but `minio/minio` and
`quay.io/minio/minio` are no longer pullable. SeaweedFS (`chrislusf/seaweedfs`) exposes an S3-compatible API on
port 9000 with static credentials from `infra/s3.json`. The app only speaks the S3 API, so any S3-compatible store
(AWS S3, R2, MinIO if you have an image) works in production by changing env vars.

**D3. Egress shares LiveKit's network namespace in Docker.** LiveKit advertises `127.0.0.1` as its ICE address
so browsers on the host reach it through Docker's port mapping. Egress also joins rooms over WebRTC; inside its
own container `127.0.0.1` would be itself, so it runs with `network_mode: service:livekit`.

**D4. Postgres on host port 55432.** This machine already has native Postgres services on 5432 and 5433.

**D5. Workspace packages ship TypeScript source.** `@lumio/ui`, `@lumio/shared` and `@lumio/db` export `src/`
directly. Vite compiles them for the web app; the API is bundled with esbuild (`apps/api/build.ts`), which inlines
workspace packages and keeps third-party dependencies external. No per-package build step is needed.

**D6. Token-only colors are enforced by Tailwind config.** `packages/ui/src/tailwind.css` clears Tailwind's
default palette (`--color-*: initial`) and maps only semantic tokens, so `bg-red-500` and friends do not exist.
Raw values appear only in `tokens.css`. A unit test parses DESIGN.md and fails if any token drifts.

**D7. Theme boot script lives in `@lumio/ui` and is inlined by a Vite plugin.** One source of truth for the
"no flash" logic: `themeBootScript` is injected into `<head>` by `transformIndexHtml`, runs before CSS paints,
and also applies saved accent, density and radius preferences.

**D8. Spacing scales with density.** Tailwind's `--spacing` is bound to `--space-unit` (`4px * --density`), so
a compact or comfortable density preference changes the whole layout. Touch targets use `min-h-11` style
minimums and the `--touch-target` token, and density is clamped so they stay at least 44px.

## Phase 1

**D9. Guests are Better Auth anonymous users.** "Join by link without an account" uses the `anonymous` plugin:
the browser gets a real HTTP-only session cookie, so every API call (join, later chat) is authorized the same
way. Guests cannot create meetings (`requireAccount`). Their chosen display name is stored on the anonymous user.

**D10. LiveKit identity = user id.** One identity per person per room. A second join from another tab or device
replaces the first; the first tab shows "You joined from somewhere else" with "Use this tab instead". This is
the spec's "duplicate join" handling and keeps roles and history keyed by user.

**D11. Join tokens are minted per join, live 10 minutes, carry least-privilege grants.** No `roomAdmin`,
`roomRecord` or `canUpdateOwnMetadata`; role lives in server-set participant metadata. LiveKit refreshes tokens
for connected clients, so long calls are unaffected. Host powers will go through API routes that check the role.

**D12. Pre-join tracks are handed to the call.** The camera and mic opened for the preview are published as-is
(blur processor included), so joining does not re-open devices: faster joins and no camera flicker. If Join is
pressed before a preview track has started, the call acquires the device itself.

**D13. Meeting history from LiveKit webhooks.** Join rows are written when the token is minted; `participant_left`
(scoped to rows created before that connection joined, so a rejoin is not closed) and `room_started`/`room_finished`
keep status and times correct. LiveKit reaches the API at `host.docker.internal:3001` in development.

**D14. Network check measures the path to Lumio's API.** Latency (median of 3 pings), 256 KB download and upload
against `/api/network/*`. It is a fast pre-join signal, not a WebRTC test; Phase 6's connection doctor adds live
WebRTC stats.

**D15. Background blur uses `@livekit/track-processors`.** By default it downloads the MediaPipe segmentation
model from Google's CDN on first use. To self-host, pass `assetPaths` (see the library docs). The toggle is hidden
when the browser lacks support.

**D16. Grid tiles are sized by a best-fit search.** `fitGrid` tries every column count and keeps the one with the
largest 16:9 tiles for the stage's measured size, so the same grid works on a phone in portrait and on ultrawide.

## Phase 2

**D17. One app WebSocket per tab for server events.** `/ws` is authenticated by the session cookie, checks the
`Origin`, and carries only server pushes plus subscribe/unsubscribe. Topics are `user:<id>` (subscribed
automatically) and `meeting:<id>:hosts` (the server authorizes hosts and co-hosts only). Fan-out uses Redis pub/sub
(`rt:` prefix), so it works with several API instances. In-call events between participants (reactions,
annotations) use LiveKit data channels instead, so they need no API round trip.

**D18. The waiting room lives in Redis.** It is a sorted set of last-seen times plus a hash of names per meeting.
Waiting browsers send a heartbeat every 10 s, and entries older than 45 s drop off the host's list, so a closed tab
does not linger. Admitted, removed and passed-passcode sets expire after 12 h. A heartbeat only refreshes an entry
that `/join` created, so the removed, locked and passcode checks cannot be skipped. Admission is pushed over the
socket, and the heartbeat reply is a fallback in case the push is missed. A failed passcode counts against a limit
of 5 per 15 minutes per user.

**D19. Host controls are enforced by the media server, not the UI.** Each participant's role is in server-set
metadata, and what they may publish is in LiveKit `canPublishSources`, which is updated atomically with
`updateParticipant`. When a setting removes a source (unmuting off, screen share limited to hosts, "stop letting
them unmute"), the server first mutes live tracks from that source and then changes the permission. With LiveKit
1.13, a mute sent after the permission change never reached the client (seen in e2e). A host-muted screen share is
then stopped by the client so viewers do not see a frozen frame. The UI explains every server action with a toast.

**D20. API rate limits are per user and run after authentication.** `@fastify/rate-limit` uses the `preHandler`
hook and keys on the user id (falling back to the IP). This keeps people behind one NAT, and the e2e browsers,
from sharing a budget. Better Auth's per-IP sign-up and sign-in limits scale with `AUTH_RATE_LIMIT_SCALE`, which is
1 in production and 20 in `.env.example` for local and CI runs.

**D21. A meeting is never left without a host.** When the last host or co-host leaves (the `participant_left`
webhook), the person who has been in the call longest becomes co-host. The UI does not offer to make a guest
co-host, though automatic promotion may pick one so the meeting stays manageable.

**D22. Annotations are ephemeral and resolution-independent.** Strokes are sent as points normalized to the
shared video's content rectangle, so they line up at any tile size or letterbox. They are sent about every 50 ms
while drawing and fade after 6 s. Nothing is stored. Anyone can annotate a share, and each person can clear their
own strokes.

**D23. Who is on the main stage.** Priority is: a pin, then the newest screen share, then the loudest remote
speaker, then the previous main tile (sticky during silence), then the first remote person. Your own tile is never
kept just because you were alone when the call started. "Auto" uses a grid for one or two people and the speaker
layout for groups or when someone shares. Grids paginate rather than shrink tiles below about 220 px (150 px on
phones).

## Phase 3

**D24. One conversation model for every kind of chat.** Meeting chats, DMs and channels are rows in `conversation`
with a `kind`. Members (with `lastReadAt` for unread counts) are in `conversation_member`. A DM between two people is
unique and reused. Messages keep a copy of the author's name and guest flag, so meeting chat still reads correctly
after a guest session is gone. Threads are one level deep (`parentId` plus a `replyCount` on the parent). Edits and
deletes are in place; a delete clears the body and removes the files and keeps a "message deleted" marker.

**D25. Meeting chat outlives the meeting.** Joining a meeting adds you to its conversation, so account holders can
reopen it from Recent meetings and from the "You left" screen. Removing someone from a meeting also removes them
from its chat and revokes their live subscriptions on every API instance (`rtctl:revoke`). "Let participants chat"
off means only hosts and co-hosts can post; everyone can still read.

**D26. Channels are workspace-wide, public or private.** Lumio has a single workspace for now, so any account can
browse and join public channels. Private channels can only be joined by being added. Guests never see DMs or
channels.

**D27. Files go through the API to S3, downloads are presigned.** Uploads stream as a raw body through the API
(25 MB, counted byte by byte while streaming, not trusted from headers) into S3 with `@aws-sdk/lib-storage`. The
API checks membership, and the browser never gets write credentials. `/files/:id` checks access again and
redirects to a presigned GET link valid for 5 minutes. Only PNG, JPEG, GIF and WebP display inline; everything
else downloads as an attachment, so uploaded HTML or SVG can never run on our origin. Files that were uploaded but
never attached to a message are removed hourly.

**D28. Presence lives in Redis, not Postgres.** Each socket is a member of `presence:conns:<user>`, scored by its
last heartbeat (90 s TTL), so a crashed API instance's connections expire on their own. You are online if any
connection is active, away if all of them report idle (5 minutes without input), and offline otherwise.
"In a meeting" comes from open `meeting_participant` rows. Status (auto, busy, do not disturb, plus text) is
stored in Postgres. Presence is only visible to contacts and to people you share a DM or channel with. An event is
published only when your computed presence actually changes.

**D29. A call is a meeting that rings.** Starting a call from a DM or channel creates a normal meeting plus a
`call` row with one `call_invitee` per person, each with `ringsUntil` (`CALL_RING_SECONDS`, default 30). A sweeper
runs every 3 s and uses `UPDATE … RETURNING` to mark unanswered invitees missed. Only one instance wins each row,
so it is safe with several API instances. The LiveKit `participant_joined` webhook marks the call answered, and
`room_finished` ends it. Do not disturb means the call does not ring: it is missed at once and a notification is
created. Busy rings silently. The call is posted as a card in the conversation, which updates through
ringing → active → ended, missed or declined. Anyone in a channel can join from the card while it is active.

**D30. Chat search uses Postgres full-text search with the `simple` configuration.** A GIN index on
`to_tsvector('simple', body)` and prefix queries (`term:* & …`). `simple` does no stemming, so search behaves the
same for every language, including mixed Urdu and English. Results are limited to conversations you are still a
member of.

**D31. Typing indicators ride on the conversation topic.** A client sends `typing {topic}`. The hub relays it
only if that socket is subscribed to the topic, at most once per 2 s per socket and topic. Nothing is stored.
Clients drop the indicator after 5 s without a refresh.

**D32. Sends are optimistic and idempotent.** The client creates a `clientId` and shows the message as pending at
once. The server stores the `clientId` with a unique index per author, so a retry after a timeout returns the
original message instead of a duplicate. A failed send stays in the list with Retry. The timeline is a
bidirectional infinite query (`before`, `after`, `around` cursors), so search results and mention notifications
can open the conversation at that message.

**D33. A meeting page is one run of a room, and attendance opens it.** A `meeting_session` is created per LiveKit
room run, keyed by the room's sid so webhooks, the recorder and the agent agree even out of order. Only people
(not agents or recorders) become attendees. The host can open every run; anyone else only the runs they were in,
and not one they were removed from. Guests cannot open meeting pages: a guest session is not a durable identity.
Outsiders get 404, not 403. The page's chat is the meeting chat written during that run.

**D34. A repeating meeting is one row; occurrences are computed.** The schedule stores the first start, length,
time zone and a fixed set of repeats. Repeats keep the wall-clock time in that zone, so daylight-saving changes do
not move a 09:00 meeting. The `.ics` file carries the same rule with a `VTIMEZONE` covering three years of clock
changes. Cancelling sets `cancelledAt` and keeps past meeting pages. Single occurrences cannot be moved or skipped.

**D35. A personal room is a permanent code, and each use is a new meeting.** `personal_room` holds the code and
remembered settings. When the last meeting on that code has ended, the next visit creates a fresh meeting row, so
chat, recordings, admissions and removals never carry over to the next guests. The code is therefore unique only
among non-personal meetings and among live personal ones.

**D36. Recording is one composited MP4 per recording, made by LiveKit Egress.** Grid layout, 720p30, written
straight to S3. A partial unique index allows one active recording per meeting. Egress webhooks move it through
starting → recording → processing → ready or failed, and a 15 s job polls Egress for any whose webhook was lost.
Playback is an access-checked redirect to a presigned link valid for 4 hours, longer than the 5 minutes of D27
because a player keeps requesting ranges while someone watches and seeks. A copied link works until it expires.

**D37. Room metadata says what is being captured, and people are told first.** Only the server writes
`{recording, transcription, recordingFailed}`. It is published before Egress starts and before the agent is
dispatched. Everyone, late joiners and guests included, gets a dialog with a way to leave, a notice on the
pre-join screen, and an indicator for as long as capture runs. A recording that fails is announced, so nobody
believes a meeting was saved when it was not.

**D38. Transcription is an opt-in LiveKit Agents worker behind a provider-neutral speech interface.** The agent is
registered by name, so it joins only rooms the API dispatches it to. It subscribes to microphones only, cuts
speech into sentences with Silero VAD and sends each to an OpenAI-compatible transcription endpoint. Locally that
is Speaches with faster-whisper `base` on CPU, so no key is needed and audio stays on the machine; a hosted
provider is a matter of `STT_*` settings. Captions travel on a data channel and browsers accept them only from
agent participants. If transcription is on and no agent is present or on its way, the API dispatches again.

**D39. The agent delivers transcript lines with a LiveKit agent token.** The API accepts
`/api/internal/meetings/:id/transcript` only with a server-signed token carrying the agent grant for that room,
which browser tokens never have, so no extra shared secret is needed. Line ids are chosen by the agent, so retries
are stored once. Lines are accepted while transcription is on, and for 2 minutes after it is switched off or the
meeting ends, because a busy speech service can lag.

**D40. Local recording needs LiveKit to advertise two addresses.** Browsers reach the SFU on `127.0.0.1`. Egress
runs in LiveKit's network namespace, but its Chrome will not send media to loopback, so LiveKit also advertises
the container address (`advertise_internal_ip`). Egress uploads to `S3_EGRESS_ENDPOINT`, the storage address as
seen from inside Docker.

**D41. The meeting page searches in the browser.** The page already holds the run's transcript (at most 20,000
lines) and chat, so filtering there is instant and needs no index. Search across meetings is not offered.

**D42. Breakout rooms and huddles are extra media rooms, and nobody leaves the meeting to use one.** Each is its
own LiveKit room (`side~<meeting>~<kind>~<id>`). The person stays connected to the meeting and connects a second
`Room`, so host controls, chat, notes, polls and the way back all keep working, and returning is instant. The cost
is a second connection while away. In the app, `useCallRooms()` names the meeting room and the room the
microphone goes to.

**D43. The server, not the browser, keeps a person's media out of the meeting while they are away.** Their
metadata records `away`, and their permissions in the meeting are narrowed to match: nothing at all from a
breakout room, everything but the microphone from a huddle. LiveKit reads an empty list of sources as "any
source", so publishing is switched off outright when no source is left. The narrowing survives role and setting
changes, because permissions are always computed in one place.

**D44. A huddle is audio only and by invitation.** Cameras stay on the meeting, which plays quietly (a quarter of
its volume) for those in the huddle. The token for a huddle can publish a microphone and nothing else.

**D45. Breakout rooms are not recorded or transcribed, and share the meeting's chat, notes and whiteboard.**
The recorder and agent stay in the meeting room, and people are told this when invited. Which rooms exist lives in
Redis and reaches the call through room metadata. The notes, chat and whiteboard of the meeting are how rooms
report back.

**D46. Polls, questions and the agenda are server records, changed over REST.** They need one truth about who
voted, what is closed and what time it is. They belong to one run of a meeting, and only people in the call can
read or change them. After a change the server sends a notice on a data channel; browsers ignore any notice that
has a sender, so a participant cannot forge an invitation or a poll. Votes are anonymous: names are never sent.

**D47. One shared document per run holds the notes and the whiteboard.** Yjs, served by Hocuspocus inside the API
on `/ws/collab` (cookie and Origin checked, as for `/ws`), stored in Postgres and relayed between API instances
through Redis. Only people in the call can connect, access is rechecked while they are connected, and a removed
person is disconnected. A stored document past 5 MB becomes read-only. Notes have one block for the meeting and
one per agenda item.

**D48. The whiteboard accepts drawings and text, and loads nothing from other sites.** Each shape is one entry in
a shared map and the higher version wins, so two people editing different shapes never collide. Images, embedded
web pages and the drawing library's online shape collections are not offered, and other types of shape are
ignored if received. Shapes may carry links, which the library sanitises. The library's fonts are served by the
app itself.

## Phase 6

**D49. Only what a person wrote or confirmed is saved.** The assistant's proposals wait in Redis, for at most
twelve hours, and reach Postgres only when someone presses Confirm, with whatever they changed. Dismissed and
already kept wording is remembered so it is not proposed again. Two people acting on the same proposal: the first
wins. Anyone in the meeting can confirm, add or dismiss; only the person who kept an item, or a host, can change
or remove it.

**D50. The assistant reads the transcript and meeting chat, so it needs transcription.** A host turns it on; that
starts transcription, shows "AI assistant on" to everyone, and tells everyone what it reads, late joiners before
and after they join. Turning transcription off turns it off, and it is off again at the next run. Breakout rooms
and huddles are not read, because nothing transcribes them (D45). New transcript lines are what trigger a round of
suggestions; chat written since the last round is read with them.

**D51. Language models sit behind the OpenAI chat interface with JSON schema answers.** One small adapter covers
Ollama and hosted providers that speak it, and `LLM_PROVIDER` empty hides every AI feature. Anthropic's native API
has no adapter yet. The default for development is `qwen3.5:4b` on Ollama with reasoning off: it runs without a
key or a GPU, and nothing leaves the machine. Transcripts go in pieces of `LLM_CONTEXT_CHARS`; a catch-up or
summary reads at most the last twelve pieces and says when something was left out. Lines are numbered and the
model answers with numbers, so times are never invented, and transcript text is flattened to one line each and
described to the model as data, not instructions.

**D52. A catch-up is private and not stored; a summary belongs to the meeting.** A catch-up is worked out when
asked and returned only to that person. A summary is written about two minutes after a meeting that had the
assistant on, or when the host asks, is shown on the meeting page, and is deleted with the transcript it came from.
Decisions people confirmed stay.

**D53. A moment is a pair of times, saved for the meeting.** The last 30 seconds, visible to everyone who was
there. The meeting page finds the matching part of the recording and the transcript lines; without either, the
moment is only a time.

**D54. Encrypted meetings carry their key in the link, after `#`.** The key is made in the host's browser and the
server is never sent it; it holds a SHA-256 value of it, so a wrong key is noticed before joining. LiveKit
end-to-end encryption covers audio, video, screen share and browser-to-browser data channels (reactions and screen
drawings), in the meeting and in its breakout rooms and huddles. Chat, files, notes, whiteboard, polls, questions,
agenda, names and who attended are stored as usual, and the app says so. Recording, transcription and the
assistant are refused by the API, not only hidden. Only meetings that start now can be encrypted: a scheduled one
would need its key stored or mailed around. Anyone who has the link has the key, and there is no way to change it.

**D55. Talk time is measured in your own browser and shown only to you.** Who is speaking is already known to
every participant; each browser counts its own share and nothing is sent. The reminder needs at least three people,
90 seconds of speech and 60% of it from you in the last five minutes, and comes at most every ten minutes.

**D56. The connection doctor uses the browser's own statistics and offers only changes it can undo.** Every four
seconds it reads packet loss, round trip, freezes and why the camera is being limited, and interrupts only when a
problem lasts. "Limited by bandwidth" or "by CPU" is ignored for the first 30 seconds, because a healthy call
reports it while starting. Fixes apply to this person only and are never applied automatically.

**D57. Appearance is a set of choices, not free-form styling.** Accent (presets or a color that passes contrast),
density, corners, tile shape, background, dock position and order, panel side, width and floating position,
captions placement and saved arrangements. They are kept in the browser, applied before first paint, and copied to
the account, where the account's copy wins when the app next loads. Touch screens never go below full-size controls, and
phones keep the dock at the bottom and the panel as a sheet.

**D58. The meeting page runs on one clock: time into the meeting.** Transcript lines used to show their position
in the video when recorded and time into the meeting when not, so a recording started halfway made the times jump
back to 0:00. Decisions, moments and summary points have only meeting time. Pressing any of them still seeks to the
right place in the recording.

**D59. A read marker is stamped by the same clock as the messages it is compared with.** Unread and mention counts
compare `message.created_at` (set by the API process) with `conversation_member.last_read_at`, which defaulted to the
database's `now()`. The database in Docker ran 170 ms ahead of the API, so a first message sent within that time of
joining counted as already read: the unread badge and mention were missing. This was the intermittent direct-message
failure seen since Phase 5. `addMembers` now sets `lastReadAt` from the API's clock. A session's `started_at` had the same flaw against
transcript lines spoken just after it opened (a catch-up came back empty), and is now stamped by the API too. Anything
new that compares two timestamps must take both from one side.

**D60. End-to-end runs fail in seconds, not at the test limit, and give the servers three minutes.** Playwright has no
limit on a click or a page load unless one is set, so a recording that failed to start left a test waiting for
"Stop recording" until its own 35-minute limit, which looked like a hang. `playwright.config.ts` sets
`actionTimeout` to 30 s and `navigationTimeout` to 60 s, and gives the API, web and agent 180 s to start (Vite took 62 s
cold). Waits that really are long (the language model, a recording becoming ready) are `expect` assertions with their
own timeouts, so they are not cut short. If an action ever needs longer, give that one call a timeout rather than
raising the global one.

**D61. One switch, `AI_ENABLED`, turns all AI on or off.** It is off unless set. The API and the agent read it when
loading their settings and treat both providers as unset while it is off, so the `STT_*` and `LLM_*` settings can
stay filled in. It covers captions and transcripts as well as the assistant, since both are AI and the assistant reads
the transcript. Recording is not affected. What the server does not offer is now left out of the menus and the command
palette instead of being shown greyed out. Transcripts and summaries saved earlier stay readable. It is a server
setting, not a `VITE_` one: the web app asks `/api/config`, so changing it needs a restart, not a rebuild.

## Finishing the gaps, and Phase 7

**D62. Account mail exists only when `SMTP_URL` is set.** Password reset and email verification are then offered;
without it the links are hidden and nothing pretends to send. Mail goes out in the background, so the time a mail server
takes cannot reveal whether an address has an account, and failures are logged without the address or the link.

**D63. Web Push goes only to the browsers' own push services.** A push subscription contains a URL that this server
will call, so any host outside the known list is refused; otherwise a signed-in person could make the server
request internal addresses. `PUSH_EXTRA_HOSTS` adds to the list. At most ten browsers are kept per person, "do not
disturb" is respected, and the service worker shows nothing while a Lumio window is visible. It caches nothing.

**D64. Recordings are kept until deleted unless `RECORDING_RETENTION_DAYS` says otherwise.** Deleting people's
recordings must be something an operator chose, so the default is 0 (keep).

**D65. Virtual backgrounds run entirely in the browser with files this app serves.** The segmentation runtime and model
are bundled instead of being fetched from a public CDN, so no request leaves the server's own origin. A person's own
picture stays in their browser and is not uploaded.

**D66. The desktop app shows the web app from the server; it does not carry its own copy.** SPEC.md section 3 says the
desktop app reuses the Vite build. Loading that build from the server keeps cookies, sign-in, links and WebSockets on one
origin, and a server upgrade never leaves an older desktop client behind. The cost is that the app needs its server
to start; it says so and offers to retry or change server. The server comes from `LUMIO_SERVER_URL`, the saved choice or
the address the installer was built with, in that order, and must be https unless it is this computer.

**D67. The desktop window trusts one origin.** The bridge (`window.lumioDesktop`) is exposed only on the server's pages,
and the main process checks the sender of every message again. Other links open in the system browser, and file and
custom schemes are refused. `lumio://` links can reach only a meeting, a chat or the home page. A link never
interrupts a call in progress. Installed builds also turn off Electron's Node mode, inspector and `NODE_OPTIONS`, and
load code only from their own checked archive.

**D68. Desktop updates come from a plain folder on a web server, set when the installer is built.** No update service is
needed: upload what `package:*` writes to `release/`. Without `LUMIO_BUILD_UPDATE_URL` the app never looks for
updates. The packaging configuration is a script and not YAML because the updater needs a feed file inside the
installer exactly when that address is set.

**D69. Joining a call tries three times.** A LiveKit server that is briefly overloaded refuses new connections and accepts
them a moment later. One refusal used to end the call, and for a ringing call it also cancelled the ring. The client now
waits 1 s and then 2.5 s before giving up. A refusal that says "not allowed" is final and is not retried.

## Phase 8: hardening and deployment

**D70. Production is one Docker Compose stack on one machine.** `deploy/` holds everything: Caddy, the API, Postgres, Redis,
LiveKit, the recorder, file storage and, on request, the transcription agent. It is separate from the development
`docker-compose.yml`, which publishes every port and uses known passwords. Secrets are generated by `init.sh`, and
migrations run from the API's own image before the API starts, so the two can never be different versions.

**D71. TURN over TLS shares port 443 with the website.** Networks that allow only HTTPS block every other port, so TURN on 5349
would not help the people who need it. Caddy, built with its layer 4 module, looks at the name the client asks for and
passes `turn.<domain>` to LiveKit after ending TLS. The cost is a custom Caddy build.

**D72. The content security policy is generated from the built page.** `index.html` has one inline script (the theme, so there is no
flash), and it is allowed by its hash. The hash is computed while the image is built, so it cannot go stale.

**D73. Someone who connects is checked again.** LiveKit cannot revoke a token, so a removed person, a former co-host or someone moved
out of a breakout room could return with an old one until it expired. The API now compares each arrival with what the
database says and removes them or lowers their rights. This relies on LiveKit's webhook, so there is a moment
between connecting and being turned away.

**D74. Wrong passcodes are counted per network as well as per person.** A guest account is free, so five tries per person was no
limit at all. A network gets 20 wrong tries in 15 minutes; right answers are not counted, so an office can still join.
An IPv6 /64 counts as one network, because a single home line has all of it.

**D75. Request logs leave out query strings and reset tokens.** Addresses can carry sign-in codes, tokens, searches and file names,
none of which belong in a log.

**D76. Some dependencies are pinned past what their parents ask for.** `overrides` in `pnpm-workspace.yaml` replaces versions with known
high-severity flaws that Excalidraw and the Silero plugin still request. Remove each one when its parent catches up.

**D77. TURN may relay to one private address: LiveKit's own.** LiveKit refuses to relay to private addresses, so that nobody can use it to
reach the database. Inside Docker its own media port is private too, so people who could only use TURN joined and then had no
audio or video. LiveKit has a fixed address in the stack, and only that address is allowed.

**D78. The Caddyfile uses `handle` blocks for everything that excludes something else.** Caddy orders directives itself: a page rewrite
ran before the API proxy and a `respond` before the other proxies, so every API request got the web page and signalling got
a 404. `production.spec.ts` checks what each public name answers.

**D79. The recorder's health check reads Chrome's files.** Chrome took 25 s to start when they were not in memory, and the recorder gives up
after 20, so the first recording after a restart failed. Reading them every two minutes costs almost nothing and
keeps them in memory. Both stacks do this.

**D80. The accessibility audit runs on real screens, in both themes.** `accessibility.spec.ts` runs axe with the WCAG 2.2 AA rules on
every kind of screen, open panels and dialogs included. The dark pass checks only contrast, since nothing else differs. A tool
finds only part of the problems: it does not replace trying the app with a keyboard and a screen reader.
