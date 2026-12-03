// @ts-check
export const FREE_SPACE = 0xffff;

/**
 * The sort key for a color: by hue (in 24 bands, grays first), then lightness; white and transparent pixels are free space, last.
 * @param {number} r
 * @param {number} g
 * @param {number} b
 * @param {number} a
 */
export function cluster_key(r, g, b, a) {
	if (a < 128 || (r > 245 && g > 245 && b > 245)) { return FREE_SPACE; }
	const max = Math.max(r, g, b);
	const min = Math.min(r, g, b);
	const lightness = (max + min) >> 1;
	if (max - min < 24) { return lightness; } // grays, dark to light
	let hue;
	if (max === r) {
		hue = ((g - b) / (max - min) + 6) % 6;
	} else if (max === g) {
		hue = (b - r) / (max - min) + 2;
	} else {
		hue = (r - g) / (max - min) + 4;
	}
	return 256 * (1 + Math.floor(hue * 4)) + lightness;
}

/** Sort RGBA bytes by the original cluster key and uint32 pixel tie-breaker.
 * Uses a 4-byte-per-pixel temporary buffer, rather than the old 8-byte Float64Array.
 * @param {Uint8ClampedArray} bytes
 */
export function sort_cluster_pixels(bytes) {
	if (bytes.byteLength % 4 || bytes.byteOffset % 4) { throw new Error("Invalid RGBA buffer"); }
	const pixels = new Uint32Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / 4);
	const counts = new Uint32Array(65536);
	const key_at = (i) => cluster_key(bytes[i * 4], bytes[i * 4 + 1], bytes[i * 4 + 2], bytes[i * 4 + 3]);
	for (let i = 0; i < pixels.length; i++) { counts[key_at(i)]++; }
	const starts = new Uint32Array(65536);
	let offset = 0;
	for (let k = 0; k < counts.length; k++) { starts[k] = offset; offset += counts[k]; }
	const next = starts.slice(), sorted = new Uint32Array(pixels.length);
	for (let i = 0; i < pixels.length; i++) { sorted[next[key_at(i)]++] = pixels[i]; }
	// Preserve the exact original numerical ordering within each bucket.
	for (let k = 0; k < counts.length; k++) {
		if (counts[k] > 1) { sorted.subarray(starts[k], starts[k] + counts[k]).sort(); }
	}
	pixels.set(sorted);
	return bytes;
}
