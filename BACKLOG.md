# Werklijst orbit

## Gebouwd in de nachtrun van 13 december 2026

- Duimpjes, profielen per video en de pagina "clips".
- Schatting van de verschuiving (SponsorBlock en lengte); kleine afwijkingen inhalen zonder te springen.
- Visuals met tunnels en lasers op de beat.
- Telefoonversie: meedoen, wachtlijst, stemmen, hoofdtelefoon.
- Direct op tv.
- Debugstand (toets D).

## Nog uit te proberen

**Op Windows** (niets hiervan is daar gedraaid)
- Installeren, Spotify uitlezen en bedienen, albumhoes, geluid voor de visuals.
- Synchroniseren op geluid (vinkje bij instellingen, staat uit; werkte op de Mac bij één nummer).
- Telefoonversie over de wifi: firewallmelding, juiste netwerkadres.
- Snelheid van de visuals naast een clip op een eenvoudige pc.

**Met een echte telefoon**
- Scannen, toetsenbord, iPhone en Android.

## Nog niet gebouwd

- Verschuiving via songtekst en ondertitels. De code staat in `lib/sync-estimate.js`, maar staat uit: alleen op nepdata
  getest, en YouTube weigert reeksen ondertitelverzoeken. Aanzetten om te proberen: `ORBIT_LYRICS=1 npm start`.
- Vooruit werken aan het volgende nummer: daarvoor is een koppeling met je Spotify-account (Premium) nodig.
- Profielen meenemen van de Mac naar de Windows-pc (kan nu door `profiles.json` te kopiëren).

## Echte app met updates via GitHub

- Inpakken met `electron-builder`: `orbit.app` voor Mac, en voor Windows een installatiebestand (plus eventueel een
  versie zonder installatie). Eigen icoon; geen terminal of Node.js nodig.
- Code in een privé GitHub-repository. De apps als release in een tweede, openbare repository, automatisch gebouwd
  voor Mac en Windows. Geen toegangssleutel in de app.
- orbit kijkt bij het starten of er een nieuwere versie is. Windows (geïnstalleerd) werkt vanzelf bij. Mac meldt
  "nieuwe versie" en je vervangt de app zelf; vanzelf kan alleen met een Apple-certificaat (99 dollar per jaar).
- Niet ondertekend: Windows toont de eerste keer waarschijnlijk "Windows heeft uw pc beschermd".
- Nodig: een GitHub-account, zelf inloggen, `gh` installeren; de projectmap is nog geen git-repository.
- Let op bij inpakken: macOS-toestemmingsteksten voor geluid en Spotify, en het PowerShell-script moet buiten het
  ingepakte archief blijven. Daarna op Windows testen.

## Voor vannacht (14 december)

**Gedaan in de nacht van 14 december.** Uitkomsten:
- Synchronisatie: 29 runs; 27 van 28 nummers met een clip zeker, herhalingen binnen 0,03 s. De schatting zat bij
  9 van 27 meer dan 0,3 s mis (2 keer 14 s). Meetstuk van 25 naar 15 s: mediaan 61 → 41 s, niets fout in de
  nagespeelde opnames. Synchroniseren op geluid staat nu standaard aan.
- Songtekst-methode opnieuw getoetst: niet duidelijk beter dan SponsorBlock, blijft uit.
- Kick en snare (renderer/drum-hits.js), vergeleken met een analyse achteraf (geen handtelling):
  kick 84% gevonden / 82% raak (oude aanpak op 5 nummers: 46% gevonden), snare 85% / 87%.
- Ambilight, site en foto's delen, plusscherm, zoeken en wachtlijst: gebouwd, met nagebootste Spotify getest.

Nog te proberen met het echte account en op de pc:
- Opnieuw koppelen, dan een aanvraag vanaf telefoon en tv echt in Spotify zien spelen.
- Foto's en site delen met een echte telefoon; synchronisatie en geluid op Windows.
- Bij sommige clips (Hungry Like the Wolf, Heaven) loopt de verschuiving langzaam 0,2 tot 0,3 s op.

### Site delen vanaf de telefoon (akkoord)
- Telefoonpagina: veld "zet op tv" voor gasten en hoofdtelefoon; link plakken.
- Opent meteen in "direct op tv", zonder goedkeuring, met "gedeeld door <naam>".
- Per gast 1 link per 2 minuten; de nieuwste wint. De muziek speelt door.
- Hoofdtelefoon: "weg" (haalt de site van de tv), "gasten mogen delen" aan/uit, en per gast blokkeren.
- Adressen in het thuisnetwerk blijven geweigerd (bestaande controle in lib/web-screen.js).
- Bekend: een cookiemelding moet op de computer weggeklikt worden.

### Synchronisatie van muziek en clip verbeteren (akkoord)
- Geluidssync meten en fijnslijpen in ongeveer 30 runs, op verschillende nummers met een bewegende clip.
  Per run vastleggen: gevonden verschuiving, zekerheid, tijd tot resultaat, mislukt of niet.
- Controleren of een gemeten waarde klopt: hetzelfde nummer meer dan eens meten en de uitkomsten vergelijken.
- Betrouwbaar gebleken? Dan "clips op geluid synchroniseren" standaard aanzetten.
- Songtekst-methode (nu alleen met ORBIT_LYRICS=1) opnieuw testen als voorwerk voor het volgende nummer.
- Testnummers: scripts/sync-tracks.json (28 populaire nummers met officiële clip; bij 13 staat de Spotify-id,
  nog niet afgespeeld). Nummers zonder id via doorklikken door een populaire afspeellijst.
- Akkoord (14 december): Spotify op deze Mac mag voor deze metingen bediend worden (nummers starten en doorklikken).

### Foto's van de telefoon op tv
- Gasten (en de hoofdtelefoon) kiezen op hun telefoon een paar foto's; op de tv opent een fotoviewer.
- Wie ze erop zette, swipet op de eigen telefoon door de set en drukt op "klaar": dan gaat de viewer weg.
- De hoofdtelefoon kan ook op "klaar" drukken en de foto's weghalen.
- Hoofdtelefoon: "foto's delen" aan/uit, net als bij site delen (samen met blokkeren per gast).
- Voorstel, pas aan als het anders moet: hooguit 10 foto's per keer, op de telefoon verkleind, alleen in het
  geheugen (niets op schijf, weg na "klaar"), en vanzelf weg na 10 minuten zonder swipen. De muziek speelt door.

Ontwerp van de fotoviewer: borden FotoViewer (tv) en TelPlusBladeren (telefoon).

### Spotify zoeken, plusscherm en wachtlijst (akkoord)
Ontwerp: artifact "orbit — schermontwerp", borden TelPlus*, SpotifyZoek en Wachtlijst.
- Plus op de telefoon: eerst één Spotify-zoekveld; daaronder "iets anders": youtube-link, website, foto's.
  Een geplakte link wordt vanzelf herkend. Zoeken via YouTube blijft als Spotify niet gekoppeld is.
- Orbit zelf: zoeken op Spotify met "hierna" en "nu", en een wachtlijst met de aanvragen
  (wie, stemmen, omhoog, weg) en daaronder wat Spotify daarna speelt.
- Aanvragen blijven in de lijst van orbit; pas zo'n 20 s voor het einde gaat nummer 1 naar Spotify.
- Eerst controleren of Spotify een persoonlijke app nog in de wachtrij laat zetten.
- Vraagt een extra toestemming (afspelen bedienen): daarna één keer opnieuw koppelen, door de gebruiker.

### Ambilight: visuals nemen de kleur van de clip over (akkoord)
- Aan/uit-instelling in het menu "visuals"; werkt alleen terwijl een clip in beeld is, anders de gewone kleuren.
- De kleur loopt vloeiend mee met de clip; donkere of grijze beelden vallen terug op de gewone kleuren.
- De speler zelf is niet uit te lezen: kleur halen uit kleine schermfoto's van het clipvlak (zoals de
  bewegingscontrole). Meten wat dat kost aan beeldsnelheid. Ook voor de MilkDrop-laag bekijken.

### Visuals van orbit beter op de muziek laten reageren (akkoord)
- Klacht: het lijkt nu maar wat te doen; kick en snare moeten duidelijk zichtbaar zijn.
- Eerst uitzoeken hoe MilkDrop (Butterchurn) dit doet: bas, midden en hoog ten opzichte van een lopend gemiddelde.
- Kick en snare apart herkennen (eigen frequentiebanden), elk met een eigen, herkenbare reactie in beeld.
- Meten op echte nummers: hoeveel slagen worden gevonden, hoeveel valse, en hoe groot is de vertraging.
  Ook kijken of het geluid echt binnenkomt (systeemgeluid) en niet op nagebootst staat.

## Weetjes en gedeelde database (besproken 14 december, nog niet gebouwd)

### Weetjes over band, album en nummer (akkoord)
- Kaartje links, met en zonder clip: één weetje tegelijk, ongeveer 20 s, elke 40 s; niet in de eerste
  seconden en niet tijdens "hierna". Uit te zetten bij de instellingen.
- Bron: Wikipedia/Wikidata, artiest eerst via MusicBrainz vinden (namen als Korn of Blur zijn dubbelzinnig).
  Ook het juiste nummer- en albumartikel zoeken: alleen op titel mist soms (Basket Case).
- Claude Haiku maakt er in het Nederlands een korte bio en weetjes van (Top 2000-stijl), alleen uit de brontekst.
  Vaste zinnetjes uit de gegevens als terugval zonder sleutel, tegoed of verbinding.
- Eén keer maken per band/album/nummer, bewaren, en voor het volgende nummer vooraf ophalen.
- Een fout weetje moet te verwijderen zijn. Bronvermelding (Wikipedia, CC BY-SA) op het kaartje.
- Eerst Haiku toetsen op een handvol bands; eerst een voorbeeld van het kaartje in het schermontwerp.

### Taal
- Instelbare taal voor de weetjes, standaard Nederlands. Opslaan per taal; een andere taal wordt pas
  gemaakt als iemand hem gebruikt.
- Voorlopig alleen de weetjes; de rest van tv en telefoon blijft Nederlands. Wel niet vastzetten: de taal is
  overal een gegeven (database, opdracht aan Haiku, bron-Wikipedia), en de vaste teksten van het kaartje
  (kopjes, terugvalzinnen) staan per taal op één plek, zodat Engels later alleen een vertaling is.

### Soorten weetjes en afwisseling (voorstel)
- Band: ontstaan, de naam, leden en wisselingen, eerder of ernaast gedaan, link met Nederland, prijzen en
  records, anekdote.
- Album: opnames en producer, titel en hoes, succes, iets verstopts.
- Nummer: waar het over gaat of hoe het ontstond, gastmuzikanten en samples, hitlijsten (ook Top 2000),
  de videoclip, gebruik in film, game of reclame, covers.
- Elk weetje krijgt niveau (band, album, nummer), soort en taal. Per nummer mengen, niet twee keer
  dezelfde soort na elkaar, niet herhalen op één avond, minst getoonde eerst. Wat getoond is lokaal bijhouden.

### Vooraf vullen (wens)
- Een script in `server/` dat 's nachts weetjes maakt voor veel beluisterde artiesten, via de Batch API
  (halve prijs), met een maximum bedrag per run, hervatbaar en zonder dubbel werk.
- Artiestenlijst: eigen lijst of afspeellijsten; Spotify "top artiesten" vraagt een extra toestemming
  (nog nakijken).

### Gedeelde database: Cloudflare Worker met D1 (akkoord)
- Bevat bio's, weetjes en clipprofielen (clip, punten, verschuiving). Geen persoonlijke sleutels of wachtwoorden.
- De Anthropic-sleutel staat als geheim in de Worker, niet op de pc's. Orbit houdt een lokale kopie.
- Orbit kent alleen een adres en een toegangscode, zodat de opslag later ergens anders kan staan.

### Delen met vrienden (voorstel, nog niet besproken)
- Eigen toegangscode per vriend, in te trekken; lezen uit de database is goedkoop, nieuwe weetjes laten
  maken krijgt een daglimiet per code en een totale limiet.
- Kostenrem bij Anthropic: eigen workspace met limiet, automatisch bijkopen uit.
- Of de vriend zet een eigen Worker met eigen sleutel op en vult zijn eigen adres in.

## Karaoke (gebouwd 14 december)
- Regels van LRCLIB links naast de clip, meelopend met het nummer (of met de clip als die het geluid geeft).
  Keuze bij instellingen onder **infopaneel**: weetjes, karaoke of uit.
- Geen tekst gevonden: korte melding, daarna niets. Teksten alleen live ophalen, niet in de gedeelde database.
- Nog niet gebouwd: de tekst met de hand bijschuiven; karaoke kiezen vanaf de telefoon van de host;
  karaoke bij een clip op volledig scherm.
