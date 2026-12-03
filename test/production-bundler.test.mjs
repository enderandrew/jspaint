import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { optimize_production, startup_plan } from "../scripts/optimize-production.mjs";
import { parse_build_arguments } from "../scripts/build-arguments.mjs";

const html = '<script type="module" src="src/core.js"></script>\n' +
	'<!-- <script type="module" src="src/not-real.js"></script> -->\n' +
	'<script src="src/localization.js"></script>\n' +
	'<script type="module" src="src/extra.js"></script>\n' +
	'<script defer src="src/app-state.js"></script>\n' +
	'<script type="module" src="src/app.js"></script>';

test("HTML phases exclude comments and keep classic state boundary", () => {
	const plan = startup_plan(html);
	assert.deepEqual(plan.early.map((script) => script.source), ["src/core.js", "src/extra.js"]);
	assert.deepEqual(plan.late.map((script) => script.source), ["src/app.js"]);
	assert.throws(() => startup_plan(html.replace("defer src=", "src=")), /app-state/);
	assert.throws(() => startup_plan(html.replace('type="module"', 'async type="module"')), /Unsupported/);
	assert.deepEqual(parse_build_arguments(["--optimized", "custom-dist"], "default-dist"), { directory: "custom-dist", optimized: true });
	assert.throws(() => parse_build_arguments(["--unknown"], "default-dist"), /Unknown/);
});

test("two bundles preserve phase order, live bindings, lazy imports and original URLs", async () => {
	const dir = await fs.mkdtemp(path.join(os.tmpdir(), "jspaint-build-"));
	try {
		await fs.mkdir(path.join(dir, "src"));
		await fs.writeFile(path.join(dir, "package.json"), '{"type":"module"}');
		await fs.writeFile(path.join(dir, "index.html"), html);
		const files = {
			"core.js": 'globalThis.events.push("core"); export let value = 1; export const increment = () => ++value;',
			"extra.js": 'import { value } from "./core.js"; globalThis.events.push("extra:"+value);',
			"app.js": 'import { value, increment } from "./core.js"; import { sort } from "./defragment-sort.js"; globalThis.events.push("app:"+globalThis.state); export const read = () => value; export const change = increment; export const lazy = () => import("./optional.js"); export const workerSort = sort;',
			"defragment-sort.js": "export const sort = value => value + 1;",
			"optional.js": 'import { value } from "./core.js"; globalThis.events.push("lazy"); export const read = () => value;',
			"app-state.js": 'globalThis.state = "ready";',
			"localization.js": 'globalThis.language = "en";',
		};
		for (const [name, source] of Object.entries(files)) { await fs.writeFile(path.join(dir, "src", name), source); }
		const report = await optimize_production(dir);
		assert.equal(report.module_script_tags_before, 3);
		assert.equal(report.module_script_tags_after, 2);
		assert.equal(report.startup_module_files_before, 3);
		const result_html = await fs.readFile(path.join(dir, "index.html"), "utf8");
		assert.ok(result_html.indexOf(report.bundles[0].file) < result_html.indexOf("src/app-state.js"));
		assert.ok(result_html.indexOf("src/app-state.js") < result_html.indexOf(report.bundles[1].file));
		assert.equal(await fs.readFile(path.join(dir, "src/optional.js"), "utf8"), files["optional.js"]);
		assert.equal(await fs.readFile(path.join(dir, "src/defragment-sort.js"), "utf8"), files["defragment-sort.js"]);
		assert.equal(await fs.readFile(path.join(dir, "src/app-state.js"), "utf8"), files["app-state.js"]);
		globalThis.events = [];
		await import(pathToFileURL(path.join(dir, report.bundles[0].file)).href);
		assert.deepEqual(globalThis.events, ["core", "extra:1"]);
		globalThis.state = "ready";
		await import(pathToFileURL(path.join(dir, report.bundles[1].file)).href);
		const app = await import(pathToFileURL(path.join(dir, "src/app.js")).href);
		const core = await import(pathToFileURL(path.join(dir, "src/core.js")).href);
		assert.equal(app.read(), 1);
		assert.equal(app.workerSort(4), 5);
		app.change();
		assert.equal(core.value, 2);
		assert.equal(app.read(), 2);
		assert.deepEqual(globalThis.events, ["core", "extra:1", "app:ready"]);
		const lazy = await app.lazy();
		assert.equal(lazy.read(), 2);
		assert.deepEqual(globalThis.events, ["core", "extra:1", "app:ready", "lazy"]);
	} finally {
		delete globalThis.events;
		delete globalThis.state;
		await fs.rm(dir, { recursive: true, force: true });
	}
});
