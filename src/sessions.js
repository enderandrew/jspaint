// @ts-check
// eslint-disable-next-line no-unused-vars
/* global file_name:writable */
/* global $app, $canvas_area, localize, magnification, main_canvas, main_ctx, redos, transparency, undos */
import { $DialogWindow } from "./$ToolWindow.js";
// import { localize } from "./app-localization.js";
import { change_url_param, get_uris, load_image_from_uri, open_from_image_info, read_image_file, redo, reset_file, show_error_message, show_resource_load_error_message, undo, undoable, update_title } from "./functions.js";
import { $G, E, debounce, get_help_folder_icon, image_data_match, is_discord_embed, make_canvas, to_canvas_coords } from "./helpers.js";
import { changed_tiles, copy_tile_pixels, decode_tile, decode_tile_pixels, encode_tile, pixels_fingerprint, tile_differs, tile_for_key, tiles_of } from "./tile-sync.js";
import { map_bounded } from "./dirty-regions.js";
import { storage_quota_exceeded } from "./manage-storage.js";
import { showMessageBox } from "./msgbox.js";
import { capture_layers_sidecar, read_document_backup, save_document_backup, restore_layers_sidecar } from "./layer-storage.js";
import { begin_loading } from "./loading-veil.js";
import { multi_user_available, native_multiplayer, register_room_joiner } from "./host.js";
import { create_paint93_room, show_paint93_join, confirm_paint93_start } from "./paint93-ui.js";

const log = (...args) => {
	window.console?.log(...args);
};

// @TODO: keep other data in addition to the image data
// such as the file_name and other state
// (maybe even whether it's considered saved? idk about that)
// I could have the image in one storage slot and the state in another

const match_threshold = 1; // 1 is just enough for a workaround for Brave browser's farbling: https://github.com/1j01/jspaint/issues/184
const canvas_has_any_apparent_image_data = (image_data) =>
	// AI Mode's blank canvas is transparent on purpose (ai-mode.js), so it isn't data loss
	$("body").hasClass("ai-mode") || transparency ||
	image_data.data.some((v) => v > match_threshold);

let $recovery_window;
function show_recovery_window(no_longer_blank) {
	$recovery_window?.close();
	const $w = $recovery_window = $DialogWindow();
	$w.on("close", () => {
		$recovery_window = null;
	});
	$w.title("Recover Document");
	let backup_impossible = false;
	try { window.localStorage.getItem("bogus test key"); } catch (_error) { backup_impossible = true; }
	// TODO: get rid of this invasive dialog https://github.com/1j01/jspaint/issues/325
	// It appears when it shouldn't, in basic scenarios like Ctrl+A in a transparent document,
	// and it gets bigger once you edit the document, which feels... almost aggressive.
	// That said, I've made it more compact and delineated the expanded section with a horizontal rule,
	// so it doesn't feel as much like it's changed out from under you and you have to re-read it.
	$w.$main.append($(`
		<p>Woah! The canvas became empty.</p>
		<p>If this was on purpose, please ignore this message.</p>
		<p>
			If the canvas was cleared due to memory usage,<br>
			click Undo to recover the document.
		</p>
		<!--<p>Remember to save with <b>File > Save</b>!</p>-->
		${backup_impossible ?
			"<p><b>Note:</b> No automatic backup is possible unless you enable Cookies in your browser.</p>" :
			(
				no_longer_blank ?
					`<hr>
					<p style="opacity: 0.8; font-size: 0.9em;">
						Auto-save is paused while this dialog is open.
					</p>
					<p style="opacity: 0.8; font-size: 0.9em;">
						(See <b>File &gt; Manage Storage</b> to view backups.)
					</p>` :
					""
			)
		}
	`));

	const $undo = $w.$Button("Undo", () => {
		undo();
	});
	const $redo = $w.$Button("Redo", () => {
		redo();
	});
	const update_buttons_disabled = () => {
		$undo.prop("disabled", undos.length < 1);
		$redo.prop("disabled", redos.length < 1);
	};
	$G.on("session-update.session-hook", update_buttons_disabled);
	update_buttons_disabled();

	$w.$Button(localize("Close"), () => {
		$w.close();
	});
	$w.center();

	$w.find("button:enabled").focus();
}

let last_undos_length = undos.length;
function handle_data_loss(image_data) {
	const window_is_open = $recovery_window && !$recovery_window.closed;
	let save_paused = false;
	if (!canvas_has_any_apparent_image_data(image_data)) {
		if (!window_is_open) {
			show_recovery_window();
		}
		save_paused = true;
	} else if (window_is_open) {
		if (undos.length > last_undos_length) {
			show_recovery_window(true);
		}
		save_paused = true;
	}
	last_undos_length = undos.length;
	return save_paused;
}

class LocalSession {
	constructor(session_id, fresh = false) {
		this.id = session_id;
		this.ended = false;
		this.restoring = true;
		this.restore_failed = false;
		this.backup_pending = false;
		const ls_key = `image#${session_id}`;
		log(`Local storage key: ${ls_key}`);
		// save image to storage
		/** The last backup write, to await before leaving the page (flush_session_backup). @type {Promise<void>} */
		this.last_backup = Promise.resolve();
		/** Reuse the encoded bitmap for layer-only changes. */
		let last_fingerprint = "";
		/** @type {Promise<Blob> | null} */
		let last_bitmap = null;
		let warned = false;
		this.save_image_to_storage_immediately = () => {
			if (this.ended || this.restore_failed) { return; }
			if (this.restoring) { this.backup_pending = true; return; }
			try {
				// One readback for the recovery check and fingerprint.
				const pixels = main_ctx.getImageData(0, 0, main_canvas.width, main_canvas.height);
				if (handle_data_loss(pixels)) { return; }
				const fingerprint = pixels_fingerprint(pixels);
				const layers = capture_layers_sidecar();
				if (!last_bitmap || fingerprint !== last_fingerprint) {
					// HTMLCanvasElement.toBlob takes its bitmap snapshot when called.
					last_bitmap = new Promise((resolve, reject) => {
						main_canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error("Could not encode canvas")), "image/png");
					});
					last_fingerprint = fingerprint;
				}
				const bitmap = last_bitmap;
				this.last_backup = save_document_backup(session_id, bitmap, fingerprint, layers).then(() => {
					warned = false;
				}, (error) => {
					if (last_bitmap === bitmap) { last_bitmap = null; last_fingerprint = ""; }
					if (this.ended) { log("Backup failed for closed session", error); return; }
					if (!warned) {
						warned = true;
						if (error?.name === "QuotaExceededError") { storage_quota_exceeded(); } else { show_error_message("Automatic backup failed. Save your picture manually.", error); }
					}
				});
			} catch (error) {
				if (!warned) { warned = true; show_error_message("Automatic backup failed. Save your picture manually.", error); }
			}
		};
		this.save_image_to_storage_soon = debounce(this.save_image_to_storage_immediately, 100);
		// While the picture and its layers come back, the canvas area shows "Loading…" rather than a blank page
		const finish_loading = begin_loading();
		const loaded = () => {
			if (!this.restoring) { return; }
			this.restoring = false;
			finish_loading();
			if (!this.ended && this.backup_pending) {
				this.backup_pending = false;
				this.save_image_to_storage_soon();
			}
		};
		this.finish_loading = loaded;
		const is_current = () => !this.ended;
		/** @param {ImageInfo} info */
		const open_backup = (info, backup) => {
			if (!is_current()) { return; }
			open_from_image_info(info, () => {
				restore_layers_sidecar(session_id, is_current, backup.layers).finally(() => {
					loaded();
					if (is_current() && backup.migrate) { this.save_image_to_storage_soon(); }
				});
			}, loaded, true, true, is_current);
		};
		if (fresh) { loaded(); this.save_image_to_storage_soon(); } else read_document_backup(session_id).then((backup) => {
			if (!is_current()) { return; }
			if (!backup) {
				loaded();
				this.save_image_to_storage_soon();
				return;
			}
			if (backup.blob) {
				read_image_file(backup.blob, (error, info) => {
					if (!is_current()) { return; }
					if (error) {
						this.restore_failed = true;
						loaded();
						show_error_message("Failed to open automatic backup. Save to a new document to preserve the old backup.", error);
						return;
					}
					open_backup(info, backup);
				});
			} else {
				load_image_from_uri(backup.uri).then((info) => {
					if (is_current()) { open_backup(info, backup); }
				}, (error) => {
					if (!is_current()) { return; }
					this.restore_failed = true;
					loaded();
					show_error_message("Failed to open automatic backup. Save to a new document to preserve the old backup.", error);
				});
			}
		}, (error) => {
			if (!is_current()) { return; }
			this.restore_failed = true;
			loaded();
			show_error_message("Failed to retrieve automatic backup. Save to a new document to preserve the old backup.", error);
		});
		$G.on("session-update.session-hook", () => {
			this.save_image_to_storage_soon();
		});
	}
	end() {
		if (this.ended) { return; }
		this.save_image_to_storage_soon.cancel();
		if (!this.restoring) { this.save_image_to_storage_immediately(); }
		this.ended = true;
		this.finish_loading();
		// Remove session-related hooks
		$G.off(".session-hook");
	}
}


// The user ID is not persistent
// A person can enter a session multiple times,
// and is always given a new user ID
let user_id;
// @TODO: I could make the color persistent, though.
// You could still have multiple cursors and they would just be the same color.
// There could also be an option to change your color

// The data in this object is stored in the server when you enter a session
// It is (supposed to be) removed when you leave
const user = {
	// Cursor status
	cursor: {
		// cursor position in canvas coordinates
		x: 0,
		y: 0,
		// whether the user is elsewhere, such as in another tab
		away: true,
	},
	// Currently selected tool (@TODO)
	tool: localize("Pencil"),
	// Color components
	hue: ~~(Math.random() * 360),
	saturation: ~~(Math.random() * 50) + 50,
	lightness: ~~(Math.random() * 40) + 50,
};

// The main cursor color
user.color = `hsla(${user.hue}, ${user.saturation}%, ${user.lightness}%, 1)`;
// Unused
user.color_transparent = `hsla(${user.hue}, ${user.saturation}%, ${user.lightness}%, 0.5)`;
// (@TODO) The color (that may be) used in the toolbar indicating to other users it is selected by this user
user.color_desaturated = `hsla(${user.hue}, ${~~(user.saturation * 0.4)}%, ${user.lightness}%, 0.8)`;


// Multi-user sessions (Extras › Multi-User, or #session:<name> in the address) go through a Firebase Realtime
// Database. This is the project upstream JS Paint uses (jspaint.app); a fork with its own audience should make its
// own (free) Firebase project, with a Realtime Database, and put its web app config here. The database URL also
// has to be allowed by the Content-Security-Policy in index.html (script-src, for the SDK's long-polling fallback).
const FIREBASE_CONFIG = {
	databaseURL: "https://paintjs-d1db9-default-rtdb.firebaseio.com",
	apiKey: "AIzaSyBDEIkCJ4Z61HXRrC26uq2d8qBH-BUitRY",
	authDomain: "paintjs-d1db9.firebaseapp.com",
	projectId: "paintjs-d1db9",
	storageBucket: "paintjs-d1db9.firebasestorage.app",
	messagingSenderId: "1050791728126",
	appId: "1:1050791728126:web:d3d90f7fa44867ad89e6af",
	measurementId: "G-4XF7KPW21Q",
};

// The image used for other people's cursors
const cursor_image = new Image();
cursor_image.src = "images/cursors/default.png";


/**
 * The picture as tiles, shared by the online sessions (tile-sync.js): works out which tiles changed since they
 * were last sent or received, and puts tiles someone else sent on the canvas as one "Sync Session" step.
 * Each session only moves the tiles: FirebaseSession through its database, RESTSession through the Discord
 * activity's server (discord-activity/packages/server/src/rooms.ts).
 */
function make_tiled_picture(is_current = () => true) {
	/** The picture as it was last sent or received, to find what changed. @type {ImageData | null} */
	let synced = null;
	/** Each tile's PNG as last sent or received, so the echo of our own change isn't taken for someone else's. @type {Record<string, string>} */
	let known_tiles = {};
	const canvas_image_data = () => main_ctx.getImageData(0, 0, main_canvas.width, main_canvas.height);
	const picture = {
		/** Whether the session's picture has arrived (until then, the canvas isn't it, and nothing is sent). */
		loaded: false,
		/** Set while a "Sync Session" step is being made, so it isn't sent back. */
		applying: false,
		/** The whole picture, to send: a new session, or a new size. @returns {{ width: number, height: number, tiles: Record<string, string> }} */
		whole(image_data = canvas_image_data()) {
			known_tiles = {};
			for (const tile of tiles_of(image_data.width, image_data.height)) {
				known_tiles[tile.key] = encode_tile(image_data, tile);
			}
			synced = image_data;
			return { width: image_data.width, height: image_data.height, tiles: { ...known_tiles } };
		},
		/**
		 * What to send since last time: the whole picture (when its size changed), the tiles that changed, or null.
		 * @returns {{ whole: boolean, width: number, height: number, tiles: Record<string, string> } | null}
		 */
		changes(image_data = canvas_image_data()) {
			if (!picture.loaded) { return null; }
			if (!synced || synced.width !== image_data.width || synced.height !== image_data.height) {
				return { whole: true, ...picture.whole(image_data) };
			}
			/** @type {Record<string, string>} */
			const tiles = {};
			for (const tile of changed_tiles(synced, image_data)) {
				const uri = encode_tile(image_data, tile);
				if (known_tiles[tile.key] === uri) { continue; }
				known_tiles[tile.key] = uri;
				tiles[tile.key] = uri;
			}
			synced = image_data;
			return Object.keys(tiles).length ? { whole: false, width: image_data.width, height: image_data.height, tiles } : null;
		},
		/** Forget what was sent, so the next changes() sends the whole picture (the other end lost it). */
		resend_whole() {
			synced = null;
		},
		/**
		 * Puts what someone else sent on the canvas, as one "Sync Session" step.
		 * @param {(ctx: CanvasRenderingContext2D) => void} draw
		 */
		apply(draw) {
			picture.applying = true;
			try {
				undoable({
					name: "Sync Session",
					icon: get_help_folder_icon("p_database.png"),
				}, () => {
					draw(main_ctx);
					$canvas_area.trigger("resize");
				});
			} finally {
				picture.applying = false;
			}
		},
		/**
		 * Takes tiles that arrived. `whole`: these are all of the picture's tiles (a missing one is transparent);
		 * otherwise just tiles that may have changed. Tiles that are what we last sent or received are skipped.
		 * @param {{ width: number, height: number, tiles: Record<string, string> }} received
		 * @param {boolean} whole
		 */
		async receive({ width, height, tiles }, whole) {
			const resized = width !== main_canvas.width || height !== main_canvas.height || !synced;
			const replace = whole || resized;
			const incoming = Object.entries(tiles)
				.map(([key, uri]) => ({ tile: tile_for_key(key, width, height), uri }))
				.filter(({ tile, uri }) => tile && typeof uri === "string" && (replace || known_tiles[tile.key] !== uri));
			if (!incoming.length && !replace) { picture.loaded = true; return; }
			// Decode at most eight PNGs at once, and retain only their small pixel buffers.
			const patches = await map_bounded(incoming, 8, ({ tile, uri }) => decode_tile_pixels(uri, tile));
			if (!is_current()) { return; }
			if (replace) {
				const all = make_canvas(width, height);
				incoming.forEach(({ tile }, i) => all.ctx.putImageData(patches[i], tile.x, tile.y));
				const after = all.ctx.getImageData(0, 0, width, height);
				if (main_canvas.width !== width || main_canvas.height !== height ||
					!image_data_match(canvas_image_data(), after, 0)) {
					picture.apply((ctx) => { /** @type {any} */ (ctx).copy(all); });
				}
				synced = after;
				known_tiles = {};
			} else {
				// Recheck after asynchronous decoding: a local resize invalidates
				// the coordinate system of a partial update.
				if (main_canvas.width !== width || main_canvas.height !== height ||
					!synced || synced.width !== width || synced.height !== height) {
					throw new Error("Canvas resized while receiving tiles");
				}
				const changed = incoming.map(({ tile }, i) => ({ tile, pixels: patches[i] }))
					.filter(({ tile, pixels }) => tile_differs(main_ctx, tile, pixels));
				if (changed.length) {
					picture.apply((ctx) => {
						for (const { tile, pixels } of changed) { ctx.putImageData(pixels, tile.x, tile.y); }
					});
				}
				// Advance just the received tiles, preserving unsent local changes elsewhere.
				incoming.forEach(({ tile }, i) => copy_tile_pixels(synced, tile, patches[i]));
			}
			incoming.forEach(({ tile, uri }) => { known_tiles[tile.key] = uri; });
			picture.loaded = true;
		},
		/** Opens a picture from one PNG of all of it (a Firebase session saved before tiles). @param {string} uri */
		async receive_one_image(uri) {
			const img = await decode_tile(uri);
			if (!is_current()) { return; }
			const test_canvas = make_canvas(img);
			if (!image_data_match(test_canvas.ctx.getImageData(0, 0, test_canvas.width, test_canvas.height), canvas_image_data(), 5)) {
				picture.apply((ctx) => { /** @type {any} */ (ctx).copy(img); });
			}
			picture.loaded = true;
		},
	};
	return picture;
}

class FirebaseSession {
	constructor(session_id) {
		this.id = session_id;
		this._fb_listeners = [];
		this.ended = false;

		file_name = `[Loading ${this.id}]`;
		update_title();
		const on_firebase_loaded = () => {
			if (this.ended) { return; }
			file_name = `[${this.id}]`;
			update_title();
			this.start();
		};
		if (!FirebaseSession.fb_root) {
			// The Firebase SDK (lib/firebase/) loads the first time a multi-user session starts: the app, then the database.
			const load_script = (src) => new Promise((resolve, reject) => {
				const script = document.createElement("script");
				script.addEventListener("load", resolve);
				script.addEventListener("error", () => reject(new Error(`Failed to load ${src}`)));
				script.src = src;
				document.head.appendChild(script);
			});
			load_script("lib/firebase/firebase-app-compat.js")
				.then(() => load_script("lib/firebase/firebase-database-compat.js"))
				.then(() => {
					const app = firebase.apps.length ? firebase.app() : firebase.initializeApp(FIREBASE_CONFIG);
					FirebaseSession.fb_root = app.database().ref("/");
					on_firebase_loaded();
				}, (error) => {
					if (this.ended) { return; }
					log(error);
					show_error_message("Failed to load Firebase; the document will not load, and changes will not be saved.");
					file_name = `[Failed to load ${this.id}]`;
					update_title();
				});
		} else {
			on_firebase_loaded();
		}
	}
	start() {
		// @TODO: how do you actually detect if it's failing???
		const link = `${location.origin}${location.pathname}#session:${encodeURIComponent(this.id)}`;
		const $message = $(E("div")).append(
			$(E("p")).append("You're in the multi-user session ", $(E("b")).text(this.id), "."),
			$(E("p")).text("To draw together, others can open this link, or choose Extras › Multi-User › Join Session and enter the session name:"),
			$(E("p")).append($(E("input")).addClass("inset-deep multi-user-link").attr({ readonly: "", "aria-label": "Link to this session", value: link }).css({ width: "100%", boxSizing: "border-box" })),
			$(E("p")).text("The document may not load. Changes may not save. Multi-user sessions are public: anyone with the name can see and change the picture."),
		);
		showMessageBox({
			title: "Multi-User",
			messageHTML: $message[0].innerHTML,
		});
		// "<p>The document may not load. Changes may not save. If it does save, it's public. There is no security.</p>"// +
		// "<p>I haven't found a way to detect Firebase quota limits being exceeded, " +
		// "so for now I'm showing this message regardless of whether it's working.</p>" +
		// "<p>If you're interested in using multiuser mode, please thumbs-up " +
		// "<a href='https://github.com/1j01/jspaint/issues/68'>this issue</a> to show interest, and/or subscribe for updates.</p>"

		// Wrap the Firebase API because they don't
		// provide a great way to clean up event listeners
		const _fb_on = (fb, event_type, callback, error_callback) => {
			this._fb_listeners.push({ fb, event_type, callback, error_callback });
			fb.on(event_type, callback, error_callback);
		};
		// Get Firebase references
		this.fb = FirebaseSession.fb_root.child(this.id);
		this.fb_users = this.fb.child("users");
		if (user_id) {
			this.fb_user = this.fb_users.child(user_id);
		} else {
			this.fb_user = this.fb_users.push();
			user_id = this.fb_user.key;
		}
		// Remove the user from the session when they disconnect
		this.fb_user.onDisconnect().remove();
		// Make the user present in the session
		this.fb_user.set(user);
		// @TODO: Execute the above two lines when .info/connected
		// For each existing and new user
		_fb_on(this.fb_users, "child_added", (snap) => {
			// Is this you?
			if (snap.key === user_id) {
				// You already have a cursor.
				return;
			}
			// Get the Firebase reference for this user
			const fb_other_user = snap.ref;
			// Get the user object stored on the server
			let other_user = snap.val();
			// @TODO: display other cursor types?
			// @TODO: display pointer button state?
			// @TODO: display selections
			const cursor_canvas = make_canvas(32, 32);
			// Make the cursor element
			const $cursor = $(cursor_canvas).addClass("user-cursor").appendTo($app);
			$cursor.css({
				display: "none",
				position: "absolute",
				left: 0,
				top: 0,
				opacity: 0,
				zIndex: 5, // @#: z-index
				pointerEvents: "none",
				transition: "opacity 0.5s",
			});
			// When the cursor data changes
			_fb_on(fb_other_user, "value", (snap) => {
				other_user = snap.val();
				// If the user has left
				if (other_user == null) {
					// Remove the cursor element
					$cursor.remove();
				} else {
					// Draw the cursor
					const draw_cursor = () => {
						cursor_canvas.width = cursor_image.width;
						cursor_canvas.height = cursor_image.height;
						const cursor_ctx = cursor_canvas.ctx;
						cursor_ctx.fillStyle = other_user.color;
						cursor_ctx.fillRect(0, 0, cursor_canvas.width, cursor_canvas.height);
						cursor_ctx.globalCompositeOperation = "multiply";
						cursor_ctx.drawImage(cursor_image, 0, 0);
						cursor_ctx.globalCompositeOperation = "destination-atop";
						cursor_ctx.drawImage(cursor_image, 0, 0);
					};
					if (cursor_image.complete) {
						draw_cursor();
					} else {
						$(cursor_image).one("load", draw_cursor);
					}
					// Update the cursor element
					const canvas_rect = window.canvas_bounding_client_rect;
					$cursor.css({
						display: "block",
						position: "absolute",
						left: canvas_rect.left + magnification * other_user.cursor.x,
						top: canvas_rect.top + magnification * other_user.cursor.y,
						opacity: 1 - other_user.cursor.away,
					});
				}
			});
		});
		// The picture is kept as tiles (tile-sync.js): <session>/picture = { width, height, tiles: { "<column>_<row>": PNG } }.
		// A change sends only the tiles it touched, in one update; someone else's change arrives as those tiles too.
		// (It used to be one PNG of the whole picture, <session>/data, sent in full on every change; a session that
		// still has one is opened from it, then moved to tiles.)
		this.fb_picture = this.fb.child("picture");
		const picture = make_tiled_picture(() => !this.ended);
		/** Sends the whole picture: a new session, a different size, or moving off the old format. */
		const write_whole_picture = () => {
			log("Write the whole picture to Firebase");
			this.fb_picture.set(picture.whole());
		};
		this.write_canvas_to_database_immediately = () => {
			if (!picture.loaded) { return; } // (until the session's picture is here, the canvas isn't it)
			const pixels = main_ctx.getImageData(0, 0, main_canvas.width, main_canvas.height);
			if (handle_data_loss(pixels)) { return; }
			const changes = picture.changes(pixels);
			if (!changes) {
				log("(Don't write canvas data to Firebase; it hasn't changed)");
			} else if (changes.whole) {
				log("Write the whole picture to Firebase");
				this.fb_picture.set({ width: changes.width, height: changes.height, tiles: changes.tiles });
			} else {
				log(`Write ${Object.keys(changes.tiles).length} changed tile(s) to Firebase`);
				/** @type {Record<string, string>} */
				const update = {};
				for (const [key, uri] of Object.entries(changes.tiles)) { update[`tiles/${key}`] = uri; }
				this.fb_picture.update(update);
			}
		};
		this.write_canvas_to_database_soon = debounce(this.write_canvas_to_database_immediately, 100);
		$G.on("session-update.session-hook", () => {
			if (picture.applying) {
				log("(Ignore session-update from Sync Session undoable)");
				return;
			}
			this.write_canvas_to_database_soon();
		});
		const failed_to_load = (error) => {
			if (this.ended) { return; }
			show_error_message("Failed to retrieve data from Firebase. The document will not load, and changes will not be saved.", error);
			file_name = `[Failed to load ${this.id}]`;
			update_title();
		};
		/** @param {{ width?: number, height?: number, tiles?: Record<string, string> } | null} value */
		const receive_picture = async (value) => {
			if (this.ended) { return; }
			if (!value || !value.tiles || !(value.width > 0) || !(value.height > 0)) {
				if (picture.loaded) { return; } // (someone cleared it mid-session; what's here is sent with the next change)
				// No tiles yet: a new session (send this picture), or one saved before tiles (one big PNG at <session>/data)
				const old = await this.fb.child("data").once("value").then((snap) => snap.val(), () => null);
				if (this.ended) { return; }
				if (typeof old === "string" && old.startsWith("data:image/")) {
					await picture.receive_one_image(old);
					if (this.ended) { return; }
					write_whole_picture();
					this.fb.child("data").remove();
				} else {
					picture.loaded = true;
					write_whole_picture();
				}
				return;
			}
			// (the value is all of the tiles; only the ones that differ from what we have are drawn)
			await picture.receive({ width: value.width, height: value.height, tiles: value.tiles }, false);
		};
		// One at a time, in order (each waits for its tiles to decode)
		let receiving = Promise.resolve();
		_fb_on(this.fb_picture, "value", (snap) => {
			const value = snap.val();
			receiving = receiving.then(() => receive_picture(value)).catch((error) => {
				log(error);
				failed_to_load(error);
			});
		}, failed_to_load);
		// Update the cursor status (at most every 50 ms: a write per pointermove was dozens a second)
		let cursor_timer = 0;
		/** @type {{ x: number, y: number } | null} */
		let cursor_pending = null;
		const send_cursor = () => {
			cursor_timer = 0;
			if (!cursor_pending || this.ended) { return; }
			this.fb_user.child("cursor").update({ ...cursor_pending, away: false });
			cursor_pending = null;
			cursor_timer = window.setTimeout(send_cursor, 50);
		};
		$G.on("pointermove.session-hook", (e) => {
			const m = to_canvas_coords(e);
			cursor_pending = { x: m.x, y: m.y };
			if (!cursor_timer) { send_cursor(); }
		});
		$G.on("blur.session-hook", () => {
			this.fb_user.child("cursor").update({
				away: true,
			});
		});
		// @FIXME: the cursor can come back from "away" via a pointer event
		// while the window is blurred and stay there when the user goes away
		// maybe replace "away" with a timestamp of activity and then
		// clients can decide whether a given cursor should be visible

		/*
		const debug_event = (e, synthetic) => {
			// const label = synthetic ? "(synthetic)" : "(normal)";
			// window.console?.debug?.debug(e.type, label);
		};

		$canvas_area.on("pointerdown.session-hook", "*", (e, synthetic) => {
			debug_event(e, synthetic);
			if (synthetic) { return; }

			pointer_operations = [e];
			const pointermove = (e, synthetic) => {
				debug_event(e, synthetic);
				if (synthetic) { return; }

				pointer_operations.push(e);
			};
			$G.on("pointermove.session-hook", pointermove);
			$G.one("pointerup.session-hook", (e, synthetic) => {
				debug_event(e, synthetic);
				if (synthetic) { return; }

				$G.off("pointermove.session-hook", pointermove);
			});
		});
		*/
	}
	end() {
		if (this.ended) { return; }
		this.ended = true;
		this.write_canvas_to_database_soon?.cancel();
		this.write_canvas_to_database_immediately?.();
		// Remove session-related hooks
		$G.off(".session-hook");
		// $canvas_area.off("pointerdown.session-hook");
		// Remove collected Firebase event listeners
		this._fb_listeners.forEach(({ fb, event_type, callback, _error_callback }) => {
			log(`Remove listener for ${fb.toString()} .on ${event_type}`);
			fb.off(event_type, callback);
		});
		this._fb_listeners.length = 0;
		// Remove the user from the session
		this.fb_user?.remove().catch(log);
		// Remove any cursor elements
		$app.find(".user-cursor").remove();
		// Reset to "untitled"
		reset_file();
	}
}

/**
 * fb_root is the root reference for the Firebase Realtime Database
 * @memberof FirebaseSession
 * @type {any} - @TODO: install types for Firebase or ditch Firebase
 */
FirebaseSession.fb_root = null;


// class WebSocketSession {
// 	constructor(session_id) {
// 		this.id = session_id;
// 		this._listeners = [];

// 		// this.ws = new WebSocket(`wss://${location.host}/api/sessions/${this.id}`);
// 		this.ws = new WebSocket(`ws://${location.host}/api/session`);

// 		file_name = `[${this.id}]`;
// 		update_title();
// 		this.start();
// 	}
// 	start() {
// 		this.ws.addEventListener("open", () => {
// 			this.ws.send(JSON.stringify({
// 				type: "join",
// 				user,
// 				session_id: this.id,
// 			}));
// 		});

// 		this.ws.addEventListener("message", e => {
// 			const data = JSON.parse(e.data);
// 			if (data.type === "image") {
// 				// TODO: transfer as binary data
// 				const img = new Image();
// 				img.onload = () => {
// 					undoable({
// 						name: "Sync Session",
// 						icon: get_help_folder_icon("p_database.png"),
// 					}, () => {
// 						main_ctx.copy(img);
// 						$canvas_area.trigger("resize");
// 					});
// 				};
// 				img.src = data.uri;
// 			} else if (data.type === "cursor") {
// 				const cursor_canvas = make_canvas(32, 32);
// 				const $cursor = $(cursor_canvas).addClass("user-cursor").appendTo($app);
// 				$cursor.css({
// 					display: "none",
// 					position: "absolute",
// 					left: 0,
// 					top: 0,
// 					opacity: 0,
// 					zIndex: 5, // @#: z-index
// 					pointerEvents: "none",
// 					transition: "opacity 0.5s",
// 				});
// 				const draw_cursor = () => {
// 					cursor_canvas.width = cursor_image.width;
// 					cursor_canvas.height = cursor_image.height;
// 					const cursor_ctx = cursor_canvas.ctx;
// 					cursor_ctx.fillStyle = data.color;
// 					cursor_ctx.fillRect(0, 0, cursor_canvas.width, cursor_canvas.height);
// 					cursor_ctx.globalCompositeOperation = "multiply";
// 					cursor_ctx.drawImage(cursor_image, 0, 0);
// 					cursor_ctx.globalCompositeOperation = "destination-atop";
// 					cursor_ctx.drawImage(cursor_image, 0, 0);
// 				};
// 				if (cursor_image.complete) {
// 					draw_cursor();
// 				}
// 				else {
// 					$(cursor_image).one("load", draw_cursor);
// 				}
// 				// Update the cursor element
// 				const canvas_rect = window.canvas_bounding_client_rect;
// 				$cursor.css({
// 					display: "block",
// 					position: "absolute",
// 					left: canvas_rect.left + magnification * data.x,
// 					top: canvas_rect.top + magnification * data.y,
// 					opacity: 1 - data.away,
// 				});
// 			} else {
// 				console.warn("Unknown message type", data.type);
// 			}
// 		});


// 		// // For each existing and new user
// 		// _fb_on(this.fb_users, "child_added", snap => {
// 		// 	// Is this you?
// 		// 	if (snap.key === user_id) {
// 		// 		// You already have a cursor.
// 		// 		return;
// 		// 	}
// 		// 	// Get the Firebase reference for this user
// 		// 	const fb_other_user = snap.ref;
// 		// 	// Get the user object stored on the server
// 		// 	let other_user = snap.val();
// 		// 	// @TODO: display other cursor types?
// 		// 	// @TODO: display pointer button state?
// 		// 	// @TODO: display selections
// 		// 	const cursor_canvas = make_canvas(32, 32);
// 		// 	// Make the cursor element
// 		// 	const $cursor = $(cursor_canvas).addClass("user-cursor").appendTo($app);
// 		// 	$cursor.css({
// 		// 		display: "none",
// 		// 		position: "absolute",
// 		// 		left: 0,
// 		// 		top: 0,
// 		// 		opacity: 0,
// 		// 		zIndex: 5, // @#: z-index
// 		// 		pointerEvents: "none",
// 		// 		transition: "opacity 0.5s",
// 		// 	});
// 		// 	// When the cursor data changes
// 		// 	_fb_on(fb_other_user, "value", snap => {
// 		// 		other_user = snap.val();
// 		// 		// If the user has left
// 		// 		if (other_user == null) {
// 		// 			// Remove the cursor element
// 		// 			$cursor.remove();
// 		// 		}
// 		// 		else {
// 		// 			// Draw the cursor
// 		// 			const draw_cursor = () => {
// 		// 				cursor_canvas.width = cursor_image.width;
// 		// 				cursor_canvas.height = cursor_image.height;
// 		// 				const cursor_ctx = cursor_canvas.ctx;
// 		// 				cursor_ctx.fillStyle = other_user.color;
// 		// 				cursor_ctx.fillRect(0, 0, cursor_canvas.width, cursor_canvas.height);
// 		// 				cursor_ctx.globalCompositeOperation = "multiply";
// 		// 				cursor_ctx.drawImage(cursor_image, 0, 0);
// 		// 				cursor_ctx.globalCompositeOperation = "destination-atop";
// 		// 				cursor_ctx.drawImage(cursor_image, 0, 0);
// 		// 			};
// 		// 			if (cursor_image.complete) {
// 		// 				draw_cursor();
// 		// 			}
// 		// 			else {
// 		// 				$(cursor_image).one("load", draw_cursor);
// 		// 			}
// 		// 			// Update the cursor element
// 		// 			const canvas_rect = window.canvas_bounding_client_rect;
// 		// $cursor.css({
// 		// 				display: "block",
// 		// 				position: "absolute",
// 		// 				left: canvas_rect.left + magnification * other_user.cursor.x,
// 		// 				top: canvas_rect.top + magnification * other_user.cursor.y,
// 		// 				opacity: 1 - other_user.cursor.away,
// 		// 			});
// 		// 		}
// 		// 	});
// 		// });
// 		// let previous_uri;
// 		// // let pointer_operations = []; // the multiplayer syncing stuff is a can of worms, so this is disabled
// 		// this.write_canvas_to_database_immediately = () => {
// 		// 	const save_paused = handle_data_loss();
// 		// 	if (save_paused) {
// 		// 		return;
// 		// 	}
// 		// 	// Sync the data from this client to the server (one-way)
// 		// 	const uri = main_canvas.toDataURL();
// 		// 	if (previous_uri !== uri) {
// 		// 		// log("clear pointer operations to set data", pointer_operations);
// 		// 		// pointer_operations = [];
// 		// 		log("Write canvas data to Firebase");
// 		// 		this.fb_data.set(uri);
// 		// 		previous_uri = uri;
// 		// 	}
// 		// 	else {
// 		// 		log("(Don't write canvas data to Firebase; it hasn't changed)");
// 		// 	}
// 		// };
// 		// this.write_canvas_to_database_soon = debounce(this.write_canvas_to_database_immediately, 100);
// 		// let ignore_session_update = false;
// 		// $G.on("session-update.session-hook", () => {
// 		// 	if (ignore_session_update) {
// 		// 		log("(Ignore session-update from Sync Session undoable)");
// 		// 		return;
// 		// 	}
// 		// 	this.write_canvas_to_database_soon();
// 		// });
// 		// // Any time we change or receive the image data
// 		// _fb_on(this.fb_data, "value", snap => {
// 		// 	log("Firebase data update");
// 		// 	const uri = snap.val();
// 		// 	if (uri == null) {
// 		// 		// If there's no value at the data location, this is a new session
// 		// 		// Sync the current data to it
// 		// 		this.write_canvas_to_database_soon();
// 		// 	}
// 		// 	else {
// 		// 		previous_uri = uri;
// 		// 		// Load the new image data
// 		// 		const img = new Image();
// 		// 		img.onload = () => {
// 		// 			// Cancel any in-progress pointer operations
// 		// 			// if (pointer_operations.length) {
// 		// 			// 	$G.triggerHandler("pointerup", "cancel");
// 		// 			// }

// 		// 			const test_canvas = make_canvas(img);
// 		// 			const image_data_remote = test_canvas.ctx.getImageData(0, 0, test_canvas.width, test_canvas.height);
// 		// 			const image_data_local = main_ctx.getImageData(0, 0, main_canvas.width, main_canvas.height);

// 		// 			if (!image_data_match(image_data_remote, image_data_local, 5)) {
// 		// 				ignore_session_update = true;
// 		// 				undoable({
// 		// 					name: "Sync Session",
// 		// 					icon: get_help_folder_icon("p_database.png"),
// 		// 				}, () => {
// 		// 					// Write the image data to the canvas
// 		// 					main_ctx.copy(img);
// 		// 					$canvas_area.trigger("resize");
// 		// 				});
// 		// 				ignore_session_update = false;
// 		// 			}
// 		// 		};
// 		// 		img.src = uri;
// 		// 	}
// 		// }, error => {
// 		// 	show_error_message("Failed to retrieve data from Firebase. The document will not load, and changes will not be saved.", error);
// 		// 	file_name = `[Failed to load ${this.id}]`;
// 		// 	update_title();
// 		// });
// 		// // Update the cursor status
// 		// $G.on("pointermove.session-hook", e => {
// 		// 	const m = to_canvas_coords(e);
// 		// 	this.fb_user.child("cursor").update({
// 		// 		x: m.x,
// 		// 		y: m.y,
// 		// 		away: false,
// 		// 	});
// 		// });
// 		// $G.on("blur.session-hook", () => {
// 		// 	this.fb_user.child("cursor").update({
// 		// 		away: true,
// 		// 	});
// 		// });
// 		// @FIXME: the cursor can come back from "away" via a pointer event
// 		// while the window is blurred and stay there when the user goes away
// 		// maybe replace "away" with a timestamp of activity and then
// 		// clients can decide whether a given cursor should be visible
// 	}
// 	end() {
// 		// Skip debounce and save immediately
// 		this.write_canvas_to_database_soon.cancel();
// 		this.write_canvas_to_database_immediately();
// 		// Remove session-related hooks
// 		$G.off(".session-hook");
// 		// $canvas_area.off("pointerdown.session-hook");
// 		// Remove collected Firebase event listeners
// 		this._fb_listeners.forEach(({ fb, event_type, callback, _error_callback }) => {
// 			log(`Remove listener for ${fb.toString()} .on ${event_type}`);
// 			fb.off(event_type, callback);
// 		});
// 		this._fb_listeners.length = 0;
// 		// Remove the user from the session
// 		this.fb_user.remove();
// 		// Remove any cursor elements
// 		$app.find(".user-cursor").remove();
// 		// Reset to "untitled"
// 		reset_file();
// 	}
// }


class RESTSession {
	// The Discord activity's rooms (discord-activity/packages/server/src/rooms.ts), as tiles like FirebaseSession:
	// a change sends only the tiles it touched (PATCH), and a long-polling GET brings only the tiles that changed
	// since the version we have. (It used to upload the whole picture on every change and download it every second.)
	constructor(session_id) {
		this.id = session_id;
		this.url = `/api/rooms/${encodeURIComponent(session_id)}/picture`;
		this.picture = make_tiled_picture(() => !this.ended);
		/** The room's version we're up to. */
		this.version = 0;
		this.ended = false;
		/** @type {AbortController | null} */
		this.poll_abort = null;
		/** Sends go one at a time, in order. */
		this.sending = Promise.resolve();

		file_name = `[Loading ${this.id}]`;
		update_title();
		this.start();
	}
	/** @param {"PUT" | "PATCH"} method @param {{ width: number, height: number, tiles: Record<string, string> }} body */
	async _send(method, body) {
		const response = await fetch(this.url, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
		if (response.status === 409) {
			// The room was replaced or resized meanwhile (or forgotten): send all of ours
			this.picture.resend_whole();
			this._write_canvas_to_server_soon();
			return;
		}
		if (!response.ok) { throw new Error(`HTTP ${response.status}`); }
	}
	_write_canvas_to_server_immediately() {
		if (!this.picture.loaded) { return; }
		const pixels = main_ctx.getImageData(0, 0, main_canvas.width, main_canvas.height);
		if (handle_data_loss(pixels)) { return; }
		const changes = this.picture.changes(pixels);
		if (!changes) {
			log("(Don't write canvas data to server; it hasn't changed)");
			return;
		}
		log(changes.whole ? "Write the whole picture to the server" : `Write ${Object.keys(changes.tiles).length} changed tile(s) to the server`);
		const { whole, ...body } = changes;
		this.sending = this.sending.then(() => this._send(whole ? "PUT" : "PATCH", body)).catch((error) => {
			log(error);
			this.picture.resend_whole(); // (it may not have arrived: send it all next time)
		});
	}
	start() {
		this._write_canvas_to_server_soon = debounce(() => this._write_canvas_to_server_immediately(), 100);
		$G.on("session-update.session-hook", () => {
			if (this.picture.applying) {
				log("(Ignore session-update from Sync Session undoable)");
				return;
			}
			this._write_canvas_to_server_soon();
		});
		this._poll();
	}
	async _poll() {
		let failures = 0;
		while (!this.ended) {
			this.poll_abort = new AbortController();
			try {
				const wait = this.picture.loaded ? "&wait=1" : "";
				const response = await fetch(`${this.url}?since=${this.version}${wait}`, { signal: this.poll_abort.signal, cache: "no-store" });
				if (this.ended) { return; }
				const update = response.status === 200 ? await response.json() : null;
				if (this.ended) { return; }
				if (update && update.empty) {
					// A new room: ours is its picture
					if (!this.picture.loaded) {
						this.picture.loaded = true;
						this.picture.resend_whole();
						this._write_canvas_to_server_immediately();
					}
					await new Promise((resolve) => { setTimeout(resolve, 1000); });
				} else if (update) {
					await this.picture.receive(update, update.whole);
					if (this.ended) { return; }
					this.version = update.version;
				} else if (response.status !== 204) {
					throw new Error(`HTTP ${response.status}`);
				}
				if (failures) {
					failures = 0;
				}
				if (this.ended) { return; }
				file_name = `[${this.id}]`;
				update_title();
			} catch (error) {
				if (this.ended) { return; }
				failures++;
				log("Polling the room failed", error);
				if (failures === 3) {
					show_error_message("Lost the connection to the server. Trying again…", error);
				}
				await new Promise((resolve) => { setTimeout(resolve, Math.min(30000, 1000 * 2 ** failures)); });
			}
		}
	}
	end() {
		if (this.ended) { return; }
		this.ended = true;
		this.poll_abort?.abort();
		// Skip debounce and save immediately
		this._write_canvas_to_server_soon.cancel();
		this._write_canvas_to_server_immediately();
		// Remove session-related hooks
		$G.off(".session-hook");
		// Remove any cursor elements
		$app.find(".user-cursor").remove();
		// Reset to "untitled"
		reset_file();
	}
}


// Handle the starting, switching, and ending of sessions from the location.hash

let current_session;
let native_room = null;
let starting_native = false;
let fresh_session_id = null;
const stop_native_room = () => {
	if (native_room) { const room = native_room; native_room = null; room.stop(); }
};
const end_current_session = () => {
	stop_native_room();
	if (current_session) {
		log("Ending current session");
		current_session.end();
		current_session = null;
	}
};
const generate_session_id = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) => byte.toString(16).padStart(2, "0")).join("");
const update_session_from_location_hash = () => {
	const session_match = location.hash.match(/^#?(?:.*,)?(session|local):(.*)$/i);
	const load_from_url_match = location.hash.match(/^#?(?:.*,)?(load):(.*)$/i);
	if (session_match) {
		const local = session_match[1].toLowerCase() === "local";
		const session_id = session_match[2];
		let decoded_session_id;
		try { decoded_session_id = decodeURIComponent(session_id); } catch { show_error_message("Invalid session ID encoding."); return; }
		if (session_id === "") {
			log("Invalid session ID; session ID cannot be empty");
			end_current_session();
		} else if (!local && session_id.match(/[./[\]#$]/)) {
			log("Session ID is not a valid Firebase location; it cannot contain any of ./[]#$");
			end_current_session();
		} else if (!decoded_session_id.match(/^[-0-9A-Za-z\u00c0-\u00d6\u00d8-\u00f6\u00f8-\u02af\u1d00-\u1d25\u1d62-\u1d65\u1d6b-\u1d77\u1d79-\u1d9a\u1e00-\u1eff\u2090-\u2094\u2184-\u2184\u2488-\u2490\u271d-\u271d\u2c60-\u2c7c\u2c7e-\u2c7f\ua722-\ua76f\ua771-\ua787\ua78b-\ua78c\ua7fb-\ua7ff\ufb00-\ufb06]+$/) || decoded_session_id.length > 200) {
			log("Invalid session ID; it must consist of 'alphanumeric-esque' characters");
			end_current_session();
		} else if (
			current_session && current_session.id === session_id &&
			local === (current_session instanceof LocalSession)
		) {
			log("Hash changed but the session ID and session type are the same");
		} else {
			// @TODO: Ask if you want to save before starting a new session
			end_current_session();
			let online_session_implementation = is_discord_embed ? "RESTSession" : "FirebaseSession";
			try {
				online_session_implementation = localStorage["online_session_implementation"] || online_session_implementation;
			} catch (_error) {
				// ignore, as this is only for development
			}
			if (!local && (!multi_user_available || native_multiplayer)) {
				show_error_message(native_multiplayer ? "Legacy session names are not supported here. Use Extras > Multi-User > Join Paint Room." : "Multi-user sessions are unavailable in this build.");
				change_url_param("local", generate_session_id(), { replace_history_state: true });
				return;
			}
			if (local) {
				// (a build for another system has no multi-user sessions: a #session: address is a document kept here)
				log(`Starting a new LocalSession, ID: ${session_id}`);
				current_session = new LocalSession(session_id, session_id === fresh_session_id);
			} else if (online_session_implementation === "RESTSession") {
				// log(`Starting a new WebSocketSession, ID: ${session_id}`);
				// current_session = new WebSocketSession(session_id);
				log(`Starting a new RESTSession, ID: ${session_id}`);
				current_session = new RESTSession(session_id);
			} else if (online_session_implementation === "FirebaseSession") {
				log(`Starting a new FirebaseSession, ID: ${session_id}`);
				current_session = new FirebaseSession(session_id);
			} else {
				show_error_message(`Invalid online session implementation '${online_session_implementation}'`);
				current_session = new LocalSession(session_id);
			}
		}
	} else if (load_from_url_match) {
		let url;
		try { url = decodeURIComponent(load_from_url_match[2]); } catch { show_error_message("Invalid image URL encoding."); return; }

		const uris = get_uris(url);
		if (uris.length === 0) {
			show_error_message("Invalid URL to load (after #load: in the address bar). It must include a protocol (https:// or http://)");
			return;
		}

		log("Switching to new session from #load: URL (to #local: URL with session ID)");
		// Note: could use into_existing_session=false on open_from_image_info instead of creating the new session beforehand
		end_current_session();
		change_url_param("local", generate_session_id());

		const target_session = current_session;
		const is_current = () => Boolean(target_session) && current_session === target_session;
		load_image_from_uri(url).then((info) => {
			if (is_current()) { open_from_image_info(info, null, null, true, true, is_current); }
		}, (error) => { if (is_current()) { show_resource_load_error_message(error); } });

	} else {
		log("No session ID in hash");
		const old_hash = location.hash;
		end_current_session();
		change_url_param("local", generate_session_id(), { replace_history_state: true });
		log("After replaceState:", location.hash);
		if (old_hash === location.hash) {
			// e.g. on Wayback Machine
			show_error_message("Autosave is disabled. Failed to update URL to start session.");
		} else {
			update_session_from_location_hash();
		}
	}
};

$G.on("hashchange popstate change-url-params", (e) => {
	log(e.type, location.hash);
	update_session_from_location_hash();
});

const new_local_session = () => {
	end_current_session();
	log("Changing URL to start new session...");
	const id = generate_session_id();
	fresh_session_id = id;
	try { change_url_param("local", id); } finally { fresh_session_id = null; }
};

async function start_native_room(mode, token) {
	if (!native_multiplayer || is_discord_embed || starting_native || native_room ||
		!(current_session instanceof LocalSession)) {
		show_error_message("Finish loading or leave the current session before joining Paint93.");
		return false;
	}
	starting_native = true;
	const previous = current_session;
	try {
		// A direct invite can arrive before asynchronous local restoration completes.
		const deadline = Date.now() + 15000;
		while (Date.now() < deadline) {
			if (previous !== current_session || !previous.restoring) { break; }
			await new Promise((resolve) => setTimeout(resolve, 100));
		}
		if (previous !== current_session || previous.restoring) { return false; }
		const approved = await confirm_paint93_start(mode);
		if (!approved || previous !== current_session || native_room) { return false; }
		new_local_session();
		const room = create_paint93_room(mode, token, () => {
			if (native_room === room) { stop_native_room(); }
		});
		native_room = room;
		return await room.start();
	} catch (error) {
		stop_native_room();
		show_error_message("Could not start Paint93 collaboration.", error);
		return false;
	} finally { starting_native = false; }
}

if (native_multiplayer) {
	register_room_joiner((token) => start_native_room("join", token));
}
window.paint93_action = (action) => {
	if (!native_multiplayer) { return; }
	if (action === "host" || action === "blank") {
		void start_native_room(action);
	} else if (action === "join") {
		show_paint93_join((mode, token) => start_native_room(mode, token));
	} else if (action === "leave") {
		native_room?.leave();
	} else if (action === "invite") {
		native_room?.invite();
	} else if (action === "status") {
		native_room?.showStatus();
	} else if (action === "resync") {
		native_room?.resync();
	}
};
window.paint93_room_active = () => Boolean(native_room);


// @TODO: Session GUI
// @TODO: Indicate when the session ID is invalid
// @TODO: Indicate when the session switches

// @TODO: Indicate when there is no session!
// Probably in app.js so as to handle the possibility of sessions.js failing to load.


if (is_discord_embed) {
	// I'm using top level await WITHIN the discord-activity-client.js module. This async IIFE could be
	// top-level await too, now that the Cypress tests (which ran an older browser) are gone.
	(async () => {
		const { /*Discord,*/ discordSdk, newAuth, guildMember, handleExternalLinks, discordActivitySystemHooks } = await import("./discord-activity-client.js");
		// const { Events } = Discord;

		log("Discord SDK", discordSdk);
		log("New Auth:", newAuth);
		log("Guild Member", guildMember);

		// Handle external links
		handleExternalLinks();

		// Start session for the Discord Activity instance
		// (Would channelId be better?)
		log(`Starting session for Discord Activity instance ${discordSdk.instanceId}`);
		change_url_param("session", `discord-activity-${discordSdk.instanceId}`);

		// Apply system hooks
		Object.assign(window.systemHooks, discordActivitySystemHooks);

		// // Fetch
		// const participants = await discordSdk.commands.getInstanceConnectedParticipants();
		// console.log("Initial participants", participants);

		// // Subscribe
		// discordSdk.subscribe(Events.ACTIVITY_INSTANCE_PARTICIPANTS_UPDATE, updateParticipants);
		// // Unsubscribe
		// discordSdk.unsubscribe(Events.ACTIVITY_INSTANCE_PARTICIPANTS_UPDATE, updateParticipants);
	})();
} else {
	log("Initializing with location hash:", location.hash);
	update_session_from_location_hash();
}

// function updateParticipants(participants) {
// 	// Do something really cool
// 	console.log("Updated participants:", participants);
// }

/**
 * Writes the current local session's backup now and resolves once it's stored — before the page is left for Google
 * (my-site.js): the drawing must be in IndexedDB when the browser comes back to this session. Nothing to do for other
 * kinds of session; never waits more than a few seconds.
 */
function flush_session_backup() {
	if (!(current_session instanceof LocalSession)) { return Promise.resolve(); }
	current_session.save_image_to_storage_soon.cancel();
	current_session.save_image_to_storage_immediately();
	return Promise.race([current_session.last_backup, new Promise((resolve) => { setTimeout(resolve, 3000); })]).then(() => {});
}

/** Whether a multi-user session (#session:<name>) is going, rather than a document saved only in this browser. */
function in_multi_user_session() {
	return Boolean(native_room) || (Boolean(current_session) && !(current_session instanceof LocalSession));
}

export { flush_session_backup, in_multi_user_session, new_local_session };
// Temporary globals until all dependent code is converted to ES Modules
window.new_local_session = new_local_session; // used by functions.js
window.in_multi_user_session = in_multi_user_session; // used by menus.js (which loads before this module)
