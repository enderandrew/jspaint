// @ts-check
// Paint inside another system: a build for one (scripts/build-w93.mjs) marks index.html with
// <meta name="jspaint-host" content="windows93">, and Paint leaves out what doesn't belong there:
// Firebase and the offline service worker (the host's own service worker serves its files).
// Native collaboration is selected independently by the multiplayer build marker.
//
// A host opens a file in Paint either way:
//   iframe.src = "…/jspaint/index.html?open=" + encodeURIComponent("/c/users/me/pictures/cat.jpg")
//   iframe.contentWindow.jspaint_open(file_or_blob_or_url, "cat.jpg")   // returns a Promise<boolean>
// A path (like /c/…) is read from the host's own origin; a File or Blob is opened as it is.
import { are_you_sure, open_from_file, save_as_prompt, show_error_message } from "./functions.js";
import { valid_paint_invite } from "./host-invite.js";
/* global file_name, saved */

/** The system this copy of Paint was built for ("windows93"), or "" for the web app itself. */
export const host_build = document.querySelector('meta[name="jspaint-host"]')?.getAttribute("content") || "";

/** Whether Extras › Multi-User is offered (not in a build for another system: no Firebase there). */
export const multiplayer_transport = document.querySelector('meta[name="jspaint-multiplayer"]')?.getAttribute("content") || (host_build ? "none" : "firebase");
export const native_multiplayer = multiplayer_transport === "websocket";
export const multi_user_available = native_multiplayer || (multiplayer_transport === "firebase" && host_build === "");

/** Whether Paint registers its offline service worker (not inside a host, whose own service worker serves files). */
export const offline_worker_available = host_build === "";

/**
 * Opens a picture (or any file Paint opens) from the host.
 * @param {Blob | File | string | URL} input - a File or Blob, or the address of one (a path is on this origin)
 * @param {string} [name] - its file name, for a Blob or an address without one
 * @param {any} [handle] - optional host-specific writable file handle
 * @returns {Promise<boolean>} whether the file was actually opened (false on failure or cancellation)
 */
async function jspaint_open(input, name, handle = undefined) {
	try {
		let file;
		// (by shape, not instanceof: a Blob made by the host page comes from another window, with its own Blob class)
		const blob_like = typeof input === "object" && input !== null && !(input instanceof URL) && typeof /** @type {any} */ (input).arrayBuffer === "function";
		if (blob_like) {
			const blob = /** @type {Blob} */ (input);
			const own_name = typeof /** @type {any} */ (blob).name === "string" ? /** @type {any} */ (blob).name : "";
			file = new File([await blob.arrayBuffer()], name || own_name || "untitled", { type: blob.type });
		} else {
			const url = new URL(String(input), location.origin);
			if (host_build === "windows93" && url.origin !== location.origin) { throw new Error("Host file URLs must be same-origin"); }
			const response = await fetch(url);
			if (!response.ok) { throw new Error(`HTTP ${response.status} for ${url.pathname}`); }
			const blob = await response.blob();
			let from_path = url.pathname.split("/").pop() || "";
			try { from_path = decodeURIComponent(from_path); } catch { /* malformed escape in filename */ }
			file = new File([blob], name || from_path || "untitled", { type: blob.type });
		}
		return await open_from_file(file, handle);
	} catch (error) {
		show_error_message(`Couldn't open ${name || (typeof input === "string" ? input : "the file")}.`, error);
		return false;
	}
}

const host_window = /** @type {any} */ (window);
let host_bridge = null;
let host_hidden = false;
let join_handler = null;

export function is_host_hidden() { return host_hidden || document.hidden; }

/** Register only when the native room client is actually installed. */
export function register_room_joiner(handler) {
	if (typeof handler !== "function") { throw new TypeError("Expected room join handler"); }
	join_handler = handler;
}
export async function jspaint_join(token) {
	if (!valid_paint_invite(token)) {
		show_error_message("Invalid Paint invitation.");
		return false;
	}
	if (!join_handler) {
		show_error_message("Paint collaboration is not available in this build yet.");
		return false;
	}
	try { return Boolean(await join_handler(token)); } catch { show_error_message("Could not join the Paint room."); return false; }
}

/** Install same-origin host hooks only after app.js has initialized its defaults. */
export function jspaint_connect_host(bridge) {
	if (host_build !== "windows93" || !bridge || bridge.version !== 1 || !host_window.systemHooks) { return false; }
	host_bridge = bridge;
	const hooks = host_window.systemHooks;
	const defaults = host_window.systemHookDefaults;
	hooks.showOpenFileDialog = async ({ formats }) => {
		const result = await bridge.pickOpen(formats);
		if (!result) { return { file: null, fileHandle: null }; }
		const file = new File([await result.blob.arrayBuffer()], result.name, { type: result.blob.type });
		return { file, fileHandle: result.handle };
	};
	hooks.showSaveFileDialog = async (options) => {
		// Preserve the exact format choice (BMP bit depth etc.) in Paint, then
		// use the host's virtual filesystem picker for the destination.
		let choice;
		try {
			choice = await save_as_prompt({ ...options, promptForName: false });
		} catch (error) {
			if (error?.name === "AbortError") { return; }
			throw error;
		}
		const format = options.formats.find((item) => item.formatID === choice.newFileFormatID);
		if (!format) { return; }
		const path = await bridge.pickSave(format, options.defaultFileName);
		if (!path) { return; }
		const extension = path.split(".").pop()?.toLowerCase();
		if (!format.extensions.includes(extension)) {
			show_error_message("The filename extension does not match the selected file format. Try Save As again.");
			return;
		}
		const blob = await options.getBlob(format.formatID);
		const handle = await bridge.write(path, blob);
		if (!handle) { return; }
		options.savedCallbackUnreliable?.({ newFileName: path.split("/").pop(), newFileFormatID: format.formatID, newFileHandle: handle, newBlob: blob });
	};
	hooks.writeBlobToHandle = async (handle, blob) => handle?.w93Path ?
		Boolean(await bridge.write(handle.w93Path, blob, handle)) : defaults.writeBlobToHandle(handle, blob);
	hooks.readBlobFromHandle = async (handle) => handle?.w93Path ?
		await bridge.read(handle.w93Path) : await defaults.readBlobFromHandle(handle);
	jspaint_report_title();
	return true;
}

export function jspaint_report_title() {
	if (host_bridge) { try { host_bridge.title(String(file_name), !saved); } catch { /* A closed host must not interrupt painting. */ } }
}
export function jspaint_set_host_visibility(hidden) {
	const changed = host_hidden !== Boolean(hidden);
	host_hidden = Boolean(hidden);
	if (changed) { window.dispatchEvent(new Event("jspaint-host-visibility")); }
}
/** A bounded backup flush; do not close the active session on minimize. */
export async function jspaint_flush() {
	const { flush_session_backup } = await import("./sessions.js");
	await flush_session_backup();
}
export function jspaint_before_close() {
	return new Promise((resolve) => {
		are_you_sure(() => {
			jspaint_flush().then(() => resolve(true), (error) => {
				show_error_message("Could not flush Paint's backup.", error);
				resolve(false);
			});
		}, () => resolve(false));
	});
}

Object.assign(host_window, { jspaint_open, jspaint_join, jspaint_connect_host, jspaint_report_title, jspaint_set_host_visibility, jspaint_flush, jspaint_before_close });


// ?open=<path or address>: opened once Paint has started
const launch_params = new URLSearchParams(location.search);
const open_param = launch_params.get("open");
const invite_param = launch_params.get("paint");
if (invite_param) {
	try {
		const url = new URL(location.href);
		url.searchParams.delete("paint");
		history.replaceState(history.state, "", url);
	} catch { /* file protocol */ }
}
if (open_param || invite_param) {
	const start = () => {
		setTimeout(() => {
			if (open_param) { void jspaint_open(open_param); } else { void jspaint_join(invite_param); }
		}, 0);
	};
	if (document.readyState === "complete") { start(); } else { window.addEventListener("load", start, { once: true }); }
}

export { jspaint_open };
