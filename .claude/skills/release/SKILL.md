---
name: release
description: Cut a new Card Studio release — add a CHANGELOG.md entry for the changes since the last version tag, bump the version in generator/package.json, commit, and create the next v* tag. Run with an optional bump (patch | minor | major) or an explicit version (e.g. 1.2.0); default is patch.
disable-model-invocation: true
argument-hint: "[patch|minor|major|<x.y.z>]"
---

# Release

Arguments: `$ARGUMENTS` (empty → `patch`).

Pushing a `v*` tag runs `.github/workflows/desktop.yml`, which publishes a GitHub release with the Windows
portable zip (not a draft: pushing the tag is the release). The zip's filename takes its version from `generator/package.json`, so the package version and the tag must
always match. The release notes are the short summary at the top of the version's `CHANGELOG.md` section, followed by a
link to the full changelog (`generator/tools/release-notes.js`), so the changelog entry must be committed with the tag. This skill commits and tags locally; it does **not** push.

## Steps

1. **Check the state.** Run `git status --short` and `git branch --show-current`.
   - Stop and ask if the branch is not `main`.
   - Uncommitted changes are fine, but they stay out of the release commit (only the files from step 5 get staged).
     Tell the user they exist and that they won't be part of the release.

2. **Find the current and next version.**
   - Current: `"version"` in `generator/package.json`. Last tag: `git describe --tags --abbrev=0 --match 'v*'`
     (may not exist yet).
   - If the last tag is older than the package version (e.g. no tag yet and package says `1.0.0`), the package
     version has never been released: release it as is, unless the argument gives an explicit, higher version.
   - Otherwise apply the argument: `patch` 1.2.3→1.2.4, `minor` →1.3.0, `major` →2.0.0, or the explicit version.
   - Stop if the tag `v<next>` already exists (`git tag -l v<next>`).

3. **Collect the changes.** `git log --no-merges --format='%h %s' <last-tag>..HEAD` (the whole history when there is
   no tag). If there are no commits since the last tag, stop: there's nothing to release. Read the diffs of commits
   whose subject is too terse to understand (`git show --stat <sha>`, then the relevant hunks).

4. **Write the changelog entry** at the top of `CHANGELOG.md` in the repo root (create the file with a `# Changelog`
   heading if it's missing). If there is a `## Unreleased` section (filled by the `changelog` skill as changes land),
   rename its heading to the version and date and use its lines, adding any user-visible commit from step 3 that it
   misses; don't leave an empty `## Unreleased` behind. Otherwise write the entry from the commits. Newest entry
   first, below the heading. Start the entry with a **summary** (it becomes the GitHub release notes), then the
   full lists:

   ```markdown
   ## v1.1.0 — 2026-11-29

   - **Batch recreate**: turn a folder of scans into cards in one go.
   - **Windows OCR** for faster, more accurate text extraction on Windows.

   Plus smaller improvements to the card library and fixes for Czech letters in card text.

   ### Added
   - Batch recreate of cards from a folder of scans.

   ### Changed
   - Windows OCR is used for text extraction on Windows.

   ### Fixed
   - "ř" and other Czech letters render correctly in card text.
   ```

   - Write for the people using the app, not for developers: what they can now do or what stopped going wrong. Merge
     related commits into one line, drop pure refactors, CI, test and tooling commits unless they change what users
     get.
   - Use only the sections that have entries (Added / Changed / Fixed / Removed). Today's date, ISO format.
   - The summary: a bullet for each major change only (new features or changes users will notice, usually 2–6),
     with a bold name and a few words, then **one sentence** that sums up everything else vaguely ("Plus clearer
     labels, smaller library improvements and fixes for …"). Keep each bullet and that sentence on one line: GitHub
     shows line breaks in release notes as written. No `###` headings in the summary. A patch release with only one
     or two small changes can skip the bullets and use just the sentence.
   - Check what the release notes will show: `cd generator && node tools/release-notes.js v<next>`.
   - Show the entry to the user before committing and adjust it if they ask.

5. **Bump the version** (updates `package.json` and `package-lock.json`, no tag of its own):

   ```sh
   cd generator && npm version <next> --no-git-tag-version
   ```

   In `generator/src/render-changes.json`, move the lines under `"unreleased"` to a new `"<next>"` key (placed right
   after `"unreleased"`) and leave `"unreleased": []`. Skip the key when there are no lines. The app reads them to
   explain what changed when it offers to re-render older cards.

6. **Commit and tag** only the release files:

   ```sh
   git add CHANGELOG.md generator/package.json generator/package-lock.json generator/src/render-changes.json
   git commit -m "Release v<next>"   # plus the attribution trailer the session asks for
   git tag -a v<next> -m "v<next>"
   ```

7. **Report** the version, the changelog entry (summary first), and the command that publishes it — but don't run it unless the
   user asks:

   ```sh
   git push origin main v<next>
   ```
