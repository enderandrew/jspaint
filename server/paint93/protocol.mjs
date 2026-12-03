import { valid_paint_invite } from "../../src/host-invite.js";
import { PROTOCOL_VERSION, MAX_PATCH_TILES, valid_dimensions, tile_dimensions, valid_sequence, valid_revision } from "../../src/paint93-protocol.js";
export class ProtocolError extends Error {
	constructor(code, message = code) { super(message); this.code = code; }
}
export function require_condition(condition, code) { if (!condition) throw new ProtocolError(code); }
export function valid_resume(token) { return typeof token === "string" && token.length === 66 && /^r_[0-9a-f]{64}$/.test(token); }
export function parse_message(raw) {
	let msg;
	try { msg = JSON.parse(raw.toString("utf8")); } catch { throw new ProtocolError("invalid_json"); }
	require_condition(msg && typeof msg === "object" && !Array.isArray(msg) && typeof msg.type === "string", "invalid_message");
	return msg;
}
export function validate_hello(msg) {
	require_condition(msg.type === "hello" && msg.version === PROTOCOL_VERSION, "unsupported_protocol");
	if (msg.action === "create") require_condition(valid_dimensions(msg.width, msg.height), "invalid_dimensions");
	else if (msg.action === "join") require_condition(valid_paint_invite(msg.invite), "invalid_invite");
	else if (msg.action === "resume") require_condition(valid_resume(msg.resume), "invalid_resume");
	else throw new ProtocolError("invalid_action");
}
export function decode_tiles(tiles, width, height, limit) {
	require_condition(Array.isArray(tiles) && tiles.length <= limit, "invalid_tiles");
	const seen = new Set();
	return tiles.map((tile) => {
		require_condition(tile && typeof tile === "object" && !Array.isArray(tile), "invalid_tile");
		const rect = tile_dimensions(tile.key, width, height);
		require_condition(rect && !seen.has(tile.key), "invalid_tile_key");
		seen.add(tile.key);
		const bytes = rect.width * rect.height * 4;
		const data = tile.rgba;
		require_condition(typeof data === "string" && data.length === 4 * Math.ceil(bytes / 3), "invalid_tile_size");
		// Buffer's base64 decoder is permissive; exact round-trip rejects aliases and junk.
		const pixels = Buffer.from(data, "base64");
		require_condition(pixels.length === bytes && pixels.toString("base64") === data, "invalid_tile_data");
		return { key: tile.key, pixels };
	});
}
export function validate_edit(msg, room, role) {
	require_condition(valid_sequence(msg.seq) && valid_revision(msg.base) && valid_revision(msg.epoch), "invalid_revision");
	require_condition(msg.epoch === room.epoch && msg.base <= room.revision, "resync_required");
	if (msg.type === "patch") {
		const tiles = decode_tiles(msg.tiles, room.width, room.height, MAX_PATCH_TILES);
		require_condition(tiles.length > 0, "empty_patch");
		return { tiles, width: room.width, height: room.height, replace: false };
	}
	if (msg.type === "replace") {
		require_condition(role === "owner", "owner_required");
		require_condition(msg.base === room.revision, "resync_required");
		require_condition(valid_dimensions(msg.width, msg.height), "invalid_dimensions");
		const limit = Math.ceil(msg.width / 64) * Math.ceil(msg.height / 64);
		return { tiles: decode_tiles(msg.tiles, msg.width, msg.height, limit), width: msg.width, height: msg.height, replace: true };
	}
	throw new ProtocolError("invalid_action");
}
