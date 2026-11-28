# core design challenges — the canvas orb

These are the hard technical problems this feature raises — the ones worth
real thought before writing code, as opposed to ordinary implementation work.
Each entry states the problem, why it's genuinely hard (not just effort,
but a real design tension), and the current leaning. Items marked **open**
are not resolved — see `issues.md` to track them.

## 1. memory & render performance

**The problem:** the map needs to stay fast to navigate and fast to open new
elements in, even as it grows.

**Why it's hard:** it's tempting to treat this as "optimize for scale," but
the scale estimate here (dozens to low hundreds of nodes after a year) means
raw node count is not actually the bottleneck. The real cost driver is
**weight per node**:

- A node that's just text + position is cheap — hundreds of those are
  nothing for localStorage or for React to render.
- A node that references an audio memo or a PDF is expensive *if its bytes
  are loaded just to show the node on the canvas*. A collapsed note-card or
  an audio-player thumbnail should render from lightweight metadata alone
  (title, duration, a flag that a blob exists) — the actual blob bytes
  should only be fetched from IndexedDB the moment the user opens or plays
  that specific item, never as part of just rendering the map.

**Current leaning:** two separate rules, not one generic "be fast" goal:
1. Metadata (positions, text, comments, edge list) stays in the existing
   one-JSON-blob-in-localStorage pattern used everywhere else in this app —
   acceptable at this scale, don't build anything fancier for it.
2. Blob bytes (audio, PDF) are *never* loaded as a side effect of rendering
   the canvas — only on explicit open/play, following the same
   connect-once-reuse-the-connection pattern already in
   `src/nutrition/storage.ts`'s `openPhotoDb()`.

Canvas *rendering* cost (DOM/SVG elements for off-screen nodes) is a second,
smaller concern — most node-based canvas libraries (see the recommended
`@xyflow/react` in the plan) only render what's in or near the viewport by
default, so this is likely solved by the library choice rather than custom
engineering, but should be confirmed once the canvas is actually built
rather than assumed.

## 2. the connector-move problem — **open, unresolved**

**The problem:** connectors are both (a) real structured data — an edge
between two specific node IDs — and (b) a literal, hand-drawn calligraphic
stroke, not an auto-routed line. What happens to that stroke when you drag
one of its endpoint nodes elsewhere?

**Why it's hard:** each option has a real cost:
- **Auto-redraw/warp the stroke** to the new endpoint — technically
  possible (stretch or regenerate the path), but a warped calligraphic
  stroke looks nothing like a warped straight line; it can look broken or
  ugly specifically because the whole point of the stroke was its organic,
  hand-made shape.
- **Leave the stroke static** — simple, but now the drawn line visibly
  doesn't touch the node it's supposed to connect to. The *data* is still
  correct (the edge still says `fromNodeId`/`toNodeId`), but the *picture*
  lies about it, which undermines the "the picture is data, trust it"
  premise from the philosophy doc.
- **Pin a node's position once it has a connector** — avoids the problem
  entirely, but removes freedom to rearrange the map once ideas are linked,
  which may fight against how this tool actually gets used over time.

**Status:** not asked during the design interview — this needs an explicit
decision before the edge-rendering code is written, not a default picked
silently. Tracked as an issue.

## 3. reader identity without real accounts

**The problem:** readers access via a shared link, not a login. When a
reader leaves a comment or adds their own note, *something* has to identify
whose it is — but there's deliberately no account system.

**Why it's hard:** any client-side-only identity (a reader types a display
name once, stored in their browser) is **a label, not a security boundary**.
Anyone with the link can claim to be anyone. For a short, personally-curated
list of invited readers this is a reasonable, low-stakes tradeoff — but it
must be understood and stated plainly, not quietly assumed to be "accounts
lite." If this list of readers ever grows past "people I personally know and
trust," this tradeoff needs to be revisited, not grandfathered in.

**Current leaning:** accept the tradeoff explicitly. A reader sets a display
name on first write (stored locally in their browser, sent along with
whatever they post); no password, no verification, no claim to security.

## 4. no private space once sharing exists — **open, unresolved**

**The problem:** every other module in this app defaults to fully private.
This feature's genealogy map was conceived as *your* raw, uncurated authoring
space — but the decision made during the interview was that invited readers
can see **both** boards, not just the curated one. That leaves zero private
space within this feature once a single reader has a link.

**Why it's hard:** this isn't a technical problem, it's a values question the
interview surfaced but didn't resolve. "Full transparency into my own
authoring process" is a legitimate thing to want — but it's worth confirming
it was chosen on purpose, not as a default that happened to be the only
option presented.

**A possible resolution** (not yet decided): a per-node `visibility: "shared"
| "private"` flag, defaulting to shared (matching the decision made), so the
baseline stays "readers see everything" while individual rough-draft nodes
can be deliberately held back. This is a cheap field to add *now* (principle
4 from the philosophy doc — design for the destination) even if it's not
used by the UI until later.

## 5. data-modeling for a sync layer that doesn't exist yet

**The problem:** the sync/sharing layer is explicitly deferred to a later
phase, but the local-only data model built now needs to not actively block
it.

**Why it's hard:** it's easy to accidentally bake in "there is exactly one
author and one reader (me)" assumptions that later need unwinding — e.g., an
`author` field that doesn't exist yet, comment records with no notion of
"whose browser wrote this," or an edge/node ID scheme that assumes
single-writer uniqueness (fine locally, a real problem the moment two
browsers might create IDs concurrently without coordinating).

**Current leaning:** every node, edge, and comment carries an `author`
field from day one (value is always `"me"` until readers exist). IDs are
generated with enough randomness (not just an incrementing counter) that two
independent browsers creating records offline won't collide later.

## 6. audio timestamp-comments: data model and UI

**The problem:** a comment on a voice memo is anchored to a moment, not just
the memo as a whole — `{audioNodeId, timestampSeconds, text}` (see principle
2 and 5 in the philosophy doc).

**Why it's hard:** this needs real waveform UI (a scrubber/timeline a reader
can click on to place a comment, and a way to show existing comments as
markers along that timeline) — meaningfully more UI work than a plain text
box under an audio player, and dependent on decoding enough of the audio to
render a waveform without necessarily loading the whole file eagerly (ties
back to challenge #1).

**Current leaning:** treat this as real, scoped implementation work once the
canvas itself exists — not a last-minute bolt-on to the audio node type.

## 7. keeping connectors calligraphic *and* real data at the same time

**The problem:** principle 2 says connectors are structured data rendered as
calligraphy. In practice that means storing *two* things per connector: the
logical edge (`fromNodeId`, `toNodeId`) and the raw stroke the smoothing
library needs to reproduce the calligraphic path (the point/pressure data
captured while drawing, separate from the final smoothed SVG path, so the
stroke can be re-rendered later — e.g., at a different zoom level — without
visibly re-interpreting or losing fidelity each time).

**Current leaning:** store the raw captured stroke (points + pressure) as
the source of truth for rendering, and derive the smoothed path from it at
render time (or cache the derived path alongside it for performance) —
rather than only storing the final smoothed output and losing the ability to
reproduce it faithfully at a different scale.
