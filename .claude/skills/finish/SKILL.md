---
name: finish
description: "Push the implementation's commits and update the paired tickets: a done note on each, closed when complete."
disable-model-invocation: true
---

Finish a piece of implemented work: push it, then bring its tickets up to date. Tickets live in GitHub Issues; use the
commands in `docs/agents/issue-tracker.md`.

## 1. Check what goes out

- The working tree is clean. Uncommitted changes from the implementation: list them and ask whether to commit them
  first; anything else stays out.
- The commits to push are `git log @{upstream}..HEAD --oneline` (no upstream yet: every commit since the default
  branch). Note their SHAs and subjects for step 3.

Done when you know exactly which commits will be pushed and the tree is clean.

## 2. Push

`git push` the current branch (`git push -u origin <branch>` the first time). If it is rejected because the remote moved
on, `git pull --rebase`, re-run the test suite (Node 24: `fnm exec --using=24 npm test` in `generator/`), then push. On a
rebase conflict, stop and tell the user.

Done when `git status -sb` shows the branch even with its upstream.

## 3. Update the paired tickets

The paired tickets are those the pushed commits name (`#16`, `Closes #16`) plus the ticket this conversation
implemented. Read each one (`gh issue view <n> --json number,title,body,state,comments`) and hold the work against its
spec.

For each open ticket, comment first, then change its state (`gh issue close --comment` on a closed issue drops the
comment):

- **Complete, pushed to the default branch**: a done note, then `gh issue close <n> --reason completed`.
- **Complete, pushed to another branch**: a done note naming the branch; leave it open, it closes when merged.
- **Partial**: the done note plus what is left; leave it open.

The done note, in the style of the earlier tickets (#14, #15):

```markdown
Done on main in <sha> (<commit subject, short>) and <sha> (review fixes).

Differences from the spec:
- <each place the work departs from the spec, and why>
```

Write "Differences from the spec: none." when there are none. Use the glossary's terms (`GLOSSARY.md`).

When a closed ticket is a sub-issue, check its parent: if every sub-issue is now closed, tell the user the parent can be
closed too.

Done when every paired ticket carries a note for this work and has the state above.

## 4. Report

Tell the user what was pushed (branch, commit range) and, per ticket, its link and what you did: closed, commented, left
open and why.
