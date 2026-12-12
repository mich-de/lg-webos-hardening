/* NusStream 0.6.9 — Netflix TV 2025 Edition — org.nusstream.app
 * Vanilla JS ES5, target webOS 5.x / Chromium 68.
 * Novità 0.6.9:
 *   - Pulsante "Root" in Info/Diagnostica: apre https://cani.rootmy.tv/?q=<modello>
 *     nel browser della TV (deep link verificato: legge ?q= e aggiorna l'URL)
 *   - Il modello viene dalla stessa lettura getSystemInfo già in cache (diag.dev),
 *     nessuna chiamata Luna aggiuntiva e nessun verdetto locale inventato
 *   - Senza modello noto apre la home di cani.rootmy.tv; se la TV non ha un browser
 *     raggiungibile mostra il toast "Browser non disponibile su questa TV"
 * Novità 0.6.8:
 *   - Proxy a IP FISSO (PC/NAS/Raspberry/router): embed + playlist + segmenti dallo stesso
 *     indirizzo. I token Vixcloud sono legati all'IP, quindi un worker senza IP stabile
 *     non basta (403 al primo segmento): rimosso.
 *   - proxyUrl(): con `nusstream.proxy` configurato anche la playlist passa dal proxy
 *   - Senza proxy né root resta il handoff al browser TV
 * Novità 0.6.7:
 *   - Proxy cloud (Cloudflare Worker): embed con Referer (poi rivelatosi insufficiente)
 * Novità 0.6.6:
 *   - Handoff: se il player non può riprodurre (Vixcloud 403 senza Referer) apre il titolo
 *     nel browser interno della TV (pulsante "Apri nel browser TV")
 *   - resolveStream: fetch diretto dell'iframe (niente gate isScPayload) + regex embed
 *     sia /embed/<id> sia /embed/?token=; errore "embed 403 ..." al posto del falso "HTTP 200"
 * Novità 0.6.5:
 *   - Diagnostica onesta: proxy n/d sulla TV (127.0.0.1 è la TV), niente "serve VPN"
 *   - ispBlockCheck: unknown senza root/curl; verdetto "unreachable" per dominio morto
 *   - Preflight: testi proxy/hbchannel/isp/catalog corretti
 * Novità 0.6.4:
 *   - SEEDS: streamingcommunityz.place come dominio primario
 *   - Bypass: traccia anche i fetch XHR reali ("non necessario (XHR ok)")
 *   - Etichetta versione reale: webOS <sdkVersion> · Chromium <n> (runtime, no testi fissi)
 *   - CSS: rimossi i gap (ignorati da Chromium 68) → margini sui figli
 * Novità 0.6.3:
 *   - Code review fixes: cache DoH solo su NOERROR+A, verdetto "unknown" invece di falso OK,
 *     timeout curl --doh-url/--resolve, single-flight del probe catalogo, Date via getResponseHeader
 * Novità 0.6.2:
 *   - Info & Diagnostica: righe DoH (cloudflare/google + latenza + IP) e Bypass (--doh-url/--resolve/hbchannel/xhr)
 *   - Errore bridge/HBChannel esposto in chiaro nel preflight
 * Novità 0.6.1:
 *   - Diagnosi blocco ISP del DNS: DoH (cloudflare/google) + curl --doh-url / --resolve
 *   - Preflight "Cosa manca": bridge, hbchannel, shell, orologio, internet, DoH, proxy, catalogo
 * Novità 0.4.1:
 *   - Fix Glitches & Stutter: Web Worker HLS abilitato per demuxing multithread + buffer controllato
 *   - Dati Video Reali: Risoluzione reale rilevata dal flusso (4K / 1080p FHD / 720p HD / SD), bitrate effettivo, codec H.264/H.265
 *   - Selettore Audio & Sottotitoli: Pannello rapido per cambiare traccia lingua (es. Italiano, Inglese) e sottotitoli (Forced, Completi, Disattivati)
 *   - Rimossi badge fittizi: Solo metadati autentici estratti dall'HLS master playlist
 *   - Navigation Rail laterale espandibile Netflix 2025
 *   - Ricerca TV con tastiera QWERTY integrata
 *   - Watchlist persistente e In-Player Drawer episodi
 */
(function () {
'use strict';

/* ---------------- Config ---------------- */
var SEEDS = [
	'https://streamingcommunityz.place',
	'https://streamingcommunityz.dad',
	'https://streamingcommunityz.store',
	'https://streamingcommunityz.one',
	'https://streamingcommunityz.build'
];
var CDN0 = 'https://cdn.streamingcommunityz.dad/images/';
var LS_HOST = 'nusstream.net';
var LS_PROG = 'nusstream.prog';
var LS_WATCH = 'nusstream.watchlist';
var LS_USERS = 'nusstream.users';
var LS_ACTIVE = 'nusstream.active';
var PROG_MAX = 30, PROG_MIN = 0.02, PROG_END = 0.95;

/* ---------------- Helpers ---------------- */
function $(id) { return document.getElementById(id); }
function decEnt(s) {
	var t = String(s == null ? '' : s);
	for (var i = 0; i < 2; i++) {
		t = t.replace(/&#x([0-9a-fA-F]+);/g, function (m, h) {
			var n = parseInt(h, 16);
			return String.fromCodePoint ? String.fromCodePoint(n) : String.fromCharCode(n);
		}).replace(/&#(\d+);/g, function (m, d) {
			var n = +d;
			return String.fromCodePoint ? String.fromCodePoint(n) : String.fromCharCode(n);
		})
		.replace(/&quot;/g, '"').replace(/&apos;/g, "'")
		.replace(/&lt;/g, '<').replace(/&gt;/g, '>')
		.replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&');
	}
	return t;
}
function esc(s) { return decEnt(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
/* Background images: deferred via data-bg + one shared IntersectionObserver.
   imgAttr(u) emits the markup attribute; setBg(el, u) is the direct-element path.
   Images start loading only ~300px before entering the viewport. */
var bgIO = null, bgMO = null, bgObs = [];
function bgLazyOk() {
	return ('IntersectionObserver' in window) && ('MutationObserver' in window);
}
function bgApply(el) {
	var u = el.getAttribute('data-bg');
	if (!u) return;
	el.style.backgroundImage = 'url("' + u.replace(/"/g, '%22') + '")';
}
function bgWatch(el) {
	if (!el || !el.getAttribute) return;
	if (!el.getAttribute('data-bg')) return;
	if (el.getAttribute('data-bg-done')) return;
	el.setAttribute('data-bg-done', '1');
	if (!bgLazyOk()) { bgApply(el); return; }
	if (!bgIO) {
		bgIO = new IntersectionObserver(function (ents) {
			for (var i = 0; i < ents.length; i++) {
				if (!ents[i].isIntersecting) continue;
				bgApply(ents[i].target);
				bgIO.unobserve(ents[i].target);
			}
		}, { rootMargin: '300px' });
	}
	bgIO.observe(el);
	bgObs.push(el);
}
/* Cards are rebuilt by innerHTML; drop detached targets so the observer list stays small. */
function bgPrune() {
	var keep = [];
	for (var i = 0; i < bgObs.length; i++) {
		var el = bgObs[i];
		if (el.isConnected === false) { try { bgIO.unobserve(el); } catch (e) {} }
		else keep.push(el);
	}
	bgObs = keep;
}
function imgAttr(u) { return u ? ' data-bg="' + esc(u) + '"' : ''; }
function setBg(el, u) {
	if (!el) return;
	if (bgIO) bgIO.unobserve(el);
	el.removeAttribute('data-bg-done');
	el.style.backgroundImage = '';
	if (!u) { el.removeAttribute('data-bg'); return; }
	el.setAttribute('data-bg', String(u));
	bgWatch(el);
}
function bgScan(root) {
	if (!root || !root.querySelectorAll) return;
	var l = root.querySelectorAll('[data-bg]');
	for (var i = 0; i < l.length; i++) bgWatch(l[i]);
}
function bgBoot() {
	bgScan(document);
	if (!bgLazyOk()) return;
	bgMO = new MutationObserver(function (recs) {
		for (var i = 0; i < recs.length; i++) {
			var an = recs[i].addedNodes;
			for (var j = 0; j < an.length; j++) {
				var n = an[j];
				if (!n || n.nodeType !== 1) continue;
				bgWatch(n);
				bgScan(n);
			}
		}
		if (bgObs.length > 300) bgPrune();
	});
	bgMO.observe(document.body, { childList: true, subtree: true });
}
function lsGet(k, d) { try { var v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } }
function lsSet(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { } }
function mmss(sec) {
	if (!isFinite(sec) || sec < 0) sec = 0;
	var s = Math.floor(sec), m = Math.floor(s / 60), hh = Math.floor(m / 60);
	m %= 60; s %= 60;
	function p(n) { return (n < 10 ? '0' : '') + n; }
	return (hh ? hh + ':' : '') + p(m) + ':' + p(s);
}
function pct(x) { return Math.max(0, Math.min(100, Math.round(x * 100))); }
function scrIn(el, inline) {
	if (!el || !el.scrollIntoView) return;
	if (inline) el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
	else el.scrollIntoView({ block: 'nearest' });
}
function clockTick() {
	if (document.body.classList.contains('in-player')) return;
	var d = new Date(), p = function (n) { return (n < 10 ? '0' : '') + n; };
	var h = p(d.getHours()), m = p(d.getMinutes()), s = p(d.getSeconds());
	if ($('clock')) $('clock').textContent = h + ':' + m + ':' + s;
	if ($('side-clock')) $('side-clock').textContent = h + ':' + m;
}
var HINTS = {
	home: '← Menu · ↑↓ Righe · ←→ Sfoglia · OK Guarda/Apri',
	sidebar: '↑↓ Voci menu · OK Seleziona · → Torna ai contenuti',
	hero: '← Menu · ←→ Riproduci / Info / Lista · ↓ Catalogo · OK Conferma',
	browse: '← Menu · ↑ Filtri · ←→↑↓ Sfoglia · OK Apri · Back Home',
	detail: 'OK Riproduci · ↓ Stagioni ed episodi · Back Torna',
	episodes: '←→↑↓ Seleziona episodio · OK Avvia · Back Torna',
	search: 'Tastiera: ←→↑↓ seleziona · OK inserisci · ↓ Risultati · Back Chiudi',
	credits: '←→ Pulsanti · OK Esegui / Aggiorna · Back Torna',
	proxy: 'Tastiera TV: digita l\'indirizzo · OK Salva · Back Annulla',
	profili: '←→ Profilo · ↓ Azioni · OK Entra · Back Torna',
	profilinome: '←→↑↓ Seleziona lettera · OK Scrivi · Back Annulla',
	play: '↑ Opzioni & Trama · OK Pausa/Play · ←→ Seek · Giallo: Audio/Sub · Verde: Episodi · Back Esci'
};
function setHint(k) {
	var el = $('hinttext');
	if (el) el.textContent = (typeof k === 'string' && HINTS[k]) ? HINTS[k] : (k || '');
}

var exitBackCount = 0;
var exitBackTimer = null;

function showExitToast(appName) {
	exitBackCount++;
	if (exitBackCount >= 2) {
		clearTimeout(exitBackTimer);
		try { window.close(); } catch (err) {}
		return;
	}
	var toast = $('exit-toast');
	if (!toast) {
		toast = document.createElement('div');
		toast.id = 'exit-toast';
		toast.className = 'exit-toast';
		document.body.appendChild(toast);
	}
	toast.textContent = 'Premi di nuovo Back per uscire da ' + appName;
	toast.classList.add('show');
	clearTimeout(exitBackTimer);
	exitBackTimer = setTimeout(function () {
		exitBackCount = 0;
		if (toast) toast.classList.remove('show');
	}, 2500);
}

/* ---------------- Profili multi-utente ---------------- */
var AV_COLORS = ['#E50914', '#2563EB', '#22C55E', '#A855F7', '#F59E0B', '#06B6D4', '#EC4899'];
var PF_MAX = 6;

function usersGet() {
	var u = lsGet(LS_USERS, null);
	if (!u || !u.length || !u[0] || !u[0].id) {
		// migrazione: i dati legacy diventano il profilo 1
		var legacyP = lsGet(LS_PROG, null), legacyW = lsGet(LS_WATCH, null);
		u = [{ id: 1, name: 'Profilo 1', color: AV_COLORS[0] }];
		lsSet(LS_USERS, u);
		lsSet(LS_ACTIVE, 1);
		if (legacyP) lsSet(LS_PROG + '.1', legacyP);
		if (legacyW) lsSet(LS_WATCH + '.1', legacyW);
	}
	return u;
}
function usersSet(u) { lsSet(LS_USERS, u); }
function activeId() {
	var a = lsGet(LS_ACTIVE, 0), us = usersGet();
	for (var i = 0; i < us.length; i++) if (us[i].id === a) return a;
	lsSet(LS_ACTIVE, us[0].id);
	return us[0].id;
}
function activeUser() {
	var us = usersGet(), id = activeId();
	for (var i = 0; i < us.length; i++) if (us[i].id === id) return us[i];
	return us[0];
}
function uKey(base) { return base + '.' + activeId(); }
function lsDel(k) { try { localStorage.removeItem(k); } catch (e) { } }

/* ---------------- Watchlist (La mia lista) ---------------- */
function watchGet() { return lsGet(uKey(LS_WATCH), []); }
function watchHas(url) {
	var list = watchGet();
	for (var i = 0; i < list.length; i++) if (list[i].url === url) return true;
	return false;
}
function watchToggle(it) {
	if (!it || !it.url) return false;
	var list = watchGet(), idx = -1;
	for (var i = 0; i < list.length; i++) {
		if (list[i].url === it.url) { idx = i; break; }
	}
	var inList = false;
	if (idx >= 0) {
		list.splice(idx, 1);
		inList = false;
	} else {
		list.unshift(refItem(it));
		if (list.length > 50) list.pop();
		inList = true;
	}
	lsSet(uKey(LS_WATCH), list);
	return inList;
}
function watchShelf() {
	var w = watchGet();
	return w.length ? { title: 'LA MIA LISTA', items: w, watch: true } : null;
}

/* ---------------- Toast Non Invasivo & WebOS Root Bridge ---------------- */
var appToastTimer = null;
function showAppToast(msg, isWarn, durMs) {
	var el = $('app-toast');
	if (!el) return;
	el.textContent = msg;
	el.className = 'app-toast' + (isWarn ? ' warn' : '') + ' show';
	clearTimeout(appToastTimer);
	appToastTimer = setTimeout(function () {
		el.classList.remove('show');
	}, durMs || 5500);
}

var TV = (function () {
	var EXEC = 'luna://org.webosbrew.hbchannel.service/exec';
	var UA_TV = 'Mozilla/5.0 (Web0S; Linux/SmartTV) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/68.0.3440.106 Safari/537.36';

	function hasBridge() {
		return typeof window.PalmServiceBridge === 'function';
	}
	function q(s) {
		return "'" + String(s == null ? '' : s).replace(/'/g, "'\\''") + "'";
	}
	function luna(uri, params, timeoutMs, cb) {
		if (!hasBridge()) { cb({ ok: false, err: 'no-bridge' }); return; }
		var br, done = false, tm;
		function fin(res) {
			if (done) return;
			done = true;
			clearTimeout(tm);
			try { if (br && br.cancel) br.cancel(); } catch (e) {}
			cb(res);
		}
		tm = setTimeout(function () { fin({ ok: false, err: 'timeout' }); }, timeoutMs || 10000);
		try {
			br = new window.PalmServiceBridge();
			br.onservicecallback = function (msg) {
				var d;
				try { d = JSON.parse(msg); } catch (e) { fin({ ok: false, err: 'json' }); return; }
				if (d && d.returnValue === false) fin({ ok: false, err: d.errorText || 'luna-err', data: d });
				else fin({ ok: true, data: d || {} });
			};
			br.call(uri, JSON.stringify(params || {}));
		} catch (e) {
			fin({ ok: false, err: String(e && e.message || e) });
		}
	}
	function exec(cmd, timeoutMs, cb) {
		luna(EXEC, { command: cmd }, timeoutMs || 12000, function (r) {
			if (!r.ok) {
				if (String(cmd) === 'echo ok' && r.err) diag.hbcErr = String(r.err);
				cb({ ok: false, out: '', err: r.err });
				return;
			}
			cb({ ok: true, out: String((r.data && r.data.stdoutString) || ''), data: r.data });
		});
	}
	function httpGet(url, referer, extraHdr, timeoutSec, cb) {
		var t = timeoutSec || 12;
		var cmd = 'if command -v curl >/dev/null 2>&1; then curl -sL --compressed -m ' + t
			+ ' -A ' + q(UA_TV)
			+ (referer ? ' -e ' + q(referer) : '')
			+ (extraHdr ? ' -H ' + q(extraHdr) : '')
			+ ' ' + q(url)
			+ '; else wget -q -T ' + t + ' -U ' + q(UA_TV)
			+ (referer ? ' --header=' + q('Referer: ' + referer) : '')
			+ (extraHdr ? ' --header=' + q(extraHdr) : '')
			+ ' -O - ' + q(url) + '; fi';
		exec(cmd, (t + 4) * 1000, cb);
	}
	return { hasBridge: hasBridge, q: q, luna: luna, exec: exec, httpGet: httpGet, UA: UA_TV };
})();

/* Stato condiviso della diagnostica di rete (visibile in Info & Diagnostica) */
var diag = { dohVia: '', dohMs: 0, dohIp: '', dohErr: '', bypass: '', hbcErr: '', dev: null };

/* ---------------- Motore Rete & Auto-Discovery Domini ---------------- */
var TLDS_ALL = [
	'place', 'dad', 'store', 'one', 'build', 'ltd', 'pro', 'live', 'club', 'buzz', 'sbs',
	'cfd', 'quest', 'hair', 'mom', 'cyou', 'icu', 'fun', 'xyz', 'space', 'vip',
	'top', 'click', 'win', 'cool', 'life', 'monster', 'site', 'online', 'cloud', 'rest'
];
var eng = lsGet(LS_HOST, null) || { host: SEEDS[0], cdn: CDN0, confirmed: false, extraSeeds: [] };
if (!eng.host) eng.host = SEEDS[0];
if (!eng.cdn) eng.cdn = CDN0;
if (!Array.isArray(eng.extraSeeds)) eng.extraSeeds = [];

var prefetchedOrigins = {};
function ensurePreconnect(url) {
	var m = /^(https?:\/\/[^/]+)/.exec(url || '');
	if (!m || prefetchedOrigins[m[1]]) return;
	prefetchedOrigins[m[1]] = 1;
	try {
		var l = document.createElement('link');
		l.rel = 'preconnect';
		l.href = m[1];
		document.head.appendChild(l);
	} catch (e) {}
}
function deriveCdn(host) {
	var m = /^https?:\/\/([^/]+)/.exec(host || '');
	return m ? ('https://cdn.' + m[1].replace(/^www\./, '') + '/images/') : CDN0;
}
function engSave() {
	lsSet(LS_HOST, { host: eng.host, cdn: eng.cdn, confirmed: !!eng.confirmed, extraSeeds: eng.extraSeeds || [] });
	ensurePreconnect(eng.host);
	ensurePreconnect(eng.cdn);
}
ensurePreconnect(eng.host);
ensurePreconnect(eng.cdn);

function netGet(url, accept, cb, customTimeout) {
	var x = new XMLHttpRequest(), done = false;
	function fin(res) { if (done) return; done = true; cb(res); }
	x.open('GET', url, true);
	x.timeout = customTimeout || 10000;
	if (accept) x.setRequestHeader('Accept', accept);
	x.onload = function () { fin({ ok: x.status >= 200 && x.status < 300, status: x.status, text: x.responseText || '' }); };
	x.onerror = x.ontimeout = function () { fin({ ok: false, status: 0, text: '' }); };
	try { x.send(null); } catch (e) { fin({ ok: false, status: 0, text: '' }); }
	return x;
}

function isScPayload(text) {
	if (!text || text.length < 20) return false;
	if (text.indexOf('data-page="') >= 0 && /streamingcommunity/i.test(text)) return true;
	if (text.charAt(0) === '{' && (text.indexOf('"data":[') >= 0 || text.indexOf('"current_page"') >= 0)) return true;
	return false;
}

function dataPage(html) {
	var m = /data-page="(.*?)"\s*>/.exec(html || '');
	if (!m) return null;
	var raw = decEnt(m[1]);
	try { var j = JSON.parse(raw); cfgSync(j); return j; } catch (e) {
		try {
			var j2 = JSON.parse(m[1].replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&'));
			cfgSync(j2); return j2;
		} catch (e2) { return null; }
	}
}
function cfgSync(page) {
	var p = page && page.props ? page.props : null, dirty = false;
	if (p && typeof p.app_url === 'string' && p.app_url && /streamingcommunity/i.test(p.app_url)) {
		var h = p.app_url.replace(/\/+$/, '');
		if (h && h !== eng.host) { eng.host = h; eng.confirmed = true; dirty = true; }
		else if (!eng.confirmed) { eng.confirmed = true; dirty = true; }
	}
	if (p && typeof p.cdn_url === 'string' && p.cdn_url) {
		var c = p.cdn_url.replace(/\/+$/, '') + '/images/';
		if (c !== eng.cdn) { eng.cdn = c; dirty = true; }
	}
	if (dirty) engSave();
}

function buildSeedCandidates(excludeHost) {
	var list = [], seen = {}, i;
	function add(h) {
		if (!h) return;
		h = String(h).replace(/\/+$/, '');
		if (!/^https:\/\//.test(h) || h === excludeHost || seen[h]) return;
		seen[h] = 1;
		list.push(h);
	}
	if (eng.host && eng.host !== excludeHost) add(eng.host);
	for (i = 0; i < (eng.extraSeeds || []).length; i++) add(eng.extraSeeds[i]);
	for (i = 0; i < SEEDS.length; i++) add(SEEDS[i]);
	for (i = 0; i < TLDS_ALL.length; i++) add('https://streamingcommunityz.' + TLDS_ALL[i]);
	return list;
}

function adoptHost(newHost, newCdn, htmlIfAny) {
	var h = String(newHost || '').replace(/\/+$/, '');
	if (!h) return;
	var prev = eng.host;
	eng.host = h;
	eng.cdn = newCdn ? (String(newCdn).replace(/\/+$/, '').replace(/\/images$/, '') + '/images/') : deriveCdn(h);
	eng.confirmed = true;
	if (eng.extraSeeds.indexOf(h) < 0) {
		eng.extraSeeds.unshift(h);
		if (eng.extraSeeds.length > 6) eng.extraSeeds.length = 6;
	}
	if (htmlIfAny) dataPage(htmlIfAny);
	engSave();
	if (prev && prev !== eng.host) cacheClear();
}

/* Probe singolo host (XHR; se fallisce prova root curl con bypass DNS ISP via DoH) */
function probeCandidateHost(cand, timeoutMs, cb) {
	netGet(cand + '/', '', function (r) {
		if (r.ok && isScPayload(r.text)) {
			diag.bypass = 'xhr';
			cb({ ok: true, host: cand, text: r.text, via: 'xhr' });
			return;
		}
		if (!TV.hasBridge()) { cb({ ok: false }); return; }
		probeHostViaCurl(cand, Math.min(timeoutMs || 4500, 12000), function (pr) {
			if (pr && pr.ok) { cb(pr); return; }
			cb({ ok: false });
		});
	}, timeoutMs || 4800);
}

/* ---------------- DNS-over-HTTPS & diagnosi blocco ISP ---------------- */
var DOH_CF = 'https://cloudflare-dns.com/dns-query';
var DOH_G = 'https://dns.google/resolve';
var dohCache = {};
var curlDohOk = null; /* null=non rilevato, true/false=cache */

function hostOf(u) {
	var m = /^(?:https?:\/\/)?([^\/:?#]+)/.exec(String(u == null ? '' : u));
	return m ? m[1] : '';
}
function isBadIp(ip) {
	var s = String(ip || '');
	if (!s) return true;
	if (s === '0.0.0.0' || s === '127.0.0.1' || s === '::1') return true;
	var m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(s);
	if (!m) return false;
	var a = parseInt(m[1], 10), b = parseInt(m[2], 10);
	if (a === 0 || a === 10 || a === 127) return true;
	if (a === 172 && b >= 16 && b <= 31) return true;
	if (a === 192 && b === 168) return true;
	if (a === 169 && b === 254) return true;
	return false;
}
function firstSaneIp(ips) {
	var i, s, m, j, ok;
	for (i = 0; i < (ips || []).length; i++) {
		s = String(ips[i] || '');
		m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(s);
		if (!m) continue;
		ok = true;
		for (j = 1; j <= 4; j++) if (parseInt(m[j], 10) > 255) ok = false;
		if (!ok || isBadIp(s)) continue;
		return s;
	}
	return '';
}
function dohParse(text) {
	var j;
	try { j = JSON.parse(text || ''); } catch (e) { return null; }
	if (!j || typeof j.Status !== 'number') return null;
	var ips = [], ttl = 0, a = j.Answer || [], i;
	for (i = 0; i < a.length; i++) {
		if (a[i] && a[i].type === 1 && a[i].data) {
			ips.push(String(a[i].data));
			if (a[i].TTL && a[i].TTL > ttl) ttl = a[i].TTL;
		}
	}
	return { status: j.Status, ips: ips, ttl: ttl };
}
/* DoH JSON: cloudflare, poi fallback google. cb({ok,status,ips,ttl,via}) */
function dohQuery(name, cb) {
	var n = hostOf(name);
	if (!n) { cb({ ok: false, err: 'no-name', status: -1, ips: [], via: '' }); return; }
	if (dohCache[n] && (Date.now() - dohCache[n].t) < 300000) {
		var c = dohCache[n].r;
		diag.dohVia = c.via || diag.dohVia;
		diag.dohIp = (c.ips && c.ips[0]) || diag.dohIp;
		if (c.dohMs) diag.dohMs = c.dohMs;
		cb(c);
		return;
	}
	var tries = [{ b: DOH_CF, via: 'cloudflare' }, { b: DOH_G, via: 'google' }];
	var ti = 0, t0 = Date.now();
	function step() {
		if (ti >= tries.length) {
			diag.dohErr = 'non raggiungibile';
			diag.dohMs = Date.now() - t0;
			cb({ ok: false, err: 'doh-unreachable', status: -1, ips: [], via: '' });
			return;
		}
		var t = tries[ti++];
		netGet(t.b + '?name=' + encodeURIComponent(n) + '&type=A', 'application/dns-json', function (r) {
			var p = r.ok ? dohParse(r.text) : null;
			if (!p) { step(); return; }
			var ms = Date.now() - t0;
			var res = { ok: true, status: p.status, ips: p.ips, ttl: p.ttl, via: t.via, host: n, dohMs: ms };
			diag.dohVia = t.via;
			diag.dohMs = ms;
			diag.dohIp = (p.ips && p.ips[0]) || '';
			diag.dohErr = '';
			/* cache solo risposte NOERROR con almeno un A: NXDOMAIN/SERVFAIL vanno riprovati */
			if (p.status === 0 && p.ips && p.ips.length > 0) dohCache[n] = { t: Date.now(), r: res };
			cb(res);
		}, 4000);
	}
	step();
}
function dohResolveHost(host, cb) {
	var h = hostOf(host);
	dohQuery(h, function (r) {
		cb({
			ok: !!(r && r.ok), host: h, ips: (r && r.ips) || [],
			status: r && typeof r.status === 'number' ? r.status : -1,
			via: (r && r.via) || '', err: (r && r.err) || ''
		});
	});
}
/* Il curl locale supporta --doh-url? (una sola detection, poi cache) */
function curlDohSupport(cb) {
	if (curlDohOk !== null) { cb(curlDohOk); return; }
	TV.exec('curl --help all 2>/dev/null | grep -c doh-url', 4000, function (r) {
		if (!r || !r.ok) { cb(false); return; } /* exec fallito: non cachare, si ritenta */
		var n = parseInt(String(r.out || '0').replace(/[^0-9]/g, '') || '0', 10);
		curlDohOk = n > 0;
		cb(curlDohOk);
	});
}
/* Probe via curl root: 1) --doh-url (se supportato) 2) --resolve con IP da DoH. Max 2 tentativi/host. */
function probeHostViaCurl(host, timeoutMs, cb) {
	var h = hostOf(host);
	if (!h) { cb({ ok: false }); return; }
	var done = false, tm;
	function fin(res) { if (done) return; done = true; clearTimeout(tm); cb(res); }
	function finishText(txt, how) {
		if (txt && isScPayload(txt)) {
			diag.bypass = how || '--resolve';
			fin({ ok: true, host: 'https://' + h, text: txt, via: 'curl' });
		} else fin({ ok: false });
	}
	tm = setTimeout(function () { fin({ ok: false }); }, timeoutMs || 26000);
	var base = TV.q('https://' + h + '/'), uaArg = ' -A ' + TV.q(TV.UA);
	function tryResolve() {
		dohResolveHost(h, function (r) {
			var ip = r.ok ? firstSaneIp(r.ips) : '';
			if (!ip) { finishText(''); return; }
			var cmd = 'curl -sSL --compressed -m 8 --resolve ' + TV.q(h + ':443:' + ip)
				+ uaArg + ' ' + base + ' | head -c 160000';
			TV.exec(cmd, 12000, function (x) { finishText(x && x.ok ? x.out : '', '--resolve'); });
		});
	}
	curlDohSupport(function (supp) {
		if (!supp) { tryResolve(); return; }
		var cmd = 'curl -sSL --compressed -m 8 --doh-url ' + TV.q(DOH_CF) + uaArg + ' ' + base + ' | head -c 160000';
		TV.exec(cmd, 12000, function (x) {
			var o = (x && x.ok) ? x.out : '';
			if (o && isScPayload(o)) { finishText(o, '--doh-url'); return; }
			tryResolve();
		});
	});
}
function ispClassify(direct, resolved) {
	function good(c) { return c >= 200 && c < 400; }
	function resp(c) { return c >= 400 && c < 600; }
	if (good(direct)) return 'ok';
	if (good(resolved) && (!direct || resp(direct))) return 'isp-dns-block';
	if (!direct && !resolved) return 'unreachable';
	if (resp(direct) && !resolved) return 'ok';
	return 'unreachable';
}

/* Verdetto unico condiviso: ok | dns-hijack | isp-dns-block | nxdomain | unreachable | unknown */
var ispRunning = false, ispWaiters = [], ispLast = null;
function ispBlockCheck(onProgress, cb) {
	if (ispRunning) { ispWaiters.push(cb); return; }
	if (ispLast && (Date.now() - ispLast.t) < 60000) { cb(ispLast.res); return; }
	ispRunning = true;
	var cands = buildSeedCandidates('').slice(0, 6);
	var out = [], idx = 0;
	function prog(msg) { if (onProgress) { try { onProgress(msg); } catch (e) {} } }
	function done(res) {
		ispRunning = false;
		ispLast = { t: Date.now(), res: res };
		try { cb(res); } catch (e) {}
		var w = ispWaiters.slice();
		ispWaiters = [];
		for (var i = 0; i < w.length; i++) { try { w[i](res); } catch (e) {} }
	}
	function finish() {
		var okCount = 0, unknownCount = 0, verdict = '', i;
		for (i = 0; i < out.length; i++) {
			if (out[i].verdict === 'ok') okCount++;
			else if (out[i].verdict === 'unknown') unknownCount++;
			else if (!verdict) verdict = out[i].verdict;
		}
		if (okCount > 0) verdict = 'ok';
		else if (!verdict) verdict = unknownCount > 0 ? 'unknown' : 'ok';
		done({ verdict: verdict, ok: verdict === 'ok', okCount: okCount, unknownCount: unknownCount, hosts: out });
	}
	function next() {
		if (idx >= cands.length) { finish(); return; }
		var h = hostOf(cands[idx++]);
		prog('DNS ISP: ' + h + '…');
		dohResolveHost(h, function (dr) {
			var rec = { host: h, verdict: 'ok', code: 0, resolveCode: 0, ips: dr.ips || [], via: dr.via || '' };
			if (!dr.ok) {
				rec.verdict = 'unknown';     /* DoH irraggiungibile: nessun giudizio */
				rec.detail = 'DoH non raggiungibile';
			} else if (dr.status !== 0) {
				rec.verdict = 'nxdomain';
			} else if (!rec.ips.length) {
				rec.verdict = 'unknown';     /* NOERROR senza record A */
				rec.detail = 'NOERROR senza record A';
			} else if (!firstSaneIp(rec.ips)) {
				rec.verdict = 'dns-hijack';
			}
			if (!rec.ips.length || rec.verdict === 'dns-hijack' || rec.verdict === 'nxdomain') { out.push(rec); after(); return; }
			var ip = firstSaneIp(rec.ips), code = '%{http_code}';
			var uaArg = ' -A ' + TV.q(TV.UA);
			var cmd = 'D=$(curl -sS -m 5' + uaArg + ' -o /dev/null -w \'' + code + '\' ' + TV.q('https://' + h + '/') + ' 2>/dev/null || echo 000); ';
			if (ip) cmd += 'R=$(curl -sS -m 6 --resolve ' + TV.q(h + ':443:' + ip) + uaArg + ' -o /dev/null -w \'' + code + '\' ' + TV.q('https://' + h + '/') + ' 2>/dev/null || echo 000); ';
			else cmd += 'R=000; ';
			cmd += 'echo "D=$D|R=$R"';
			prog('IP/porta ' + h + '…');
			TV.exec(cmd, 16000, function (x) {
				var o = (x && x.out) || '';
				var md = /D=(\d+)/.exec(o), mr = /R=(\d+)/.exec(o);
				rec.code = md ? parseInt(md[1], 10) : 0;
				rec.resolveCode = mr ? parseInt(mr[1], 10) : 0;
				rec.verdict = ispClassify(rec.code, rec.resolveCode);
				out.push(rec);
				after();
			});
		});
		function after() {
			var last = out[out.length - 1];
			if (last && last.verdict === 'ok') { finish(); return; }
			if (out.length >= 4) { finish(); return; }
			next();
		}
	}
	/* Verdetto reale solo con root+curl: senza shell non si può misurare nulla (CORS) */
	if (!TV.hasBridge()) {
		done({
			verdict: 'unknown', ok: false, okCount: 0, unknownCount: 0, reason: 'no-shell',
			detail: 'non verificabile senza root/curl (CORS)', hosts: []
		});
		return;
	}
	prog('Shell root: verifica curl…');
	TV.exec('command -v curl || command -v wget', 5000, function (r) {
		var bin = (r && r.ok) ? String(r.out || '').replace(/^\s+|\s+$/g, '') : '';
		if (!bin) {
			done({
				verdict: 'unknown', ok: false, okCount: 0, unknownCount: 0, reason: 'no-shell',
				detail: 'non verificabile senza root/curl (CORS)', hosts: []
			});
			return;
		}
		next();
	});
}

/* Auto-discovery completa (usata sia dal self-heal automatico sia dal pulsante in Info & Update) */
var discoveringNow = false;
var discoveryQueue = [];
function discoverDomain(excludeHost, onProgress, cb) {
	discoveryQueue.push({ cb: cb });
	if (discoveringNow) return;
	discoveringNow = true;

	function finish(ok, foundHost) {
		discoveringNow = false;
		var q = discoveryQueue.slice();
		discoveryQueue = [];
		for (var i = 0; i < q.length; i++) {
			try { q[i].cb(ok, foundHost); } catch (e) {}
		}
	}

	var candidates = buildSeedCandidates(excludeHost);
	var idx = 0, BATCH = 3, resolved = false;

	function tryRootCurlFallback() {
		if (!TV.hasBridge()) { finish(false, ''); return; }
		if (onProgress) onProgress('Ricerca redirect via TV root curl…');
		// Segue eventuali redirect 301/302 cross-domain senza limiti CORS
		var probeList = candidates.slice(0, 18).map(function (u) { return TV.q(u + '/'); }).join(' ');
		var shCmd = 'for u in ' + probeList + '; do '
			+ 'b=$(curl -sL --compressed -m 5 -A ' + TV.q(TV.UA) + ' "$u" 2>/dev/null | head -c 160000); '
			+ 'case "$b" in *data-page=*streamingcommunity*) printf "%s" "$b"; break;; esac; '
			+ 'done';
		TV.exec(shCmd, 28000, function (res) {
			if (res.ok && res.out && isScPayload(res.out)) {
				var appM = /&quot;app_url&quot;\s*:\s*&quot;([^&]+)&quot;|"app_url"\s*:\s*"([^"]+)"/.exec(res.out);
				var cdnM = /&quot;cdn_url&quot;\s*:\s*&quot;([^&]+)&quot;|"cdn_url"\s*:\s*"([^"]+)"/.exec(res.out);
				var realH = appM ? (appM[1] || appM[2] || '').replace(/\\\//g, '/') : '';
				var realC = cdnM ? (cdnM[1] || cdnM[2] || '').replace(/\\\//g, '/') : '';
				if (realH && /^https:\/\//.test(realH)) {
					adoptHost(realH, realC, res.out);
					finish(true, eng.host);
					return;
				}
			}
			finish(false, '');
		});
	}

	function nextBatch() {
		if (resolved) return;
		if (idx >= candidates.length) {
			tryRootCurlFallback();
			return;
		}
		var slice = candidates.slice(idx, idx + BATCH);
		idx += slice.length;
		if (onProgress) onProgress('Verifica domini (' + Math.min(idx, candidates.length) + '/' + candidates.length + ')…');
		var left = slice.length;
		for (var i = 0; i < slice.length; i++) {
			(function (cand) {
				probeCandidateHost(cand, TV.hasBridge() ? 26000 : 4500, function (pr) {
					left--;
					if (resolved) return;
					if (pr.ok) {
						resolved = true;
						adoptHost(pr.host, null, pr.text);
						finish(true, eng.host);
						return;
					}
					if (left <= 0) nextBatch();
				});
			})(slice[i]);
		}
	}
	nextBatch();
}

function siteGet(url, accept, cb) {
	var relPath = String(url || '').replace(/^https?:\/\/[^/]+/, '') || '/';
	function done(r) { if (r && r.ok) diag.bypass = 'xhr'; cb(r); }
	if (eng.confirmed) {
		netGet(eng.host + relPath, accept, function (r) {
			if (r.ok && isScPayload(r.text)) { done(r); return; }
			if (r.status >= 400 && r.status < 500 && r.status !== 403) { cb(r); return; }
			// Host morto o bloccato (DNS/5xx/403/parked): avvia single-flight discovery
			var deadHost = eng.host;
			eng.confirmed = false;
			engSave();
			discoverDomain(deadHost, null, function (ok) {
				if (!ok) { cb({ ok: false, status: r.status || 0, text: '' }); return; }
				netGet(eng.host + relPath, accept, done);
			});
		});
		return;
	}
	discoverDomain('', null, function (ok) {
		if (!ok) { cb({ ok: false, status: 0, text: '' }); return; }
		netGet(eng.host + relPath, accept, done);
	});
}
/* Single-flight del probe "/": card catalogo e preflight condividono lo stesso esito */
var catalogProbe = { t: 0, ok: false, host: '' }, catalogBusy = false, catalogWaiters = [];
function probeCatalog(force, cb) {
	if (!force && catalogProbe.t && (Date.now() - catalogProbe.t) < 15000) { cb(catalogProbe); return; }
	if (catalogBusy) { catalogWaiters.push(cb); return; }
	catalogBusy = true;
	siteGet(hostPath('/'), '', function (r) {
		catalogProbe = { t: Date.now(), ok: !!(r && r.ok), host: (eng.host || '').replace(/^https:\/\//, '') };
		catalogBusy = false;
		try { cb(catalogProbe); } catch (e) {}
		var w = catalogWaiters.slice();
		catalogWaiters = [];
		for (var i = 0; i < w.length; i++) { try { w[i](catalogProbe); } catch (e) {} }
	});
}
/* L'iframe di NusStream è un wrapper ~1.4 KB (X-Frame-Options: SAMEORIGIN) con dentro
 * <iframe src="https://vixcloud.cc/embed/?token=...">: non è un payload SC, quindi il gate
 * isScPayload di siteGet lo scarterebbe. Qui si fetcha diretto, discovery solo se serve. */
function iframeFetch(path, cb) {
	if (!eng.confirmed) {
		discoverDomain('', null, function (ok) {
			if (!ok) { cb({ ok: false, status: 0, text: '' }); return; }
			netGet(eng.host + path, '', cb, 12000);
		});
		return;
	}
	netGet(eng.host + path, '', cb, 12000);
}
function hostPath(path, qs) {
	if (!qs) return eng.host + path;
	var cleanQs = String(qs).replace(/^[?&]+/, '');
	var sep = (path.indexOf('?') >= 0) ? '&' : '?';
	return eng.host + path + sep + cleanQs;
}

/* Vixcloud rifiuta /embed/ senza header Referer (403).
 * Su TV webOS usiamo direttamente il bridge root hbchannel (curl -e Referer, zero demoni esterni!).
 * Su PC / fallback usiamo refproxy locale (http://127.0.0.1:8897) e infine XHR diretto. */
var LS_PROXY = 'nusstream.proxy';
var PROXY_DEF = 'http://127.0.0.1:8897/'; /* default solo FUORI dalla TV: sulla TV 127.0.0.1 è la TV stessa */
var hbcDead = false; /* hbchannel/root già risultato inerte: non ritentare a ogni titolo */
function proxyBase() {
	var p = lsGet(LS_PROXY, TV.hasBridge() ? '' : PROXY_DEF);
	return (typeof p === 'string' && p) ? p : '';
}
/* Proxy con IP FISSO (PC, NAS, Raspberry, router): unica via per il player integrato senza root.
 * I token Vixcloud sono legati all'IP che scarica l'embed, quindi embed+playlist+segmenti devono
 * uscire dallo stesso indirizzo: un worker senza IP stabile non basta (403 al primo segmento).
 * Contratto: ?u=<url assoluto>&r=<referer>; il proxy scarica e riscrive gli m3u8.
 * Vedi proxy/README.md e proxy/refproxy.py. */
function proxyUrl(url) {
	var p = proxyBase();
	if (!p) return url;
	if (p.charAt(p.length - 1) !== '/') p += '/';
	return p + '?u=' + encodeURIComponent(url) + '&r=' + encodeURIComponent((eng.host || SEEDS[0]) + '/');
}
function embedGet(emb, cb) {
	var ref = (eng.host || SEEDS[0]) + '/';
	function tryProxyAndDirect() {
		var p = proxyBase();
		if (!p) { netGet(emb, '', cb); return; }
		netGet(proxyUrl(emb), '', function (r) {
			if (r.ok && /masterPlaylist/.test(r.text)) { diag.bypass = 'proxy'; cb(r); return; }
			netGet(emb, '', cb);
		}, 8000);
	}
	if (TV.hasBridge() && !hbcDead) {
		TV.httpGet(emb, ref, '', 10, function (res) {
			if (res.ok && res.out && /masterPlaylist/.test(res.out)) {
				diag.bypass = 'hbchannel';
				cb({ ok: true, status: 200, text: res.out, via: 'hbchannel' });
				return;
			}
			/* root assente o curl muto: non riprovare per ogni titolo (10 s buttati) */
			if (!res.ok) hbcDead = true;
			tryProxyAndDirect();
		});
		return;
	}
	tryProxyAndDirect();
}

function parseTitles(arr) {
	var out = [], i, t;
	if (!arr) return out;
	for (i = 0; i < arr.length; i++) {
		t = arr[i];
		if (t.id == null || !t.slug) continue;
		var im = t.images || [], poster = null, back = null, cover = null, logo = null, j;
		for (j = 0; j < im.length; j++) {
			if (!im[j].filename) continue;
			if (im[j].type === 'poster') poster = eng.cdn + im[j].filename;
			else if (im[j].type === 'background') back = eng.cdn + im[j].filename;
			else if (im[j].type === 'cover') cover = eng.cdn + im[j].filename;
			else if (im[j].type === 'logo') logo = eng.cdn + im[j].filename;
		}
		var dt = (t.last_air_date_it || t.last_air_date || '');
		out.push({
			url: t.id + '|' + t.slug,
			tid: t.id, slug: t.slug, isTv: (t.type || 'movie') === 'tv',
			title: decEnt(t.name || '?'), poster: poster, backdrop: back, cover: cover, logo: logo,
			score: (t.score && t.score !== '0') ? String(t.score) : '',
			year: dt.length >= 4 ? dt.slice(0, 4) : '',
			plot: decEnt(t.plot || '')
		});
	}
	return out;
}

/* ---------------- API Cache (LRU/TTL in-memory + Home snapshot) ---------------- */
var LS_HOMECACHE = 'nusstream.homecache';
var memCache = {}, memOrder = [];
var MEM_MAX = 90;

function cacheGet(k) {
	var e = memCache[k];
	if (!e) return null;
	if (Date.now() > e.exp) { delete memCache[k]; return null; }
	return e.val;
}
function cacheSet(k, val, ttlMs) {
	if (!val) return;
	if (!memCache[k]) memOrder.push(k);
	memCache[k] = { val: val, exp: Date.now() + (ttlMs || 300000) };
	while (memOrder.length > MEM_MAX) {
		var oldK = memOrder.shift();
		if (oldK) delete memCache[oldK];
	}
}
function cacheClear() {
	memCache = {};
	memOrder = [];
}

/* ---------------- API ---------------- */
function apiHome(cb, bypassCache) {
	var ck = 'home';
	if (!bypassCache) {
		var hit = cacheGet(ck);
		if (hit) { cb(hit); return; }
	}
	siteGet(hostPath('/'), '', function (r) {
		if (!r.ok) { cb(null); return; }
		var page = dataPage(r.text);
		if (!page) { cb(null); return; }
		var sliders = (page.props || {}).sliders || [], res = {};
		var ok = { trending: 1, latest: 1, top10: 1 };
		for (var i = 0; i < sliders.length; i++)
			if (sliders[i] && ok[sliders[i].name]) res[sliders[i].name] = parseTitles(sliders[i].titles || []);
		cacheSet(ck, res, 300000);
		cb(res);
	});
}
function archiveQuery(type, page, f) {
	var q = 'type=' + type + '&sort=' + (f && f.sort ? f.sort : 'release_date') + '&page=' + page;
	if (f && f.genre) q += '&genre%5B0%5D=' + f.genre;
	if (f && f.year) q += '&year=' + f.year;
	return q;
}
function apiArchive(type, page, cb, f, bypassCache) {
	var qs = archiveQuery(type, page, f), ck = 'arch:' + qs;
	if (!bypassCache) {
		var hit = cacheGet(ck);
		if (hit) { cb(hit); return; }
	}
	siteGet(hostPath('/it/archive', qs), 'application/json', function (r) {
		if (!r.ok) { cb(null); return; }
		try {
			var j = JSON.parse(r.text);
			var val = { items: parseTitles(j.data || []), lastPage: j.last_page || 0 };
			if (val.items.length) cacheSet(ck, val, 300000);
			cb(val);
		}
		catch (e) { cb(null); }
	});
}
function apiGenres(type, cb) {
	if (bGenresType === type && bGenres.length) { cb(bGenres); return; }
	var ck = 'gen:' + type, hit = cacheGet(ck);
	if (hit) {
		if (type === 'movie' || type === 'tv') { bGenres = hit; bGenresType = type; }
		cb(hit); return;
	}
	siteGet(hostPath('/it/archive', 'type=' + type), '', function (r) {
		if (!r.ok) { cb([]); return; }
		var p = dataPage(r.text), gs = (p && p.props && p.props.genres) || [], out = [], i, k;
		for (i = 0; i < gs.length; i++) {
			var g = gs[i];
			if (!g || g.hidden || (g.type && g.type !== type)) continue;
			var nm = g.name || '', tr = g.translations || [];
			for (k = 0; k < tr.length; k++) if (tr[k] && tr[k].locale === 'it' && tr[k].value) nm = tr[k].value;
			if (nm) out.push({ id: g.id, name: nm });
		}
		if (out.length) cacheSet(ck, out, 900000);
		if (type === 'movie' || type === 'tv') { bGenres = out; bGenresType = type; }
		cb(out);
	});
}
var activeSearchSeq = 0;
function apiSearch(q, cb) {
	var ck = 'q:' + q.toLowerCase(), hit = cacheGet(ck);
	if (hit) { cb(hit); return; }
	var seq = ++activeSearchSeq;
	siteGet(hostPath('/it/search', 'q=' + encodeURIComponent(q)), 'application/json', function (r) {
		if (seq !== activeSearchSeq) return;
		if (!r.ok) { cb(null); return; }
		try {
			var j = JSON.parse(r.text), parsed = parseTitles(j.data || []);
			cacheSet(ck, parsed, 180000);
			cb(parsed);
		} catch (e) { cb(null); }
	});
}
function apiDetail(item, cb) {
	var ck = 'det:' + item.tid, hit = cacheGet(ck);
	if (hit) { cb(hit); return; }
	siteGet(hostPath('/it/titles/' + item.tid + '-' + item.slug), '', function (r) {
		if (!r.ok) { cb(null); return; }
		var page = dataPage(r.text);
		var t = page && page.props ? page.props.title : null;
		if (!t) { cb(null); return; }
		var names = function (k, lim) {
			var a = t[k] || [], o = [], i;
			for (i = 0; i < a.length && (!lim || o.length < lim); i++)
				if (a[i] && a[i].name) o.push(a[i].name);
			return o.join(', ');
		};
		var seasons = [], sa = t.seasons || [], i;
		for (i = 0; i < sa.length; i++)
			if (sa[i] && sa[i].number >= 0) seasons.push({ n: sa[i].number, ep: sa[i].episodes_count | 0, plot: decEnt(sa[i].plot || '') });
		var trailer = '', tra = t.trailers || [];
		for (i = 0; i < tra.length; i++) {
			var o = tra[i] || {};
			var isIt = /ita/i.test([o.name, o.title, o.label, o.language, o.lang].join(' '));
			var raw = o.youtube_id || o.key || o.url || o.link || '';
			var yid = (String(raw).match(/[A-Za-z0-9_-]{11}/) || [''])[0];
			if (yid && (!trailer || isIt)) { trailer = yid; if (isIt) break; }
		}
		var im = t.images || [], back = item.backdrop || '', logo = item.logo || '', j;
		for (j = 0; j < im.length; j++) {
			if (im[j].filename && im[j].type === 'background' && !back) back = eng.cdn + im[j].filename;
			if (im[j].filename && im[j].type === 'logo' && !logo) logo = eng.cdn + im[j].filename;
		}
		var val = {
			plot: decEnt(t.plot || item.plot || ''), genres: names('genres'), cast: names('main_actors', 6),
			director: names('main_directors'), runtime: t.runtime > 0 ? t.runtime : 0,
			seasons: seasons, trailer: trailer, backdrop: back, logo: logo
		};
		cacheSet(ck, val, 600000);
		cb(val);
	});
}
function apiEpisodes(item, n, cb) {
	var ck = 'eps:' + item.tid + ':' + n, hit = cacheGet(ck);
	if (hit) { cb(hit); return; }
	siteGet(hostPath('/it/titles/' + item.tid + '-' + item.slug + '/season-' + n), '', function (r) {
		if (!r.ok) { cb(null); return; }
		var page = dataPage(r.text);
		var ls = page && page.props ? page.props.loadedSeason : null;
		var a = ls && ls.episodes ? ls.episodes : null;
		if (!a) { cb(null); return; }
		var out = [], i, e;
		for (i = 0; i < a.length; i++) {
			e = a[i];
			if (e.id == null || e.number < 0) continue;
			var img = e.images || [], thumb = null, j;
			for (j = 0; j < img.length; j++)
				if (img[j].filename && (img[j].type === 'cover' || img[j].type === 'background')) { thumb = eng.cdn + img[j].filename; break; }
			out.push({
				url: item.tid + '|' + item.slug + '|' + e.id,
				tid: item.tid, slug: item.slug, epId: e.id, n: e.number,
				title: decEnt(e.number + '. ' + (e.name || ('Episodio ' + e.number))),
				thumb: thumb || item.poster,
				isTv: true, eps: true, sTitle: item.title, season: n,
				plot: decEnt(e.plot || '')
			});
		}
		out.sort(function (x, y) { return x.n - y.n; });
		if (out.length) cacheSet(ck, out, 600000);
		cb(out);
	});
}

/* ---------------- Risoluzione Stream Vixcloud ---------------- */
function resolveStream(item, attempt, cb) {
	if (item.isTv && !item.epId) {
		apiEpisodes(item, 1, function (eps) {
			if (eps && eps.length) {
				resolveStream(eps[0], attempt, cb);
			} else {
				cb(null, 'nessun episodio trovato per la serie');
			}
		});
		return;
	}
	var tail = item.epId ? ('episode_id=' + item.epId + '&next_episode=1') : '';
	iframeFetch('/it/iframe/' + item.tid + '-' + item.slug + (tail ? '?' + tail : ''), function (r) {
		if (!r.ok) { cb(null, 'server iframe HTTP ' + (r.status || 0)); return; }
		var m = /(https:\/\/[^"'\s]*vixcloud[^"'\s]*\/embed\/\d+[^"'\s]*)/.exec(r.text)
			|| /(https:\/\/[^"'\s]*vixcloud[^"'\s]*\/embed\/\?token=[^"'\s]*)/.exec(r.text)
			|| /(https:\/\/[^"'\s]*vixcloud[^"'\s]*\/embed\/[^\s"'>]+)/.exec(r.text)
			|| /(?:src=["'])(https:\/\/[^"'\s]+\/embed\/[^\s"'>]+)/.exec(r.text);
		if (!m) { cb(null, 'embed non trovato'); return; }
		var emb = m[1].replace(/&amp;/g, '&');
		embedGet(emb, function (r2) {
			var pu = (/window\.masterPlaylist[\s\S]*?url:\s*['"]([^'"]+)['"]/.exec(r2.text) || [])[1]
				|| (/(?:masterPlaylist[\s\S]*?url|url)\s*:\s*['"]([^'"]+playlist[^'"]*)['"]/.exec(r2.text) || [])[1]
				|| (/(?:masterPlaylist[\s\S]*?url|url)\s*:\s*['"]([^'"]+)['"]/.exec(r2.text) || [])[1]
				|| (/url\s*:\s*['"]([^'"]+)['"]/.exec(r2.text) || [])[1];
			var tk = (/params[\s\S]*?['"]?token['"]?\s*:\s*['"]([^'"]+)['"]/.exec(r2.text) || [])[1]
				|| (/['"]?token['"]?\s*:\s*['"]([^'"]+)['"]/.exec(r2.text) || [])[1];
			var ex = (/params[\s\S]*?['"]?expires['"]?\s*:\s*['"]?([0-9]+)['"]?/.exec(r2.text) || [])[1]
				|| (/['"]?expires['"]?\s*:\s*['"]?([0-9]+)['"]?/.exec(r2.text) || [])[1];
			var fhd = /canPlayFHD\s*=\s*true/.test(r2.text);

			if (!(r2.ok && pu && tk && ex)) {
				if ((attempt | 0) < 1) { setTimeout(function () { resolveStream(item, 1, cb); }, 900); return; }
				/* 403 senza Referer = serve root/curl: motivo esplicito, il player fa handoff al browser */
				if (r2.status === 403) { cb(null, 'embed 403 (Vixcloud richiede Referer: serve root/curl)', emb); return; }
				if (emb) { cb(null, 'embed bloccato o token scaduto (serve root/curl)', emb); return; }
				cb(null, 'token scaduto o embed bloccato'); return;
			}
			var sep = pu.indexOf('?') >= 0 ? '&' : '?';
			var url = (pu + sep + 'ub=1&token=' + tk + '&expires=' + ex).replace(/&amp;/g, '&');
			/* Con un proxy a IP fisso passa tutto da lì: playlist riscritta server-side. */
			cb(proxyUrl(url), null, emb);
		});
	});
}

/* ---------------- Continua a guardare ---------------- */
function progGet(url) { return (lsGet(uKey(LS_PROG), {})[url]) || null; }
function progLatestForTitle(tid) {
	if (tid == null) return null;
	var all = lsGet(uKey(LS_PROG), {}), best = null, k;
	for (k in all) {
		var c = all[k];
		if (!c || c.tid !== tid) continue;
		if (c.d > 0 && c.p / c.d >= PROG_END) continue;
		if (c.p / (c.d || 1) < PROG_MIN) continue;
		if (!best || (c.upd || 0) > (best.upd || 0)) best = c;
	}
	return best;
}
function progSave(item, pos, dur) {
	var all = lsGet(uKey(LS_PROG), {});
	all[item.url] = {
		url: item.url, tid: item.tid, slug: item.slug, isTv: !!item.isTv,
		epId: item.epId || 0, season: item.season || 0, n: item.n || 0,
		title: item.title, sTitle: item.sTitle || '', thumb: item.thumb || item.poster || '',
		p: pos, d: dur, upd: Date.now()
	};
	if (dur > 0 && pos / dur >= PROG_END) delete all[item.url];
	var ks = Object.keys(all);
	while (ks.length > PROG_MAX) {
		var old = ks[0];
		for (var i = 0; i < ks.length; i++) if (all[ks[i]].upd < all[old].upd) old = ks[i];
		delete all[old];
		ks = Object.keys(all);
	}
	lsSet(uKey(LS_PROG), all);
}
function progShelf() {
	var all = lsGet(uKey(LS_PROG), {}), out = [], k;
	for (k in all) {
		var c = all[k];
		if (c.d > 0 && c.p / c.d >= PROG_END) continue;
		if (c.p / (c.d || 1) < PROG_MIN) continue;
		out.push({ url: c.url, tid: c.tid, slug: c.slug, isTv: c.isTv, epId: c.epId, season: c.season, n: c.n,
			title: c.title, sTitle: c.sTitle, thumb: c.thumb, kind: c.epId ? 'ep' : 'title', prog: c.d > 0 ? c.p / c.d : 0, upd: c.upd });
	}
	out.sort(function (a, b) { return b.upd - a.upd; });
	return out;
}

/* ---------------- Stato Applicazione ---------------- */
var ST = { HOME: 0, BROWSE: 1, DETAIL: 2, PLAY: 3, SEARCH: 4, WATCHLIST: 5, CREDITS: 6, PROFILES: 7 };
var screen = ST.HOME;
var splashOn = true;
var hz = 'hero';                             // 'sidebar' | 'hero' | 'row'
var heroFocus = 0, heroItem = null, heroUpd = 0;
var shelves = [], fRow = 0, fX = 0;
var bType = 'movie', bPage = 1, bItems = [], bLast = 1, bIdx = 0;
var dItem = null, dSeason = null, dEps = [], dEp = 0, dFocus = 0, dChip = 0;
var sItems = [], sIdx = 0, sGrid = false, sQuery = '';
var returnTo = null;

// Sidebar state
var NAV_KEYS = ['search', 'home', 'tv', 'movie', 'latest', 'watchlist', 'credits', 'profiles', 'exit'];
var navIdx = 1;                              // 1 = home
var curNav = 'home';

// Keyboard state for search
var KBD_ROWS = [
	['1','2','3','4','5','6','7','8','9','0'],
	['Q','W','E','R','T','Y','U','I','O','P'],
	['A','S','D','F','G','H','J','K','L'],
	['Z','X','C','V','B','N','M','.', '-'],
	[
		{ id: 'space', label: 'SPAZIO', w: 'space' },
		{ id: 'del', label: '⌫ CANCELLA', w: 'wide' },
		{ id: 'clear', label: 'SVUOTA', w: 'wide' }
	]
];
var kbdR = 1, kbdC = 0;
var sZone = 'kbd';                           // 'kbd' | 'grid'

// Player Audio & Subtitles Drawer state
var tracksDrawerOpen = false;
var tracksCol = 0;                           // 0 = Audio, 1 = Subtitles
var tracksAudIdx = 0;
var tracksSubIdx = -1;

/* ---------------- Card Rendering ---------------- */
function cardHtml(it, taller) {
	var img = it.thumb || it.cover || it.backdrop || it.poster || '';
	var name = it.sTitle || it.title;
	return '<div class="cimg' + (taller ? ' taller' : '') + (img ? '' : ' cempty') + '"' + imgAttr(img) + '>'
		+ (img ? '' : esc(it.n ? 'S' + it.season + 'E' + it.n : (it.isTv ? 'Serie' : 'Film'))) + '</div>'
		+ '<div class="cname">' + esc(name) + (it.sTitle ? '<span>&middot; ' + esc(it.title) + '</span>' : '') + '</div>'
		+ (it.score ? '<div class="cbadge">&#9733; ' + esc(it.score) + '</div>' : '')
		+ (it.year ? '<div class="cyear">' + esc(it.year) + '</div>' : '')
		+ (it.prog ? '<div class="pbar"><i style="width:' + pct(it.prog) + '%"></i></div>' : '');
}
function refItem(it) {
	return {
		tid: it.tid, slug: it.slug, title: it.title, sTitle: it.sTitle || '', isTv: !!it.isTv,
		poster: it.poster || it.thumb || '', backdrop: it.backdrop || it.thumb || '', cover: it.cover || '',
		logo: it.logo || '', url: it.url, year: it.year || '', score: it.score || '', plot: it.plot || ''
	};
}

/* ---------------- SIDEBAR NETFLIX 2025 ---------------- */
function sidebarExpand(exp) {
	var sb = $('sidebar');
	if (!sb) return;
	if (exp) sb.classList.add('expanded');
	else sb.classList.remove('expanded');
}
function syncSidebarFocus() {
	var items = document.querySelectorAll('#nav-items .nav-item');
	for (var i = 0; i < items.length; i++) {
		var it = items[i];
		var key = it.getAttribute('data-nav');
		it.classList.toggle('focused', hz === 'sidebar' && i === navIdx);
		it.classList.toggle('active', key === curNav);
	}
}
function sidebarAction() {
	var key = NAV_KEYS[navIdx];
	curNav = key;
	sidebarExpand(false);
	syncSidebarFocus();
	if (key === 'search') {
		apriRicerca();
	} else if (key === 'home') {
		screen = ST.HOME;
		$('detail').className = 'hidden';
		$('searchview').className = 'hidden';
		$('creditsview').className = 'hidden';
		$('hero').className = '';
		hz = 'hero';
		heroFocus = 0;
		renderHome();
		setHint(HINTS.hero);
	} else if (key === 'tv') {
		apriBrowse('tv');
	} else if (key === 'movie') {
		apriBrowse('movie');
	} else if (key === 'latest') {
		apriBrowse('latest');
	} else if (key === 'watchlist') {
		apriWatchlistView();
	} else if (key === 'credits') {
		apriCredits();
	} else if (key === 'profiles') {
		apriProfili(false);
	} else if (key === 'exit') {
		try { window.close(); } catch (e) {}
	}
}
function keySidebar(k) {
	if (k === 38) {
		if (navIdx > 0) { navIdx--; syncSidebarFocus(); }
		return;
	}
	if (k === 40) {
		if (navIdx < NAV_KEYS.length - 1) { navIdx++; syncSidebarFocus(); }
		return;
	}
	if (k === 13) {
		sidebarAction();
		return;
	}
	if (k === 461 || k === 8 || k === 27) {
		if (screen === ST.HOME) {
			if (curNav !== 'home') {
				curNav = 'home';
				hz = 'hero';
				syncSidebarFocus();
				return;
			}
			// Back in home non chiude l'app: per uscire c'è "Esci" nel menu
			setHint('Premi ← per il menu, poi Esci per chiudere');
			return;
		} else {
			curNav = 'home';
			screen = ST.HOME;
			syncSidebarFocus();
			sidebarExpand(false);
			renderHome();
			return;
		}
	}
	if (k === 39) {
		sidebarExpand(false);
		if (screen === ST.HOME) {
			hz = heroItem ? 'hero' : 'row';
			syncAll();
		} else if (screen === ST.BROWSE || screen === ST.WATCHLIST) {
			renderBrowse();
		}
		return;
	}
}

/* ---------------- HERO CAROSELLO ---------------- */
var HERO_MAX = 6, HERO_MS = 9000;
var heroList = [], heroIdx = 0, heroTimer = null;

function heroOk(it) {
	return !!(it && (it.isTv || it.backdrop || it.cover || it.poster));
}
function heroKey(it) {
	return (it && (it.url || it.title)) || '';
}
function heroPool() {
	var out = [], seen = {}, i, j;
	for (i = 0; i < shelves.length; i++) {
		var s = shelves[i];
		if (!s || !s.items || !s.items.length || s.cont || s.watch) continue;
		for (j = 0; j < s.items.length; j++) {
			var it = s.items[j];
			if (!heroOk(it)) continue;
			var key = heroKey(it);
			if (!key || seen[key]) continue;
			seen[key] = 1;
			out.push(it);
		}
	}
	return out;
}
function buildHeroList() {
	// un titolo per riga: il carosello non ripete la stessa sezione
	var out = [], seen = {}, i;
	for (i = 0; i < shelves.length && out.length < HERO_MAX; i++) {
		var s = shelves[i];
		if (!s || !s.items || !s.items.length || s.cont || s.watch) continue;
		for (var j = 0; j < s.items.length; j++) {
			var it = s.items[j];
			if (!heroOk(it)) continue;
			var key = heroKey(it);
			if (!key || seen[key]) continue;
			seen[key] = 1;
			out.push(it);
			break;
		}
	}
	if (out.length < 2) {
		// poche righe: riempi con altri titoli
		var pool = heroPool();
		for (i = 0; i < pool.length && out.length < Math.min(HERO_MAX, pool.length); i++) {
			var k2 = heroKey(pool[i]);
			if (!k2 || seen[k2]) continue;
			seen[k2] = 1;
			out.push(pool[i]);
		}
	}
	return out;
}
function renderHeroDots() {
	var d = $('hdots');
	if (!d) return;
	if (heroList.length < 2) { d.innerHTML = ''; return; }
	var h = '';
	for (var i = 0; i < heroList.length; i++)
		h += '<div class="hdot' + (i === heroIdx ? ' on' : '') + '" data-hd="' + i + '"></div>';
	d.innerHTML = h;
}
function heroPaint(animate) {
	var it = heroList[heroIdx];
	if (!it) return;
	heroItem = it;
	heroUpd = heroKey(it);
	var v = $('hero');
	var bg = it.backdrop || it.cover || it.poster || '';
	setBg($('herobg'), bg);
	$('hname').innerHTML = it.logo
		? '<div id="hlogo"' + imgAttr(it.logo) + '></div>'
		: '<h1>' + esc(it.title) + '</h1>';
	var metaHtml = '<span class="hbadge ' + (it.isTv ? 'tv' : 'film') + '">' + (it.isTv ? 'SERIE TV' : 'FILM') + '</span>';
	if (it.year) metaHtml += '<span>' + esc(it.year) + '</span>';
	metaHtml += '<span class="hbadge tech">HD</span>';
	if (it.score) metaHtml += '<span class="hscore">&#9733; ' + esc(it.score) + '</span>';
	$('hmeta').innerHTML = metaHtml;
	$('hdesc').textContent = it.plot || 'Guarda ora in streaming su NusStream.';
	updateWatchlistBtn(it);
	renderHeroDots();
	if (animate) {
		v.classList.add('switching');
		setTimeout(function () { v.classList.remove('switching'); }, 120);
	}
}
function heroGo(i, animate) {
	if (!heroList.length) return;
	var n = heroList.length;
	heroIdx = ((i % n) + n) % n;
	heroPaint(animate !== false);
	heroStart();
}
function heroNext() { heroGo(heroIdx + 1, true); }
function heroPrev() { heroGo(heroIdx - 1, true); }
function heroStop() {
	if (heroTimer) { clearInterval(heroTimer); heroTimer = null; }
}
function heroStart() {
	heroStop();
	if (heroList.length < 2 || screen !== ST.HOME) return;
	heroTimer = setInterval(function () {
		if (screen !== ST.HOME) return;
		heroIdx = (heroIdx + 1) % heroList.length;
		heroPaint(true);
	}, HERO_MS);
}
function updateWatchlistBtn(it) {
	var has = watchHas(it ? it.url : '');
	var txt = $('hwatchtext'), ico = $('hwatchico');
	if (txt) txt.textContent = has ? '✓ Nella lista' : '+ La mia lista';
	if (ico) {
		ico.innerHTML = has
			? '<polyline points="20 6 9 17 4 12"></polyline>'
			: '<line x1="12" y1="5" x2="12" y2="19"></line><line x1="5" y1="12" x2="19" y2="12"></line>';
	}
}
function renderHero() {
	var v = $('hero');
	heroList = buildHeroList();
	if (!heroList.length) {
		heroItem = null;
		heroUpd = '';
		heroStop();
		v.className = 'hidden';
		$('main').classList.add('nohero');
		renderHeroDots();
		return;
	}
	if (heroIdx >= heroList.length) heroIdx = 0;
	$('main').classList.remove('nohero');
	v.className = '';
	var cur = heroList[heroIdx];
	if (heroKey(cur) !== heroUpd) heroPaint(false);
	else updateWatchlistBtn(cur);
	renderHeroDots();
	syncHeroFocus();
	heroStart();
}
function syncHeroFocus() {
	$('hplay').classList.toggle('focused', hz === 'hero' && heroFocus === 0);
	$('hinfo').classList.toggle('focused', hz === 'hero' && heroFocus === 1);
	$('hwatchlist').classList.toggle('focused', hz === 'hero' && heroFocus === 2);
}
function heroAction() {
	if (!heroItem) return;
	if (heroFocus === 0) {
		if (heroItem.isTv) {
			setHint('Carico l’episodio 1…');
			apiEpisodes(heroItem, 1, function (eps) {
				if (eps && eps.length) play(eps[0]);
				else apriDettaglio(refItem(heroItem));
			});
		} else {
			play(heroItem);
		}
	} else if (heroFocus === 1) {
		apriDettaglio(refItem(heroItem));
	} else if (heroFocus === 2) {
		watchToggle(heroItem);
		updateWatchlistBtn(heroItem);
		refreshShelvesProgressOnly();
	}
}

/* ---------------- HOME ---------------- */
function renderHome() {
	var h = '', i, j, s;
	for (i = 0; i < shelves.length; i++) {
		s = shelves[i];
		if (!s.items || !s.items.length) continue;
		h += '<div class="shelf"><div class="st">' + esc(s.title) + '</div><div class="rail">';
		for (j = 0; j < s.items.length; j++)
			h += '<div class="card' + (hz === 'row' && i === fRow && j === fX ? ' focused' : '') + '" data-sh="' + i + '" data-ix="' + j + '">'
				+ cardHtml(s.items[j], false) + '</div>';
		if (s.arch) h += '<div class="card morecard' + (hz === 'row' && i === fRow && j === fX ? ' focused' : '') + '" data-sh="' + i + '" data-more="' + s.arch + '" data-mx="' + j + '"><div class="mtext">ALTRO <svg class="ico" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="m9 18 6-6-6-6"/></svg></div></div>';
		h += '</div></div>';
	}
	$('shelves').innerHTML = h || '<div id="skeleton"><div class="sk sk-rail"></div><div class="sk sk-rail wide"></div><div class="sk sk-rail"></div></div>';
	scrIn(document.querySelector('#shelves .card.focused'), true);
	renderHero();
}
/* Startup calls land within the same tick (4 shelves sources): coalesce into one render. */
function scheduleRender() {
	if (window.__renderPending) return;
	window.__renderPending = true;
	setTimeout(function () { window.__renderPending = false; renderHome(); }, 0);
}
function firstRow() {
	for (var j = 0; j < shelves.length; j++) if (shelves[j].items && shelves[j].items.length) return j;
	return 0;
}
function clampHomeX() {
	var s = shelves[fRow]; if (!s || !s.items || !s.items.length) return;
	var n = s.items.length + (s.arch ? 1 : 0);
	if (fX >= n) fX = n - 1;
	if (fX < 0) fX = 0;
}
function keyHome(k) {
	if (hz === 'sidebar') {
		keySidebar(k);
		return;
	}
	var s = shelves[fRow];
	if (hz === 'hero') {
		if (k === 427 || k === 33) { heroNext(); return; }
		if (k === 428 || k === 34) { heroPrev(); return; }
		if (k === 37) {
			if (heroFocus > 0) { heroFocus--; syncHeroFocus(); return; }
			hz = 'sidebar';
			sidebarExpand(true);
			syncSidebarFocus();
			setHint(HINTS.sidebar);
			return;
		}
		if (k === 39) {
			if (heroFocus < 2) { heroFocus++; syncHeroFocus(); return; }
			return;
		}
		if (k === 40) {
			hz = 'row'; fRow = firstRow(); fX = 0; syncAll(); return;
		}
		if (k === 13) { heroAction(); return; }
		if (k === 461 || k === 8 || k === 27) {
			hz = 'sidebar';
			sidebarExpand(true);
			syncSidebarFocus();
			setHint(HINTS.sidebar);
			return;
		}
		return;
	}
	/* hz = 'row' */
	if (k === 427 || k === 33) { hz = 'hero'; syncAll(); heroNext(); return; }
	if (k === 428 || k === 34) { hz = 'hero'; syncAll(); heroPrev(); return; }
	if (k === 37) {
		if (fX > 0) {
			fX--; syncAll(); return;
		}
		hz = 'sidebar';
		sidebarExpand(true);
		syncSidebarFocus();
		setHint(HINTS.sidebar);
		return;
	}
	if (k === 39) {
		if (!s || !s.items || !s.items.length) return;
		var n = s.items.length + (s.arch ? 1 : 0);
		if (fX < n - 1) { fX++; syncAll(); }
		return;
	}
	if (k === 38) {
		var r = fRow - 1;
		while (r >= 0 && (!shelves[r] || !shelves[r].items || !shelves[r].items.length)) r--;
		if (r < 0) {
			hz = 'hero'; heroFocus = 0; syncAll(); return;
		}
		fRow = r; fX = 0; syncAll(); return;
	}
	if (k === 40) {
		var r2 = fRow + 1;
		while (r2 < shelves.length && (!shelves[r2] || !shelves[r2].items || !shelves[r2].items.length)) r2++;
		if (r2 < shelves.length) {
			fRow = r2; fX = 0; syncAll();
		}
		return;
	}
	if (k === 13) {
		if (!s || !s.items) return;
		if (fX >= s.items.length && s.arch) { apriBrowse(s.arch); return; }
		var it = s.items[fX]; if (!it) return;
		if (s.cont && it.kind === 'ep') { play(it); return; }
		apriDettaglio(refItem(it));
		return;
	}
	if (k === 461 || k === 8 || k === 27) {
		hz = 'hero'; syncAll(); return;
	}
}
var curHomeFocusEl = null;
var prefetchTimer = null;
function scheduleFocusPrefetch(it) {
	clearTimeout(prefetchTimer);
	if (!it || !it.tid || !it.slug) return;
	prefetchTimer = setTimeout(function () {
		if (!cacheGet('det:' + it.tid)) apiDetail(it, function () {});
	}, 550);
}
function syncAll() {
	if (curHomeFocusEl && curHomeFocusEl.isConnected !== false) curHomeFocusEl.classList.remove('focused');
	else {
		var prev = document.querySelector('#shelves .card.focused');
		if (prev) prev.classList.remove('focused');
	}
	curHomeFocusEl = null;
	if (hz === 'row') {
		var sel = '#shelves .card[data-sh="' + fRow + '"][data-ix="' + fX + '"], #shelves .card[data-sh="' + fRow + '"][data-mx="' + fX + '"]';
		curHomeFocusEl = document.querySelector(sel);
		if (curHomeFocusEl) {
			curHomeFocusEl.classList.add('focused');
			scrIn(curHomeFocusEl, true);
		}
		var sRow = shelves[fRow];
		if (sRow && sRow.items && sRow.items[fX]) scheduleFocusPrefetch(sRow.items[fX]);
	} else if (hz === 'hero') {
		var m = $('main'); if (m) m.scrollTop = 0;
		if (heroItem) scheduleFocusPrefetch(heroItem);
	}
	syncHeroFocus();
	setHint(hz === 'hero' ? HINTS.hero : (hz === 'sidebar' ? HINTS.sidebar : HINTS.home));
	$('shelves').classList.toggle('dim', hz === 'hero');
}
function refreshShelvesProgressOnly() {
	var cont = progShelf(), ws = watchShelf();
	var newShelves = [];
	if (cont.length) newShelves.push({ title: 'CONTINUA A GUARDARE', items: cont, cont: true });
	if (ws) newShelves.push(ws);
	for (var i = 0; i < shelves.length; i++) {
		if (!shelves[i].cont && !shelves[i].watch) newShelves.push(shelves[i]);
	}
	shelves = newShelves;
	renderHome();
}

/* ---------------- BROWSE & WATCHLIST ---------------- */
var bFilters = { genre: 0, year: 0, sort: 'release_date', oscar: false };
var bGenres = [], bGenresType = '', bFzone = 1, bFrow = 0, bFcol = 0, bPer = 7;

function fRows() {
	var y = new Date().getFullYear(), r0, r1 = [{ v: 0, label: 'Tutti gli anni' }], i;
	r0 = [{ v: 0, label: 'Tutti' }];
	if (bType !== 'tv') r0.push({ v: 'oscar', label: '🏆 Oscar' });
	for (i = 0; i < bGenres.length; i++) r0.push({ v: bGenres[i].id, label: bGenres[i].name });
	for (i = 0; i < 27; i++) r1.push({ v: y - i, label: String(y - i) });
	return [r0, r1, [
		{ v: 'release_date', label: 'Novità' },
		{ v: 'score', label: 'Voto' },
		{ v: 'name', label: 'A-Z' }
	]];
}
function oscarMapped() {
	var src = (window.OSCAR && window.OSCAR.items) || [], out = [], f = bFilters, i;
	for (i = 0; i < src.length; i++) {
		var o = src[i];
		if (f.year && +o.y !== +f.year) continue;
		out.push({
			url: o.id + '|' + o.slug, tid: o.id, slug: o.slug, isTv: false,
			title: o.n, poster: o.img ? eng.cdn + o.img : '', backdrop: '', cover: '',
			logo: '', score: '', year: String(o.y), plot: ''
		});
	}
	if (f.sort === 'name') out.sort(function (a, b) { return a.title.localeCompare(b.title); });
	else out.sort(function (a, b) { return (+b.year || 0) - (+a.year || 0); });
	return out;
}
function measureGrid() {
	var cards = document.querySelectorAll('#shelves .grid .card');
	if (!cards.length) { bPer = 6; return; }
	var top = cards[0].offsetTop, n = 0, i;
	for (i = 0; i < cards.length; i++) {
		if (cards[i].offsetTop === top) n++;
		else break;
	}
	bPer = Math.max(1, n);
}
function apriBrowse(type) {
	bType = type; bPage = 1; bItems = []; bLast = 1; bIdx = 0;
	bFilters = { genre: 0, year: 0, sort: 'release_date', oscar: false };
	bFzone = 1; bFrow = 0; bFcol = 0;
	screen = ST.BROWSE;
	$('detail').className = 'hidden'; $('searchview').className = 'hidden';
	$('creditsview').className = 'hidden';
	$('shelves').innerHTML = '<div id="skeleton"><div class="skgrid"></div><div class="skgrid wide"></div></div>';
	$('hero').classList.add('hidden');
	$('main').classList.add('nohero');
	setHint(HINTS.browse);
	var gt = (type === 'latest') ? 'movie' : type;
	apiGenres(gt, function () {
		if (screen === ST.BROWSE && bType === type) browsePage();
	});
}
function browsePage() {
	if (bFilters.oscar) {
		bItems = oscarMapped();
		bLast = 1; bIdx = 0;
		renderBrowse();
		return;
	}
	var queryType = (bType === 'latest') ? 'movie' : bType;
	apiArchive(queryType, bPage, function (r) {
		if (screen !== ST.BROWSE) return;
		if (!r) { $('shelves').innerHTML = '<div class="derr">Errore di rete. Back per tornare.</div>'; return; }
		Array.prototype.push.apply(bItems, r.items);
		bLast = r.lastPage;
		renderBrowse();
	}, bFilters);
}
function apriWatchlistView() {
	screen = ST.WATCHLIST;
	bItems = watchGet();
	bIdx = 0;
	$('detail').className = 'hidden'; $('searchview').className = 'hidden';
	$('creditsview').className = 'hidden';
	$('hero').classList.add('hidden');
	$('main').classList.add('nohero');
	setHint(HINTS.browse);
	renderBrowse();
}
function fApply() {
	var rows = fRows(), ch = rows[bFrow] && rows[bFrow][bFcol];
	if (!ch) return;
	if (bFrow === 0) {
		if (ch.v === 'oscar') { bFilters.oscar = true; bFilters.genre = 0; }
		else { bFilters.oscar = false; bFilters.genre = +ch.v; }
	} else if (bFrow === 1) {
		bFilters.year = +ch.v;
	} else {
		bFilters.sort = ch.v;
	}
	bFzone = 1; bIdx = 0;
	reloadBrowse();
}
function reloadBrowse() {
	bPage = 1; bItems = []; bIdx = 0;
	if (bFilters.oscar) { browsePage(); return; }
	$('shelves').innerHTML = '<div id="skeleton"><div class="skgrid"></div><div class="skgrid wide"></div></div>';
	var m = $('main'); if (m) m.scrollTop = 0;
	browsePage();
}
function renderBrowse() {
	var title = 'CATALOGO';
	if (screen === ST.WATCHLIST) title = 'LA MIA LISTA';
	else if (bFilters.oscar) title = 'OSCAR';
	else if (bType === 'movie') title = 'FILM';
	else if (bType === 'tv') title = 'SERIE TV';
	else if (bType === 'latest') title = 'NUOVI & POPOLARI';

	var sub;
	if (screen === ST.WATCHLIST) sub = ' &middot; ' + bItems.length + ' titoli salvati';
	else if (bFilters.oscar) sub = ' &middot; vincitori Oscar miglior film &middot; ' + bItems.length + ' disponibili';
	else sub = ' &middot; pagina ' + bPage + '/' + Math.max(1, bLast);

	var h = '<div class="st browse-st">' + title + '<span class="sub">' + sub + '</span></div>';
	if (screen === ST.BROWSE) {
		var rows = fRows(), labels = ['Genere', 'Anno', 'Ordina'];
		h += '<div id="bfilters">';
		for (var r = 0; r < rows.length; r++) {
			h += '<div class="frow"><span class="flabel">' + labels[r] + '</span><div class="fchips">';
			for (var c = 0; c < rows[r].length; c++) {
				var ch = rows[r][c], on;
				if (r === 0) on = (ch.v === 'oscar') ? bFilters.oscar : (!bFilters.oscar && +ch.v === bFilters.genre);
				else if (r === 1) on = (+ch.v === bFilters.year);
				else on = (ch.v === bFilters.sort);
				h += '<div class="fchip' + (on ? ' on' : '') + (bFzone === 0 && bFrow === r && bFcol === c ? ' focused' : '') + '" data-fg="' + r + '" data-fc="' + c + '">' + esc(ch.label) + '</div>';
			}
			h += '</div></div>';
		}
		h += '</div>';
	}
	h += '<div class="grid">';
	if (!bItems.length) {
		h += '<div class="derr" style="padding:60px 0;width:100%">' + (bFilters.oscar ? 'Nessun titolo Oscar con questi filtri.' : 'Nessun elemento presente in questa sezione.') + '</div>';
	} else {
		for (var i = 0; i < bItems.length; i++)
			h += '<div class="card' + (i === bIdx ? ' focused' : '') + '" data-bx="' + i + '">' + cardHtml(bItems[i], true) + '</div>';
		if (screen === ST.BROWSE && !bFilters.oscar && bPage < bLast)
			h += '<div class="card morecard' + (bIdx === bItems.length ? ' focused' : '') + '" data-bx="' + bItems.length + '"><div class="mtext big">ALTRO <svg class="ico" viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="m9 18 6-6-6-6"/></svg></div></div>';
	}
	$('shelves').innerHTML = h + '</div>';
	measureGrid();
	curBrowseFocusEl = bFzone === 0 ? document.querySelector('#bfilters .fchip.focused') : document.querySelector('#shelves .card.focused');
	scrIn(curBrowseFocusEl, true);
}
var curBrowseFocusEl = null;
function syncBrowseFocus() {
	var isWl = (screen === ST.WATCHLIST);
	if (curBrowseFocusEl && curBrowseFocusEl.isConnected !== false) curBrowseFocusEl.classList.remove('focused');
	else {
		var oldF = document.querySelector('#bfilters .fchip.focused, #shelves .grid .card.focused');
		if (oldF) oldF.classList.remove('focused');
	}
	curBrowseFocusEl = null;
	if (!isWl && bFzone === 0) {
		curBrowseFocusEl = document.querySelector('#bfilters .fchip[data-fg="' + bFrow + '"][data-fc="' + bFcol + '"]');
	} else {
		curBrowseFocusEl = document.querySelector('#shelves .grid .card[data-bx="' + bIdx + '"]');
		if (bItems[bIdx]) scheduleFocusPrefetch(bItems[bIdx]);
	}
	if (curBrowseFocusEl) {
		curBrowseFocusEl.classList.add('focused');
		scrIn(curBrowseFocusEl, true);
	}
}
function keyBrowse(k) {
	if (hz === 'sidebar') { keySidebar(k); return; }
	var isWl = (screen === ST.WATCHLIST);
	var rows = isWl ? [] : fRows();
	var n = bItems.length + (!isWl && !bFilters.oscar && bPage < bLast ? 1 : 0);
	var home = function () {
		curNav = 'home'; screen = ST.HOME;
		syncSidebarFocus(); setHint(HINTS.home); renderHome();
	};
	if (!isWl && bFzone === 0) {
		if (k === 38) { if (bFrow > 0) { bFrow--; bFcol = Math.min(bFcol, rows[bFrow].length - 1); syncBrowseFocus(); } return; }
		if (k === 40) {
			if (bFrow < rows.length - 1) { bFrow++; bFcol = Math.min(bFcol, rows[bFrow].length - 1); syncBrowseFocus(); }
			else { bFzone = 1; bIdx = 0; syncBrowseFocus(); }
			return;
		}
		if (k === 37) {
			if (bFcol > 0) { bFcol--; syncBrowseFocus(); return; }
			hz = 'sidebar'; sidebarExpand(true); syncSidebarFocus(); setHint(HINTS.sidebar); return;
		}
		if (k === 39) { if (bFcol < rows[bFrow].length - 1) { bFcol++; syncBrowseFocus(); } return; }
		if (k === 13) { fApply(); return; }
		if (k === 461 || k === 8 || k === 27) { home(); return; }
		return;
	}
	if (k === 38) {
		if (!isWl && bIdx < bPer) { bFzone = 0; bFrow = rows.length - 1; bFcol = 0; syncBrowseFocus(); return; }
		bIdx = Math.max(0, bIdx - bPer);
	} else if (k === 40) {
		bIdx = Math.min(n - 1, bIdx + bPer);
	} else if (k === 37) {
		if (bIdx % bPer === 0) {
			hz = 'sidebar';
			sidebarExpand(true);
			syncSidebarFocus();
			setHint(HINTS.sidebar);
			return;
		}
		bIdx = Math.max(0, bIdx - 1);
	} else if (k === 39) {
		bIdx = Math.min(n - 1, bIdx + 1);
	} else if (k === 13) {
		if (!isWl && !bFilters.oscar && bIdx === bItems.length) {
			bPage++; setHint('Carico la pagina ' + bPage + '…'); browsePage(); return;
		}
		var it = bItems[bIdx];
		if (it) apriDettaglio(refItem(it), isWl ? 'watchlist' : 'browse');
		return;
	} else if (k === 461 || k === 8 || k === 27) {
		home();
		return;
	} else return;
	syncBrowseFocus();
}

/* ---------------- DETTAGLIO ---------------- */
function apriDettaglio(item, from) {
	returnTo = from || null;
	dItem = item; dSeason = null; dEps = []; dEp = 0; dFocus = 0; dChip = 0;
	screen = ST.DETAIL;
	$('searchview').className = 'hidden';
	$('creditsview').className = 'hidden';
	$('detail').className = '';
	$('detail').innerHTML = '<div id="dload"><div class="nicon" style="margin-top:28vh"></div></div>';
	setHint(HINTS.detail);
	apiDetail(item, function (d) {
		if (screen !== ST.DETAIL) return;
		if (!d) { $('detail').innerHTML = '<div class="derr">Impossibile caricare il titolo. Back per tornare.</div>'; return; }
		dItem.plot = d.plot || dItem.plot;
		dItem.genres = d.genres; dItem.cast = d.cast;
		dItem.director = d.director; dItem.runtime = d.runtime; dItem.seasons = d.seasons;
		dItem.trailer = d.trailer;
		if (d.backdrop) dItem.backdrop = d.backdrop;
		if (d.logo) dItem.logo = d.logo;
		renderDettaglio();
		// Prefetch resume season or season 1 episodes in background for instant Play / Season browse
		if (dItem.isTv && dItem.seasons && dItem.seasons.length) {
			var pkPre = progLatestForTitle(dItem.tid);
			var sPre = (pkPre && pkPre.season) ? pkPre.season : dItem.seasons[0].n;
			apiEpisodes(dItem, sPre, function () {});
		}
	});
}
function chiudiDettaglio() {
	$('detail').className = 'hidden'; $('detail').innerHTML = '';
	dItem = null;
	if (returnTo === 'search') {
		screen = ST.SEARCH;
		$('searchview').className = '';
		setHint(HINTS.search);
		returnTo = null;
		return;
	}
	if (returnTo === 'browse') {
		screen = ST.BROWSE;
		renderBrowse();
		returnTo = null;
		return;
	}
	if (returnTo === 'watchlist') {
		screen = ST.WATCHLIST;
		renderBrowse();
		returnTo = null;
		return;
	}
	screen = ST.HOME;
	returnTo = null;
	if (hz !== 'hero') clampHomeX();
	refreshShelvesProgressOnly();
}
function renderDettaglio() {
	var d = dItem, back = d.backdrop || d.cover || d.poster || '';
	var badges = '<span class="hbadge ' + (d.isTv ? 'tv' : 'film') + '">' + (d.isTv ? 'SERIE' : 'FILM') + '</span>';
	if (d.year) badges += '<span class="mbadge">' + esc(d.year) + '</span>';
	if (d.runtime) badges += '<span class="mbadge">' + d.runtime + ' min</span>';
	badges += '<span class="mbadge">HD</span>';
	if (d.score) badges += '<span class="mbadge red">&#9733; ' + esc(d.score) + '</span>';
	var h = (back ? '<div id="dback"' + imgAttr(back) + '></div><div id="dshade"></div>' : '');
	h += '<div id="dbody">';
	if (d.poster) h += '<div id="dposter"' + imgAttr(d.poster) + '></div>';
	h += '<div id="dinfo">';
	if (d.logo) h += '<div id="dlogo"' + imgAttr(d.logo) + '></div><div id="dtitle" class="vh">' + esc(d.title) + '</div>';
	else h += '<h1>' + esc(d.title) + '</h1>';
	h += '<div class="dmeta">' + badges + '</div>'
		+ (d.genres ? '<div class="dgen">' + esc(d.genres) + '</div>' : '')
		+ (d.plot ? '<div class="dplot">' + esc(d.plot) + '</div>' : '')
		+ (d.cast ? '<div class="dsmall"><b>Cast</b> ' + esc(d.cast) + '</div>' : '')
		+ (d.director ? '<div class="dsmall"><b>Regia</b> ' + esc(d.director) + '</div>' : '');
	h += '</div></div>'
		+ '<div id="dbtns"><div class="dbtn main" id="dplay"></div>'
		+ '<div class="dbtn" id="dwatchlist"></div>'
		+ (d.trailer ? '<div class="dbtn" id="dtrailer"><svg class="ico" viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"></circle><polygon points="10 8 16 12 10 16 10 8"></polygon></svg>Trailer</div>' : '')
		+ '</div>'
		+ '<div id="dseasons"></div><div id="deps"></div>';
	$('detail').innerHTML = h;
	renderDetInter();
}
function renderDetInter() {
	var d = dItem, pk = d.isTv ? progLatestForTitle(d.tid) : progGet(d.url);
	var playIco = '<svg class="ico" viewBox="0 0 24 24" width="26" height="26" fill="currentColor"><polygon points="6 3 20 12 6 21 6 3"></polygon></svg>';
	var resumeLbl = pk ? ('RIPRENDI ' + (pk.season && pk.n ? ('S' + pk.season + ':E' + pk.n + ' · ') : '') + mmss(pk.p)) : (d.isTv ? 'GUARDA S1' : 'GUARDA');
	$('dplay').innerHTML = playIco + resumeLbl;

	var hasW = watchHas(d.url);
	$('dwatchlist').innerHTML = hasW ? '✓ Nella lista' : '+ La mia lista';

	var chipN = d.seasons ? d.seasons.length : 0;
	if (d.isTv && chipN) {
		var h = '<div class="dlab">STAGIONI</div><div id="chips">';
		for (var i = 0; i < chipN; i++) {
			var s = d.seasons[i];
			h += '<div class="chip' + (s.n === dSeason ? ' active' : '') + (dFocus === 3 && dChip === i ? ' focused' : '')
				+ '" data-season="' + s.n + '">S' + s.n + (s.ep > 0 ? ' <span>&middot; ' + s.ep + ' ep</span>' : (s.ep === 0 ? ' <span>&middot; in arrivo</span>' : '')) + '</div>';
		}
		$('dseasons').innerHTML = h + '</div>';
	} else $('dseasons').innerHTML = '';
	if (dSeason && !dEps.length) $('deps').innerHTML = '<div class="dsmall" style="margin-top:18px">Carico gli episodi…</div>';
	if (dEps.length) renderDetEpisodi();

	$('dplay').classList.toggle('focused', dFocus === 0);
	$('dwatchlist').classList.toggle('focused', dFocus === 1);
	if (d.trailer) $('dtrailer').classList.toggle('focused', dFocus === 2);
}
function seasonIndex(n) { for (var i = 0; i < dItem.seasons.length; i++) if (dItem.seasons[i].n === n) return i; return 0; }
function pickSeason(n) {
	dSeason = n; dEps = []; dEp = 0;
	renderDetInter();
	apiEpisodes(dItem, n, function (eps) {
		if (screen !== ST.DETAIL) return;
		dEps = eps || [];
		renderDetEpisodi();
	});
}
function renderDetEpisodi() {
	if (!dSeason) { $('deps').innerHTML = ''; return; }
	var h = '<div class="dlab">EPISODI · STAGIONE ' + dSeason + '</div><div id="epgrid">';
	for (var i = 0; i < dEps.length; i++) {
		var e = dEps[i], pk = progGet(e.url);
		var plot = e.plot ? (e.plot.length > 120 ? e.plot.slice(0, 120) + '…' : e.plot) : '';
		h += '<div class="ep' + (dFocus === 4 && dEp === i ? ' focused' : '') + '" data-ep="' + i + '">'
			+ '<div class="eimg"' + imgAttr(e.thumb) + '></div>'
			+ '<div class="einfo"><div class="etit">' + esc(e.title) + '</div>'
			+ (plot ? '<div class="eplot">' + esc(plot) + '</div>' : '')
			+ (pk ? '<div class="pbar"><i style="width:' + pct(pk.p / (pk.d || 1)) + '%"></i></div>' : '')
			+ '</div></div>';
	}
	$('deps').innerHTML = h + '</div>';
	if (dFocus === 4) scrIn(document.querySelector('#deps .ep.focused'), true);
	else scrIn(document.querySelector('#deps .ep:first-child'), true);
}
function seasonChipCount() { return dItem && dItem.seasons ? dItem.seasons.length : 0; }
function playDetailPrimary() {
	if (!dItem) return;
	if (dItem.isTv) {
		var pk = progLatestForTitle(dItem.tid);
		if (pk && pk.epId) {
			var sTarget = pk.season || 1;
			apiEpisodes(dItem, sTarget, function (eps) {
				if (eps && eps.length) {
					dSeason = sTarget;
					dEps = eps;
					for (var i = 0; i < eps.length; i++) {
						if (eps[i].epId === pk.epId) { play(eps[i]); return; }
					}
				}
				play({
					url: pk.url, tid: pk.tid, slug: pk.slug, epId: pk.epId,
					season: pk.season || 1, n: pk.n || 1, title: pk.title,
					sTitle: pk.sTitle || dItem.title, thumb: pk.thumb || dItem.poster,
					isTv: true, eps: true
				});
			});
			return;
		}
		if (dEps && dEps.length) { play(dEps[0]); return; }
		var sN = (dItem.seasons && dItem.seasons.length) ? dItem.seasons[0].n : 1;
		setHint('Carico l’episodio 1…');
		apiEpisodes(dItem, sN, function (eps) {
			if (eps && eps.length) { dSeason = sN; dEps = eps; play(eps[0]); }
			else play(dItem);
		});
		return;
	}
	play(dItem);
}

function syncDetailFocus() {
	if (!dItem) return;
	var dp = $('dplay'), dw = $('dwatchlist'), dt = $('dtrailer');
	if (dp) dp.classList.toggle('focused', dFocus === 0);
	if (dw) dw.classList.toggle('focused', dFocus === 1);
	if (dt) dt.classList.toggle('focused', dFocus === 2);
	var chips = document.querySelectorAll('#chips .chip');
	for (var i = 0; i < chips.length; i++) {
		chips[i].classList.toggle('focused', dFocus === 3 && dChip === i);
	}
	var oldEp = document.querySelector('#deps .ep.focused');
	if (oldEp) oldEp.classList.remove('focused');
	if (dFocus === 4) {
		var curEp = document.querySelector('#deps .ep[data-ep="' + dEp + '"]');
		if (curEp) {
			curEp.classList.add('focused');
			scrIn(curEp, true);
		}
	} else if (dFocus === 3 && chips[dChip]) {
		scrIn(chips[dChip], true);
	} else if (dFocus <= 2 && dp) {
		var detBox = $('detail');
		if (detBox && detBox.scrollTop > 220) detBox.scrollTop = 0;
	}
}

function keyDetail(k) {
	var nChip = seasonChipCount();
	if (k === 461 || k === 8 || k === 27) { chiudiDettaglio(); return; }

	if (dFocus === 0) {
		if (k === 13) { playDetailPrimary(); return; }
		if (k === 39) { dFocus = 1; syncDetailFocus(); return; }
		if (k === 40) { if (nChip) { dFocus = 3; syncDetailFocus(); } return; }
	} else if (dFocus === 1) {
		if (k === 13) { watchToggle(dItem); renderDetInter(); return; }
		if (k === 37) { dFocus = 0; syncDetailFocus(); return; }
		if (k === 39 && dItem.trailer) { dFocus = 2; syncDetailFocus(); return; }
		if (k === 40 && nChip) { dFocus = 3; syncDetailFocus(); return; }
	} else if (dFocus === 2) {
		if (k === 13) { window.open('https://www.youtube.com/watch?v=' + dItem.trailer, '_blank'); return; }
		if (k === 37) { dFocus = 1; syncDetailFocus(); return; }
		if (k === 40 && nChip) { dFocus = 3; syncDetailFocus(); return; }
	} else if (dFocus === 3) {
		if (k === 37 && dChip > 0) { dChip--; dSeason = dItem.seasons[dChip].n; dEps = []; loadChipEps(); return; }
		if (k === 39 && dChip < nChip - 1) { dChip++; dSeason = dItem.seasons[dChip].n; dEps = []; loadChipEps(); return; }
		if (k === 38) { dFocus = 0; syncDetailFocus(); return; }
		if (k === 40 && dEps.length) { dFocus = 4; dEp = 0; syncDetailFocus(); return; }
		if (k === 13) { loadChipEps(true); return; }
	} else if (dFocus === 4) {
		if (k === 37 && dEp > 0) { dEp--; syncDetailFocus(); return; }
		if (k === 39 && dEp < dEps.length - 1) { dEp++; syncDetailFocus(); return; }
		if (k === 38) {
			if (dEp === 0) { dFocus = 3; dEp = 0; syncDetailFocus(); }
			else { dEp = Math.max(0, dEp - 3); syncDetailFocus(); }
			return;
		}
		if (k === 40) { dEp = Math.min(dEps.length - 1, dEp + 3); syncDetailFocus(); return; }
		if (k === 13) { play(dEps[dEp]); return; }
	}
}
function loadChipEps(onOk) {
	if (!dSeason) dSeason = dItem.seasons[dChip] ? dItem.seasons[dChip].n : 1;
	if (dEps.length && dEps[0].season === dSeason) {
		if (onOk) { dFocus = 4; dEp = 0; renderDetEpisodi(); }
		else renderDetInter();
		return;
	}
	dFocus = onOk ? 4 : 3;
	pickSeason(dSeason);
}

/* ---------------- PLAYER NETFLIX 2025 ---------------- */
var hideTimer = null;
var drawerOpen = false;
var drawerIdx = 0;
var autoNextTimer = null;
var autoNextSec = 5;
var autoNextDismissed = false;
var autoNextFocus = 0; // 0 = Avvia ora, 1 = Annulla
var pTopActive = false;
var pTopFocus = 0;
var seekTimer = null;
var seekBadgeTimer = null;
var seekPending = null;
var seekAccum = 0;

function pTopButtons() {
	var ids = ['pclose', 'pskipintro', 'pepsbtn', 'ptracksbtn'], out = [], i;
	for (i = 0; i < ids.length; i++) {
		var el = $(ids[i]);
		if (el && !el.classList.contains('hidden')) out.push(el);
	}
	return out;
}
function syncPlayerTopFocus() {
	var all = ['pclose', 'pskipintro', 'pepsbtn', 'ptracksbtn'], btns = pTopButtons(), i;
	if (pTopFocus >= btns.length) pTopFocus = Math.max(0, btns.length - 1);
	for (i = 0; i < all.length; i++) {
		var el = $(all[i]);
		if (el) el.classList.toggle('focused', pTopActive && btns[pTopFocus] === el);
	}
}
function activatePlayerTopBtn() {
	var btns = pTopButtons(), btn = btns[pTopFocus];
	if (!btn) return;
	if (btn.id === 'pclose') stopPlay();
	else if (btn.id === 'pskipintro') playerSeek(85);
	else if (btn.id === 'pepsbtn') { pTopActive = false; syncPlayerTopFocus(); openEpisodeDrawer(true); }
	else if (btn.id === 'ptracksbtn') { pTopActive = false; syncPlayerTopFocus(); openTracksDrawer(true); }
}
function syncAutoNextFocus() {
	var a = $('pan-playnow'), b = $('pan-cancel');
	if (a) a.classList.toggle('focused', autoNextFocus === 0);
	if (b) b.classList.toggle('focused', autoNextFocus === 1);
}
function playerSeek(delta) {
	var v = $('video');
	if (!v) return;
	var dur = (v.duration && isFinite(v.duration)) ? v.duration : Infinity;
	var base = (seekPending != null) ? seekPending : (v.currentTime || 0);
	var target = Math.max(0, Math.min(dur, base + delta));
	seekPending = target;
	seekAccum += delta;
	if (dur > 0 && isFinite(dur)) {
		$('ptimer').style.width = pct(target / dur) + '%';
		$('ptime').textContent = mmss(target) + ' / ' + mmss(dur);
		$('premaining').textContent = '-' + mmss(Math.max(0, dur - target));
	}
	var sb = $('pseekbadge');
	if (sb) {
		sb.textContent = (seekAccum >= 0 ? '+' : '') + seekAccum + 's  ·  ' + mmss(target);
		sb.classList.remove('hidden');
	}
	clearTimeout(seekTimer);
	seekTimer = setTimeout(function () {
		var dest = seekPending;
		seekPending = null;
		seekAccum = 0;
		try { if (dest != null) v.currentTime = dest; } catch (er) {}
	}, 200);
	clearTimeout(seekBadgeTimer);
	seekBadgeTimer = setTimeout(function () {
		if (sb) sb.classList.add('hidden');
	}, 900);
}

function playbarShow(dur) {
	$('playbar').classList.remove('hidden');
	$('ptopcontrols').classList.remove('hidden');
	clearTimeout(hideTimer);
	hideTimer = setTimeout(function () {
		if (drawerOpen || tracksDrawerOpen) return;
		pTopActive = false;
		syncPlayerTopFocus();
		$('playbar').classList.add('hidden');
		$('ptopcontrols').classList.add('hidden');
		var pl = $('pplot'); if (pl) pl.classList.add('hidden');
	}, dur || 5000);
}
function togglePlayInfo(show) {
	var pl = $('pplot');
	if (!pl) return;
	if (show === false) {
		pl.classList.add('hidden');
		playbarShow(4000);
		return;
	}
	if (show === true || pl.classList.contains('hidden')) {
		pl.classList.remove('hidden');
		playbarShow(9000);
	} else {
		pl.classList.add('hidden');
		playbarShow(4000);
	}
}
function openEpisodeDrawer(open) {
	drawerOpen = (open !== undefined) ? open : !drawerOpen;
	var d = $('pdrawer');
	if (!d) return;
	if (drawerOpen) {
		if (tracksDrawerOpen) openTracksDrawer(false);
		d.classList.remove('hidden');
		renderEpisodeDrawer();
	} else {
		d.classList.add('hidden');
	}
}
function renderEpisodeDrawer() {
	var el = $('pdrawerlist');
	if (!el || !dEps || !dEps.length) {
		if (el) el.innerHTML = '<div style="color:#94a3b8;padding:20px">Nessun episodio disponibile</div>';
		return;
	}
	var h = '';
	for (var i = 0; i < dEps.length; i++) {
		var ep = dEps[i];
		var isCur = (curPlayItem && curPlayItem.epId === ep.epId);
		h += '<div class="pdraw-item' + (isCur ? ' active' : '') + (i === drawerIdx ? ' focused' : '') + '" data-dix="' + i + '">'
			+ '<div class="pdraw-name">' + esc(ep.title) + '</div>'
			+ (ep.plot ? '<div class="pdraw-plot">' + esc(ep.plot) + '</div>' : '')
			+ '</div>';
	}
	el.innerHTML = h;
	scrIn(el.querySelector('.pdraw-item.focused'), false);
}

/* ---------------- Audio & Subtitles Drawer ---------------- */
function openTracksDrawer(open) {
	tracksDrawerOpen = (open !== undefined) ? open : !tracksDrawerOpen;
	var d = $('ptracksdrawer');
	if (!d) return;
	if (tracksDrawerOpen) {
		if (drawerOpen) openEpisodeDrawer(false);
		d.classList.remove('hidden');
		if (curHls) {
			tracksAudIdx = curHls.audioTrack >= 0 ? curHls.audioTrack : 0;
			tracksSubIdx = curHls.subtitleTrack;
		}
		renderTracksDrawer();
	} else {
		d.classList.add('hidden');
	}
}
function renderTracksDrawer() {
	var audList = $('ptd-audiolist'), subList = $('ptd-sublist');
	if (!audList || !subList) return;

	var audTracks = (curHls && curHls.audioTracks) ? curHls.audioTracks : [];
	var subTracks = (curHls && curHls.subtitleTracks) ? curHls.subtitleTracks : [];

	var curAud = curHls ? curHls.audioTrack : 0;
	var curSub = curHls ? curHls.subtitleTrack : -1;

	// Audio column
	var ah = '';
	if (!audTracks.length) {
		ah = '<div class="ptd-item active"><span class="ptd-name">Predefinito (Stereo)</span><span class="ptd-check">✓</span></div>';
	} else {
		for (var i = 0; i < audTracks.length; i++) {
			var isAct = (i === curAud);
			var isFoc = (tracksCol === 0 && i === tracksAudIdx);
			var tName = audTracks[i].name || audTracks[i].lang || ('Traccia ' + (i + 1));
			ah += '<div class="ptd-item' + (isAct ? ' active' : '') + (isFoc ? ' focused' : '') + '" data-aix="' + i + '">'
				+ '<span class="ptd-name">' + esc(tName) + '</span>'
				+ (isAct ? '<span class="ptd-check">✓</span>' : '')
				+ '</div>';
		}
	}
	audList.innerHTML = ah;

	// Subtitles column
	var sh = '';
	var isOffAct = (curSub === -1);
	var isOffFoc = (tracksCol === 1 && tracksSubIdx === -1);
	sh += '<div class="ptd-item' + (isOffAct ? ' active' : '') + (isOffFoc ? ' focused' : '') + '" data-six="-1">'
		+ '<span class="ptd-name">Disattivati</span>'
		+ (isOffAct ? '<span class="ptd-check">✓</span>' : '')
		+ '</div>';

	for (var j = 0; j < subTracks.length; j++) {
		var isSubAct = (j === curSub);
		var isSubFoc = (tracksCol === 1 && j === tracksSubIdx);
		var sName = subTracks[j].name || subTracks[j].lang || ('Sottotitolo ' + (j + 1));
		sh += '<div class="ptd-item' + (isSubAct ? ' active' : '') + (isSubFoc ? ' focused' : '') + '" data-six="' + j + '">'
			+ '<span class="ptd-name">' + esc(sName) + '</span>'
			+ (isSubAct ? '<span class="ptd-check">✓</span>' : '')
			+ '</div>';
	}
	subList.innerHTML = sh;

	var drawerEl = $('ptracksdrawer');
	var focusedEl = drawerEl ? drawerEl.querySelector('.ptd-item.focused') : null;
	if (focusedEl) scrIn(focusedEl, false);
}
function keyTracksDrawer(k) {
	var audTracks = (curHls && curHls.audioTracks) ? curHls.audioTracks : [];
	var subTracks = (curHls && curHls.subtitleTracks) ? curHls.subtitleTracks : [];

	if (k === 37) { // Left -> Audio, oppure chiudi se già su Audio
		if (tracksCol === 0) {
			openTracksDrawer(false);
			return;
		}
		tracksCol = 0;
		renderTracksDrawer();
		return;
	}
	if (k === 39) { // Right -> Subtitles
		tracksCol = 1;
		renderTracksDrawer();
		return;
	}
	if (k === 38) { // Up
		if (tracksCol === 0) {
			if (tracksAudIdx > 0) tracksAudIdx--;
		} else {
			if (tracksSubIdx > -1) tracksSubIdx--;
		}
		renderTracksDrawer();
		return;
	}
	if (k === 40) { // Down
		if (tracksCol === 0) {
			if (tracksAudIdx < audTracks.length - 1) tracksAudIdx++;
		} else {
			if (tracksSubIdx < subTracks.length - 1) tracksSubIdx++;
		}
		renderTracksDrawer();
		return;
	}
	if (k === 13) { // OK -> Apply
		if (tracksCol === 0 && curHls && audTracks.length) {
			curHls.audioTrack = tracksAudIdx;
		} else if (tracksCol === 1 && curHls) {
			curHls.subtitleTrack = tracksSubIdx;
		}
		renderTracksDrawer();
		updateRealStreamBadges();
		return;
	}
	if (k === 461 || k === 8 || k === 27 || k === 405) {
		openTracksDrawer(false);
		return;
	}
}

/* ---------------- Real Stream Metadata Badges ---------------- */
function updateRealStreamBadges() {
	var v = $('video');
	if (!v) return;
	var curLevel = (curHls && curHls.levels && curHls.currentLevel >= 0) ? curHls.levels[curHls.currentLevel] : null;
	var w = 0, h = 0;
	if (curLevel) {
		w = curLevel.width || 0;
		h = curLevel.height || 0;
	} else {
		w = v.videoWidth || 0;
		h = v.videoHeight || 0;
	}

	var sizeTxt = (w > 0 && h > 0) ? ' · ' + w + 'x' + h : '';
	var resHtml = '';
	if (h >= 2160 || w >= 3840) resHtml = '<span class="hbadge real-res real-4k">4K UHD' + sizeTxt + '</span>';
	else if (h >= 1080 || w >= 1920) resHtml = '<span class="hbadge real-res real-fhd">1080p FHD' + sizeTxt + '</span>';
	else if (h >= 720 || w >= 1280) resHtml = '<span class="hbadge real-res real-hd">720p HD' + sizeTxt + '</span>';
	else if (h > 0) resHtml = '<span class="hbadge real-res real-sd">' + h + 'p SD' + sizeTxt + '</span>';
	else resHtml = '<span class="hbadge real-res real-sd">SD' + sizeTxt + '</span>';

	var engLabel = (window.Hls && window.Hls.isSupported() && curHls) ? 'hls.js' : 'native';
	if (curHls && curHls.levels && curHls.levels.length && curHls.currentLevel >= 0) {
		engLabel += ' · L' + (curHls.currentLevel + 1) + '/' + curHls.levels.length;
	}
	var engHtml = '<span class="mbadge tech">' + esc(engLabel) + '</span>';

	var brHtml = '';
	if (curLevel && curLevel.bitrate) {
		brHtml = '<span class="mbadge tech">' + (curLevel.bitrate / 1000000).toFixed(1) + ' Mbps</span>';
	}

	var codHtml = '';
	if (curLevel && curLevel.attrs && curLevel.attrs.CODECS) {
		var cName = curLevel.attrs.CODECS.split(',')[0].trim();
		if (cName.indexOf('avc') === 0) cName = 'AVC / H.264';
		else if (cName.indexOf('hvc') === 0 || cName.indexOf('hev') === 0) cName = 'HEVC / H.265';
		codHtml = '<span class="mbadge tech">' + cName + '</span>';
	}

	var audHtml = '';
	if (curHls && curHls.audioTracks && curHls.audioTracks.length) {
		var aIdx = (tracksAudIdx !== undefined && tracksAudIdx >= 0) ? tracksAudIdx : curHls.audioTrack;
		var curA = curHls.audioTracks[aIdx] || curHls.audioTracks[0];
		audHtml = '<span class="mbadge tech">Audio: ' + esc(curA ? (curA.name || curA.lang) : 'Italiano') + '</span>';
	}

	var subHtml = '';
	if (curHls && curHls.subtitleTracks && curHls.subtitleTracks.length) {
		var sIdx = (tracksSubIdx !== undefined && tracksSubIdx >= -1) ? tracksSubIdx : curHls.subtitleTrack;
		var curS = (sIdx >= 0) ? curHls.subtitleTracks[sIdx] : null;
		subHtml = '<span class="mbadge tech">Sub: ' + esc(curS ? (curS.name || curS.lang) : 'Off') + '</span>';
	}

	var item = curPlayItem || {};
	var baseMeta = '<span class="hbadge ' + (item.isTv ? 'tv' : 'film') + '">' + (item.isTv ? 'SERIE TV' : 'FILM') + '</span>';
	if (item.year) baseMeta += '<span class="mbadge">' + esc(item.year) + '</span>';
	if (item.season && item.n) baseMeta += '<span class="mbadge">Stagione ' + item.season + ' · Ep ' + item.n + '</span>';
	else if (item.season) baseMeta += '<span class="mbadge">Stagione ' + item.season + '</span>';

	$('pmeta').innerHTML = baseMeta + resHtml + brHtml + codHtml + audHtml + subHtml + engHtml;
}

function triggerAutoNext() {
	if (!dEps || !dEps.length || autoNextDismissed) return;
	var nextIdx = -1;
	for (var i = 0; i < dEps.length; i++) {
		if (curPlayItem && curPlayItem.epId === dEps[i].epId) { nextIdx = i + 1; break; }
	}
	if (nextIdx < 0 || nextIdx >= dEps.length) return;
	var nextEp = dEps[nextIdx];
	$('pan-epname').textContent = nextEp.title;
	$('pautonext').classList.remove('hidden');
	autoNextFocus = 0;
	syncAutoNextFocus();
	autoNextSec = 5;
	$('pan-sec').textContent = autoNextSec;
	clearInterval(autoNextTimer);
	autoNextTimer = setInterval(function () {
		autoNextSec--;
		if (autoNextSec <= 0) {
			clearInterval(autoNextTimer);
			$('pautonext').classList.add('hidden');
			play(nextEp);
		} else {
			$('pan-sec').textContent = autoNextSec;
		}
	}, 1000);
}
function cancelAutoNext() {
	autoNextDismissed = true;
	clearInterval(autoNextTimer);
	$('pautonext').classList.add('hidden');
}

var curPlayItem = null;
var curHls = null;
var curIframe = null;

/* Top-level HLS pinning: start at the highest level, drop to ABR only after a real stall. */
var upForcedTop = false;
var upStallTimer = null;
var upWatchBound = false;

function upForceTop() {
	if (!curHls || !curHls.levels || !curHls.levels.length) return;
	var top = curHls.levels.length - 1;
	if (curHls.currentLevel !== top) curHls.currentLevel = top;
	upForcedTop = true;
}

function upClearStall() {
	if (upStallTimer) {
		clearTimeout(upStallTimer);
		upStallTimer = null;
	}
}

function upFlashMsg(txt) {
	var m = $('playmsg');
	if (!m) return;
	m.textContent = txt;
	m.className = '';
	setTimeout(function () {
		if (m.textContent === txt) m.className = 'hidden';
	}, 2000);
}

function upOnWaiting() {
	upClearStall();
	if (!upForcedTop) return;
	upStallTimer = setTimeout(function () {
		upStallTimer = null;
		if (!upForcedTop) return;
		var v = $('video');
		if (!v || screen !== ST.PLAY || v.readyState >= 3) return;
		upForcedTop = false;
		if (curHls) { try { curHls.currentLevel = -1; } catch (e) {} }
		upFlashMsg('Segnale instabile: qualità automatica');
	}, 5000);
}

function upBindWatch() {
	if (upWatchBound) return;
	var v = $('video');
	if (!v) return;
	upWatchBound = true;
	v.addEventListener('waiting', upOnWaiting);
	v.addEventListener('playing', upClearStall);
	v.addEventListener('seeking', upClearStall);
}

/* hls.min.js (412 KB) is loaded on demand instead of parser-blocking in index.html.
   First play() triggers the download; queued callbacks flush on load OR error, so the
   native-HLS / iframe fallback path in playCore stays reachable if the file is missing. */
function hlsFlush() {
	var q = window.__hlsQueue || [];
	window.__hlsQueue = [];
	for (var i = 0; i < q.length; i++) { try { q[i](); } catch (e) { console.error(e); } }
}
function ensureHls(cb) {
	if (window.Hls) { cb(); return; }
	if (window.__hlsLoading) { window.__hlsQueue.push(cb); return; }
	window.__hlsLoading = true;
	window.__hlsQueue = [cb];
	var s = document.createElement('script');
	s.src = 'hls.min.js';
	s.async = true;
	s.onload = hlsFlush;
	s.onerror = function () {
		// Failed: drain the queue (each playCore falls back to native HLS / iframe),
		// then reset the loader so the next play() attempt injects the script once more.
		hlsFlush();
		window.__hlsQueue = [];
		window.__hlsLoading = false;
	};
	document.head.appendChild(s);
}
/* ---------------- Handoff al browser interno della TV ----------------
   Vixcloud risponde 403 senza Referer: senza root/curl l'HLS non è risolvibile
   e l'iframe mostrerebbe solo un errore. In quel caso apriamo il titolo nel
   browser webOS, che ha il Referer giusto. */
var BROWSER_IDS = ['com.webos.app.browser', 'com.webos.app.webBrowser', 'com.webos.app.opera'];
var pBrowserItem = null;
function watchUrl(item) {
	if (!item || !item.tid) return eng.host || SEEDS[0];
	return (eng.host || SEEDS[0]) + '/it/watch/' + item.tid + '-' + item.slug
		+ (item.epId ? '?episode_id=' + item.epId : '');
}
function browserLaunch(id, url, cb) {
	TV.luna('luna://com.webos.applicationManager/launch',
		{ id: id, params: { target: url } }, 8000, function (r) {
			cb(!!(r && r.ok && (!r.data || r.data.returnValue !== false)));
		});
}
function openInTvBrowser(url, cb) {
	if (cb === undefined || cb === null) cb = function () {};
	var i = 0;
	function nextId() {
		if (i >= BROWSER_IDS.length) { viaLaunchPoints(); return; }
		var id = BROWSER_IDS[i++];
		browserLaunch(id, url, function (ok) {
			if (ok) { cb(true, id); return; }
			nextId();
		});
	}
	function viaLaunchPoints() {
		TV.luna('luna://com.webos.applicationManager/listLaunchPoints', {}, 6000, function (r) {
			var lps = (r && r.ok && r.data && r.data.launchPoints) || [], j, lp, hit = '', key;
			for (j = 0; j < lps.length; j++) {
				lp = lps[j] || {};
				if (lp.id === 'org.nusstream.app') continue;
				/* senza togliere "webos" ogni id com.webos.app.* matcherebbe "web" */
				key = String(lp.id || '').replace(/webos/gi, '') + ' ' + String(lp.title || '');
				if (!/browser|web|internet/i.test(key)) continue;
				hit = String(lp.id || '');
				break;
			}
			if (!hit) { cb(false, ''); return; }
			browserLaunch(hit, url, function (ok) { cb(ok, hit); });
		});
	}
	nextId();
}
function clearBrowserBtn() {
	var b = $('pbrowser');
	if (b && b.parentNode) b.parentNode.removeChild(b);
}
function activateBrowserBtn() {
	openInTvBrowser(watchUrl(pBrowserItem), function (ok) {
		if (ok) return;
		var m = $('playmsg');
		if (m && $('pbrowser')) m.textContent = 'Browser non disponibile su questa TV';
	});
}
/* Motivo + pulsante focusabile nel messaggio del player (unico punto di verità) */
function showBrowserHandoff(reason) {
	var box = $('playmsg');
	if (!box) return;
	pBrowserItem = curPlayItem;
	box.className = '';
	box.innerHTML = '';
	var t = document.createElement('div');
	t.textContent = 'Impossibile riprodurre: ' + (reason || 'errore sorgente');
	box.appendChild(t);
	var b = document.createElement('div');
	b.id = 'pbrowser';
	b.className = 'pactionbtn focused';
	b.setAttribute('role', 'button');
	b.setAttribute('aria-label', 'Apri nel browser TV');
	b.textContent = '🌐 Apri nel browser TV';
	b.addEventListener('click', activateBrowserBtn);
	box.appendChild(b);
	if (lsGet('nusstream.handoff', '') === 'auto') activateBrowserBtn();
}

var playSeq = 0;
function play(item) {
	playCore(item, ++playSeq);
}

function playCore(item, seq) {
	if (seq === undefined) seq = ++playSeq;
	splashOn = false;
	curPlayItem = item;
	upForcedTop = false;
	upClearStall();
	pTopActive = false;
	seekPending = null;
	seekAccum = 0;
	clearTimeout(seekTimer);
	clearTimeout(seekBadgeTimer);
	var sb = $('pseekbadge'); if (sb) sb.classList.add('hidden');
	screen = ST.PLAY;
	document.body.classList.add('in-player');
	drawerOpen = false;
	tracksDrawerOpen = false;
	autoNextDismissed = false;
	clearInterval(autoNextTimer);
	$('pautonext').classList.add('hidden');
	$('pdrawer').classList.add('hidden');
	$('ptracksdrawer').classList.add('hidden');
	$('detail').className = 'hidden';
	$('searchview').className = 'hidden';
	$('playerview').className = '';
	clearBrowserBtn();
	$('playmsg').className = '';
	$('playmsg').textContent = 'Risoluzione del canale…';
	$('ptitle').textContent = item.sTitle || item.title || '';
	$('psub').textContent = item.sTitle ? item.title : '';

	if (item.isTv) $('pskipintro').classList.remove('hidden');
	else $('pskipintro').classList.add('hidden');

	if (item.isTv && dEps.length > 1) $('pepsbtn').classList.remove('hidden');
	else $('pepsbtn').classList.add('hidden');

	// Reset meta bar
	$('pmeta').innerHTML = '<span class="hbadge ' + (item.isTv ? 'tv' : 'film') + '">' + (item.isTv ? 'SERIE TV' : 'FILM') + '</span>';

	var plotText = item.plot || (dItem && dItem.plot ? dItem.plot : '');
	if (!plotText && dItem) {
		var extra = [];
		if (dItem.genres) extra.push('Genere: ' + dItem.genres);
		if (dItem.cast) extra.push('Cast: ' + dItem.cast);
		if (dItem.director) extra.push('Regia: ' + dItem.director);
		plotText = extra.join(' · ');
	}
	$('pplot').textContent = plotText || 'Nessuna sinossi disponibile.';
	$('pplot').classList.add('hidden');
	$('ptime').textContent = '00:00 / 00:00';
	$('premaining').textContent = '';
	setHint(HINTS.play);

	var v = $('video');
	v.style.display = '';
	upBindWatch();
	v.muted = false;
	v.volume = 1.0;
	v.ontimeupdate = v.onpause = v.onerror = v.onloadedmetadata = v.onresize = null;
	v.src = '';
	try { v.load(); } catch (e) { }
	if (curHls) { try { curHls.destroy(); } catch (e) {} curHls = null; }
	if (curIframe) { try { curIframe.remove(); } catch (e) {} curIframe = null; }
	var pk = progGet(item.url);

	function useIframe(embUrl) {
		clearBrowserBtn();
		if (curHls) { try { curHls.destroy(); } catch (e) {} curHls = null; }
		upForcedTop = false;
		upClearStall();
		v.style.display = 'none';
		$('playmsg').className = 'hidden';
		if (curIframe) curIframe.remove();
		var ifr = document.createElement('iframe');
		ifr.id = 'vix_iframe';
		ifr.style.position = 'absolute';
		ifr.style.top = '0';
		ifr.style.left = '0';
		ifr.style.width = '100%';
		ifr.style.height = '100%';
		ifr.style.border = 'none';
		ifr.setAttribute('allowfullscreen', 'true');
		ifr.setAttribute('webkitallowfullscreen', 'true');
		ifr.setAttribute('allow', 'autoplay; fullscreen');
		ifr.addEventListener('load', function () {
			try {
				var idoc = ifr.contentDocument || (ifr.contentWindow && ifr.contentWindow.document);
				if (idoc && !idoc._backBound) {
					idoc._backBound = true;
					idoc.addEventListener('keydown', function (evt) {
						var ik = evt.keyCode;
						if (ik === 461 || ik === 8 || ik === 27 || ik === 413) {
							evt.preventDefault();
							evt.stopPropagation();
							stopPlay();
						}
					}, true);
				}
			} catch (e) {}
		});
		ifr.src = embUrl;
		curIframe = ifr;
		$('playerview').appendChild(ifr);
	}

	var hlsReady = false, streamReady = false, rSrc = null, rErr = null, rEmb = null;
	ensureHls(function () {
		if (seq !== playSeq) return;
		hlsReady = true;
		if (streamReady) startPlayback(rSrc, rErr, rEmb);
	});
	resolveStream(item, 0, function (src, err, emb) {
		if (seq !== playSeq) return;
		rSrc = src; rErr = err; rEmb = emb;
		streamReady = true;
		if (hlsReady) startPlayback(rSrc, rErr, rEmb);
	});

	function startPlayback(src, err, emb) {
		if (screen !== ST.PLAY || seq !== playSeq) return;
		if (!src) {
			/* 403 Vixcloud: l'iframe mostrerebbe solo un errore → handoff al browser TV */
			if (emb && !/403/.test(String(err || ''))) { useIframe(emb); return; }
			showBrowserHandoff(err);
			return;
		}

		if (window.Hls && Hls.isSupported()) {
			// Optimal HLS tuning for webOS 5.6 to completely eliminate video glitches
			var hls = new Hls({
				enableWorker: true,
				lowLatencyMode: false,
				backBufferLength: 20,
				maxBufferLength: 25,
				maxMaxBufferLength: 45,
				maxBufferSize: 30 * 1024 * 1024,
				nudgeOffset: 0.1,
				nudgeMaxRetry: 5,
				startFragPrefetch: true,
				defaultAudioCodec: 'mp4a.40.2',
				startLevel: -1,
				abrEwmaDefaultEstimate: 8000000,
				abrEwmaDefaultEstimateMediaSource: 8000000,
				abrBandWidthFactor: 0.9,
				abrBandWidthUpFactor: 0.6,
				testBandwidth: false,
				capLevelToPlayerSize: false
			});
			curHls = hls;
			hls.loadSource(src);
			hls.attachMedia(v);

			var netRecov = 0, mediaRecov = 0, tokenRefreshed = false;

			hls.on(Hls.Events.MANIFEST_PARSED, function () {
				$('playmsg').className = 'hidden';
				v.muted = false;
				v.volume = 1.0;
				upForceTop();
				var p = v.play();
				if (p && p.catch) p.catch(function () {});
				updateRealStreamBadges();
				if (hls.audioTracks && hls.audioTracks.length) tracksAudIdx = hls.audioTrack;
				tracksSubIdx = hls.subtitleTrack;
			});

			hls.on(Hls.Events.FRAG_BUFFERED, function () {
				netRecov = 0;
				mediaRecov = 0;
			});

			hls.on(Hls.Events.LEVEL_SWITCHED, function () {
				updateRealStreamBadges();
			});
			hls.on(Hls.Events.AUDIO_TRACK_SWITCHED, function () {
				updateRealStreamBadges();
			});
			hls.on(Hls.Events.SUBTITLE_TRACK_SWITCH, function () {
				updateRealStreamBadges();
			});

			hls.on(Hls.Events.ERROR, function (ev, data) {
				if (!data || !data.fatal) return;
				if (seq !== playSeq || screen !== ST.PLAY) return;
				console.warn('HLS fatal error:', data.type, data.details);
				if (data.type === Hls.ErrorTypes.NETWORK_ERROR) {
					if (netRecov < 3) {
						netRecov++;
						upFlashMsg('Riconnessione stream (' + netRecov + '/3)…');
						setTimeout(function () {
							if (curHls === hls && screen === ST.PLAY) {
								try { hls.startLoad(); } catch (e) {}
							}
						}, 700 * netRecov);
						return;
					}
					// Se il token Vixcloud è scaduto dopo una lunga pausa, risolvi un token fresco una volta
					if (!tokenRefreshed && v.currentTime > 5) {
						tokenRefreshed = true;
						var resumePos = v.currentTime;
						upFlashMsg('Rinnovo sessione stream…');
						resolveStream(item, 0, function (freshSrc) {
							if (curHls !== hls || screen !== ST.PLAY) return;
							if (freshSrc) {
								netRecov = 0;
								try {
									hls.loadSource(freshSrc);
									hls.startLoad(Math.max(0, resumePos - 2));
								} catch (e) { if (emb) useIframe(emb); }
							} else if (emb) {
								useIframe(emb);
							}
						});
						return;
					}
				} else if (data.type === Hls.ErrorTypes.MEDIA_ERROR) {
					if (mediaRecov < 2) {
						mediaRecov++;
						upFlashMsg('Ripristino decoder video…');
						try {
							if (mediaRecov === 2 && hls.swapAudioCodec) hls.swapAudioCodec();
							hls.recoverMediaError();
							return;
						} catch (e) {}
					}
				}
				if (emb) useIframe(emb);
				else {
					$('playmsg').className = '';
					$('playmsg').textContent = 'Errore riproduzione stream. Premi Back e riprova.';
				}
			});
		} else if (v.canPlayType('application/vnd.apple.mpegurl')) {
			$('playmsg').className = 'hidden';
			v.onerror = function () {
				if (emb) useIframe(emb);
				else showBrowserHandoff('il player non riesce a leggere il canale HLS');
			};
			v.src = src;
			v.muted = false;
			v.volume = 1.0;
			v.play();
		} else if (emb) {
			useIframe(emb);
			return;
		} else {
			showBrowserHandoff('formato HLS non supportato dal browser');
			return;
		}

		v.onloadedmetadata = v.onresize = updateRealStreamBadges;

		if (pk && pk.p > 5 && (!pk.d || pk.p < pk.d * PROG_END)) {
			var onm = function () {
				v.removeEventListener('loadedmetadata', onm);
				try { v.currentTime = Math.max(0, pk.p - 10); } catch (e) { }
			};
			v.addEventListener('loadedmetadata', onm);
		}

		var lastSave = 0;
		v.ontimeupdate = function () {
			if (v.duration > 0) {
				$('ptimer').style.width = pct(v.currentTime / v.duration) + '%';
				$('ptime').textContent = mmss(v.currentTime) + ' / ' + mmss(v.duration);
				var rem = v.duration - v.currentTime;
				$('premaining').textContent = '-' + mmss(rem);

				try {
					if (v.buffered && v.buffered.length > 0) {
						var bufEnd = v.buffered.end(v.buffered.length - 1);
						$('pbuffer').style.width = pct(bufEnd / v.duration) + '%';
					}
				} catch (e) {}

				if (item.isTv && v.currentTime < 150) {
					$('pskipintro').classList.remove('hidden');
				} else {
					$('pskipintro').classList.add('hidden');
				}

				if (item.isTv && rem <= 20 && rem > 2 && !autoNextDismissed && $('pautonext').classList.contains('hidden')) {
					triggerAutoNext();
				}
			}
			var now = Date.now();
			if (now - lastSave > 15000 && v.duration > 0) {
				lastSave = now;
				progSave(item, v.currentTime, v.duration);
			}
		};
		v.onpause = function () { progSave(item, v.currentTime, v.duration); playbarShow(); };
	}
	playbarShow();
}

function stopPlay() {
	playSeq++;
	clearInterval(autoNextTimer);
	clearBrowserBtn();
	upForcedTop = false;
	upClearStall();
	if (curHls) {
		try { curHls.destroy(); } catch (e) {}
		curHls = null;
	}
	if (curIframe) {
		try { curIframe.remove(); } catch (e) {}
		curIframe = null;
	}
	var v = $('video');
	v.style.display = '';
	try { v.pause(); } catch (e) { }
	if (curPlayItem && v.duration > 0) progSave(curPlayItem, v.currentTime, v.duration);
	v.ontimeupdate = v.onpause = v.onerror = v.onloadedmetadata = v.onresize = null;
	v.src = '';
	try { v.load(); } catch (e) { }
	$('playerview').className = 'hidden';
	document.body.classList.remove('in-player');
	refreshShelvesProgressOnly();
	if (dItem) {
		screen = ST.DETAIL;
		$('detail').className = '';
		setHint(HINTS.detail);
		try {
			if (!$('dplay')) renderDettaglio();
			else renderDetInter();
		} catch (e) {
			screen = ST.HOME;
			setHint(HINTS.home);
			renderHome();
		}
	} else {
		screen = ST.HOME;
		setHint(HINTS.home);
	}
}

/* ---------------- RICERCA CON TASTIERA TV ---------------- */
function renderKbd() {
	var h = '';
	for (var r = 0; r < KBD_ROWS.length; r++) {
		h += '<div class="kbd-row">';
		for (var c = 0; c < KBD_ROWS[r].length; c++) {
			var k = KBD_ROWS[r][c];
			var isFocused = (sZone === 'kbd' && r === kbdR && c === kbdC);
			if (typeof k === 'object') {
				h += '<div class="kbd-key ' + k.w + (isFocused ? ' focused' : '') + '" data-kr="' + r + '" data-kc="' + c + '" data-act="' + k.id + '">' + esc(k.label) + '</div>';
			} else {
				h += '<div class="kbd-key' + (isFocused ? ' focused' : '') + '" data-kr="' + r + '" data-kc="' + c + '">' + esc(k) + '</div>';
			}
		}
		h += '</div>';
	}
	$('skbd').innerHTML = h;
}
function apriRicerca() {
	screen = ST.SEARCH;
	sGrid = false; sIdx = 0;
	sZone = 'kbd'; kbdR = 1; kbdC = 0;
	$('detail').className = 'hidden';
	$('creditsview').className = 'hidden';
	$('searchview').className = '';
	$('smsg').textContent = 'Digita un titolo con la tastiera o usa il cursore.';
	$('sgrid').innerHTML = '';
	$('sgrid').className = 'hidden';
	$('sinput').value = sQuery;
	setHint(HINTS.search);
	renderKbd();
}
function chiudiRicerca() {
	try { $('sinput').blur(); } catch (e) { }
	$('searchview').className = 'hidden';
	curNav = 'home';
	screen = ST.HOME;
	syncSidebarFocus();
	setHint(HINTS.home);
}
var searchDebounceTimer = null;
function handleKbdKey(act, char) {
	var inp = $('sinput');
	if (act === 'space') {
		inp.value += ' ';
	} else if (act === 'del') {
		inp.value = inp.value.slice(0, -1);
	} else if (act === 'clear') {
		inp.value = '';
	} else if (char) {
		inp.value += char;
	}
	clearTimeout(searchDebounceTimer);
	searchDebounceTimer = setTimeout(function () {
		if (inp.value.trim().length >= 2) faiRicerca();
	}, 450);
}
function faiRicerca() {
	var q = $('sinput').value.replace(/^\s+|\s+$/g, '');
	if (!q) return;
	sQuery = q;
	$('smsg').textContent = 'Cerco «' + q + '»…';
	apiSearch(q, function (items) {
		if (screen !== ST.SEARCH) return;
		sItems = items || [];
		if (!sItems.length) { $('smsg').textContent = 'Nessun risultato per «' + q + '».'; return; }
		$('smsg').textContent = sItems.length + ' risultati · ↓ per scorrere';
		sGrid = true;
		var h = '';
		for (var i = 0; i < sItems.length; i++)
			h += '<div class="card' + (i === sIdx ? ' focused' : '') + '" data-sx="' + i + '">' + cardHtml(sItems[i], true) + '</div>';
		$('sgrid').innerHTML = h;
		$('sgrid').className = '';
	});
}
function syncKbdFocus() {
	var oldK = $('skbd') ? $('skbd').querySelector('.kbd-key.focused') : null;
	if (oldK) oldK.classList.remove('focused');
	if (sZone === 'kbd' && $('skbd')) {
		var newK = $('skbd').querySelector('.kbd-key[data-kr="' + kbdR + '"][data-kc="' + kbdC + '"]');
		if (newK) newK.classList.add('focused');
	}
	var oldC = $('sgrid') ? $('sgrid').querySelector('.card.focused') : null;
	if (oldC) oldC.classList.remove('focused');
	if (sZone === 'grid' && $('sgrid')) {
		var newC = $('sgrid').querySelector('.card[data-sx="' + sIdx + '"]');
		if (newC) {
			newC.classList.add('focused');
			scrIn(newC, true);
		}
		if (sItems[sIdx]) scheduleFocusPrefetch(sItems[sIdx]);
	}
}
function keySearch(k) {
	if (k === 461 || k === 8 || k === 27) {
		if (sZone === 'grid') { sZone = 'kbd'; syncKbdFocus(); return; }
		chiudiRicerca();
		return;
	}
	if (sZone === 'kbd') {
		var row = KBD_ROWS[kbdR];
		if (k === 37) {
			if (kbdC > 0) kbdC--;
			else {
				hz = 'sidebar';
				sidebarExpand(true);
				syncSidebarFocus();
				setHint(HINTS.sidebar);
				return;
			}
		} else if (k === 39) {
			if (kbdC < row.length - 1) kbdC++;
		} else if (k === 38) {
			if (kbdR > 0) {
				kbdR--;
				kbdC = Math.min(kbdC, KBD_ROWS[kbdR].length - 1);
			}
		} else if (k === 40) {
			if (kbdR < KBD_ROWS.length - 1) {
				kbdR++;
				kbdC = Math.min(kbdC, KBD_ROWS[kbdR].length - 1);
			} else if (sGrid && sItems.length > 0) {
				sZone = 'grid';
				sIdx = 0;
				syncKbdFocus();
				return;
			}
		} else if (k === 13) {
			var keyVal = row[kbdC];
			if (typeof keyVal === 'object') handleKbdKey(keyVal.id, null);
			else handleKbdKey(null, keyVal);
			return;
		}
		syncKbdFocus();
		return;
	}
	if (sZone === 'grid') {
		var per = 7, n = sItems.length;
		if (k === 37) sIdx = Math.max(0, sIdx - 1);
		else if (k === 39) sIdx = Math.min(n - 1, sIdx + 1);
		else if (k === 38) {
			if (sIdx < per) {
				sZone = 'kbd';
				syncKbdFocus();
				return;
			}
			sIdx = Math.max(0, sIdx - per);
		} else if (k === 40) {
			sIdx = Math.min(n - 1, sIdx + per);
		} else if (k === 13) {
			var it = sItems[sIdx];
			if (it) apriDettaglio(refItem(it), 'search');
			return;
		}
		syncKbdFocus();
		return;
	}
}

/* ---------------- Gestione Eventi Telecomando / Tastiera ---------------- */
var lastRepeatTs = 0;
var keydownHandler = function (e) {
	var k = e.keyCode;
	if (splashOn) { e.preventDefault(); return; }
	/* Input proxy attivo: i caratteri vanno alla tastiera virtuale webOS, non alla UI */
	if (peEditOn) {
		if (k === 461 || k === 27) { chiudiProxyEdit(false); e.preventDefault(); return; }
		if (k === 13) { chiudiProxyEdit(true); e.preventDefault(); return; }
		var peInp = $('peinput');
		if (k === 8 && !(peInp && peInp.value)) { chiudiProxyEdit(false); e.preventDefault(); return; }
		return;
	}
	if (e.repeat && k >= 37 && k <= 40) {
		var nowTs = Date.now();
		if (nowTs - lastRepeatTs < 45) { e.preventDefault(); return; }
		lastRepeatTs = nowTs;
	}
	if (screen === ST.PLAY) {
		playbarShow(pTopActive ? 9000 : 5000);
		var v = $('video');

		// Handoff browser attivo: OK apre, Back esce, il resto è inerte
		if ($('pbrowser') && $('playmsg') && $('playmsg').className.indexOf('hidden') < 0) {
			if (k === 13) { activateBrowserBtn(); e.preventDefault(); return; }
			if (k === 461 || k === 8 || k === 27 || k === 413) { stopPlay(); e.preventDefault(); return; }
			if (k === 37 || k === 39 || k === 38 || k === 40) { e.preventDefault(); return; }
		}

		// In Audio / Subtitles drawer mode
		if (tracksDrawerOpen) {
			keyTracksDrawer(k);
			e.preventDefault(); return;
		}

		// In episode drawer mode
		if (drawerOpen) {
			if (k === 38 && drawerIdx > 0) { drawerIdx--; renderEpisodeDrawer(); e.preventDefault(); return; }
			if (k === 40 && drawerIdx < dEps.length - 1) { drawerIdx++; renderEpisodeDrawer(); e.preventDefault(); return; }
			if (k === 13) {
				openEpisodeDrawer(false);
				play(dEps[drawerIdx]);
				e.preventDefault(); return;
			}
			if (k === 461 || k === 8 || k === 27 || k === 39 || k === 404) {
				openEpisodeDrawer(false);
				e.preventDefault(); return;
			}
		}

		// Auto next modal
		if (!$('pautonext').classList.contains('hidden')) {
			if (k === 37 || k === 39) {
				autoNextFocus = 1 - autoNextFocus;
				syncAutoNextFocus();
				e.preventDefault(); return;
			}
			if (k === 13) {
				if (autoNextFocus === 1) {
					cancelAutoNext();
					e.preventDefault(); return;
				}
				cancelAutoNext();
				var nextEp = null;
				for (var i = 0; i < dEps.length; i++) {
					if (curPlayItem && curPlayItem.epId === dEps[i].epId) { nextEp = dEps[i + 1]; break; }
				}
				if (nextEp) play(nextEp);
				e.preventDefault(); return;
			}
			if (k === 461 || k === 8 || k === 27) {
				cancelAutoNext();
				e.preventDefault(); return;
			}
		}

		// Yellow remote button (405): Toggle Audio & Subtitles Drawer
		if (k === 405) {
			openTracksDrawer();
			e.preventDefault(); return;
		}
		// Green remote button (404): Toggle Episode Drawer on TV series
		if (k === 404 && curPlayItem && curPlayItem.isTv && dEps && dEps.length > 1) {
			openEpisodeDrawer();
			e.preventDefault(); return;
		}

		// Top controls D-pad navigation mode
		if (pTopActive) {
			var topBtns = pTopButtons();
			if (k === 37) {
				if (pTopFocus > 0) { pTopFocus--; syncPlayerTopFocus(); }
				e.preventDefault(); return;
			}
			if (k === 39) {
				if (pTopFocus < topBtns.length - 1) { pTopFocus++; syncPlayerTopFocus(); }
				e.preventDefault(); return;
			}
			if (k === 13) {
				activatePlayerTopBtn();
				e.preventDefault(); return;
			}
			if (k === 40 || k === 461 || k === 8 || k === 27) {
				pTopActive = false;
				syncPlayerTopFocus();
				togglePlayInfo(false);
				e.preventDefault(); return;
			}
		}

		// OK key (13) toggles pause / play
		if (k === 13) {
			if (v.paused) { try { v.play(); } catch (er) {} }
			else { try { v.pause(); } catch (er) {} }
			e.preventDefault(); return;
		}
		// Back / Stop keys exit player (or hide open plot first)
		if (k === 461 || k === 8 || k === 27 || k === 413) {
			var pplot = $('pplot');
			if (k !== 413 && pplot && !pplot.classList.contains('hidden')) {
				togglePlayInfo(false);
				e.preventDefault(); return;
			}
			stopPlay();
			e.preventDefault(); return;
		}
		// Play / Pause media keys
		if (k === 415 || k === 10252) { try { v.play(); } catch (er) {} }
		else if (k === 19 || k === 10253) { try { v.pause(); } catch (er) {} }
		// D-Pad Up (38) opens top options focus + shows content synopsis
		if (k === 38) {
			pTopActive = true;
			var btnsNow = pTopButtons();
			pTopFocus = btnsNow.length > 1 ? btnsNow.length - 1 : 0;
			syncPlayerTopFocus();
			togglePlayInfo(true);
			e.preventDefault(); return;
		}
		// D-Pad Down (40) hides content info synopsis
		if (k === 40) {
			togglePlayInfo(false);
			e.preventDefault(); return;
		}
		// Coalesced Seeking: Left / Rewind (37, 412), Right / FastForward (39, 417)
		if (k === 37 || k === 412) { playerSeek(-10); }
		else if (k === 39 || k === 417) { playerSeek(30); }
		else if (k === 421) { playerSeek(-60); }
		else if (k === 422) { playerSeek(60); }
		// Blue button or shortcut for skip intro (+85s)
		else if (k === 406 || k === 428) { playerSeek(85); }
		e.preventDefault(); return;
	}
	if (screen === ST.CREDITS) { keyCredits(k); e.preventDefault(); return; }
	if (screen === ST.PROFILES) { keyProfili(k); e.preventDefault(); return; }
	if (screen === ST.DETAIL) { keyDetail(k); e.preventDefault(); return; }
	if (screen === ST.SEARCH) { keySearch(k); e.preventDefault(); return; }
	if (screen === ST.BROWSE || screen === ST.WATCHLIST) { keyBrowse(k); e.preventDefault(); return; }
	keyHome(k); e.preventDefault();
};
document.addEventListener('keydown', keydownHandler);

/* ---------------- Back webOS (non deve mai chiudere l'app) ----------------
   webOS gestisce il tasto Back con l'history API: se non c'e' uno stato da
   consumare chiude l'app. Teniamo sempre uno stato fittizio in cima allo stack,
   cosi' il Back produce un popstate che intercettiamo e rigiriamo alla UI.
   In piu' blocchiamo il default del tasto in capture phase e su keyup. */
function histTrap() { try { history.pushState({ nus: 1 }, ''); } catch (e) { } }
histTrap();
window.addEventListener('popstate', function () {
	histTrap();
	try { keydownHandler({ keyCode: 461, preventDefault: function () { } }); } catch (e) { }
});
document.addEventListener('keydown', function (e) {
	var k = e.keyCode;
	if (peEditOn) return; /* lascia arrivare l'IME/backspace all'input del proxy */
	if (k === 461 || k === 8 || k === 27) e.preventDefault();
}, true);
document.addEventListener('keyup', function (e) {
	var k = e.keyCode;
	if (peEditOn) return;
	if (k === 461 || k === 8 || k === 27) { e.preventDefault(); e.stopPropagation(); }
}, true);

/* ---------------- Gestione Clic Mouse / Puntatore ---------------- */
document.addEventListener('click', function (e) {
	var el = e.target, cl = el.classList;

	// Sidebar Nav Item Clicks
	var navItem = cl.contains('nav-item') ? el : (el.closest ? el.closest('.nav-item') : null);
	if (navItem) {
		var navKey = navItem.getAttribute('data-nav');
		for (var ni = 0; ni < NAV_KEYS.length; ni++) if (NAV_KEYS[ni] === navKey) navIdx = ni;
		sidebarAction();
		return;
	}

	if (screen === ST.CREDITS) {
		if (el.closest && el.closest('#cupdbtn')) { creditsFocus = 0; syncCreditsFocus(); updaterPrimaryAction(); return; }
		if (el.closest && el.closest('#cdombtn')) { creditsFocus = 1; syncCreditsFocus(); manualDomainDiscovery(); return; }
		if (el.closest && el.closest('#crefresh')) { creditsFocus = 2; syncCreditsFocus(); creditsCheck(true); return; }
		if (el.closest && el.closest('#cproxybtn')) { creditsFocus = 3; syncCreditsFocus(); apriProxyEdit(); return; }
		if (el.closest && el.closest('#crootbtn')) { creditsFocus = 4; syncCreditsFocus(); apriRootCheck(); return; }
		if (el.closest && el.closest('#pesave')) { chiudiProxyEdit(true); return; }
		if (el.closest && el.closest('#pecancel')) { chiudiProxyEdit(false); return; }
		if (el.id === 'proxyedit') { chiudiProxyEdit(false); return; }
		if (el.closest && el.closest('#cclose')) { chiudiCredits(); return; }
		return;
	}
	if (screen === ST.PROFILES) {
		var neK = el.closest ? el.closest('.ne-key') : null;
		if (neK && !$('nameedit').classList.contains('hidden')) {
			neR = +neK.getAttribute('data-nr'); neC = +neK.getAttribute('data-nc');
			syncNeFocus(); neKey(NE_ROWS[neR][neC]); return;
		}
		var ptile = el.closest ? el.closest('[data-pf]') : null;
		if (ptile) { profiliClick(+ptile.getAttribute('data-pf')); return; }
		var pact = el.closest ? el.closest('[data-pact]') : null;
		if (pact) { profiliAzione(pact.getAttribute('data-pact')); return; }
		return;
	}

	if (screen === ST.PLAY) {
		if (el.id === 'pclose' || (el.closest && el.closest('#pclose'))) { stopPlay(); return; }
		if (el.id === 'pskipintro' || (el.closest && el.closest('#pskipintro'))) {
			var vSkip = $('video');
			try { vSkip.currentTime = Math.min(vSkip.duration || Infinity, vSkip.currentTime + 85); } catch (er) {}
			return;
		}
		if (el.id === 'pepsbtn' || (el.closest && el.closest('#pepsbtn'))) {
			openEpisodeDrawer();
			return;
		}
		if (el.id === 'ptracksbtn' || (el.closest && el.closest('#ptracksbtn'))) {
			openTracksDrawer();
			return;
		}
		if (el.id === 'ptd-close' || (el.closest && el.closest('#ptd-close'))) {
			openTracksDrawer(false);
			return;
		}
		if (tracksDrawerOpen && (!el.closest || (!el.closest('#ptracksdrawer') && !el.closest('#ptracksbtn')))) {
			openTracksDrawer(false);
			return;
		}

		// Tracks Drawer click
		var ptdItem = cl.contains('ptd-item') ? el : (el.closest ? el.closest('.ptd-item') : null);
		if (ptdItem) {
			var aix = ptdItem.getAttribute('data-aix');
			var six = ptdItem.getAttribute('data-six');
			if (aix != null && curHls) {
				curHls.audioTrack = +aix;
				tracksAudIdx = +aix;
				renderTracksDrawer();
				updateRealStreamBadges();
				return;
			}
			if (six != null && curHls) {
				curHls.subtitleTrack = +six;
				tracksSubIdx = +six;
				renderTracksDrawer();
				updateRealStreamBadges();
				return;
			}
		}

		if (el.id === 'pan-playnow' || (el.closest && el.closest('#pan-playnow'))) {
			cancelAutoNext();
			var nextEp = null;
			for (var i = 0; i < dEps.length; i++) {
				if (curPlayItem && curPlayItem.epId === dEps[i].epId) { nextEp = dEps[i + 1]; break; }
			}
			if (nextEp) play(nextEp);
			return;
		}
		if (el.id === 'pan-cancel' || (el.closest && el.closest('#pan-cancel'))) {
			cancelAutoNext();
			return;
		}
		var dItemEl = cl.contains('pdraw-item') ? el : (el.closest ? el.closest('.pdraw-item') : null);
		if (dItemEl) {
			var dix = +dItemEl.getAttribute('data-dix');
			openEpisodeDrawer(false);
			play(dEps[dix]);
			return;
		}
		playbarShow();
		if (el.id === 'video' || el.id === 'playerview' || cl.contains('pbar') || cl.contains('pbar-rail')) {
			var v2 = $('video');
			if (v2.paused) { try { v2.play(); } catch (er) {} }
			else { try { v2.pause(); } catch (er) {} }
		}
		return;
	}
	if (screen === ST.DETAIL) {
		if (el.id === 'dplay' || (el.closest && el.closest('#dplay'))) { playDetailPrimary(); return; }
		if (el.id === 'dwatchlist' || (el.closest && el.closest('#dwatchlist'))) {
			watchToggle(dItem);
			renderDetInter();
			return;
		}
		if (el.id === 'dtrailer') { window.open('https://www.youtube.com/watch?v=' + dItem.trailer, '_blank'); return; }
		var ch = cl.contains('chip') ? el : (el.parentElement && el.parentElement.classList.contains('chip') ? el.parentElement : null);
		if (ch) { dChip = seasonIndex(+ch.getAttribute('data-season')); dSeason = +ch.getAttribute('data-season'); dFocus = 3; pickSeason(dSeason); return; }
		var ep = cl.contains('ep') ? el : (cl.contains('eimg') || cl.contains('etit') || cl.contains('eplot') ? el.parentElement : null);
		if (ep) { dEp = +ep.getAttribute('data-ep'); dFocus = 4; play(dEps[dEp]); return; }
		chiudiDettaglio(); return;
	}
	if (screen === ST.SEARCH) {
		var kbdKey = cl.contains('kbd-key') ? el : (el.closest ? el.closest('.kbd-key') : null);
		if (kbdKey) {
			var act = kbdKey.getAttribute('data-act');
			var char = kbdKey.textContent;
			handleKbdKey(act, char);
			return;
		}
		if (el.id === 'sgo') { faiRicerca(); return; }
		if (el.id === 'sclose' || cl.contains('vclose') || (el.closest && el.closest('.vclose'))) { chiudiRicerca(); return; }
		var c = cl.contains('card') ? el : (el.parentElement && el.parentElement.classList.contains('card') ? el.parentElement : null);
		if (c) { sIdx = +c.getAttribute('data-sx'); var it = sItems[sIdx]; if (it) apriDettaglio(refItem(it), 'search'); }
		return;
	}
	var hd = el.closest ? el.closest('[data-hd]') : null;
	if (hd && screen === ST.HOME) { heroGo(+hd.getAttribute('data-hd'), true); return; }
	var fch = el.closest ? el.closest('.fchip') : null;
	if (fch && screen === ST.BROWSE) {
		bFrow = +fch.getAttribute('data-fg'); bFcol = +fch.getAttribute('data-fc'); bFzone = 0; fApply(); return;
	}
	if (el.id === 'hplay') { heroFocus = 0; heroAction(); return; }
	if (el.id === 'hinfo') { heroFocus = 1; heroAction(); return; }
	if (el.id === 'hwatchlist' || (el.closest && el.closest('#hwatchlist'))) { heroFocus = 2; heroAction(); return; }
	var card = cl.contains('card') ? el : (!cl.contains('shelf') && el.parentElement && el.parentElement.classList.contains('card') ? el.parentElement : null);
	if (card) {
		if (card.getAttribute('data-bx') != null) { bIdx = +card.getAttribute('data-bx'); keyBrowse(13); return; }
		var mo = card.getAttribute('data-more');
		if (mo != null) { apriBrowse(mo); return; }
		var sh = +card.getAttribute('data-sh'), ix = +card.getAttribute('data-ix');
		var s = shelves[sh];
		if (!s) return;
		hz = 'row'; fRow = sh;
		if (ix >= s.items.length && s.arch) { apriBrowse(s.arch); return; }
		fX = Math.min(ix, s.items.length - 1);
		var it2 = s.items[fX];
		if (s.cont && it2.kind === 'ep') { play(it2); return; }
		apriDettaglio(refItem(it2));
	}
});

var lastWheelTs = 0;
function onWheelScroll(e) {
	var ts = e.timeStamp || Date.now();
	if (ts - lastWheelTs < 16) return; // 'wheel' e 'mousewheel' arrivano insieme
	lastWheelTs = ts;
	if (screen !== ST.HOME && screen !== ST.BROWSE && screen !== ST.SEARCH && screen !== ST.WATCHLIST && screen !== ST.DETAIL) return;
	var d = e.wheelDelta || -e.deltaY;
	var t = e.target, box = null;
	while (t && t !== document.body) {
		if (t.scrollHeight > t.clientHeight + 4 && window.getComputedStyle(t).overflowY !== 'visible') { box = t; break; }
		t = t.parentElement;
	}
	if (box) {
		var step = Math.min(1800, Math.max(600, Math.abs(d || 0) * 5));
		box.scrollTop += d > 0 ? -step : step;
	}
}
document.addEventListener('wheel', onWheelScroll, false);
document.addEventListener('mousewheel', onWheelScroll, false);

/* ---------------- Avvio Applicazione ---------------- */
clockTick(); setInterval(clockTick, 1000);
setHint(HINTS.home);
$('srcinfo').textContent = 'Catalogo online · StreamingCommunity · italiano';

var homeAvviata = false;
var splashDismissed = false;
var bootStartTs = Date.now();

function dismissSplashNow(picked) {
	if (splashDismissed) return;
	splashDismissed = true;
	var sp = $('splash');
	splashOn = false;
	if (sp) sp.classList.add('gone');
	if (!picked) apriProfili(true);
	setTimeout(function () { if (sp) sp.className = 'hidden'; }, 450);
	// Idle preload hls.min.js after Home is visible so first Play has zero script-load wait
	setTimeout(function () { ensureHls(function () {}); }, 1200);
	// Check aggiornamenti silenzioso all'avvio (non bloccante, 4s dopo la Home)
	setTimeout(function () { silentStartupUpdateCheck(); }, 4000);
}

function saveHomeSnapshot() {
	var snap = [], i;
	for (i = 0; i < shelves.length; i++) {
		var s = shelves[i];
		if (!s || s.cont || s.watch || !s.items || !s.items.length) continue;
		snap.push({ title: s.title, arch: s.arch || '', items: s.items.slice(0, 14) });
	}
	if (snap.length) lsSet(LS_HOMECACHE, { ts: Date.now(), rows: snap });
}

function avviaHome(forceNetwork) {
	if (homeAvviata && !forceNetwork) return;
	homeAvviata = true;
	var picked = false;
	try { picked = sessionStorage.getItem('nus.picked') === '1'; } catch (e) { }

	var homeRows = {};
	var snap = !forceNetwork ? lsGet(LS_HOMECACHE, null) : null;
	if (snap && snap.rows && snap.rows.length && (Date.now() - (snap.ts || 0) < 86400000 * 3)) {
		for (var si = 0; si < snap.rows.length; si++) {
			var sr = snap.rows[si];
			if (sr && sr.title && sr.items && sr.items.length) homeRows[sr.title] = sr;
		}
	}

	function rebuildShelves() {
		var tag = ['TRENDING', 'NOVITÀ', 'TOP 10', 'SERIE TV · ULTIMI EPISODI', 'FILM · NUOVI'];
		var next = [];
		var cont = progShelf();
		if (cont.length) next.push({ title: 'CONTINUA A GUARDARE', items: cont, cont: true });
		var ws = watchShelf();
		if (ws) next.push(ws);
		for (var ti = 0; ti < tag.length; ti++) {
			var r = homeRows[tag[ti]];
			if (r && r.items && r.items.length) next.push(r);
		}
		shelves = next;
	}

	rebuildShelves();
	scheduleRender();
	if (shelves.length > 2) {
		var waitLeft = Math.max(0, 520 - (Date.now() - bootStartTs));
		setTimeout(function () { dismissSplashNow(picked); }, waitLeft);
	}

	var pendingReqs = 3;
	function onReqDone() {
		pendingReqs--;
		rebuildShelves();
		if (pendingReqs <= 0) {
			saveHomeSnapshot();
			var waitMin = Math.max(0, 520 - (Date.now() - bootStartTs));
			setTimeout(function () { dismissSplashNow(picked); }, waitMin);
		}
		if (!shelves.length && pendingReqs <= 0) {
			$('shelves').innerHTML = '<div class="derr" style="padding-top:26vh;text-align:center">Impossibile contattare StreamingCommunity.<br><br>Apri <b>Info &amp; Update</b> dal menu a sinistra per cercare il nuovo dominio automaticamente.</div>';
		} else {
			scheduleRender();
		}
	}

	apiHome(function (res) {
		if (res) {
			if (res.trending && res.trending.length) homeRows['TRENDING'] = { title: 'TRENDING', items: res.trending };
			if (res.latest && res.latest.length) homeRows['NOVITÀ'] = { title: 'NOVITÀ', items: res.latest };
			if (res.top10 && res.top10.length) homeRows['TOP 10'] = { title: 'TOP 10', items: res.top10 };
		}
		onReqDone();
	}, !!forceNetwork);
	apiArchive('tv', 1, function (r) {
		if (r && r.items && r.items.length) homeRows['SERIE TV · ULTIMI EPISODI'] = { title: 'SERIE TV · ULTIMI EPISODI', items: r.items.slice(0, 18), arch: 'tv' };
		onReqDone();
	}, null, !!forceNetwork);
	apiArchive('movie', 1, function (r) {
		if (r && r.items && r.items.length) homeRows['FILM · NUOVI'] = { title: 'FILM · NUOVI', items: r.items.slice(0, 18), arch: 'movie' };
		onReqDone();
	}, null, !!forceNetwork);
}

/* Splash di avvio -> profili (prima apertura) o home */
function bootApp() {
	var picked = false;
	try { picked = sessionStorage.getItem('nus.picked') === '1'; } catch (e) { }
	avviaHome();
	setTimeout(function () { dismissSplashNow(picked); }, 1150);
}
bgBoot();
bootApp();

/* Gestione standby / visibilità webOS: salva avanzamento e mette in pausa risorse in background */
document.addEventListener('visibilitychange', function () {
	if (document.hidden) {
		heroStop();
		if (screen === ST.PLAY) {
			var v = $('video');
			if (v) {
				try { if (!v.paused) v.pause(); } catch (e) {}
				if (curPlayItem && v.duration > 0) progSave(curPlayItem, v.currentTime, v.duration);
			}
		}
	} else if (screen === ST.HOME) {
		heroStart();
	}
});

/* ---------------- Info, Diagnostica & Updater Ibrido ---------------- */
var APP_VER = '0.6.9';
var LS_UPD_LAN = 'nusstream.upd.lan';
var LS_UPD_TOKEN = 'nusstream.upd.token';
var UPD_SOURCES_DEFAULT = [
	{ name: 'PC LAN (:8081)', url: 'http://192.168.188.81:8081/apps/nusstream/version.json', fast: true },
	{ name: 'PC LAN (:8081/nusstream)', url: 'http://192.168.188.81:8081/nusstream/version.json', fast: true },
	{ name: 'PC LAN (:8081 root)', url: 'http://192.168.188.81:8081/version.json', fast: true },
	{ name: 'Brume NAS (:8080)', url: 'http://192.168.188.56:8080/nusstream/version.json', fast: true },
	{ name: 'GitHub Repo', url: 'https://raw.githubusercontent.com/mich-de/lg-webos-hardening/master/apps/nusstream/version.json', gh: true },
	{ name: 'GitHub Releases', url: 'https://api.github.com/repos/mich-de/lg-webos-hardening/releases/latest', ghApi: true }
];

var creditsFocus = 0; // 0=cupdbtn, 1=cdombtn, 2=crefresh, 3=cproxybtn, 4=crootbtn, 5=cclose
var updState = {
	checking: false,
	installing: false,
	checkedOnce: false,
	available: null, // { version, ipkUrl, sha256, notes, sourceName, seeds, cdn }
	latestChecked: '',
	lastSource: '',
	error: ''
};

function cmpVer(a, b) {
	var pa = String(a || '0.0.0').replace(/^v/i, '').split('.');
	var pb = String(b || '0.0.0').replace(/^v/i, '').split('.');
	for (var i = 0; i < 3; i++) {
		var na = parseInt(pa[i] || '0', 10) || 0;
		var nb = parseInt(pb[i] || '0', 10) || 0;
		if (na > nb) return 1;
		if (na < nb) return -1;
	}
	return 0;
}

function baseDirUrl(u) {
	return String(u || '').replace(/\/[^/?#]+([?#].*)?$/, '/');
}

function setSidebarUpdateBadge(on) {
	var dot = $('nav-upd-dot'), pill = $('nav-upd-pill');
	if (dot) dot.classList.toggle('hidden', !on);
	if (pill) pill.classList.toggle('hidden', !on);
}

function readGithubToken(cb) {
	var lsTok = lsGet(LS_UPD_TOKEN, '');
	if (typeof lsTok === 'string' && lsTok.length > 10) { cb(lsTok.trim()); return; }
	if (!TV.hasBridge()) { cb(''); return; }
	TV.exec('cat /media/developer/nusstream/github.token 2>/dev/null | head -c 200', 4000, function (r) {
		var tok = (r.ok && r.out) ? r.out.replace(/\s+/g, '') : '';
		cb(tok);
	});
}

function fetchUpdateUrl(srcObj, ghToken, cb) {
	var tSec = srcObj.fast ? 2 : 7;
	var hdr = (ghToken && (srcObj.gh || srcObj.ghApi)) ? ('Authorization: token ' + ghToken) : '';
	if (TV.hasBridge()) {
		TV.httpGet(srcObj.url, '', hdr, tSec, function (res) {
			if (res.ok && res.out && res.out.length > 10) {
				cb({ ok: true, text: res.out });
				return;
			}
			// Fallback XHR se curl non ha risposto
			netGet(srcObj.url, 'application/json', function (xr) {
				cb({ ok: xr.ok, text: xr.text });
			}, tSec * 1000);
		});
		return;
	}
	netGet(srcObj.url, 'application/json', function (xr) {
		cb({ ok: xr.ok, text: xr.text });
	}, tSec * 1000);
}

function parseManifestResponse(srcObj, rawText) {
	if (!rawText) return null;
	var j;
	try { j = JSON.parse(rawText); } catch (e) { return null; }
	if (!j || typeof j !== 'object') return null;

	// Formato GitHub Releases API (/releases/latest)
	if (srcObj.ghApi) {
		if (!j.tag_name || !Array.isArray(j.assets)) return null;
		var verMatch = /(\d+\.\d+\.\d+)/.exec(j.tag_name);
		if (!verMatch) return null;
		var ipkAsset = null;
		for (var i = 0; i < j.assets.length; i++) {
			var as = j.assets[i];
			if (as && as.name && /^org\.nusstream\.app_.*\.ipk$/.test(as.name) && as.browser_download_url) {
				ipkAsset = as;
				break;
			}
		}
		if (!ipkAsset) return null;
		return {
			version: verMatch[1],
			ipkUrl: ipkAsset.browser_download_url,
			sha256: '',
			notes: String(j.body || '').slice(0, 240),
			sourceName: srcObj.name,
			seeds: [],
			cdn: ''
		};
	}

	// Formato version.json standard
	if (!j.version || !/^\d+\.\d+\.\d+$/.test(String(j.version))) return null;
	var ipkName = j.ipk || ('org.nusstream.app_' + j.version + '_all.ipk');
	var ipkUrl = /^https?:\/\//.test(ipkName) ? ipkName : (baseDirUrl(srcObj.url) + ipkName);
	return {
		version: String(j.version),
		ipkUrl: ipkUrl,
		sha256: typeof j.sha256 === 'string' ? j.sha256.toLowerCase().replace(/[^0-9a-f]/g, '') : '',
		notes: typeof j.notes === 'string' ? j.notes : '',
		sourceName: srcObj.name,
		seeds: Array.isArray(j.seeds) ? j.seeds : [],
		cdn: typeof j.cdn === 'string' ? j.cdn : ''
	};
}

function syncSeedsFromManifest(m) {
	if (!m || !m.seeds || !m.seeds.length) return;
	var changed = false;
	for (var i = 0; i < m.seeds.length; i++) {
		var s = String(m.seeds[i] || '').replace(/\/+$/, '');
		if (/^https:\/\/.*streamingcommunity/i.test(s) && eng.extraSeeds.indexOf(s) < 0) {
			eng.extraSeeds.unshift(s);
			changed = true;
		}
	}
	if (eng.extraSeeds.length > 8) eng.extraSeeds.length = 8;
	if (!eng.confirmed && m.seeds[0]) {
		adoptHost(m.seeds[0], m.cdn || '', '');
		changed = false;
	}
	if (changed) engSave();
}

function buildUpdateSources() {
	var list = [], customLan = lsGet(LS_UPD_LAN, '');
	if (typeof customLan === 'string' && /^https?:\/\//.test(customLan)) {
		var u = customLan.replace(/\/+$/, '');
		if (!/\.json$/i.test(u)) u += '/version.json';
		list.push({ name: 'LAN personalizzato', url: u, fast: true });
	}
	for (var i = 0; i < UPD_SOURCES_DEFAULT.length; i++) list.push(UPD_SOURCES_DEFAULT[i]);
	return list;
}

function renderUpdaterCard() {
	var vEl = $('cupdver'), sEl = $('cupdstate'), box = $('cupdbox'), btn = $('cupdbtn');
	var bar = $('cupdbar'), prog = $('cupdprog');
	if (!vEl || !sEl || !btn) return;

	if (updState.installing) {
		btn.textContent = '⏳ Aggiornamento in corso…';
		btn.classList.add('busy');
		btn.classList.add('primary');
		return;
	}
	btn.classList.remove('busy');
	if (bar) bar.classList.add('hidden');
	if (prog) prog.style.width = '0%';

	if (updState.checking) {
		vEl.textContent = 'v' + APP_VER;
		creditsState('cupdstate', 'wait', 'ricerca aggiornamenti…');
		btn.textContent = '⏳ Verifica…';
		btn.classList.remove('primary');
		return;
	}
	if (updState.available) {
		var av = updState.available;
		vEl.textContent = 'v' + APP_VER + ' → v' + av.version;
		creditsState('cupdstate', 'upd', 'nuova versione da ' + av.sourceName);
		btn.textContent = '⬇ Aggiorna a v' + av.version;
		btn.classList.add('primary');
		if (box) {
			box.classList.remove('hidden');
			$('cupdtitle').textContent = 'Aggiornamento NusStream v' + av.version + ' pronto';
			$('cupdsrc').textContent = 'Sorgente: ' + av.sourceName + (av.sha256 ? ' · SHA-256 verificato' : '');
			$('cupdnotes').textContent = av.notes || 'Nuova versione disponibile per il download e installazione automatica sulla TV.';
		}
		return;
	}
	btn.classList.remove('primary');
	btn.textContent = '↻ Controlla aggiornamenti';
	if (box) box.classList.add('hidden');
	if (updState.checkedOnce && updState.latestChecked) {
		vEl.textContent = 'v' + APP_VER + ' (ultima)';
		creditsState('cupdstate', 'ok', 'aggiornato · ' + updState.lastSource);
	} else if (updState.error) {
		vEl.textContent = 'v' + APP_VER;
		creditsState('cupdstate', 'ko', updState.error);
	} else {
		vEl.textContent = 'v' + APP_VER;
		creditsState('cupdstate', 'ok', 'pronto alla verifica');
	}
}

function checkForUpdates(silent, doneCb) {
	if (updState.checking || updState.installing) return;
	updState.checking = true;
	updState.error = '';
	if (screen === ST.CREDITS) renderUpdaterCard();

	readGithubToken(function (ghToken) {
		var sources = buildUpdateSources();
		var bestFound = null, anyManifest = null, idx = 0;

		function step() {
			if (idx >= sources.length) {
				updState.checking = false;
				updState.checkedOnce = true;
				if (bestFound && cmpVer(bestFound.version, APP_VER) > 0) {
					updState.available = bestFound;
					updState.latestChecked = bestFound.version;
					updState.lastSource = bestFound.sourceName;
					setSidebarUpdateBadge(true);
					if (silent && screen !== ST.PLAY) {
						showAppToast('Nuovo aggiornamento NusStream v' + bestFound.version + ' disponibile (' + bestFound.sourceName + ') · Apri Info & Update', false, 6500);
					}
				} else if (anyManifest) {
					updState.available = null;
					updState.latestChecked = anyManifest.version;
					updState.lastSource = anyManifest.sourceName;
					setSidebarUpdateBadge(false);
				} else {
					updState.available = null;
					updState.error = 'nessuna sorgente raggiungibile (LAN/GitHub)';
				}
				if (screen === ST.CREDITS) renderUpdaterCard();
				if (doneCb) doneCb(updState.available);
				return;
			}
			var src = sources[idx++];
			var cacheBustUrl = src.url + (src.url.indexOf('?') >= 0 ? '&' : '?') + '_t=' + Date.now();
			var probeObj = { name: src.name, url: cacheBustUrl, fast: src.fast, gh: src.gh, ghApi: src.ghApi };
			fetchUpdateUrl(probeObj, ghToken, function (r) {
				if (r.ok && r.text) {
					var m = parseManifestResponse(src, r.text);
					if (m) {
						syncSeedsFromManifest(m);
						if (!anyManifest) anyManifest = m;
						if (!bestFound || cmpVer(m.version, bestFound.version) > 0) bestFound = m;
						// Se abbiamo già trovato un update da LAN veloce, non serve interrogare tutte le altre sorgenti
						if (src.fast && cmpVer(m.version, APP_VER) > 0) {
							idx = sources.length;
						}
					}
				}
				step();
			});
		}
		step();
	});
}

function silentStartupUpdateCheck() {
	var doneSession = false;
	try { doneSession = sessionStorage.getItem('nus.updchecked') === '1'; } catch (e) {}
	if (doneSession) return;
	try { sessionStorage.setItem('nus.updchecked', '1'); } catch (e) {}
	checkForUpdates(true);
}

function installAvailableUpdate() {
	var av = updState.available;
	if (!av || updState.installing) return;
	if (!TV.hasBridge()) {
		showAppToast('Installazione diretta disponibile solo su TV webOS con Homebrew Channel.', true, 6000);
		return;
	}
	updState.installing = true;
	var box = $('cupdbox'), bar = $('cupdbar'), prog = $('cupdprog');
	if (box) box.classList.remove('hidden');
	if (bar) bar.classList.remove('hidden');
	if (prog) prog.style.width = '25%';
	$('cupdtitle').textContent = 'Scaricamento NusStream v' + av.version + '…';
	$('cupdnotes').textContent = 'Download pacchetto da ' + av.sourceName + ' in /tmp/nusstream-update.ipk…';
	creditsState('cupdstate', 'wait', 'download IPK…');
	renderUpdaterCard();

	readGithubToken(function (ghToken) {
		var hdr = (ghToken && /github/i.test(av.ipkUrl)) ? ('Authorization: token ' + ghToken) : '';
		var ipkPath = '/tmp/nusstream-update.ipk';
		var dlCmd = 'rm -f ' + ipkPath + '; '
			+ 'if command -v curl >/dev/null 2>&1; then curl -fL -s -m 75 -A ' + TV.q(TV.UA)
			+ (hdr ? ' -H ' + TV.q(hdr) : '') + ' ' + TV.q(av.ipkUrl) + ' -o ' + ipkPath
			+ '; else wget -q -T 75 -U ' + TV.q(TV.UA)
			+ (hdr ? ' --header=' + TV.q(hdr) : '') + ' -O ' + ipkPath + ' ' + TV.q(av.ipkUrl) + '; fi; '
			+ 'if [ ! -s ' + ipkPath + ' ]; then echo ERR_DL; exit 0; fi; '
			+ 'SZ=$(wc -c < ' + ipkPath + ' 2>/dev/null || echo 0); '
			+ 'if [ "$SZ" -lt 10000 ]; then rm -f ' + ipkPath + '; echo ERR_SMALL; exit 0; fi; '
			+ 'MG=$(head -c 7 ' + ipkPath + ' 2>/dev/null || echo ""); '
			+ 'if [ "$MG" != "!<arch>" ]; then rm -f ' + ipkPath + '; echo ERR_MAGIC; exit 0; fi; ';

		if (av.sha256 && av.sha256.length === 64) {
			dlCmd += 'if command -v sha256sum >/dev/null 2>&1; then '
				+ 'SH=$(sha256sum ' + ipkPath + ' | awk \'{print tolower($1)}\'); '
				+ 'if [ "$SH" != ' + TV.q(av.sha256) + ' ]; then rm -f ' + ipkPath + '; echo "ERR_HASH:$SH"; exit 0; fi; '
				+ 'fi; ';
		}
		dlCmd += 'echo "DL_OK:$SZ"';

		TV.exec(dlCmd, 85000, function (res) {
			var out = (res && res.out) ? res.out.trim() : '';
			if (!res.ok || out.indexOf('DL_OK:') < 0) {
				updState.installing = false;
				var why = 'download fallito';
				if (out.indexOf('ERR_HASH') >= 0) why = 'verifica SHA-256 fallita (pacchetto corrotto)';
				else if (out.indexOf('ERR_MAGIC') >= 0 || out.indexOf('ERR_SMALL') >= 0) why = 'file IPK non valido (controlla URL/permessi repo)';
				$('cupdtitle').textContent = 'Aggiornamento interrotto';
				$('cupdnotes').textContent = 'Errore: ' + why + '. L\'app installata non è stata toccata.';
				creditsState('cupdstate', 'ko', why);
				renderUpdaterCard();
				showAppToast('Aggiornamento fallito: ' + why, true);
				return;
			}

			if (prog) prog.style.width = '75%';
			$('cupdtitle').textContent = 'Installazione v' + av.version + ' in corso…';
			$('cupdnotes').textContent = 'Pacchetto verificato. Installazione tramite webOS appInstallService e riavvio automatico tra pochi secondi…';
			creditsState('cupdstate', 'wait', 'installazione e riavvio…');

			// Script autonomo con setsid: sopravvive alla chiusura di NusStream durante la sostituzione dell'IPK e la rilancia
			var safeVer = String(av.version).replace(/[^0-9.]/g, '');
			var applyScript = '#!/bin/sh\n'
				+ 'timeout -t 45 luna-send -f -n 12 luna://com.webos.appInstallService/dev/install '
				+ '\'{"id":"com.ares.defaultName","ipkUrl":"/tmp/nusstream-update.ipk","subscribe":true}\' >/tmp/nusstream-luna.log 2>&1\n'
				+ 'sleep 2\n'
				+ 'rm -f /tmp/nusstream-update.ipk\n'
				+ 'luna-send -n 1 luna://com.webos.applicationManager/launch \'{"id":"org.nusstream.app"}\' >/dev/null 2>&1\n'
				+ 'luna-send -n 1 luna://com.webos.notification/createToast \'{"sourceId":"org.nusstream.app","message":"NusStream aggiornato alla v' + safeVer + '"}\' >/dev/null 2>&1\n';

			var b64Script = window.btoa(applyScript);
			var runCmd = 'printf "%s" ' + TV.q(b64Script) + ' | base64 -d > /tmp/nusstream-apply.sh && chmod +x /tmp/nusstream-apply.sh && '
				+ 'setsid sh /tmp/nusstream-apply.sh >/tmp/nusstream-update.log 2>&1 </dev/null & echo APPLY_STARTED';

			TV.exec(runCmd, 10000, function (r2) {
				if (prog) prog.style.width = '100%';
				if (!r2.ok) {
					updState.installing = false;
					creditsState('cupdstate', 'ko', 'errore avvio installer Luna');
					renderUpdaterCard();
					return;
				}
				showAppToast('Installazione avviata: NusStream si riavvierà automaticamente…', false, 10000);
			});
		});
	});
}

function updaterPrimaryAction() {
	if (updState.installing || updState.checking) return;
	if (updState.available) installAvailableUpdate();
	else checkForUpdates(false);
}

var domainScanBusy = false;
function manualDomainDiscovery() {
	if (domainScanBusy) return;
	domainScanBusy = true;
	var btn = $('cdombtn');
	if (btn) { btn.textContent = '⏳ Scansione TLD…'; btn.classList.add('busy'); }
	creditsState('csitestate', 'wait', 'scansione nuovi domini…');

	var oldHost = eng.host;
	eng.confirmed = false;
	discoverDomain('', function (stepMsg) {
		if (screen === ST.CREDITS) creditsState('csitestate', 'wait', stepMsg);
	}, function (ok, foundHost) {
		domainScanBusy = false;
		if (btn) { btn.textContent = '🌐 Cerca nuovo dominio'; btn.classList.remove('busy'); }
		if (ok && foundHost) {
			var cleanH = foundHost.replace(/^https:\/\//, '');
			if ($('chost')) $('chost').textContent = cleanH;
			creditsState('csitestate', 'ok', 'attivo · ' + cleanH);
			showAppToast('Dominio attivo trovato: ' + cleanH, false, 5000);
			if (foundHost !== oldHost || shelves.length <= 2) {
				cacheClear();
				avviaHome(true);
			}
		} else {
			var ispBlocked = !!(ispLast && ispLast.res && ispLast.res.verdict === 'isp-dns-block');
			creditsState('csitestate', 'ko', ispBlocked ? 'DNS ISP bloccato: serve bypass DoH' : 'nessun dominio raggiungibile');
			showAppToast(ispBlocked
				? 'Il DNS dell\'ISP blocca StreamingCommunity: serve root (Homebrew Channel) per il bypass DoH.'
				: 'Nessun dominio StreamingCommunity trovato sulla rete.', true, 6500);
		}
	});
}

/* ---------------- Preflight self-check ("cosa manca") ---------------- */
var TIME_SRC = 'https://raw.githubusercontent.com/mich-de/lg-webos-hardening/master/apps/nusstream/version.json';
var preflightPath = '', preflightBusy = false, preflightWaiters = [];

function b64enc(s) {
	try { return window.btoa(unescape(encodeURIComponent(String(s)))); } catch (e) { return ''; }
}
function netDate(url, cb) {
	var x = new XMLHttpRequest(), done = false;
	function fin(v) { if (done) return; done = true; cb(v); }
	x.open('GET', url, true);
	x.timeout = 5000;
	x.onload = function () {
		var hs = String(x.getAllResponseHeaders() || '').split(/\r?\n/), i, m, t = 0;
		for (i = 0; i < hs.length; i++) {
			m = /^date:\s*(.+)$/i.exec(hs[i]);
			if (m) { t = Date.parse(m[1]); break; }
		}
		if (!t || isNaN(t)) {
			/* fallback: header Date esposto solo per i safelisted (non sempre presente in getAllResponseHeaders) */
			try { var d1 = x.getResponseHeader('Date'); if (d1) t = Date.parse(d1); } catch (e2) {}
		}
		fin(!t || isNaN(t) ? 0 : t);
	};
	x.onerror = x.ontimeout = function () { fin(0); };
	try { x.send(null); } catch (e) { fin(0); }
}
function preflightSummary(items) {
	var bad = [], i;
	for (i = 0; i < items.length; i++) if (!items[i].ok) bad.push(items[i].id);
	if (!bad.length) return 'preflight: tutto ok';
	return 'preflight: ' + bad.join(' ko, ') + ' ko, resto ok';
}
function preflightReport(items, dev) {
	var d = dev || diag.dev || {};
	var head = [
		'model=' + (d.model || 'n/d'),
		'fw=' + (d.fw || 'n/d'),
		'otaId=' + (d.ota || 'n/d'),
		'board=' + (d.board || 'n/d'),
		''
	];
	var lines = head.concat(['NusStream v' + APP_VER + ' preflight', preflightSummary(items), '']), i, it;
	for (i = 0; i < items.length; i++) {
		it = items[i];
		lines.push((it.ok ? '[ok] ' : '[ko] ') + it.id + ' — ' + it.label + ': ' + (it.detail || '')
			+ (it.ok || !it.fix ? '' : ' — fix: ' + it.fix));
	}
	return lines.join('\n');
}
/* Diagnosi completa: bridge, hbchannel, shell, orologio, internet, DoH, blocco ISP, proxy, catalogo */
function preflightCheck(onProgress, cb) {
	var items = [], ispRes = null, netOk = false;
	function prog(msg) { if (onProgress) { try { onProgress(msg); } catch (e) {} } }
	function add(id, label, ok, detail, fix) {
		items.push({ id: id, label: label, ok: !!ok, detail: detail || '', fix: fix || '' });
	}
	function finish() {
		var all = true, i;
		for (i = 0; i < items.length; i++) if (!items[i].ok) { all = false; break; }
		devInfo(function (d) {
			preflightPath = '';
			if (TV.hasBridge()) {
				var b64 = b64enc(preflightReport(items, d));
				if (b64) {
					TV.exec('printf "%s" ' + TV.q(b64) + ' | base64 -d > /tmp/nusstream-preflight.txt', 8000, function () {});
					preflightPath = '/tmp/nusstream-preflight.txt';
				}
			}
			cb({ ok: all, items: items, summary: preflightSummary(items), report: preflightPath, dev: d });
		});
	}
	function stepHb() {
		var bridge = TV.hasBridge();
		add('bridge', 'Bridge luna', bridge, bridge ? 'disponibile' : 'assente', 'Serve dev mode o Homebrew Channel');
		if (!bridge) {
			add('hbchannel', 'Homebrew Channel', false, 'saltato (nessun bridge)', 'Installa/avvia Homebrew Channel (org.webosbrew.hbchannel)');
			add('shell', 'Shell root (curl/wget)', false, 'saltato (nessun bridge)', 'Nessun curl/wget: TV non rootata (SlopBro)');
			stepTime(); return;
		}
		prog('preflight: hbchannel…');
		TV.exec('echo ok', 4000, function (r) {
			var ok = !!(r && r.ok && String(r.out).indexOf('ok') >= 0);
			var err = (r && r.err) ? String(r.err) : '';
			if (!ok && err) diag.hbcErr = err;
			var det = ok ? 'exec attivo' : ('exec non disponibile' + (err ? ': ' + err : ''));
			if (!ok && /timeout/i.test(err)) det = 'HBC registrato ma non risponde (root non attivo?)';
			add('hbchannel', 'Homebrew Channel', ok, det,
				'Installa/avvia Homebrew Channel (org.webosbrew.hbchannel)');
			stepShell();
		});
	}
	function stepShell() {
		prog('preflight: shell…');
		TV.exec('command -v curl || command -v wget', 5000, function (r) {
			var bin = (r && r.ok) ? String(r.out || '').replace(/^\s+|\s+$/g, '') : '';
			add('shell', 'Shell root (curl/wget)', !!bin, bin ? bin.split('\n')[0] : 'nessun binario', 'Nessun curl/wget: TV non rootata (SlopBro)');
			stepInternet();
		});
	}
	function stepInternet() {
		prog('preflight: internet…');
		netGet(TIME_SRC, '', function (r) {
			netOk = !!(r && r.ok);
			add('internet', 'Internet (GitHub)', netOk, netOk ? 'HTTP ' + r.status : 'irraggiungibile', 'Controlla Wi-Fi/LAN della TV');
			stepTime();
		}, 6000);
	}
	function stepTime() {
		prog('preflight: orologio…');
		netDate(TIME_SRC, function (t) {
			if (!t) {
				/* header Date non esposto dal CORS: se internet va, non dichiariamo KO */
				add('time', 'Orologio TV', netOk,
					netOk ? 'non verificabile (header Date non esposto)' : 'server tempo non raggiungibile',
					'Imposta ora/data automatica (TLS fallisce con orologio sbagliato)');
				stepDoh(); return;
			}
			var drift = Math.abs(Date.now() - t), ok = drift < 86400000;
			add('time', 'Orologio TV', ok, ok ? ('scarto ' + Math.round(drift / 60000) + ' min') : ('scarto ' + Math.round(drift / 3600000) + ' h · data errata'),
				'Imposta ora/data automatica (TLS fallisce con orologio sbagliato)');
			stepDoh();
		});
	}
	function stepDoh() {
		prog('preflight: DoH…');
		dohQuery('example.com', function (r) {
			var ok = !!(r && r.ok && r.status === 0 && r.ips && r.ips.length);
			add('doh', 'DNS-over-HTTPS', ok, ok ? ('via ' + r.via + ' · ' + r.ips[0]) : 'non raggiungibile', 'DoH non raggiungibile: rete/firewall');
			stepIsp();
		});
	}
	function stepIsp() {
		prog('preflight: blocco ISP…');
		ispBlockCheck(null, function (res) {
			ispRes = res;
			var v = res.verdict, det = v, fix = 'Verifica DNS/router o attiva il bypass DoH (root)';
			if (v === 'isp-dns-block') det = 'DNS ISP bloccato (bypass DoH/--resolve pronto)';
			else if (v === 'dns-hijack') det = 'DNS ISP alterato (IP privato/0.0.0.0)';
			else if (v === 'nxdomain') det = 'dominio inesistente';
			else if (v === 'unreachable') {
				det = 'non raggiungibile dalla TV (dominio morto o non raggiungibile — non necessariamente ISP)';
				fix = 'Dominio morto/non raggiungibile: usa "Cerca nuovo dominio"';
			} else if (v === 'unknown') {
				det = res.reason === 'no-shell' ? 'non verificabile senza root/curl (CORS)' : 'non verificabile (DoH non raggiungibile)';
				fix = 'serve root/curl per verificare';
			} else det = 'ok';
			add('isp', 'Blocco ISP', v === 'ok' || v === 'isp-dns-block', det, fix);
			stepProxy();
		});
	}
	function stepProxy() {
		var pb = proxyBase();
		if (!pb) { add('proxy', 'refproxy', true, 'non configurato (usa hbchannel)', ''); stepCatalog(); return; }
		if (pb.charAt(pb.length - 1) !== '/') pb += '/';
		prog('preflight: refproxy…');
		netGet(pb + 'ping', '', function (r) {
			add('proxy', 'refproxy (' + pb.replace(/^https?:\/\//, '').replace(/\/$/, '') + ')', !!(r && r.ok),
				(r && r.ok) ? 'online' : 'offline', 'refproxy non attivo sul host configurato (porta 8897)');
			stepCatalog();
		}, 4000);
	}
	function stepCatalog() {
		prog('preflight: catalogo…');
		var v = ispRes ? ispRes.verdict : '';
		var fix = 'Usa "Cerca nuovo dominio" o verifica la rete';
		if (v === 'isp-dns-block') fix = 'DNS ISP bloccato, bypass DoH attivo';
		else if (v === 'unreachable') fix = 'Dominio morto/non raggiungibile: cerca un nuovo dominio';
		else if (v === 'dns-hijack') fix = 'DNS ISP alterato: serve root per il bypass DoH';
		else if (v === 'nxdomain') fix = 'Dominio non registrato: cerca un nuovo dominio';
		else if (v === 'unknown') fix = 'serve root/curl per verificare';
		probeCatalog(false, function (c) {
			add('catalog', 'Catalogo StreamingCommunity', c.ok,
				c.ok ? ('online · ' + (c.host || '')) : 'offline', fix);
			finish();
		});
	}
	stepHb();
}
var ISP_TXT = {
	'ok': 'OK',
	'dns-hijack': 'DNS ISP alterato (0.0.0.0)',
	'isp-dns-block': 'DNS ISP bloccato → bypass DoH attivo',
	'nxdomain': 'dominio inesistente',
	'unreachable': 'non raggiungibile dalla TV',
	'unknown': 'non verificabile (serve root/curl)'
};
function renderIspCard(res) {
	var vEl = $('cisp'), sEl = $('cispstate');
	if (!vEl || !sEl) return;
	var v = (res && res.verdict) || 'ok', hs = (res && res.hosts) || [];
	var first = hs.length ? hs[0] : null, i;
	for (i = 0; i < hs.length; i++) { if (hs[i].verdict === 'ok') { first = hs[i]; break; } }
	var host = first ? first.host : '';
	var ip = first && first.ips && first.ips.length ? first.ips[0] : '';
	var via = first && first.via ? first.via : '';
	vEl.textContent = host || '—';
	var det = ISP_TXT[v] || v;
	if (via) det += ' · via DoH ' + via;
	if (ip) det += ' · ' + ip;
	var kind = v === 'ok' ? 'ok' : (v === 'isp-dns-block' ? 'upd' : (v === 'unknown' ? 'wait' : 'ko'));
	creditsState('cispstate', kind, det);
}
/* Righe "DoH" e "Bypass": rendono visibile l'uso di Cloudflare DoH */
function renderDohRows() {
	var dEl = $('cdoh'), bEl = $('cbypass');
	if (dEl) dEl.textContent = diag.dohVia ? (diag.dohVia + (diag.dohMs ? ' · ' + diag.dohMs + ' ms' : '') + (diag.dohIp ? ' · ' + diag.dohIp : '')) : (diag.dohErr || '—');
	if (diag.dohVia) creditsState('cdohstate', 'ok', diag.dohErr ? diag.dohErr : 'ok');
	else creditsState('cdohstate', diag.dohErr ? 'ko' : 'wait', diag.dohErr ? 'non raggiungibile' : 'verifica…');
	var catOk = !!(catalogProbe.t && catalogProbe.ok);
	if (bEl) bEl.textContent = diag.bypass || (catOk ? 'non necessario (XHR ok)' : 'n/d');
	if (diag.bypass) creditsState('cbypassstate', 'ok', 'attivo');
	else creditsState('cbypassstate', catOk ? 'ok' : 'wait', catOk ? 'non necessario' : 'n/d');
}
function renderPreflight(res) {
	var box = $('preflight');
	if (!box) return;
	var h = '<div class="pf-title">COSA MANCA</div>', bad = 0, i, it;
	for (i = 0; i < res.items.length; i++) {
		it = res.items[i];
		if (it.ok) continue;
		bad++;
		h += '<div class="pf-row"><b>' + esc(it.label) + '</b>: ' + esc(it.detail || 'ko')
			+ (it.fix ? '<span class="pf-fix">→ ' + esc(it.fix) + '</span>' : '') + '</div>';
	}
	if (!bad) h += '<div class="pf-row pf-ok">✓ tutto pronto</div>';
	else h += '<div class="pf-row pf-rep">' + esc(res.summary) + '</div>';
	if (res.report) h += '<div class="pf-rep">report: ' + esc(res.report) + '</div>';
	box.innerHTML = h;
}
function runPreflight(cb) {
	var box = $('preflight');
	if (box) {
		box.className = '';
		box.innerHTML = '<div class="pf-title">COSA MANCA</div><div class="pf-row">verifica in corso…</div>';
	}
	if (preflightBusy) { if (cb) preflightWaiters.push(cb); return; }
	preflightBusy = true;
	preflightCheck(null, function (res) {
		preflightBusy = false;
		renderPreflight(res);
		try { if (cb) cb(res); } catch (e) {}
		var w = preflightWaiters.slice();
		preflightWaiters = [];
		for (var i = 0; i < w.length; i++) { try { w[i](res); } catch (e) {} }
	});
}

function creditsState(id, kind, text) {
	var el = $(id);
	if (!el) return;
	el.className = 'cstate ' + kind;
	el.textContent = text;
}
/* Identità dispositivo (una sola lettura, cache in diag.dev) */
var devBusy = false, devWaiters = [];
function devInfo(cb) {
	if (diag.dev && diag.dev.done) { cb(diag.dev); return; }
	if (devBusy) { devWaiters.push(cb); return; }
	devBusy = true;
	function fin(d) {
		diag.dev = d;
		devBusy = false;
		try { cb(d); } catch (e) {}
		var w = devWaiters.slice();
		devWaiters = [];
		for (var i = 0; i < w.length; i++) { try { w[i](d); } catch (e) {} }
	}
	if (!TV.hasBridge()) { fin({ done: true, err: 'no-bridge' }); return; }
	TV.luna('luna://com.webos.service.tv.systemproperty/getSystemInfo', {
		keys: ['modelName', 'firmwareVersion', 'otaId', 'sdkVersion', 'boardType'], subscribe: false
	}, 6000, function (r) {
		var d = (r && r.ok && r.data) ? r.data : null;
		if (!d) { fin({ done: true, err: String((r && r.err) || 'errore') }); return; }
		fin({
			done: true,
			model: String(d.modelName || ''), fw: String(d.firmwareVersion || ''),
			ota: String(d.otaId || ''), board: String(d.boardType || ''), sdk: String(d.sdkVersion || '')
		});
	});
}
function renderDevRow(d) {
	var el = $('cdev');
	if (!d || d.err || !TV.hasBridge()) {
		if (el) el.textContent = 'non disponibile (' + ((d && d.err) || 'no-bridge') + ')';
		creditsState('cdevstate', 'wait', 'non disponibile');
		return;
	}
	if (el) {
		el.textContent = (d.model || '?') + ' · fw ' + (d.fw || '?')
			+ (d.ota ? ' · otaId ' + d.ota : '') + (d.board ? ' · ' + d.board : '');
	}
	creditsState('cdevstate', d.ota ? 'upd' : 'wait', d.ota ? ('otaId ' + d.ota) : 'otaId n/d');
	rootModel = d.model || '';
	syncRootRow();
}
/* Etichetta "webOS <sdkVersion> · Chromium <n>" letta a runtime (niente testo fisso) */
function syncVerLabel() {
	var el = $('cver2');
	if (!el) return;
	var m = /Chrome\/(\d+)/.exec(navigator.userAgent || '');
	var cr = m ? ('Chromium ' + m[1]) : '';
	el.textContent = cr || 'webOS';
	devInfo(function (d) {
		if (!el || !d || !d.sdk) return;
		el.textContent = 'webOS ' + d.sdk + (cr ? ' · ' + cr : '');
	});
}
function creditsCheck(forceUpdateCheck) {
	var t0 = Date.now();
	var host = (eng.host || SEEDS[0]).replace(/^https:\/\//, '');
	$('cver').textContent = APP_VER;
	$('chost').textContent = host;
	creditsState('csitestate', 'wait', 'verifica…');

	probeCatalog(true, function (c) {
		renderDohRows();
		if (screen !== ST.CREDITS) return;
		$('chost').textContent = (eng.host || SEEDS[0]).replace(/^https:\/\//, '');
		if (c.ok) creditsState('csitestate', 'ok', 'online · ' + (Date.now() - t0) + ' ms');
		else creditsState('csitestate', 'ko', 'offline (premi Cerca nuovo dominio)');
	});

	syncVerLabel();
	devInfo(function (d) { if (screen === ST.CREDITS) renderDevRow(d); });

	$('cisp').textContent = '—';
	creditsState('cispstate', 'wait', 'verifica DNS…');
	renderDohRows();
	ispBlockCheck(function (msg) {
		if (screen === ST.CREDITS) creditsState('cispstate', 'wait', msg);
	}, function (res) {
		renderIspCard(res);
		renderDohRows();
	});
	runPreflight(function () { renderDohRows(); });

	checkProxyRow();

	function checkProxyRow() {
		var pb = proxyBase();
		syncProxyRow();
		if (!pb) {
			$('cproxy').textContent = TV.hasBridge() ? 'hbchannel · root curl' : 'disattivato';
			creditsState('cproxystate', 'wait', 'non configurato');
			if (!TV.hasBridge()) return;
			TV.exec('command -v curl || command -v wget', 5000, function (r) {
				if (screen !== ST.CREDITS) return;
				if (!(r.ok && r.out.trim())) $('cproxy').textContent = 'hbchannel · curl assente';
			});
			return;
		}
		if (pb.charAt(pb.length - 1) !== '/') pb += '/';
		$('cproxy').textContent = pb.replace(/^https?:\/\//, '');
		creditsState('cproxystate', 'wait', 'verifica…');
		var t1 = Date.now();
		netGet(pb + 'ping', '', function (r) {
			if (screen !== ST.CREDITS) return;
			if (r && r.ok) creditsState('cproxystate', 'ok', 'online · ' + (Date.now() - t1) + ' ms');
			else creditsState('cproxystate', 'ko', 'offline · fallback ' + (TV.hasBridge() ? 'hbchannel' : 'iframe'));
		}, 4000);
	}

	renderUpdaterCard();
	if (forceUpdateCheck || !updState.checkedOnce) checkForUpdates(false);
}
var CREDITS_BTNS = ['cupdbtn', 'cdombtn', 'crefresh', 'cproxybtn', 'crootbtn', 'cclose'];
var peEditOn = false;
var rootModel = '';

/* ---------------- Proxy streaming: indirizzo impostabile dalla TV ---------------- */
function proxyShort(v) {
	if (!v) return 'disattivato';
	return String(v).replace(/^https?:\/\//, '').replace(/\/+$/, '');
}
function syncProxyRow() {
	var el = $('cproxyval');
	if (el) el.textContent = proxyShort(proxyBase());
}
/* '' = disattiva, null = indirizzo non valido, altrimenti stringa con "/" finale */
function proxyNormalizza(v) {
	v = String(v == null ? '' : v).replace(/^\s+|\s+$/g, '').replace(/\/+$/, '');
	if (!v) return '';
	if (!/^https?:\/\/([A-Za-z0-9]([A-Za-z0-9.\-]*[A-Za-z0-9])?)(:\d+)?(\/[A-Za-z0-9._\-\/]*)?$/.test(v)) return null;
	return v + '/';
}
function apriProxyEdit() {
	peEditOn = true;
	$('proxyedit').className = '';
	$('peinput').value = proxyBase();
	setHint(HINTS.proxy);
	/* webOS mostra la tastiera virtuale solo su un input che ha davvero il focus */
	setTimeout(function () { try { $('peinput').focus(); } catch (e) {} }, 120);
}
function chiudiProxyEdit(save) {
	if (!peEditOn) return;
	var inp = $('peinput'), v = inp ? inp.value : '', n = '';
	if (save) {
		n = proxyNormalizza(v);
		if (n === null) {
			/* resta in modifica: il testo digitato non va perso */
			showAppToast('Indirizzo proxy non valido: usa http://host:porta/', true);
			try { inp.focus(); } catch (e) {}
			return;
		}
	}
	peEditOn = false;
	try { if (inp) inp.blur(); } catch (e) {}
	$('proxyedit').className = 'hidden';
	setHint(HINTS.credits);
	syncCreditsFocus();
	if (!save) return;
	lsSet(LS_PROXY, n);
	syncProxyRow();
	showAppToast(n ? ('Proxy streaming: ' + proxyShort(n)) : 'Proxy streaming disattivato', false);
	if (screen === ST.CREDITS) creditsCheck(false);
}
/* ---------------- Root: verifica sul sito ufficiale, nel browser della TV ---------------- */
function syncRootRow() {
	if (!rootModel && diag.dev && diag.dev.model) rootModel = diag.dev.model;
	var el = $('crootval');
	if (el) el.textContent = (rootModel || 'verifica') + ' ↗';
}
/* Nessun verdetto locale: passa solo il modello e lascia giudicare cani.rootmy.tv */
function apriRootCheck() {
	syncRootRow();
	var url = 'https://cani.rootmy.tv/' + (rootModel ? ('?q=' + encodeURIComponent(rootModel)) : '');
	openInTvBrowser(url, function (ok) {
		if (!ok) showAppToast('Browser non disponibile su questa TV', true);
	});
}
function syncCreditsFocus() {
	for (var i = 0; i < CREDITS_BTNS.length; i++) {
		var el = $(CREDITS_BTNS[i]);
		if (el) el.classList.toggle('focused', creditsFocus === i);
	}
}
function apriCredits() {
	screen = ST.CREDITS;
	$('detail').className = 'hidden';
	$('searchview').className = 'hidden';
	$('playerview').className = 'hidden';
	$('creditsview').className = '';
	$('proxyedit').className = 'hidden';
	peEditOn = false;
	document.body.classList.remove('in-player');
	creditsFocus = 0;
	syncCreditsFocus();
	syncProxyRow();
	syncRootRow();
	creditsCheck(false);
	setHint(HINTS.credits);
}
function chiudiCredits() {
	screen = ST.HOME;
	peEditOn = false;
	$('proxyedit').className = 'hidden';
	$('creditsview').className = 'hidden';
	curNav = 'home';
	navIdx = 1;
	syncSidebarFocus();
	hz = 'hero';
	renderHome();
	setHint(HINTS.hero);
}
function keyCredits(k) {
	if (k === 37) {
		if (creditsFocus > 0) { creditsFocus--; syncCreditsFocus(); }
		return;
	}
	if (k === 39) {
		if (creditsFocus < CREDITS_BTNS.length - 1) { creditsFocus++; syncCreditsFocus(); }
		return;
	}
	if (k === 13) {
		if (creditsFocus === 0) updaterPrimaryAction();
		else if (creditsFocus === 1) manualDomainDiscovery();
		else if (creditsFocus === 2) creditsCheck(true);
		else if (creditsFocus === 3) apriProxyEdit();
		else if (creditsFocus === 4) apriRootCheck();
		else chiudiCredits();
		return;
	}
	if (k === 461 || k === 8 || k === 27) { chiudiCredits(); return; }
}

/* ---------------- Profili: schermata ---------------- */
var pfIdx = 0, pfZone = 'tiles', pfAct = 0, pfBoot = false, pfConfirm = false;

function pfActs() {
	var us = usersGet(), out = ['rename'];
	if (us.length > 1) out.push('delete');
	return out;
}
function renderProfili() {
	var us = usersGet(), act = activeId(), h = '', canAdd = us.length < PF_MAX;
	for (var i = 0; i < us.length; i++) {
		var u = us[i];
		h += '<div class="pv-tile' + (pfZone === 'tiles' && pfIdx === i ? ' focused' : '') + '" data-pf="' + i + '">'
			+ '<div class="pv-avatar" style="background:' + u.color + '">' + esc((u.name || '?').charAt(0).toUpperCase()) + '</div>'
			+ '<div class="pv-name">' + esc(u.name) + (u.id === act ? ' &middot; attivo' : '') + '</div></div>';
	}
	if (canAdd) {
		h += '<div class="pv-tile' + (pfZone === 'tiles' && pfIdx === us.length ? ' focused' : '') + '" data-pf="' + us.length + '">'
			+ '<div class="pv-avatar add">+</div><div class="pv-name">Aggiungi profilo</div></div>';
	}
	$('pvlist').innerHTML = h;

	var ah = '';
	if (pfIdx < us.length) {
		var acts = pfActs();
		for (var j = 0; j < acts.length; j++) {
			var lbl = acts[j] === 'rename' ? 'Rinomina' : (pfConfirm ? 'Sicuro? OK' : 'Elimina');
			ah += '<div class="pv-btn' + (acts[j] === 'delete' ? ' danger' : '') + (pfZone === 'actions' && pfAct === j ? ' focused' : '')
				+ '" data-pact="' + acts[j] + '">' + lbl + '</div>';
		}
	}
	$('pvactions').innerHTML = ah;
	$('pvhead').textContent = pfBoot ? 'Chi sta guardando?' : 'Profili';
}
function apriProfili(boot) {
	pfBoot = !!boot;
	pfConfirm = false;
	screen = ST.PROFILES;
	pfZone = 'tiles'; pfAct = 0;
	var us = usersGet(), act = activeId();
	pfIdx = 0;
	for (var i = 0; i < us.length; i++) if (us[i].id === act) pfIdx = i;
	$('detail').className = 'hidden';
	$('searchview').className = 'hidden';
	$('creditsview').className = 'hidden';
	$('nameedit').className = 'hidden';
	$('profilesview').className = '';
	renderProfili();
	setHint(HINTS.profili);
}
function chiudiProfili() {
	$('profilesview').className = 'hidden';
	screen = ST.HOME;
	curNav = 'home'; navIdx = 1;
	syncSidebarFocus();
	hz = 'hero'; heroFocus = 0;
	renderHome();
	setHint(HINTS.hero);
}
function profiliVia() {
	try { sessionStorage.setItem('nus.picked', '1'); } catch (e) { }
	pfBoot = false;
	$('profilesview').className = 'hidden';
	screen = ST.HOME;
	curNav = 'home'; navIdx = 1;
	syncSidebarFocus();
	hz = 'hero'; heroFocus = 0;
	if (!shelves.length) avviaHome();
	else renderHome();
	setHint(HINTS.hero);
}
function profiliEntra(i) {
	var us = usersGet();
	if (i >= us.length) { openNameEditor(-1); return; }
	if (us[i].id === activeId()) { profiliVia(); return; }
	lsSet(LS_ACTIVE, us[i].id);
	try { sessionStorage.setItem('nus.picked', '1'); } catch (e) { }
	fRow = 0; fX = 0;
	refreshShelvesProgressOnly();
	profiliVia();
}
function profiliElimina() {
	var us = usersGet();
	if (us.length <= 1 || pfIdx >= us.length) return;
	if (!pfConfirm) { pfConfirm = true; renderProfili(); return; }
	var u = us[pfIdx], wasActive = (u.id === activeId());
	us.splice(pfIdx, 1);
	usersSet(us);
	lsDel(LS_PROG + '.' + u.id);
	lsDel(LS_WATCH + '.' + u.id);
	pfConfirm = false;
	if (pfIdx >= us.length) pfIdx = us.length - 1;
	if (wasActive) {
		lsSet(LS_ACTIVE, us[0].id);
		fRow = 0; fX = 0;
		refreshShelvesProgressOnly();
	}
	renderProfili();
}
function profiliClick(i) {
	pfConfirm = false;
	pfIdx = i;
	profiliEntra(i);
}
function profiliAzione(a) {
	var acts = pfActs(), i = acts.indexOf(a);
	if (i < 0) return;
	pfAct = i;
	pfConfirm = false;
	if (a === 'rename') openNameEditor(pfIdx);
	else profiliElimina();
}
function keyProfili(k) {
	if (!$('nameedit').classList.contains('hidden')) { keyNe(k); return; }
	var us = usersGet(), canAdd = us.length < PF_MAX;
	var maxIdx = us.length + (canAdd ? 1 : 0) - 1;
	if (pfZone === 'tiles') {
		if (k === 37) { if (pfIdx > 0) { pfIdx--; pfConfirm = false; renderProfili(); } return; }
		if (k === 39) { if (pfIdx < maxIdx) { pfIdx++; pfConfirm = false; renderProfili(); } return; }
		if (k === 40) { if (pfIdx < us.length) { pfZone = 'actions'; pfAct = 0; pfConfirm = false; renderProfili(); } return; }
		if (k === 13) { profiliEntra(pfIdx); return; }
		if (k === 461 || k === 8 || k === 27) { if (pfBoot) profiliVia(); else chiudiProfili(); return; }
		return;
	}
	var acts = pfActs();
	if (k === 37) { if (pfAct > 0) { pfAct--; pfConfirm = false; renderProfili(); } return; }
	if (k === 39) { if (pfAct < acts.length - 1) { pfAct++; pfConfirm = false; renderProfili(); } return; }
	if (k === 38) { pfZone = 'tiles'; pfConfirm = false; renderProfili(); return; }
	if (k === 13) {
		if (acts[pfAct] === 'rename') openNameEditor(pfIdx);
		else profiliElimina();
		return;
	}
	if (k === 461 || k === 8 || k === 27) { pfZone = 'tiles'; pfConfirm = false; renderProfili(); return; }
}

/* ---------------- Editor nome profilo ---------------- */
var NE_ROWS = KBD_ROWS.concat([[{ id: 'save', label: 'SALVA PROFILO', w: 'wide' }]]);
var neTarget = -1, neBuf = '', neR = 1, neC = 0;

function openNameEditor(idx) {
	neTarget = (typeof idx === 'number') ? idx : -1;
	var us = usersGet();
	neBuf = (neTarget >= 0 && us[neTarget]) ? us[neTarget].name : '';
	neR = 1; neC = 0;
	$('nameedit').className = '';
	setHint(HINTS.profilinome);
	renderNe();
}
function closeNe() {
	$('nameedit').className = 'hidden';
	setHint(HINTS.profili);
	renderProfili();
}
function renderNe() {
	$('nevalue').textContent = neBuf || '';
	var h = '';
	for (var r = 0; r < NE_ROWS.length; r++) {
		h += '<div class="ne-row">';
		for (var c = 0; c < NE_ROWS[r].length; c++) {
			var k = NE_ROWS[r][c], f = (r === neR && c === neC);
			if (typeof k === 'object') h += '<div class="ne-key ' + k.w + (f ? ' focused' : '') + '" data-nr="' + r + '" data-nc="' + c + '">' + esc(k.label) + '</div>';
			else h += '<div class="ne-key' + (f ? ' focused' : '') + '" data-nr="' + r + '" data-nc="' + c + '">' + esc(k) + '</div>';
		}
		h += '</div>';
	}
	$('negrid').innerHTML = h;
}
function syncNeFocus() {
	var grid = $('negrid');
	if (!grid) return;
	var oldK = grid.querySelector('.ne-key.focused');
	if (oldK) oldK.classList.remove('focused');
	var newK = grid.querySelector('.ne-key[data-nr="' + neR + '"][data-nc="' + neC + '"]');
	if (newK) newK.classList.add('focused');
}
function neKey(k) {
	if (typeof k === 'object') {
		if (k.id === 'space') { if (neBuf.length < 14) neBuf += ' '; }
		else if (k.id === 'del') neBuf = neBuf.slice(0, -1);
		else if (k.id === 'clear') neBuf = '';
		else if (k.id === 'save') { neSave(); return; }
	} else if (neBuf.length < 14) neBuf += k;
	$('nevalue').textContent = neBuf || '';
}
function neSave() {
	var name = neBuf.replace(/\s+/g, ' ').trim();
	if (!name) return;
	name = name.toLowerCase().replace(/(^|\s)\S/g, function (ch) { return ch.toUpperCase(); }).slice(0, 16);
	var us = usersGet();
	if (neTarget >= 0 && us[neTarget]) {
		us[neTarget].name = name;
		usersSet(us);
	} else {
		var mx = 0;
		for (var i = 0; i < us.length; i++) if (us[i].id > mx) mx = us[i].id;
		us.push({ id: mx + 1, name: name, color: AV_COLORS[us.length % AV_COLORS.length] });
		usersSet(us);
		pfIdx = us.length - 1;
	}
	closeNe();
}
function keyNe(k) {
	if (k === 37) { if (neC > 0) neC--; syncNeFocus(); return; }
	if (k === 39) { if (neC < NE_ROWS[neR].length - 1) neC++; syncNeFocus(); return; }
	if (k === 38) { if (neR > 0) { neR--; neC = Math.min(neC, NE_ROWS[neR].length - 1); syncNeFocus(); } return; }
	if (k === 40) { if (neR < NE_ROWS.length - 1) { neR++; neC = Math.min(neC, NE_ROWS[neR].length - 1); syncNeFocus(); } return; }
	if (k === 13) { neKey(NE_ROWS[neR][neC]); return; }
	if (k === 461 || k === 8 || k === 27) { closeNe(); return; }
}

window.__nus = {
	version: APP_VER,
	getShelves: function () { return shelves; },
	getHeroItem: function () { return heroItem; },
	getScreen: function () { return screen; },
	getHls: function () { return curHls; },
	getHost: function () { return eng; },
	getUpdaterState: function () { return updState; },
	checkForUpdates: checkForUpdates,
	discoverDomain: manualDomainDiscovery,
	play: play,
	apriDettaglio: apriDettaglio,
	resolveStream: resolveStream,
	openTracksDrawer: openTracksDrawer,
	toggleTracksDrawer: openTracksDrawer,
	updateRealStreamBadges: updateRealStreamBadges
};
})();
