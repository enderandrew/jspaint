// @ts-check
/** @typedef {{ x: number, y: number, width: number, height: number }} Rect */

/**
 * Exact bounding rectangle of changed RGBA pixels. Compare row edges rather
 * than visiting every changed pixel inside a row. No canvas or DOM dependency.
 * @param {Uint8ClampedArray} before @param {Uint8ClampedArray} after
 * @param {number} width @param {number} height @returns {Rect | null}
 */
export function pixel_dirty_rect(before, after, width, height) {
	const size = width * height * 4;
	if (before.length !== size || after.length !== size) { return { x: 0, y: 0, width, height }; }
	if (before === after) { return null; }
	// ImageData buffers are normally aligned. Handle arbitrary typed array views too.
	const a = before.byteOffset % 4 === 0 ? new Uint32Array(before.buffer, before.byteOffset, size / 4) : null;
	const b = after.byteOffset % 4 === 0 ? new Uint32Array(after.buffer, after.byteOffset, size / 4) : null;
	const differs = a && b ? (i) => a[i] !== b[i] : (i) => {
		const offset = i * 4;
		return before[offset] !== after[offset] || before[offset + 1] !== after[offset + 1] ||
			before[offset + 2] !== after[offset + 2] || before[offset + 3] !== after[offset + 3];
	};
	let left = width, right = -1, top = -1, bottom = -1;
	for (let y = 0; y < height; y++) {
		const row = y * width;
		let first = 0;
		while (first < width && !differs(row + first)) { first++; }
		if (first === width) { continue; }
		let last = width - 1;
		while (last > first && !differs(row + last)) { last--; }
		if (top === -1) { top = y; }
		bottom = y;
		left = Math.min(left, first);
		right = Math.max(right, last);
	}
	return top === -1 ? null : { x: left, y: top, width: right - left + 1, height: bottom - top + 1 };
}

/** @param {Rect} a @param {Rect} b @returns {Rect} */
export function union_rect(a, b) {
	if (!a.width || !a.height) { return { x: b.x, y: b.y, width: b.width, height: b.height }; }
	if (!b.width || !b.height) { return { x: a.x, y: a.y, width: a.width, height: a.height }; }
	const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y);
	return { x, y, width: Math.max(a.x + a.width, b.x + b.width) - x, height: Math.max(a.y + a.height, b.y + b.height) - y };
}

/** @param {Rect} outer @param {Rect} inner */
export function rect_contains(outer, inner) {
	return inner.x >= outer.x && inner.y >= outer.y &&
		inner.x + inner.width <= outer.x + outer.width && inner.y + inner.height <= outer.y + outer.height;
}

/**
 * Bounded async work: preserve input order, stop scheduling on failure.
 * @template T,U @param {T[]} items @param {number} concurrency
 * @param {(item:T,index:number)=>Promise<U>|U} task @returns {Promise<U[]>}
 */
export async function map_bounded(items, concurrency, task) {
	if (!Number.isSafeInteger(concurrency) || concurrency < 1) { throw new RangeError("Invalid concurrency"); }
	const results = new Array(items.length);
	let index = 0, failed = false;
	async function worker() {
		while (!failed && index < items.length) {
			const i = index++;
			try { results[i] = await task(items[i], i); } catch (error) { failed = true; throw error; }
		}
	}
	const settled = await Promise.allSettled(Array.from({ length: Math.min(concurrency, items.length) }, worker));
	const rejected = settled.find((result) => result.status === "rejected");
	if (rejected?.status === "rejected") { throw rejected.reason; }
	return results;
}
