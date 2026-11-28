# philosophy of design — the canvas orb

This document exists because you asked to be taught, not just served a spec.
Everything below came out of a real interview (see the session this was
written in) rather than being assumed, and each section names the general
principle before the specific decision — the principle is the reusable part;
the decision is just this feature's application of it.

## the actual point

The feature is not "a note-taking app with drawing." The point is
**nonlinearity**: the ability to connect an idea, a passage, and a source
across time and context without forcing them into a single reading order.
Every design choice below exists to protect that property. The moment this
feature starts behaving like a linear document (a feed, a single thread, a
top-to-bottom page), it has failed at its actual job — even if every
individual feature in isolation still works.

This is also why there are *two* boards, not one. A single board would force
a choice between "faithful to how the thinking actually happened" and
"readable in a sensible order," and those two things are genuinely different
artifacts. Don't collapse them to save a screen.

## principle 1: every "and other people" clause is a systems requirement

It's tempting to add "and other people can read this too" to a personal tool
as if it were a UI detail — a share button, a public toggle. It isn't. The
moment a second human can see or write data, you've introduced a second
computer into the system (even if that computer is just "a link your friend
opens"), and that has real consequences: who can see what, whether a write
from one party is visible to others, whether there's any kind of identity at
all, what happens if two people touch the same thing at once.

**Decision made:** full backend/accounts was rejected in favor of **local-first
now, sync layered on later**. The reasoning: the canvas interaction itself —
nodes, connectors, two boards — is the unproven, risky part of this idea.
Infrastructure (auth, a database, a server) is comparatively well-understood
and cheap to add *after* the risky part is validated. Building the
infrastructure first means paying for scaffolding around a UI that might
still change shape.

**The audience, precisely:** you write. Anyone holding a specific link you
personally hand them can read, comment, and add their own notes/memos. There
is no public signup and no general "accounts" system — this is closer to a
shared document than a social platform. What they add is visible to every
other invited reader, immediately, with no approval step.

## principle 2: is your picture a rendering of your data, or *is* your picture the data?

A hand-drawn line between two nodes can mean two very different things:

- **It's decoration.** The app stores an ink stroke; whether it "means"
  anything is between you and the reader's eyes. Nothing queryable.
- **It's data, rendered a particular way.** The app stores `{fromNodeId,
  toNodeId}` as a real fact, and the calligraphic stroke is simply *how that
  fact is drawn*. The underlying relationship survives even if you later
  changed how connections are rendered entirely.

**Decision made:** connectors are real graph edges. This is what makes "show
me everything connected to this node," search, and even just correctly
keeping the map together over time possible. The calligraphy is a rendering
choice layered on top of structured data, not a replacement for it.

The general lesson: whenever you're tempted to let a drawing "be" the
information, ask whether you'll ever want to ask a question *about* that
information later (search it, count it, filter it, reuse it elsewhere). If
yes, store the fact and draw a picture of the fact — don't let the picture be
the only record.

## principle 3: single source of truth vs. deliberate forking

When the same idea appears in two places, you have to choose: is it the
*same thing*, shown twice, or two things that started identical and are now
allowed to grow apart?

**Decision made:** single source of truth. A node on the curated board is the
exact same object as on the genealogy map — board-specific position and
reading order are metadata attached to the relationship between a node and a
board, not a copy of the node itself. Editing content anywhere updates it
everywhere.

This was a deliberate choice *against* an alternative that would have been
equally reasonable: letting the curated board hold trimmed excerpts that can
diverge from the source, in the spirit of your blog module's redaction
philosophy (digesting and compressing as a feature, not a bug). That's a
legitimate design — it was just not the one chosen here, specifically because
divergence means you now have to decide how (or whether) the two versions
ever reconcile, and that bookkeeping cost wasn't judged worth it for this
feature. Naming the alternative explicitly, even after rejecting it, is the
point: a choice you didn't know you were making isn't a choice, it's an
accident waiting to surface as a bug report.

## principle 4: design the data model for the destination; build the UI for right now

You're building the local-only version first and the sync/sharing layer
later — correctly. But "later" is a trap if it means the current data model
has no room for what's coming. The clearest example here: **every node needs
an `author` field from the very first line of code**, even though today it
can only ever hold one value ("me"). If that field gets added only once
readers exist and can author their own notes, every piece of content written
before that point needs to be retroactively migrated to carry a concept that
should have been there from the start.

The general version of this principle: cheap now, expensive later is almost
always about *shape*, not *amount*. Adding a field to a record you haven't
written yet costs nothing. Adding it after a few hundred records already
exist costs a migration, a backfill decision, and a bug class ("what does it
mean when `author` is missing?") that didn't need to exist.

## principle 5: comments are not one thing

"Comments" was named as a single feature in the first draft of this idea,
but turned out, under questioning, to be at least three different kinds of
object with different shapes:

- a comment on a line of a note (anchored to a position in text),
- a comment on a moment in a voice memo (anchored to a timestamp — this is
  real structured data too: `{audioNodeId, timestampSeconds, text}`, the same
  "store the fact, don't just draw it" move as principle 2), and
- a macro, whole-node retrospective comment ("what I'd disagree with now,"
  "what I've learned since") — which is really a *dated* append-only log,
  not a single overwritable field, if it's going to usefully show how your
  thinking changed over time.

Resist the urge to build one generic `Comment` type and force all three into
it. They're anchored to different things (a text offset, a timestamp, a
whole node) and have different lifecycles. A shared *rendering* convention
(how a comment bubble looks) is fine; a shared *data shape* usually isn't.

## principle 6: engineer for the scale you actually have

You estimated dozens to low hundreds of nodes after a year of real use. That
number should directly set how much performance engineering is worth doing
now versus later — see `core-design-challenges.md` for the specifics, but
the short version: at that scale, the existing "one JSON blob for
everything, rewritten whole on every change" pattern already used by every
other module in this app is almost certainly fine for metadata. The real
performance risk isn't node *count*, it's the *weight per node* — specifically
audio and PDF blobs loaded eagerly instead of on demand. Don't let a vague
fear of "it might get big someday" justify building virtualization
infrastructure for a scale you've explicitly said you don't expect.

## recap

| area | decision |
|---|---|
| backend | local-first now; sync/sharing is an explicit later phase |
| audience | owner + link-invited readers; readers read, comment, and add content; shared visibility; no approval step |
| connectors | real graph edges, rendered as calligraphic strokes |
| stroke style | full calligraphic stylization over exact fidelity |
| boards | single source of truth, board-specific position/order metadata |
| audio comments | timestamp-anchored |
| source storage | small files as blobs, video/links as references |
| scale target | dozens to low hundreds of nodes |

See `core-design-challenges.md` for the hard technical problems this raises,
and `issues.md` for the tracked list of what's still genuinely open.
