# QA: cererile de sală (etapa a 7-a)

Checklist manual pentru cererile de sală: studentul cere, administrația facultății răspunde, studentul vede răspunsul (TODO-68..75). Se rulează o dată cap-coadă, după ce TODO-68..75 sunt pe `main` (TODO-76). Testele automate sunt în `apps/web/tests/e2e/room-requests.spec.ts`; aici e ce trebuie văzut cu ochiul, pe telefon și în ambele limbi.

**Pregătire (cu datele demo, fără Supabase):** `git checkout main && git pull`, `pnpm install`, în `apps/web/.env.local` `ROOMS_DATA_SOURCE=demo` și `NEXT_PUBLIC_DORM_DATA_SOURCE=mock`, apoi `pnpm dev`. Codul de login e `123456`. Cererile stau în `localStorage`, deci studentul și adminul se testează **în aceeași fereastră**, pe rând: ieși din cont, intri cu celălalt.

**Pregătire (cu Supabase local):** `pnpm dlx supabase db reset`, fără `NEXT_PUBLIC_DORM_DATA_SOURCE` în `.env.local`. Codul de login vine pe email, în Mailpit (<http://127.0.0.1:54324>). Paginile citesc din Supabase când `NEXT_PUBLIC_DORM_DATA_SOURCE` lipsește (`features/rooms/request-source.ts`), deci punctele marcate **[Supabase]** se pot rula.

**Conturi:** student `demo.rezident1@stud.ubbcluj.ro`, alt student `demo.rezident2@stud.ubbcluj.ro`, admin FMI `secretariat.demo@ubbcluj.ro`.

**Săli:** 5/I nu are nicio oră în orarul demo (80 de locuri); C510 are cursuri de luni până vineri, 08:00–16:00 (40 de locuri). În afara perioadei de cursuri nu există ore, deci `room_has_class` nu se poate verifica.

Notează la fiecare rulare data, sursa (demo sau Supabase) și dispozitivul. Ce nu merge devine item în `TODO.md` sau problemă pe GitHub, nu doar mesaj pe grup.

## Login-ul pentru personal

- [ ] `secretariat.demo@ubbcluj.ro` + cod bun, din `/login`: ajungi direct pe `/admin/requests`.
- [ ] `x@gmail.com`: mesaj de eroare care pomenește și adresa de la facultate, nu se trimite cod.
- [ ] **[Supabase]** O adresă `@ubbcluj.ro` care nu e pe lista de admini nu primește cont.

## Studentul trimite o cerere

- [ ] Fără cont: „Cere sala” de pe `/rooms/5-i` duce la login, apoi înapoi la formularul sălii.
- [ ] Deasupra butonului scrie clar că sala nu e rezervată până nu aprobă decanatul.
- [ ] O cerere bună (o zi din săptămâna asta, peste cel puțin 24 de ore, 18:00–20:00): „Cererea a fost trimisă”, iar „Vezi cererile mele” o arată „În așteptare”.
- [ ] Pe pagina sălii apare „Ai o cerere în așteptare pentru …”.
- [ ] Cât timp e în așteptare, sala rămâne liberă în `/rooms` și în `/rooms/5-i/week`.

## Fiecare refuz

Mesajul apare lângă câmpul potrivit, iar ce ai scris rămâne în formular.

| Cod | Cum îl provoci | Mesajul |
|---|---|---|
| `too_soon` | o oră la mai puțin de 24 de ore de acum | „Cererea se trimite cu cel puțin 24 de ore înainte.” |
| `too_far` | o zi peste mai mult de 30 de zile, scrisă de mână | „Poți cere o sală cu cel mult 30 de zile înainte.” |
| `too_long` | 10:00–15:00 | „O cerere poate dura cel mult 4 ore.” |
| `over_capacity` | 41 de persoane la C510 | „Sunt mai multe persoane decât locurile din sală.” |
| `room_has_class` | C510, într-o zi de lucru, 15:00–17:00 | „Sala are curs în acest interval. Alege alt interval.” |
| `room_taken` | un interval deja aprobat pentru altcineva | „Sala e deja aprobată pentru altcineva în acest interval.” |
| `too_many_pending` | a patra cerere în așteptare | „Ai deja 3 cereri în așteptare.” |
| `outside_hours` | nu se poate din formular (orele se opresc la 08:00 și 22:00); îl acoperă testele | „Sala se poate cere doar între 08:00 și 22:00.” |

- [ ] Fiecare rând din tabel, în afară de ultimul.
- [ ] Verificate chiar în formular: fără zi, sfârșit înainte de început, 0 persoane, motiv sub 20 sau peste 500 de caractere.
- [ ] **[Supabase]** Aceleași refuzuri arată aceleași mesaje, nu „Nu am putut trimite cererea”.

## Adminul răspunde

- [ ] `/admin/requests` se deschide pe „În așteptare”. Fiecare cerere are sala, ziua, intervalul, numele studentului (nu emailul), persoanele față de locuri și motivul.
- [ ] Două cereri pe același interval: „Încă o cerere pe același interval”.
- [ ] O zi fără orar cunoscut (vacanță): „Orarul sălii nu e cunoscut în ziua asta”.
- [ ] Filtrele „Clădirea” și „Ziua” merg separat și împreună.
- [ ] „Aprobă” merge cu și fără notă; cererile suprapuse dispar, iar mesajul spune câte au fost respinse automat.
- [ ] „Respinge” și „Anulează aprobarea” cer un motiv de cel puțin 5 caractere.
- [ ] Adminul FMI nu vede cererile pentru sălile FSEGA.
- [ ] Adminul nu are butonul „Cere sala”.
- [ ] Un student pe `/admin/requests` primește „Pagina nu există.” și nu are linkul „Administrare”. Fără cont, ajungi la login.

## Studentul vede răspunsul

- [ ] După decizie, „Cererile mele” din antet are bulina cu numărul de răspunsuri noi (apare în cel mult un minut, fără refresh).
- [ ] Deschizi pagina: răspunsul e marcat „Nou”, cu „Nota decanatului”, iar bulina dispare.
- [ ] „Anulează cererea” cere confirmare și apare doar la cererile viitoare, în așteptare sau aprobate.

Fiecare status, scris, nu doar colorat:

- [ ] „În așteptare”: după trimitere.
- [ ] „Aprobată”: după „Aprobă”.
- [ ] „Respinsă”: cu nota adminului și, separat, cu nota automată a unei cereri suprapuse.
- [ ] „Anulată”: de student și, separat, de admin (cu notă).
- [ ] „Expirată”: **[Supabase]** cererea demo pentru Gamma a lui `demo.rezident1`, de acum două zile.

## O cerere aprobată ocupă sala (TODO-71)

- [ ] În `/rooms/[id]/week`, intervalul aprobat apare „Rezervată” și nu mai e verde.
- [ ] În intervalul aprobat, `/rooms` arată sala ocupată, iar „Liberă cel puțin” nu o mai oferă.
- [ ] Nici pagina, nici răspunsul `/api/rooms/[id]` nu conțin numele studentului sau motivul.
- [ ] După anulare, intervalul e din nou liber.

## Emailurile (TODO-72)

- [ ] **[Supabase]** O cerere nouă trimite un email la adresa de test a facultății.
- [ ] **[Supabase]** Aprobarea, respingerea și anularea de către admin trimit studentului un email cu nota. Anularea făcută de student nu trimite nimic.

## Profesorul (fără cont)

- [ ] `/rooms` cu „Liberă cel puțin 2 ore” și „Proiector” arată doar săli cu proiector, libere acum pentru încă 2 ore.
- [ ] `/rooms/[id]/week` arată intervalele libere, fără cont.

## Telefon și limbi

- [ ] La 375px, formularul, „Cererile mele” și pagina adminului nu au scroll orizontal, iar butoanele se ating ușor.
- [ ] Același parcurs (cerere, aprobare, răspuns) în engleză: niciun text rămas în română, în afară de notele scrise de oameni.
- [ ] O dată pe un telefon real.
