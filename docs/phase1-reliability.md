# Phase 1a reliability changes

Guard asynchronous session restoration and close sessions idempotently, await IndexedDB transaction completion and layer deletion, validate encoded URLs while retaining existing storage keys, generate cryptographic identifiers, safeguard output-directory deletion, and make app analytics best-effort (disabled for Windows 93).

## Build migration
Move existing unmarked pages-dist and w93-dist directories aside before the first build. Custom output directories must be direct children named dist or *-dist.

## Windows 93 multiplayer integration (future)
enderandrew/win93.11 desktop.js reads ?chess=CODE, validates it, waits for boot, consumes the query parameter and runs chess960 --join=CODE. Chess960.js reads app.config.join and calls joinOnline in its iframe. online.js uses native WebSockets at /chess93/ behind Apache and Node. Reuse this pattern for ?paint=TOKEN, jspaint --join=TOKEN and /paint93/, with long cryptographic tokens validated before command interpolation. The Paint app is installed at /c/programs/editors/JSPaint/. This branch does not modify Windows 93.

## Remaining work
Atomic autosave and cross-session write ordering, acknowledged writes, intentional blank-canvas handling, complete host open/cancel semantics, and production bundling are separate tasks. No Firebase removal yet.

## Verification
Run npm test, npm run build-w93 and node scripts/build-pages.mjs after moving old output directories aside. Exercise rapid session changes during decoding and Firebase loading, IndexedDB aborts, malformed hashes and unsafe build paths. Full repository/browser tests have not been run in the connector environment.
