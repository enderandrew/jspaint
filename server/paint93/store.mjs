import { DatabaseSync } from "node:sqlite";
import { randomBytes, createHash } from "node:crypto";
import { MAX_ROOM_MEMBERS, valid_dimensions } from "../../src/paint93-protocol.js";
import { ProtocolError, require_condition, validate_edit } from "./protocol.mjs";

const digest = (value) => createHash("sha256").update(value).digest("hex");
const secret = (prefix, n) => prefix + randomBytes(n).toString("hex");

export class PaintStore {
	constructor(filename, { maxRooms = 64, ttlMs = 30 * 86400000, maxDatabaseBytes = 2 * 1024 ** 3, now = Date.now } = {}) {
		this.db = new DatabaseSync(filename);
		this.maxRooms = maxRooms; this.ttlMs = ttlMs; this.now = now;
		this.db.exec("PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA busy_timeout=5000;");
		const pageSize = this.db.prepare("PRAGMA page_size").get().page_size;
		this.db.exec("PRAGMA max_page_count=" + Math.floor(maxDatabaseBytes / pageSize));
		this.db.exec("PRAGMA wal_autocheckpoint=1000;");
		const version = this.db.prepare("PRAGMA user_version").get().user_version;
		if (version !== 0 && version !== 1) throw new Error("Unsupported Paint database schema version");
		this.transaction(() => {
			this.db.exec(`
				CREATE TABLE IF NOT EXISTS rooms (
					id TEXT PRIMARY KEY, invite_hash TEXT UNIQUE NOT NULL,
					width INTEGER NOT NULL, height INTEGER NOT NULL,
					revision INTEGER NOT NULL DEFAULT 0, epoch INTEGER NOT NULL DEFAULT 0,
					created INTEGER NOT NULL, touched INTEGER NOT NULL
				);
				CREATE TABLE IF NOT EXISTS members (
					id TEXT PRIMARY KEY, room_id TEXT NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
					resume_hash TEXT UNIQUE NOT NULL, role TEXT NOT NULL CHECK(role IN ('owner','editor')),
					last_seq INTEGER NOT NULL DEFAULT 0, last_revision INTEGER NOT NULL DEFAULT 0,
					last_epoch INTEGER NOT NULL DEFAULT 0, last_digest TEXT NOT NULL DEFAULT ''
				);
				CREATE INDEX IF NOT EXISTS members_room ON members(room_id);
				CREATE TABLE IF NOT EXISTS tiles (
					room_id TEXT NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
					key TEXT NOT NULL, rgba BLOB NOT NULL, revision INTEGER NOT NULL,
					PRIMARY KEY(room_id,key)
				);
				PRAGMA user_version=1;
			`);
		});
	}
	transaction(fn) {
		this.db.exec("BEGIN IMMEDIATE");
		try {
			const value = fn();
			this.db.exec("COMMIT");
			return value;
		} catch (error) {
			try { this.db.exec("ROLLBACK"); } catch { /* Preserve the original transaction error. */ }
			throw error;
		}
	}
	room(id) { return this.db.prepare("SELECT * FROM rooms WHERE id=?").get(id); }
	member(id) { return this.db.prepare("SELECT * FROM members WHERE id=?").get(id); }
	touch(id) { this.db.prepare("UPDATE rooms SET touched=? WHERE id=?").run(this.now(), id); }
	newMember(room, role) {
		const id = secret("m_", 12), resume = secret("r_", 32);
		this.db.prepare("INSERT INTO members(id,room_id,resume_hash,role) VALUES(?,?,?,?)").run(id, room, digest(resume), role);
		return { member: this.member(id), resume };
	}
	create(width, height) {
		require_condition(valid_dimensions(width, height), "invalid_dimensions");
		return this.transaction(() => {
			require_condition(this.db.prepare("SELECT COUNT(*) AS n FROM rooms").get().n < this.maxRooms, "room_limit");
			const id = secret("room_", 16), invite = secret("p_", 16), now = this.now();
			this.db.prepare("INSERT INTO rooms(id,invite_hash,width,height,created,touched) VALUES(?,?,?,?,?,?)").run(id, digest(invite), width, height, now, now);
			return { ...this.newMember(id, "owner"), invite, room: this.room(id) };
		});
	}
	join(invite, canConnect = () => true) {
		return this.transaction(() => {
			const room = this.db.prepare("SELECT * FROM rooms WHERE invite_hash=?").get(digest(invite));
			require_condition(room, "room_not_found");
			require_condition(canConnect(room.id), "room_busy");
			require_condition(this.db.prepare("SELECT COUNT(*) AS n FROM members WHERE room_id=?").get(room.id).n < MAX_ROOM_MEMBERS, "member_limit");
			this.touch(room.id);
			return { ...this.newMember(room.id, "editor"), room: this.room(room.id) };
		});
	}
	resume(token) {
		const member = this.db.prepare("SELECT * FROM members WHERE resume_hash=?").get(digest(token));
		require_condition(member, "room_not_found");
		this.touch(member.room_id);
		return { member, room: this.room(member.room_id) };
	}
	// Call only from the single authoritative process. No await inside transaction.
	edit(memberId, msg, raw) {
		return this.transaction(() => {
			const member = this.member(memberId);
			require_condition(member, "room_not_found");
			const room = this.room(member.room_id), hash = digest(raw);
			if (msg.seq === member.last_seq && member.last_seq > 0) {
				require_condition(hash === member.last_digest, "sequence_reused");
				return { duplicate: true, seq: msg.seq, revision: member.last_revision, epoch: member.last_epoch };
			}
			require_condition(Number.isSafeInteger(msg.seq) && msg.seq === member.last_seq + 1, "sequence_gap");
			const edit = validate_edit(msg, room, member.role);
			if (!edit.replace) {
				const get = this.db.prepare("SELECT revision FROM tiles WHERE room_id=? AND key=?");
				for (const tile of edit.tiles) {
					const existing = get.get(room.id, tile.key);
					require_condition(!existing || existing.revision <= msg.base, "tile_conflict");
				}
			}
			const revision = room.revision + 1, epoch = room.epoch + (edit.replace ? 1 : 0);
			if (edit.replace) this.db.prepare("DELETE FROM tiles WHERE room_id=?").run(room.id);
			const put = this.db.prepare("INSERT INTO tiles(room_id,key,rgba,revision) VALUES(?,?,?,?) ON CONFLICT(room_id,key) DO UPDATE SET rgba=excluded.rgba,revision=excluded.revision");
			// Keep zero-valued tiles as conflict tombstones until the next replace.
			for (const tile of edit.tiles) put.run(room.id, tile.key, tile.pixels, revision);
			this.db.prepare("UPDATE rooms SET width=?,height=?,revision=?,epoch=?,touched=? WHERE id=?").run(edit.width, edit.height, revision, epoch, this.now(), room.id);
			this.db.prepare("UPDATE members SET last_seq=?,last_revision=?,last_epoch=?,last_digest=? WHERE id=?").run(msg.seq, revision, epoch, hash, memberId);
			return { duplicate: false, seq: msg.seq, revision, epoch, replace: edit.replace, room: this.room(room.id), tiles: edit.tiles };
		});
	}
	* tiles(id) {
		for (const row of this.db.prepare("SELECT key,rgba,revision FROM tiles WHERE room_id=? ORDER BY key").iterate(id)) {
			yield { key: row.key, rgba: Buffer.from(row.rgba).toString("base64"), revision: row.revision };
		}
	}
	expire(activeIds = new Set()) {
		return this.transaction(() => {
			const rows = this.db.prepare("SELECT id FROM rooms WHERE touched<?").all(this.now() - this.ttlMs);
			const del = this.db.prepare("DELETE FROM rooms WHERE id=?");
			let removed = 0;
			for (const row of rows) if (!activeIds.has(row.id)) { del.run(row.id); removed++; }
			return removed;
		});
	}
	close() { this.db.close(); }
}
