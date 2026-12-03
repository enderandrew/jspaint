import test from "node:test";
import assert from "node:assert/strict";
import { WebSocket } from "ws";
import { PaintStore } from "../store.mjs";
import { createPaintServer } from "../server.mjs";
import { Paint93Client } from "../../../src/paint93-client.js";
import { blank_frame, copy_frame, encode_rgba, same_pixels } from "../../../src/paint93-replica.js";

const origin = "https://paint.example";
const color = (n) => encode_rgba(new Uint8ClampedArray(64 * 64 * 4).fill(n));
function frame(a, b) {
	const f = blank_frame(128, 64);
	if (a)f.tiles.set("0_0", color(a));
	if (b)f.tiles.set("1_0", color(b));
	return f;
}
async function waitFor(fn, label, timeout = 5000) {
	const until = Date.now() + timeout;
	while (!fn()) {
		if (Date.now() > until) throw new Error("Timed out: " + label);
		await new Promise((resolve) => setTimeout(resolve, 20));
	}
}
function createClient(endpoint, hello, initial) {
	let picture = initial, state = "offline", readyCount = 0, blocked = false;
	const client = new Paint93Client({
		capture: () => copy_frame(picture),
		render: (f) => { picture = copy_frame(f); },
		busy: () => blocked,
		presence: () => {},
		status: (s) => { state = s; },
		ready: () => { readyCount++; },
	}, { endpoint, hello, socketFactory: (url) => new WebSocket(url, { origin }) });
	return { client,
		get picture() { return picture; },
		set picture(f) { picture = f; client.markDirty(); },
		get state() { return state; },
		get readyCount() { return readyCount; },
		set blocked(value) { blocked = value; } };
}

test("native clients host, join, merge, reconnect and preserve conflicting local work", { timeout: 30000 }, async () => {
	const store = new PaintStore(":memory:");
	const app = createPaintServer({ store, origins: new Set([origin]), port: 0 });
	const { port } = await app.start(), endpoint = "ws://127.0.0.1:" + port + "/paint93/";
	const clients = [];
	try {
		const a = createClient(endpoint, { action: "create", width: 128, height: 64 }, frame(1, 2));
		clients.push(a); a.client.start();
		await waitFor(() => a.readyCount === 1 && a.client.base?.revision === 1, "initial replace");
		const b = createClient(endpoint, { action: "join", invite: a.client.invite }, frame(0, 0));
		clients.push(b); b.client.start();
		await waitFor(() => b.readyCount === 1, "guest snapshot");
		assert.ok(same_pixels(b.picture, frame(1, 2)));
		a.picture = frame(3, 2); b.picture = frame(1, 4);
		await waitFor(() => a.client.base?.revision === 3 && b.client.base?.revision === 3 && !a.client.pending && !b.client.pending, "disjoint edits");
		assert.ok(same_pixels(a.picture, frame(3, 4)));
		assert.ok(same_pixels(b.picture, frame(3, 4)));
		b.client.socket.terminate();
		await waitFor(() => b.state === "reconnecting", "disconnect");
		a.picture = frame(5, 4);
		await waitFor(() => a.client.base?.revision === 4, "edit during guest disconnect");
		await waitFor(() => b.readyCount >= 2 && b.client.base?.revision === 4, "resume");
		assert.ok(same_pixels(b.picture, frame(5, 4)));
		a.picture = frame(7, 4); b.picture = frame(9, 4);
		await waitFor(() => a.client.paused || b.client.paused, "same-tile conflict");
		const losing = a.client.paused ? a : b;
		assert.ok(same_pixels(losing.picture, losing === a ? frame(7, 4) : frame(9, 4)));
		assert.equal(losing.state, "paused");
	} finally {
		for (const entry of clients)entry.client.stop();
		await app.close();
	}
});
