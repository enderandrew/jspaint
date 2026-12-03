import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
export function list_ai_sources(names) {
	const priority = ["jpg", "png", "webp", "jpeg"], choices = new Map();
	for (const name of names) {
		const match = /^ai-(\d+)\.(jpg|png|webp|jpeg)$/.exec(name);
		if (!match) { continue; }
		const number = Number(match[1]), previous = choices.get(number);
		if (!Number.isSafeInteger(number) || number < 1) { continue; }
		if (!previous || priority.indexOf(match[2]) < priority.indexOf(previous.extension) ||
			(match[2] === previous.extension && name < previous.name)) {
			choices.set(number, { name, extension: match[2] });
		}
	}
	return [...choices.entries()].sort((a, b) => a[0] - b[0]).map(([,item]) => "images/" + item.name);
}
export function generate_ai_manifest(root) {
	const directory = path.join(root, "images");
	const sources = list_ai_sources(fs.readdirSync(directory, { withFileTypes: true }).filter((entry) => entry.isFile()).map((entry) => entry.name));
	fs.writeFileSync(path.join(directory, "ai-manifest.json"), JSON.stringify({ version: 1, sources }, null, 2) + "\n");
	return sources;
}
const filename = fileURLToPath(import.meta.url);
if (process.argv[1] && path.resolve(process.argv[1]) === filename) {
	console.log("AI painting catalog:", generate_ai_manifest(path.resolve(path.dirname(filename), "..")).length, "images");
}
