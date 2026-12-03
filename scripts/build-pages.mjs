#!/usr/bin/env node
// @ts-check
// Builds the static web app for GitHub Pages into `pages-dist/`.
// Only what the page loads in the browser is copied: no Electron files, build tools, tests, docs,
// localization sources, source maps, or vendored libraries' own tooling.
// (Similar to worker/build-editor.mjs, but stricter, and without the editor Worker's marker,
// so the Pages copy uses the default editor URL from src/site-constants.js.)
//
//   node scripts/build-pages.mjs [output-dir]

import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { parse_build_arguments } from "./build-arguments.mjs";
import { generate_ai_manifest } from "./generate-ai-manifest.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const { directory, optimized, nativeMultiplayer } = parse_build_arguments(process.argv.slice(2), "pages-dist");
const dist = path.resolve(root, directory);
// Check the tool before replacing a previously generated output directory.
const optimizer = optimized ? await import("./optimize-production.mjs") : null;
if (optimizer) { optimizer.esbuild_api(); }

// Top-level files the site serves. (CNAME is left out: it's upstream's jspaint.app domain.
// A custom domain for Pages is set in the repository's Pages settings instead.)
const files = ["index.html", "about.html", "privacy.html", "favicon.ico", "manifest.webmanifest", "browserconfig.xml", "sw.js"];

// Folders and which of their files the browser uses. Paths are relative to the repository root, with "/".
/** @type {Record<string, (file: string) => boolean>} */
const folders = {
	// The app's code, minus the desktop app's main process and preload script.
	"src": (file) => !/^src\/electron-/.test(file),
	"styles": () => true,
	"images": () => true,
	"help": () => true,
	"audio": () => true,
	// Only the generated per-language bundles are loaded (src/app-localization.js);
	// the .rc sources and the scripts that convert them are build inputs.
	"localization": (file) => /^localization\/[^/]+\/localizations\.js$/.test(file),
	// Vendored libraries: just the files the app loads, plus their licenses.
	"lib": (file) =>
		/^lib\/[^/]+\.js$/.test(file) ||
		/^lib\/gif\.js\//.test(file) ||
		/^lib\/98\.css\/[^/]+\.css$/.test(file) ||
		/^lib\/os-gui\/(\$Window\.js|MenuBar\.js|parse-theme\.js|build\/)/.test(file) ||
		/^lib\/bmp-js\//.test(file) ||
		// (Firebase loads when a multi-user session starts: src/sessions.js)
		/^lib\/firebase\//.test(file) ||
		// (PDF.js loads its CMaps, fonts, color profiles and image decoders by URL: getDocument() in src/functions.js)
		/^lib\/pdf\.js\/(LICENSE$|build\/|cmaps\/|standard_fonts\/|iccs\/|wasm\/)/.test(file) ||
		// (tracky-mouse's images/ folder is for its own website and desktop app; Eye Gaze Mode only shows the logo)
		/^lib\/tracky-mouse\/(LICENSE\.txt$|core\/|images\/tracky-mouse-logo-512\.png$)/.test(file),
};

// Never shipped, wherever they are.
const never = (/** @type {string} */ file) =>
	/\.(map|psd|md|d\.ts|patch|sh)$/i.test(file) ||
	/(^|\/)\.[^/]+$/.test(file) || // dotfiles
	/(^|\/)(package(-lock)?\.json|tsconfig\.json|eslint\.config\.[cm]?js|cspell\.json)$/.test(file);

// Restrict recursive deletion to disposable build directories owned by this script.
if (path.dirname(dist) !== root || !/^(?:dist|[a-z0-9][a-z0-9_-]*-dist)$/i.test(path.basename(dist))) {
	throw new Error("Build output must be a direct child named dist or *-dist: " + dist);
}
const build_marker = path.join(dist, ".jspaint-build-output");
const output_stat = fs.lstatSync(dist, { throwIfNoEntry: false });
if (output_stat) {
	if (!output_stat.isDirectory() || output_stat.isSymbolicLink()) {
		throw new Error("Refusing non-directory or symlink output: " + dist);
	}
	if (fs.readdirSync(dist).length) {
		const marker_stat = fs.lstatSync(build_marker, { throwIfNoEntry: false });
		if (!marker_stat?.isFile() || marker_stat.isSymbolicLink() || fs.readFileSync(build_marker, "utf8") !== "jspaint static build\n") {
			throw new Error("Refusing nonempty unmarked output; move the old build aside first: " + dist);
		}
	}
}
fs.rmSync(dist, { recursive: true, force: true });
fs.mkdirSync(dist, { recursive: true });
fs.writeFileSync(build_marker, "jspaint static build\n");

let count = 0;
let bytes = 0;
const copy = (/** @type {string} */ relative) => {
	const target = path.join(dist, relative);
	fs.mkdirSync(path.dirname(target), { recursive: true });
	fs.copyFileSync(path.join(root, relative), target);
	count++;
	bytes += fs.statSync(target).size;
};

for (const file of files) {
	copy(file);
}

/** @param {string} directory */
const walk = (directory) => fs.readdirSync(path.join(root, directory), { withFileTypes: true }).flatMap((entry) => {
	const relative = `${directory}/${entry.name}`;
	return entry.isDirectory() ? walk(relative) : [relative];
});

for (const [folder, wanted] of Object.entries(folders)) {
	for (const file of walk(folder)) {
		if (wanted(file) && !never(file)) {
			copy(file);
		}
	}
}

console.log(`${path.relative(root, dist) || "."}: ${count} files, ${(bytes / 1024 / 1024).toFixed(1)} MB`);

generate_ai_manifest(dist);
if (nativeMultiplayer) {
	const index = path.join(dist, "index.html");
	let html = fs.readFileSync(index, "utf8");
	if (!html.includes('<meta charset="utf-8">')) { throw new Error("Missing charset marker"); }
	html = html.replace('<meta charset="utf-8">', '<meta charset="utf-8">\n\t<meta name="jspaint-multiplayer" content="websocket">');
	const csp = /(<meta http-equiv="Content-Security-Policy" content=")([^"]*)(")/;
	if (!csp.test(html)) { throw new Error("Missing CSP meta"); }
	html = html.replace(csp, (_match, before, policy, after) => {
		policy = policy.replace(/(script-src|connect-src)([^;]*);/g, (_directive, name, sources) =>
			name + " " + sources.trim().split(/\s+/).filter((source) => source && !/firebase/i.test(source)).join(" ") + (name === "connect-src" ? " wss: ws:" : "") + ";");
		return before + policy + after;
	});
	html = html.replace('<meta charset="utf-8">', '<meta charset="utf-8">\n\t<meta name="referrer" content="no-referrer">');
	fs.writeFileSync(index, html);
	fs.rmSync(path.join(dist, "lib/firebase"), { recursive: true, force: true });
}

if (optimizer) {
	await optimizer.optimize_production(dist, { profile: "pages" });
}
