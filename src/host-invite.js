// @ts-check
// A prefixed, 128-bit lowercase hexadecimal bearer invitation. The prefix also
// prevents Windows 93's JSON5 command parser from interpreting it as a number.
/** @param {unknown} token @returns {token is string} */
export function valid_paint_invite(token) {
	return typeof token === "string" && token.length === 34 && /^p_[0-9a-f]{32}$/.test(token);
}
/** @param {string} token @param {string} origin @param {boolean} embedded @param {string} [pathname] */
export function paint_invite_link(token, origin, embedded, pathname = "/") {
	if (!valid_paint_invite(token)) { throw new Error("Invalid Paint invitation"); }
	const url = new URL(embedded ? "/" : pathname, origin);
	url.searchParams.set("paint", token);
	return url.href;
}
