// @ts-check
// A small lease-based pool. Do not return a canvas until its async encoder
// has finished. Large canvases are never retained by the pool.
const MAX_FREE = 4;
const MAX_PIXELS = 256 * 256;
/** @type {HTMLCanvasElement[]} */
const free = [];
let allocated = 0, reused = 0;

/** @param {number} width @param {number} height */
export function acquire_scratch_canvas(width, height) {
	if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width < 1 || height < 1) {
		throw new RangeError("Invalid scratch canvas dimensions");
	}
	const small = width * height <= MAX_PIXELS;
	const canvas = small ? free.pop() : undefined;
	const result = canvas || document.createElement("canvas");
	if (canvas) { reused++; } else { allocated++; }
	// Assign dimensions even when identical: reset pixels, state and clipping.
	result.width = width;
	result.height = height;
	const ctx = result.getContext("2d", { willReadFrequently: true });
	if (!ctx) { throw new Error("Could not allocate scratch canvas context"); }
	let released = false;
	return {
		canvas: result, ctx,
		release() {
			if (released) { return; }
			released = true;
			if (small && free.length < MAX_FREE) { free.push(result); }
			else { result.width = result.height = 0; }
		},
	};
}

export function scratch_canvas_stats() {
	return { allocated, reused, retained: free.length, max_retained: MAX_FREE, max_retained_pixels: MAX_PIXELS };
}
