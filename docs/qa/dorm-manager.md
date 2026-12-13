# QA: Dorm Manager (etapa a 5-a)

Checklist manual pentru tot modulul de cămin: login, cod de invitație, spălătorie, reminder, rapoarte, anunțuri, cheltuieli și împrumuturi. Se rulează o dată, după ce toți itemii de MVP din etapa asta sunt pe `main` (TODO-57).

**Pregătire (cu datele demo, fără Supabase):** `git checkout main && git pull`, `pnpm install`, `pnpm dev`, apoi <http://localhost:3000/login>. Codul de login demo e `123456`. Un cont care începe cu „admin” e administratorul căminului. Codurile de invitație demo: `DEMO2026` (merge), `EXPIRAT6`, `REVOCAT6`, `FOLOSIT6`, `PLINA226`.

**Pregătire (cu Supabase local):** `pnpm dlx supabase db reset`, `pnpm dlx supabase functions serve --env-file supabase/functions/.env`, `NEXT_PUBLIC_DORM_DATA_SOURCE=supabase` în `apps/web/.env.local`. Codul de login vine pe email, în Mailpit (<http://127.0.0.1:54324>). Emailurile către administrator și remindere apar în logul funcției (fără `RESEND_API_KEY`).

Notează la fiecare rulare data, sursa (demo sau Supabase) și dispozitivul. Ce nu merge devine item în `TODO.md` sau problemă pe GitHub, nu doar mesaj pe grup.

## Login

- [ ] Email `@stud.ubbcluj.ro` + cod bun, cont nou: ajungi întâi pe `/consent`; după bifă și „Accept” ajungi pe `/dorm`. La următorul login nu mai vezi pagina.
- [ ] Email de alt domeniu (de ex. `x@gmail.com`): mesaj de eroare, nu se trimite cod.
- [ ] Cod greșit: mesaj de eroare, rămâi pe pagină.
- [ ] Link-ul din email (doar cu Supabase): te loghează și te duce la pagina cerută.
- [ ] Ieșirea din cont te scoate din `/dorm`.
- [ ] „Contul meu” → „Șterge-mi contul”: cere cuvântul STERGE, apoi ești scos din cont, pe pagina de start, cu mesajul „Contul tău a fost șters.”.

## Cod de invitație

- [ ] `DEMO2026`: intri în cameră, apare numele camerei.
- [ ] Cod greșit: mesaj clar.
- [ ] Cod expirat (`EXPIRAT6`): mesaj de expirat.
- [ ] Cod revocat (`REVOCAT6`) și cod folosit (`FOLOSIT6`): mesaje diferite.
- [ ] Cameră plină (`PLINA226`): mesaj de cameră plină.
- [ ] Creezi un cod pentru camera ta, îl copiezi, iar un alt cont îl poate folosi.
- [ ] „Părăsește camera” cere confirmare; după ea nu mai ai cameră, iar rezervările viitoare sunt anulate.

## Spălătoria

- [ ] Grila arată mașinile și sloturile de 90 de minute, 07:00 până la 23:00.
- [ ] Rezervi un slot liber: apare la „Rezervările mele”.
- [ ] Un slot ocupat de altcineva nu se poate rezerva (conflict).
- [ ] A treia rezervare viitoare e refuzată (limita e 2).
- [ ] Anulezi o rezervare: dispare din listă, slotul devine liber.
- [ ] Un slot din trecut nu se poate rezerva.
- [ ] Cu contul de administrator: scoți o mașină din uz, rezervările ei viitoare apar anulate cu motivul „Mașina a fost scoasă din uz.”.
- [ ] Un student raportează o mașină defectă; după 3 rapoarte de la persoane diferite apare „Posibil defectă”.

## Reminderul

- [ ] La o rezervare nouă, bifa „Trimite-mi un email cu 30 de minute înainte” e pusă.
- [ ] Debifezi, reîncarci pagina: rămâne debifată. O bifezi la loc: rămâne bifată.
- [ ] Pe o rezervare anulată nu apar bifa și butonul de calendar.
- [ ] Cu Supabase: rezervi un slot peste 25 de minute, în logul funcției `laundry-reminders` apare un singur email, cu mașina, ora și „peste N minute”. La următoarea rulare, același reminder nu se repetă.
- [ ] O rezervare cu bifa scoasă nu primește niciun email.
- [ ] „Adaugă în calendar” descarcă un fișier `.ics`.
- [ ] Fișierul se deschide în Google Calendar și în calendarul telefonului, la ora corectă (Romania), cu alarmă cu 30 de minute înainte.

## Raportări către administrator

- [ ] Trimiți o raportare fără poză: apare la „Rapoartele mele”, cu statusul „Nouă”.
- [ ] Trimiți una cu poză: poza se vede după încărcare; o poză mare se micșorează înainte de trimitere.
- [ ] Cu Supabase: în logul funcției `maintenance-report-email` apare emailul, cu categoria, locul, ora, numele afișat și linkul la poză. **Nu** apare adresa de email a studentului.
- [ ] A doua raportare de aceeași categorie, în același loc, în 2 ore: nu trimite al doilea email (`email_error = duplicate_recent`).
- [ ] Administratorul schimbă statusul; studentul îl vede.

## Anunțuri

- [ ] Administratorul sau un rezident publică un anunț; apare în listă.
- [ ] „Trimite pe WhatsApp” deschide un link `wa.me` cu textul anunțului.
- [ ] Ștergi propriul anunț; pe al altcuiva nu poți.

## Cheltuieli și împrumuturi

- [ ] Adaugi o cheltuială împărțită; balanța camerei se actualizează.
- [ ] Notezi o decontare; balanța scade.
- [ ] Ceri un obiect cu împrumut, un vecin răspunde, apoi îl marchezi returnat.

## Telefon și limbă

- [ ] Toate paginile `/dorm` arată bine la 375 px lățime, fără scroll orizontal; butoanele se ating ușor.
- [ ] Același parcurs (login, rezervare, raportare) pe un telefon real.
- [ ] Textele apar în română și în engleză, fără chei lipsă.

## Rezultatul rulării

| Data | Sursa | Cine | Ce nu a mers |
|---|---|---|---|
| _(de completat)_ | | | |
