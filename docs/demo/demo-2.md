# Demo 2: cererile de sală (5–7 minute)

Scenariul pentru a doua prezentare: un student cere o sală, administrația facultății decide, studentul primește răspunsul. Apoi același finder, folosit de un profesor.

> **Stadiu:** scenariul e parcurs cap-coadă doar pe datele demo. Pașii marcați **(după TODO-…)** nu merg încă pe `main`; până atunci îi spui, nu îi arăți. Înainte de demo, cineva din echipă care nu a scris scenariul îl rulează o dată fără ajutor (TODO-76).

## Ce am schimbat după demo 1 (30 de secunde)

> „La primul demo, studentul își rezerva singur o sală, iar feedbackul a fost că nu e realist: sălile le rezervă administrația facultății. Acum studentul doar **cere** sala, iar secretariatul aprobă sau respinge.”

## Înainte de prezentare

**Alege ziua cererii.** O cerere se face cu cel puțin 24 de ore înainte, iar `/rooms/[id]/week` arată doar săptămâna curentă. Deci ziua cererii trebuie să fie **în săptămâna asta, de poimâine încolo**. De exemplu, marți ceri pentru joi. Intervalul e **18:00–20:00**, la **C510**: sala are proiector, 40 de locuri și cursuri în orarul demo doar până la 16:00.

**Verifică data demo-ului.** În afara perioadei de cursuri din datele demo (28 septembrie – 20 decembrie 2026 și 4 – 17 ianuarie 2027), starea sălilor e necunoscută, iar scenariul profesorului nu are ce arăta.

**Două feluri de a rula:**

| | Pe datele demo (merge azi) | Pe Supabase local (varianta finală) |
|---|---|---|
| Când | până intră TODO-70 și paginile trec de pe mock | după TODO-70, 71, 72 |
| `apps/web/.env.local` | `ROOMS_DATA_SOURCE=demo` și `NEXT_PUBLIC_DORM_DATA_SOURCE=mock` | URL-ul și cheia Supabase, fără cele două |
| Pornire | `pnpm dev` | `pnpm dlx supabase start`, `pnpm dlx supabase db reset`, `pnpm dev` |
| Codul de login | `123456` | din Mailpit, <http://127.0.0.1:54324> |
| Ferestre | **una singură**, ieși din cont între roluri: cererile stau în browser, deci o a doua fereastră incognito nu le vede | două: studentul într-una, adminul în alta, incognito |

**Conturi:**

| Cine | Cont |
|---|---|
| Studentul | `demo.rezident1@stud.ubbcluj.ro` |
| Administrația FMI | `secretariat.demo@ubbcluj.ro` |
| Profesorul | fără cont |

Pe Supabase, `seed.sql` mai are câte o cerere în fiecare status. Cea în așteptare e tot la C510, dar 16:00–18:00, deci nu se suprapune cu a noastră.

**Lista scurtă, cu 10 minute înainte:**

- [ ] Aplicația pornită, `/rooms` deschis, limba pe RO, zoom-ul browserului mărit cât să se vadă din spate.
- [ ] Datele curate: `db reset` pe Supabase, sau datele site-ului șterse din browser pe demo.
- [ ] Pe Supabase: intră din timp în ambele conturi și lasă ferestrele deschise. Local se trimit **cel mult 2 emailuri de login pe oră** (`email_sent` în `supabase/config.toml`), exact cât pentru cele două conturi, deci fără alte login-uri de probă în ora dinainte.
- [ ] Capturile din `docs/demo/img/` deschise într-un tab, de rezervă.

## Scenariul 1: studentul (3 minute)

> „Grupa 213 are de pregătit prezentarea unui proiect, în afara orarului, și are nevoie de proiector.”

1. `/rooms` → bifează „Proiector” → deschide **C510**. *„Finder-ul e public, nu cere cont.”* ([captura 1](img/1-sala.png))
2. Apasă **„Cere sala”**. Intri în cont ca student și ajungi înapoi la formular.
3. Completează: ziua aleasă, 18:00–20:00, 18 persoane, „Pregătim prezentarea proiectului de grup, grupa 213, și avem nevoie de proiector.” Arată mesajul de deasupra butonului: *„Sala nu e rezervată până nu aprobă decanatul.”* ([captura 2](img/2-formular.png))
4. **„Trimite cererea”** → „Vezi cererile mele”: **„În așteptare”**.
5. Treci la **administrație**: intri cu `secretariat.demo@ubbcluj.ro` și ajungi direct la cereri. *„Adminul vede doar sălile facultății lui, numele studentului, câți sunt față de locuri și motivul.”* ([captura 3](img/3-admin.png))
6. **„Aprobă”**, cu nota „Cheia e la portar. Lăsați sala în ordine.” *„La respingere, nota e obligatorie: studentul trebuie să știe de ce.”*
7. Înapoi la **student**: bulina de lângă „Cererile mele”, apoi **„Aprobată”**, „Nou” și nota. ([captura 4](img/4-raspuns.png)) Pe două ferestre, bulina apare în cel mult un minut; un refresh o arată imediat.
8. **(după TODO-72)** Emailul cu răspunsul, în Mailpit.
9. **(după TODO-71)** `/rooms/c-510/week`: intervalul apare **„Rezervată”** pentru toată lumea, fără numele studentului.

## Scenariul 2: profesorul, fără ecrane noi (1–2 minute)

> „Un profesor are de recuperat un seminar. Nu are nevoie de cont: folosește exact același finder.”

1. Fără cont, `/rooms` → „Filtre” → **„Liberă cel puțin: 2 ore”** și **„Proiector”**. ([captura 5](img/5-profesor-filtre.png))
2. Deschide C510 → **„Vezi toată săptămâna”**: intervalele libere, cu verde. ([captura 6](img/6-profesor-saptamana.png))
3. **(după TODO-71)** *„Se văd și cererile deja aprobate, deci nu alege o sală promisă altcuiva.”*
4. *„Cu sala găsită, merge la secretariat, ca până acum.”*

## Ce urmează (30 de secunde)

- Rezervările făcute direct de administrație, pentru examene și evenimente.
- Notificări push, pe lângă email și bulina din aplicație.
- Regulile cererii (24 de ore înainte, cel mult 4 ore, 3 cereri în așteptare) sunt propunerile noastre și se confirmă cu decanatul.

## Întrebări probabile

- **Ce se întâmplă dacă doi studenți cer aceeași sală?** Amândoi pot cere. Când adminul aprobă o cerere, cele care se suprapun sunt respinse automat, cu explicație. Baza de date nu acceptă două cereri aprobate pe același interval.
- **Poate un student să ceară o sală în timpul unui curs?** Nu, cererea e refuzată pe loc, după orar.
- **Cine poate fi admin?** Doar adresele trecute pe o listă, fiecare pentru facultatea ei. Un student care deschide pagina adminului vede „Pagina nu există.”
- **Orarul e cel real?** În demo sunt date demonstrative; importul orarului FMI există separat.

## Dacă ceva nu merge live

| Problema | Ce faci |
|---|---|
| Nu vine codul de login (pe Supabase) | probabil s-a atins limita de 2 emailuri pe oră: continui pe datele demo (codul `123456`) sau pe capturi |
| „Cererea se trimite cu cel puțin 24 de ore înainte” | alege ziua următoare |
| „Ai deja 3 cereri în așteptare” | anulează una din „Cererile mele” |
| Adminul nu vede cererea | pe datele demo, ești într-o altă fereastră: folosește una singură |
| Aplicația sau baza de date nu pornește | continui pe capturile 1–6, în aceeași ordine |

Capturile sunt făcute pe datele demo, pe 15 decembrie 2026. Se refac după TODO-71 și 72, cu „Rezervată” în săptămână și cu emailul.
