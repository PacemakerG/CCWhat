# Viewer workbench

React + TypeScript + Vite provides a single Viewer application. Python serves the committed files in `viewer/static/workbench`; installed users do not need Node.js.

From `viewer/frontend`:

```sh
pnpm install --frozen-lockfile
pnpm typecheck
pnpm test
pnpm build
```

Commit regenerated static assets with source changes and build before a Python release. Vite clears only `viewer/static/workbench`.

- `core`: requests, routes, event identity, task boundaries and differences.
- `components`: evidence, lazy JSON, dialogs and virtual lists.
- `features`: session, tasks, timeline, replay, diagnostics, reports and export.
- `viewer/routes`: existing HTTP contracts grouped by capability.

Old HTML URLs serve the same app. Hash parameters retain view, session, event, date, query and OpenSpec change. Task previews remain in page memory; confirming a preview does not write a Dataset.

The session response adds `taskEventIds` in Dataset normalization order. Search adds `navigationEventId` for stable raw-event navigation. Existing fields and IDs remain available.

Vitest component and pure-function tests replace tests that extracted inline HTML functions. Python tests cover HTTP contracts and packaged entry points. These checks do not include browser screenshot comparisons.
