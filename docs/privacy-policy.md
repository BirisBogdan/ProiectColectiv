# Politica de confidențialitate UBB Campus

**Versiunea: 2026-12** (aceeași cu `current_policy_version()` din migrația `consents`; când se schimbă textul, se schimbă amândouă, iar toată lumea acceptă din nou).

> **Înainte de pilot (TODO-61):** textul îl citește cineva din echipă care nu l-a scris. Locurile marcate **[de completat]** depind de întrebări încă deschise (OQ-3: cine e administratorul căminului; unde e găzduit proiectul Supabase de producție). Secțiunea „Cum îți ștergi datele” descrie ce trebuie să facă TODO-62: se verifică față de funcția reală când e gata.

UBB Campus este o aplicație făcută de studenți pentru studenții Universității Babeș-Bolyai. Aici scrie ce date ținem despre tine, de ce, cine le vede, cât timp le păstrăm și cum le ștergi.

## Cine răspunde de date

Echipa UBB Campus: **[de completat: numele echipei și adresa de contact]**. Pentru orice întrebare despre datele tale, sau ca să ceri o copie a lor, scrie-ne la adresa de mai sus.

## Ce date ținem și de ce

| Ce                                                           | De ce                                                                                                      | Cine vede                                                                                                                             |
| ------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| Adresa ta `@stud.ubbcluj.ro`                                 | Ca să intri în cont cu un cod primit pe email și ca să știm că ești student UBB                            | Doar tu și echipa, din baza de date. Nu apare nicăieri în aplicație                                                                   |
| Numele afișat (partea de dinainte de `@` din email)          | Ca să te recunoască vecinii la anunțuri, împrumuturi și cheltuieli                                         | Ceilalți locatari din căminul tău                                                                                                     |
| Check-in-urile în sălile de studiu                           | Ca să se vadă câți oameni sunt într-o sală                                                                 | Doar numărul de persoane, nu cine. Un check-in expiră după 2 ore                                                                      |
| Rapoartele despre săli („e ocupată”, „nu merge proiectorul”) | Ca să corectăm statusul sălii                                                                              | Rapoartele recente, fără numele tău                                                                                                   |
| Căminul și camera ta                                         | Ca să poți rezerva la spălătorie și să vezi informațiile căminului tău                                     | Colegii de cameră și administratorul căminului                                                                                        |
| Rezervările la spălătorie                                    | Ca să nu se suprapună două rezervări și ca să primești reminderul pe email                                 | Tu. Ceilalți văd doar că slotul e ocupat, nu de cine                                                                                  |
| Problemele raportate la mașinile de spălat                   | Ca administratorul să afle că o mașină e defectă                                                           | Tu și administratorul căminului                                                                                                       |
| Raportările către administrație, cu poza (dacă pui una)      | Ca administratorul să repare problema. Poza e curățată de datele EXIF (locație, telefon) înainte de upload | Tu și administratorul căminului, care primește și un email cu raportul și numele tău afișat. Emailul tău nu e trimis                  |
| Anunțurile pe care le postezi                                | Ca să le vadă vecinii                                                                                      | Locatarii căminului tău, cu numele tău afișat                                                                                         |
| Cheltuielile și decontările din cameră                       | Ca să știți cine cui datorează. Aplicația doar notează: banii nu trec prin ea                              | Colegii tăi de cameră                                                                                                                 |
| Cererile de împrumut                                         | Ca să găsești pe cineva care are obiectul                                                                  | Cererile deschise: căminul, cu numele tău afișat. După ce cineva se oferă: doar voi doi, fiecare vede camera celuilalt pentru predare |
| Acceptarea acestei politici (versiunea și ora)               | Ca să putem dovedi că ți-ai dat acordul                                                                    | Doar tu                                                                                                                               |

Nu vindem datele și nu le folosim pentru reclame. Nu ținem date de plată.

## Pe ce temei

Pe baza **consimțământului** tău (art. 6 alin. (1) lit. a din GDPR), pe care îl dai când accepți această politică. Fără el poți folosi în continuare partea publică (sălile libere), dar nu poți scrie date noi în modulul de cămin.

Îți poți retrage consimțământul oricând, ștergându-ți contul (mai jos).

## Cine mai primește datele

Folosim câțiva furnizori, doar ca aplicația să funcționeze:

- **Supabase**: baza de date, autentificarea și stocarea pozelor. Regiunea: **[de completat]**;
- **Resend**: trimite emailurile (codul de login, reminderul de la spălătorie, raportul către administrator);
- **Vercel**: găzduiește site-ul.

## Cât timp păstrăm datele

- **Cât timp ai cont**, în general. Unele lucruri dispar mai devreme din aplicație: un check-in după 2 ore, un anunț la expirare (cel mult 30 de zile), o cerere de împrumut deschisă după 3 zile.
- **Când pleci din cameră**, cheltuielile tale rămân vizibile colegilor, ca o datorie să nu dispară odată cu mutarea.
- **Când îți ștergi contul**, ștergem sau anonimizăm datele tale din toate tabelele (vezi mai jos).

## Cum îți ștergi datele

Din aplicație: **Contul meu → „Șterge-mi contul”** (TODO-62, TODO-65). Ștergerea:

- îți șterge contul, numele afișat, acceptările acestei politici, check-in-urile, rezervările, raportările și pozele lor, anunțurile și cererile de împrumut;
- la cheltuielile comune, păstrează suma (ca balanța colegilor să rămână corectă), dar fără numele tău;
- nu se poate anula.

Până când butonul există în aplicație, ne poți scrie la adresa de contact și ștergem noi datele.

## Drepturile tale

Ai dreptul să afli ce date ținem despre tine, să le corectezi, să le ștergi, să le primești într-un format pe care îl poți folosi și să te plângi la Autoritatea Națională de Supraveghere a Prelucrării Datelor cu Caracter Personal (ANSPDCP, dataprotection.ro).

## Când se schimbă politica

Dacă schimbăm textul, crește versiunea, iar aplicația îți cere să o accepți din nou înainte să scrii date noi. Versiunile vechi rămân în istoricul acestui fișier.
