// Execute the real production builds, then exercise them using the repository's
// existing static server. Run via npm run test:production-build.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import { assert, open_paint, BASE_URL } from "./site-builder/helpers.mjs";

const profiles = [
	{ name: "pages", script: "scripts/build-pages.mjs", dir: "phase2-test-pages-dist" },
	{ name: "windows93", script: "scripts/build-w93.mjs", dir: "phase2-test-w93-dist" },
	{ name: "paint93", script: "scripts/build-pages.mjs", dir: "phase8-test-paint93-dist", args: ["--paint93"] },
];
for (const profile of profiles) {
	execFileSync(process.execPath, [profile.script, profile.dir, "--optimized", ...(profile.args || [])], { stdio: "inherit" });
	const report = JSON.parse(fs.readFileSync(profile.dir + "/build-report.json", "utf8"));
	assert.equal(report.module_script_tags_after, 2);
	assert.ok(report.startup_module_files_before > 2);
}

async function exercise(url, expected_host, expected_transport = expected_host === "windows93" ? "websocket" : "firebase") {
	const { page, close } = await open_paint({ url });
	try {
		await page.waitForFunction(() => !document.body.classList.contains("page-loading"));
		const initial = await page.evaluate(() => ({
			requests: performance.getEntriesByType("resource").filter((entry) => {
				const url = new URL(entry.name);
				return url.origin === location.origin && url.pathname.endsWith(".js");
			}).length,
			host: document.querySelector('meta[name="jspaint-host"]')?.content || "",
			transport: document.querySelector('meta[name="jspaint-multiplayer"]')?.content || "firebase",
			modules: document.querySelectorAll('script[type="module"]').length,
		}));
		assert.equal(initial.host, expected_host);
		assert.equal(initial.transport, expected_transport);
		const result = await page.evaluate(async () => {
			const functions = await import("./src/functions.js");
			const same_module = functions.get_tool_by_id === window.get_tool_by_id;
			const blob = await new Promise((resolve) => {
				const canvas = document.createElement("canvas");
				canvas.width = 23; canvas.height = 17;
				const ctx = canvas.getContext("2d");
				ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, 23, 17);
				canvas.toBlob(resolve, "image/png");
			});
			const opened = await window.jspaint_open(blob, "phase2.png");
			const dimensions = [main_canvas.width, main_canvas.height];
			functions.undoable({ name: "Test drawing" }, () => {
				main_ctx.fillStyle = "#f0f";
				main_ctx.fillRect(0, 0, 5, 5);
			});
			const pixel = () => Array.from(main_ctx.getImageData(1, 1, 1, 1).data);
			const painted = pixel(); functions.undo(); const undone = pixel(); functions.redo();
			const redone = pixel();
			return { same_module, opened, dimensions, painted, undone, redone };
		});
		assert.deepEqual(result, {
			same_module: true,
			opened: true,
			dimensions: [23, 17],
			painted: [255, 0, 255, 255],
			undone: [255, 255, 255, 255],
			redone: [255, 0, 255, 255],
		});
		return initial;
	} finally { await close(); }
}

const baseline = await exercise(BASE_URL, "");
const results = { baseline };
for (const profile of profiles) {
	const result = await exercise(new URL(profile.dir + "/", BASE_URL).href, profile.name === "windows93" ? "windows93" : "", profile.name === "pages" ? "firebase" : "websocket");
	assert.equal(result.modules, 2);
	assert.ok(result.requests < baseline.requests, "optimized build should request fewer JS resources");
	results[profile.name] = result;
	if (profile.name === "paint93") {
		assert.equal(fs.existsSync(profile.dir + "/lib/firebase"), false);
	}
	if (profile.name === "windows93") {
		assert.equal(fs.existsSync(profile.dir + "/sw.js"), false);
		assert.equal(fs.existsSync(profile.dir + "/lib/firebase"), false);
		assert.ok(fs.existsSync(profile.dir + "/jspaint-w93.js"));
		assert.ok(fs.existsSync(profile.dir + "/app.manifest.json5"));
	}
}
console.log("Production startup requests:", JSON.stringify(results, null, 2));
