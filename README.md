# Jízda v Hradci

Hradec Králové jako 3D otevřený svět v prohlížeči (Three.js), postavený z otevřených dat OpenStreetMap
(výšky budov převážně z RÚIAN / ČÚZK).

## Spuštění

```bash
npm install
python3 tools/serve.py 8642
```

Pak otevři <http://localhost:8642>.

## Co ve hře je

- ~9 500 budov podle skutečných půdorysů a výšek, Bílá věž s cibulovou střechou, Labe, Orlice, parky, náměstí
- chůze, skok, chození po střechách, plavání
- krádež aut (provoz jezdí po skutečné silniční síti), drift na ruční brzdě, poškození, auto v řece
- policie s hledaností 1–5 ★, navigace po ulicích (A*), zatčení, setřesení
- 7 trolejbusových linek po skutečných trasách se zastávkami, dá se nastoupit a vystoupit
- vrtulník záchranky u Fakultní nemocnice, přistání na střechách
- taxi zakázky s odměnou v Kč, střídání dne a noci, počasí (déšť), svítící okna v noci
- minimapa, velká mapa s navigací (M), teleport na zajímavá místa (T), dotykové ovládání

## Data

`data/terrain.bin` = výškový model terénu ČÚZK DMR 5G (mřížka 4 m) ze skriptu `tools/build_terrain.py`. Historické jádro
leží na návrší ~244 m n. m., Labe ~231 m. Mosty mají mostovku proloženou mezi předmostími.

Budovy: výška z katastru je i se střechou; tvar střechy (`roof:shape` z RÚIAN – sedlová, valbová, stanová, pultová)
se staví s hřebenem po delší ose půdorysu, barva krytiny se bere z ortofota.

`data/ortho/` = ortofoto ČÚZK (z17, ~0,7 m/px) složené skriptem `tools/build_ortho.py` (potřebuje Pillow) do 2×2 dílů
ve dvou kvalitách (`hi` pro počítač, `lo` pro mobil). Používá se na povrch země i na střechy.

`data/hk.json` vzniká skriptem `tools/build_data.py` ze stažených Overpass dotazů (budovy, ulice, voda,
zeleň, trolejbusové relace, náměstí a parkoviště). Data © přispěvatelé OpenStreetMap, licence ODbL.

## Modely

- `assets/cars/` – Kenney Car Kit (CC0, kenney.nl), GLB. Lak se přebarvuje za běhu (kopie palety `colormap.png`).
- `assets/chars/` – Quaternius Ultimate Animated Character Pack (CC0), převedeno skriptem
  `tools/pack_chars.py` na GLB jen s animacemi Idle/Walk/Run/Death/Jump/Punch.
- `assets/_src/` – původní stažené balíčky (do hry se nenačítají).

Když se modely nenačtou, hra použije procedurální auta a postavy.
