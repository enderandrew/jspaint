# Phase 3 — Canvas, undo and memory optimization

- Raw bitmap LRU soft target 64 MiB, hard target 128 MiB, alongside existing 4/12 image count limits. The currently active and currently requested image are protected; exceptionally large images can exceed the targets. This is not a total process memory limit.
- Reset releases old history cache references on New/Open. Small images no longer disappear from the LRU without being packed. No undo branches are intentionally deleted.
- Remote history patches drop completely superseded entries and compact very long queues into independent compressed keyframes. Shared patch buffers are counted once in diagnostics.
- One shared exact pixel-dirty rectangle helper for undo and site live sync; tile sync still falls back to exact full-image comparisons when sending. No assumed tool bounding boxes or speculative skipped writes.
- Local autosave and Firebase/REST sends share the recovery/fingerprint/diff readback rather than reading the entire canvas twice. The storage fingerprint now has two 32-bit lanes; older stored hashes are refreshed on the next backup.
- Small scratch canvas pool (four retained canvases, each at most 256x256 pixels); native tile data-URL encoding reuses it, site live PNG encoding leases a canvas until its callback finishes.
- Incoming tiles decode with concurrency eight. Partial patches compare and apply individual tile pixel buffers, preserving transparency and avoiding the full-canvas scratch image and full-canvas comparison. Undo still captures the committed canvas normally. Local resize during a partial decode is rejected rather than writing incompatible coordinates.
- New bounded asynchronous PNG Blob encoding API for the future native WebSocket protocol; existing Firebase/REST still send data URLs synchronously to preserve ordering and wire compatibility.

## Tests

Run npm run test:performance and npm test. The browser suite includes performance-memory, multi-user, autosave and backup-writes. Metrics are exposed by history_storage_stats and scratch_canvas_stats.

## Deliberate limitations

No full browser benchmark or build was run in the connector environment. The history budgets apply to raw cached bitmap data only: compressed history, selection snapshots, retained pending PNGs and temporary allocations are separate. Compression is still synchronous (usually idle); worker offload, comprehensive tool-level dirty tracking, global history pruning and ACK-aware asynchronous WebSocket sending remain follow-up work. The existing Undo tree is preserved rather than silently truncating it.

## Verification performed during implementation

The committed source parsed successfully in the connector's JavaScript runtime. Direct checks of the pure helpers passed (dirty rectangle including alpha/unaligned data, edge tiles, bounded concurrency, rectangle union/containment). History reconstruction, small-image eviction, repeated remote patches and cache reset passed with a mock identity codec. These are not substitutes for the real browser/pako regression suite; run the added Playwright coverage and CI before deploying.
