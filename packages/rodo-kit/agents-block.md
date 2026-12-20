<!-- rodo:start -->
This repo uses the RODO method (kit 2.9.1). Before any work: read `.agents/skills/rodo/SKILL.md`,
run `rodo sync`, then `rodo resume`. At the end of every session run `rodo sync`.
RODO projects: see `rodo/*/project.json`. Never write secrets into rodo files. Never create boards.
Never run `git pull`, `git fetch`, `git merge` or `git rebase`. If the repo is behind, tell the user once.
Scoped card work: if the user/supervisor gives explicit file paths and a test command, skip SKILL.md and rodo calls; read only listed files and run only the named tests.
<!-- rodo:end -->
