---
name: rodo
description: RODO project method. Use whenever the repo has a rodo/ folder or *.rodo.md cards, or the user asks to plan a feature, code a card, fix a bug, onboard a project or make a small change. Tells you how to start and close a session (rodo sync, rodo resume), what to read, when a card is needed, and which playbook to follow.
---

> یادداشت فارسی: این مهارت برای AI است؛ فقط فایل لازم را از جدول زیر بخوان. نسخهٔ انسانی در `rodo/<project>/RULES.md` است.

# RODO method (kit 2.9.1)

RODO is a way of working, not a gate. Nothing blocks a commit, a test or a status.

## Core loop
1. Start: look at git state only (never pull/fetch/merge), run `rodo sync`, then `rodo resume`.
2. Read ONLY the files in the card's `## Refs`. Never scan the whole repo.
3. Work from a card (planner.md), keep docs true in the same work, report in plain words.
4. Close: update `## Progress notes`, run `rodo test` if the card has a test command, then `rodo sync`.

## Golden rules
- A card for every new feature/change; a tiny non-behaviour change = one CHANGELOG line.
- Never delete files, never write secrets, never write fields owned by sync (`id`, `boardId`, `updatedAt`, `- Answer:`).
- Stay inside card `scope`; same failure signature twice = `blocked`, ask the user.
- If the user must choose, add `## Decision:` and set `blocked` / `decision`.
- `ARCHIVE_CONFIRM_REQUIRED`: stop and ask; never add `--confirm-archive` yourself.

## Which file to read (all in `.agents/skills/rodo/`)
| File | When to read |
|---|---|
| `reference.md` | Full rules: session start/close, statuses, stuck, decisions, scope, docs, layout, tools |
| `planner.md` | New feature, change, request, or a stuck card sent back |
| `coder.md` | You implement or continue a card |
| `onboarding.md` | Repo has code but no `rodo/<project>/` |
| `small-change.md` | Typo, style, refactor with no behaviour change |
| `testing.md` | Writing/fixing tests or preparing a deploy |
| `clean.md` | Before closing any card |
| `review.md` | Before closing a MAJOR card, or on request |
| `version-test.md` | Comparing two kit versions |
| `project-docs.md` | Writing `project-overview.md` or `how-it-works.md` |
