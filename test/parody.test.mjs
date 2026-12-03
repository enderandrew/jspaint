import test from "node:test";
import assert from "node:assert/strict";
import { sort_cluster_pixels, cluster_key } from "../src/defragment-sort.js";
import { parody_task, claim_parody_ink, release_parody_ink } from "../src/parody-lifecycle.js";
import { list_ai_sources } from "../scripts/generate-ai-manifest.mjs";

test("catalog sorts numbers, supports gaps, and preserves extension preference", () => {
	assert.deepEqual(list_ai_sources(["ai-12.webp", "ai-2.png", "ai-2.jpg", "ai-1.jpeg", "ai-0.jpg", "clippy.jpg", "ai-5.png"]), ["images/ai-1.jpeg", "images/ai-2.jpg", "images/ai-5.png", "images/ai-12.webp"]);
});
test("bucket sorting preserves the old exact ordering and all RGBA values", () => {
	const bytes = new Uint8ClampedArray(4096 * 4);
	let seed = 123;
	for (let i = 0; i < bytes.length; i++) { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; bytes[i] = seed >>> 24; }
	bytes.set([255, 255, 255, 255, 0, 0, 0, 0, 255, 0, 0, 255], 0);
	const pixels = new Uint32Array(bytes.buffer);
	const legacy = Array.from(pixels, (pixel, i) => cluster_key(...bytes.subarray(i * 4, i * 4 + 4)) * 4294967296 + pixel).sort((a, b) => a - b).map((v) => v % 4294967296);
	sort_cluster_pixels(bytes);
	assert.deepEqual(Array.from(pixels), legacy);
});
test("cancellation removes scheduled callbacks and is idempotent", async () => {
	const task = parody_task(); let ran = false;
	task.later(() => { ran = true; }, 5); task.cancel(); task.cancel();
	await new Promise((resolve) => setTimeout(resolve, 15));
	assert.equal(ran, false); assert.equal(task.signal.aborted, true);
});
test("parody ink ownership is exclusive", () => {
	const stops = [];
	claim_parody_ink("ai", () => stops.push("ai"));
	claim_parody_ink("blue", () => stops.push("blue"));
	release_parody_ink("ai");
	claim_parody_ink("ai", () => stops.push("ai"));
	release_parody_ink("ai");
	assert.deepEqual(stops, ["ai", "blue"]);
});
