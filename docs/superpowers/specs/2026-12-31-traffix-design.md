# Traffix – projekt gry

## Po co
Przeglądarkowa gra 3D: gracz rysuje skrzyżowania i węzły drogowe, puszcza przez nie ruch i sprawdza przepustowość.
Ma być ładnie, przyjaźnie i na tyle wiarygodnie, żeby dało się odtworzyć prawdziwy węzeł (np. Mistrzejowice w Krakowie).

## Cele
- **Poziomy (12):** od skrzyżowania T do finału inspirowanego Mistrzejowicami. Zaliczenie = wynik testu ≥ próg poj./h.
  Kolejne poziomy odblokowują kolejne narzędzia. Poziom ma **sztywny budżet** (nie da się budować ponad niego) i **ograniczoną działkę**
  (decyzja gracza-zamawiającego). Gwiazdki 2. i 3. to premia: wyraźnie ponad próg i zapas budżetu.
- **Tryb wolny:** druga pozycja menu głównego. Duża pusta działka, wszystkie narzędzia od razu, bez limitu kosztów,
  własne natężenia na wlotach, test szukający maksymalnej przepustowości, zapis rekordu, wiele projektów,
  zrzut mapy jako podkład w skali, gotowe wzorce węzłów do przeróbki.
- **Drogi:** swobodne trasy, promień każdego łuku w metrach, wysokość każdego punktu, dowolna liczba pasów (1–5 na kierunek),
  drogi jednokierunkowe, rozdzielanie i łączenie jezdni, ronda.
- **Pasy:** strzałki dowolnie łączone (lewo / prosto / prawo).
- **Sterowanie ruchem:** STOP, ustąp, pierwszeństwo, ograniczenie prędkości, sygnalizacja z edytorem faz.
- **Otoczenie:** budynki, drzewa, latarnie, ekrany akustyczne itd. Modele 3D z Blendera (skrypt w repo).
- **Sterowanie myszą**, kamera z obrotem, przesuwaniem i zoomem. Interfejs po polsku.
- **Zapis** w przeglądarce (localStorage, obraz podkładu w IndexedDB), eksport/import do pliku. Bez serwera i bazy.

## Poza zakresem
Piesi, tramwaje, rzeźba terenu, tunele poniżej gruntu, tryb wieloosobowy, telefony.

## Czego nie wolno zepsuć
- Wynik nie może być oszukany: próg każdego poziomu jest sprawdzony rozwiązaniem wzorcowym na tej samej symulacji.
- Auta nie mogą przez siebie przejeżdżać na skrzyżowaniach ani blokować się na zawsze.

## Rozważone podejścia
1. **Swobodne krzywe na grafie węzłów i odcinków (wybrane):** dowolny promień i kształt; trudniejsza geometria skrzyżowań.
2. Siatka kafelków: prosta, ale bez promieni łuków i bez realnych węzłów.
3. Gotowe szablony węzłów: szybkie, ale gracz niczego nie projektuje. Zostają jako wzorce w trybie wolnym.

Technicznie: TypeScript + Three.js + Vite, wynik to jeden plik HTML działający bez serwera.

## Decyzje
- Trasa odcinka = wierzchołki + promień w każdym (prosta–łuk–prosta), jak w projektowaniu dróg. Pętla 270° = trzy wierzchołki.
- Droga ekspresowa ma ciągłą barierę: zjazd i wjazd tylko z prawej strony.
- Test: rozgrzewka, potem pomiar pojazdów, które dotarły do celu, w przeliczeniu na godzinę. Każda wymagana relacja musi być przejezdna.
- Pojazd zablokowany przez 2 minuty (nie na czerwonym) znika i nie liczy się do wyniku.
