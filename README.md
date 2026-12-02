# D4 Maxroll Overlay

Overlay sempre in primo piano per **Diablo IV** che mostra [maxroll.gg](https://maxroll.gg/d4/tierlists) senza fare alt-tab. Pensato per essere usato con trackpad/giroscopio dello Steam Controller (emulazione mouse via Steam Input).

## Requisiti
- Windows 10/11, Node.js (solo per sviluppo; l'exe impacchettato non lo richiede).
- **Diablo IV in modalità "Finestra a schermo intero" (borderless).** L'overlay NON può apparire sopra lo schermo intero esclusivo.

## Avvio
- `start.bat` (usa l'exe in `dist\D4MaxrollOverlay-win32-x64\` se esiste, altrimenti `npx electron .`)
- oppure `npm install` + `npm start`; `npm run package` crea l'exe; `npm run smoke` esegue lo smoke test.
- Flag: `--devtools` (DevTools sul contenuto), `--smoke-test`.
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

Altro: pulsanti laterali del mouse = indietro/avanti, Alt+←/→, Ctrl+rotella = zoom (salvato).

## Tray
Menu: Mostra/Nascondi, Click-through, Tier list (Endgame, Bossing, Leveling, Push, Speedfarm), Reset posizione, Apri config, Esci. Doppio click = mostra/nascondi. Se una hotkey non si registra (già usata da un'altra app) lo trovi nel tooltip dell'icona.

## config.json
Percorso: `%APPDATA%\d4-maxroll-overlay\config.json` (o `D4MaxrollOverlay` per l'exe; usa "Apri config" dal tray).
- `bounds`, `opacity`, `zoomFactor`, `lastUrl` – salvati automaticamente
- `restoreLastUrl` (true) – se false parte sempre dalla home
- `adblock` (true) – blocco pubblicità/tracker (Ghostery); se offline prosegue senza
- `snapToGame` (false) – al mostrare, posiziona l'overlay sulla metà destra della finestra di Diablo IV
- `hotkey` – accelerator Electron per ogni azione (`toggle`, `clickThrough`, `back`, `forward`, `home`, `scrollUp`, `scrollDown`, `opacityUp`, `opacityDown`)

Riavvia l'app dopo aver modificato il file.

## Steam Controller / Steam Input
> I passaggi sono **indicativi**: nomi dei menu e opzioni possono variare tra versioni di Steam.

**(a) Layout di Diablo IV** – In Steam: Diablo IV → Gestisci → Configurazione controller. Crea un **Action Layer** chiamato `Overlay`, attivato da un tasto (es. pressione lunga di un pulsante posteriore, oppure click di un trackpad) che:
- invia **Ctrl+Shift+M** (apre l'overlay);
- trackpad destro = **Mouse**; giroscopio = **Mouse** (attivazione "tocco trackpad destro" oppure sempre attivo);
- grilletto destro = **click sinistro**, grilletto sinistro = **click destro**;
- trackpad sinistro = **Rotella (Scroll Wheel)**;
- dorsali = **Ctrl+Shift+B / Ctrl+Shift+F** (indietro/avanti).

Ripremere il tasto rimuove il layer e reinvia **Ctrl+Shift+M** (chiude l'overlay e restituisce il gioco).

**(b)** Se, quando il focus passa all'overlay, Steam applica la **Configurazione Desktop** invece del layout del gioco, imposta le stesse associazioni mouse anche lì (Steam → Impostazioni → Controller → Configurazione desktop). In alternativa aggiungi `D4MaxrollOverlay.exe` come **gioco non-Steam** con un proprio layout mouse.

## Limitazioni
- Non funziona sopra lo schermo intero esclusivo.
- Il focus a Diablo IV usa la finestra intitolata esattamente "Diablo IV" (via `koffi`); se non disponibile si degrada senza errori.
