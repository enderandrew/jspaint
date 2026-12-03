// @ts-check
/* global $status_text */

// Image > Defragment Canvas: a parody of the Windows 98 Disk Defragmenter, for your picture.
// A dialog shows the picture as a grid of "clusters" and shuffles them into order, with a progress bar that
// stalls at 99% like it should. Then every pixel is really sorted: grouped by color (hue, then lightness),
// with white and transparent "free space" at the end. Stop cancels. It's one undoable step, on the picture or selection.

import { $DialogWindow } from "./$ToolWindow.js";
import { E, get_help_folder_icon, make_canvas } from "./helpers.js";
import { apply_image_transformation } from "./image-manipulation.js";
import { showMessageBox } from "./msgbox.js";
import { show_error_message } from "./functions.js";
import { capture_parody_target, parody_task } from "./parody-lifecycle.js";
import { cluster_key, FREE_SPACE, sort_cluster_pixels } from "./defragment-sort.js";
export { cluster_key } from "./defragment-sort.js";

const GRID_COLUMNS = 48;
const GRID_ROWS = 18;
const CELL = 8; // px per cluster in the dialog
const DURATION = 5000; // ms to sort the clusters
const STALL = 1200; // ms stuck at 99%, for authenticity

let busy = false;

/**
 * Sorts the pixels of a canvas by cluster_key(), into another canvas of the same size.
 * @param {HTMLCanvasElement & { ctx: CanvasRenderingContext2D }} source
 * @param {CanvasRenderingContext2D} target_ctx
 */
export function defragment_pixels(source, target_ctx) {
	const image_data = source.ctx.getImageData(0, 0, source.width, source.height);
	sort_cluster_pixels(image_data.data);
	target_ctx.putImageData(image_data, 0, 0);
}

/**
 * The picture (or selection) as a grid of average colors, one per cluster.
 * @param {HTMLCanvasElement} source
 * @returns {{ color: string, key: number }[]}
 */
function read_clusters(source) {
	const small = make_canvas(GRID_COLUMNS, GRID_ROWS);
	small.ctx.imageSmoothingEnabled = true;
	small.ctx.imageSmoothingQuality = "high";
	small.ctx.drawImage(source, 0, 0, GRID_COLUMNS, GRID_ROWS);
	const d = small.ctx.getImageData(0, 0, GRID_COLUMNS, GRID_ROWS).data;
	const clusters = [];
	for (let i = 0; i < d.length; i += 4) {
		const key = cluster_key(d[i], d[i + 1], d[i + 2], d[i + 3]);
		clusters.push({ color: key === FREE_SPACE ? "#fff" : `rgb(${d[i]}, ${d[i + 1]}, ${d[i + 2]})`, key });
	}
	return clusters;
}

/** @param {ReturnType<typeof capture_parody_target>} target @param {AbortSignal} signal */
async function compute_sorted(target, signal) {
	const read = () => target.canvas.ctx.getImageData(0, 0, target.width, target.height);
	if (signal.aborted || !target.is_current()) { return null; }
	// Transfer the pixel buffer, so worker processing doesn't clone the bitmap.
	let worker;
	try {
		worker = new Worker(new URL("src/defragment-worker.js", document.baseURI), { type: "module" });
		const data = read();
		const buffer = await new Promise((resolve, reject) => {
			const abort = () => reject(new DOMException("Canceled", "AbortError"));
			signal.addEventListener("abort", abort, { once: true });
			worker.onmessage = (event) => {
				signal.removeEventListener("abort", abort);
				if (event.data.error) { reject(new Error(event.data.error)); } else { resolve(event.data.buffer); }
			};
			worker.onerror = (event) => { event.preventDefault(); signal.removeEventListener("abort", abort); reject(new Error("Defragment worker unavailable")); };
			worker.postMessage({ buffer: data.data.buffer }, [data.data.buffer]);
		});
		if (signal.aborted || !target.is_current()) { return null; }
		return new ImageData(new Uint8ClampedArray(buffer), target.width, target.height);
	} catch (error) {
		if (signal.aborted || !target.is_current()) { return null; }
		// Browser/file-protocol/worker restrictions: preserve the effect with a synchronous fallback.
		console.warn("Defragment worker unavailable; using local sorting", error);
		const data = read(); sort_cluster_pixels(data.data); return data;
	} finally { worker?.terminate(); }
}

export function show_defragment_dialog() {
	if (busy) { return; }
	busy = true;
	const target = capture_parody_target();
	const source = target.canvas;
	const task = parody_task();
	const clusters = read_clusters(source);
	const total = clusters.length;
	const target_order = [...clusters].sort((a, b) => a.key - b.key);

	const $w = $DialogWindow("Defragmenting Canvas");
	$w.addClass("defragment-window");
	$w.$main.css({ padding: "8px", display: "flex", flexDirection: "column", gap: "6px" });
	const grid = make_canvas(GRID_COLUMNS * CELL, GRID_ROWS * CELL);
	$(grid).addClass("inset-deep").css({ display: "block", background: "#fff" }).appendTo($w.$main);
	const $legend = $(E("div")).css({ display: "flex", gap: "12px", fontSize: "11px" }).appendTo($w.$main);
	for (const [color, label] of [["#00a", "Optimized"], ["#f00", "Reading"], ["#0c0", "Writing"], ["#fff", "Free space"]]) {
		$(E("span")).css({ display: "inline-flex", alignItems: "center", gap: "4px" }).append(
			$(E("span")).css({ width: "10px", height: "10px", background: color, border: "1px solid #000", display: "inline-block" }),
			document.createTextNode(label),
		).appendTo($legend);
	}
	const $status = $(E("p")).css({ margin: "4px 0 0" }).text("Reading drive information...").appendTo($w.$main);
	const $progress = $(E("progress")).attr({ max: 100, value: 0 }).css({ width: "100%" }).appendTo($w.$main);
	const $percent = $(E("p")).css({ margin: 0 }).text("0% complete").appendTo($w.$main);
	let canceled = false;
	let finishing = false;
	$w.$Button("Stop", () => { $w.close(); });
	$w.on("close", () => {
		canceled = true;
		task.cancel();
		busy = false;
	});
	$w.center();

	/** @param {number} [reading] @param {number} [writing] */
	const draw = (reading = -1, writing = -1) => {
		grid.ctx.fillStyle = "#fff";
		grid.ctx.fillRect(0, 0, grid.width, grid.height);
		clusters.forEach((cluster, i) => {
			const x = (i % GRID_COLUMNS) * CELL;
			const y = Math.floor(i / GRID_COLUMNS) * CELL;
			grid.ctx.fillStyle = i === reading ? "#f00" : i === writing ? "#0c0" : cluster.color;
			grid.ctx.fillRect(x + 1, y + 1, CELL - 1, CELL - 1);
			if (i < placed && cluster.key !== FREE_SPACE) { // optimized: a blue frame
				grid.ctx.strokeStyle = "#00a";
				grid.ctx.strokeRect(x + 1.5, y + 1.5, CELL - 2, CELL - 2);
			}
		});
	};

	// A selection sort, a few swaps per tick, so you can watch the clusters move into place
	let placed = 0;
	const started = performance.now();
	let stalled_at = 0;
	const tick = () => {
		if (canceled) { return; }
		if (!target.is_current()) { $w.close(); return; }
		const elapsed = performance.now() - started;
		const goal = Math.min(total, Math.ceil(total * Math.min(1, elapsed / DURATION)));
		let reading = -1;
		let writing = -1;
		while (placed < goal) {
			const wanted = target_order[placed];
			const from = clusters.indexOf(wanted, placed);
			[clusters[placed], clusters[from]] = [clusters[from], clusters[placed]];
			reading = from;
			writing = placed;
			placed++;
		}
		draw(reading, writing);
		const percent = Math.min(99, Math.floor(100 * placed / total));
		$progress.attr("value", percent);
		$percent.text(`${percent}% complete`);
		$status.text(placed < total ? `Defragmenting file system... cluster ${placed.toLocaleString("en-US")} of ${total.toLocaleString("en-US")}` : "Almost done...");
		if (placed < total) {
			task.later(tick, 50);
			return;
		}
		stalled_at ||= performance.now();
		if (performance.now() - stalled_at < STALL) {
			task.later(tick, 100);
			return;
		}
		if (!finishing) { finishing = true; void finish(); }
	};
	const finish = async () => {
		$status.text("Optimizing pixel clusters...");
		try {
			const sorted = await compute_sorted(target, task.signal);
			if (!sorted || canceled || !target.is_current()) { if (!canceled) { $w.close(); } return; }
			$progress.attr("value", 100);
			$percent.text("100% complete");
			const width = target.width, height = target.height;
			apply_image_transformation({
				name: "Defragment Canvas",
				icon: get_help_folder_icon("p_invert.png"),
			}, (_original_canvas, _original_ctx, _new_canvas, new_ctx) => {
				new_ctx.putImageData(sorted, 0, 0);
			});
			$w.close();
			const pixels = (width * height).toLocaleString("en-US");
			$status_text.text(`Defragmentation complete. ${pixels} pixels are now contiguous. 0 bytes freed.`);
			showMessageBox({
				title: "Defragmenting Canvas",
				iconID: "info",
				message: `Defragmentation of your picture is complete.\n\nAll ${pixels} pixels are now stored contiguously, for faster access. You may notice a slight change in appearance.`,
			});
		} catch (error) {
			if (!task.signal.aborted) { $w.close(); show_error_message("Defragmentation failed.", error); }
		}
	};
	draw();
	task.later(tick, 400);
}
