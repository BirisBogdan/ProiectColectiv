# UBB Campus: documentația proiectului

Această documentație explică, cap-coadă, ce este UBB Campus, cum e construită, cum o pornești și cine ce a făcut. E scrisă pentru cineva din afara echipei (de exemplu la predare). Ce nu e gata e marcat „în lucru” sau „neînceput”, nu apare ca funcțional.

**Cuprins:** [Ce este](#ce-este) · [Arhitectura](#arhitectura) · [Modulul A](#modulul-a-studyroom-finder) · [Modulul C](#modulul-c-cămin--dorm-manager) · [Modelul de date](#modelul-de-date) · [Securitate și GDPR](#securitate-și-gdpr) · [Pornire locală](#cum-o-pornești-local) · [Conturi demo](#conturi-demo) · [Teste](#teste) · [Deploy și pilot](#deploy-și-pilot) · [Echipa](#echipa) · [Restul documentației](#unde-găsești-restul)

## Ce este

UBB Campus este o aplicație web instalabilă pe telefon (PWA) pentru studenții Universității Babeș-Bolyai. Are un nucleu comun (cont, profil, consimțământ, ștergerea contului) și trei module:

| Modul | Pentru ce | Stare |
|---|---|---|
| **A. StudyRoom Finder** | Ce săli din FMI sunt libere acum, calculat din orarul facultății și din check-in-urile studenților | funcțional; cererile de sală (formularul „Cere sala”, „Cererile mele”, pagina adminului de facultate) sunt făcute pe date demo, iar decizia adminului în baza de date, starea sălii și emailurile sunt în lucru |
| **B. Tutor / Skill-Swap** | Studenții din anii mari ajută la materiile grele | neînceput |
| **C. Cămin / Dorm Manager** | Pentru rezidenții din Hașdeu și Economica: spălătorie, raportări către administrator, anunțuri, cheltuieli, împrumuturi | funcțional pe datele demo și pe Supabase local |

Fiecare modul are o listă **MVP** (ce construim întâi) și una **Extra** (ce adăugăm după ce validăm MVP-ul cu studenți reali; extra-urile sunt `[POSTPONED]` în `TODO.md`).

## Arhitectura

```mermaid
flowchart LR
  subgraph Browser["Telefon / browser (PWA)"]
    UI["Next.js: pagini React<br/>RO / EN"]
  end

  subgraph Next["apps/web (Next.js, App Router)"]
    API["Route handlers /api/*<br/>(rooms, check-in, rapoarte)"]
    PROXY["proxy.ts<br/>(protejează /dorm)"]
  end

  subgraph SB["Supabase"]
    AUTH["Auth<br/>(cod pe email, doar @stud.ubbcluj.ro)"]
    PG[("Postgres<br/>tabele + RLS + funcții SQL")]
    RT["Realtime<br/>(numărul de check-in-uri)"]
    ST["Storage<br/>(poze la raportări)"]
    EF["Edge Functions<br/>maintenance-report-email<br/>laundry-reminders"]
  end

  IMP["scripts/schedule-import<br/>(Python): descarcă orarul FMI"]
  MAIL["Resend<br/>(emailuri)"]

  UI --> API
  UI --> PROXY
  UI -- "supabase-js (cu sesiunea studentului)" --> AUTH
  UI -- "RLS: doar ce are voie" --> PG
  UI --> ST
  API --> PG
  PG -- "broadcast fără user_id" --> RT --> UI
  PG -- "webhook la raport nou / cron la 5 minute" --> EF
  EF --> MAIL
  EF --> PG
  IMP -- "încarcă un lot, cu verificări" --> PG
```

Ideea de bază: **regulile care trebuie să țină pentru oricine stau în baza de date**, nu doar în pagini. Cine are voie să rezerve o mașină, faptul că două rezervări nu se pot suprapune, codurile de invitație, limitele pe zi: toate sunt funcții SQL (`security definer`) și politici RLS (Row Level Security). Chiar dacă cineva ocolește interfața și vorbește direct cu API-ul, regula se aplică. Interfața doar arată frumos ce permite baza de date.

Componentele:

- **`apps/web/`**: Next.js (App Router) + TypeScript + Tailwind. Interfața e în română și engleză (`lib/i18n`). Poate fi instalată pe telefon (manifest, service worker, pagină offline).
- **Supabase**: autentificare (cod trimis pe email, doar pentru adrese `@stud.ubbcluj.ro`), Postgres cu RLS, Realtime pentru numărul de persoane dintr-o sală, Storage pentru poze, Edge Functions pentru emailuri.
- **`supabase/`**: migrațiile, politicile RLS, datele demo (`seed.sql`), testele pgTAP și funcțiile `maintenance-report-email` și `laundry-reminders`.
- **`scripts/schedule-import/`**: un program Python separat. Descarcă orarul FMI și îl încarcă în Supabase **ca lot nou**, cu verificări (de exemplu, dacă lotul are mult mai puține rânduri decât cel bun sau conține săli necunoscute, e respins). Un import suspect nu înlocuiește orarul bun de dinainte.
- **CI** (`.github/workflows/ci.yml`): `web` (lint, typecheck, teste unitare, build), `e2e` (Playwright) și `importer` (pytest), la fiecare PR.

Paginile căminului își iau datele doar din `apps/web/features/dorm/backend.ts`. Variabila `NEXT_PUBLIC_DORM_DATA_SOURCE` alege sursa: **`supabase` (implicit)** sau `mock` (date demo păstrate în browser, doar pentru teste și pentru a încerca interfața fără Docker).

## Modulul A: StudyRoom Finder

Răspunde la întrebarea „unde pot învăța acum?”.

| Pagină | Ce face |
|---|---|
| `/rooms` | Lista sălilor cu starea curentă (liberă, ocupată, liberă până la ora X), filtre (clădire, capacitate, prize, „liberă cel puțin N ore”) și numărul de persoane dintr-o sală, actualizat live |
| `/rooms/[id]` | Detaliul sălii: orarul zilei, check-in („sunt aici”), „Raportează o problemă” |
| `/rooms/[id]/week` | Orarul pe săptămână, cu săptămâni pare / impare |
| `/rooms/plan` | Planul clădirii, cu sălile colorate după stare |

**Fluxul principal.** Orarul vine din importer. O funcție SQL, `room_status`, calculează dacă o sală e liberă acum, ținând cont de săptămâna pară / impară și de perioada de cursuri (`teaching_periods`). Studenții pot semnala că sunt într-o sală (check-in); numărul de persoane se vede la toată lumea, **fără să se spună cine sunt**.

**În lucru (etapa „demo 2”, TODO-68..76):** un cont de administrator de facultate (`faculty_admin`) și „Cere sala”, adică studentul sau profesorul cere o sală, iar adminul aprobă sau respinge. Sunt gata rolul `faculty_admin` și tabelul `room_requests` (TODO-68, 69), „Cererile mele” (74) și pagina adminului (75), acestea două pe date demo. În lucru: formularul „Cere sala” (73) și QA-ul cu scenariul pentru demo 2 (76). Sunt scrise și decizia adminului în baza de date (70) și o cerere aprobată care ocupă sala (71). De făcut: emailurile (72).

**Lista de săli**, cu starea fiecărei săli și bara de timp a zilei:

![Lista de săli](img/rooms-list.png)

**Pagina unei săli**, cu dotările, orarul de azi și butoanele „Sunt aici", „Raportează o problemă" și „Cere sala":

![Pagina unei săli](img/room-detail.png)

**Orarul săptămânii** pentru o sală:

![Orarul săptămânii](img/room-week.png)

**Planul clădirii**, pe etaje (schemă orientativă, nu planul real):

![Planul clădirii](img/room-plan.png)

_Capturile sunt făcute pe datele demonstrative._

## Modulul C: Cămin / Dorm Manager

Pentru rezidenții din Hașdeu și Economica. Paginile sunt în `apps/web/app/(app)/dorm/`, iar codul în `apps/web/features/dorm/`.

| Funcționalitate | Pagină | Stare |
|---|---|---|
| Login cu cod pe email, doar `@stud.ubbcluj.ro` | `/login` | gata |
| Alăturare la cameră prin cod de invitație (aleator, expiră, se poate revoca) | `/dorm` | gata |
| Spălătoria: sloturi de 90 de minute, rezervare, anulare, mașini defecte | `/dorm/laundry` | gata |
| Reminder înainte de spălătorie (email, fișier `.ics`) | `/dorm/laundry` | gata (TODO-57); lista de verificare manuală e în `docs/qa/dorm-manager.md` |
| Raportări către administrator, cu categorie, poză și status | `/dorm/reports` | gata |
| Email automat către administrator din raport | funcția `maintenance-report-email` | gata; adresa reală a administratorului lipsește (OQ-3), local emailul apare în log |
| Anunțuri pe etaj sau cămin, cu „Trimite pe WhatsApp” | `/dorm/announcements` | gata |
| Cheltuieli pe cameră și „cine cui datorează” | `/dorm/expenses` | gata |
| Împrumutul de obiecte între vecini | `/dorm/loans` | gata |
| Consimțământ GDPR și „Șterge-mi contul” | `/consent`, `/settings/account` | gata (TODO-61, 62, 65), inclusiv ștergerea contului cu toate tabelele căminului |

**Regulile din baza de date, pe scurt:**

- **Spălătoria:** două rezervări active nu se pot suprapune pe aceeași mașină (constrângere de excludere în Postgres, valabilă pentru orice client). Un student are cel mult 2 rezervări viitoare; se rezervă cel mult 7 zile înainte, între 07:00 și 23:00, ora României. Dacă administratorul scoate o mașină din uz, rezervările ei viitoare se anulează cu motivul afișat.
- **Invitații:** intri într-o cameră doar cu un cod; codul e valabil o perioadă, are un număr de folosiri egal cu locurile libere și se poate revoca.
- **Raportări:** poza se încarcă într-un bucket privat; emailul către administrator conține numele afișat al studentului, niciodată adresa lui de email, iar o raportare aproape identică (aceeași categorie și același loc, în 2 ore) nu mai trimite un al doilea email.
- **Cheltuieli:** balanțele între colegii de cameră se calculează în baza de date; se pot șterge doar de cine le-a adăugat, în 48 de ore.
- **Reminder:** un email la 30 de minute înainte de slot, o singură dată pentru fiecare rezervare, doar dacă studentul n-a debifat opțiunea.

**Pagina principală a căminului**, cu cele cinci module:

![Pagina principală a căminului](img/dorm-home.png)

**Spălătoria**: rezervarea, reminderul pe email cu 30 de minute înainte și adăugarea în calendar:

![Spălătoria](img/dorm-laundry.png)

**Raportări către administrator**:

![Raportări](img/dorm-reports.png)

**Anunțuri** pentru etaj sau pentru tot căminul:

![Anunțuri](img/dorm-announcements.png)

**Cheltuieli** împărțite între colegi de cameră, cu balanța fiecăruia:

![Cheltuieli](img/dorm-expenses.png)

**Împrumuturi** între vecini:

![Împrumuturi](img/dorm-loans.png)

_Capturile sunt făcute pe datele demonstrative; numele sunt fictive._

## Modelul de date

Tabelele sunt create doar prin migrații din `supabase/migrations/`. Diagrama arată legăturile principale (am lăsat afară coloanele și tabelele mici):

```mermaid
erDiagram
  faculties ||--o{ buildings : are
  buildings ||--o{ rooms : are
  rooms ||--o{ room_schedule : are
  rooms ||--o{ room_checkins : primeste
  rooms ||--o{ room_reports : primeste
  rooms ||--o{ room_requests : primeste
  faculties ||--o{ schedule_import_batches : incarca
  faculties ||--o{ staff_allowlist : are

  users ||--|| profiles : are
  users ||--o{ room_checkins : face
  users ||--o{ consents : da
  users ||--o{ user_roles : are

  dorms ||--o{ dorm_rooms : are
  dorms ||--o{ laundry_machines : are
  dorms ||--|| dorm_admin_contacts : are
  dorm_rooms ||--o{ dorm_members : gazduieste
  users ||--o{ dorm_members : este
  dorm_rooms ||--o{ dorm_invites : are
  laundry_machines ||--o{ laundry_bookings : primeste
  laundry_machines ||--o{ laundry_machine_issues : primeste
  users ||--o{ laundry_bookings : face
  dorms ||--o{ maintenance_reports : primeste
  dorms ||--o{ announcements : are
  dorms ||--o{ loan_requests : are
  dorm_rooms ||--o{ expenses : are
  expenses ||--o{ expense_splits : se_imparte
  dorm_rooms ||--o{ settlements : are
```

**Grupe de tabele:**

- **Săli (modul A):** `faculties`, `buildings`, `rooms`, `room_schedule`, `teaching_periods`, `room_checkins`, `room_reports`, `room_requests`, `schedule_import_batches`. Vederile `room_checkin_counts` și `room_recent_reports` dau doar numere și rapoarte recente, fără date personale.
- **Cont și roluri (nucleu):** `profiles` (nume afișat), `user_roles` (admin, `dorm_admin`), `staff_allowlist` (cine primește rol de personal), `consents` (acordul GDPR, cu versiune).
- **Cămin (modul C):** `dorms`, `dorm_rooms`, `dorm_members` (un rând activ pe persoană, `left_at` pentru istoric), `dorm_invites`, `laundry_machines`, `laundry_bookings`, `laundry_machine_issues`, `maintenance_reports`, `dorm_admin_contacts`, `announcements`, `expenses`, `expense_splits`, `settlements`, `loan_requests`.

**RLS pe scurt.** Toate tabelele au RLS pornit. Regulile generale:

- Un student își vede propriile rânduri (rezervări, rapoarte, consimțământ); alții apar doar prin nume afișat, niciodată prin email.
- Clienții **nu scriu direct** în tabelele căminului: orice scriere trece printr-o funcție SQL care verifică regulile (cine ești, ce cameră ai, limitele).
- Datele care există pentru toată lumea (starea sălilor, numărul de check-in-uri) sunt citibile de oricine, dar nu conțin identitatea cuiva.
- Adresa de email a administratorului de cămin e într-un tabel la care clienții nu au acces (`dorm_admin_contacts`, doar `service_role`).

## Securitate și GDPR

- **Doar adrese `@stud.ubbcluj.ro`** pot crea cont (verificat într-un hook al bazei de date, nu doar în formular).
- **Consimțământ explicit** la înregistrare, cu versiunea politicii (`consents`, `/privacy`); scrierile din cămin sunt refuzate de baza de date dacă nu există consimțământul curent.
- **Ștergerea contului** (`delete_my_account`) trebuie să acopere toate tabelele cu date personale; funcția acoperă și tabelele căminului (TODO-62).
- **Cheile secrete** nu se pun în repo: `.env.local` și `supabase/functions/.env` sunt ignorate de git. Emailurile reale (Resend) cer cont și adresa administratorului (OQ-3); fără cheie, emailul se scrie doar în logul funcției.

## Cum o pornești local

Ai nevoie de Node 22+, pnpm (`corepack enable`) și, pentru baza de date, Docker Desktop.

```bash
pnpm install
cp apps/web/.env.example apps/web/.env.local   # apoi completezi cheile Supabase
pnpm dev                                       # http://localhost:3000
```

Pe Windows, în PowerShell, copierea e `Copy-Item apps/web/.env.example apps/web/.env.local`.

**Doar interfața, fără bază de date:** pune în `apps/web/.env.local` `ROOMS_DATA_SOURCE=demo` (săli) și `NEXT_PUBLIC_DORM_DATA_SOURCE=mock` (cămin). Cămin și login merg atunci pe date demo din browser.

**Cu Supabase local (varianta completă):**

```bash
pnpm dlx supabase start
pnpm dlx supabase db reset        # migrațiile + datele demo
pnpm dlx supabase status          # URL-ul și cheia Publishable pentru .env.local
```

Din `status` copiezi două valori în `apps/web/.env.local`: **Project URL** în `NEXT_PUBLIC_SUPABASE_URL` și cheia **Publishable** (cea care începe cu `sb_publishable_`; în versiunile mai vechi se numea „anon key") în `NEXT_PUBLIC_SUPABASE_ANON_KEY`. Cheia **Secret** nu se pune în `.env.local`. Scrie valorile direct după `=`, fără ghilimele, fără `<` `>` și pe un singur rând, apoi șterge din fișier liniile de mod demo (`ROOMS_DATA_SOURCE=demo`, `NEXT_PUBLIC_DORM_DATA_SOURCE=mock`) și repornește `pnpm dev`, pentru că variabilele se citesc la pornire.

Codul de login (6 cifre) vine pe email și se vede în Mailpit, la <http://127.0.0.1:54324>. Dacă emailul din Mailpit se numește „Your sign-in link", fără cod, Supabase rulează cu o configurare veche: rulează `pnpm dlx supabase stop`, apoi din nou `start` și `db reset`.

Dacă ai două copii ale proiectului pe același calculator, ele folosesc aceleași containere Docker (același nume de proiect). Rulează `pnpm dlx supabase stop` în cea veche înainte de `start` în cealaltă.

**Emailurile din Edge Functions (raport către administrator, reminder spălătorie):**

```bash
cp supabase/functions/.env.example supabase/functions/.env
pnpm dlx supabase functions serve --env-file supabase/functions/.env
```

Fără `RESEND_API_KEY`, emailul apare în terminalul în care rulează funcțiile.

**Importerul de orar** (Python 3.12): vezi `scripts/schedule-import/README.md`.

Detaliile (Windows, variabile de mediu, tipuri generate) sunt în [`README.md`](../README.md).

## Conturi demo

- **Cu Supabase local:** `demo.rezident1@stud.ubbcluj.ro` și `demo.rezident2@stud.ubbcluj.ro` (colegi în camera 101), `demo.admin@stud.ubbcluj.ro` (administratorul căminului demo).
- **Pe mock:** orice email `@stud.ubbcluj.ro`, codul `123456`. Un cont care începe cu „admin” e administratorul căminului. Coduri de invitație: `DEMO2026` (merge), `EXPIRAT6`, `REVOCAT6`, `FOLOSIT6`, `PLINA226` (arată erorile).

## Teste

```bash
pnpm lint
pnpm typecheck
pnpm test:run                     # teste unitare (Vitest), fără bază de date
pnpm test:e2e                     # Playwright; prima dată: cd apps/web && pnpm exec playwright install
pnpm dlx supabase test db         # teste pgTAP: RLS, constrângeri, funcții SQL
deno test supabase/functions/     # teste pentru Edge Functions (Deno)
cd scripts/schedule-import && python -m pytest   # importerul de orar
```

Testele Playwright rulează pe datele demo (mock), nu pe Supabase. Checklist-urile de verificare manuală sunt în `docs/qa/` (`studyroom-onboarding.md`, `dorm-manager.md`).

## Deploy și pilot

**Aplicația rulează deocamdată doar local.** Proiectul Supabase `dev`, deploy-ul din CI și pilotul cu un cămin real sunt amânate (TODO-60, TODO-66), până se decid conturile Vercel și Resend și adresa administratorului. Cum se leagă o funcție de email într-un proiect găzduit (webhook-ul și programarea la 5 minute se creează din dashboard, nu în migrații) e descris în `CLAUDE.md`, §3.9.

## Echipa

Fiecare item din `TODO.md` are un singur responsabil. Pe scurt, pe persoane (numele așa cum apar în `TODO.md`):

| Persoană | Ce a făcut |
|---|---|
| **Alexia** | Motorul de stare al sălilor (TODO-03), importerul de orar: parserul FMI, scrierea în Supabase cu loturi și verificări, săptămâni pare / impare (TODO-12, 19, 27); raportarea problemelor dintr-o sală (36); emailul automat către administratorul căminului (47); paginile căminului pe Supabase în mod implicit (63); reminderul pentru spălătorie (57); documentația proiectului (67) |
| **Diana** | Orarul și detaliul sălii (04), check-in-ul și trecerea lui pe baza de date (09, 34), orarul pe săptămână (20), importerul care descarcă singur orarul (26), catalogul real al sălilor (28), aplicația pe Supabase (31), verificarea backendului căminului (59), consimțământul GDPR (61) |
| **Darius** | Lista sălilor (02), Supabase local și prima migrație (17), `room_schedule` și `room_status` (18), codurile de invitație (43), rezervările la spălătorie (44), rolul `faculty_admin` și cererile de sală (68, 69) |
| **Luca** | Filtrul „liberă cel puțin N ore” (10), planul clădirii (11), backendul pentru raportări, anunțuri, cheltuieli și împrumuturi (46, 48, 49, 50); ștergerea contului cu toate tabelele căminului (62) |
| **Buruian Bogdan** | Aplicația instalabilă (23), `room_status` în SQL (30), `room_checkins` (33), login și `profiles` (41), tabelele căminului (42), mașinile de spălat (45), consimțământul și „Șterge-mi contul” în aplicație (65); QA și scenariul pentru demo 2 (76, în lucru) |
| **Bogdan** | Fundația tipurilor (01), filtrele (08, 16), planul clădirii în aplicație (15), login, spălătorie și raportări în aplicație (51, 52, 53), pagina adminului de facultate (75) |
| **Tudor** | Layout și navigare (05), butonul de check-in (13), traducerile RO / EN (22), testele Playwright pentru săli și cămin (24, 64), „Raportează o problemă” (37), cheltuieli și împrumuturi în aplicație (55, 56), „Cererile mele” (74) |
| **Raul** | Lista de săli (06), orarul pe săptămână în aplicație (21), restul textelor pe i18n (25), check-in-uri live (35), anunțurile cu „Trimite pe WhatsApp” (54); „Cere sala” (73, în lucru) |
| **Bogdan Buruian** | Detaliul sălii (07) și semnalul „persoane aici” cu lista care se actualizează singură (14) |

Lista completă, cu starea și linkurile la PR-uri, e în [`TODO.md`](../TODO.md).

## Unde găsești restul

- [`README.md`](../README.md): pornirea pas cu pas și variabilele de mediu.
- [`TODO.md`](../TODO.md): ce s-a făcut, ce e în lucru și cine are fiecare item.
- [`CLAUDE.md`](../CLAUDE.md): regulile tehnice ale repo-ului și de ce sunt așa (în engleză).
- [`docs/qa/`](qa/): checklist-urile de verificare manuală.
- [`docs/privacy-policy.md`](privacy-policy.md): politica de confidențialitate afișată în aplicație.
