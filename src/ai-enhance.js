// @ts-check
/* global $status_text, current_history_node */

// AI > Enhance!: a parody "AI upscaler", like "zoom... enhance!" in crime dramas.
// After a convincing progress dialog, it pixelates the picture (or the selection), and every Enhance
// on the same document makes the blocks bigger, while the status bar boasts about all the "detail" it added.
// It's one undoable step, so Undo brings the picture back.

import { $DialogWindow } from "./$ToolWindow.js";
import { E, get_help_folder_icon } from "./helpers.js";
import { apply_image_transformation } from "./image-manipulation.js";
import { capture_parody_target, parody_task } from "./parody-lifecycle.js";

const STEPS = [
	"Loading neural network...",
	"Counting pixels...",
	"Hallucinating details...",
	"Adding more pixels...",
	"Removing the extra pixels...",
	"Consulting a crime drama...",
	"Zoom... Enhance!",
];
const ETAS = ["3 seconds", "2 hours", "45 minutes", "1 second", "Calculating...", "Almost there", "0 seconds"];
const DURATION = 2600; // ms of very serious computation

/** Counts enhancements on the active history branch. */
const enhanced_steps = new WeakSet();
let busy = false;
function next_block_size() {
	let count = 0;
	for (let node = current_history_node; node; node = node.parent) {
		if (enhanced_steps.has(node)) { count++; }
	}
	return Math.min(64, 4 * 2 ** count);
}

/**
 * Pixelates `source` into `target` in square blocks (each block is the average of its pixels),
 * with a little extra saturation and contrast for that "AI-enhanced" look.
 * @param {HTMLCanvasElement} source
 * @param {CanvasRenderingContext2D} target_ctx
 * @param {number} block
 */
export function pixelate(source, target_ctx, block) {
	const small_width = Math.max(1, Math.ceil(source.width / block));
	const small_height = Math.max(1, Math.ceil(source.height / block));
	const small = /** @type {HTMLCanvasElement} */ (E("canvas"));
	small.width = small_width;
	small.height = small_height;
	const small_ctx = /** @type {CanvasRenderingContext2D} */ (small.getContext("2d"));
	small_ctx.imageSmoothingEnabled = true;
	small_ctx.imageSmoothingQuality = "high";
	small_ctx.drawImage(source, 0, 0, small_width * block, small_height * block, 0, 0, small_width, small_height);

	target_ctx.save();
	target_ctx.imageSmoothingEnabled = false;
	target_ctx.filter = "saturate(1.25) contrast(1.1)"; // ignored by browsers without canvas filters
	target_ctx.drawImage(small, 0, 0, small_width * block, small_height * block);
	target_ctx.restore();
}

export function show_enhance_dialog() {
	if (busy) { return; }
	busy = true;

	const $w = $DialogWindow("AI Upscale");
	$w.addClass("ai-enhance-window");
	const $step = $(E("p")).text(STEPS[0]).appendTo($w.$main);
	const $progress = $(E("progress")).attr({ max: 100, value: 0 }).appendTo($w.$main);
	const $eta = $(E("p")).text(`Estimated time remaining: ${ETAS[0]}`).appendTo($w.$main);
	const task = parody_task();
	const target = capture_parody_target();
	$w.$Button("Cancel", () => {
		$w.close();
	});
	$w.on("close", () => {
		task.cancel();
		busy = false;
	});
	$w.center();

	const started = performance.now();
	const tick = () => {
		if (task.signal.aborted) { return; }
		if (!target.is_current()) { $w.close(); return; }
		const t = Math.min(1, (performance.now() - started) / DURATION);
		// a progress bar that, like all progress bars, is mostly made up
		const shown = t < 0.9 ? Math.round(100 * Math.sqrt(t) * 0.94) : Math.round(100 * t);
		$progress.attr("value", shown);
		const step = Math.min(STEPS.length - 1, Math.floor(t * STEPS.length));
		$step.text(STEPS[step]);
		$eta.text(`Estimated time remaining: ${ETAS[step]}`);
		if (t < 1) {
			task.later(tick, 60);
			return;
		}
		$w.close();
		enhance();
	};
	tick();
}

/** Does the actual "enhancing". */
export function enhance() {
	const block = next_block_size();
	apply_image_transformation({
		name: "Enhance!",
		icon: get_help_folder_icon("p_stretch_both.png"),
	}, (original_canvas, _original_ctx, _new_canvas, new_ctx) => {
		pixelate(original_canvas, new_ctx, block);
	});
	enhanced_steps.add(current_history_node);
	const detail = (block * block * 100).toLocaleString("en-US");
	$status_text.text(`✨ Enhanced! Now with ${detail}% more detail. Enhance again for even more.`);
}
