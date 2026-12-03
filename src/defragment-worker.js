// @ts-check
/// <reference lib="webworker" />
import { sort_cluster_pixels } from "./defragment-sort.js";
const worker = /** @type {DedicatedWorkerGlobalScope} */ (/** @type {unknown} */ (self));
worker.onmessage = ({ data }) => {
	try {
		const bytes = new Uint8ClampedArray(data.buffer);
		sort_cluster_pixels(bytes);
		worker.postMessage({ buffer: bytes.buffer }, [bytes.buffer]);
	} catch (error) { worker.postMessage({ error: String(error) }); }
};
