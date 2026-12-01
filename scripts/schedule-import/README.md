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
- `--from-file` se poate repeta; nu merge împreună cu `--url`, `--building` sau `--save-raw`. Fără `--dry-run` refuză să ruleze.
- Coduri de ieșire: `0` ok, `1` pagină în format necunoscut, pagină care nu se poate descărca (de ex. 404) sau fișier lipsă,
  `2` folosire greșită.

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

## Ce e neobișnuit în format

- Câte o pagină pe sală. Codul sălii e în titlu (`Orar: Sala 5/I`), nu în numele fișierului (`5-I.html`).
- Ziua e text fără diacritice (`Luni`, `Marti`), orele sunt fără minute (`8-10`, `19-20`), iar orele de o singură oră există.
- Frecvența e goală (`&nbsp;`) pentru „în fiecare săptămână", altfel `sapt. 1` sau `sapt. 2`.
- Aproape fiecare celulă conține un link; textul e în interiorul lui.
- Același interval apare pe mai multe rânduri când un curs e comun mai multor formații.
- Unele rânduri nu sunt cursuri: `Rezervat curs ...`, `Sedinta Consiliul Facultatii`, `Sustineri doctorate`. Au anul, formația și tipul goale.
- `Virtual` e tratată ca sală, deși nu e una fizică.
- Textul vine din pagină, cu greșelile lui (`Sofware matematic`).

## Ce nu e sigur încă

- **Paritatea:** am presupus că `sapt. 1` este săptămâna 1, 3, 5... a semestrului (`odd`) și `sapt. 2` este 2, 4, 6... (`even`). De confirmat cu facultatea.
- Am verificat parserul pe 3 din cele aproximativ 79 de pagini de sală. Celelalte pot avea cazuri pe care nu le-am văzut; atunci programul dă eroare, nu le ignoră.
- `ScheduleRow` nu păstrează tipul orei (curs, seminar, laborator) și nici profesorul, cum cere TODO-12. Dacă ne trebuie, se adaugă.
- Orele FSEGA din sălile clădirii FSEGA lipsesc până există adaptorul FSEGA, deci acele săli pot părea libere.
  `--building fsega` aduce doar orele FMI din clădirea FSEGA, nu orarul FSEGA.
- **OQ-8:** `robots.txt` de pe `www.cs.ubbcluj.ro` nu interzice `/files/orar/`, dar acordul facultății pentru citirea automată
  trebuie încă trecut în PR.
