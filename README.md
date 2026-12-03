# Betflag RTP Lab · Free Edition (senza abbonamenti)

**Versione totalmente statica per GitHub Pages**, con un raccoltitore Playwright eseguito da GitHub Actions (cloud) e archivio JSON nel repository. L'utente non deve installare nulla sul Mac e non deve tenere acceso il Mac durante un'esecuzione sul cloud.

## Stato reale della consegna

- **Incluso e verificabile localmente:** sito responsive, storico per provider e periodo, filtri, esportazione CSV, pipeline GitHub Actions, archivio append-only, controlli qualità ed errori. I file `data/latest.json` e `data/index.json` partono vuoti: **nessun dato reale inventato**.
- **Non ancora verificato contro Betflag live:** l'estrattore Playwright e la compatibilità effettiva dei selettori. Potrebbe richiedere modifiche dopo il primo test sul servizio. L'accesso automatizzato può essere limitato dal sito; il programma non aggira CAPTCHA/403/429.
- **Non ancora pubblicato:** il pacchetto non è un URL funzionante. Occorre creare un proprio repository GitHub e attivare GitHub Pages. L'utente non deve acquistare hosting. Controllare comunque le condizioni e i limiti gratuiti correnti di GitHub.
- **Compromesso privacy:** GitHub Pages rende il **sito e i dati RTP pubblici**. Questa versione non contiene un login protetto. Non caricare dati personali, credenziali, scommesse o dati dei bonus effettivamente usati da persone.

## Pubblicazione 100% via browser, senza Terminale sul Mac

1. Accedi al tuo account su [GitHub](https://github.com/) (è necessario un account gratuito).
2. Crea un repository **pubblico** chiamato, per esempio, `betflag-rtp-lab`. Non creare un repository privato pensando di ottenere un sito privato su GitHub Pages gratuito.
3. Nel repository usa **Add file → Upload files** e trascina **il contenuto della cartella** `Betflag_RTP_Lab_Free/` (inclusa la cartella nascosta `.github/workflows/rtp.yml`). Se l'interfaccia non permette di caricare la cartella nascosta, crea `.github/workflows/rtp.yml` con **Add file → Create new file** e incolla il contenuto dal pacchetto. Conserva la stessa struttura delle directory.
4. Apri **Settings → Actions → General → Workflow permissions** e seleziona **Read and write permissions** se necessario (il workflow deve poter salvare gli snapshot nel repository).
5. Apri **Settings → Pages → Build and deployment → Source: GitHub Actions**.
6. Apri **Actions → Acquisizione RTP e pubblicazione sito → Run workflow**. Lascia `3 OAKS` e le date vuote per prendere quelle proposte dal sito. Il workflow tenta il primo test reale e, anche se fallisce, conserva un resoconto di errore nel sito pubblicato.
7. Torna in **Settings → Pages** per leggere l'URL, che sarà simile a `https://TUO-ACCOUNT.github.io/betflag-rtp-lab/`. Il sito potrebbe apparire pochi minuti dopo la conclusione del workflow; non è un tempo garantito.
8. Quando il test **3 OAKS** è convalidato confrontando tutte le righe con Betflag, avvia nuovamente **Run workflow**, cancellando il contenuto del campo provider per selezionare **tutti** i provider. Se la pagina consente intervalli specifici, puoi immetterli nei campi `AAAA-MM-GG`.

> Nota: l'interfaccia del sito mostra un link **Aggiorna via GitHub** che apre la pagina del workflow. Il sito statico non lancia da solo scansioni dal browser; l'azione deve essere avviata su GitHub.

## Frequenza e aggiornamenti

La raccolta **giornaliera** è configurata in `.github/workflows/rtp.yml`, alle **07:17 UTC** (08:17 in Italia con ora solare; 09:17 con ora legale). Gli orari di GitHub Actions sono *best effort*: possono subire ritardi o singole esecuzioni saltate.

- **Esecuzioni automatiche:** senza parametro provider, il programma legge dal menu Betflag l'elenco completo dei provider disponibili, poi seleziona ciascuno e raccoglie tutte le righe che riesce a verificare nell'intervallo esposto dal sito. Non assume un numero fisso di slot. Per prudenza impone un limite di sicurezza di 250 pagine per provider e marca come incompleti i risultati che non è riuscito a convalidare.
- **Test manuale iniziale:** da Actions → *Acquisizione RTP e pubblicazione sito* → *Run workflow*, il parametro predefinito è *3 OAKS*; questo permette di confrontare le righe e le date con l'interfaccia ufficiale. Per provare manualmente tutti i provider bisogna svuotare il campo provider.
- **Salvataggio:** ogni esecuzione produce `data/snapshots/`, aggiorna `data/index.json` e mantiene in `data/latest.json` gli ultimi risultati utilizzabili per provider. Un errore non cancella l'ultimo snapshot valido. La dashboard indica gli errori e i dati non verificati.
- **Pubblicazione:** per vedere il sito apri Settings → Pages → Build and deployment → Source = GitHub Actions. L'indirizzo, una volta pubblicato, sarà `https://giuseppebava78-beep.github.io/betflag-rtp-lab/`.
- **Limitazione sostanziale:** al 3 dicembre 2026 la prima prova cloud NON ha dimostrato la riuscita della lettura della tabella Betflag. Il problema iniziale era la compatibilità Ubuntu 26.04 / Playwright; il workflow è stato corretto in Ubuntu 24.04, ma il recupero dei dati dal sito va ancora collaudato. Non è lecito affermare che tutti i provider vengano aggiornati finché i log e i conteggi non lo dimostrano.

Le tabelle disponibili per circa tre mesi sono **finestre aggregate**: uno snapshot giornaliero dello stesso intervallo mobile non equivale all'RTP delle sole 24 ore. Gli snapshot successivi consentono confronti nel tempo, ma non ricostruiscono automaticamente periodi più vecchi non disponibili dal sito. Nessun RTP osservato garantisce vincite future.

## Dati e dashboard

- `data/latest.json`: ultimo snapshot **utilizzabile per provider**, mantenuto se una scansione successiva fallisce. Include intervallo e stato qualità.
- `data/index.json`: indice delle acquisizioni, provider tentati, righe ed errori.
- `data/snapshots/YYYYMMDDTHHMMSSZ-id.json`: risultati integri di ogni acquisizione, anche se fallita.
- `data/contributions.json`: regole di contribuzione al rollover da aggiungere **solo** se confermate con una pagina pubblica e periodo di validità.

Le dashboard non devono presentare RTP osservato alto/basso come predizione di vincite o di conversione bonus. Nessun dato di scommesse reali o di conti personali viene memorizzato.

## Come integrare regole di contribuzione (solo pubbliche)

Modifica `data/contributions.json` dal browser GitHub, nel campo `items`:

```json
{
  "schema_version": 1,
  "items": [
    {
      "provider": "NOME EFFETTIVO DEL PROVIDER",
      "contribution_pct": 100,
      "bonus": "NOME BONUS VERIFICATO",
      "validity": "PERIODO VERIFICATO",
      "source_url": "https://URL-DELLA-FONTE-UFFICIALE"
    }
  ]
}
```

L'esempio serve **solo a mostrare il formato**: i valori non sono dati di Betflag, non copiarli senza verifica. Riavvia il workflow per aggiornare la pubblicazione.

## Limitazioni della versione gratuita

1. **Sito e dati pubblici**; login privato non incluso.
2. **File JSON come archivio**, niente PostgreSQL a pagamento. Con tantissime acquisizioni lo storico crescerà nel repository e richiederà rotazione/archiviazione in futuro.
3. **Automazione nel cloud a esecuzione**, non un server permanente. La navigazione automatica può fallire su datacenter, blocchi o variazioni del sito e non va aggirata.
4. **RTP storici solo entro le finestre effettivamente consultabili** al momento della raccolta; non possiamo ricostruire periodi passati non pubblicati.
5. Non è stato eseguito il collaudo pubblico del DOM Betflag in questo ambiente; l'esito del workflow è documentato e ispezionabile.

## Test sorgente

In un ambiente tecnico Python con `pytest` si possono eseguire `python -m pytest -q`. I test sono sintetici e non entrano nel dataset pubblico. **Non è necessario per usare il sito.**
