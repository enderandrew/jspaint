import test from "node:test";
import assert from "node:assert/strict";
import { WebSocket } from "ws";
import { PaintStore } from "../store.mjs";
import { createPaintServer } from "../server.mjs";
const origin = "https://paint.example";
const hello = (action, fields) => ({ type: "hello", version: 1, action, ...fields });
async function connect(url, originValue = origin) {
	const ws = new WebSocket(url, { origin: originValue });
	const queue = [], waiters = [];
	ws.on("message", (raw) => {
		const msg = JSON.parse(raw.toString());
		const index = waiters.findIndex((waiter) => waiter.predicate(msg));
		if (index < 0)queue.push(msg);
		else { const waiter = waiters.splice(index, 1)[0]; clearTimeout(waiter.timer); waiter.resolve(msg); }
	});
	await new Promise((resolve, reject) => { ws.once("open", resolve); ws.once("error", reject); });
	ws.on("error", () => {});
	return { ws,
		send: (msg) => ws.send(JSON.stringify(msg)),
		next(type, predicate = () => true) {
			const match = (msg) => msg.type === type && predicate(msg);
			const index = queue.findIndex(match);
			if (index >= 0) return Promise.resolve(queue.splice(index, 1)[0]);
			return new Promise((resolve, reject) => {
				const waiter = { predicate: match,
					resolve,
					timer: setTimeout(() => {
						const i = waiters.indexOf(waiter); if (i >= 0)waiters.splice(i, 1);
						reject(new Error("Timeout waiting for " + type));
					}, 3000) }; waiters.push(waiter);
			});
		} };
}
test("real WebSocket clients: join, acknowledge, conflict, resume and origin checks", { timeout: 15000 }, async () => {
	const store = new PaintStore(":memory:");
	const app = createPaintServer({ store, origins: new Set([origin]), port: 0 });
	const { port } = await app.start(), url = "ws://127.0.0.1:" + port + "/paint93/";
	const clients = [];
	try {
		await assert.rejects(connect(url, "https://untrusted.example"), /403/);
		const bad = await connect(url); clients.push(bad);
		bad.send(hello("join", { invite: "p_" + "0".repeat(32) }));
		assert.equal((await bad.next("error")).code, "room_not_found");
		const a = await connect(url); clients.push(a); a.send(hello("create", { width: 65, height: 65 }));
		const welcome = await a.next("welcome"); assert.equal(welcome.role, "owner");
		await a.next("snapshot_end");
		const b = await connect(url); clients.push(b); b.send(hello("join", { invite: welcome.invite }));
		const guest = await b.next("welcome"); assert.equal(guest.role, "editor"); await b.next("snapshot_end");
		const patch = { type: "patch", seq: 1, base: 0, epoch: 0, tiles: [{ key: "1_1", rgba: Buffer.from([1, 2, 3, 255]).toString("base64") }] };
		a.send(patch); assert.equal((await a.next("ack")).revision, 1);
		const received = await b.next("patch"); assert.deepEqual(received.tiles[0].rgba, patch.tiles[0].rgba);
		b.send(patch); assert.equal((await b.next("error")).code, "tile_conflict");
		b.send({ type: "presence", cursor: { x: 1, y: 2 } });
		assert.deepEqual((await a.next("presence")).cursor, { x: 1, y: 2 });
		const c = await connect(url); clients.push(c); c.send(hello("resume", { resume: welcome.resume }));
		assert.equal((await c.next("welcome")).last_seq, 1);
		const snapshot = await c.next("snapshot_tiles"); assert.equal(snapshot.tiles[0].rgba, patch.tiles[0].rgba);
		await c.next("snapshot_end"); c.send(patch);
		assert.equal((await c.next("ack")).duplicate, true);
		c.send({ type: "replace", seq: 2, base: 1, epoch: 0, width: 1, height: 1, tiles: [] });
		assert.equal((await c.next("ack")).epoch, 1);
		assert.equal((await b.next("snapshot_begin", (msg) => msg.epoch === 1)).width, 1);
	} finally {
		for (const client of clients)client.ws.terminate();
		await app.close();
	}
});
