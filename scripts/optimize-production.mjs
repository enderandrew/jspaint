// Two-phase ESM bundling, without changing the classic global-script boundary.
// The HTML is the startup-order manifest. Source files remain untouched.
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { gzipSync } from "node:zlib";

const require_tools = createRequire(new URL("./build-tools/package.json", import.meta.url));
const slash = (value) => value.split(path.sep).join("/");
const bytes = (value) => Buffer.byteLength(value, "utf8");
const hash = (value) => createHash("sha256").update(value).digest("hex").slice(0, 16);
const quote = JSON.stringify;

export function esbuild_api() {
	try { return require_tools("esbuild"); } catch (error) {
		throw new Error("Optimized builds require npm run setup:bundler first.", { cause: error });
	}
}

/** Identify executable scripts, excluding HTML comments. Refuse unfamiliar module attributes. */
export function startup_plan(html) {
	const scripts = [];
	for (const match of html.matchAll(/<!--[\s\S]*?-->|<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)) {
		if (match[1] === undefined) { continue; }
		const attrs = match[1].trim();
		const source = /\bsrc\s*=\s*["']([^"']+)["']/i.exec(attrs)?.[1];
		const is_module = /\btype\s*=\s*["']module["']/i.test(attrs);
		scripts.push({ start: match.index, end: match.index + match[0].length, attrs, source, is_module, body: match[2] });
	}
	const barriers = scripts.filter((script) => script.source === "src/app-state.js");
	if (barriers.length !== 1 || barriers[0].attrs !== 'defer src="src/app-state.js"') {
		throw new Error("Startup layout changed: expected exactly one deferred classic app-state.js");
	}
	const barrier = barriers[0];
	const modules = scripts.filter((script) => script.is_module);
	for (const script of modules) {
		if (!/^type="module"\s+src="src\/[A-Za-z0-9_$.-]+\.js"$/.test(script.attrs) || script.body.trim()) {
			throw new Error("Unsupported module script in index.html: " + script.attrs);
		}
	}
	const early = modules.filter((script) => script.start < barrier.start);
	const late = modules.filter((script) => script.start > barrier.start);
	if (!early.length || !late.length || late[0].source !== "src/app.js") {
		throw new Error("Startup layout changed: expected core modules, app-state.js, and app.js");
	}
	// Parser-blocking scripts may appear between early module tags. An extra deferred
	// classic script would be a second ordering boundary and cannot be collapsed.
	for (const group of [early, late]) {
		if (scripts.some((script) => !script.is_module && /\b(?:defer|async)\b/i.test(script.attrs) &&
			script.start > group[0].start && script.start < group.at(-1).start)) {
			throw new Error("An extra deferred/async script interrupts the module phase");
		}
	}
	return { early, late, scripts };
}

function rewrite_html(html, plan, early_name, late_name) {
	const replacements = [];
	for (const [group, name] of [[plan.early, early_name], [plan.late, late_name]]) {
		group.forEach((script, i) => replacements.push({
			...script, value: i === 0 ? '<script type="module" src="src/' + name + '"></script>' : "",
		}));
	}
	for (const replacement of replacements.sort((a, b) => b.start - a.start)) {
		html = html.slice(0, replacement.start) + replacement.value + html.slice(replacement.end);
	}
	return html;
}

function imports_for(paths) {
	return paths.map((file) => "import " + quote("./" + path.basename(file)) + ";").join("\n");
}

function valid_export(name) {
	if (!/^[A-Za-z_$][\w$]*$/.test(name)) { throw new Error("Unsupported module export: " + name); }
	return name;
}

export async function optimize_production(dist, { profile = "pages" } = {}) {
	const esbuild = esbuild_api();
	dist = path.resolve(dist);
	const src = path.join(dist, "src");
	const index_path = path.join(dist, "index.html");
	const html = fs.readFileSync(index_path, "utf8");
	const plan = startup_plan(html);
	const early_entries = plan.early.map((script) => path.resolve(dist, script.source));
	const late_entries = plan.late.map((script) => path.resolve(dist, script.source));

	// Only bundle the flat src/ graph. Keep optional imports native, and leave
	// vendored ESM, workers, and assets in their original locations. Output is also
	// in src/ so ordinary relative dynamic imports and import.meta.url directories
	// continue to resolve against the same directory.
	const path_from_bundle = (file) => {
		const relative = slash(path.relative(src, file));
		return relative.startsWith(".") ? relative : "./" + relative;
	};
	function graph_plugin(early_facades = new Map(), early_bundle = "") {
		return {
			name: "jspaint-phase-boundary",
			setup(build) {
				build.onResolve({ filter: /.*/ }, (args) => {
					if (args.kind === "entry-point") { return; }
					if (/^https?:\/\//i.test(args.path)) { return { path: args.path, external: true }; }
					if (!args.path.startsWith(".")) { return; } // unresolved bare imports fail normally
					const file = path.resolve(args.resolveDir, args.path);
					const relative = path.relative(dist, file);
					if (relative.startsWith(".." + path.sep) || relative === ".." || path.isAbsolute(relative)) {
						throw new Error("Import escapes production root: " + args.path);
					}
					// The defragment worker imports this DOM-free module directly. Never replace it with a main-thread facade.
					if (args.kind === "dynamic-import" || path.dirname(file) !== src || file === early_bundle || ["defragment-sort.js", "paint93-protocol.js", "host-invite.js"].includes(path.basename(file))) {
						return { path: path_from_bundle(file), external: true };
					}
					if (early_facades.has(file)) {
						return { path: file, namespace: "jspaint-early-facade" };
					}
					return; // ordinary static ES module in src/
				});
				build.onLoad({ filter: /.*/, namespace: "jspaint-early-facade" }, (args) => ({
					contents: early_facades.get(args.path),
					loader: "js",
					resolveDir: src,
				}));
			},
		};
	}
	const common = {
		absWorkingDir: dist,
		bundle: true,
		format: "esm",
		platform: "browser",
		target: "esnext",
		write: false,
		metafile: true,
		treeShaking: false,
		logLevel: "silent",
		legalComments: "inline",
		charset: "utf8",
	};
	const graph = async (entries, plugin) => {
		const result = await esbuild.build({
			...common,
			plugins: [plugin],
			stdin: { contents: imports_for(entries), resolveDir: src, sourcefile: "__jspaint-phase-entry.js" },
			outfile: path.join(src, "__jspaint-discovery.js"),
		});
		return Object.keys(result.metafile.inputs).map((key) => path.resolve(dist, key))
			.filter((file) => path.dirname(file) === src && fs.existsSync(file) && file.endsWith(".js"));
	};
	const early_files = [...new Set(await graph(early_entries, graph_plugin()))];
	const all_late_files = await graph(late_entries, graph_plugin());
	const early_set = new Set(early_files);
	const late_files = [...new Set(all_late_files.filter((file) => !early_set.has(file)))];
	const all_files = [...early_files, ...late_files];
	for (const file of [...early_entries, ...late_entries]) {
		if (!all_files.includes(file)) { throw new Error("Missing startup graph input " + file); }
	}

	// Obtain real export names from esbuild's parser/metafile, not a regex over
	// JavaScript. This covers re-exports and default exports. Each compiled module
	// gets an alias for every export, so compatibility facades preserve live bindings.
	const export_build = await esbuild.build({
		...common,
		entryPoints: all_files,
		splitting: true,
		outdir: path.join(dist, "__jspaint-export-discovery"),
		plugins: [graph_plugin()],
	});
	const exports_by_file = new Map();
	for (const output of Object.values(export_build.metafile.outputs)) {
		if (!output.entryPoint) { continue; }
		exports_by_file.set(path.resolve(dist, output.entryPoint), output.exports.map(valid_export));
	}
	for (const file of all_files) {
		if (!exports_by_file.has(file)) { throw new Error("Missing module exports for " + file); }
	}
	const alias_map = new Map(all_files.map((file, i) => [
		file, exports_by_file.get(file).map((name, j) => ({ name, alias: "__jspaint_" + i + "_" + j })),
	]));
	function facade(file, bundle_name) {
		const exports = alias_map.get(file);
		return exports.length ?
			"export { " + exports.map((item) => item.alias + " as " + item.name).join(", ") + " } from " + quote("./" + bundle_name) + ";\n" :
			"import " + quote("./" + bundle_name) + ";\n";
	}

	async function bundle_phase(label, entries, files, plugin) {
		// Import the HTML entries first, in exactly their original order. The
		// following re-exports retain public APIs without a second module evaluation.
		const contents = imports_for(entries) + "\n" + files.map((file) => {
			const exports = alias_map.get(file);
			return exports.length ?
				"export { " + exports.map((item) => item.name + " as " + item.alias).join(", ") + " } from " +
				quote("./" + path.basename(file)) + ";" : "";
		}).join("\n");
		const result = await esbuild.build({
			...common,
			plugins: [plugin],
			stdin: { contents, resolveDir: src, sourcefile: "__jspaint-" + label + "-entry.js" },
			outfile: path.join(src, "__jspaint-" + label + ".js"),
			minifyWhitespace: true,
			minifySyntax: true,
			minifyIdentifiers: false,
		});
		const code = result.outputFiles.find((file) => file.path.endsWith(".js"))?.text;
		if (typeof code !== "string") { throw new Error("Missing " + label + " bundle"); }
		return { code, name: "jspaint-" + label + "-" + hash(code) + ".js" };
	}
	const core = await bundle_phase("core", early_entries, early_files, graph_plugin());
	const core_facades = new Map(early_files.map((file) => [file, facade(file, core.name)]));
	const startup = await bundle_phase("startup", late_entries, late_files,
		graph_plugin(core_facades, path.join(src, core.name)));

	// All compilation succeeds before writing any generated file. Only the build
	// copy is changed; original source and the Electron/Worker builds are untouched.
	const report = {
		profile,
		esbuild: esbuild.version,
		module_script_tags_before: plan.early.length + plan.late.length,
		module_script_tags_after: 2,
		startup_module_files_before: all_files.length,
		startup_module_files_after: 2,
		bundles: [core, startup].map((bundle) => ({
			file: "src/" + bundle.name, bytes: bytes(bundle.code), gzip_bytes: gzipSync(bundle.code).length,
		})),
		unbundled_graph_bytes: all_files.reduce((sum, file) => sum + fs.statSync(file).size, 0),
		unbundled_graph_gzip_bytes: all_files.reduce((sum, file) => sum + gzipSync(fs.readFileSync(file)).length, 0),
		compatibility_facades: all_files.length,
		classic_scripts_preserved: plan.scripts.filter((script) => !script.is_module).length,
		note: "Graph counts exclude retained vendor modules, optional imports, localization, CSS and assets. Measure actual browser requests with the production smoke test.",
	};
	for (const bundle of [core, startup]) { fs.writeFileSync(path.join(src, bundle.name), bundle.code); }
	for (const [file, contents] of core_facades) { fs.writeFileSync(file, contents); }
	for (const file of late_files) { fs.writeFileSync(file, facade(file, startup.name)); }
	fs.writeFileSync(index_path, rewrite_html(html, plan, core.name, startup.name));
	fs.writeFileSync(path.join(dist, "build-report.json"), JSON.stringify(report, null, 2) + "\n");
	console.log("Optimized " + profile + ": " + report.module_script_tags_before + " module tags -> 2; " +
		report.startup_module_files_before + " initial src modules -> 2 bundles.");
	for (const bundle of report.bundles) {
		console.log("  " + bundle.file + ": " + bundle.bytes + " bytes (" + bundle.gzip_bytes + " gzip)");
	}
	return report;
}
