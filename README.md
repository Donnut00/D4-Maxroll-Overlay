# D4 Maxroll Overlay

Overlay sempre in primo piano per **Diablo IV** che mostra [maxroll.gg](https://maxroll.gg/d4/tierlists) senza fare alt-tab. Pensato per essere usato con trackpad/giroscopio dello Steam Controller (emulazione mouse via Steam Input).

## Requisiti
- Windows 10/11, Node.js ≥22.12 e npm (solo per sviluppo; l'exe impacchettato non li richiede). Verificato con Node 24 e npm 11.
- **Diablo IV in modalità "Finestra a schermo intero" (borderless).** L'overlay NON può apparire sopra lo schermo intero esclusivo.

## Avvio
- `start.bat` usa l'exe in `dist\D4MaxrollOverlay-win32-x64\` se non è più vecchio dei file in `src/`. Altrimenti usa Electron da `node_modules`, con `npx electron .` come ripiego.
- oppure `npm install` + `npm start`; `npm run package` aggiorna `dist\D4MaxrollOverlay-win32-x64\D4MaxrollOverlay.exe` (chiudi l'app prima di ricompilare).
- `npm install` approva solo l'install script di `koffi@3.4.0` e il progetto prepara il binario Electron con il suo installer. Se aggiorni Koffi, rivedi e aggiorna la voce in `allowScripts`.
- Flag: `--devtools` (DevTools sul contenuto), `--smoke-test`. `npm run smoke` esegue il test sulla pagina live; salva `smoke/result.json` e `smoke/smoke.png` nel progetto o accanto all'exe. Chiudi l'overlay prima del test. Lo smoke usa una sessione web in memoria e non riscrive `config.json`.
- Una seconda istanza mostra semplicemente la prima.

## Hotkey globali (modificabili in config.json)
| Tasti | Azione |
|---|---|
| Ctrl+Shift+M | Mostra/nascondi (al nascondere il focus torna a Diablo IV) |
| Num / (tastierino) | Mostra/nascondi, tasto singolo consigliato per Steam Input (`hotkey.toggleAlt`) |
| Ctrl+Shift+N | Click-through on/off (il mouse passa attraverso l'overlay, opacità ≤ 0.6) |
| Ctrl+Shift+B / F | Indietro / Avanti |
| Ctrl+Shift+H | Home (tier list) |
| Ctrl+Shift+PageUp / PageDown | Scorri pagina su/giù |
| Ctrl+Shift+Su / Giù | Opacità ±0.1 |

Altro: pulsanti laterali del mouse = indietro/avanti, Alt+←/→, Ctrl+rotella sul contenuto = zoom (salvato). Se la finestra è stretta, le cinque tier list sono nel menu **Tier**.

## AdBlock
AdBlock è attivo di default. Usa Ghostery con le liste complete (EasyList, EasyPrivacy, filtri uBlock Origin e filtri per fastidi e avvisi sui cookie), senza caricare estensioni. Applica sia blocco di rete sia filtri cosmetici. La toolbar mostra quante richieste sono state bloccate nella pagina corrente; dal pulsante o dal tray puoi cambiare l'impostazione e ricaricare la pagina. Su Maxroll l'overlay chiude automaticamente «Attention Ad-Block User» con il pulsante «No Thanks», ritentando se necessario. Se il modal non si chiude, dopo circa 3 secondi l’overlay lo nasconde e sblocca lo scroll. Con AdBlock attivo nasconde anche la striscia Maxroll Premium e il segnaposto pubblicitario vuoto. Queste correzioni dipendono dal markup e dal testo di Maxroll: modifiche al sito possono renderle inefficaci.

Le liste sono salvate in `adblock-full.bin` nella cartella dati dell'app. Vengono aggiornate all'avvio o alla riattivazione se la cache ha più di 24 ore; offline si usa l’ultima cache valida e si attende almeno un’ora prima di riprovare al riavvio. La finestra, le hotkey e il tray sono disponibili subito; la prima pagina aspetta l’esito di AdBlock. Il primo download richiede accesso a GitHub: senza rete e senza una cache valida, la toolbar segnala che il filtro non è disponibile ma non cancella la preferenza.

## Tray
Menu: Mostra/Nascondi, Click-through, AdBlock, Tier list (Endgame, Bossing, Leveling, Push, Speedfarm), Dimensione (1/3, 1/2, 2/3 della larghezza utile del monitor corrente, altezza piena e ancoraggio a destra), Disattiva audio (attivo di default), Reset posizione, Apri config, Esci. Doppio click = mostra/nascondi. Se una hotkey non si registra (per esempio se è già usata), lo trovi nel tooltip. Se Ctrl+Shift+N non risponde, disattiva Click-through dal tray. Per ridimensionare a mano, trascina la maniglia visibile in basso a destra. La posizione predefinita e «Reset posizione» usano il monitor del gioco, oppure quello del cursore se il gioco non è rilevabile.

## config.json
Percorso predefinito: `%APPDATA%\D4MaxrollOverlay\config.json` (usa «Apri config» dal tray per verificare).
- `bounds`, `opacity`, `zoomFactor`, `lastUrl` – salvati automaticamente
- `restoreLastUrl` (true) – se false parte sempre dalla home
- `adblock` (true) – preferenza modificabile anche a runtime dalla toolbar e dal tray
- `gameWindowTitle` (`Diablo IV`) – cerca prima il titolo esatto, poi una finestra visibile il cui titolo inizia con questo valore
- `muteAudio` (true) – disattiva l’audio delle pagine; modificabile anche dal tray
- `snapToGame` (false) – al mostrare, posiziona l'overlay sulla metà destra della finestra di Diablo IV
- `hotkey` – accelerator Electron per ogni azione (`toggle`, `clickThrough`, `back`, `forward`, `home`, `scrollUp`, `scrollDown`, `opacityUp`, `opacityDown`)

Per modificare il file a mano, aprilo dal tray, chiudi l'app, salva il file e riavvia.

## Steam Controller / Steam Input
> I passaggi sono **indicativi**: nomi dei menu e opzioni possono variare tra versioni di Steam.

**(a) Layout di Diablo IV** – In Steam: Diablo IV → Gestisci → Configurazione controller. Crea un **Action Layer** chiamato `Overlay`, attivato da un tasto (es. pressione lunga di un pulsante posteriore, oppure click di un trackpad) che:
- invia **Num /** dalla scheda NUMPAD (apre l'overlay). Meglio di Ctrl+Shift+M: un tasto singolo non dipende dall'ordine con cui Steam preme i modificatori;
- trackpad destro = **Mouse**; giroscopio = **Mouse** (attivazione "tocco trackpad destro" oppure sempre attivo);
- grilletto destro = **click sinistro**, grilletto sinistro = **click destro**;
- trackpad sinistro = **Rotella (Scroll Wheel)**;
- dorsali = **Ctrl+Shift+B / Ctrl+Shift+F** (indietro/avanti).

Nel layer, lo stesso tasto fa **Remove Action Set Layer** e reinvia **Num /** (chiude l'overlay e restituisce il gioco).

**(b)** Se, quando il focus passa all'overlay, Steam applica la **Configurazione Desktop** invece del layout del gioco, imposta le stesse associazioni mouse anche lì (Steam → Impostazioni → Controller → Configurazione desktop). In alternativa aggiungi `D4MaxrollOverlay.exe` come **gioco non-Steam** con un proprio layout mouse.

## Limitazioni
- Non funziona sopra lo schermo intero esclusivo.
- Il ritorno del focus al gioco usa `koffi` e `gameWindowTitle`. Se `koffi` o la finestra non sono disponibili, l’overlay continua a funzionare senza il ripristino automatico del focus.
