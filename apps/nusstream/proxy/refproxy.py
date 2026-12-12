#!/usr/bin/env python3
"""refproxy.py - proxy a IP fisso per manifest e segmenti Vixcloud.

Perche' serve un IP fisso: i token emessi da vixcloud.cc/embed/<id> sono legati
all'indirizzo IP che ha scaricato l'embed. Playlist, variant e segmenti
richiedono lo *stesso* IP: un token usato da un altro indirizzo riceve 403.
Un Cloudflare Worker non va bene perche' esce da IP variabili (e il CDN
sc-u14-01.vix-content.net risponde "nginx 403" alle richieste da datacenter).
La TV webOS gira da file://, non puo' inviare Referer (header vietato) e non ha
un IP uscente stabile verso i CDN. Questo processo gira su una macchina della
LAN con IP fisso: scarica l'embed col Referer giusto, riscrive i manifest per
far chiedere tutto al proxy, e cosi' embed + playlist + segmenti escono tutti
dallo stesso IP.

Solo libreria standard. Uso:
    python3 refproxy.py [--bind 0.0.0.0] [--port 8899] [--ua "..."]

Endpoint unico:
    GET /?u=<url assoluto percent-encoded>&r=<referer percent-encoded>
"""

import argparse
import re
import sys
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.error import HTTPError, URLError
from urllib.parse import parse_qs, quote, urljoin, urlparse
from urllib.request import Request, urlopen

DEFAULT_UA = (
    'Mozilla/5.0 (Web0S; Linux/SmartTV) AppleWebKit/537.36 '
    '(KHTML, like Gecko) Chrome/87.0.4280.88 Safari/537.36'
)
ALLOWED_HOSTS = ('vixcloud.cc', 'vixcloud.co')
ALLOWED_SUFFIX = '.vix-content.net'
TIMEOUT = 20  # secondi, upstream
UA = DEFAULT_UA

# Attributi URI="..." da riscrivere nei tag di manifest.
URI_TAGS = ('#EXT-X-MEDIA:', '#EXT-X-KEY:', '#EXT-X-MAP:', '#EXT-X-I-FRAME-STREAM-INF:')
URI_RE = re.compile(r'URI="([^"]*)"')


def host_allowed(host):
    h = (host or '').lower().rstrip('.')
    if not h:
        return False
    if h in ALLOWED_HOSTS:
        return True
    return h.endswith(ALLOWED_SUFFIX) and len(h) > len(ALLOWED_SUFFIX)


def rewrite_manifest(body, target, to_proxy):
    """Riscrive un m3u8: URL nudi e attributi URI="..." passano dal proxy."""
    text = body.decode('utf-8', 'replace')
    out = []
    for line in text.splitlines():
        s = line.strip()
        if not s:
            out.append('')
            continue
        if s.startswith('#'):
            if s.upper().startswith(URI_TAGS):
                s = URI_RE.sub(
                    lambda m: 'URI="%s"' % to_proxy(urljoin(target, m.group(1))), s
                )
            out.append(s)
        else:
            out.append(to_proxy(urljoin(target, s)))
    return ('\n'.join(out) + '\n').encode('utf-8')


class Handler(BaseHTTPRequestHandler):
    server_version = 'refproxy/1.0'
    protocol_version = 'HTTP/1.1'

    def log_message(self, fmt, *args):
        pass  # log compatto in do_GET / do_OPTIONS

    # --- helper -----------------------------------------------------------
    def _access(self, start, status, size, path):
        ms = int((time.monotonic() - start) * 1000)
        sys.stdout.write(
            '%s - %s - %s - %s - %sms\n'
            % (self.client_address[0], path, status, size, ms)
        )
        sys.stdout.flush()

    def _send_plain(self, status, msg):
        body = (msg + '\n').encode('utf-8')
        self.send_response(status)
        self.send_header('Content-Type', 'text/plain; charset=utf-8')
        self.send_header('Content-Length', str(len(body)))
        self.send_header('Access-Control-Allow-Origin', '*')
        self.end_headers()
        try:
            self.wfile.write(body)
        except (BrokenPipeError, ConnectionResetError):
            pass
        return status, 0

    def _proxy_base(self):
        host = self.headers.get('Host') or ('%s:%s' % self.server.server_address[:2])
        path = self.path.split('?', 1)[0] or '/'
        return 'http://%s%s' % (host, path)

    def _serve(self):
        parsed = urlparse(self.path)
        query = parse_qs(parsed.query, keep_blank_values=True)
        target = (query.get('u') or [''])[0].strip()
        referer = (query.get('r') or [''])[0].strip()

        if not target:
            return self._send_plain(400, 'missing ?u=<absolute url>') + (parsed.path,)

        tp = urlparse(target)
        if tp.scheme not in ('http', 'https') or not host_allowed(tp.hostname):
            status, size = self._send_plain(
                403, 'host not allowed: %s' % (tp.hostname or target)
            )
            return status, size, target

        rng = self.headers.get('Range')
        headers = {
            'Referer': referer,
            'User-Agent': UA,
            'Accept': '*/*',
            'Accept-Language': 'it-IT,it;q=0.9,en;q=0.8',
        }
        if rng:
            headers['Range'] = rng
        else:
            headers['Accept-Encoding'] = 'identity'

        try:
            resp = urlopen(Request(target, headers=headers), timeout=TIMEOUT)
        except HTTPError as exc:
            return self._send_plain(502, 'upstream %s %s' % (exc.code, target)) + (target,)
        except (URLError, OSError) as exc:
            reason = getattr(exc, 'reason', exc)
            return self._send_plain(502, 'upstream error: %s' % reason) + (target,)

        with resp:
            body = resp.read()
            ctype = resp.headers.get('Content-Type') or ''
            status = getattr(resp, 'status', 200) or 200

        base = self._proxy_base()
        ref_q = quote(referer, safe='')

        def to_proxy(absurl):
            return '%s?u=%s&r=%s' % (base, quote(absurl, safe=''), ref_q)

        if 'mpegurl' in ctype.lower() or body.startswith(b'#EXTM3U'):
            body = rewrite_manifest(body, target, to_proxy)
            self.send_response(200)
            self.send_header('Content-Type', 'application/vnd.apple.mpegurl')
            self.send_header('Content-Length', str(len(body)))
            self.send_header('Access-Control-Allow-Origin', '*')
            self.send_header('Cache-Control', 'no-store')
            self.end_headers()
            try:
                self.wfile.write(body)
            except (BrokenPipeError, ConnectionResetError):
                pass
            return 200, len(body), target

        # Passthrough binario (segmenti .ts, chiavi AES-128).
        self.send_response(status if status in (200, 206) else status)
        if ctype:
            self.send_header('Content-Type', ctype)
        self.send_header('Content-Length', str(len(body)))
        self.send_header('Access-Control-Allow-Origin', '*')
        self.send_header('Accept-Ranges', 'bytes')
        crange = resp.headers.get('Content-Range')
        if crange:
            self.send_header('Content-Range', crange)
        self.end_headers()
        try:
            self.wfile.write(body)
        except (BrokenPipeError, ConnectionResetError):
            pass
        return status, len(body), target

    # --- verbi ------------------------------------------------------------
    def do_GET(self):
        start = time.monotonic()
        shown = self.path.split('?', 1)[0]
        status, size = 500, 0
        try:
            status, size, shown = self._serve()
        except (BrokenPipeError, ConnectionResetError):
            status = 499
        except Exception as exc:  # noqa: BLE001 - ultimo anello, non far cadere il server
            try:
                status, size = self._send_plain(502, 'proxy error: %s' % exc)
            except Exception:  # noqa: BLE001
                pass
        finally:
            self._access(start, status, size, shown)

    def do_HEAD(self):
        start = time.monotonic()
        self.send_response(200)
        self.send_header('Content-Length', '0')
        self.send_header('Access-Control-Allow-Origin', '*')
        self.end_headers()
        self._access(start, 200, 0, self.path.split('?', 1)[0])

    def do_OPTIONS(self):
        start = time.monotonic()
        self.send_response(204)
        self.send_header('Access-Control-Allow-Origin', '*')
        self.send_header('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS')
        self.send_header('Access-Control-Allow-Headers', '*')
        self.send_header('Access-Control-Max-Age', '86400')
        self.send_header('Content-Length', '0')
        self.end_headers()
        self._access(start, 204, 0, self.path.split('?', 1)[0])


def main(argv=None):
    global UA
    ap = argparse.ArgumentParser(
        description='Proxy a IP fisso per i manifest Vixcloud (solo stdlib).'
    )
    ap.add_argument('--bind', default='0.0.0.0', help='indirizzo di ascolto (default 0.0.0.0)')
    ap.add_argument('--port', type=int, default=8899, help='porta di ascolto (default 8899)')
    ap.add_argument('--ua', default=DEFAULT_UA, help='User-Agent upstream')
    args = ap.parse_args(argv)
    UA = args.ua

    httpd = ThreadingHTTPServer((args.bind, args.port), Handler)
    httpd.daemon_threads = True
    sys.stdout.write(
        'refproxy: http://%s:%s/?u=<url>&r=<referer>  (host ammessi: %s, *%s)\n'
        % (args.bind, args.port, ', '.join(ALLOWED_HOSTS), ALLOWED_SUFFIX)
    )
    sys.stdout.flush()
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        httpd.server_close()


if __name__ == '__main__':
    main()
