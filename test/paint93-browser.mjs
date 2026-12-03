// Real browser canvases, independent storage contexts and an actual SQLite/WebSocket daemon.
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { request } from "node:http";
import { chromium } from "playwright";
import { PaintStore } from "../server/paint93/store.mjs";
import { createPaintServer } from "../server/paint93/server.mjs";

const origin = "http://127.0.0.1:11823";
execFileSync(process.execPath, ["scripts/build-w93.mjs", "phase8-browser-dist", "--optimized"], { stdio: "inherit" });
const staticServer = spawn(process.execPath, ["scripts/static-server.mjs", "11824"], { stdio: "inherit" });
const dataDirectory = mkdtempSync(join(tmpdir(), "paint93-browser-"));
const database = join(dataDirectory, "paint93.sqlite");
let daemon;
function makeDaemon() {
	const app = createPaintServer({ store: new PaintStore(database), origins: new Set([origin]), port: 11823 });
	const health = app.server.listeners("request")[0];
	app.server.removeAllListeners("request");
	app.server.on("request", (req, res) => {
		if (req.url === "/paint93/health") {
			health(req, res);
			return;
		}
		const upstream = request("http://127.0.0.1:11824" + req.url, (response) => {
			res.writeHead(response.statusCode, response.headers);
			response.pipe(res);
		});
		upstream.on("error", () => res.writeHead(502).end());
		upstream.end();
	});
	return app;
}
let browser;
try {
	daemon = makeDaemon();
	await daemon.start();
	for (let attempt = 0; attempt < 100; attempt++) {
		const response = await fetch(origin + "/phase8-browser-dist/index.html");
		if (response.ok) { break; }
		await new Promise((resolve) => setTimeout(resolve, 100));
	}
	browser = await chromium.launch();
	const owner = await browser.newPage();
	const guest = await browser.newPage();
	const errors = [];
	for (const page of [owner, guest]) {
		page.on("pageerror", (error) => errors.push(error.message));
		await page.goto(origin + "/phase8-browser-dist/");
		await page.waitForFunction(() => typeof window.paint93_action === "function" && !document.body.classList.contains("page-loading"));
	}
	const pixel = (page, x, y, color) => page.waitForFunction(({ x, y, color }) => {
		return Array.from(main_ctx.getImageData(x, y, 1, 1).data).join(",") === color;
	}, { x, y, color }, { timeout: 20000 });
	const draw = (page, x, y, color) => page.evaluate(async ({ x, y, color }) => {
		const { undoable } = await import("./src/functions.js");
		undoable({ name: "Integration test" }, () => {
			main_ctx.fillStyle = color;
			main_ctx.fillRect(x, y, 4, 4);
		});
	}, { x, y, color });
	const status = (page, state) => page.locator('[aria-label="Paint93 room status"]').filter({ hasText: "Paint93: " + state }).waitFor({ timeout: 30000 });
	await owner.evaluate(async () => {
		const image = document.createElement("canvas");
		image.width = 192;
		image.height = 128;
		const context = image.getContext("2d");
		context.fillStyle = "#ffffff";
		context.fillRect(0, 0, 192, 128);
		context.fillStyle = "#ff0000";
		context.fillRect(4, 4, 4, 4);
		const blob = await new Promise((resolve) => image.toBlob(resolve, "image/png"));
		await window.jspaint_open(blob, "integration.png");
	});
	await owner.evaluate(() => window.paint93_action("host"));
	await owner.getByRole("button", { name: "Continue", exact: true }).click();
	const invite = owner.getByRole("textbox", { name: "Paint Room Invitation", exact: true });
	await invite.waitFor({ timeout: 30000 });
	const token = new URL(await invite.inputValue()).searchParams.get("paint");
	assert.match(token, /^p_[a-f0-9]{32}$/);
	await owner.getByRole("button", { name: "Close", exact: true }).last().click();
	await guest.evaluate(() => { void window.paint93_action("join"); });
	await guest.getByRole("textbox", { name: "Paint room code" }).fill(token);
	await guest.getByRole("button", { name: "Join", exact: true }).click();
	await guest.getByRole("button", { name: "Continue", exact: true }).click();
	await status(guest, "online");
	await pixel(guest, 4, 4, "255,0,0,255");
	await draw(owner, 70, 4, "#00ff00");
	await pixel(guest, 70, 4, "0,255,0,255");
	await draw(guest, 140, 4, "#0000ff");
	await pixel(owner, 140, 4, "0,0,255,255");
	await Promise.all([status(owner, "online"), status(guest, "online")]);
	// Shut down the actual daemon and reopen the same on-disk database. Both
	// participants retain their private resume credentials in memory.
	const offline = (page) => page.waitForFunction(() => {
		const text = document.querySelector('[aria-label="Paint93 room status"]')?.textContent;
		return /Paint93: (reconnecting|connecting)/.test(text || "");
	}, null, { timeout: 20000 });
	const stopDaemon = async () => {
		await daemon.close();
		daemon = null;
		await Promise.all([offline(owner), offline(guest)]);
	};
	const restartDaemon = async () => {
		daemon = makeDaemon();
		await daemon.start();
	};
	await stopDaemon();
	// Distinct tiles changed during the outage must merge, not overwrite.
	await draw(owner, 8, 72, "#ff00ff");
	await draw(guest, 72, 72, "#00ffff");
	await restartDaemon();
	for (const page of [owner, guest]) {
		await pixel(page, 4, 4, "255,0,0,255");
		await pixel(page, 70, 4, "0,255,0,255");
		await pixel(page, 140, 4, "0,0,255,255");
		await pixel(page, 8, 72, "255,0,255,255");
		await pixel(page, 72, 72, "0,255,255,255");
		await status(page, "online");
	}
	console.log("Persisted room restart and disjoint offline edits passed");

	// Now change the same tile while disconnected. One mutation can win;
	// the other browser must pause with its own local pixels intact.
	await stopDaemon();
	await draw(owner, 136, 72, "#ff8800");
	await draw(guest, 136, 72, "#8800ff");
	await restartDaemon();
	const paused = await Promise.race([
		status(owner, "paused").then(() => owner),
		status(guest, "paused").then(() => guest),
	]);
	const winner = paused === owner ? guest : owner;
	const localColor = paused === owner ? "255,136,0,255" : "136,0,255,255";
	const remoteColor = paused === owner ? "136,0,255,255" : "255,136,0,255";
	await pixel(paused, 136, 72, localColor);
	await pixel(winner, 136, 72, remoteColor);
	await status(winner, "online");
	// Dismiss the conflict notice before invoking explicit resynchronization.
	const okay = paused.getByRole("button", { name: "OK", exact: true });
	if (await okay.isVisible()) { await okay.click(); }
	await paused.evaluate(() => window.paint93_action("resync"));
	await paused.getByRole("button", { name: "Discard and Reload", exact: true }).click();
	await status(paused, "online");
	await pixel(paused, 136, 72, remoteColor);
	console.log("Conflicting offline edits and explicit recovery passed");
	await guest.evaluate(() => window.paint93_action("leave"));
	await guest.getByRole("button", { name: "Leave", exact: true }).click();
	await guest.waitForFunction(() => !window.paint93_room_active());
	await pixel(guest, 140, 4, "0,0,255,255");
	assert.deepEqual(errors, []);
	console.log("Paint93 browser integration passed");
} finally {
	await browser?.close();
	await daemon?.close();
	staticServer.kill();
	rmSync(dataDirectory, { recursive: true, force: true });
}
