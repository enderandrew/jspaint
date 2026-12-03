// @ts-check
// eslint-disable-next-line no-unused-vars
/* global current_history_node:writable, file_format:writable, file_name:writable, system_file_handle:writable */
// Autosave for the layers. JS Paint keeps a local backup of the bitmap (sessions.js: `image#<id>` in
// localStorage); stickers, text layers, and page elements live in a sidecar record, `layers#<id>`, so a
// reload brings them back too. The sidecar is in IndexedDB (sticker GIFs as Blobs): a page with a dozen
// GIFs is megabytes, which would blow localStorage's ~5 MB quota and take the bitmap's backup down with it.
// The page properties (background, the sections column) ride along: a reload must lay the sections out where they were.
// (Older sidecars in localStorage, with data URLs, are read once and moved over.)
// The sidecar is a convenience copy only — the document format is the page (collage-format.js).
import { restore_blocks, snapshot_blocks } from "./blocks.js";
import { $G } from "./helpers.js";
import { get_page_properties, set_page_properties } from "./page-properties.js";
import { load_settings } from "./site-publish.js";
import { localStore } from "./storage.js";
import { create_backup_queue } from "./backup-queue.js";
import { get_sticker_source, register_sticker_source, restore_stickers, snapshot_stickers } from "./stickers.js";
import { restore_text_layers, snapshot_text_layers } from "./text-layers.js";

const DB_NAME = "jspaint-site-builder";
const STORE = "layers";

/** @type {Promise<IDBDatabase> | null} */
let db_promise = null;

/** @returns {Promise<IDBDatabase>} */
function open_db() {
	if (!db_promise) {
		db_promise = new Promise((resolve, reject) => {
			if (typeof indexedDB === "undefined") {
				reject(new Error("IndexedDB is unavailable"));
				return;
			}
			const request = indexedDB.open(DB_NAME, 1);
			request.onupgradeneeded = () => {
				if (!request.result.objectStoreNames.contains(STORE)) {
					request.result.createObjectStore(STORE);
				}
			};
			request.onsuccess = () => { resolve(request.result); };
			request.onerror = () => { reject(request.error || new Error("Couldn't open IndexedDB")); };
			request.onblocked = () => { reject(new Error("IndexedDB is blocked")); };
		});
		db_promise.catch(() => { db_promise = null; });
	}
	return db_promise;
}

/**
 * @param {IDBTransactionMode} mode
 * @param {(store: IDBObjectStore) => IDBRequest} operate
 * @returns {Promise<any>}
 */
async function with_store(mode, operate) {
	const db = await open_db();
	return new Promise((resolve, reject) => {
		const transaction = db.transaction(STORE, mode);
		const request = operate(transaction.objectStore(STORE));
		transaction.oncomplete = () => { resolve(request.result); };
		request.onerror = () => { reject(request.error || new Error("IndexedDB request failed")); };
		transaction.onabort = () => { reject(transaction.error || new Error("IndexedDB transaction aborted")); };
	});
}

/** @param {string} session_id */
const sidecar_key = (session_id) => `layers#${session_id}`;
/** @param {string} session_id */
const backup_key = (session_id) => `image#${session_id}`;

// ---- the picture's backup (sessions.js): a PNG blob here rather than a data URL in localStorage, whose ~5 MB fills up ----

/** @param {string} session_id @param {Blob} blob */
async function put_backup_image(session_id, blob) {
	await with_store("readwrite", (store) => store.put({ version: 1, saved: Date.now(), blob }, backup_key(session_id)));
}
/** @param {string} session_id @returns {Promise<Blob | null>} */
async function get_backup_image(session_id) {
	const record = await with_store("readonly", (store) => store.get(backup_key(session_id)));
	return record && record.blob instanceof Blob ? record.blob : null;
}
/** @param {string} session_id */
async function remove_backup_image(session_id) {
	await with_store("readwrite", (store) => store.delete(backup_key(session_id)));
}
/** Every backed-up picture, newest first. @returns {Promise<{ session_id: string, saved: number, blob: Blob }[]>} */
async function list_backup_images() {
	const keys = /** @type {IDBValidKey[]} */ (await with_store("readonly", (store) => store.getAllKeys()));
	const backups = [];
	for (const key of keys) {
		if (typeof key !== "string" || !key.startsWith("image#")) { continue; }
		const record = await with_store("readonly", (store) => store.get(key));
		if (record && record.blob instanceof Blob) { backups.push({ session_id: key.slice("image#".length), saved: Number(record.saved) || 0, blob: record.blob }); }
	}
	return backups.sort((a, b) => b.saved - a.saved);
}

/**
 * @param {Blob} blob
 * @returns {Promise<string>}
 */
function blob_to_data_url(blob) {
	return new Promise((resolve, reject) => {
		const reader = new FileReader();
		reader.onload = () => { resolve(/** @type {string} */(reader.result)); };
		reader.onerror = () => { reject(reader.error); };
		reader.readAsDataURL(blob);
	});
}

/**
 * Captures an immutable snapshot of the current layers (null when there are none).
 */
function capture_layers_sidecar() {
	const stickers = snapshot_stickers();
	const text_layers = snapshot_text_layers();
	const blocks = snapshot_blocks();
	// Which page of which site this document is (so a reload can rejoin its live room and Save goes back there).
	// (whose page: the handle's own site — set when the page was opened or saved — not whatever site is current now)
	const site_page = system_file_handle && typeof system_file_handle === "object" && typeof system_file_handle.site_page === "string" ? {
		site: system_file_handle.guest?.site || system_file_handle.site || load_settings().site,
		page: system_file_handle.site_page,
		guest: system_file_handle.guest || null,
		fresh: !!system_file_handle.fresh,
		copy_of: typeof system_file_handle.copy_of === "string" ? system_file_handle.copy_of : "",
	} : null;
	const page_properties = get_page_properties();
	const has_page_properties = Object.values(page_properties).some((value) => value !== "" && value !== 0);
	if (stickers.length === 0 && text_layers.length === 0 && blocks.length === 0 && !site_page && !has_page_properties) {
		return null;
	}
	const sticker_records = [];
	for (const snapshot of stickers) {
		const source = get_sticker_source(snapshot.source_id);
		if (!source) { continue; }
		sticker_records.push({ ...snapshot, blob: source.blob, path: source.path || "" });
	}
	return structuredClone({ version: 4, stickers: sticker_records, text_layers, blocks, site_page, page_properties });
}

/** Legacy layer-only writer, retained for compatibility with existing callers. */
async function save_layers_sidecar(session_id, callback = (_error = undefined) => {}) {
	const key = sidecar_key(session_id);
	const snapshot = capture_layers_sidecar();
	if (!snapshot) {
		try { await remove_layers_sidecar(session_id, true); callback(); }
		catch (error) { callback(error); }
		return;
	}
	const { stickers: sticker_records, text_layers, blocks, site_page, page_properties } = snapshot;
	try {
		await with_store("readwrite", (store) => store.put({ ...snapshot, saved: Date.now() }, key));
		try {
			localStorage.removeItem(key); // an old data-URL sidecar, if any, is superseded
		} catch (_error) { /* ignore */ }
		callback();
	} catch (error) {
		// No IndexedDB (or it failed): fall back to localStorage with data URLs, as before.
		window.console?.warn("Layer autosave: IndexedDB failed, using localStorage:", error);
		try {
			const records = [];
			for (const record of sticker_records) {
				records.push({ ...record, blob: undefined, data_url: await blob_to_data_url(record.blob) });
			}
			localStore.set(key, JSON.stringify({ version: 2, stickers: records, text_layers, blocks, site_page, page_properties }), (ls_error) => callback(ls_error));
		} catch (ls_error) {
			callback(ls_error);
		}
	}
}

/**
 * Restores layers saved by save_layers_sidecar, as part of the loaded state (not a history step).
 * @param {string} session_id
 * @returns {Promise<void>}
 */
async function restore_layers_sidecar(session_id, is_current = () => true, captured_data = undefined) {
	const key = sidecar_key(session_id);
	/** @type {{ stickers?: any[], text_layers?: TextLayerSnapshot[], blocks?: BlockSnapshot[], site_page?: { site: string, page: string, guest?: { site: string, key: string } | null, fresh?: boolean, copy_of?: string } | null, page_properties?: Partial<import("./page-properties.js").PageProperties> } | null} */
	let data = captured_data;
	if (captured_data === undefined) {
		try { data = await with_store("readonly", (store) => store.get(key)); }
		catch (_error) { /* no IndexedDB */ }
	}
	if (captured_data === undefined && !data) {
		try {
			const json = localStorage.getItem(key);
			if (json) {
				data = JSON.parse(JSON.parse(json)); // localStore JSON-encodes the string it's given
			}
		} catch (_error) {
			try {
				data = JSON.parse(localStorage.getItem(key) || "null");
			} catch (_error2) { /* nothing usable */ }
		}
	}
	if (!data || !is_current()) { return; }
	try {
		/** @type {StickerSnapshot[]} */
		const sticker_snapshots = [];
		for (const record of data.stickers || []) {
			const blob = record.blob instanceof Blob ? record.blob : await (await fetch(record.data_url)).blob();
			if (!is_current()) { return; }
			const source = await register_sticker_source(blob, { path: typeof record.path === "string" ? record.path : "" });
			if (!is_current()) { return; }
			const snapshot = { ...record, source_id: source.id };
			delete snapshot.blob;
			delete snapshot.data_url;
			delete snapshot.path;
			sticker_snapshots.push(snapshot);
		}
		if (!is_current()) { return; }
		if (data.page_properties && typeof data.page_properties === "object") {
			set_page_properties(data.page_properties, false); // before the blocks: the sections stack in the column this describes
		}
		restore_blocks(data.blocks || []);
		restore_stickers(sticker_snapshots);
		restore_text_layers(data.text_layers || []);
		current_history_node.blocks = snapshot_blocks();
		current_history_node.stickers = snapshot_stickers();
		current_history_node.text_layers = snapshot_text_layers();
		// Whose page: a guest's, one of the signed-in site's — or a fresh page that isn't on a site yet (the starter page; a
		// save may be waiting for it after a sign-in)
		if (data.site_page && data.site_page.page && data.site_page.copy_of) {
			// A copy of someone's page stays a copy (Save asks before replacing your own page of that name; no room)
			system_file_handle = { site_page: data.site_page.page, copy_of: data.site_page.copy_of };
			file_name = data.site_page.page;
			file_format = "text/html";
			$G.triggerHandler("site-settings-changed");
		} else if (data.site_page && data.site_page.page && (data.site_page.guest || data.site_page.fresh || data.site_page.site === load_settings().site)) {
			system_file_handle = { site_page: data.site_page.page, ...(data.site_page.site ? { site: data.site_page.site } : {}), ...(data.site_page.guest ? { guest: data.site_page.guest } : {}), ...(data.site_page.fresh ? { fresh: true } : {}) }; // (fresh: a new page still asks before replacing one of that name)
			file_name = data.site_page.page;
			file_format = "text/html";
			$G.triggerHandler("site-page-restored", [{ page: data.site_page.page }]);
		}
		// LocalSession migrates the complete bitmap/layers pair on its next backup.
	} catch (error) {
		window.console?.warn("Couldn't restore layers from local storage:", error);
	}
}

/** @param {string} session_id */
function remove_layers_sidecar(session_id, strict = false) {
	const key = sidecar_key(session_id);
	try {
		localStorage.removeItem(key);
	} catch (_error) { /* ignore */ }
	const deleting = with_store("readwrite", (store) => store.delete(key));
	return strict ? deleting : deleting.catch(() => {});
}


// LocalSession owns the whole document backup. Each job captures its immutable data
// before queueing; reads and deletes share the queue so a rapid reopen sees the last write.
const backup_queue = create_backup_queue();

/** Decode old localStorage strings as well as atomic fallback records. */
function local_record(key) {
	const raw = localStorage.getItem(key);
	if (raw === null) { return null; }
	try {
		const value = JSON.parse(raw);
		if (typeof value === "string" && value.startsWith("{")) {
			try { return JSON.parse(value); } catch { /* legacy image URI */ }
		}
		return value;
	} catch {
		return raw;
	}
}

function clear_legacy(session_id) {
	try {
		localStorage.removeItem(backup_key(session_id));
		localStorage.removeItem(sidecar_key(session_id));
	} catch { /* IndexedDB already committed */ }
}

/** @param {IDBDatabase} db @param {string} session_id */
function read_pair(db, session_id) {
	return new Promise((resolve, reject) => {
		const tx = db.transaction(STORE, "readonly");
		const store = tx.objectStore(STORE);
		const picture = store.get(backup_key(session_id));
		const layers = store.get(sidecar_key(session_id));
		tx.oncomplete = () => resolve({ picture: picture.result, layers: layers.result });
		tx.onabort = () => reject(tx.error || new Error("Backup read aborted"));
	});
}

/** @param {IDBDatabase} db @param {string} session_id @param {Blob} blob @param {string} fingerprint @param {any} layers @param {number} saved */
function write_pair(db, session_id, blob, fingerprint, layers, saved) {
	return new Promise((resolve, reject) => {
		const tx = db.transaction(STORE, "readwrite");
		const store = tx.objectStore(STORE);
		const picture = store.get(backup_key(session_id));
		tx.oncomplete = () => resolve(undefined);
		tx.onabort = () => reject(tx.error || new Error("Backup write aborted"));
		picture.onsuccess = () => {
			try {
				// Preserve the existing layer-only optimization; a failed write never
				// advances the persisted fingerprint.
				if (!(picture.result?.blob instanceof Blob) || picture.result.fingerprint !== fingerprint) {
					store.put({ version: 1, saved, fingerprint, blob }, backup_key(session_id));
				}
				if (layers) { store.put({ ...layers, saved }, sidecar_key(session_id)); }
				else { store.delete(sidecar_key(session_id)); }
			} catch (error) {
				tx.abort();
				reject(error);
			}
		};
	});
}

/** Capture the bitmap promise immediately; enqueue the commit in request order. */
function save_document_backup(session_id, bitmap, fingerprint, layers) {
	const saved = Date.now();
	// An encoding can finish (or reject) before earlier writes complete.
	const ready = Promise.resolve(bitmap).then(blob => ({ blob, error: null }), error => ({ blob: null, error }));
	return backup_queue.run(session_id, async () => {
		const { blob, error } = await ready;
		if (error) { throw error; }
		if (!(blob instanceof Blob)) { throw new Error("Could not encode backup bitmap"); }
		let db;
		try { db = await open_db(); }
		catch {
			// Only fall back if the DB cannot be opened. A failed transaction must
			// leave the previous committed document intact, not create two histories.
			const data = layers ? { ...layers, stickers: await Promise.all(layers.stickers.map(async sticker => {
				const { blob: source, ...rest } = sticker;
				return { ...rest, data_url: await blob_to_data_url(source) };
			})) } : null;
			const uri = await blob_to_data_url(blob);
			localStorage.setItem(backup_key(session_id), JSON.stringify({ document_backup: 1, saved, fingerprint, uri, layers: data }));
			try { localStorage.removeItem(sidecar_key(session_id)); } catch { /* superseded */ }
			return;
		}
		await write_pair(db, session_id, blob, fingerprint, layers, saved);
		clear_legacy(session_id);
	});
}

/** Read both records in one transaction, including legacy and localStorage backups. */
function read_document_backup(session_id) {
	return backup_queue.run(session_id, async () => {
		let pair;
		let db_error;
		let db;
		try { db = await open_db(); }
		catch (error) { db_error = error; }
		// A failed read of an opened database is not evidence that it is empty.
		if (db) { pair = await read_pair(db, session_id); }
		let legacy;
		try { legacy = local_record(backup_key(session_id)); }
		catch (error) { if (!pair) { throw db_error || error; } }
		if (legacy?.document_backup === 1 && typeof legacy.uri === "string" &&
			(!pair?.picture || legacy.saved >= Math.max(pair.picture.saved || 0, pair.layers?.saved || 0))) {
			return { uri: legacy.uri, layers: legacy.layers || null, migrate: true };
		}
		if (pair?.picture?.blob instanceof Blob) {
			let layers = pair.layers || null;
			// Older versions could store a sidecar in localStorage even when the bitmap was in IDB.
			if (!layers && !pair.picture.fingerprint) {
				try { layers = local_record(sidecar_key(session_id)); } catch { /* optional legacy layers */ }
			}
			return { blob: pair.picture.blob, layers, migrate: !pair.picture.fingerprint };
		}
		if (typeof legacy === "string" && legacy) {
			let layers = pair?.layers || null;
			if (!layers) { try { layers = local_record(sidecar_key(session_id)); } catch { /* optional legacy layers */ } }
			return { uri: legacy, layers, migrate: true };
		}
		return null;
	});
}

/** Delete bitmap and sidecar together, after any already-enqueued writes. */
function remove_document_backup(session_id) {
	return backup_queue.run(session_id, async () => {
		let db;
		try { db = await open_db(); }
		catch {
			localStorage.removeItem(backup_key(session_id));
			localStorage.removeItem(sidecar_key(session_id));
			return;
		}
		await new Promise((resolve, reject) => {
			const tx = db.transaction(STORE, "readwrite");
			const store = tx.objectStore(STORE);
			tx.oncomplete = () => resolve(undefined);
			tx.onabort = () => reject(tx.error || new Error("Backup deletion aborted"));
			store.delete(backup_key(session_id));
			store.delete(sidecar_key(session_id));
		});
		clear_legacy(session_id);
	});
}

export { capture_layers_sidecar, read_document_backup, save_document_backup, remove_document_backup, get_backup_image, list_backup_images, put_backup_image, remove_backup_image, remove_layers_sidecar, restore_layers_sidecar, save_layers_sidecar };
