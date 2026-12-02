import { assert, open_paint } from "./helpers.mjs";
const { page, close } = await open_paint();
try {
	const result = await page.evaluate(async () => {
		const history = await import("./src/history-storage.js");
		const tiles = await import("./src/tile-sync.js");
		const pool = await import("./src/canvas-pool.js");
		const nodes = [];
		// 20 MiB per image: the previous 12-image limit could retain 240 MiB.
		for (let i=0;i<10;i++) {
			const data = new ImageData(2048,2560);
			data.data[0]=i;
			nodes.push(history.install_history_image_storage({parent:nodes.at(-1)||null},data));
		}
		const stats=history.history_storage_stats(nodes);
		const recovered=nodes.map(node=>node.image_data.data[0]);
		const before=pool.scratch_canvas_stats();
		const image=new ImageData(129,65);
		image.data[0]=255; image.data[3]=255;
		const grid=tiles.tiles_of(image.width,image.height);
		for (const tile of grid) { tiles.encode_tile(image,tile); }
		const blobs=await tiles.encode_tiles_as_blobs(image,grid,2);
		const after=pool.scratch_canvas_stats();
		const decoded=await tiles.decode_tile_pixels(tiles.encode_tile(image,grid[0]),grid[0]);
		return { stats,recovered,allocated:after.allocated-before.allocated,reused:after.reused-before.reused,
			blobTypes:blobs.map(item=>item.blob.type),pixel:[...decoded.data.slice(0,4)] };
	});
	assert.ok(result.stats.raw_cache_bytes<=result.stats.raw_cache_hard_limit);
	assert.ok(result.stats.packed>0);
	assert.deepEqual(result.recovered,[0,1,2,3,4,5,6,7,8,9]);
	assert.ok(result.allocated<=3);
	assert.ok(result.reused>0);
	assert.ok(result.blobTypes.every(type=>type==="image/png"));
	assert.deepEqual(result.pixel,[255,0,0,255]);
} finally { await close(); }
console.log("performance-memory: ok");
