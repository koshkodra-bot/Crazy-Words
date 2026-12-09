# Crazy Words – Multiplayer-Partyspiel

Ein Partyspiel für den Fernseher, inspiriert vom Gesellschaftsspiel *Crazy Words*:
Der **TV** zeigt eine Tafel mit Begriffen, jedes **Handy** bekommt geheim einen davon plus **3 Vokale und 6 Konsonanten**.
Jedes Wort der Erklärung muss mit einem dieser Buchstaben beginnen – danach raten alle, welche Erklärung zu welchem Begriff gehört.

- 📺 TV-Ansicht mit QR-Code, Spielcode, Begriffstafel, Timer, animierter Auflösung und Rangliste
- 📱 Handy-Ansicht: Buchstaben antippen, Live-Prüfung der Erklärung, Raten per Nummern-Tasten
- 👥 Einzel- und Teammodus, dazu Blitzrunde und Freistil
- ⏸ Host kann starten, pausieren, Zeit beenden, Spieler entfernen, Spiel beenden
- 🔌 Verbindungsabbrüche sind kein Problem: Handys kommen automatisch mit Punktestand zurück
- 🤖 Adminbereich mit Claude-KI: Begriffe & Kategorien erfinden, Schwierigkeit einstufen, Duplikate/ungeeignete Begriffe finden, Spielmodi entwickeln – **alles erst nach deiner Freigabe**
- 💾 Datenbank für Begriffe, Einstellungen und Spielergebnisse (PostgreSQL oder lokale Datei)
- ✅ Getestet mit 4 gleichzeitigen Räumen à 20 Handys

---

## Inhalt

1. [Spielregeln](#spielregeln)
2. [Online stellen ohne Installation (GitHub + Render)](#online-stellen-ohne-installation-github--render)
3. [Datenbank wählen](#datenbank-wählen)
4. [Claude-API-Schlüssel einrichten](#claude-api-schlüssel-einrichten)
5. [Spielabend: so geht's](#spielabend-so-gehts)
6. [Lokal entwickeln (optional)](#lokal-entwickeln-optional)
7. [Architektur](#architektur)
8. [Erweitern: neue Modi, neue KI-Aufgaben](#erweitern)
9. [Tests](#tests)
10. [Umgebungsvariablen](#umgebungsvariablen)

---

## Spielregeln

1. Der TV zeigt eine **Begriffstafel** mit 4–12 nummerierten Begriffen (z. B. «unangenehmes Kind», «Fondue», «Lampenfieber»).
2. Jedes Handy bekommt **geheim** einen Begriff der Tafel und **9 Buchstaben** (3 Vokale, 6 Konsonanten). Bei vielen Spielern kommen Begriffe mehrfach vor.
3. Alle schreiben gleichzeitig eine **Erklärung**: Jedes Wort muss mit einem der eigenen Buchstaben beginnen (Umlaute zählen als Grundvokal: «Ä» = «A»). Im Standard darf jeder Buchstabe nur einmal als Wortanfang dienen.
4. Der TV zeigt alle Erklärungen anonym (A, B, C …). Auf dem Handy ordnet man jeder fremden Erklärung eine **Nummer der Tafel** zu.
5. Die **Auflösung** deckt Karte für Karte auf.

**Punkte**
| Wer | Wofür | Punkte |
|---|---|---|
| Ratende | richtig zugeordnet | +1 |
| Erklärende | pro Person, die richtig rät | +1 |
| Erklärende | alle 9 Buchstaben benutzt | +1 |

**Modi**
| Modus | Besonderheit |
|---|---|
| Klassisch | jede:r für sich, 120 s schreiben / 90 s raten |
| Teamduell | Teamnamen beim Beitreten; Punkte zählen fürs Team; Erklärungen aus dem eigenen Team werden nicht geraten |
| Blitzrunde | 45 s / 45 s, ein Wort reicht |
| Freistil | Buchstaben dürfen mehrfach vorkommen, dafür mind. 4 Wörter |

Alle Zeiten, Runden, Tafelgrösse, Kategorien und Schwierigkeiten sind in der Lobby einstellbar.

---

## Online stellen ohne Installation (GitHub + Render)

Du brauchst **nichts auf deinem Computer zu installieren**. Alles läuft im Browser.

### 1. Code auf GitHub hochladen

1. Konto auf <https://github.com> erstellen (falls noch nicht vorhanden).
2. Oben rechts **+ → New repository**. Name z. B. `crazy-words`, **Private** ist ok, **keine** README anhaken → **Create repository**.
3. Auf der leeren Repository-Seite auf **«uploading an existing file»** klicken.
4. Die ZIP-Datei dieses Projekts entpacken und **den Inhalt des Ordners** (nicht den Ordner selbst) ins Browserfenster ziehen – also `client`, `server`, `shared`, `scripts`, `package.json`, `package-lock.json`, `render.yaml` usw.
   *Tipp:* In Chrome und Edge lassen sich ganze Ordner hineinziehen.
5. Unten **Commit changes** klicken.

> ⚠️ Lade niemals eine `.env`-Datei oder deinen API-Schlüssel auf GitHub. Schlüssel gehören nur in Render (Schritt 2).

### 2. Auf Render veröffentlichen

1. Auf <https://render.com> mit **«Sign in with GitHub»** anmelden und Render Zugriff auf das Repository geben.
2. **New + → Blueprint** wählen und das Repository `crazy-words` auswählen. Render liest die Datei `render.yaml`.
3. Render fragt nach drei Werten:
   - `ADMIN_PASSWORD` – ein Passwort deiner Wahl für `/admin`
   - `ANTHROPIC_API_KEY` – dein Claude-Schlüssel (siehe [unten](#claude-api-schlüssel-einrichten)); kann auch leer bleiben, dann ist nur die KI aus
   - `DATABASE_URL` – siehe [Datenbank wählen](#datenbank-wählen); kann zum Ausprobieren leer bleiben
4. **Apply** klicken. Der erste Build dauert ca. 2–4 Minuten.
5. Danach steht oben eine Adresse wie `https://crazy-words-ab12.onrender.com` – das ist dein Spiel.

**Updates:** Änderst du eine Datei auf GitHub (Stift-Symbol → *Commit changes*), baut Render das Spiel automatisch neu.

**Gratis-Plan beachten:** Ein kostenloser Render-Dienst schläft nach 15 Minuten ohne Besuch ein und braucht dann etwa eine Minute zum Aufwachen. Öffne die Seite deshalb kurz vor dem Spielabend einmal. Während des Spiels bleibt er wach. Für spontane Abende ohne Wartezeit: in Render auf den Plan **Starter** wechseln.

---

## Datenbank wählen

Das Spiel speichert Begriffe, Freigaben, Standard-Einstellungen und Ergebnisse.

| Variante | Einrichtung | Hinweis |
|---|---|---|
| **Keine** (`DATABASE_URL` leer) | nichts zu tun | Daten liegen in einer Datei auf dem Server. Auf Render gehen sie bei jedem Neustart/Update verloren – die Startbegriffe sind danach wieder da, eigene Begriffe nicht. Nur zum Ausprobieren. |
| **Render Postgres (Free)** | Render → New → Postgres → Free → *Create*. Dann **Internal Database URL** kopieren und beim Web-Service unter *Environment* als `DATABASE_URL` eintragen. | Kostenlose Render-Datenbanken laufen **nach 30 Tagen ab**. Danach eine neue anlegen und die Sicherung importieren – oder auf einen bezahlten Plan wechseln. |
| **Externer Postgres-Anbieter** (z. B. Neon, Supabase) | Dort eine Datenbank anlegen, Verbindungsadresse als `DATABASE_URL` eintragen und `DATABASE_SSL` auf `true` setzen. | Ohne Ablaufdatum bei vielen Gratis-Angeboten – Bedingungen des Anbieters prüfen. |

Die Tabellen werden beim ersten Start automatisch angelegt und mit rund 170 Startbegriffen gefüllt.

**Sicherung:** Im Adminbereich unter *Sicherung* eine JSON-Datei herunterladen bzw. wieder importieren. Mach das regelmässig, besonders mit der Gratis-Datenbank von Render.

---

## Claude-API-Schlüssel einrichten

1. Auf <https://console.anthropic.com> anmelden, Zahlungsmethode bzw. Guthaben hinterlegen.
2. **API Keys → Create Key**, Schlüssel kopieren.
3. In Render beim Dienst **Environment → ANTHROPIC_API_KEY** einfügen → *Save changes*. Render startet neu.

Der Schlüssel liegt **nur auf dem Server**. Der Browser spricht ausschliesslich mit deinem eigenen Server (`/api/admin/ai/...`), und nur nach Anmeldung mit dem Admin-Passwort. Pro Minute sind höchstens 20 KI-Anfragen erlaubt.

Standardmodell ist `claude-sonnet-5-5`; mit der Variable `ANTHROPIC_MODEL` lässt es sich ändern.

---

## Spielabend: so geht's

1. Auf dem TV/Laptop die Render-Adresse öffnen → **Spiel erstellen**. Mit ⛶ in den Vollbildmodus.
2. Alle scannen den **QR-Code** (oder öffnen die Adresse und tippen den **4-stelligen Code** ein) und geben einen Namen ein.
3. In der Lobby Modus und Einstellungen wählen → **Los geht's**.
4. Steuerung unten rechts: *Zeit beenden*, *Pause*, *Spiel beenden*; in der Auflösung *Nächste Karte*.
5. Fällt ein Handy aus (Akku, Bildschirmsperre, WLAN), einfach die Seite wieder öffnen – man landet automatisch mit allen Punkten wieder im Spiel.
6. Lädt der TV neu, übernimmt er den laufenden Raum automatisch.

**Adminbereich:** `https://deine-adresse/admin`

| Bereich | Was du dort machst |
|---|---|
| Freigabe | KI-Vorschläge bearbeiten (Text, Kategorie, Stufe) und freigeben oder ablehnen |
| Begriffe | Alle Begriffe filtern, bearbeiten, mehrere auf einmal ändern, von Hand hinzufügen |
| KI-Assistent | Begriffe erfinden · Kategorien vorschlagen · Schwierigkeit einstufen · Duplikate & Ungeeignetes finden · Spielmodi-Brainstorming |
| Spiel-Standards | Voreinstellungen für neue Räume |
| Ergebnisse | Ranglisten vergangener Spiele |
| Sicherung | Export/Import als JSON |

---

## Lokal entwickeln (optional)

Nur nötig, wenn du am Code arbeiten willst. Voraussetzung: [Node.js](https://nodejs.org) ab Version 22.

```bash
npm install
cp .env.example .env      # Werte eintragen (optional)
npm run dev               # Server :3001 + Frontend :5173
```

- TV: <http://localhost:5173/tv>
- Handys im selben WLAN: `http://<IP-deines-Computers>:5173/play` (Vite zeigt die Netzwerkadresse an)
- Ohne `.env` gilt lokal das Admin-Passwort `admin` und die Daten liegen in `./data/`.

Produktionsbuild testen: `npm run build && npm start` → <http://localhost:3001>

---

## Architektur

```
├── shared/              Gemeinsamer Code für Server UND Browser
│   ├── types.ts         Alle Datentypen & Socket-Ereignisse (typsicher)
│   ├── letters.ts       Buchstaben ziehen + Erklärung prüfen (identisch auf Handy & Server)
│   └── modes.ts         Spielmodi als Konfiguration + Standard-Einstellungen
├── server/
│   ├── index.ts         Express + Socket.IO, liefert das gebaute Frontend aus
│   ├── config.ts        Umgebungsvariablen
│   ├── socket.ts        Socket-Ereignisse → Raum-Methoden (mit Eingabeprüfung & Rate-Limit)
│   ├── game/Room.ts     Zustandsautomat eines Spiels: lobby → writing → guessing → reveal → scores → final
│   ├── game/RoomManager.ts  Räume, Codes, Aufräumen verlassener Räume
│   ├── terms.ts         Begriffe: Cache, Zufallsauswahl, Duplikat-Normalisierung
│   ├── db/store.ts      Speicher-Schnittstelle mit PostgreSQL- und JSON-Datei-Variante
│   ├── db/seed.ts       Startbegriffe
│   ├── routes/admin.ts  REST-API für den Adminbereich (Passwort → signiertes Token)
│   └── ai/              Claude-Client + Registry der KI-Aufgaben
├── client/src/
│   ├── pages/Host.tsx   TV-Ansicht
│   ├── pages/Play.tsx   Handy-Ansicht
│   ├── pages/Admin.tsx  Adminbereich (wird nur bei Bedarf geladen)
│   ├── components/ui.tsx  Buchstabensteine, Timer, Avatare, Konfetti
│   └── styles/global.css  Farben & Grundbausteine als CSS-Variablen
└── scripts/             Spiel- und Lasttest
```

**Wichtige Entscheidungen**

- **Server ist die einzige Wahrheit.** Handys und TV schicken nur Absichten («Erklärung abschicken», «Tipp 4 für Karte B»); der Server prüft alles und schickt jedem Gerät seinen eigenen Zustand. Geheime Daten (Begriff, Buchstaben, Autor:innen) bekommt nur, wer sie sehen darf.
- **Gebündeltes Senden:** Mehrere Änderungen innerhalb von 25 ms gehen als ein Update raus – bei 20 Handys bleibt der Datenverkehr klein.
- **Timer mit Server-Zeitstempel:** Geräte rechnen die Restzeit selbst aus, unabhängig von falsch gehenden Uhren. Pause friert die Restzeit ein.
- **Wiederverbinden:** Jedes Handy bekommt beim Beitritt eine geheime Kennung (im Browser gespeichert). Damit kehrt es nach einem Abbruch an seinen Platz zurück. Der TV macht dasselbe mit einem Host-Token.
- **Ein Prozess, eine Adresse:** Frontend und Backend laufen im selben Render-Dienst – keine CORS-Probleme, ein Deploy.
- **Spielräume leben im Arbeitsspeicher**, dauerhafte Daten in der Datenbank. Ein Neustart beendet laufende Spiele (nicht die Begriffe).

---

## Erweitern

### Neuer Spielmodus
In `shared/modes.ts` einen Eintrag zu `MODES` hinzufügen (und die ID im Typ `ModeId` in `shared/types.ts`). Ein Modus besteht aus Name, Beschreibung, Regeln und Voreinstellungen (`writeSeconds`, `letterOnce`, `minWords` …). Er erscheint automatisch in Lobby und Adminbereich.
Braucht der Modus eine neue **Mechanik** (z. B. Joker, Sonderkarten), passiert das in `server/game/Room.ts` – dort ist jede Phase eine eigene Methode (`nextRound`, `startGuessing`, `startReveal` …).

### Neue KI-Aufgabe
In `server/ai/tasks.ts` ein Objekt zur Liste `TASKS` hinzufügen:

```ts
{
  id: 'meine-aufgabe',
  title: 'Titel',
  description: 'Was sie tut',
  async run(input, { claude, terms }) {
    const r = await claude.json<{ ... }>(SYSTEM, 'Prompt …');
    return r; // geht als JSON an den Adminbereich
  },
}
```
Sie ist sofort unter `POST /api/admin/ai/meine-aufgabe` erreichbar; im Adminbereich (`client/src/pages/Admin.tsx`) eine Karte dafür ergänzen.

### Anderer Speicher
`server/db/store.ts` – das Interface `Store` implementieren (z. B. für MongoDB) und in `createStore` einhängen.

---

## Tests

```bash
npm run typecheck                              # TypeScript-Prüfung
npm test                                       # 1 TV + 15 Handys spielen ein ganzes Spiel (Server muss laufen)
MODE=teams PLAYERS=18 npm test                 # Teamduell
ROOMS=4 PLAYERS=20 npm run test:load           # 4 Räume gleichzeitig = 80 Handys
URL=https://deine-adresse.onrender.com npm test   # gegen die Online-Version
```

Der Spieltest prüft Beitritt, Pause/Fortsetzen, Verbindungsabbruch mit Wiederkehr, Ablehnung ungültiger Erklärungen, automatische Phasenwechsel, Auflösung und die Punkteberechnung.

---

## Umgebungsvariablen

| Variable | Pflicht | Bedeutung |
|---|---|---|
| `ADMIN_PASSWORD` | ja (online) | Passwort für `/admin`. Ohne ist der Adminbereich online gesperrt. |
| `ANTHROPIC_API_KEY` | für KI | Schlüssel der Claude API – nur serverseitig |
| `ANTHROPIC_MODEL` | nein | Standard `claude-sonnet-5-5` |
| `SESSION_SECRET` | empfohlen | signiert Admin-Anmeldungen; Render erzeugt ihn automatisch |
| `DATABASE_URL` | empfohlen | PostgreSQL-Adresse; leer = JSON-Datei |
| `DATABASE_SSL` | nein | `true` für externe Anbieter mit SSL-Pflicht |
| `DATA_DIR` | nein | Ordner der JSON-Datei (Standard `./data`) |
| `MAX_PLAYERS` | nein | Handys pro Raum (Standard 24) |
| `PORT` | nein | setzt Render automatisch |

---

*Crazy Words ist ein Fan-Projekt für private Spieleabende und steht in keiner Verbindung zu den Herausgebern des gleichnamigen Gesellschaftsspiels.*
