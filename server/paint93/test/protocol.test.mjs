import test from "node:test";
import assert from "node:assert/strict";
import { decode_tiles, validate_hello, validate_edit, valid_resume, parse_message } from "../protocol.mjs";
import { tile_dimensions, valid_dimensions, MAX_SIDE } from "../../../src/paint93-protocol.js";
const encode = (n, value = 0) => Buffer.alloc(n, value).toString("base64");
test("dimensions and canonical edge tile keys", () => {
	assert.equal(valid_dimensions(MAX_SIDE, MAX_SIDE), true);
	for (const bad of [0, -1, 1.5, MAX_SIDE + 1, Infinity, "64"]) assert.equal(valid_dimensions(bad, 64), false);
	assert.deepEqual(tile_dimensions("1_1", 65, 65), { key: "1_1", x: 64, y: 64, width: 1, height: 1 });
	for (const key of ["01_1", "1_01", "1_1\n", "-1_1", "2_1", "__proto__", null])assert.equal(tile_dimensions(key, 65, 65), null);
});
test("exact RGBA size, base64 syntax, duplicate keys", () => {
	const tile = { key: "1_1", rgba: encode(4, 127) };
	assert.deepEqual([...decode_tiles([tile], 65, 65, 1)[0].pixels], [127, 127, 127, 127]);
	for (const list of [[{ ...tile, rgba: "AAAAAAA!" }], [{ ...tile, rgba: encode(8) }], [tile, tile], [{ ...tile, key: "1_2" }], null])assert.throws(() => decode_tiles(list, 65, 65, 2));
	assert.throws(() => decode_tiles([tile], 65, 65, 0));
});
test("hello and edit validation", () => {
	assert.doesNotThrow(() => validate_hello({ type: "hello", version: 1, action: "join", invite: "p_" + "a".repeat(32) }));
	assert.throws(() => validate_hello({ type: "hello", version: 1, action: "join", invite: "p_" + "a".repeat(32) + "\n" }));
	assert.equal(valid_resume("r_" + "0".repeat(64)), true);
	assert.equal(valid_resume("r_" + "0".repeat(64) + "\n"), false);
	assert.throws(() => parse_message(Buffer.from("{")));
	const room = { width: 65, height: 65, revision: 2, epoch: 1 };
	const patch = { type: "patch", seq: 1, base: 0, epoch: 1, tiles: [{ key: "1_1", rgba: encode(4) }] };
	assert.equal(validate_edit(patch, room, "editor").replace, false);
	assert.throws(() => validate_edit({ ...patch, epoch: 0 }, room, "editor"), /resync_required/);
	assert.throws(() => validate_edit({ ...patch, base: 3 }, room, "editor"), /resync_required/);
	const replace = { type: "replace", seq: 1, base: 2, epoch: 1, width: 1, height: 1, tiles: [] };
	assert.throws(() => validate_edit(replace, room, "editor"), /owner_required/);
	assert.equal(validate_edit(replace, room, "owner").replace, true);
	assert.throws(() => validate_edit({ ...replace, base: 1 }, room, "owner"), /resync_required/);
});
