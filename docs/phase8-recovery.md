# Phase 8 recovery validation

The browser test uses two independent Chromium contexts, an optimized Windows 93
build, the actual WebSocket transport, and a temporary on-disk SQLite database.
It exercises initial upload, join, drawing in both directions, daemon restart,
disjoint offline edits, conflicting offline edits, explicit resync, and leaving
without losing the local canvas. No production service or data is used.

Run from the repository root with Node 24 or newer:

    npm ci
    npm ci --prefix server/paint93
    npm run setup:bundler
    npx playwright install chromium
    node test/paint93-browser.mjs

The existing replica and server unit tests cover acknowledgement ordering, lost
acknowledgements, resize authorization, and duplicate operations. The browser
test does not yet simulate an acknowledgement lost after a committed operation,
a process crash, or an actual Windows 93 desktop invitation launch.

The formatting workflow applies a layout-only patch in a separate commit after
the complete lint suite passes. Its write job only targets the development
branch, uses a normal fast-forward push (never force), and dispatches CI on
the resulting commit. No release or default-branch merge occurs.
