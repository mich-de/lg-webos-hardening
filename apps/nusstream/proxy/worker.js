/**
 * NusStream embed proxy — Cloudflare Worker
 *
 * Vixcloud serves /embed/<id> only when the request carries a Referer from the
 * catalog site. A webOS app runs from file://, so its XHR has no Referer at all
 * and the browser forbids setting one. This worker performs that single request
 * server side and hands the HTML back with CORS enabled.
 *
 * Everything else (master playlist, variant, AES key, segments) is fetched
 * directly by the TV: those endpoints answer 200/206 with ACAO * without a
 * Referer, so no video traffic passes through here.
 *
 * Contract expected by the app (main.js, embedGet):
 *   GET /?u=<encoded embed url>&r=<encoded referer>&k=<key>
 *   -> body of the embed page (contains window.masterPlaylist {token, expires})
 *
 * Deploy: Cloudflare dashboard -> Workers & Pages -> Create -> Worker,
 * replace the sample code with this file, Deploy, copy the *.workers.dev URL.
 */

var KEY = 'nsk_7f3c2a9e14b8';
var UA = 'Mozilla/5.0 (Web0S; Linux/SmartTV) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/87.0.4280.88 Safari/537.36';

/* Only these hosts may be fetched, so the endpoint is not an open proxy. */
function allowed(u) {
	try {
		var h = new URL(u).hostname;
		return h === 'vixcloud.cc' || h === 'vixcloud.co' || /(^|\.)vix-content\.net$/.test(h);
	} catch (e) { return false; }
}

function text(body, status) {
	return new Response(body, {
		status: status || 200,
		headers: {
			'Content-Type': 'text/html; charset=utf-8',
			'Access-Control-Allow-Origin': '*',
			'Cache-Control': 'no-store'
		}
	});
}

export default {
	async fetch(req) {
		var q = new URL(req.url).searchParams;
		if (q.get('k') !== KEY) return text('forbidden', 403);

		var u = q.get('u') || '';
		var r = q.get('r') || 'https://streamingcommunityz.place/';
		if (!allowed(u)) return text('host not allowed', 400);

		var res = await fetch(u, { headers: { 'User-Agent': UA, 'Referer': r } });
		var body = await res.text();
		return text(body, res.status);
	}
};
