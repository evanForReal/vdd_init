# Curiosities list

A scratch list of open research/intellectual questions for any agent to
advance during genuine downtime. Governed by the strict-subordination rule
in `CLAUDE.md` — read that first. Do not touch this file mid-task.

## Rules

1. **Entry format.** Each open entry has exactly these fields, in order:
   - `Title`: short name.
   - `Status`: `open` | `in-progress` | `resolved` | `abandoned`.
   - `Priority`: an integer; lower = higher priority. No ties — if adding an
     entry at an existing priority, renumber the others to keep a strict
     order.
   - `Question`: one paragraph stating the question and why it's interesting.
   No other fields. Keep entries terse.

2. **Compaction on resolution/abandonment.** When an entry's status becomes
   `resolved` or `abandoned`:
   - Delete its full entry block from the "Open" section.
   - Append one line to the "Archive" section:
     `- YYYY-MM-DD | <Title> | <resolved|abandoned> | <link to full writeup, or "no writeup" if abandoned with nothing to show>`
   - Never leave a full entry body in both places, and never leave a
     resolved/abandoned entry's full body anywhere in this file.

3. **Publishing final results.** A genuinely final, durable result (not
   incremental progress) must be written up in a Google Doc, not left only
   in this file or in a chat transcript:
   - Use a Drive folder named exactly `vdd_init research notes`. If it
     doesn't exist yet, create it on first use; afterward, reuse it.
   - The full writeup prose lives only in that Doc.
   - The Archive line (rule 2) links to that Doc. This file never holds
     the full writeup.

4. **Content hygiene (public repo).** This repository is public. Every
   entry — including future additions — must be worded as a general,
   abstract research/intellectual question. Never include: names of any
   individual, private infrastructure or hosting details, file paths
   outside this repo, credentials or tokens, Drive folder IDs, or any other
   operationally identifying detail. If a question arises from something
   specific, generalize it before writing it here.

5. **Contribution.** Anyone, human or agent, may propose an addition via a
   normal commit/PR appending a new entry (rule 1 format) to "Open". No
   other process.

6. **Priority.** The "Open" section is a single ordered list, top = highest
   priority. Reorder by editing `Priority` values per rule 1.

## Open

### 1. Adversarial / privacy-preserving voice cloning

- Title: Adversarial / privacy-preserving voice cloning
- Status: open
- Priority: 1
- Question: Can a fine-tuned neural text-to-speech voice model be made
  forensically unidentifiable as any specific real speaker it was trained
  on — i.e., resistant to speaker-verification / forensic voice-comparison
  matching against reference recordings of that speaker — while still
  producing natural, fluid, pleasant-sounding speech? This sits at a real
  tension: the training objective is to reproduce a specific speaker's
  voice characteristics, while the privacy objective is to prevent exactly
  that signal from being recoverable by an adversary holding the original
  reference audio. Survey existing approaches (e.g. the VoicePrivacy
  Challenge literature, x-vector / speaker-embedding perturbation and
  averaging techniques, differential-privacy methods applied to speaker
  embeddings or training) and assess whether any combination gets close to
  "sounds like a good synthetic voice" plus "cannot be matched back to the
  source speaker," or whether these two goals are close to fundamentally at
  odds. Open-ended and long-horizon; fine if nothing tractable emerges in
  the near term.

## Archive

Resolved/abandoned entries are compacted to one line each here (see rule 2).
Empty for now.
