import { assert, open_paint } from "./helpers.mjs";
const { page, close } = await open_paint();
try {
	await page.waitForFunction(() => typeof window.jspaint_open === "function" && !document.body.classList.contains("page-loading"));
	await page.evaluate(() => {
		window.__host_blob = new Promise((resolve) => {
			const canvas = document.createElement("canvas"); canvas.width = 17; canvas.height = 19;
			canvas.getContext("2d").fillRect(0, 0, 17, 19);
			canvas.toBlob(resolve, "image/png");
		});
	});
	const opened = await page.evaluate(async () => {
		const result = await window.jspaint_open(await window.__host_blob, "host-open.png");
		return { result, width: main_canvas.width, height: main_canvas.height, file_name };
	});
	assert.deepEqual(opened, { result: true, width: 17, height: 19, file_name: "host-open.png" });
	await page.evaluate(async () => {
		const { undoable } = await import("./src/functions.js");
		undoable({ name: "Dirty" }, () => { main_ctx.clearRect(0, 0, 1, 1); });
		window.__host_result = window.jspaint_open(await window.__host_blob, "should-not-open.png");
	});
	await page.getByRole("button", { name: "Cancel", exact: true }).click();
	assert.equal(await page.evaluate(() => window.__host_result), false);
	assert.equal(await page.evaluate(() => file_name), "host-open.png");
	await page.evaluate(async () => { window.__host_result = window.jspaint_open(await window.__host_blob, "should-not-open-2.png"); });
	await page.getByRole("button", { name: "Yes", exact: true }).click();
	await page.getByRole("button", { name: "Cancel", exact: true }).click();
	assert.equal(await page.evaluate(() => window.__host_result), false);
	assert.equal(await page.evaluate(() => file_name), "host-open.png");
} finally { await close(); }
console.log("host-open: ok");
