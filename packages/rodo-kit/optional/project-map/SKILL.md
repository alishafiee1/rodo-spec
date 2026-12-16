---
name: project-map
description: Build or refresh a one-file HTML mind map of a project for a non-technical reader: the project's parts, plain-language explanations, technologies, and progress per part. Use when the user asks for a project overview, a "map" or "نقشه" of the project, an intro page, or to update progress on that map. Never scans source code to update progress.
---

# project-map

Version: 1.0.0

Makes `docs/project-map.html`: a colorful, minimal, slightly raised mind map. Click a circle for a plain explanation, then enter its sub-parts. Each sub-part shows status, rough progress, the technologies and the next step.

All text on the page is Persian, plain and everyday, as if explaining to a beginner. Explain each technology in a few words the first time it appears. Use the wording Iranian developers actually say (e.g. «میرور»), and the project's glossary if it has one.

Files in this skill folder: `template.html` (the page and its script), `build.py` (checks the data and writes the page). The page keeps all its content in one JSON block (`<script id="pm-data">`), so updating never touches layout or code.

## Make a new map (first time only)

Read cheap, high-level sources only, in this order, and stop when you can fill the data:
1. The project's own overview docs: README, `project-overview.md`, `how-it-works.md`, `MAP.md`, a glossary.
2. The Graphify report (`graphify-out/GRAPH_REPORT.md`) if it exists, or the top-level folder list.
3. Package manifests (`go.mod`, `package.json`, `pyproject.toml`) only to name the technologies.

Then write the data file `docs/project-map.json` and build:
```
python -I .agents/skills/project-map/build.py new docs/project-map.json docs/project-map.html
```
Open the result in the browser pane to check it renders.

### Data shape
```
{ "title", "shortName", "tagline", "updated": "YYYY-MM-DD", "about": "plain paragraph", "tech": ["Go", ...],
  "groups": [ { "id": "latin-slug", "name", "icon": "emoji", "hue": 0-360, "plain", "tech": [...],
      "items": [ { "name", "plain", "tech": [...], "status": "done|doing|todo|paused",
                   "progress": 0-100, "next": "one short step, or empty when done" } ] } ] }
```
Rules:
- 4 to 7 groups, 3 to 8 items each; give every group its own `hue` (spread them about 50 apart).
- Group items by what a person would call the parts ("the server", "the guest's tools"), not by folders.
- `done` means progress 100. `paused` means the owner decided to wait.
- Percentages are honest rough guesses from the checklists or notes. The page says they are approximate.
- Never put secrets, passwords, keys, or server addresses in the data.

## Update progress (the common case)

Never search the code for this. Take the facts from, in this order: what the user just told you, the project's task list or cards (RODO `rodo status`, card notes, `MAP.md`), the recent `git log --oneline`, the progress notes you wrote this session.

1. Edit only the fields that changed (`status`, `progress`, `next`, and `updated` to today). The data lives next to the page as `docs/project-map.json` (same name as the page, `.json`); edit that file. If it is missing, copy the JSON out of the page's `pm-data` block first.
2. Rebuild just the data block:
```
python -I .agents/skills/project-map/build.py update docs/project-map.json docs/project-map.html
```
3. If a fact is unclear (is it really done?), ask the user one short question instead of reading code.
4. Adding a new part: add an item (or a group) with a plain explanation. Removing: delete it. Do not redesign the page.

## Reply

Tell the user in plain Persian what changed (which parts moved, new overall percent) and the file path. Offer to commit it with a plain Persian commit message.
