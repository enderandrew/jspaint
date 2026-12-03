// Pure protocol/replica helpers. A sparse map stores canonical base64 RGBA tiles;
// absence means all zero. No browser canvas or network dependency.
import { MAX_PATCH_TILES, tile_dimensions, valid_dimensions, valid_revision } from "./paint93-protocol.js";

export function blank_frame(width, height, revision = 0, epoch = 0) {
	if (!valid_dimensions(width, height) || !valid_revision(revision) || !valid_revision(epoch)) {
		throw new Error("Invalid room dimensions or revision");
	}
	return { width, height, revision, epoch, tiles: new Map() };
}

export function tile_keys(width, height) {
	const keys = [];
	for (let y = 0; y < Math.ceil(height / 64); y++) {
		for (let x = 0; x < Math.ceil(width / 64); x++) { keys.push(x + "_" + y); }
	}
	return keys;
}

export function encode_rgba(bytes) {
	let binary = "";
	for (let i = 0; i < bytes.length; i += 4096) {
		binary += String.fromCharCode(...bytes.subarray(i, i + 4096));
	}
	return btoa(binary);
}

export function decode_rgba(value, size) {
	if (typeof value !== "string" || value.length !== 4 * Math.ceil(size / 3)) { throw new Error("Invalid tile length"); }
	const binary = atob(value);
	if (binary.length !== size || btoa(binary) !== value) { throw new Error("Invalid tile data"); }
	return Uint8ClampedArray.from(binary, (char) => char.charCodeAt(0));
}

export function capture_frame(image) {
	const frame = blank_frame(image.width, image.height);
	for (const key of tile_keys(frame.width, frame.height)) {
		const rect = tile_dimensions(key, frame.width, frame.height);
		const bytes = new Uint8ClampedArray(rect.width * rect.height * 4);
		for (let y = 0; y < rect.height; y++) {
			const offset = ((rect.y + y) * frame.width + rect.x) * 4;
			bytes.set(image.data.subarray(offset, offset + rect.width * 4), y * rect.width * 4);
		}
		if (bytes.some((value) => value !== 0)) { frame.tiles.set(key, encode_rgba(bytes)); }
	}
	return frame;
}

export function frame_pixels(frame) {
	const data = new Uint8ClampedArray(frame.width * frame.height * 4);
	for (const [key, rgba] of frame.tiles) {
		const rect = tile_dimensions(key, frame.width, frame.height);
		const bytes = decode_rgba(rgba, rect.width * rect.height * 4);
		for (let y = 0; y < rect.height; y++) {
			const offset = ((rect.y + y) * frame.width + rect.x) * 4;
			data.set(bytes.subarray(y * rect.width * 4, (y + 1) * rect.width * 4), offset);
		}
	}
	return data;
}

export function same_size(a, b) { return a.width === b.width && a.height === b.height; }
export function same_pixels(a, b) {
	return same_size(a, b) && a.tiles.size === b.tiles.size &&
		[...a.tiles].every(([key, rgba]) => b.tiles.get(key) === rgba);
}

export function apply_wire_tiles(frame, tiles, seen = new Set()) {
	if (!Array.isArray(tiles) || tiles.length > 1024) { throw new Error("Invalid tiles"); }
	for (const tile of tiles) {
		const rect = tile_dimensions(tile?.key, frame.width, frame.height);
		if (!rect || seen.has(tile.key)) { throw new Error("Invalid or duplicate tile"); }
		seen.add(tile.key);
		const bytes = decode_rgba(tile.rgba, rect.width * rect.height * 4);
		if (bytes.some((value) => value !== 0)) { frame.tiles.set(tile.key, tile.rgba); } else { frame.tiles.delete(tile.key); }
	}
}

export function copy_frame(frame) { return { ...frame, tiles: new Map(frame.tiles) }; }
function wire_tile(frame, key) {
	const rect = tile_dimensions(key, frame.width, frame.height);
	return { key, rgba: frame.tiles.get(key) || encode_rgba(new Uint8Array(rect.width * rect.height * 4)) };
}

// Three-way merge at tile granularity. Never silently resolve an overlapping
// change. Global dimensions/epoch changes are treated as whole-picture conflicts.
export function merge_frames(base, local, remote) {
	if (same_pixels(local, remote)) { return copy_frame(remote); }
	if (same_pixels(local, base)) { return copy_frame(remote); }
	if (same_pixels(remote, base) && remote.epoch === base.epoch) {
		return { ...local, revision: remote.revision, epoch: remote.epoch, tiles: new Map(local.tiles) };
	}
	if (!same_size(base, local) || !same_size(base, remote) || base.epoch !== remote.epoch) { return null; }
	const merged = copy_frame(remote);
	for (const key of new Set([...base.tiles.keys(), ...local.tiles.keys(), ...remote.tiles.keys()])) {
		const before = base.tiles.get(key), ours = local.tiles.get(key), theirs = remote.tiles.get(key);
		if (ours === before || ours === theirs) { continue; }
		if (theirs !== before) { return null; }
		if (ours === undefined) { merged.tiles.delete(key); } else { merged.tiles.set(key, ours); }
	}
	return merged;
}

export function plan_edit(base, local, seq, role, force_replace = false) {
	if (force_replace || !same_size(base, local)) {
		if (role !== "owner") { throw new Error("Only the room owner can resize the canvas"); }
		return { type: "replace",
			seq,
			base: base.revision,
			epoch: base.epoch,
			width: local.width,
			height: local.height,
			tiles: [...local.tiles].map(([key, rgba]) => ({ key, rgba })) };
	}
	const keys = [...new Set([...base.tiles.keys(), ...local.tiles.keys()])]
		.filter((key) => base.tiles.get(key) !== local.tiles.get(key)).slice(0, MAX_PATCH_TILES);
	return keys.length ? { type: "patch", seq, base: base.revision, epoch: base.epoch, tiles: keys.map((key) => wire_tile(local, key)) } : null;
}

// Reconstruct exactly what the pending mutation would have committed. Other
// participants may have written later; the snapshot still wins on clean tiles.
export function expected_after(base, pending, revision, epoch) {
	const next = pending.type === "replace" ? blank_frame(pending.width, pending.height, revision, epoch) :
		{ ...copy_frame(base), revision, epoch };
	apply_wire_tiles(next, pending.tiles);
	return next;
}
