# NusStream — memoria progetto (fatti stabili)

## Cos'è
App webOS LG (TV, webOS 5.6.2) che fa da client per StreamingCommunity, UI stile Netflix.
- Source: `app/{appinfo.json,index.html,main.css,main.js,oscar.js,hls.min.js,images/}` — vanilla JS ES5 (target reale Chromium 68 su webOS 5.6).
- id app: `org.nusstream.app`, versione in `app/appinfo.json` (`0.6.3`, release GitHub `v0.6.3`), manifesto updater in `version.json`.
- Zero framework/bundler: `main.js` è sorgente non minificata (minificata da `ares-package` con terser nell'ipk).

## Dominio StreamingCommunity & Updater Ibrido
- Il sito cambia dominio ogni poche settimane. Stato attuale seed primario: `https://streamingcommunityz.dad` (`cdn.streamingcommunityz.dad`).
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
- Release create: `v0.6.0`, `v0.6.3`.

## Limite architetturale: TV senza Homebrew Channel
- Senza `luna://org.webosbrew.hbchannel.service/exec` non esiste `curl`: le XHR verso i domini catalogo falliscono per CORS e il motore ricade su `127.0.0.1:8897` (refproxy = sul PC, non sulla TV).
- DoH **non** aggira blocchi IP/SNI (serve VPN).

## TV secondaria: LG 32LQ63806LC (dev mode, senza HBC)
- Prodotta 12/2022. Sintomi: "Nessun dominio StreamingCommunity trovato sulla rete" + `127.0.0.1:8897 offline`.
- Nei docs **non esiste** procedura per questo modello (tutto su `49NANO866NA` / otaId `HE_DTV_W20H_AFADABAA` / fw `04.64.00`).
- Da fare: leggere `otaId` + `firmwareVersion` con
  `luna-send -n 1 -f luna://com.webos.service.tv.systemproperty/getSystemInfo '{"keys":["modelName","firmwareVersion","otaId","sdkVersion","boardType"]}'`
  e scegliere l'exploit su `cani.rootmy.tv`. **NON assumere SlopBro.**

## Debito noto
- `app/main.css`: `gap` in flex alle righe ~192 e 913-958 → ignorato da Chromium 68, va rimosso.
- `app/index.html:225`: "webOS 5 / Chromium 68" scritto a mano, etichetta statica non rilevata.
- 11 `.ipk` storici ancora tracciati nel repo; `.gitignore` non contiene `*.ipk`.
