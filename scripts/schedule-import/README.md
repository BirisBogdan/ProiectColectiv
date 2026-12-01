# schedule-import

Programul Python care citește orarul unei facultăți și îl transformă în rânduri `ScheduleRow`
(TODO-12 din `TODO.md`, backlog #17). Câte un adaptor pe facultate, în `schedule_import/adapters/`;
tot ce ține de formatul FMI stă doar în `adapters/fmi.py`. Acum există doar FMI, iar FSEGA vine separat (backlog #28).

**Descarcă singur orarul FMI (TODO-26), dar nu scrie nicăieri.** Citește indexul sălilor pentru semestrul curent,
descarcă pagina fiecărei săli și tipărește rândurile. Poate citi și pagini salvate de mână (`--from-file`).
Toate cererile de rețea trec prin `schedule_import/fetch.py`.

## Cum îl rulezi

Ai nevoie de Python 3.12.

```bash
cd scripts/schedule-import
python -m venv .venv
. .venv/bin/activate            # Windows PowerShell: .venv\Scripts\Activate.ps1
pip install -r requirements.txt

# descarcă doar sălile din clădirea FSEGA și din Universitatea Dimitrie Cantemir
python -m schedule_import --faculty fmi --dry-run --building fsega --building dc > orar.json

# toate sălile din index, alt semestru, și păstrează paginile descărcate (pentru fixture-uri noi)
python -m schedule_import --faculty fmi --dry-run --url https://www.cs.ubbcluj.ro/files/orar/2026-1/ --save-raw raw/

# o pagină salvată de mână, fără rețea
python -m schedule_import --faculty fmi --dry-run --from-file tests/fixtures/C310.html

# verifică și scrie în Supabase ca lot nou (TODO-27), vezi „Scrierea în Supabase” mai jos
python -m schedule_import --faculty fmi --write --building fsega --building dc

python -m pytest
```

- Rândurile ies ca JSON la stdout, iar la stderr un rezumat: câte pagini s-au descărcat și în cât timp, câte rânduri,
  câte pe zi, paritatea și codurile de săli.
- `--url`: folderul semestrului. Implicit e calculat din dată (septembrie-ianuarie → `<an>-1`, februarie-august →
  `<an-1>-2`), deci nu e scris în cod.
- `--building fsega|dc` (se poate repeta): păstrează doar sălile al căror rând din `sali/legenda.html` conține
  „Cladirea FSEGA” (Teodor Mihali 58-60) sau „Dimitrie Cantemir” (Teodor Mihali 56). Fără el, se descarcă toate sălile din index.
  O clădire fără nicio sală în legendă dă eroare, nu un orar gol.
- `--save-raw <dir>`: salvează nemodificate toate paginile descărcate (index, legendă, săli).
- `--from-file` se poate repeta; nu merge împreună cu `--url`, `--building` sau `--save-raw`. Trebuie ales exact unul dintre `--dry-run` și `--write`.
- Coduri de ieșire: `0` ok, `1` pagină în format necunoscut, pagină care nu se poate descărca (de ex. 404) sau fișier lipsă,
  `2` folosire greșită (inclusiv `--write` fără variabilele `SUPABASE_URL` și `SUPABASE_SERVICE_ROLE_KEY`),
  `3` lot respins la verificări (orarul vechi rămâne activ; vezi mai jos).

## Scrierea în Supabase (TODO-27)

`--write` nu mai afișează rândurile: le verifică și le încarcă. Are nevoie de `SUPABASE_URL` și
`SUPABASE_SERVICE_ROLE_KEY` în mediu (cheia nu se salvează și nu apare în mesaje). Local, valorile le dă
`pnpm dlx supabase status -o env`; catalogul sălilor trebuie încărcat înainte (`python -m schedule_import.catalog --write`).

1. Se citește din Supabase câte rânduri are lotul activ al facultății și ce coduri de săli există (`schedule_import_state`).
2. `check_batch` (în `load.py`) respinge lotul dacă: nu are rânduri, are sub 70% din rândurile lotului activ,
   sau conține coduri de săli care nu sunt în catalog (le numește, maxim 20).
3. Lot bun: o singură funcție SQL (`activate_schedule_batch`) creează lotul, inserează rândurile și îl face activ;
   lotul vechi devine `rejected` cu motivul `replaced by batch N`, iar rândurile lui se șterg. Totul într-o tranzacție.
4. Lot rău: `reject_schedule_batch` doar notează lotul (`status = 'rejected'`, cu motivele), fără rânduri. Lotul activ și
   `room_schedule` rămân neatinse, deci aplicația merge mai departe pe ultimul orar bun (CLAUDE.md §3.3).

Un lot per facultate poate fi activ (index unic în baza de date), iar scrierea unei facultăți nu atinge pe alta.
`--write` merge și cu `--from-file`, utile pentru probe locale.

## Reguli pentru descărcare (`fetch.py`)

- `User-Agent` generic cu numele proiectului, fără emailuri sau nume de persoane.
- Cel mult o cerere pe secundă, timeout 20 s, 3 încercări cu pauză crescătoare (1 s, apoi 2 s). Se reîncearcă doar
  erorile de rețea, `429` și `5xx`; un `404` oprește imediat importul, cu adresa paginii în mesaj.
- `charset`-ul se ia din headerul HTTP, altfel din `<meta>` (FMI trimite `ISO-8859-2` doar în pagină). Nu presupunem UTF-8.
- Testele nu folosesc internetul: `tests/conftest.py` pornește un site fals pe `127.0.0.1` care servește fixture-urile.

## Ce iese

`ScheduleRow(room_code, day, start, end, subject, group, parity)`:
`day` e 1 (luni) până la 7, `start` și `end` sunt mereu `"HH:MM"` cu două cifre (`8` devine `"08:00"`, pentru că `computeStatus`
le compară ca text), iar `parity` e `"all"`, `"odd"` sau `"even"`.

O pagină sau un rând pe care nu le înțelege dau o **eroare clară**, nu o listă goală: un import eșuat păstrează ultimul
orar bun, dar un import pe jumătate citit l-ar strica.

## De unde sunt fixture-urile

Salvate manual din Chrome („Webpage, HTML only"), pe **7 noiembrie 2026**, din orarul FMI pe 2026-2027, semestrul I:

- `tests/fixtures/C310.html` ← `https://www.cs.ubbcluj.ro/files/orar/2026-1/sali/C310.html`
- `tests/fixtures/5-I.html` ← `https://www.cs.ubbcluj.ro/files/orar/2026-1/sali/5-I.html`
- `tests/fixtures/Virtual.html` ← `https://www.cs.ubbcluj.ro/files/orar/2026-1/sali/Virtual.html`

Sunt HTML-ul original (cu `charset=ISO-8859-2`), nemodificat. Orarul se schimbă, deci testele sunt legate de aceste fișiere, nu de site.

`tests/fixtures/index-sample.html` și `legenda-sample.html` sunt **variante reduse, făcute de mână** (1 decembrie 2026), după
structura paginilor `sali/index.html` și `sali/legenda.html`. Au intenționat doar 7 săli, cele pe care site-ul fals din
`tests/conftest.py` le servește; nu le înlocui cu paginile reale întregi, altfel testele cer săli pe care site-ul fals nu le are.

**Nu deschide și nu salva fixture-urile `.html` în editor:** sunt în `ISO-8859-2`, iar `.editorconfig` (`charset = utf-8`)
le-ar recodifica și ar strica diacriticele.

## Catalogul sălilor (TODO-28)

Orarul dă doar codul sălii. Restul stă în `catalog/`, în UTF-8:

- `faculties.csv`: `id,name`. Doar `FMI`: importăm doar orarul FMI, nu și pe cel al facultății FSEGA (TODO-32 nu se face).
- `fmi-buildings.csv`: `id,name,faculty,address`. Doar **FSEGA** (`fsega`) și **Universitatea Dimitrie Cantemir**
  (`dimitrie-cantemir`). `faculty` e facultatea al cărei orar îl folosim pentru clădire, nu proprietarul (de aceea ambele au `FMI`).
- `fmi-rooms.csv`: `code,building_id,floor,capacity,has_outlets,has_projector,checked_on,checked_by`. **Doar cele 27 de
  săli FMI din aceste două clădiri**: 13 FSEGA (`C036` … `S01`) și 14 DC (`DC401`–`DC405`, `DC501`–`DC509`).

**Decizie de echipă:** aplicația acoperă deocamdată doar FSEGA și Dimitrie Cantemir. Celelalte săli din orarul FMI
(Clădirea Centrală, Mathematica etc.) nu sunt în catalog, așa că orarul se importă **mereu** cu
`--building fsega --building dc`; altfel importul (TODO-27) ar respinge lotul pentru codurile necunoscute.

Reguli:

- `code` e exact ca în orar (`C310`, `5/I`, `226 (5/2)`, `gamma` cu literă mică).
- `building_id` și `floor` sunt luate din `sali/legenda.html` (1 decembrie 2026): `demisol` = `-1`. Unde legenda nu
  spune etajul (`C036`, „Amfiteatru”), `floor` e gol.
- **Nimic ghicit.** `capacity`, `has_outlets` și `has_projector` se completează doar după ce cineva a fost în sală, și
  atunci se completează și `checked_on` (`2026-12-01`) și `checked_by`. Altfel validarea dă eroare. Gol = necunoscut:
  capacitatea rămâne `null`, iar prizele și proiectorul `false` (un filtru nu promite ce n-a văzut nimeni).
- `Virtual`, `Catedra`, `neprecizat` nu intră în catalog (`PSEUDO_ROOMS` din `catalog.py` și verificarea
  `rooms_not_pseudo` din baza de date).
- Dacă editezi în Excel: „Save As” → **CSV UTF-8**, altfel se strică diacriticele.

```bash
python -m schedule_import.catalog                       # verifică CSV-urile, nu scrie nimic
python -m schedule_import --faculty fmi --dry-run --building fsega --building dc > orar.json
python -m schedule_import.catalog --codes orar.json     # acoperă catalogul toate codurile din orar?
python -m schedule_import.catalog --write               # upsert în Supabase
```

`--write` cere `SUPABASE_URL` și `SUPABASE_SERVICE_ROLE_KEY` (local: `supabase status` le afișează; cheia nu apare
niciodată în mesaje). Apelează funcția SQL `upsert_room_catalog`, într-o singură tranzacție: săli noi inserate, cele
existente actualizate după `code` (id-ul lor nu se schimbă), **nicio sală ștearsă**. O sală din baza de date care
lipsește din CSV e raportată la stderr. A doua rulare identică nu schimbă nimic.

## Ce e neobișnuit în format

- Câte o pagină pe sală. Codul sălii e în titlu (`Orar: Sala 5/I`), nu în numele fișierului (`5-I.html`).
- Ziua e text fără diacritice (`Luni`, `Marti`), orele sunt fără minute (`8-10`, `19-20`), iar orele de o singură oră există.
- Frecvența e goală (`&nbsp;`) pentru „în fiecare săptămână", altfel `sapt. 1` sau `sapt. 2`.
- Aproape fiecare celulă conține un link; textul e în interiorul lui.
- Același interval apare pe mai multe rânduri când un curs e comun mai multor formații.
- Unele rânduri nu sunt cursuri: `Rezervat curs ...`, `Sedinta Consiliul Facultatii`, `Sustineri doctorate`. Au anul, formația și tipul goale.
- `Virtual`, `Catedra` și `neprecizat` apar ca săli, dar nu sunt locuri reale. Rândurile lor se ignoră la import (TODO-28), iar rezumatul le arată la `ignored (not rooms)`.
- Textul vine din pagină, cu greșelile lui (`Sofware matematic`).

## Ce nu e sigur încă

- **Paritatea:** am presupus că `sapt. 1` este săptămâna 1, 3, 5... a semestrului (`odd`) și `sapt. 2` este 2, 4, 6... (`even`). De confirmat cu facultatea.
- Am verificat parserul pe 3 din cele aproximativ 79 de pagini de sală. Celelalte pot avea cazuri pe care nu le-am văzut; atunci programul dă eroare, nu le ignoră.
- `ScheduleRow` nu păstrează tipul orei (curs, seminar, laborator) și nici profesorul, cum cere TODO-12. Dacă ne trebuie, se adaugă.
- Orele FSEGA din sălile clădirii FSEGA lipsesc până există adaptorul FSEGA, deci acele săli pot părea libere.
  `--building fsega` aduce doar orele FMI din clădirea FSEGA, nu orarul FSEGA.
- **OQ-8:** `robots.txt` de pe `www.cs.ubbcluj.ro` nu interzice `/files/orar/`, dar acordul facultății pentru citirea automată
  trebuie încă trecut în PR.
