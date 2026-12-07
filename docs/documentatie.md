# UBB Campus: documentație

> **Variantă scurtă.** Documentația completă (arhitectură cu diagrame, modelul de date, capturi de ecran, deploy, echipa) e TODO-67 din `TODO.md`. Ce scrie aici e adevărat pe `main` la data commit-ului; ce nu e gata e marcat „în lucru”.

## Ce este

UBB Campus este o aplicație web instalabilă pe telefon (PWA) pentru studenții Universității Babeș-Bolyai. Are un nucleu comun (cont, profil, notificări) și trei module:

| Modul | Pentru ce | Stare |
|---|---|---|
| **A. StudyRoom Finder** | Ce săli din FMI sunt libere acum, calculat din orarul facultății și din check-in-urile studenților | MVP funcțional |
| **B. Tutor / Skill-Swap** | Studenții din anii mari ajută la materiile grele | neînceput |
| **C. Cămin / Dorm Manager** | Pentru rezidenții din Hașdeu și Economica: spălătorie, raportări către administrator, anunțuri, cheltuieli, împrumuturi | în lucru (vezi mai jos) |

Fiecare modul are o listă **MVP** (ce construim întâi) și una **Extra** (ce adăugăm după ce validăm MVP-ul cu studenți reali).

## Cum e construită

- **`apps/web/`**: Next.js (App Router) + TypeScript + Tailwind. Interfața în română și engleză (`lib/i18n`).
- **Supabase** e backendul: autentificare, Postgres, Realtime, Storage pentru poze și Edge Functions pentru emailuri. Regulile care trebuie să țină pentru oricine (cine are voie să rezerve, fără suprapuneri la spălătorie, coduri de invitație) stau **în baza de date**, ca funcții SQL și politici RLS, nu doar în pagini.
- **`supabase/`**: migrațiile, politicile RLS, datele demo (`seed.sql`), testele pgTAP și funcțiile `maintenance-report-email` și `laundry-reminders`.
- **`scripts/schedule-import/`**: un program Python separat care descarcă orarul FMI și îl încarcă în Supabase, cu verificări; un import suspect nu înlocuiește orarul bun de dinainte.
- **CI** (`.github/workflows/ci.yml`): lint, typecheck, teste unitare, teste Playwright și testele importerului, la fiecare PR.

## Modulul A: StudyRoom Finder

- `/rooms`: lista sălilor cu starea curentă (liberă, ocupată, liberă până la ora X) și filtre (clădire, capacitate, „liberă cel puțin N ore”).
- `/rooms/[id]`: detaliul sălii, orarul zilei, check-in („sunt aici”) și „Raportează o problemă”.
- `/rooms/[id]/week`: orarul pe săptămână, cu săptămâni pare / impare.
- `/rooms/plan`: planul clădirii cu sălile colorate după stare.

## Modulul C: Cămin / Dorm Manager

Paginile sunt în `apps/web/app/(app)/dorm/`, iar codul în `apps/web/features/dorm/`.

| Funcționalitate (din lista inițială) | Unde | Stare |
|---|---|---|
| Login doar cu `@stud.ubbcluj.ro` (cod pe email) | `/login` | backend gata; în pagini merge pe mock, pe Supabase e în lucru (TODO-51) |
| Alăturare la cameră / cămin prin cod de invitație | `/dorm` | gata |
| Spălătoria: sloturi pe mașină și pe zi, rezervare, anulare, mașini defecte | `/dorm/laundry` | gata |
| Reminder înainte de spălătorie (email și fișier `.ics`) | `/dorm/laundry` | gata, în verificare (TODO-57) |
| Raportări administrative cu categorie, poză și status | `/dorm/reports` | gata, în verificare (TODO-53, TODO-59) |
| Email automat către administrator din raport | funcția `maintenance-report-email` | gata; adresa reală a administratorului lipsește (OQ-3) |
| Anunțuri pe etaj sau cămin, cu „Trimite pe WhatsApp” | `/dorm/announcements` | în lucru (TODO-54) |
| Cheltuieli pe cameră și „cine cui datorează” | `/dorm/expenses` | gata |
| Împrumutul de obiecte între vecini | `/dorm/loans` | gata |

**Mock sau Supabase.** Paginile căminului își iau datele doar din `features/dorm/backend.ts`. Variabila `NEXT_PUBLIC_DORM_DATA_SOURCE` alege sursa: `mock` (implicit acum) folosește date demo păstrate în browser, `supabase` folosește baza de date. Trecerea pe Supabase ca implicit e TODO-63.

## Cum o pornești local

Ai nevoie de Node 22+, pnpm (`corepack enable`) și, pentru baza de date, Docker Desktop.

```bash
pnpm install
cp apps/web/.env.example apps/web/.env.local   # apoi completezi cheile Supabase
pnpm dev                                       # http://localhost:3000
```

**Doar interfața, fără bază de date:** paginile căminului merg direct pe mock. Pentru săli, pune `ROOMS_DATA_SOURCE=demo` în `apps/web/.env.local`.

**Cu Supabase local:**

```bash
pnpm dlx supabase start
pnpm dlx supabase db reset        # migrațiile + datele demo
pnpm dlx supabase status          # URL-ul și cheia anon pentru .env.local
```

Detaliile (Windows, variabile, tipuri generate) sunt în [`README.md`](../README.md).

## Conturi demo

- **Pe mock:** orice email `@stud.ubbcluj.ro`, codul `123456`. Un cont care începe cu „admin” e administratorul căminului. Coduri de invitație: `DEMO2026` (merge), `EXPIRAT6`, `REVOCAT6`, `FOLOSIT6`, `PLINA226` (arată erorile).
- **Pe Supabase local:** `demo.rezident1@stud.ubbcluj.ro` și `demo.rezident2@stud.ubbcluj.ro` (colegi în camera 101), `demo.admin@stud.ubbcluj.ro` (administratorul căminului demo). Codul de login vine pe email și se vede în Mailpit, la <http://127.0.0.1:54324>.

## Teste

```bash
pnpm lint
pnpm typecheck
pnpm test:run                     # teste unitare (Vitest), fără bază de date
pnpm test:e2e                     # Playwright; prima dată: pnpm --filter web exec playwright install chromium
pnpm dlx supabase test db         # teste pgTAP pentru RLS și reguli
```

Checklist-urile de verificare manuală sunt în `docs/qa/`.

## Unde găsești restul

- [`README.md`](../README.md): pornirea pas cu pas și variabilele de mediu.
- [`TODO.md`](../TODO.md): ce s-a făcut, ce e în lucru și cine are fiecare item.
- [`CLAUDE.md`](../CLAUDE.md): regulile tehnice ale repo-ului și de ce sunt așa (în engleză).
