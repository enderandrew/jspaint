import test from "node:test";
import assert from "node:assert/strict";
import { create_backup_queue } from "../src/backup-queue.js";

test("same-session reads and writes are serialized; other sessions proceed", async () => {
	const queue = create_backup_queue();
	const events = [];
	let release;
	const gate = new Promise((resolve) => { release = resolve; });
	const first = queue.run("a", async () => { events.push("first"); await gate; events.push("commit"); });
	const second = queue.run("a", () => { events.push("read"); return 42; });
	await queue.run("b", () => events.push("independent"));
	assert.deepEqual(events, ["first", "independent"]);
	release();
	await first;
	assert.equal(await second, 42);
	assert.deepEqual(events, ["first", "independent", "commit", "read"]);
});
test("failed writes do not poison the queue", async () => {
	const queue = create_backup_queue();
	const bad = queue.run("a", () => { throw new Error("aborted"); });
	const next = queue.run("a", () => "next");
	await assert.rejects(bad, /aborted/);
	assert.equal(await next, "next");
});
