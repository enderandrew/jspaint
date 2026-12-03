import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PaintStore } from "../store.mjs";
const bytes = (n, value) => Buffer.alloc(n, value).toString("base64");
const tile = (key, n, v) => ({ key, rgba: bytes(n, v) });
const edit = (store, id, msg) => store.edit(id, msg, Buffer.from(JSON.stringify(msg)));
test("persistent room revisions, disjoint edits, conflict tombstones and idempotent retry", () => {
	const dir = mkdtempSync(join(tmpdir(), "paint93-"));
	const file = join(dir, "test.sqlite");
	let store = new PaintStore(file);
	try {
		const owner = store.create(128, 64), guest = store.join(owner.invite);
		assert.equal(owner.member.role, "owner"); assert.equal(guest.member.role, "editor");
		assert.equal(store.db.prepare("SELECT invite_hash FROM rooms").get().invite_hash.includes(owner.invite), false);
		const a = { type: "patch", seq: 1, epoch: 0, base: 0, tiles: [tile("0_0", 16384, 255)] };
		const b = { type: "patch", seq: 1, epoch: 0, base: 0, tiles: [tile("1_0", 16384, 42)] };
		assert.equal(edit(store, owner.member.id, a).revision, 1);
		assert.equal(edit(store, guest.member.id, b).revision, 2);
		assert.equal(edit(store, guest.member.id, b).duplicate, true);
		assert.throws(() => edit(store, guest.member.id, { ...b, tiles: [tile("0_0", 16384, 7)] }), /sequence_reused/);
		assert.throws(() => edit(store, guest.member.id, { ...b, seq: 2, tiles: [tile("0_0", 16384, 7)] }), /tile_conflict/);
		assert.equal(store.room(owner.room.id).revision, 2);
		assert.equal(store.member(guest.member.id).last_seq, 1);
		// Even clearing a tile must retain its revision.
		assert.equal(edit(store, owner.member.id, { ...a, seq: 2, base: 2, tiles: [tile("0_0", 16384, 0)] }).revision, 3);
		assert.throws(() => edit(store, guest.member.id, { ...b, seq: 2, base: 2, tiles: [tile("0_0", 16384, 1)] }), /tile_conflict/);
		const replace = { type: "replace", seq: 3, epoch: 0, base: 3, width: 65, height: 65, tiles: [tile("1_1", 4, 11)] };
		assert.throws(() => edit(store, guest.member.id, { ...replace, seq: 2 }), /owner_required/);
		assert.equal(edit(store, owner.member.id, replace).epoch, 1);
		store.close(); store = new PaintStore(file);
		const resumed = store.resume(owner.resume);
		assert.equal(resumed.member.last_seq, 3);
		assert.equal(resumed.room.revision, 4);
		assert.equal(resumed.room.epoch, 1);
		assert.deepEqual([...store.tiles(resumed.room.id)], [{ key: "1_1", rgba: bytes(4, 11), revision: 4 }]);
		assert.equal(edit(store, owner.member.id, replace).duplicate, true);
		assert.throws(() => edit(store, guest.member.id, { ...b, seq: 2 }), /resync_required/);
		assert.throws(() => store.resume("r_" + "f".repeat(64)), /room_not_found/);
	} finally { store.close(); rmSync(dir, { recursive: true, force: true }); }
});
test("transaction rollback and room expiry", () => {
	let now = 0;
	const store = new PaintStore(":memory:", { maxRooms: 1, ttlMs: 100, now: () => now });
	try {
		const owner = store.create(64, 64);
		assert.throws(() => store.create(64, 64), /room_limit/);
		// Force an error after the tiles were written, before the member ACK record.
		store.db.exec("CREATE TRIGGER reject_member BEFORE UPDATE ON members BEGIN SELECT RAISE(ABORT,'forced rollback'); END;");
		const msg = { type: "patch", seq: 1, epoch: 0, base: 0, tiles: [tile("0_0", 16384, 10)] };
		assert.throws(() => edit(store, owner.member.id, msg), /forced rollback/);
		assert.equal(store.room(owner.room.id).revision, 0);
		assert.equal([...store.tiles(owner.room.id)].length, 0);
		assert.equal(store.member(owner.member.id).last_seq, 0);
		store.db.exec("DROP TRIGGER reject_member;");
		assert.equal(edit(store, owner.member.id, msg).revision, 1);
		now = 101;
		assert.equal(store.expire(new Set([owner.room.id])), 0);
		assert.equal(store.expire(), 1);
		assert.throws(() => store.resume(owner.resume), /room_not_found/);
		assert.equal(store.create(1, 1).room.width, 1);
	} finally { store.close(); }
});
