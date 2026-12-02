# Phase 1b: coherent document backups

LocalSession captures the bitmap and immutable layer state at request time. Per-session queues order writes, reads and deletes. IndexedDB persists both keys in one transaction and checks the stored fingerprint so unchanged bitmaps are not written again. Existing image# and layers# entries remain readable. When opening IndexedDB fails, the fallback writes one JSON record under image#, including the image data URI and layer data. A failed IndexedDB write does not fall back to divergent storage. Manage Storage recognizes the new fallback and deletes paired records in order.

Transparent documents are treated as legitimate blank canvases; the recovery warning remains for unexpected blank opaque documents.

Run `node --test test/backup-queue.test.mjs`, `npm test`, and the existing backup-writes and autosave tests. The new atomic-backup browser test covers reverse encoding order, transaction abort and deletion.

Limitations: queues are per frame, not cross-tab; pending writes are not crash-proof until committed. IndexedDB and localStorage are separate stores. Full browser tests have not been executed in the connector environment. File-open cancellation and production bundling are separate follow-ups.

## Windows 93 integration
Use desktop.js's existing ?chess= routing pattern for a separate ?paint= token, app.config.join from App.js, and the jspaint-w93.js bridge. The uploaded archive confirmed the exec parser and app manifest already support the necessary argument plumbing. Use a distinct /paint93/ endpoint and a validated, cryptographic room token; do not reuse the chess room protocol or mutate the production desktop yet. The uploaded ZIP did not include the server implementation or Apache configuration.
