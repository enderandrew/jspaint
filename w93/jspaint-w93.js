// @ts-check
// Windows 93's side of Paint (copied into the Windows 93 build by scripts/build-w93.mjs).
//
// When Windows 93 opens a file with an app (double-click, Open With, dropping it on the window), it doesn't put the
// file in the app's address: it makes a "file agent" for it and emits a "decode" event on the app. Paint's page
// can't hear that from inside its frame, so this module (the manifest's `module`, next to its `document`) listens
// for it and hands the picture to Paint with iframe.contentWindow.jspaint_open() (src/host.js).
//
// The manifest also needs a `decode` list of file types: without one, Windows 93 makes no file agents at all,
// and the app just opens empty.

/** @param {string} name */
const mime_type_for = (name) => {
	const ext = (/\.([a-z0-9]+)$/i.exec(name)?.[1] ?? "").toLowerCase();
	return {
		png: "image/png",
		webp: "image/webp",
		gif: "image/gif",
		tif: "image/tiff",
		tiff: "image/tiff",
		jpg: "image/jpeg",
		jpeg: "image/jpeg",
		jpe: "image/jpeg",
		jfif: "image/jpeg",
		bmp: "image/bmp",
		dib: "image/bmp",
	}[ext] ?? "";
};

/**
 * A file agent's contents as a Blob, whichever way this version of Windows 93 offers them.
 * @param {any} file_agent
 * @param {string} name
 * @returns {Promise<Blob>}
 */
async function read_blob(file_agent, name) {
	for (const method of ["getBlob", "blob", "getFile"]) {
		if (typeof file_agent[method] === "function") { return file_agent[method](); }
	}
	for (const method of ["getArrayBuffer", "arrayBuffer"]) {
		if (typeof file_agent[method] === "function") {
			return new Blob([await file_agent[method]()], { type: mime_type_for(name) });
		}
	}
	throw new Error("This version of Windows 93 doesn't say how to read files.");
}

/**
 * @param {any} file_agent
 * @returns {string}
 */
const name_of = (file_agent) => {
	try {
		const name = file_agent.getName?.();
		if (name) { return String(name); }
	} catch { /* fall through to the path */ }
	return String(file_agent.path ?? "").split("/").pop() || "untitled";
};

/** @param {any} app */
export function renderApp(app) {
	const frame = () => app.iframeEl ?? app.el?.querySelector?.("iframe") ?? null;
	const os = () => /** @type {any} */ (globalThis).sys42 ?? /** @type {any} */ (globalThis).os;
	const current_window = () => {
		try { return frame()?.contentWindow ?? null; } catch { return null; }
	};
	const types = (formats) => formats.map((format) => ({
		description: format.name, accept: { [format.mimeType || "application/octet-stream"]: format.extensions.map((ext) => "." + ext) },
	}));
	const handle_for = (path, agent) => ({ w93Path: path, agent });
	const bridge = {
		version: 1,
		async pickOpen(formats) {
			const system = os();
			const result = await system.filePickerOpen({
				id: app.command, title: "Open File — Paint", signal: app.signal, multiple: false, types: app.decode?.types ?? types(formats),
			});
			if (!result?.ok || !result.selection?.[0] || app.signal?.aborted) { return null; }
			const path = result.selection[0];
			return { blob: await system.fs.open(path), name: path.split("/").pop(), handle: handle_for(path, null) };
		},
		async pickSave(format, name) {
			const base = String(name || "untitled").replace(/\.[^.]+$/, "");
			const result = await os().filePickerSave({ id: app.command, title: "Save File — Paint", signal: app.signal, suggestedName: base + "." + format.extensions[0], types: types([format]), excludeAcceptAllOption: true });
			return result?.ok && !app.signal?.aborted ? result.selection?.[0] : null;
		},
		async write(path, blob, handle) {
			if (app.signal?.aborted || typeof path !== "string" || !path) { return null; }
			// FileAgent.setData suppresses its own external-change watcher.
			const agent = handle?.agent?.path === path ? handle.agent : app.file?.path === path ? app.file : null;
			if (agent) {
				if (await agent.setData(blob) !== true) { return null; }
			} else { await os().fs.write(path, blob); }
			return handle_for(path, agent);
		},
		read: (path) => os().fs.open(path),
		title(name, dirty) { app.setTitle(name + (dirty ? " *" : "")); },
	};
	let attached = null;
	let last_hidden;
	function attach(win) {
		if (!win || typeof win.jspaint_connect_host !== "function") { return false; }
		if (attached !== win.document) {
			if (!win.jspaint_connect_host(bridge)) { return false; }
			attached = win.document;
			last_hidden = undefined;
		}
		visibility();
		return true;
	}
	function visibility() {
		const win = current_window();
		if (!win || typeof win.jspaint_set_host_visibility !== "function") { return; }
		const dialog = app.dialogEl;
		const hidden = Boolean(dialog?.minimized || dialog?.hidden || dialog?.getAttribute("aria-hidden") === "true" || document.hidden);
		if (hidden !== last_hidden) {
			last_hidden = hidden; win.jspaint_set_host_visibility(hidden);
			if (hidden) { Promise.resolve(win.jspaint_flush?.()).catch(console.warn); }
		}
	}
	async function paint_window(timeout_ms = 60000) {
		const give_up = Date.now() + timeout_ms;
		for (;;) {
			if (app.signal?.aborted) { throw new Error("Paint was closed"); }
			const win = current_window();
			try {
				if (typeof win?.jspaint_open === "function" && win.document.readyState === "complete" &&
					!win.document.body.classList.contains("page-loading")) {
					attach(win); return win;
				}
			} catch { /* between pages */ }
			if (Date.now() > give_up) { throw new Error("Paint didn't start in time"); }
			await new Promise((resolve) => setTimeout(resolve, 100));
		}
	}
	let opening = Promise.resolve();
	app.on("decode", (file_agent) => {
		const name = name_of(file_agent), path = file_agent.path;
		// Capture before a subsequent host open can destroy the previous FileAgent.
		const reading = read_blob(file_agent, name).then((blob) => ({ blob, error: null }), (error) => ({ blob: null, error }));
		opening = opening.then(async () => {
			const { blob, error } = await reading;
			if (error) throw error;
			const win = await paint_window();
			// An external change should not overwrite unsaved work without Paint's prompt.
			const opened = await win.jspaint_open(blob, name, path ? handle_for(path, file_agent) : undefined);
			win.jspaint_report_title?.();
			if (!opened) { console.info("[Paint] File open canceled or failed"); }
		}).catch((error) => { if (!app.signal?.aborted)console.error("[Paint] File open failed", error); });
	});
	app.on("ready", () => {
		const iframe = frame();
		const initialize = () => { void paint_window().catch((error) => { if (!app.signal?.aborted)console.warn("[Paint] Host setup failed", error); }); };
		iframe?.addEventListener("load", initialize, { signal: app.signal });
		initialize();
		const observer = new MutationObserver(visibility);
		if (app.dialogEl)observer.observe(app.dialogEl, { attributes: true, attributeFilter: ["class", "style", "hidden", "aria-hidden", "minimized"] });
		// Some older shell versions store minimize state only as a property.
		const timer = setInterval(visibility, 500);
		document.addEventListener("visibilitychange", visibility, { signal: app.signal });
		app.signal?.addEventListener("abort", () => { observer.disconnect(); clearInterval(timer); }, { once: true });
		const token = app.config?.join;
		if (token !== undefined) {
			delete app.config.join; // Do not persist bearer invitations in desktop session snapshots.
			if (typeof token !== "string" || token.length !== 34 || !/^p_[0-9a-f]{32}$/.test(token)) {
				console.warn("[Paint] Invalid invitation");
			} else {
				opening = opening.then(async () => {
					const win = await paint_window();
					if (typeof win.jspaint_join === "function") { await win.jspaint_join(token); } else { app.setTitle("Collaboration unavailable — update Paint"); }
				}).catch((error) => { if (!app.signal?.aborted)console.warn("[Paint] Join failed", error); });
			}
		}
	});
	// Optional host lifecycle hooks; older Windows 93 builds simply ignore them.
	app.beforeClose = async () => {
		const win = current_window();
		return typeof win?.jspaint_before_close === "function" ? await win.jspaint_before_close() : true;
	};
	app.prepareForDesktopExit = async () => {
		const win = current_window();
		if (typeof win?.jspaint_flush === "function") { await win.jspaint_flush(); }
	};
	app.on("destroy", () => { const win = current_window(); try { Promise.resolve(win?.jspaint_flush?.()).catch(() => {}); } catch { /* The frame may already be closed. */ } });
	return undefined;
}
