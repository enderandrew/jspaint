import test from "node:test";
import assert from "node:assert/strict";
import { pixel_dirty_rect, union_rect, rect_contains, map_bounded } from "../src/dirty-regions.js";
import { changed_tiles, copy_tile_pixels, pixels_fingerprint, tiles_of } from "../src/tile-sync.js";

function image(width, height) { return { width, height, data: new Uint8ClampedArray(width * height * 4) }; }
test("exact dirty rectangle includes alpha, edges, no-change and unaligned views", () => {
	const a = image(129, 65), b = image(129, 65);
	assert.equal(pixel_dirty_rect(a.data, b.data, 129, 65), null);
	b.data[(2 * 129 + 128) * 4 + 3] = 255;
	b.data[(64 * 129 + 1) * 4] = 123;
	assert.deepEqual(pixel_dirty_rect(a.data, b.data, 129, 65), { x: 1, y: 2, width: 128, height: 63 });
	assert.deepEqual(changed_tiles(a, b).map((tile) => tile.key), ["2_0", "0_1"]);
	const unaligned = new Uint8ClampedArray(new ArrayBuffer(9), 1, 8);
	const next = unaligned.slice(); next[7] = 1;
	assert.deepEqual(pixel_dirty_rect(unaligned, next, 2, 1), { x: 1, y: 0, width: 1, height: 1 });
	assert.notEqual(pixels_fingerprint(a), pixels_fingerprint(b));
});
test("partial tiles update only their own coordinates including edge tiles", () => {
	const canvas = image(65, 65);
	canvas.data.fill(255);
	const tile = tiles_of(65, 65).at(-1);
	assert.deepEqual(tile, { key: "1_1", x: 64, y: 64, width: 1, height: 1 });
	copy_tile_pixels(canvas, tile, image(1, 1));
	assert.deepEqual([...canvas.data.slice(-4)], [0, 0, 0, 0]);
	assert.equal(canvas.data.at(-5), 255);
	assert.equal(rect_contains({ x: 0, y: 0, width: 5, height: 5 }, { x: 2, y: 1, width: 3, height: 4 }), true);
	assert.deepEqual(union_rect({ x: 1, y: 1, width: 2, height: 3 }, { x: 3, y: 0, width: 2, height: 1 }), { x: 1, y: 0, width: 4, height: 4 });
});
test("bounded operations preserve order and do not exceed concurrency", async () => {
	let active = 0, peak = 0;
	const values = await map_bounded([5, 4, 3, 2, 1, 0], 2, async (value) => {
		active++; peak = Math.max(peak, active);
		await new Promise((resolve) => setTimeout(resolve, value));
		active--; return value * 2;
	});
	assert.deepEqual(values, [10, 8, 6, 4, 2, 0]); assert.equal(peak, 2);
	await assert.rejects(map_bounded([0], 0, () => 0), RangeError);
	await assert.rejects(map_bounded([0, 1, 2], 1, (value) => { if (value === 1) throw Error("test"); return value; }), /test/);
	let finished = false;
	await assert.rejects(map_bounded([0, 1, 2], 2, async (value) => {
		if (value === 0) throw Error("first");
		await new Promise((resolve) => setTimeout(resolve, 5)); finished = true;
	}), /first/);
	assert.equal(finished, true, "wait for in-flight work before rejecting");
});
