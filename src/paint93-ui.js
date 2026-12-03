/* global main_canvas, main_ctx, pointer_active, selection, textbox, root_history_node:writable, current_history_node:writable, undos, redos, history_node_to_cancel_to:writable, transparency:writable, saved:writable, selected_colors, tool_transparent_mode, $canvas_area, $status_area */
import { Paint93Client } from "./paint93-client.js";
import { capture_frame, frame_pixels, decode_rgba, encode_rgba } from "./paint93-replica.js";
import { valid_dimensions, tile_dimensions } from "./paint93-protocol.js";
import { valid_paint_invite, paint_invite_link } from "./host-invite.js";
import { host_build, is_host_hidden } from "./host.js";
import { $G, get_help_folder_icon } from "./helpers.js";
import { $DialogWindow } from "./$ToolWindow.js";
import { are_you_sure, make_history_node, reset_file, show_error_message, update_title, update_helper_layer } from "./functions.js";
import { acquire_scratch_canvas } from "./canvas-pool.js";
import { reset_history_image_cache } from "./history-storage.js";
import { capture_layers_sidecar } from "./layer-storage.js";
import { showMessageBox } from "./msgbox.js";
import { is_ai_mode_active } from "./ai-mode.js";
import { live_sync_state } from "./live-session.js";

const busy = () => Boolean(pointer_active || selection || textbox);
const valid_resume = (token) => typeof token === "string" && token.length === 66 && /^r_[0-9a-f]{64}$/.test(token);
function plain_bitmap() {
	if (is_ai_mode_active() || live_sync_state().room || capture_layers_sidecar()) {
		throw new Error("Paint93 shares bitmap pixels only. Finish AI Mode, leave site collaboration, and flatten or save layers before joining.");
	}
	if (!valid_dimensions(main_canvas.width, main_canvas.height)) { throw new Error("Paint93 supports canvases up to 2048 × 2048."); }
}
function read_frame() {
	plain_bitmap();
	return capture_frame(main_ctx.getImageData(0, 0, main_canvas.width, main_canvas.height));
}
// Canvas implementations can quantize RGB when storing partially transparent
// pixels. Compare against the local canvas representation, not unrenderable
// wire values, so remote semi-transparent tiles do not echo back endlessly.
function normalize_frame(frame, keys = [...frame.tiles.keys()]) {
	for (const key of keys) {
		const value = frame.tiles.get(key);
		if (!value) { continue; }
		const rect = tile_dimensions(key, frame.width, frame.height);
		const pixels = decode_rgba(value, rect.width * rect.height * 4);
		if (!pixels.some((v, i) => i % 4 === 3 && v !== 255)) { continue; }
		const lease = acquire_scratch_canvas(rect.width, rect.height);
		try {
			lease.ctx.putImageData(new ImageData(pixels, rect.width, rect.height), 0, 0);
			const normalized = lease.ctx.getImageData(0, 0, rect.width, rect.height).data;
			if (normalized.some((v) => v !== 0)) { frame.tiles.set(key, encode_rgba(normalized)); } else { frame.tiles.delete(key); }
		} finally { lease.release(); }
	}
	return frame;
}
function render_frame(frame) {
	const data = frame_pixels(frame);
	if (main_canvas.width !== frame.width || main_canvas.height !== frame.height) {
		main_canvas.width = frame.width; main_canvas.height = frame.height;
		main_ctx.disable_image_smoothing();
	}
	main_ctx.putImageData(new ImageData(data, frame.width, frame.height), 0, 0);
	transparency = data.some((v, i) => i % 4 === 3 && v !== 255);
	// Conservative policy: undo must not restore a pre-remote bitmap. Keep
	// local undo until a remote render, then establish a new baseline.
	reset_history_image_cache();
	undos.length = 0; redos.length = 0; history_node_to_cancel_to = null;
	current_history_node = root_history_node = make_history_node({
		name: "Paint93 synchronization",
		icon: get_help_folder_icon("p_database.png"),
		image_data: main_ctx.getImageData(0, 0, frame.width, frame.height),
		foreground_color: selected_colors.foreground,
		background_color: selected_colors.background,
		ternary_color: selected_colors.ternary,
		tool_transparent_mode,
	});
	saved = false; update_title();
	$canvas_area.trigger("resize"); update_helper_layer();
	$G.triggerHandler("history-update"); $G.triggerHandler("session-update");
}
export async function confirm_paint93_start(mode) {
	try { plain_bitmap(); } catch (error) { show_error_message(error.message); return false; }
	if (busy()) { show_error_message("Finish the current stroke, selection or text before entering a room."); return false; }
	const result = await showMessageBox({
		title: "Paint93 Collaboration",
		message: mode === "host" ?
			"Share the current bitmap with anyone who has the invitation? Remote edits reset the local undo history." :
			"Open a collaborative drawing? Your previous local document will be kept in a separate backup. Remote edits reset local undo history.",
		buttons: [{ label: "Continue", value: "yes", default: true }, { label: "Cancel", value: "no" }],
	});
	if (result !== "yes") { return false; }
	return mode === "host" ? true : new Promise((resolve) => are_you_sure(() => resolve(true), () => resolve(false)));
}

export function show_paint93_join(start) {
	const $w = $DialogWindow();
	$w.title("Join or Resume Paint Room");
	$w.$main.append($("<p>").text("Paste an invitation link, invitation code, or your private resume code."));
	const $input = $("<input>").attr({ type: "text", "aria-label": "Paint room code", autocomplete: "off", spellcheck: "false" }).css("width", "100%").appendTo($w.$main);
	$w.$Button("Join", () => {
		let token = String($input.val()).trim();
		try { token = new URL(token).searchParams.get("paint") || token; } catch { /* raw token */ }
		const mode = valid_paint_invite(token) ? "join" : valid_resume(token) ? "resume" : null;
		if (!mode) { show_error_message("Invalid Paint93 invitation or resume code."); return; }
		$w.close(); void start(mode, token);
	});
	$w.$Button("Cancel", () => $w.close());
	$w.center(); $input.focus();
}

function show_secret(title, description, value) {
	const $w = $DialogWindow();
	$w.title(title);
	$w.$main.append($("<p>").text(description));
	const $input = $("<input>").attr({ readonly: "", type: "text", "aria-label": title }).val(value).css("width", "100%").appendTo($w.$main);
	$w.$main.css({ width: "min(420px,70vw)" });
	$w.$Button("Copy", async () => {
		try { await navigator.clipboard.writeText(value); } catch { $input[0].focus(); $input[0].select(); }
	});
	$w.$Button("Close", () => $w.close()); $w.center();
	$input[0].focus(); $input[0].select();
}

export function create_paint93_room(mode, token, onLeave) {
	plain_bitmap();
	if (busy()) { throw new Error("Finish editing before connecting."); }
	if (mode === "join" && !valid_paint_invite(token) || mode === "resume" && !valid_resume(token)) { throw new Error("Invalid room code"); }
	const endpoint = new URL("/paint93/", location.origin);
	endpoint.protocol = location.protocol === "https:" ? "wss:" : "ws:";
	if (!["http:", "https:"].includes(location.protocol)) { throw new Error("Paint93 requires HTTP or HTTPS hosting."); }
	reset_file();
	if (mode === "blank") {
		main_ctx.fillStyle = "#fff"; main_ctx.fillRect(0, 0, main_canvas.width, main_canvas.height);
		render_frame(read_frame());
	}
	saved = false; update_title();
	const $indicator = $("<button>").attr({ type: "button", "aria-label": "Paint93 room status" }).addClass("status-field inset-shallow").text("Paint93: connecting").appendTo($status_area);
	const cursors = new Map();
	let state = "connecting", detail = "", count = 0, stopped = false, announced = false;
	let resolveStart;
	const started = new Promise((resolve) => { resolveStart = resolve; });
	const remove_cursor = (id) => { cursors.get(id)?.element.remove(); cursors.delete(id); };
	function update_positions() {
		const rect = main_canvas.getBoundingClientRect();
		for (const { element, cursor } of cursors.values()) {
			if (!cursor || is_host_hidden() || cursor.x >= main_canvas.width || cursor.y >= main_canvas.height) { element.hide(); continue; }
			element.css({ left: rect.left + cursor.x * rect.width / main_canvas.width, top: rect.top + cursor.y * rect.height / main_canvas.height }).show();
		}
	}
	function presence(msg) {
		const set_cursor = (id, cursor) => {
			if (typeof id !== "string" || !/^m_[a-f0-9]{24}$/.test(id) || id === client.member) { return; }
			if (cursor && (!Number.isInteger(cursor.x) || !Number.isInteger(cursor.y) || cursor.x < 0 || cursor.y < 0)) { return; }
			if (!cursors.has(id)) {
				if (cursors.size >= 8) { return; }
				const color = "hsl(" + (parseInt(id.slice(-4), 16) % 360) + " 85% 42%)";
				const element = $("<div>").text("➤").attr("aria-hidden", "true").css({ position: "fixed", pointerEvents: "none", zIndex: 5, color, fontSize: "18px", textShadow: "1px 1px white" }).appendTo(document.body);
				cursors.set(id, { element, cursor: null });
			}
			cursors.get(id).cursor = cursor;
		};
		if (msg.type === "presence_list" && Array.isArray(msg.members)) {
			const ids = new Set(msg.members.map((member) => member.id));
			for (const id of cursors.keys()) { if (!ids.has(id)) { remove_cursor(id); } }
			for (const member of msg.members.slice(0, 8)) { set_cursor(member.id, member.cursor); }
			count = msg.members.length;
		} else if (msg.type === "presence") { set_cursor(msg.member, msg.cursor); }
		update_positions();
	}
	const hello = mode === "host" || mode === "blank" ? { action: "create", width: main_canvas.width, height: main_canvas.height } :
		mode === "resume" ? { action: "resume", resume: token } : { action: "join", invite: token };
	const client = new Paint93Client({
		capture: read_frame,
		render: render_frame,
		normalize: normalize_frame,
		busy,
		presence,
		status(next, reason) {
			state = next; detail = reason;
			$indicator.text("Paint93: " + state).attr("title", reason || "Open room status");
			if (state === "paused") { resolveStart(false); show_error_message(reason + " Your local drawing has been kept. Use Room Status, Save As, Resync, or Leave Room."); }
		},
		ready() {
			resolveStart(true);
			if (!announced && mode !== "join" && mode !== "resume") {
				announced = true; room.invite();
			}
		},
	}, { endpoint: endpoint.href, hello });
	// Explicit resume on a fresh client still uses the supplied credential for reconnect.
	if (mode === "resume") { client.resume = token; }
	const move = (event) => {
		const rect = main_canvas.getBoundingClientRect();
		const x = Math.floor((event.clientX - rect.left) * main_canvas.width / rect.width);
		const y = Math.floor((event.clientY - rect.top) * main_canvas.height / rect.height);
		client.setCursor(!is_host_hidden() && x >= 0 && y >= 0 && x < main_canvas.width && y < main_canvas.height ? { x, y } : null);
	};
	const away = () => { client.setCursor(null); update_positions(); };
	const room = {
		start() {
			$G.on("session-update.paint93", () => client.markDirty());
			window.addEventListener("pointermove", move);
			window.addEventListener("blur", away);
			window.addEventListener("jspaint-host-visibility", away);
			document.addEventListener("visibilitychange", away);
			document.addEventListener("scroll", update_positions, true);
			window.addEventListener("resize", update_positions);
			$indicator.on("click", () => room.showStatus());
			client.start(); return started;
		},
		stop() {
			if (stopped) { return; } stopped = true;
			client.stop(); resolveStart(false);
			$G.off(".paint93"); $indicator.remove();
			window.removeEventListener("pointermove", move);
			window.removeEventListener("blur", away);
			window.removeEventListener("jspaint-host-visibility", away);
			document.removeEventListener("visibilitychange", away);
			document.removeEventListener("scroll", update_positions, true);
			window.removeEventListener("resize", update_positions);
			for (const id of cursors.keys()) { remove_cursor(id); }
		},
		async leave() {
			const result = await showMessageBox({ title: "Leave Paint Room", message: "Disconnect and keep the current local picture? Any unconfirmed edits may not be on the server.", buttons: [{ label: "Leave", value: "yes" }, { label: "Cancel", value: "no", default: true }] });
			if (result === "yes" && !stopped) { onLeave(); $G.triggerHandler("session-update"); }
		},
		invite() {
			if (!client.invite || !client.ready || client.initializing) { show_error_message("No shareable invitation is available yet. The original owner can provide one."); return; }
			show_secret("Paint Room Invitation", "Anyone with this link may edit the room. Share it only with intended collaborators.", paint_invite_link(client.invite, location.origin, host_build === "windows93", location.pathname));
		},
		showStatus() {
			const $w = $DialogWindow(); $w.title("Paint93 Room Status");
			$w.$main.append($("<p>").text("Connection: " + state + (detail ? " — " + detail : "")),
				$("<p>").text("Role: " + (client.role || "unknown") + "; connected participants: " + count),
				$("<p>").text("Applied revision: " + (client.base?.revision ?? "not loaded") + (client.pending ? "; edit awaiting confirmation" : "")),
				$("<p>").text("Bitmap-only collaboration. Remote changes reset undo history. Save a local copy before resyncing."));
			if (client.resume && client.paused) { $w.$Button("Reconnect (Keep Local Work)", () => { $w.close(); client.reconnect(); }); }
			if (client.resume) { $w.$Button("Private Resume Code...", () => { $w.close(); show_secret("Private Resume Code", "Keep this secret. It restores your participant identity, including owner permissions. Do not share it.", client.resume); }); }
			$w.$Button("Close", () => $w.close()); $w.center();
		},
		async resync() {
			if (!client.resume) { show_error_message("No reconnect credential is available. Leave and start again."); return; }
			const result = await showMessageBox({ title: "Resync Paint Room", message: "Discard local unsynchronized pixels and reload the server's drawing? Save As first if you want to keep your changes.", buttons: [{ label: "Discard and Reload", value: "yes" }, { label: "Cancel", value: "no", default: true }] });
			if (result === "yes" && !stopped) { client.resync(); }
		},
	};
	return room;
}
