# D4 Maxroll Overlay

Overlay sempre in primo piano per **Diablo IV** che mostra [maxroll.gg](https://maxroll.gg/d4/tierlists) senza fare alt-tab. Pensato per essere usato con trackpad/giroscopio dello Steam Controller (emulazione mouse via Steam Input).

## Download e installazione
1. Apri la [pagina dell'ultima release](https://github.com/Donnut00/D4-Maxroll-Overlay/releases/latest) e scarica `D4MaxrollOverlay-Setup-x.y.z.exe`.
2. Esegui il Setup. Non serve estrarre uno zip né avere i permessi di amministratore. Il Setup installa l'overlay per il tuo utente e crea i collegamenti **D4 Maxroll Overlay** sul Desktop e nel menu Start.
3. Il Setup non è firmato. Se Windows SmartScreen mostra «PC protetto da Windows», scegli **Ulteriori informazioni > Esegui comunque**.
4. Imposta Diablo IV in **Finestra a schermo intero** e configura il controller come descritto in [Steam Controller / Steam Input](#steam-controller--steam-input).

Per disinstallare, apri **Impostazioni Windows > App** e cerca **D4MaxrollOverlay**.

## Aggiornamento
Scarica ed esegui il Setup della nuova versione. Non serve disinstallare la precedente. Le impostazioni e la cache in `%APPDATA%\D4MaxrollOverlay` vengono conservate. Se usavi la versione 1.0.0 dallo zip, dopo l'installazione puoi cancellare la vecchia cartella estratta.

## Requisiti
- Windows 10/11, Node.js ≥22.12 e npm (solo per sviluppo; l'exe impacchettato non li richiede). Verificato con Node 24 e npm 11.
- **Diablo IV in modalità "Finestra a schermo intero" (borderless).** L'overlay NON può apparire sopra lo schermo intero esclusivo.

## Avvio per sviluppatori
- `start.bat` avvia prima l'app installata, se presente. Altrimenti usa `dist\win-unpacked\D4MaxrollOverlay.exe` se non è più vecchio dei file in `src/`, poi Electron da `node_modules` (con `npx electron .` come ripiego).
- Per eseguire il codice sorgente, usa `npm install` e poi `npm start`. `npm run package` rigenera l'icona e crea `dist\D4MaxrollOverlay-Setup-x.y.z.exe` e `dist\win-unpacked\D4MaxrollOverlay.exe` (chiudi la copia di sviluppo prima di ricompilare).
- `npm install` usa `allowScripts` per approvare gli script di installazione necessari; il progetto prepara il binario Electron con il suo installer. Se aggiorni le dipendenze, verifica le approvazioni con `npm install-scripts ls`.
- Flag: `--devtools` (DevTools sul contenuto), `--smoke-test`. `npm run smoke` esegue il test sulla pagina live; salva `smoke/result.json` e `smoke/smoke.png` nel progetto o accanto all'exe. Chiudi l'overlay prima del test. Lo smoke usa una sessione web in memoria e non riscrive `config.json`.
- Una seconda istanza mostra semplicemente la prima.

## Hotkey globali (modificabili in config.json)
| Tasti | Azione |
|---|---|
| Ctrl+Shift+M | Mostra/nascondi (al nascondere il focus torna a Diablo IV) |
| Ctrl+Shift+N | Click-through on/off (il mouse passa attraverso l'overlay, opacità ≤ 0.6) |
| Ctrl+Shift+B / F | Indietro / Avanti |
| Ctrl+Shift+H | Home (tier list) |
| Ctrl+Shift+PageUp / PageDown | Scorri pagina su/giù |
| Ctrl+Shift+Su / Giù | Opacità ±0.1 |
| Ctrl+Shift+. / , | Scheda successiva / precedente |
| Ctrl+Shift+T | Nuova scheda (Home) |
| Ctrl+Shift+D | Duplica la scheda attiva |

Le hotkey registrate sono globali: mentre l'overlay è in esecuzione, anche se nascosto, le stesse combinazioni non sono disponibili nelle altre app. Per esempio, `Ctrl+Shift+T` e `Ctrl+Shift+D` possono entrare in conflitto con le scorciatoie del browser. Per cambiarle, apri `config.json` dal tray, chiudi l'overlay, modifica `hotkey.tabNew` e `hotkey.tabDuplicate`, salva e riavvia.

Puoi tenere aperte fino a sei schede. Usa `+` per aprire Home o Duplica per aprire la stessa pagina accanto all'originale, cercando di conservarne lo scroll. Sotto 640 px trovi i due comandi nel menu Tier list; sono disponibili anche nel tray. `tabs` (gli URL) e `activeTab` (l'indice selezionato, da zero) vengono sempre salvati, ma ripristinati all'avvio solo se `restoreLastUrl` è attivo.

**Rinomina:** fai clic destro sul titolo di una scheda. Premi Invio o esci dal campo per salvare, Esc per annullare. Lascia il campo vuoto per tornare al titolo automatico. **Riordina:** trascina il titolo e rilascia dove compare l’indicatore. Il nome personalizzato (`tabNames`) e l’ordine vengono salvati con la sessione. Queste azioni non sono disponibili in modalità click-through.

Il contatore AdBlock riguarda solo la scheda attiva. Cambiare AdBlock ricarica solo quella scheda: le altre riflettono il cambiamento al prossimo caricamento.

Altro: pulsanti laterali del mouse = indietro/avanti, Alt+←/→, Ctrl+rotella sul contenuto = zoom (salvato). Se la finestra è stretta, le cinque tier list sono nel menu **Tier**.

## AdBlock
AdBlock è attivo di default. Usa Ghostery con le liste complete (EasyList, EasyPrivacy, filtri uBlock Origin e filtri per fastidi e avvisi sui cookie), senza caricare estensioni. Applica sia blocco di rete sia filtri cosmetici. La toolbar mostra quante richieste sono state bloccate nella pagina corrente; dal pulsante o dal tray puoi cambiare l'impostazione e ricaricare la pagina. Su Maxroll l'overlay chiude automaticamente «Attention Ad-Block User» con il pulsante «No Thanks», ritentando se necessario. Se il modal non si chiude, dopo circa 3 secondi l’overlay lo nasconde e sblocca lo scroll. Con AdBlock attivo nasconde anche la striscia Maxroll Premium e il segnaposto pubblicitario vuoto. Queste correzioni dipendono dal markup e dal testo di Maxroll: modifiche al sito possono renderle inefficaci.

Le liste sono salvate in `adblock-full.bin` nella cartella dati dell'app. Vengono aggiornate all'avvio o alla riattivazione se la cache ha più di 24 ore; offline si usa l’ultima cache valida e si attende almeno un’ora prima di riprovare al riavvio. La finestra, le hotkey e il tray sono disponibili subito; la prima pagina aspetta l’esito di AdBlock. Il primo download richiede accesso a GitHub: senza rete e senza una cache valida, la toolbar segnala che il filtro non è disponibile ma non cancella la preferenza.

## Tray
Menu: Mostra/Nascondi, Click-through, AdBlock, Tier list (Endgame, Bossing, Leveling, Push, Speedfarm), Dimensione (1/3, 1/2, 2/3 della larghezza utile del monitor corrente, altezza piena e ancoraggio a sinistra), Disattiva audio (attivo di default), Reset posizione, Apri config, Esci. Doppio click = mostra/nascondi. Se una hotkey non si registra (per esempio se è già usata), lo trovi nel tooltip. Se Ctrl+Shift+N non risponde, disattiva Click-through dal tray. Per ridimensionare a mano, trascina la maniglia visibile in basso a destra. La posizione predefinita e «Reset posizione» usano il monitor del gioco, oppure quello del cursore se il gioco non è rilevabile.

## config.json
Percorso predefinito: `%APPDATA%\D4MaxrollOverlay\config.json` (usa «Apri config» dal tray per verificare).
- `bounds`, `opacity`, `zoomFactor`, `lastUrl`: salvati automaticamente
- `restoreLastUrl` (true): se false parte sempre dalla home
- `adblock` (true): preferenza modificabile anche a runtime dalla toolbar e dal tray
- `gameWindowTitle` (`Diablo IV`): cerca prima il titolo esatto, poi una finestra visibile il cui titolo inizia con questo valore
- `muteAudio` (true): disattiva l’audio delle pagine; modificabile anche dal tray
- `snapToGame` (false): al mostrare, posiziona l'overlay sulla metà sinistra della finestra di Diablo IV
- `hotkey`: accelerator Electron per ogni azione (`toggle`, `clickThrough`, `back`, `forward`, `home`, `scrollUp`, `scrollDown`, `opacityUp`, `opacityDown`, `tabNext`, `tabPrev`, `tabNew`, `tabDuplicate`)

Per modificare il file a mano, aprilo dal tray, chiudi l'app, salva il file e riavvia.

## Steam Controller / Steam Input
> I passaggi sono **indicativi**: nomi dei menu e opzioni possono variare tra versioni di Steam.

Quando l'overlay è in primo piano, Steam smette di usare il layout di Diablo IV e passa al **Desktop Layout**. Per questo lo stesso tasto va impostato in **entrambi** i layout. Non servono layer.

Con Diablo IV in primo piano arrivano all'overlay solo le combinazioni con modificatori (Ctrl+Shift+…): i tasti singoli vengono bloccati dal gioco.

**1. Layout di Diablo IV (apre l'overlay)**: Steam → Library → Diablo IV → icona controller → **Edit Layout**. Su un tasto libero (es. un tasto posteriore R4): **Keyboard → Left Ctrl**, poi ingranaggio → **Add Extra Command → Left Shift**, poi **Add Extra Command → M**.

**2. Desktop Layout (chiude l'overlay + mouse)**: Steam → **Settings → Controller → Non-Game Controller Layouts → Desktop Layout → Edit**:
- stesso tasto posteriore = **Left Ctrl + Left Shift + M** (chiude l'overlay e restituisce il focus a Diablo IV);
- trackpad destro = **Mouse**; giroscopio = **As Mouse** (attivazione *Right Pad Touch* oppure *Always On*);
- grilletto destro = **Left Click**, grilletto sinistro = **Right Click**;
- trackpad sinistro = **Scroll Wheel** (oppure *Directional Pad* con Su/Giù = *Mouse → Scroll Up/Down*);
- dorsali = **Ctrl+Shift+B / Ctrl+Shift+F** (indietro/avanti).

Uso: in gioco premi il tasto → l'overlay si apre e il controller diventa un mouse; ripremi → l'overlay si chiude e torni a Diablo IV. Se Diablo IV è su Battle.net, aggiungilo a Steam come gioco non-Steam e avvialo da Steam, altrimenti il layout del gioco non viene applicato.

## Limitazioni
- Non funziona sopra lo schermo intero esclusivo.
- Il ritorno del focus al gioco usa `koffi` e `gameWindowTitle`. Se `koffi` o la finestra non sono disponibili, l’overlay continua a funzionare senza il ripristino automatico del focus.
