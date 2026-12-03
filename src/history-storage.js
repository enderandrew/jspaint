// @ts-check
/* global current_history_node, pako */
import { pixel_dirty_rect, union_rect, rect_contains } from "./dirty-regions.js";

// Undo history memory. Each step used to keep a whole picture: about 1.8 MB per step at 800×600 (60 strokes:
// 110 MB), and several times that for a long web page.
//
// Now a step keeps only what it changed. When a step is made, the rectangle that differs from the step before it
// (its parent) is noted; once the step hasn't been used lately, it's packed down to just that rectangle's pixels,
// compressed with pako's deflate, and its picture is rebuilt from its parent's when it's needed again. A stroke
// costs a few kilobytes of history however big the page is, photos included.
//  - Only the few steps used most recently (always including the current one) keep their whole picture unpacked.
//  - Every KEYFRAME_EVERY steps along a branch, and wherever the size changes, a step is packed whole (deflated),
//    so rebuilding a picture never has to go back more than that many steps.
//  - Nothing else has to change: `node.image_data` is a property that rebuilds the step when it's read (and keeps
//    it until it's the least recently used again).
//  - Packing happens when the browser is idle, for steps past the count or byte target. A loop that reads many
//    steps packs synchronously past the hard target, except for the currently active/requested bitmap.
//  - Live editing changes a rectangle of every step at once: patch_history_image_data() queues it on packed steps,
//    to be applied when they're rebuilt, instead of unpacking them all. (Every step gets the same patch, so a step
//    rebuilt from its parent is still right.)
//  - A step whose picture is replaced outright (setting `image_data` again) first turns the steps built on it into
//    whole pictures, so they don't change with it.

/** Steps whose pixels stay unpacked when the browser has a moment. */
const KEEP_UNPACKED = 4;
/** Past this many, the least recently used steps are packed right away. */
const MAX_UNPACKED = 12;
/** Byte budgets for the raw bitmap cache (not the complete undo tree). */
const KEEP_RAW_BYTES = 64 * 1024 * 1024;
const MAX_RAW_BYTES = 128 * 1024 * 1024;
/** Bound deferred remote patches on any one packed node. */
const MAX_PENDING_PATCHES = 128;
/** A step is kept whole at least this often along a branch, to bound how far back a rebuild goes. */
const KEYFRAME_EVERY = 16;

/**
 * @typedef {{ x: number, y: number, width: number, height: number }} Rect
 * @typedef {{
 *   raw: ImageData | null,
 *   packed: Uint8Array | null,
 *   width: number,
 *   height: number,
 *   colorSpace: PredefinedColorSpace | undefined,
 *   pending: { x: number, y: number, width: number, height: number, data: Uint8ClampedArray }[],
 *   base: object | null,
 *   rect: Rect | null,
 *   depth: number,
 *   dependents: Set<object>,
 * }} Storage
 * `base` is the step this one's picture is its parent's plus `rect` (`packed` then holds just that rectangle);
 * without a base, `packed` holds the whole picture.
 */

/** @type {WeakMap<object, Storage>} */
const storage_of = new WeakMap();
/** Nodes holding unpacked pixels, least recently used first. @type {object[]} */
const unpacked = [];

let idle_scheduled = false;

/** Raw bytes retained by the LRU, not by compressed history or selection data. */
function raw_bytes() {
	return unpacked.reduce((total, node) => total + (storage_of.get(node)?.raw?.data.byteLength || 0), 0);
}

function over_budget(count, bytes) {
	return unpacked.length > count || raw_bytes() > bytes;
}

/** Release strong cache references when a document's undo tree is replaced. */
export function reset_history_image_cache() {
	unpacked.length = 0;
}

function active_node() {
	return typeof current_history_node === "undefined" ? null : current_history_node;
}

/** @param {object} node */
function touch(node) {
	const index = unpacked.indexOf(node);
	if (index !== -1) { unpacked.splice(index, 1); }
	unpacked.push(node);
	// Never evict the image being returned by the getter or the active history node.
	while (over_budget(MAX_UNPACKED, MAX_RAW_BYTES)) {
		const oldest = unpacked.find((other) => other !== node && other !== active_node());
		if (!oldest || !pack(oldest)) { break; }
	}
	schedule_idle_packing();
}

function schedule_idle_packing() {
	if (idle_scheduled || typeof pako === "undefined" ||
		!over_budget(KEEP_UNPACKED, KEEP_RAW_BYTES) ||
		!unpacked.some((node) => node !== active_node())) { return; }
	idle_scheduled = true;
	const run = (/** @type {IdleDeadline | undefined} */ deadline) => {
		idle_scheduled = false;
		while (over_budget(KEEP_UNPACKED, KEEP_RAW_BYTES)) {
			const oldest = unpacked.find((other) => other !== active_node());
			if (!oldest || !pack(oldest)) { return; }
			if (deadline && deadline.timeRemaining() < 8) { break; }
		}
		schedule_idle_packing();
	};
	if (typeof requestIdleCallback === "function") {
		requestIdleCallback(run, { timeout: 2000 });
	} else {
		setTimeout(run, 200);
	}
}

/**
 * A rectangle of a picture's pixels.
 * @param {ImageData} image_data
 * @param {Rect} rect
 */
function crop(image_data, { x, y, width, height }) {
	const out = new Uint8Array(width * height * 4);
	for (let row = 0; row < height; row++) {
		const start = ((y + row) * image_data.width + x) * 4;
		out.set(image_data.data.subarray(start, start + width * 4), row * width * 4);
	}
	return out;
}

/** Stops being built on another step. @param {object} node @param {Storage} store */
function drop_base(node, store) {
	if (store.base) { storage_of.get(store.base)?.dependents.delete(node); }
	store.base = null;
	store.rect = null;
	store.depth = 0;
}

/** @param {object} node @returns {boolean} whether eviction made progress */
function pack(node) {
	const index = unpacked.indexOf(node);
	const store = storage_of.get(node);
	if (!store?.raw) {
		if (index !== -1) { unpacked.splice(index, 1); }
		return true;
	}
	if (typeof pako === "undefined") { return false; }
	// Even small pictures must remain accounted for until actually packed.
	// Previously they vanished from the LRU while retaining their raw buffers.
	try {
		const bytes = store.base && store.rect ? crop(store.raw, store.rect) :
			new Uint8Array(store.raw.data.buffer, store.raw.data.byteOffset, store.raw.data.byteLength);
		store.packed = pako.deflate(bytes, { level: 1 });
		store.raw = null;
		if (index !== -1) { unpacked.splice(index, 1); }
		return true;
	} catch (error) {
		console.warn("Could not compress history bitmap; keeping original pixels", error);
		return false;
	}
}

/**
 * @param {ImageData} image_data
 * @param {{ x: number, y: number, width: number, height: number, data: Uint8ClampedArray | Uint8Array }} patch
 */
function apply_patch(image_data, { x, y, width, height, data }) {
	for (let row = 0; row < height; row++) {
		image_data.data.set(data.subarray(row * width * 4, (row + 1) * width * 4), ((y + row) * image_data.width + x) * 4);
	}
}

/**
 * A step's picture, rebuilt if it's packed, without keeping anything it was rebuilt from.
 * `owned` says whether it's a fresh copy (free to change) rather than a step's own unpacked picture.
 * @param {object} node
 * @returns {{ image_data: ImageData, owned: boolean } | null}
 */
function pixels_of(node) {
	const store = storage_of.get(node);
	if (!store) {
		const image_data = /** @type {any} */ (node).image_data;
		return image_data ? { image_data, owned: false } : null;
	}
	if (store.raw) { return { image_data: store.raw, owned: false }; }
	if (!store.packed) { return null; }
	const settings = store.colorSpace ? { colorSpace: store.colorSpace } : undefined;
	let image_data;
	if (store.base && store.rect) {
		const from = pixels_of(store.base);
		if (!from) { throw new Error("history-storage: a step's picture is missing the step it's built on"); }
		image_data = from.owned ? from.image_data : new ImageData(new Uint8ClampedArray(from.image_data.data), store.width, store.height, settings);
		if (store.rect.width && store.rect.height) {
			apply_patch(image_data, { ...store.rect, data: pako.inflate(store.packed) });
		}
	} else {
		const bytes = pako.inflate(store.packed);
		image_data = new ImageData(new Uint8ClampedArray(bytes.buffer, bytes.byteOffset, bytes.byteLength), store.width, store.height, settings);
	}
	for (const patch of store.pending) { apply_patch(image_data, patch); }
	return { image_data, owned: true };
}

/**
 * Turns the steps built on this one into whole pictures (its own picture is about to be replaced).
 * @param {Storage} store
 */
function detach_dependents(store) {
	for (const dependent of [...store.dependents]) {
		const dependent_store = storage_of.get(dependent);
		if (!dependent_store) { continue; }
		if (dependent_store.packed && !dependent_store.raw) {
			const rebuilt = /** @type {{ image_data: ImageData }} */ (pixels_of(dependent));
			dependent_store.pending = [];
			const bytes = new Uint8Array(rebuilt.image_data.data.buffer, rebuilt.image_data.data.byteOffset, rebuilt.image_data.data.byteLength);
			dependent_store.packed = pako.deflate(bytes, { level: 1 });
		}
		drop_base(dependent, dependent_store);
	}
	store.dependents.clear();
}

/**
 * Notes what a step changed from its parent, if its parent's picture is at hand (it is, for a step just made).
 * @param {any} node
 * @param {Storage} store
 */
function note_change_from_parent(node, store) {
	const parent = node.parent;
	const parent_store = parent && storage_of.get(parent);
	if (!store.raw || !parent_store || !parent_store.raw) { return; }
	if (parent_store.width !== store.width || parent_store.height !== store.height || parent_store.colorSpace !== store.colorSpace) { return; }
	const depth = (parent_store.base ? parent_store.depth : 0) + 1;
	if (depth >= KEYFRAME_EVERY) { return; }
	store.base = parent;
	store.rect = pixel_dirty_rect(parent_store.raw.data, store.raw.data, store.width, store.height) || { x: 0, y: 0, width: 0, height: 0 };
	store.depth = depth;
	parent_store.dependents.add(node);
}

/**
 * Gives a history node an `image_data` property backed by this storage. Called by make_history_node().
 * @template {object} T
 * @param {T} node
 * @param {ImageData | null} image_data
 * @returns {T}
 */
export function install_history_image_storage(node, image_data) {
	/** @type {Storage} */
	const store = { raw: null, packed: null, width: 0, height: 0, colorSpace: undefined, pending: [], base: null, rect: null, depth: 0, dependents: new Set() };
	storage_of.set(node, store);
	Object.defineProperty(node, "image_data", {
		enumerable: true,
		configurable: true,
		get() {
			if (store.raw) {
				touch(node);
				return store.raw;
			}
			if (store.packed) {
				const rebuilt = /** @type {{ image_data: ImageData }} */ (pixels_of(node));
				store.raw = rebuilt.image_data;
				store.packed = null;
				store.pending = [];
				touch(node);
				return store.raw;
			}
			return null;
		},
		set(value) {
			if (store.dependents.size) { detach_dependents(store); }
			drop_base(node, store);
			const index = unpacked.indexOf(node);
			if (index !== -1) { unpacked.splice(index, 1); }
			store.packed = null;
			store.pending = [];
			store.raw = value || null;
			store.width = value ? value.width : 0;
			store.height = value ? value.height : 0;
			store.colorSpace = value ? value.colorSpace : undefined;
			if (value) {
				note_change_from_parent(node, store);
				touch(node);
			}
		},
	});
	if (image_data) {
		/** @type {any} */ (node).image_data = image_data;
	}
	return node;
}

/**
 * The size of a history node's picture, without unpacking it.
 * @param {object} node
 * @returns {{ width: number, height: number } | null}
 */
export function history_image_size(node) {
	const store = storage_of.get(node);
	if (store) {
		return store.raw || store.packed ? { width: store.width, height: store.height } : null;
	}
	const image_data = /** @type {any} */ (node).image_data;
	return image_data ? { width: image_data.width, height: image_data.height } : null;
}

/**
 * Overwrites a rectangle of a history node's picture (live editing: someone else's change is the truth for that
 * rectangle in every step). A packed step gets it when it's next unpacked.
 * @param {object} node
 * @param {number} x
 * @param {number} y
 * @param {number} width
 * @param {number} height
 * @param {Uint8ClampedArray} data - RGBA, width × height
 */
export function patch_history_image_data(node, x, y, width, height, data) {
	const store = storage_of.get(node);
	const patch = { x, y, width, height, data };
	if (store && store.packed) {
		// New pixels supersede any older patch entirely covered by this rectangle.
		// The caller shares one immutable patch buffer across all history nodes.
		store.pending = store.pending.filter((older) => !rect_contains(patch, older));
		store.pending.push(patch);
		const pending_bytes = store.pending.reduce((sum, item) => sum + item.data.byteLength, 0);
		if (store.pending.length > MAX_PENDING_PATCHES || pending_bytes > store.width * store.height * 8) {
			// Compact into an independent keyframe so pending patches cannot grow
			// indefinitely. Compute first, then replace state only on success.
			try {
				const rebuilt = pixels_of(node);
				if (rebuilt) {
					const packed = pako.deflate(rebuilt.image_data.data, { level: 1 });
					drop_base(node, store);
					store.packed = packed;
					store.pending = [];
				}
			} catch (error) { console.warn("Could not compact remote history patches", error); }
		}
		return;
	}
	// Do not touch the LRU while rebasing every node: this is not a user access.
	const image_data = store ? store.raw : /** @type {any} */ (node).image_data;
	if (image_data) { apply_patch(image_data, patch); }
	if (store && store.base && store.rect) { store.rect = union_rect(store.rect, patch); }
}

/**
 * For tests and the console: how many of these history nodes are packed, and how big they are.
 * `deltas` counts the packed steps holding only what they changed.
 * @param {object[]} nodes
 */
export function history_storage_stats(nodes) {
	let packed = 0, packed_bytes = 0, unpacked_bytes = 0, deltas = 0, pending_patches = 0;
	const raw_buffers = new Set();
	const pending_buffers = new Set();
	for (const node of nodes) {
		const store = storage_of.get(node);
		if (store?.packed) {
			packed++;
			packed_bytes += store.packed.byteLength;
			if (store.base) { deltas++; }
		}
		if (store?.raw && !raw_buffers.has(store.raw.data)) {
			raw_buffers.add(store.raw.data); unpacked_bytes += store.raw.data.byteLength;
		}
		for (const patch of store?.pending || []) { pending_patches++; pending_buffers.add(patch.data); }
	}
	const pending_bytes = [...pending_buffers].reduce((sum, data) => sum + data.byteLength, 0);
	return { nodes: nodes.length,
		unpacked: unpacked.length,
		packed,
		deltas,
		packed_bytes,
		unpacked_bytes,
		pending_patches,
		pending_bytes,
		raw_cache_bytes: raw_bytes(),
		raw_cache_soft_limit: KEEP_RAW_BYTES,
		raw_cache_hard_limit: MAX_RAW_BYTES };
}
