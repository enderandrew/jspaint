import test from "node:test";
import assert from "node:assert/strict";
import { blank_frame, capture_frame, frame_pixels, copy_frame, merge_frames, plan_edit, expected_after, same_pixels, encode_rgba, apply_wire_tiles } from "../../../src/paint93-replica.js";
import { Paint93Client } from "../../../src/paint93-client.js";

const color = (value, size = 64 * 64 * 4) => encode_rgba(new Uint8ClampedArray(size).fill(value));
const frame = (a, b) => {
	const result = blank_frame(128, 64);
	if (a)result.tiles.set("0_0", color(a));
	if (b)result.tiles.set("1_0", color(b));
	return result;
};

test("RGBA edge tiles round-trip and explicit clear is transmitted", () => {
	const data = new Uint8ClampedArray(65 * 65 * 4);
	data.set([1, 2, 3, 4], data.length - 4);
	const captured = capture_frame({ width: 65, height: 65, data });
	assert.deepEqual([...captured.tiles.keys()], ["1_1"]);
	assert.deepEqual(frame_pixels(captured), data);
	const edit = plan_edit(captured, blank_frame(65, 65), 1, "editor");
	assert.deepEqual(edit.tiles, [{ key: "1_1", rgba: "AAAAAA==" }]);
	assert.equal(expected_after(captured, edit, 1, 0).tiles.size, 0);
});
test("three-way merges disjoint tiles, rejects overlap or stale resized canvas", () => {
	const base = frame(1, 2), local = frame(3, 2), remote = frame(1, 4);
	remote.revision = 1;
	const merged = merge_frames(base, local, remote);
	assert.ok(same_pixels(merged, frame(3, 4)));
	assert.equal(merge_frames(base, local, frame(5, 2)), null);
	assert.equal(merge_frames(base, local, blank_frame(64, 64, 1, 1)), null);
	assert.throws(() => plan_edit(base, blank_frame(64, 64), 1, "editor"), /owner/);
	assert.equal(plan_edit(base, blank_frame(64, 64), 1, "owner").type, "replace");
	assert.ok(same_pixels(merge_frames(base, base, remote), remote));
});
test("patch chunking and rejection of duplicate snapshot tile keys", () => {
	const base = blank_frame(1024, 1024), local = copy_frame(base);
	for (let i = 0; i < 80; i++)local.tiles.set((i % 16) + "_" + Math.floor(i / 16), color(123));
	assert.equal(plan_edit(base, local, 1, "editor").tiles.length, 64);
	const tile = { key: "0_0", rgba: color(1) };
	assert.throws(() => apply_wire_tiles(base, [tile, tile]), /duplicate/);
});
function fixture(local, action = "join") {
	const outbound = [], statuses = [];
	let picture = local, ready = 0;
	const adapter = { capture: () => copy_frame(picture),
		render: (next) => { picture = copy_frame(next); },
		busy: () => false,
		status: (state, detail) => statuses.push([state, detail]),
		presence: () => {},
		ready: () => { ready++; } };
	const client = new Paint93Client(adapter, { endpoint: "ws://localhost/paint93/", hello: { action }, retry: false });
	client.socket = { readyState: 1, send: (raw) => outbound.push(JSON.parse(raw)), close() {} };
	client.connected = true;
	return { client, outbound, statuses, get picture() { return picture; }, set picture(next) { picture = next; }, get ready() { return ready; } };
}
function snapshot(client, remote, lastSeq = 0, role = "editor") {
	client.receive({ type: "welcome", version: 1, member: "m_test", role, last_seq: lastSeq, last_revision: remote.revision, last_epoch: remote.epoch, resume: "r_test" });
	client.receive({ type: "snapshot_begin", width: remote.width, height: remote.height, revision: remote.revision, epoch: remote.epoch });
	client.receive({ type: "snapshot_tiles", tiles: [...remote.tiles].map(([key, rgba]) => ({ key, rgba })) });
	client.receive({ type: "snapshot_end", revision: remote.revision, epoch: remote.epoch });
}
test("ACK does not advance replica before echo; strokes after sending survive", () => {
	const f = fixture(frame(1, 2));
	try {
		snapshot(f.client, frame(1, 2)); f.client.pump();
		f.picture = frame(3, 2); f.client.markDirty(); f.client.pump();
		const patch = f.outbound.find((message) => message.type === "patch");
		assert.equal(patch.seq, 1);
		f.picture = frame(5, 2);
		f.client.receive({ type: "ack", seq: 1, revision: 1, epoch: 0 });
		assert.equal(f.client.base.revision, 0);
		f.client.receive({ type: "patch", member: "m_test", seq: 1, revision: 1, epoch: 0, tiles: patch.tiles });
		assert.ok(same_pixels(f.picture, frame(5, 2)));
		f.client.pump();
		assert.equal(f.outbound.filter((message) => message.type === "patch").at(-1).seq, 2);
	} finally { f.client.stop(); }
});
test("reconnect resolves lost acknowledgement and merges disjoint remote edit", () => {
	const f = fixture(frame(1, 2));
	try {
		snapshot(f.client, frame(1, 2)); f.picture = frame(3, 2); f.client.markDirty(); f.client.pump();
		f.picture = frame(5, 2); f.client.ready = false;
		const remote = frame(3, 4); remote.revision = 2;
		f.client.receive({ type: "welcome", version: 1, member: "m_test", role: "editor", last_seq: 1, last_revision: 1, last_epoch: 0 });
		f.client.receive({ type: "snapshot_begin", width: 128, height: 64, revision: 2, epoch: 0 });
		f.client.receive({ type: "snapshot_tiles", tiles: [...remote.tiles].map(([key, rgba]) => ({ key, rgba })) });
		f.client.receive({ type: "snapshot_end", revision: 2, epoch: 0 });
		assert.ok(same_pixels(f.picture, frame(5, 4)));
		assert.equal(f.client.lastSeq, 1);
		f.client.pump();
		assert.equal(f.outbound.filter((message) => message.type === "patch").at(-1).seq, 2);
	} finally { f.client.stop(); }
});
test("conflict preserves local bitmap and pauses transport; initial create waits for replace snapshot", () => {
	const f = fixture(frame(1, 2));
	try {
		snapshot(f.client, frame(1, 2)); f.picture = frame(3, 2);
		f.client.queue.push(JSON.stringify({ type: "patch", member: "m_other", seq: 1, revision: 1, epoch: 0, tiles: [{ key: "0_0", rgba: color(9) }] }));
		f.client.pump();
		assert.equal(f.client.paused, true);
		assert.ok(same_pixels(f.picture, frame(3, 2)));
		assert.equal(f.client.base.revision, 0);
	} finally { f.client.stop(); }
	const owner = fixture(frame(1, 2), "create");
	try {
		snapshot(owner.client, blank_frame(128, 64), 0, "owner"); owner.client.pump();
		assert.equal(owner.ready, 0);
		assert.equal(owner.outbound.find((msg) => msg.type === "replace").seq, 1);
		owner.client.receive({ type: "ack", seq: 1, revision: 1, epoch: 1 });
		owner.client.receive({ type: "snapshot_begin", width: 128, height: 64, revision: 1, epoch: 1 });
		owner.client.receive({ type: "snapshot_tiles", tiles: [...owner.picture.tiles].map(([key, rgba]) => ({ key, rgba })) });
		owner.client.receive({ type: "snapshot_end", revision: 1, epoch: 1 });
		assert.equal(owner.ready, 1);
		assert.equal(owner.client.initializing, false);
		assert.ok(same_pixels(owner.picture, frame(1, 2)));
	} finally { owner.client.stop(); }
});

test("a partial snapshot blocks outgoing edits and stale cursor errors are nonfatal", () => {
	const f = fixture(frame(1, 2));
	try {
		snapshot(f.client, frame(1, 2));
		f.picture = frame(3, 2); f.client.markDirty();
		f.client.receive({ type: "snapshot_begin", width: 128, height: 64, revision: 1, epoch: 1 });
		f.client.pump();
		assert.equal(f.outbound.some((message) => message.type === "patch"), false);
		f.client.receive({ type: "error", code: "invalid_cursor" });
		assert.equal(f.client.paused, false);
	} finally { f.client.stop(); }
});
