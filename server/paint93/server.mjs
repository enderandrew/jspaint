import http from "node:http";
import { resolve } from "node:path";
import { mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { WebSocketServer, WebSocket } from "ws";
import { PaintStore } from "./store.mjs";
import { ProtocolError, require_condition, parse_message, validate_hello } from "./protocol.mjs";
import { PROTOCOL_VERSION, MAX_MESSAGE_BYTES, MAX_CONNECTED_MEMBERS, SNAPSHOT_BATCH } from "../../src/paint93-protocol.js";

const PATH = "/paint93/";
const MAX_CONNECTIONS = 32;
const MAX_SEND_BUFFER = 32 * 1024 * 1024;
const MAX_BYTES_BURST = MAX_MESSAGE_BYTES;
const MAX_BYTES_PER_SECOND = 2 * 1024 * 1024;
const MAX_MESSAGES_BURST = 60;
const MAX_MESSAGES_PER_SECOND = 20;
const HEARTBEAT_MS = 30000;
const HELLO_MS = 10000;

export function createPaintServer({ store, origins, host = "127.0.0.1", port = 8932, logger = console } = {}) {
	if (!store || !(origins instanceof Set) || !origins.size) throw new Error("Store and explicit allowed origins are required");
	const peers = new Map(); // member id -> connection
	const rooms = new Map(); // room id -> Set<connection>
	let closing = false;
	// Global room-creation budget bounds anonymous reconnect-based creation abuse.
	let createBudget = 8, createAt = Date.now();
	const server = http.createServer((req, res) => {
		if (req.method === "GET" && req.url === PATH + "health") {
			res.writeHead(200, { "Content-Type": "application/json", "Cache-Control": "no-store" });
			res.end(JSON.stringify({ ok: true, protocol: PROTOCOL_VERSION }));
		} else { res.writeHead(404); res.end(); }
	});
	const wss = new WebSocketServer({ noServer: true, maxPayload: MAX_MESSAGE_BYTES, perMessageDeflate: false });
	const send = (socket, message) => {
		if (socket.readyState !== WebSocket.OPEN) return;
		const data = typeof message === "string" ? message : JSON.stringify(message);
		if (socket.bufferedAmount + Buffer.byteLength(data) > MAX_SEND_BUFFER) { socket.terminate(); return; }
		socket.send(data, (error) => { if (error)socket.terminate(); });
	};
	const room_peers = (id) => rooms.get(id) || new Set();
	const broadcast = (id, message) => {
		const data = JSON.stringify(message);
		for (const peer of room_peers(id)) send(peer.socket, data);
	};
	const metadata = (room) => ({ width: room.width, height: room.height, revision: room.revision, epoch: room.epoch });
	function snapshot(room, sockets) {
		const emit = (message) => {
			const data = JSON.stringify(message);
			for (const socket of sockets) send(socket, data);
		};
		emit({ type: "snapshot_begin", ...metadata(room) });
		let batch = [];
		for (const tile of store.tiles(room.id)) {
			batch.push(tile);
			if (batch.length === SNAPSHOT_BATCH) { emit({ type: "snapshot_tiles", tiles: batch }); batch = []; }
		}
		if (batch.length)emit({ type: "snapshot_tiles", tiles: batch });
		emit({ type: "snapshot_end", revision: room.revision, epoch: room.epoch });
	}
	function roster(id) {
		broadcast(id, { type: "presence_list", members: [...room_peers(id)].map((p) => ({ id: p.member.id, role: p.member.role, cursor: p.cursor })) });
	}
	function detach(peer) {
		if (!peer.member) return;
		const id = peer.member.room_id;
		if (peers.get(peer.member.id) === peer)peers.delete(peer.member.id);
		const set = rooms.get(id);
		set?.delete(peer);
		if (!set?.size)rooms.delete(id);
		peer.member = null;
		roster(id);
	}
	function attach(peer, result) {
		const member = result.member, id = member.room_id;
		const previous = peers.get(member.id);
		const existing = room_peers(id);
		require_condition(existing.size - (previous ? 1 : 0) < MAX_CONNECTED_MEMBERS, "room_busy");
		if (previous) { detach(previous); previous.socket.close(4001, "Reconnected elsewhere"); }
		peer.member = member;
		peers.set(member.id, peer);
		if (!rooms.has(id))rooms.set(id, new Set());
		rooms.get(id).add(peer);
		clearTimeout(peer.helloTimer);
		send(peer.socket, { type: "welcome",
			version: PROTOCOL_VERSION,
			member: member.id,
			role: member.role,
			last_seq: member.last_seq,
			last_revision: member.last_revision,
			last_epoch: member.last_epoch,
			...(result.resume ? { resume: result.resume } : {}),
			...(result.invite ? { invite: result.invite } : {}) });
		snapshot(result.room, [peer.socket]);
		roster(id);
	}
	function handle(peer, msg, raw) {
		if (!peer.member) {
			validate_hello(msg);
			store.expire(new Set(rooms.keys()));
			let result;
			if (msg.action === "create") {
				const now = Date.now();
				createBudget = Math.min(8, createBudget + Math.max(0, now - createAt) / 60000); createAt = now;
				require_condition(createBudget >= 1, "create_rate_limited");
				result = store.create(msg.width, msg.height); createBudget--;
			} else if (msg.action === "join")result = store.join(msg.invite, (id) => room_peers(id).size < MAX_CONNECTED_MEMBERS);
			else result = store.resume(msg.resume);
			attach(peer, result);
			return;
		}
		const id = peer.member.room_id;
		if (msg.type === "patch" || msg.type === "replace") {
			const result = store.edit(peer.member.id, msg, raw);
			// SQLite COMMIT completed before any ACK or broadcast.
			send(peer.socket, { type: "ack", seq: result.seq, revision: result.revision, epoch: result.epoch, duplicate: result.duplicate });
			if (result.duplicate) return;
			if (result.replace) {
				for (const member of room_peers(id))member.cursor = null;
				snapshot(result.room, [...room_peers(id)].map((p) => p.socket));
				roster(id);
			} else broadcast(id, { type: "patch",
				member: peer.member.id,
				seq: result.seq,
				revision: result.revision,
				epoch: result.epoch,
				tiles: result.tiles.map((tile) => ({ key: tile.key, rgba: tile.pixels.toString("base64"), revision: result.revision })) });
		} else if (msg.type === "resync") {
			require_condition(Date.now() - peer.lastResync >= 2000, "rate_limited");
			peer.lastResync = Date.now();
			snapshot(store.room(id), [peer.socket]);
		} else if (msg.type === "presence") {
			const room = store.room(id);
			const cursor = msg.cursor;
			require_condition(cursor === null || (cursor && Number.isInteger(cursor.x) && Number.isInteger(cursor.y) && cursor.x >= 0 && cursor.y >= 0 && cursor.x < room.width && cursor.y < room.height), "invalid_cursor");
			peer.cursor = cursor === null ? null : { x: cursor.x, y: cursor.y };
			broadcast(id, { type: "presence", member: peer.member.id, cursor: peer.cursor });
		} else if (msg.type === "leave") {
			detach(peer); peer.socket.close(1000, "Left room");
		} else throw new ProtocolError("invalid_action");
	}
	server.on("upgrade", (req, socket, head) => {
		// Ignore X-Forwarded-For: origin checks are exact, not suffix matches.
		if (closing || req.url !== PATH || !origins.has(req.headers.origin) || wss.clients.size >= MAX_CONNECTIONS) {
			socket.end("HTTP/1.1 403 Forbidden\r\nConnection: close\r\nContent-Length: 0\r\n\r\n"); return;
		}
		wss.handleUpgrade(req, socket, head, (ws) => wss.emit("connection", ws));
	});
	wss.on("connection", (socket) => {
		const peer = { socket, member: null, cursor: null, alive: true, lastResync: 0, bytes: MAX_BYTES_BURST, messages: MAX_MESSAGES_BURST, at: Date.now() };
		peer.helloTimer = setTimeout(() => socket.close(1008, "Hello timeout"), HELLO_MS);
		socket.on("error", () => socket.terminate());
		socket.on("pong", () => { peer.alive = true; });
		socket.on("close", () => { clearTimeout(peer.helloTimer); detach(peer); });
		socket.on("message", (raw, binary) => {
			if (socket.readyState !== WebSocket.OPEN || closing) return;
			const now = Date.now(), elapsed = Math.max(0, (now - peer.at) / 1000); peer.at = now;
			peer.bytes = Math.min(MAX_BYTES_BURST, peer.bytes + elapsed * MAX_BYTES_PER_SECOND) - raw.length;
			peer.messages = Math.min(MAX_MESSAGES_BURST, peer.messages + elapsed * MAX_MESSAGES_PER_SECOND) - 1;
			if (binary || peer.bytes < 0 || peer.messages < 0) { socket.close(1008, "Unsupported or rate limited"); return; }
			let msg;
			try { msg = parse_message(raw); handle(peer, msg, raw); } catch (error) {
				if (!(error instanceof ProtocolError))logger.error("Paint storage/request failed", error?.code || error?.name || "error");
				const code = error instanceof ProtocolError ? error.code : "server_error";
				send(socket, { type: "error", code, ...(Number.isSafeInteger(msg?.seq) ? { seq: msg.seq } : {}) });
				if (!peer.member || code === "server_error")socket.close(1008, "Request rejected");
			}
		});
		socket.paintPeer = peer;
	});
	const heartbeat = setInterval(() => {
		for (const socket of wss.clients) {
			const peer = socket.paintPeer;
			if (!peer?.alive) { socket.terminate(); continue; }
			peer.alive = false; socket.ping();
		}
		// Refresh active rooms; a long-running room never expires.
		try { for (const id of rooms.keys())store.touch(id); store.expire(new Set(rooms.keys())); } catch (error) { logger.error("Paint cleanup failed", error?.code || error?.name); }
	}, HEARTBEAT_MS);
	return {
		server,
		start: () => new Promise((resolve, reject) => {
			server.once("error", reject); server.listen(port, host, () => { server.off("error", reject); resolve(server.address()); });
		}),
		async close() {
			if (closing) return;
			closing = true; clearInterval(heartbeat);
			for (const socket of wss.clients)socket.terminate();
			await Promise.all([new Promise((resolve) => wss.close(() => resolve())), new Promise((resolve) => server.close(() => resolve()))]);
			store.close();
		},
	};
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
	const origins = new Set((process.env.PAINT93_ORIGINS || "https://enderandrew.com").split(",").map((s) => s.trim()).filter(Boolean));
	const port = Number(process.env.PAINT93_PORT || 8932);
	if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("Invalid PAINT93_PORT");
	const data = resolve(process.env.PAINT93_DATA || "./data");
	mkdirSync(data, { recursive: true, mode: 0o700 });
	const maxRooms = Number(process.env.PAINT93_MAX_ROOMS || 64), ttlDays = Number(process.env.PAINT93_TTL_DAYS || 30);
	if (!Number.isInteger(maxRooms) || maxRooms < 1 || maxRooms > 64 || !Number.isInteger(ttlDays) || ttlDays < 1 || ttlDays > 365) throw new Error("Invalid room quota or TTL");
	const store = new PaintStore(resolve(data, "paint93.sqlite"), { maxRooms, ttlMs: ttlDays * 86400000 });
	const app = createPaintServer({ store, origins, port });
	try {
		await app.start();
		console.log("Paint93 listening on 127.0.0.1:" + port + PATH);
	} catch (error) {
		await app.close();
		throw error;
	}
	let stopping = false;
	const stop = async () => {
		if (stopping) return;
		stopping = true;
		try { await app.close(); } catch { process.exitCode = 1; }
	};
	process.once("SIGINT", stop); process.once("SIGTERM", stop);
}
