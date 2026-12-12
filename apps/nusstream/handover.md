# NuStream (v0.6.0) & Canali Italia (v0.2.1) — Handover

## Novità NuStream v0.6.0 (Velocità, Stabilità & Updater Ibrido)

1. **Updater Ibrido In-App + Workflow CI**:
   - Verifica silenziosa all'avvio (4s dopo la Home, non bloccante) con badge verde su **Info & Update** nella sidebar e toast discreto.
   - Sorgenti in cascata: **PC LAN** (`:8081`), **Brume NAS** (`192.168.188.56:8080/nusstream/version.json`), **GitHub Raw** (`apps/nusstream/version.json`) e **GitHub Releases API** (con supporto token opzionale in `/media/developer/nusstream/github.token` per repo privato).
   - Installazione 1-click da telecomando: download in `/tmp/nusstream-update.ipk`, controllo header `!<arch>` + verifica integrità `sha256sum`, installazione con script `setsid` tramite `com.webos.appInstallService/dev/install` e riavvio automatico dell'app con toast nativo webOS.
   - Pulsante **🌐 Cerca nuovo dominio** direttamente in-app: scansiona 30 TLD in batch paralleli + fallback `curl` root per seguire redirect cross-domain senza dipendere dal PC.
   - `build.ps1` genera automaticamente `apps/nusstream/version.json` (con SHA-256, `seeds` e `cdn`); aggiunto `.github/workflows/nusstream-update.yml`.

2. **Stabilità Player, Rete e Ciclo di Vita**:
   - **Fix crash tasto Back nel player**: corretto riferimento nullo `$('pinfo')` → `$('pplot')` che impediva l'uscita dal player col tasto Back del telecomando.
   - **Fix crash drawer Audio/Sottotitoli**: corretto `ReferenceError: d is not defined` in `renderTracksDrawer()`.
   - **Fix Riprendi Serie TV**: in scheda Dettaglio ora rileva l'ultimo episodio effettivamente in corso (`RIPRENDI Sx:Ey · mm:ss`) invece di ripartire sempre da `S1:E1`.
   - **Zero-Daemon Vixcloud Referer (`hbchannel/exec`)**: `embedGet()` usa direttamente `curl -e <Referer>` tramite `PalmServiceBridge` (`org.webosbrew.hbchannel.service/exec`), eliminando il single-point-of-failure del demone `refproxy :8897` (incluso comunque in `tv/refproxy/refproxy.py` come fallback/dev).
   - **Single-flight discovery & anti-parked**: evita tempeste di XHR parallele all'avvio quando il dominio cambia e valida il payload StreamingCommunity prima di salvare l'host in `localStorage`.
   - **Auto-recovery HLS**: gestione automatica errori fatali `NETWORK_ERROR` (3 retry + rinnovo token Vixcloud scaduto) e `MEDIA_ERROR` (`recoverMediaError` + `swapAudioCodec`) prima del fallback a iframe; rimosso thrashing su `LEVEL_SWITCHED`.
   - **Navigazione completa player da telecomando**: barra opzioni superiore (`Esci`, `Salta sigla`, `Episodi`, `Audio & Sottotitoli`) e popup `Prossimo episodio` navigabili via D-pad, scorciatoia tasto **Verde (404)** per il drawer Episodi, gestione standby `visibilitychange`.

3. **Velocità & Prestazioni (Chromium 68 / Cortex-A55)**:
   - **Navigazione D-pad O(1)**: spostamento focus senza ricostruzione `innerHTML` in Home, Catalogo/Filtri, Episodi, Tastiera Ricerca ed Editor Profilo + filtro anti-flood su key-repeat.
   - **Cache LRU/TTL in memoria + Snapshot Home (`localStorage`)**: apertura istantanea (0 ms) della Home all'avvio (stale-while-revalidate), prefetch automatico scheda Dettaglio al focus e prefetch episodi Stagione attiva.
   - **Avvio riproduzione parallelo + Preload idle**: `hls.min.js` precaricato in idle dopo la Home; `resolveStream` ed `ensureHls` eseguiti in parallelo; seek rapido cumulativo (`playerSeek` con badge visivo) senza tempeste di abort segmenti HLS.
   - **Cambio profilo istantaneo** senza `location.reload()`, rimozione `filter: blur()` su `#dback` e `scroll-behavior: smooth` su `#main`, fallback `gap` completi per Chromium 68.

## Novità NuStream v0.4.5 (fix "app non funziona")
1. **Domini aggiornati**: `SEEDS` = `streamingcommunityz.dad` (canonico) + `.store/.one/.build`, `CDN0` = `cdn.streamingcommunityz.dad/images/`. I vecchi `.nexus/.day/.rip/.shiksha/.taxi` sono morti (nome non risolto).
2. **Self-heal host**: `siteGet()` non si fida più dell'host salvato in localStorage — se la richiesta fallisce (status 0/5xx) azzera `confirmed`, resetta il CDN e ri-walka i seed. Prima l'app restava vuota per sempre dopo un cambio dominio.
3. **Fix `window.__nus`**: l'export puntava a `toggleTracksDrawer` (inesistente) → `ReferenceError` a fine script; ora esporta `openTracksDrawer`.
4. **Automazione**: `.github/workflows/nusstream-update.yml` (cron 05:00 + manuale) + `apps/nusstream/tools/update_domains.mjs` — probe TLD, riscrittura SEEDS/CDN0, bump patch, `ares-package`, commit di `main.js`/`appinfo.json`/ipk e artifact.

## Novità NuStream v0.4.2

1. **Risoluzione Sidebar Durante Riproduzione**:
   - Isolamento a schermo intero del player (`#playerview { position: fixed; top: 0; left: 0; width: 100vw; height: 100vh; z-index: 1000; background: #000; }`).
   - Classe `body.in-player` applicata dinamicamente in `play()` e rimossa in `stopPlay()`.
   - Nascondimento forzato di `#sidebar`, `#topbar` e `#hint` durante la riproduzione (`display: none !important; visibility: hidden !important; pointer-events: none !important;`).
   - `#content-wrap` espanso a `left: 0; width: 100vw; height: 100vh;` eliminando l'offset di 88px.

2. **Modalità di Uscita da Audio e Sottotitoli ("Come esco?")**:
   - Aggiunto pulsante esplicito a video: **`✕ Chiudi (Back)`** (`#ptd-close`) nell'intestazione del drawer.
   - Aggiunto box di guida alla base del drawer: *"Premi **Back** o **Giallo** per uscire · Frecce ◀ ▶ ▼ ▲ · OK per scegliere"*.
   - Supporto di chiusura immediata con:
     - Tasto **Back** (461 / 8 / 27).
     - Tasto **Giallo** (405).
     - Freccia **Sinistra** (37) se ci si trova già sulla colonna Audio.
     - Click sul pulsante **`✕ Chiudi`**.
     - Click su qualsiasi area esterna al pannello (video o sfondo).

3. **Ingrandimento Globale dei Font (Leggibilità da Divano a 3-4m)**:
   - Sidebar: etichette da 22px a **26px**, logo da 32px a **36px**.
   - Topbar: tag da 15px a **18px**, info da 19px a **23px**, orologio da 26px a **30px**.
   - Hero: metadati da 21px a **26px**, badge da 16px a **20px**, trama da 22px a **26px**, bottoni a **26px**.
   - Rail & Card: titoli sezioni da 28px a **34px**, titoli card da 20px a **24px**, badge da 15-16px a **18-19px**.
   - Scheda Dettaglio: titolo da 62px a **68px**, trama da 25px a **28px**, cast da 21px a **24px**, stagioni e bottoni a **26-28px**, episodi a **24px**.
   - Player OSD: titolo da 42px a **48px**, badge metadati da 18px a **23px**, minutaggio da 24px a **30px**, bottoni azione a **25px**.
   - Drawer Audio e Sottotitoli: titolo da 30px a **36px**, categorie a **24px**, voci opzioni da 19px a **25px**, spunte $\checkmark$ a **26px**.
   - Barra Comandi inferiore: etichetta a **20px**, testo guida a **24px**.

## Novità Canali Italia v0.2.1
- Ingrandimento tipografico su EPG Timeline orizzontale: titoli blocchi da 16px a **20px**, orari da 13px a **17px**, nomi canale a **22px**, LCN a **19px**.
- Quick Channel Bar: titoli da 19px a **23px**, programmi in onda a **19px**.
- OSD In-Player: titolo canale a **38px**, programma in onda a **27px**, successivo a **23px**.
