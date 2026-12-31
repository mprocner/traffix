# Traffix

Gra 3D w przeglądarce o projektowaniu skrzyżowań i węzłów drogowych. Rysujesz drogi myszą, ustawiasz pasy, znaki i światła, a potem test ruchu mierzy przepustowość.

- **12 poziomów**, od trójnika do węzła wzorowanego na Mistrzejowicach. Każdy ma próg przepustowości, ograniczoną działkę i sztywny budżet. Kolejne poziomy odblokowują nowe narzędzia.
- **Tryb wolny**: wszystkie narzędzia, własny ruch na wlotach, wzorce węzłów, podkład z mapy w skali i test maksymalny z rekordem.
- **Budowanie**: do 5 pasów w każdą stronę, dowolne strzałki na każdym pasie, łuki o zadanym promieniu, estakady i rozjazdy, ronda zwykłe i turbinowe, pasy włączania, wyłączania i przeplatania na drogach ekspresowych i krajowych, programy sygnalizacji.
- **Własne znaki**: tablice, zakazy i ostrzeżenia przy drodze, na bramownicy lub na wysięgniku.

Postęp i projekty są zapisane tylko w przeglądarce. Gra nie wysyła niczego do sieci.

## Uruchomienie

```sh
npm install
npm run dev       # wersja robocza
npm run build     # dist/index.html, jeden plik do otwarcia w przeglądarce
```

## Sterowanie

| Działanie | Mysz lub klawisz |
| --- | --- |
| Obrót kamery, przybliżenie | prawy przycisk, kółko |
| Przesuwanie widoku | środkowy przycisk albo przeciągnięcie pustego miejsca narzędziem Zaznacz |
| Rysowanie drogi | kolejne kliknięcia; koniec: dwuklik, Enter lub kliknięcie istniejącej drogi |
| Wysokość, promień łuku | `Q` / `E`, `[` / `]` |
| Nowy punkt na drodze | dwuklik na zaznaczonej drodze, potem przeciągnięcie numeru (Alt wyłącza przyciąganie do prostej) |
| Długość wiaduktu | zaznacz drogę i przeciągnij żółte uchwyty albo zmień długość w panelu |
| Początek i koniec drogi | przeciągnięcie białej kropki; wolny koniec można upuścić na inną drogę |
| Narzędzia | `1`–`7` |
| Cofnij, ponów | `Ctrl+Z`, `Ctrl+Y` |
| Pauza, korki, cała działka, widok z góry | spacja, `H`, `F`, `T` |

## Kod

- `src/core`: sieć dróg, geometria, pasy (`aux.ts`: włączanie i wyłączanie), ronda turbinowe, sygnalizacja (bez grafiki)
- `src/sim`: mikrosymulacja ruchu i test przepustowości, powtarzalne dla tego samego ziarna
- `src/levels`: poziomy razem z rozwiązaniami wzorcowymi
- `src/render`, `src/tools`, `src/ui`: Three.js, edytor i interfejs
- `blender/build_models.py`: modele pojazdów, budynków i drzew zapisywane do `src/assets/models.glb`

```sh
npm test                               # rdzeń, symulacja, poziomy, zapis
npx tsx tests/tune.ts                  # wyniki rozwiązań wzorcowych
npm run build && node tests/e2e.mjs    # gra w prawdziwej przeglądarce (wymaga Playwright)
```
