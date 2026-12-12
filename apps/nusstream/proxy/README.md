# NusStream embed proxy (Cloudflare Worker)

Vixcloud answers `403` to `https://vixcloud.cc/embed/<id>?token=...` unless the
request carries a `Referer` from the catalog site. A webOS app runs from
`file://`, so it sends no Referer, and `Referer` is a forbidden header that no
script may set.

This worker performs that **single** request server side. Everything else is
fetched by the TV directly:

| Resource | Referer needed | CORS |
|---|---|---|
| `/embed/<id>?token=...` (7 KB HTML) | yes — goes through the worker | `*` added by worker |
| `/playlist/<id>?token=...&ub=1` (master) | no | `*` |
| `/playlist/<id>?type=video&rendition=720p` | no | `*` |
| `/storage/enc.key` (AES-128) | no | `*` |
| `*.vix-content.net/...ts` segments | no | `*` |

Traffic through the worker is one 7 KB request per playback.

## Deploy (5 minutes, browser only)

1. Sign in at <https://dash.cloudflare.com> (free plan, no card).
2. **Workers & Pages → Create → Worker**, name it e.g. `nusstream-proxy`, Deploy.
3. **Edit code**, delete the sample, paste `worker.js`, **Deploy**.
4. Copy the URL shown, e.g. `https://nusstream-proxy.<account>.workers.dev`.

## Test

```bash
curl "https://nusstream-proxy.<account>.workers.dev/?k=nsk_7f3c2a9e14b8&r=https%3A%2F%2Fstreamingcommunityz.place%2F&u=<encoded embed url>"
```

A working response contains `window.masterPlaylist` with `token` and `expires`.

## Notes

- `k` is a fixed string shared with the app build. It is not a real secret (it
  ships inside the ipk), only a guard against casual use of the endpoint.
- `allowed()` limits targets to Vixcloud and its CDN, so this cannot be abused
  as a general purpose open proxy.
- Free tier: 100 000 requests/day, far above one request per playback.
