---
name: changelog
description: Add a line to the "Unreleased" section of CHANGELOG.md for a user-visible change to Card Studio — a new feature, a fix (small or big), a changed behavior or label, or something removed. Use it whenever such a change is finished in the code (before committing it), and when the user asks to note, log or record a change in the changelog. Skip it for refactors, tests, CI and developer tooling that don't change what users get.
---

# Changelog entry

`CHANGELOG.md` in the repo root lists what changed for the people using the app. Changes collect under
`## Unreleased` at the top; the `release` skill turns that section into the next version's entry.

## Steps

1. **Decide whether it belongs.** Yes: anything a user can see or notice — a feature, a fix (also a small one, like
   an alignment or a wrong label), a changed default or label, a removal. No: refactors, tests, CI, build and dev
   scripts, docs for developers — unless they change what users get (e.g. a new download format).

2. **Find or create the section.** It sits right below `# Changelog`, above the newest version:

   ```markdown
   # Changelog

   ## Unreleased

   ### Added
   - …

   ### Fixed
   - …

   ## v1.0.11 — 2026-11-29
   ```

   Create `## Unreleased` there if it's missing. Subsections, in this order, only the ones with entries:
   **Added** (new features), **Changed** (different behavior, labels, defaults), **Fixed** (something that went
   wrong now works), **Removed**.

3. **Write the line.** Match the style of the existing entries:
   - Start with where it is in the app ("Land frames:", "Cards library:", "Token frame:"), then what changed, from the
     user's side: what they can now do, or what stopped going wrong and what it does now.
   - One line per change; wrap at ~120 characters with a two-space indent. Bold UI labels: **Edit**, **Add art**.
   - No commit hashes, file names or code internals.
   - Merge with an existing Unreleased line when it's the same change (e.g. a follow-up fix to a feature that hasn't
     been released yet: update the Added line rather than adding a Fixed one).

4. **If the change alters how saved cards look when rendered** (renderer, frames, text layout, symbols, card rules
   such as frame colors — anything that makes the same card data render differently), also add a short line to
   `"unreleased"` in `generator/src/render-changes.json`. After an update, the app shows these lines when it offers to
   re-render cards made with an older version, and it offers only when there are some, so a missing line means users
   aren't asked. One plain sentence from the user's side, no bold or code. Editor-only changes don't go there.

5. **Commit it with the change** it describes (same commit), unless the user asked to keep them apart.
