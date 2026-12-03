# D4 Maxroll Overlay - Design

Source of truth for the overlay chrome (toolbar, options panel, resize grip). The web content (maxroll.gg) is not ours to style.

## Read

Operate surface: a compact tool chrome over a running game, used with an emulated pointer (Steam Controller trackpad/gyro) and global hotkeys, in a dark room, often at 1/3-1/2 of a 1440p/4K screen. The tool should disappear into the task: find a build, read it, close. Familiar affordances over flavor. Dials: variance 3, motion 3, density 7.

## Principles

1. The current tier list is always obvious (selected tab), the way back is always one click.
2. Everything rarely used (zoom, opacity, URL, click-through) lives in one Options panel, not on the bar.
3. Targets are big enough for a trackpad pointer: 36 px buttons, 8 px gaps between groups.
4. One accent (ember), used only for selection, primary state and focus. No decoration.
5. Nothing moves unless state changed. 150-200 ms ease-out, disabled under prefers-reduced-motion.

## Tokens (CSS custom properties, OKLCH)

| Token | Value | Use |
|---|---|---|
| --bg | oklch(0.165 0.006 60) | bar background (warm charcoal, not pure black) |
| --surface | oklch(0.205 0.007 60) | buttons, panel |
| --surface-hover | oklch(0.245 0.008 60) | hover |
| --border | oklch(0.30 0.008 60) | 1 px borders, dividers |
| --text | oklch(0.93 0.005 80) | primary text and icons |
| --text-muted | oklch(0.70 0.010 70) | secondary text (>= 4.5:1 on --bg) |
| --accent | oklch(0.72 0.155 52) | ember: selection, on-state, focus ring, loading line |
| --accent-soft | oklch(0.72 0.155 52 / 0.16) | selected tab fill |
| --on-accent | oklch(0.18 0.01 60) | text on accent |
| --danger | oklch(0.63 0.19 27) | quit armed state |

Radius: one scale, 6 px for controls and panel, 4 px for small chips. Type: one family, `"Segoe UI Variable Text", "Segoe UI", system-ui, sans-serif` (Operate mode: system sans is correct, no display font). Sizes 12 / 13 / 14 px, weights 400 / 600, `font-variant-numeric: tabular-nums` for counters and percentages. No em dash or en dash anywhere in visible copy.

Icons: Phosphor (regular weight, MIT) inline SVG copied from `@phosphor-icons/core`, 18 px, `currentColor`. No Unicode glyphs or emoji as icons.

## Layout

Bar: 44 px high, 1 px bottom border `--border`, drag region everywhere except controls.

```
[<-][->][reload] | [house] [Endgame][Bossing][Leveling][Push][Speedfarm]   <drag space>   [shield 12][sliders][plus][copy] | [-][x]
```

- Left group: back, forward, reload (reload shows an X "stop" icon while loading).
- Tier group: house icon (hub page) + segmented tabs. The tab whose URL prefix matches the current page is selected (`--accent-soft` fill, accent text, aria-current="page"). On the hub page the house is selected.
- Right group: AdBlock chip (shield icon + blocked count, tabular; off = shield-slash muted; loading = muted "..." count; failed = warning icon), Options toggle (sliders icon, pressed state when open), then hide (minus) and quit (x).
- Quit needs two clicks: first click arms it (danger fill, tooltip "Clicca di nuovo per chiudere"), disarms after 2.5 s.
- Loading: 2 px accent line along the bottom edge of the bar, indeterminate slide (static full line under reduced motion).
- Widths: >= 900 px full labels; 640-899 tabs use short labels (End, Boss, Lvl, Push, Farm) with full name in title/aria-label; < 640 px the tabs collapse into one select-style menu button showing the current tier name.

Options panel (opens below the bar, right-aligned, 320 px wide, over the page; clicking outside or pressing Esc closes it):
- Address: URL field (label above, Enter to go, error text below for non-http input).
- Zoom: minus / value (click resets) / plus.
- Opacity: slider 35-100 % with value.
- Click-through: switch with hint "Ctrl+Shift+N per tornare".
- AdBlock: switch with blocked count.
- Footer line, muted: "Mostra/nascondi: Ctrl+Shift+M".

Click-through state: bar at 55 % opacity, an accent pill in the bar center "Click-through attivo, Ctrl+Shift+N per uscire"; the rest of the bar is not interactive anyway.

Resize grip: 20 px corner, three diagonal 1 px lines in `--text-muted`, accent on hover.

## Schede

- 36 px strip below the bar, visible with two or more tabs; max six. Tabs are 72–200 px wide and 32 px high, with an ellipsized title, tooltip and a 28 px close button (compact target for six tabs at 480 px).
- Selected tab: `--accent-soft` and a 2 px accent underline. The strip dims in click-through mode; Options and the Tier list menu open below it.
- Plus opens Home in a new tab; Copy duplicates the active page next to it and restores scroll on a best-effort basis. Below 640 px both actions move into the Tier list menu.
- Right-click a title to rename it inline. Enter or blur saves, Escape cancels, and clearing the input restores the automatic title. Editing is unavailable in click-through mode.
- Drag a title to reorder after a 6 px horizontal threshold. An accent marker shows the insertion point; dropping keeps the active page unchanged.
- Restored tabs create their renderer on first activation. The session persists URLs, their order, custom names and the selected index, not page titles or scroll position.

## States

Every control: default, hover (--surface-hover, 150 ms), active (translateY 1px), focus-visible (2 px accent ring, offset 2 px), disabled (40 % opacity, no hover). Theme browser surfaces: selection color from accent, caret color accent, range thumb accent.
