# lietas
Manas lietas – laika līnija ar lietām, ko lietoju (un kad).

Preview: https://mikslatvis.github.io/lietas/

## Kā tas strādā
- **`data.json`** – visi dati, viena lieta vienā rindā:
  ```json
  {"category":"Fotoaparāts","name":"Fujifilm X-T4","start":"2021-06-04","end":null,"wiki":"Fujifilm X-T4"}
  ```
  - `end: null` nozīmē „joprojām lietoju”.
  - `wiki` (neobligāts) – angļu Wikipedia raksta nosaukums; no tā tiek paņemts **brīvi licencēts** attēls (Wikimedia Commons).
  - `image` (neobligāts) – sava attēla URL, ja Wikipedia nav piemērota attēla.
  - `note` (neobligāts) – piezīme.
- **`app.js`** – laika līnija bez ārējām bibliotēkām (agrāk Google Charts Timeline).
- **`style.css`** – izskats (ir arī tumšais režīms).

## Lietu pievienošana / labošana
1. Lapā spied **+ Pievienot** vai uzklikšķini uz lietas → **Labot**.
2. Izmaiņas saglabājas tikai tavā pārlūkā (parādās dzeltena josla).
3. Spied **Lejupielādēt data.json** un aizstāj failu repozitorijā (GitHub: *Add file → Upload files*), vai labo `data.json` tieši GitHub.

## Lokāli
`fetch()` nestrādā, atverot failu tieši, tāpēc palaid serveri:
```
python3 -m http.server
```
un atver http://localhost:8000
