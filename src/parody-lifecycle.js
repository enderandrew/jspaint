// @ts-check
/* global root_history_node, current_history_node, main_canvas, selection */
export function capture_parody_target() {
	const root = root_history_node, node = current_history_node, selected = selection;
	const canvas = selected ? selected.source_canvas : main_canvas;
	const width = canvas.width, height = canvas.height, x = selected?.x, y = selected?.y;
	return { canvas,
		width,
		height,
		is_current() {
			return root_history_node === root && current_history_node === node && selection === selected &&
				(selected ? selected.source_canvas : main_canvas) === canvas &&
				canvas.width === width && canvas.height === height && selected?.x === x && selected?.y === y;
		} };
}

export function parody_task() {
	const controller = new AbortController();
	/** @type {Set<ReturnType<typeof setTimeout>>} */
	const timers = new Set();
	return {
		signal: controller.signal,
		cancel() {
			if (controller.signal.aborted) { return; }
			for (const timer of timers) { clearTimeout(timer); }
			timers.clear();
			controller.abort();
		},
		/** @param {()=>void} callback @param {number} delay */
		later(callback, delay) {
			if (controller.signal.aborted) { return; }
			const timer = setTimeout(() => {
				timers.delete(timer);
				if (!controller.signal.aborted) { callback(); }
			}, delay);
			timers.add(timer);
		},
	};
}

/** @type {{ name: string, stop: ()=>void } | null} */
let owner = null;
/** @param {string} name @param {()=>void} stop */
export function claim_parody_ink(name, stop) {
	if (owner && owner.name !== name) {
		const previous = owner; owner = null; previous.stop();
	}
	owner = { name, stop };
}
/** @param {string} name */
export function release_parody_ink(name) {
	if (owner?.name === name) { owner = null; }
}
