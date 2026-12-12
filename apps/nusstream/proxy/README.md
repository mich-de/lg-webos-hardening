# NusStream reference proxy (fixed-IP host)

`refproxy.py` is a small HTTP proxy that runs on a machine with a **stable public
IP** (PC, NAS, Raspberry Pi, OpenWrt router) and makes Vixcloud playback work
inside the NusStream player. It is the only way to play the built-in player on a
non-rooted TV, because the tokens Vixcloud issues are bound to one IP address.

## Why a fixed-IP proxy is required

Vixcloud protects the embed and every downstream URL by IP. Measured behaviour:

| Request | Result |
|---|---|
| `GET https://vixcloud.cc/embed/<id>?token=…&expires=…` **without** `Referer` | `403` |
| Same request **with** a catalog `Referer` | `200` (HTML with `window.masterPlaylist`) |
| `GET …/playlist/<id>?token=…` with a token obtained **from the same IP** | `200` (master m3u8) |
| `GET …/playlist/<id>?token=…` with a token obtained **from another IP** | `403` |
| `GET …/type=video&rendition=720p&token=…` from another IP | `403` |
| Segment `.ts` with a token obtained from another IP | `403` |

A webOS app runs from `file://`: it sends no `Referer`, and `Referer` is a
forbidden header that no script may set. Even if the embed were fetched
somewhere else, every playlist request and every segment would carry a token
issued to *that* IP and fail with `403` when fetched from the TV.

A Cloudflare Worker cannot fix this either: egress IPs vary between invocations,
so the embed may succeed while the first segment is already rejected, and the
CDN host `sc-u14-01.vix-content.net` answers `nginx 403` to datacenter ranges.
The proxy therefore has to live on a host with a fixed, residential-looking
address — which is exactly what a device on your own LAN provides.

## How it works

```
vixcloud.cc/embed/<id>  →  master m3u8  →  variant m3u8 (720p/…)  →  .ts segments + AES-128 key
        (Referer)             (rewritten)        (rewritten)                (passthrough)
```

The proxy adds the `Referer` to the embed request, then **rewrites every
manifest** (master and variants): plain URL lines and `URI="…"` attributes in
`#EXT-X-MEDIA`, `#EXT-X-KEY`, `#EXT-X-MAP` and `#EXT-X-I-FRAME-STREAM-INF` are
replaced with absolute proxy links, relative paths resolved against the
requested URL. The player only ever talks to the proxy, so embed, playlists,
keys and segments all leave from the same IP.

Endpoint: `GET /?u=<absolute url, percent-encoded>&r=<referer, percent-encoded>`.
`Range` headers are forwarded upstream and `206` / `Content-Range` are passed
back, `Access-Control-Allow-Origin: *` is always set, everything else is a
binary passthrough. Allowed hosts: `vixcloud.cc`, `vixcloud.co`,
`*.vix-content.net` — anything else gets `403`.

## Deploy

### Raspberry Pi (recommended)

```bash
sudo mkdir -p /opt/refproxy
sudo cp refproxy.py /opt/refproxy/
sudo chmod +x /opt/refproxy/refproxy.py
```

`/etc/systemd/system/refproxy.service`:

```ini
[Unit]
Description=NusStream fixed-IP reference proxy
After=network-online.target
Wants=network-online.target

[Service]
ExecStart=/usr/bin/python3 /opt/refproxy/refproxy.py --port 8899
Restart=always
RestartSec=3
DynamicUser=yes
NoNewPrivileges=yes
ProtectHome=yes
PrivateTmp=yes

[Install]
WantedBy=multi-user.target
```

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now refproxy
journalctl -u refproxy -f      # one line per request
```

### NAS

Docker (any image with Python 3, host networking not needed because the port is
published):

```bash
docker run -d --name refproxy --restart unless-stopped \
  -p 8899:8899 -v /path/to/proxy:/app \
  python:3-alpine python3 /app/refproxy.py --port 8899
```

Or directly, if the NAS ships Python 3 and a way to keep the process alive
(Synology "Task Scheduler → triggered task", QNAP autorun.sh, etc.):

```bash
python3 /path/to/refproxy.py --port 8899
```

### OpenWrt router

Only worth it if `python3` is installable and there is spare flash/USB storage;
the footprint is small (stdlib only, no packages beyond `python3-light`), but
routers often have very little free space. Check before starting:

```bash
opkg update && opkg install python3-light
python3 /mnt/usb/refproxy.py --port 8899
```

To survive reboots add the same command to `/etc/rc.local` (before `exit 0`).
If `python3` or the space is missing, use the Raspberry Pi or the NAS instead.

## Configure the app

In NusStream settings set the proxy address, for example:

```
http://192.168.1.50:8899/
```

Stored as `nusstream.proxy` in localStorage. The app's local default is
`http://127.0.0.1:8897/` (PC only — on the TV `127.0.0.1` is the TV itself), so
either run the proxy with `--port 8897` or enter the real LAN address. Without a
proxy the app falls back to opening the title in the TV browser.

## Test

```bash
curl -i "http://192.168.1.50:8899/?u=$(python3 -c 'import urllib.parse;print(urllib.parse.quote("https://vixcloud.cc/embed/abc123?token=TOKEN&expires=EXP",safe=""))')&r=https%3A%2F%2Fstreamingcommunityz.place%2F"
```

Expected: `HTTP/1.1 200`, `Access-Control-Allow-Origin: *`, and a body
containing `window.masterPlaylist` with `token` and `expires`. Then take the
`url` from that object and request it through the proxy again: the answer must
be an m3u8 in which every URL already points at `http://192.168.1.50:8899/?u=…`.
A `502` means the upstream answered with an error (expired token, or token
issued to a different IP); a `403` from the proxy itself means the target host
is not on the whitelist.

## Legacy: `worker.js`

The Cloudflare Worker in this folder is **superseded**. It only fetched the
embed with a `Referer`, which was enough to read `window.masterPlaylist` but not
enough to play anything: the IP-bound tokens make every later request fail
(`403` at the first segment from the TV, `nginx 403` from datacenter ranges).
It is kept for reference and should not be used for video playback. Use
`refproxy.py` instead.
