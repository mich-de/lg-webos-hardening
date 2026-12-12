# NusStream — memoria progetto (fatti stabili)

## Cos'è
App webOS LG (TV, webOS 5.6.2) che fa da client per StreamingCommunity, UI stile Netflix.
- Source: `app/{appinfo.json,index.html,main.css,main.js,oscar.js,hls.min.js,images/}` — vanilla JS ES5 (target reale Chromium 68 su webOS 5.6).
- id app: `org.nusstream.app`, versione in `app/appinfo.json` (`0.6.5`, release GitHub `v0.6.5` = latest), manifesto updater in `version.json`.
- Zero framework/bundler: `main.js` è sorgente non minificata (minificata da `ares-package` con terser nell'ipk).

## Dominio StreamingCommunity & Updater Ibrido
- Il sito cambia dominio ogni poche settimane. Stato attuale seed primario: `https://streamingcommunityz.place` (da 0.6.4; `*.dad` è morto).
- Embed player Vixcloud: su TV webOS `embedGet()` usa direttamente `PalmServiceBridge` → `luna://org.webosbrew.hbchannel.service/exec` (`curl -sL -e <Referer>`), quindi funziona **senza alcun demone esterno**; su PC/fallback usa `tv/refproxy/refproxy.py` (`127.0.0.1:8897`) o iframe.
- `siteGet` ha discovery single-flight anti-parked su 30 TLD in batch da 3 + fallback `curl` root (segue redirect cross-domain senza blocchi CORS) + pulsante manuale **🌐 Cerca nuovo dominio** in *Info & Update*.
- **Updater ibrido in-app**: check silenzioso 4s dopo la Home + sezione *Info & Update* (controlla PC LAN `:8081`, Brume NAS `192.168.188.56:8080/nusstream/version.json`, GitHub Raw `apps/nusstream/version.json` e GitHub Releases; per repo GitHub privato supporta token opzionale in `/media/developer/nusstream/github.token`). Download IPK in `/tmp/nusstream-update.ipk`, verifica magic `!<arch>` + `sha256sum`, installazione detached `setsid` via `com.webos.appInstallService/dev/install` e rilancio automatico.
- Automazione CI: `.github/workflows/nusstream-update.yml` (cron 04:00 UTC + dispatch manuale) + `apps/nusstream/tools/update_domains.mjs` (aggiorna `SEEDS`, `CDN0`, `APP_VER`, `index.html`, `appinfo.json`).

## Accesso TV
- IP: `192.168.188.74` (era `.80`). PC dev: `192.168.188.83` (era `.81`).
- **telnet porta 23 = root shell senza auth** → canale principale comandi. Helper: `D:\tv\tvrun.py` (telnetlib, py3.12), `D:\tv\nusstream\sh.py <cmd>` wrapper comodo.
- ssh porta 22 c'è ma la "chiave" `D:\tv\192.168.188.80.key` è in realtà una password hex, non una key (ssh rifiuta).
- **Developer Mode NON usata**: install tramite Luna `com.webos.appInstallService/dev/install` con `ipkUrl` locale.
- TV ha python 2.7 (`/usr/bin/python`). Iniezione tasti `/dev/uinput` (`D:\tv\nutv\tools\key.py`) **non ha funzionato** in questa sessione.
- **CDP**: WebAppMgr gira con `--remote-debugging-port=9998` → `http://192.168.188.74:9998/json/list`. Chromium 79: Playwright `connectOverCDP` fallisce (`Browser.setDownloadBehavior` assente) → usare CDP raw via WebSocket nativo Node (`cdp2.js`).

## Deploy pipeline (verificata end-to-end)
`D:\tv\nusstream\build.ps1`:
1. `ares-package app -o .` → `org.nusstream.app_<ver>_all.ipk`
2. server HTTP statico PC root `D:\tv` porta **8081** (auto-start se assente) — usato sia da `test/shot.js` sia dal deploy TV
3. `deploy.py <ipk>`: telnet → TV wget ipk da `http://<PC_IP>:8081/nusstream/<ipk>` → luna install → md5 verifica → launch.
   `TV_IP` e `PC_IP` letti da env, default `192.168.188.74` / `192.168.188.81` (PC reale oggi `.83`: esportare `PC_IP`).

### Quirks importanti
- **`ares-package` minifica il JS di default** (terser `-c -m`): nel'ipk `main.js` è una riga (~24.5k vs 39k sorgente). Non è corruzione! md5 atteso sul TV per main.js = md5(terser -c -m di app/main.js). CSS/HTML non toccati.
- App installata in `/media/developer/apps/usr/palm/applications/org.nusstream.app/` (NON /usr/palm/applications).
- `luna-send -n 8` si ferma prima della risposta finale → **non** usare `returnValue` dell'stream come esito: verifica con md5 dei file installati (come fa `deploy.py`).
- Comandi lunghi via telnet: passarli DA PYTHON (file .py), mai interpolati da PowerShell (i `\"` si rompono).
- `com.webos.applicationManager/closeApps` **non esiste** su questa webOS ("Unknown method").

## Screenshot/verifica su TV
- `pull_cap.py` / `verify_tv.py`: capture Luna `com.webos.service.capture/executeOneShot` → `/tmp/cap.png` (960x540, graphicPlane) → base64 via telnet con marker `__B64BEGIN__/__B64END__` → md5 check → salva PNG. Filtro righe: solo `fullmatch [A-Za-z0-9+/]+={0,2}` (scarta echo terminale).
- `cdp2.js`: marker codice nuovo = `#srcinfo` = "Catalogo online · StreamingCommunity · italiano"; fa anche `Page.reload` + `Page.captureScreenshot` (più comodo, cattura DOM reale).

## Convenzioni
- Risposte IT, brevi. Piano prima, subagent per parti indipendenti.
- `requiredACG: []` presente in appinfo.json (silenzia warning ares).
- Screenshot in `test/shots/` (`tv-*.png` = su TV, numerici = mock locali).

## 0.6.1 → 0.6.3 (12/12/2026)
- **DoH**: risoluzione DNS via `cloudflare-dns.com` / `dns.google`, header `Accept: application/dns-json`; usata per risolvere i seed dominio.
- **Bypass ISP**: `curl --doh-url` + `--resolve host:443:<ip>`.
- **`ispBlockCheck`**: verdetti `ok | unknown | nxdomain | dns-hijack | isp-dns-block | tcp-block-or-down`.
- UI: righe Info **"DoH"** e **"Bypass"**; blocco **"COSA MANCA"** = preflight (bridge, hbchannel, shell, clock, internet, doh, isp, proxy, catalog), report in `/tmp/nusstream-preflight.txt`.
- Review: nessun blocker, 11 fix applicati.
- Pubblicazione: repo `github.com/mich-de/lg-webos-hardening` **PUBLIC**, working copy `D:\tv\_publish\lg-webos-hardening` (master). Publish = copiare `apps/nusstream` senza `*.ipk`, `git add -A`, commit in inglese, push. Commit di oggi `816a397` (0.6.3).

## Canale aggiornamenti: GitHub Releases
- Updater: `api.github.com/repos/mich-de/lg-webos-hardening/releases/latest` (asset `org.nusstream.app_*.ipk`).
- Fallback: `raw.githubusercontent.com/mich-de/lg-webos-hardening/master/apps/nusstream/version.json`.
- Release create: `v0.6.0`, `v0.6.3`, `v0.6.4`, `v0.6.5` (latest).

## 0.6.4 → 0.6.5 (12/12/2026) — diagnostica onesta
- Pubblicate **0.6.4** (`173fdae`) e **0.6.5** (`fae1fca`); release `v0.6.4`, `v0.6.5`. `*.ipk` non più tracciati (`*.ipk` in `.gitignore`, 11 storici untracked).
- **0.6.4**: `SEEDS[0] = https://streamingcommunityz.place`; riga **Bypass** traccia i fetch reali (`siteGet` → `xhr`, `hbchannel`, `--doh-url`, `--resolve`) e mostra `non necessario (XHR ok)`; etichetta versione letta dal dispositivo (`webOS <sdkVersion> · Chromium <n>` da UA + Luna) al posto del fisso "webOS 5 / Chromium 68"; tutti i `gap` flex → margini (Chromium 68); `deploy.py` `PC_FALLBACK` default `.83`.
- **0.6.5**: `PROXY_DEF` vuoto quando c'è il bridge (su TV `127.0.0.1:8897` è la TV, non il PC; refproxy a mano da `localStorage` `nusstream.proxy`). Verdetti ISP: `unreachable` dominio morto/non raggiungibile, `unknown` non verificabile (senza root/curl o DoH down), `isp-dns-block` solo se dimostrato con `--resolve`; **nessun consiglio VPN automatico**. `hbchannel` con `timeout` → "HBC registrato ma non risponde (root non attivo?)". Riga **Dispositivo** in Info (`modelName`/`firmwareVersion`/`otaId`/`boardType` via `getSystemInfo`) + in testa a `/tmp/nusstream-preflight.txt`. `TLDS_ALL` parte da `place`.

## Rete: misure del 12/12/2026 (fetch da PC)
- `GET https://streamingcommunityz.place/` → 200, **nessun** header CORS.
- `GET /api/iframe/<id>` → `Access-Control-Allow-Origin: *`.
- `GET https://vixcloud.co/embed/1` → **200 anche senza `Referer`** (il vecchio 403 non si presenta più).
- In app il catalogo passa da `netGet` = **XHR puro** e su TV1 risulta online: l'origine `file://` dell'app webOS **non è soggetta a CORS**.
- Conseguenza: **il root non è necessario** per catalogo, embed e HLS; serve solo se Vixcloud reintroduce il controllo `Referer` o l'ISP blocca a livello IP/SNI.
- La card `MOTORE STREAM 127.0.0.1:8897 offline · fallback iframe` non indica un guasto di rete ma l'assenza di `curl`/hbchannel: non usarla come diagnostica.

## Limite architetturale: TV senza Homebrew Channel
- Senza `luna://org.webosbrew.hbchannel.service/exec` non esiste `curl`: le XHR verso i domini catalogo falliscono per CORS e il motore ricade su `127.0.0.1:8897` (refproxy = sul PC, non sulla TV).
- DoH **non** aggira blocchi IP/SNI (serve VPN).
- **Aggiornato il 12/12/2026**: l'origine `file://` non è soggetta a CORS (vedi misure), quindi catalogo, embed e HLS funzionano anche senza root; la nota resta valida solo per il refproxy `:8897`.

## TV secondaria: LG 32LQ63806LC (dev mode, senza HBC)
- Prodotta 12/2022. Sintomi: "Nessun dominio StreamingCommunity trovato sulla rete" + `127.0.0.1:8897 offline`.
- Nei docs **non esiste** procedura per questo modello (tutto su `49NANO866NA` / otaId `HE_DTV_W20H_AFADABAA` / fw `04.64.00`).
- Da fare: leggere `otaId` + `firmwareVersion` con
  `luna-send -n 1 -f luna://com.webos.service.tv.systemproperty/getSystemInfo '{"keys":["modelName","firmwareVersion","otaId","sdkVersion","boardType"]}'`
  e scegliere l'exploit su `cani.rootmy.tv`. **NON assumere SlopBro.**
- **Causa reale del "Nessun dominio" (12/12/2026)**: due problemi lato dati, non lato rete — `eng.host` stantio `streamingcommunityz.dad` (dominio morto) e `TLDS_ALL` senza `place`. Fix in 0.6.5.
- Passo pratico TV2: aggiornare con l'updater in-app (*Controlla aggiornamenti*, basta il dev mode, nessun PC), poi **Cerca nuovo dominio**.

## Debito noto
- *(chiusi tra 0.6.4 e 0.6.5: `gap` flex → margini, etichetta versione letta dal dispositivo, `*.ipk` in `.gitignore` e untracked)*
- `app/main.css`: `gap` in flex alle righe ~192 e 913-958 → ignorato da Chromium 68, va rimosso.
- `app/index.html:225`: "webOS 5 / Chromium 68" scritto a mano, etichetta statica non rilevata.
- 11 `.ipk` storici ancora tracciati nel repo; `.gitignore` non contiene `*.ipk`.

## 0.6.6 → 0.6.7 (12/12/2026) — Referer proibito e proxy cloud
- **Perché serve un proxy**: `https://vixcloud.cc/embed/<id>?token=…` risponde **403** senza `Referer` del sito e **200** con. `Referer` è header proibito (spec Fetch, forbidden header names) e da origine `file://` non esiste: nessun JS può forgiarlo. Forum ufficiale LG (thread 779): "we only support LG SDK and API issues", nessuna API. Anche `com.webos.service.downloadmanager` ha `customHttpHeaders`, ma `download` sta nel gruppo permessi `oem` → inutilizzabile senza firma/root.
- **Misura decisiva (12/12/2026)**: tutta la catena video è **aperta** senza Referer, con `Access-Control-Allow-Origin: *`:
  | Richiesta | Esito |
  |---|---|
  | `/playlist/<id>?token=…&expires=…&ub=1` (master) | 200, 9 898 B |
  | `/playlist/<id>?type=video&rendition=720p&token=…` (variant) | 200, 147 193 B, 891 segmenti |
  | `/storage/enc.key` (AES-128) | 200, 16 B, hex `b20782cb…c9a6a` |
  | `sc-u14-01.vix-content.net/.../*.ts` | **206**, `video/mp2t` |

  Solo l'embed HTML (7 359 B) richiede il `Referer`. `?b=1&asn=&cf=0` sul master **rompe** (403): usare solo `token`+`expires`+`ub=1`.
- **0.6.6**: pulsante `🌐 Apri nel browser TV` nel player quando il sorgente non è riproducibile; `openInTvBrowser()` via `applicationManager/launch` con `params.target`, id `com.webos.app.browser`/`webBrowser`/`opera` e fallback `listLaunchPoints`; `watchUrl()` = `/it/watch/<tid>-<slug>` (+`episode_id`); errori onesti (`embed 403 (Vixcloud richiede Referer…)`) al posto del falso `server iframe HTTP 200`; bug corretto: `/web/i` matchava `com.webos.app.*` (contiene "webos") e avrebbe aperto il Content Store. Deploy TV1 ok, ipk 181 992 B sha256 `360d71a9…f85c7`.
- **0.6.7**: Cloudflare Worker in `apps/nusstream/proxy/worker.js` (+ `proxy/README.md`), URL `https://ziobill.mikedeang.workers.dev/`, chiave `nsk_7f3c2a9e14b8`, contratto `?k=&u=<embed>&r=<referer>`, whitelist host `vixcloud.cc|vixcloud.co|*.vix-content.net`. Verificato dal vivo: 200, 7 359 B, `ACAO: *`, `masterPlaylist` presente. `embedGet` ordine: bridge root → proxy cloud → refproxy PC → XHR diretto (`VPROXY_DEF` in `main.js`, override via `localStorage` `nusstream.vproxy`). ipk 0.6.7 sha256 `b8e1e096…3954`, deploy TV1 `DEPLOY_OK`, push + release `v0.6.7`.
- **Perché non far passare tutto da Cloudflare**: solo l'embed lo richiede; il video sono 891 richieste/episodio e il ToS Cloudflare (§2.8) vieta il video delivery su piani non-Stream, oltre a consumare il free tier (100k/giorno ≈ 110 episodi). GitHub non può fare da proxy (Pages = statico; Actions = 20-60 s e token nel repo pubblico).
- **TV2 in un'altra casa** (rete diversa): TV1 non è raggiungibile → il proxy deve stare su internet: è la ragione del Worker.
- **Fallback**: se il worker è giù/spento resta il pulsante browser di 0.6.6.
