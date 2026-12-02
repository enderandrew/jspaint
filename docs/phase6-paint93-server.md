# Phase 6 — Self-hosted collaboration

See [server/paint93/README.md](../server/paint93/README.md) for the protocol, tests, limits and deployment. Phase 5's Windows 93 invite format is retained. This is the backend only; the client remains Phase 7. No production configuration has been modified.

Validation: five protocol/SQLite tests passed locally with hash-verified sources on Node 22.16. The actual WebSocket integration suite and Node 24 CI remain unrun because the ws dependency is unavailable and package downloads fail.

Phase 7 adds the client; see [Phase 7](phase7-paint93-client.md).
