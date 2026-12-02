// @ts-check
import { acquire_scratch_canvas } from "./canvas-pool.js";
import { map_bounded, pixel_dirty_rect } from "./dirty-regions.js";
// The picture in pieces, for sending only what changed: a multi-user session (sessions.js) keeps the picture in its
// Firebase database as 64×64 tiles, each a small PNG, so a stroke sends the few tiles it touched instead of the
// whole picture as one PNG every time.

/** Tile size, in pixels. */
export const TILE_SIZE = 64;

/** @typedef {{ key: string, x: number, y: number, width: number, height: number }} Tile */

/**
 * Every tile of a picture this size, in reading order. A tile's key is "<column>_<row>".
 * @param {number} width
 * @param {number} height
 * @returns {Tile[]}
 */
export function tiles_of(width, height) {
	const tiles = [];
	for (let y = 0, row = 0; y < height; y += TILE_SIZE, row++) {
		for (let x = 0, column = 0; x < width; x += TILE_SIZE, column++) {
			tiles.push({ key: `${column}_${row}`, x, y, width: Math.min(TILE_SIZE, width - x), height: Math.min(TILE_SIZE, height - y) });
		}
	}
	return tiles;
}

/**
 * The tile a key names, or null if it isn't one of this picture's.
 * @param {string} key
 * @param {number} width
 * @param {number} height
 * @returns {Tile | null}
 */
export function tile_for_key(key, width, height) {
	const match = /^(\d{1,4})_(\d{1,4})$/.exec(key);
	if (!match) { return null; }
	const x = Number(match[1]) * TILE_SIZE, y = Number(match[2]) * TILE_SIZE;
	if (x >= width || y >= height) { return null; }
	return { key, x, y, width: Math.min(TILE_SIZE, width - x), height: Math.min(TILE_SIZE, height - y) };
}

/**
 * The tiles where two pictures of the same size differ.
 * @param {ImageData} before
 * @param {ImageData} after
 * @returns {Tile[]}
 */
export function changed_tiles(before, after) {
	if (before.width !== after.width || before.height !== after.height) {
		throw new Error("changed_tiles: the pictures aren't the same size");
	}
	const a = new Uint32Array(before.data.buffer, before.data.byteOffset, before.width * before.height);
	const b = new Uint32Array(after.data.buffer, after.data.byteOffset, after.width * after.height);
	const { width } = after;
	return tiles_of(after.width, after.height).filter((tile) => {
		for (let row = tile.y; row < tile.y + tile.height; row++) {
			const start = row * width + tile.x;
			for (let i = start; i < start + tile.width; i++) {
				if (a[i] !== b[i]) { return true; }
			}
		}
		return false;
	});
}

/**
 * Copies a tile's pixels from one picture to another of the same size.
 * @param {ImageData} from
 * @param {ImageData} to
 * @param {Tile} tile
 */
export function copy_tile(from, to, tile) {
	for (let row = tile.y; row < tile.y + tile.height; row++) {
		const start = (row * from.width + tile.x) * 4;
		to.data.set(from.data.subarray(start, start + tile.width * 4), start);
	}
}

/**
 * A tile of a picture as a PNG data: URL.
 * @param {ImageData} image_data
 * @param {Tile} tile
 * @returns {string}
 */
export function encode_tile(image_data, tile) {
	const lease = acquire_scratch_canvas(tile.width, tile.height);
	try {
		lease.ctx.putImageData(image_data, -tile.x, -tile.y, tile.x, tile.y, tile.width, tile.height);
		return lease.canvas.toDataURL("image/png");
	} finally { lease.release(); }
}

/**
 * Encode tiles asynchronously as PNG blobs for a binary transport. Keep the
 * existing data-URL API for Firebase/REST, whose protocol is unchanged.
 * @param {ImageData} image_data @param {Tile[]} tiles @param {number} [concurrency]
 */
export async function encode_tiles_as_blobs(image_data, tiles, concurrency = 4) {
	return map_bounded(tiles, concurrency, async tile => {
		const lease = acquire_scratch_canvas(tile.width, tile.height);
		try {
			lease.ctx.putImageData(image_data, -tile.x, -tile.y, tile.x, tile.y, tile.width, tile.height);
			const blob = await new Promise((resolve, reject) => {
				lease.canvas.toBlob(value => value ? resolve(value) : reject(new Error("Tile encoding failed")), "image/png");
			});
			return { tile, blob };
		} finally { lease.release(); }
	});
}

/** @param {string} uri @param {Tile} tile */
export async function decode_tile_pixels(uri, tile) {
	const img = await decode_tile(uri);
	if (img.naturalWidth !== tile.width || img.naturalHeight !== tile.height) {
		throw new Error("Tile dimensions do not match the picture grid");
	}
	const lease = acquire_scratch_canvas(tile.width, tile.height);
	try {
		lease.ctx.drawImage(img, 0, 0);
		return lease.ctx.getImageData(0, 0, tile.width, tile.height);
	} finally { lease.release(); }
}

/** @param {CanvasRenderingContext2D} ctx @param {Tile} tile @param {ImageData} pixels */
export function tile_differs(ctx, tile, pixels) {
	return Boolean(pixel_dirty_rect(ctx.getImageData(tile.x, tile.y, tile.width, tile.height).data, pixels.data, tile.width, tile.height));
}

/** @param {ImageData} to @param {Tile} tile @param {ImageData} pixels */
export function copy_tile_pixels(to, tile, pixels) {
	for (let row = 0; row < tile.height; row++) {
		to.data.set(pixels.data.subarray(row*tile.width*4, (row+1)*tile.width*4), ((tile.y+row)*to.width+tile.x)*4);
	}
}

/**
 * Loads a tile's PNG.
 * @param {string} uri
 * @returns {Promise<HTMLImageElement>}
 */
export function decode_tile(uri) {
	return new Promise((resolve, reject) => {
		const img = new Image();
		img.onload = () => resolve(img);
		img.onerror = () => reject(new Error("A tile of the picture couldn't be read."));
		img.src = uri;
	});
}

/**
 * A quick fingerprint of a picture's pixels (FNV-1a over 32-bit pixels), to tell whether it changed since last time.
 * @param {ImageData} image_data
 * @returns {string}
 */
export function pixels_fingerprint(image_data) {
	const pixels = new Uint32Array(image_data.data.buffer, image_data.data.byteOffset, image_data.width * image_data.height);
	let hash = 0x811c9dc5;
	let second = 0x9e3779b9;
	for (let i = 0; i < pixels.length; i++) {
		hash ^= pixels[i];
		hash = Math.imul(hash, 0x01000193);
		second = Math.imul(second ^ pixels[i], 0x85ebca6b);
		second = (second << 13) | (second >>> 19);
	}
	return `${image_data.width}x${image_data.height}:${(hash >>> 0).toString(36)}:${(second >>> 0).toString(36)}`;
}
