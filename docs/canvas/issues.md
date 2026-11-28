# issues — the canvas orb

The tracked list. Each issue is one thing to actively decide or build —
not a wishlist, a punch list. Status is one of:

- **open** — a real decision or problem, not yet resolved
- **decided** — resolved, recorded here so the reasoning isn't lost
- **deferred** — intentionally not being worked on yet, with a reason
- **done** — shipped

Add to this file as new things surface during building; don't let design
decisions live only in chat history.

---

### ISSUE-1 — no private space once sharing exists
**Status:** open
**Area:** `core-design-challenges.md` §4

Readers can see both the curated board and the raw genealogy map, which
leaves no private authoring space within this feature at all once a single
reader has a link. Decide whether a per-node `visibility: "shared" |
"private"` flag is wanted (default shared, to match the decision already
made) before the node schema is finalized — adding it after nodes already
exist is a migration; adding it now is a field.

### ISSUE-2 — what happens to a drawn connector when its node moves
**Status:** open
**Area:** `core-design-challenges.md` §2

Three real options (auto-redraw/warp, leave static and visually
disconnected, or pin node position once connected), each with a real cost.
Not asked during the original design interview. Needs an explicit decision
before the edge-rendering component is built, not a default picked while
coding.

### ISSUE-3 — reader identity is a label, not security
**Status:** decided (tradeoff accepted)
**Area:** `core-design-challenges.md` §3

Readers identify themselves with a self-chosen display name stored in their
own browser — no password, no verification. Fine for a short, personally
vetted list of invited readers. **Revisit this decision** if the reader list
ever grows beyond people you personally know and trust.

### ISSUE-4 — phase 2: sync & sharing layer
**Status:** deferred
**Area:** `core-design-challenges.md` §5, philosophy doc principle 1

The whole feature is being built local-first first, on purpose — the canvas
interaction itself is the unproven part and shouldn't be built on top of
infrastructure that might need to change along with it. This is not
"someday maybe," it's a named, deliberately sequenced second phase. Revisit
once the local-only canvas, connectors, both boards, and comments feel
right to actually use.

### ISSUE-5 — canvas/graph library choice
**Status:** decided (recommendation, unvalidated by real use)
**Area:** plan `proposed technical approach`

Recommended `@xyflow/react` (React Flow) for the node/edge canvas, paired
with `perfect-freehand` for calligraphic stroke smoothing. This was not put
to the user as a product-shape question — it's an implementation
recommendation. Confirm it holds up once real nodes (note-pages, audio
players, source cards) are built as custom node types; revisit if it
fights the connectors-as-real-edges or render-performance requirements in
practice.

### ISSUE-6 — storing raw stroke data, not just the rendered path
**Status:** open (implementation detail to get right at the data-model stage)
**Area:** `core-design-challenges.md` §7

Connectors need their raw captured stroke (points + pressure) persisted as
the source of truth, with the smoothed calligraphic path derived from it —
not the other way around — so re-rendering at a different zoom level or
after a library upgrade doesn't lose fidelity. Needs to be in the edge data
model from the first version, not retrofitted.

### ISSUE-7 — relationship to the existing private blog module
**Status:** open (not raised during the original interview)
**Area:** n/a — surfaced while drafting these docs

This app already has a private writing space (the `f` orb, `src/blog/`)
with its own redaction/compression lifecycle. The canvas orb's
"collapsible note-pages" are conceptually close to blog articles. Decide
whether canvas note-pages are a wholly separate content type, or whether a
canvas node can embed/link to an existing blog article — doing nothing here
is a fine answer (keep them separate) but it should be a conscious choice,
not an unexamined duplication of a content type that already exists
elsewhere in this app.

### ISSUE-8 — orb label and module name
**Status:** open
**Area:** n/a

This feature has been referred to as "canvas" throughout planning as a
placeholder. Needs a real single/double-letter orb label (matching the
`m` / `n` / `td` / `d` / `f` convention in `src/Home.tsx`) and a module
folder name under `src/` before scaffolding begins.
