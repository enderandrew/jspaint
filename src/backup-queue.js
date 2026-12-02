// @ts-check
// Queue writes, reads and deletes for the same session. Different sessions do not block each other.
export function create_backup_queue() {
	/** @type {Map<string, Promise<unknown>>} */
	const tails = new Map();
	return {
		/** @template T @param {string} key @param {() => Promise<T> | T} task @returns {Promise<T>} */
		run(key, task) {
			const previous = tails.get(key) || Promise.resolve();
			const result = previous.catch(() => {}).then(task);
			const tail = result.then(() => {}, () => {});
			tails.set(key, tail);
			tail.then(() => { if (tails.get(key) === tail) { tails.delete(key); } });
			return result;
		},
	};
}
