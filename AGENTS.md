# Dice Forge

A three.js dice previewer (`docs/`, served as the public site) and an exporter that turns each theme into a Foundry VTT
module for Dice So Nice. Everything is driven by the `bun forge` CLI (`tools/forge.mjs`); `bun forge help <command>`
documents each command.

**Designing, changing or previewing a dice set:** use the `dice-designer` skill (`.claude/skills/dice-designer/`).
It holds the workflow, the quality bar the user holds sets to, and the lessons from every set so far.

## Invariants

- **60 fps.** `bun forge perf <theme>` must pass for any set or effect you touch; run a baseline set alongside it,
  since other GPU work skews the numbers.
- **Verify with the harness, not the user's window.** `bun forge check`, `film`, `render` and `test` run the real
  renderer headless. When the user finds a bug in Foundry that the preview didn't show, also fix the gap in
  `check` / `test` (`tools/forge/checks.mjs`) so it can't slip through again.
- **No Dice So Nice code.** It's AGPL: never copy, download or vendor it, even for tests. `docs/js/dsn/` is a stand-in
  written from its observed behaviour.
- **The previewer and Foundry share one runtime** (`docs/js/forge-runtime.js` and the `fx-*.js` / `matter-*.js`
  modules). An effect that only works in one of them is a bug.
- **Pushing to `main` releases** the Foundry modules to every user (`.github/workflows/release-modules.yml`). Work on a
  branch and push or merge to `main` only when the user says so.
- `bun forge test` must pass before a commit that touches `docs/js/`, `tools/` or a theme.
- Edit files with your editing tools, not ad-hoc python or sed scripts.
