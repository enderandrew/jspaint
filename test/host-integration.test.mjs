import test from "node:test";
import assert from "node:assert/strict";
import { valid_paint_invite, paint_invite_link } from "../src/host-invite.js";
import { renderApp } from "../w93/jspaint-w93.js";
const token = "p_" + "a".repeat(32);
test("strict invitation contract and link construction", () => {
	assert.equal(valid_paint_invite(token), true);
	for (const bad of [null, 12, "p_", "p_" + "A".repeat(32), token + "\n", token + " --exec=js", token + "/", token.slice(0, -1)])assert.equal(valid_paint_invite(bad), false);
	assert.equal(paint_invite_link(token, "https://example.test", true), "https://example.test/?paint=" + token);
	assert.equal(paint_invite_link(token, "https://example.test", false, "/paint/"), "https://example.test/paint/?paint=" + token);
	assert.throws(() => paint_invite_link("bad", "https://example.test", true));
});
test("launcher forwards invitation, native file IO and lifecycle to a ready frame", async () => {
	const old = { document: globalThis.document, MutationObserver: globalThis.MutationObserver, sys42: globalThis.sys42 };
	const listeners = new Map(), events = [], controller = new AbortController();
	let bridge, resolveJoin;
	const joined = new Promise((resolve) => { resolveJoin = resolve; });
	const fakeDocument = new EventTarget();
	fakeDocument.hidden = false;
	globalThis.document = fakeDocument;
	globalThis.MutationObserver = class {observe() {}disconnect() {}};
	const path = "/c/users/test/pictures/drawing.png";
	globalThis.sys42 = {
		filePickerOpen: () => Promise.resolve({ ok: true, selection: [path] }),
		filePickerSave: () => Promise.resolve({ ok: true, selection: [path] }),
		fs: { open: () => Promise.resolve(new Blob(["file"])), write: async (p, b) => events.push(["write", p, await b.text()]) },
	};
	const win = { document: { readyState: "complete", body: { classList: { contains: () => false } } },
		jspaint_connect_host(value) { bridge = value; return true; },
		jspaint_open: (blob, name, handle) => { events.push(["open", name, handle?.w93Path]); return Promise.resolve(true); },
		jspaint_join: (code) => { events.push(["join", code]); resolveJoin(); return Promise.resolve(true); },
		jspaint_set_host_visibility: (hidden) => events.push(["hidden", hidden]),
		jspaint_flush: () => Promise.resolve(events.push(["flush"])),
		jspaint_before_close: () => Promise.resolve(false),
	};
	const app = { config: { join: token },
		command: "jspaint",
		signal: controller.signal,
		iframeEl: Object.assign(new EventTarget(), { contentWindow: win }),
		dialogEl: { minimized: false, getAttribute: () => null },
		on: (name, fn) => listeners.set(name, fn),
		setTitle: (title) => events.push(["title", title]) };
	try {
		renderApp(app); listeners.get("ready")(); await joined;
		assert.equal(app.config.join, undefined);
		assert.ok(events.some((event) => event[0] === "join" && event[1] === token));
		assert.equal((await bridge.pickOpen([])).handle.w93Path, path);
		const format = { name: "PNG", mimeType: "image/png", extensions: ["png"] };
		assert.equal(await bridge.pickSave(format, "drawing.jpg"), path);
		assert.equal((await bridge.write(path, new Blob(["save"]))).w93Path, path);
		assert.deepEqual(events.find((event) => event[0] === "write"), ["write", path, "save"]);
		assert.equal(await app.beforeClose(), false);
		await app.prepareForDesktopExit();
		app.dialogEl.minimized = true;
		fakeDocument.dispatchEvent(new Event("visibilitychange"));
		assert.ok(events.some((event) => event[0] === "hidden" && event[1] === true));
		assert.ok(events.some((event) => event[0] === "flush"));
	} finally {
		controller.abort();
		for (const [key, value] of Object.entries(old)) { if (value === undefined) delete globalThis[key]; else globalThis[key] = value; }
	}
});
