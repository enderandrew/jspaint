// Keep the legacy positional output-directory option; optimization is opt-in.
export function parse_build_arguments(args, default_directory) {
	let directory;
	let optimized = false;
	let nativeMultiplayer = false;
	for (const arg of args) {
		if (arg === "--optimized") {
			optimized = true;
		}
		else if (arg === "--paint93") {
			nativeMultiplayer = true;
		}
		else if (arg.startsWith("-")) {
			throw new Error("Unknown build option: " + arg);
		}
		else if (directory !== undefined) {
			throw new Error("Expected at most one output directory");
		}
		else {
			directory = arg;
		}
	}
	return { directory: directory || default_directory, optimized, ...(nativeMultiplayer ? { nativeMultiplayer } : {}) };
}
