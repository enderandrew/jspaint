// Native transport, independent of the Paint DOM. The adapter supplies a
// committed local bitmap, a renderer, status/presence callbacks and busy state.
import { PROTOCOL_VERSION, MAX_MESSAGE_BYTES, valid_revision } from "./paint93-protocol.js";
import { blank_frame, copy_frame, apply_wire_tiles, merge_frames, same_pixels, plan_edit, expected_after } from "./paint93-replica.js";

export class Paint93Client {
	constructor(adapter, { endpoint, hello, socketFactory = (url) => new WebSocket(url), retry = true }) {
		this.adapter = adapter;
		this.endpoint = endpoint;
		this.hello = hello;
		this.socketFactory = socketFactory;
		this.retry = retry;
		this.resume = null;
		this.invite = hello.invite || null;
		this.member = null;
		this.role = null;
		this.base = null;
		this.pending = null;
		this.lastSeq = 0;
		this.welcome = null;
		this.stage = null;
		this.queue = [];
		this.queuedBytes = 0;
		this.closed = false;
		this.paused = false;
		this.connected = false;
		this.ready = false;
		this.dirty = true;
		this.retries = 0;
		this.discard = false;
		this.initial = adapter.capture();
		this.initializing = hello.action === "create";
		this.timer = null;
		this.retryTimer = null;
		this.deadline = null;
		this.cursor = null;
		this.lastCursor = null;
		this.lastPresenceAt = 0;
	}
	status(state, detail = "") { this.adapter.status(state, detail); }
	start() { this.connect(); }
	connect() {
		if (this.closed || this.paused) { return; }
		this.status("connecting");
		let ws;
		try { ws = this.socketFactory(this.endpoint); } catch { this.disconnect("Connection could not be opened"); return; }
		this.socket = ws;
		const current = () => !this.closed && this.socket === ws;
		this.deadline = setTimeout(() => { if (current() && !this.ready) { ws.close(); } }, 20000);
		ws.onopen = () => {
			if (!current()) { return; }
			this.send({ type: "hello", version: PROTOCOL_VERSION, ...(this.resume ? { action: "resume", resume: this.resume } : this.hello) });
		};
		ws.onmessage = (event) => {
			if (!current() || this.paused) { return; }
			if (typeof event.data !== "string" || event.data.length > MAX_MESSAGE_BYTES ||
				this.queuedBytes + event.data.length > 32 * 1024 * 1024 || this.queue.length > 2048) {
				this.freeze("Incoming queue exceeded its limit. Save your work or resync.");
				return;
			}
			this.queue.push(event.data);
			this.queuedBytes += event.data.length;
			this.schedule(0);
		};
		ws.onerror = () => {};
		ws.onclose = (event) => {
			if (current()) {
				const rejected = event.code === 1008 || event.code === 4001;
				const detail = event.code === 4001 ? "This participant reconnected elsewhere" : event.code === 1008 ? "Server refused the connection or request" : "Connection lost";
				this.disconnect(detail, rejected);
			}
		};
	}
	send(value) {
		const data = typeof value === "string" ? value : JSON.stringify(value);
		if (!this.socket || this.socket.readyState !== 1 || data.length > MAX_MESSAGE_BYTES) { return false; }
		try { this.socket.send(data); return true; } catch { return false; }
	}
	disconnect(detail, superseded = false) {
		this.connected = false; this.ready = false;
		clearTimeout(this.deadline); clearTimeout(this.timer); clearTimeout(this.retryTimer);
		this.timer = null;
		this.queue = []; this.queuedBytes = 0; this.stage = null; this.welcome = null;
		const ws = this.socket; this.socket = null;
		if (ws && ws.readyState < 2) { ws.close(); }
		this.adapter.presence({ type: "presence_list", members: [] });
		if (this.closed || this.paused) { return; }
		if (superseded || !this.resume || !this.retry || this.retries >= 10) { this.freeze(detail); return; }
		this.status("reconnecting", detail);
		const delay = Math.min(30000, 500 * 2 ** Math.min(this.retries++, 6)) * (0.8 + Math.random() * 0.4);
		this.retryTimer = setTimeout(() => this.connect(), delay);
	}
	freeze(detail) {
		if (this.closed) { return; }
		this.paused = true;
		this.status("paused", detail);
		this.disconnect(detail);
	}
	reconnect() {
		if (this.closed || !this.resume || !this.paused) { return false; }
		this.paused = false; this.retries = 0;
		this.connect(); return true;
	}
	resync() {
		if (this.closed || !this.resume) { return false; }
		this.discard = true; this.paused = false; this.retries = 0;
		this.pending = null;
		this.disconnect("Reloading authoritative room");
		clearTimeout(this.retryTimer);
		this.connect();
		return true;
	}
	markDirty() { this.dirty = true; this.schedule(100); }
	setCursor(cursor) { this.cursor = cursor; this.schedule(100); }
	schedule(delay = 100) {
		if (this.closed || this.paused || this.timer !== null) { return; }
		this.timer = setTimeout(() => { this.timer = null; this.pump(); }, delay);
	}
	pump() {
		if (this.closed || this.paused) { return; }
		if (this.adapter.busy()) {
			this.sendPresence();
			if (this.queue.length || this.dirty || this.pending || JSON.stringify(this.cursor) !== this.lastCursor) { this.schedule(100); }
			return;
		}
		try {
			while (this.queue.length && !this.paused) {
				const raw = this.queue.shift(); this.queuedBytes -= raw.length;
				this.receive(JSON.parse(raw));
			}
			if (this.stage) {
				if (Date.now() - this.stage.startedAt > 20000) { this.disconnect("Snapshot timed out"); } else { this.schedule(100); }
				return;
			}
			if (!this.ready || this.paused || !this.base) { return; }
			if (this.pending && Date.now() - this.pending.sentAt > 20000) {
				this.disconnect("Edit confirmation timed out"); return;
			}
			if (this.dirty && !this.pending) {
				const local = this.adapter.capture();
				const edit = plan_edit(this.base, local, this.lastSeq + 1, this.role, this.initializing);
				this.dirty = false;
				if (edit) {
					const raw = JSON.stringify(edit);
					this.pending = { edit, raw, sentAt: Date.now(), ack: null };
					if (!this.send(raw)) { this.disconnect("Could not send edit"); return; }
					this.status("syncing");
				} else { this.status("online"); }
			}
			this.sendPresence();
			if (this.pending || JSON.stringify(this.cursor) !== this.lastCursor) { this.schedule(100); }
		} catch (error) { this.freeze(error.message || "Invalid room state"); }
	}
	sendPresence() {
		if (!this.ready || !this.connected || this.stage || !this.base) { return; }
		if (this.cursor && (this.cursor.x < 0 || this.cursor.y < 0 || this.cursor.x >= this.base.width || this.cursor.y >= this.base.height)) { this.cursor = null; }
		const point = this.cursor;
		const cursor = JSON.stringify(point);
		if (cursor !== this.lastCursor && Date.now() - this.lastPresenceAt >= 100) {
			if (this.send({ type: "presence", cursor: point })) { this.lastCursor = cursor; this.lastPresenceAt = Date.now(); }
		}
	}
	receive(msg) {
		if (!msg || typeof msg.type !== "string") { throw new Error("Invalid server message"); }
		switch (msg.type) {
			case "welcome":
				if (msg.version !== PROTOCOL_VERSION || !valid_revision(msg.last_seq) ||
					!valid_revision(msg.last_revision) || !valid_revision(msg.last_epoch) ||
					!["owner", "editor"].includes(msg.role) || typeof msg.member !== "string") { throw new Error("Invalid welcome"); }
				this.welcome = msg; this.member = msg.member; this.role = msg.role;
				this.resume = msg.resume || this.resume; this.invite = msg.invite || this.invite;
				this.connected = true; this.lastCursor = null;
				break;
			case "snapshot_begin":
				if (!this.welcome || this.stage) { throw new Error("Unexpected snapshot"); }
				this.stage = { frame: blank_frame(msg.width, msg.height, msg.revision, msg.epoch), seen: new Set(), startedAt: Date.now() };
				break;
			case "snapshot_tiles":
				if (!this.stage) { throw new Error("Unexpected snapshot tiles"); }
				apply_wire_tiles(this.stage.frame, msg.tiles, this.stage.seen);
				break;
			case "snapshot_end":
				if (!this.stage || this.stage.frame.revision !== msg.revision || this.stage.frame.epoch !== msg.epoch) { throw new Error("Incomplete snapshot"); }
				this.finishSnapshot(this.adapter.normalize ? this.adapter.normalize(this.stage.frame) : this.stage.frame); this.stage = null;
				break;
			case "ack":
				if (!this.pending || this.pending.edit.seq !== msg.seq || !valid_revision(msg.revision) || !valid_revision(msg.epoch)) { throw new Error("Unexpected acknowledgement"); }
				this.pending.ack = msg;
				break;
			case "patch":
				this.receivePatch(msg);
				break;
			case "presence":
			case "presence_list":
				this.adapter.presence(msg);
				break;
			case "error":
				if (msg.code === "invalid_cursor") { this.cursor = null; this.lastCursor = null; break; }
				this.freeze("Server rejected the request: " + String(msg.code || "unknown error"));
				break;
			default: throw new Error("Unknown server message");
		}
	}
	finishSnapshot(remote) {
		const local = this.adapter.capture();
		let merged;
		const pending = this.pending;
		const initial = !this.base;
		let seq = this.lastSeq;
		if (this.discard) {
			merged = remote;
			this.initializing = false;
			seq = this.welcome.last_seq;
		} else if (initial) {
			if (this.initializing) {
				merged = local;
			} else if (same_pixels(local, this.initial)) {
				merged = remote;
			} else {
				throw new Error("The local document changed while joining. Save or resync.");
			}
			seq = this.welcome.last_seq;
		} else {
			let comparison = this.base;
			if (!this.ready && this.welcome.last_seq !== this.lastSeq && this.welcome.last_seq !== pending?.edit.seq) {
				throw new Error("Participant sequence changed unexpectedly");
			}
			if (!this.ready && pending?.ack && this.welcome.last_seq !== pending.edit.seq) {
				throw new Error("Server no longer confirms an acknowledged edit");
			}
			// A replace broadcasts a snapshot immediately after its ACK. Reconnect
			// instead reports the last committed sequence in welcome.
			const accepted = pending && (pending.ack || this.welcome.last_seq === pending.edit.seq);
			if (accepted) {
				const ack = pending.ack || { revision: this.welcome.last_revision, epoch: this.welcome.last_epoch };
				comparison = expected_after(this.base, pending.edit, ack.revision, ack.epoch);
				seq = pending.edit.seq;
				this.initializing = false;
			} else if (this.welcome.last_seq !== this.lastSeq && !this.ready) {
				throw new Error("Participant sequence changed unexpectedly");
			}
			merged = merge_frames(comparison, local, remote);
		}
		if (!merged) { throw new Error("Remote and local changes overlap. Save or resync."); }
		if (!same_pixels(local, merged)) { this.adapter.render(merged); }
		this.base = copy_frame(remote); this.pending = null; this.lastSeq = seq; this.initial = null;
		this.discard = false; this.ready = true; this.retries = 0; this.dirty = true;
		clearTimeout(this.deadline);
		this.status(this.initializing ? "syncing" : "online");
		if (!this.initializing) { this.adapter.ready(this); }
	}
	receivePatch(msg) {
		if (!this.ready || this.stage || !this.base || msg.epoch !== this.base.epoch ||
			msg.revision !== this.base.revision + 1) { throw new Error("Room revision gap; resync required"); }
		let remote = copy_frame(this.base); remote.revision = msg.revision;
		apply_wire_tiles(remote, msg.tiles);
		const own = msg.member === this.member;
		if (own) {
			if (!this.pending || !this.pending.ack || msg.seq !== this.pending.edit.seq ||
				msg.revision !== this.pending.ack.revision) { throw new Error("Unexpected own patch"); }
			// Preserve strokes made after the pending operation was sent.
			this.lastSeq = msg.seq; this.pending = null;
		} else {
			if (this.adapter.normalize) { remote = this.adapter.normalize(remote, msg.tiles.map((tile) => tile.key)); }
			const local = this.adapter.capture();
			const merged = merge_frames(this.base, local, remote);
			if (!merged) { throw new Error("Overlapping tile edits. Save your local copy or resync."); }
			if (!same_pixels(local, merged)) { this.adapter.render(merged); }
		}
		this.base = remote; this.dirty = true;
	}
	stop() {
		if (this.closed) { return; }
		this.send({ type: "leave" });
		this.closed = true;
		this.disconnect("");
	}
}
