// @ts-check
// Shared, DOM-free wire constants. The native client and server must agree.
export const PROTOCOL_VERSION = 1;
export const TILE_SIZE = 64;
export const MAX_SIDE = 2048;
export const MAX_PIXELS = 2048 * 2048;
export const MAX_PATCH_TILES = 64;
export const SNAPSHOT_BATCH = 16;
export const MAX_MESSAGE_BYTES = 24 * 1024 * 1024;
export const MAX_ROOM_MEMBERS = 32;
export const MAX_CONNECTED_MEMBERS = 8;
export function valid_dimensions(width, height) {
	return Number.isSafeInteger(width) && Number.isSafeInteger(height) &&
		width > 0 && height > 0 && width <= MAX_SIDE && height <= MAX_SIDE && width * height <= MAX_PIXELS;
}
export function tile_dimensions(key, width, height) {
	if (typeof key !== "string" || !valid_dimensions(width, height)) { return null; }
	const match = /^(0|[1-9]\d{0,2})_(0|[1-9]\d{0,2})$/.exec(key);
	if (!match || match[0] !== key) { return null; }
	const x = Number(match[1]) * TILE_SIZE, y = Number(match[2]) * TILE_SIZE;
	if (x >= width || y >= height) { return null; }
	return { key, x, y, width: Math.min(TILE_SIZE, width - x), height: Math.min(TILE_SIZE, height - y) };
}
export function valid_sequence(value) { return Number.isSafeInteger(value) && value > 0; }
export function valid_revision(value) { return Number.isSafeInteger(value) && value >= 0; }
