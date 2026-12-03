import { assert, open_paint } from "./helpers.mjs";
const { page, close } = await open_paint();
try {
	const result = await page.evaluate(async () => {
		const { save_document_backup, read_document_backup, remove_document_backup } = await import("./src/layer-storage.js");
		const id = "atomic-backup-regression";
		let release;
		const gate = new Promise((resolve) => { release = resolve; });
		const layers = (value) => ({ version: 4, stickers: [], text_layers: [], blocks: [], page_properties: { value }, site_page: null });
		const first = save_document_backup(id, gate, "one", layers("one"));
		const second = save_document_backup(id, Promise.resolve(new Blob(["second"])), "two", layers("two"));
		release(new Blob(["first"]));
		await Promise.all([first, second]);
		const pair = await read_document_backup(id);
		// Abort the transaction after its requests have been queued.
		const put = IDBObjectStore.prototype.put;
		IDBObjectStore.prototype.put = function (value, key) {
			const request = put.call(this, value, key);
			if (key === "layers#" + id) { this.transaction.abort(); }
			return request;
		};
		let aborted = false;
		try { await save_document_backup(id, new Blob(["third"]), "three", layers("three")); } catch { aborted = true; } finally { IDBObjectStore.prototype.put = put; }
		const retained = await read_document_backup(id);
		await remove_document_backup(id);
		return { bitmap: await pair.blob.text(),
			layer: pair.layers.page_properties.value,
			aborted,
			retained: await retained.blob.text(),
			retainedLayer: retained.layers.page_properties.value,
			deleted: (await read_document_backup(id)) === null };
	});
	assert.deepEqual(result, { bitmap: "second", layer: "two", aborted: true, retained: "second", retainedLayer: "two", deleted: true });
} finally { await close(); }
console.log("atomic-backup: ok");
