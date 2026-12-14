# orbit

Een feestscherm met visuals en YouTube-clips bij wat Spotify speelt. orbit draait op dezelfde Windows-pc als Spotify.

## Wat je nodig hebt

- Windows 10 (versie 1809 of nieuwer) of Windows 11.
- De Spotify-app voor Windows (van spotify.com of uit de Microsoft Store). Spotify in de browser wordt niet herkend.
- **Node.js 24 LTS** (24.18 of nieuwer). Ga naar https://nodejs.org, kies bij het downloaden versie 24 (niet zomaar de nieuwste) en neem het Windows-installatiebestand (.msi). De standaardkeuzes zijn goed.
- Internet: voor de eerste keer starten en tijdens het feest voor de clips.

## De map op de pc zetten

1. Kopieer de map `orbit` naar de Windows-pc, bijvoorbeeld met een USB-stick of als zip-bestand.
2. Kopieer de map `client/node_modules` **niet** mee. Die hoort bij de computer waarop hij gemaakt is; Windows haalt zijn eigen versie op.
3. Een zip-bestand moet je eerst uitpakken (rechtsklik, "Alles uitpakken"). Zet de map op de pc zelf, bijvoorbeeld in Documenten.

## Starten

1. Start Spotify en zet een nummer aan.
2. Open de map `client` en dubbelklik op `start-windows.bat`.
3. De eerste keer worden onderdelen gedownload. Dat kan een paar minuten duren. Doe dit dus vóór het feest.
4. Klik op **start de avond**. Het scherm gaat op volledig scherm.

Laat het zwarte venster open staan zolang orbit draait. Afsluiten doe je met Alt+F4 in het orbit-scherm.

Staat er op het startscherm "spotify niet gevonden"? Zet een nummer aan in Spotify; orbit kijkt de eerste twintig seconden nog of het verschijnt.

## Meldingen die je kunt krijgen

- **"Windows heeft uw pc beschermd"** of **"Bestand openen - beveiligingswaarschuwing"** bij het starten van `start-windows.bat`. Dit kan als de map van internet of uit een zip komt. Kies "Meer informatie" en dan "Toch uitvoeren", of "Uitvoeren". Doe dit alleen als je weet waar de map vandaan komt.
- **Toestemming bij het installeren van Node.js**: Windows vraagt of het installatieprogramma wijzigingen mag aanbrengen.
- **Firewall**: zodra je **meedoen** opent, start orbit een kleine webserver voor de telefoons. Windows kan dan vragen of dat mag; sta het alleen toe voor privénetwerken (je thuiswifi).
- **Microfoon**: alleen als je bij de instellingen "microfoon" kiest. Werkt die niet, controleer dan in de Windows-instellingen bij Privacy of apps de microfoon mogen gebruiken.
- **PowerShell**: orbit leest Spotify uit met een klein PowerShell-script op de achtergrond. Op een werk- of schoolpc met strenge beveiliging kan dat geblokkeerd zijn; dan wordt Spotify niet gevonden.

## Bediening

| Wat | Wat er gebeurt |
| --- | --- |
| `F` | Volledig scherm aan of uit (ook de knop "volledig scherm"). |
| `N` | Een andere clip bij hetzelfde nummer (ook de knop "andere clip"). |
| Pijl rechts / links | De clip een halve seconde vooruit of achteruit schuiven, als beeld en muziek niet gelijk lopen. Dit wordt per nummer onthouden. Het werkt alleen bij clips die orbit als hetzelfde nummer herkent. |
| `Shift` + pijltje | De clip in sprongen van 5 seconden verschuiven, voor lange intro's. |
| Tijdbalk onderaan | Klik of sleep om in het nummer te spoelen; de clip gaat mee. |
| Knoppen rechtsonder | Vorige nummer, pauze of afspelen, volgende nummer. Ze verschijnen als je de muis beweegt, net als de knoppen onder de clip. |
| **clip groot** (onder de clip) of `G` | De clip over het hele scherm; titels en knoppen zie je als je de muis beweegt. **clip klein**, `G` of `Escape` zet hem terug. |
| **alleen visuals** (onder de clip) | Bij dit nummer geen clip, alleen de visuals. Vink **ook de volgende keer** aan om dat te onthouden; **clip weer tonen** draait het terug. |
| Icoontje onderin | Wat er speelt: muzieknoot, pauze, clip zoeken, geen clip, geluid van de clip, wachtlijst of alleen visuals. Wijs het aan voor de uitleg. |
| `Escape` | Het menu of het geopende scherm sluiten. |
| `D` | Debugstand aan of uit: wat orbit op de achtergrond doet (ook **debug** in het menu). |
| Duim omhoog / omlaag | Klopt deze clip bij het nummer? Omlaag: nooit meer. Omhoog: voortaan eerst. |
| Klik op de clip, of op **naar de clip** | Het geluid komt van de clip en Spotify pauzeert. Is de clip afgelopen, dan gaat Spotify verder met het volgende nummer. Klik nog een keer, of op **terug naar spotify**, om eerder terug te gaan. |
| "terug naar spotify" | Spotify speelt weer. Is de clip afgelopen, dan gaat Spotify vanzelf naar het volgende nummer. |


Als je de muis even niet beweegt, verdwijnen de knoppen en de muisaanwijzer.

### Het menu (klik op het logo linksboven)

- **toon wifi-qr**: een QR-code waarmee gasten op de wifi komen. Vul eerst bij "instellingen" de naam en het wachtwoord van je netwerk in.
- **zoek een nummer**: zoeken op het tv-scherm, met **hierna** (achteraan de wachtlijst) of **nu**.
- **wachtlijst**: wat er aangevraagd is, door wie en met hoeveel stemmen; een nummer naar voren halen of weghalen, en daaronder wat Spotify daarna speelt.
- **meedoen**: een QR-code waarmee gasten op hun telefoon nummers aanvragen en erop stemmen (hooguit 2 wachtende nummers per persoon). Met **hoofdtelefoon** krijg je een aparte code waarmee één telefoon ook nummers kan verwijderen, overslaan, clips beoordelen en gelijkzetten. Laat die niet aan iedereen zien. Is Spotify gekoppeld met toestemming om te bedienen, dan zoeken de telefoons in Spotify en gaat een aanvraag ongeveer 25 seconden voor het einde van het nummer in de wachtrij van Spotify. Een geplakte YouTube-link speelt orbit zelf af; Spotify wacht zolang. Zonder die koppeling zoeken de telefoons op YouTube.
- **direct op tv**: een website of YouTube-video op het scherm om samen te kijken. De muziek speelt door; er zit een knop om haar te pauzeren.
- **clips**: alle beoordeelde en verschoven clips, om te corrigeren of te wissen. Bij elke clip staat de YouTube-link: die kun je kopiëren of bekijken, en je kunt de omschrijving openen.
- **visuals**: de orbit visualiser en MilkDrop (de visuals van Winamp, via Butterchurn) aan of uit zetten, elk met eigen schuiven. De kick geeft een ring en een schok, de snare een witte streep dwars door het beeld. Met **kleur uit de videoclip** (ambilight) nemen de visuals de kleur van de clip over. Met **automatisch afwisselen** laat orbit om en om een van de twee zien: hij wisselt bij een nieuw nummer of een drop, en anders na drie keer de ingestelde tijd. Staat er een clip in beeld, dan blijft de orbit visualiser ernaast draaien en komt MilkDrop er alleen achter. Bij MilkDrop kies je zelf een patroon, of laat je ze (al dan niet willekeurig) wisselen. MilkDrop is een proef en staat standaard uit; het ligt als laag achter de orbit visualiser en verschijnt alleen als orbit echt geluid hoort. MilkDrop kan flitsen; met "minder beweging" in je systeeminstellingen blijft het weg.
- **vanavond**: de nummers die gespeeld zijn. Tot 6 uur 's ochtends telt het als dezelfde avond.
- **instellingen**: wifi-netwerk, wachtwoord, of het wachtwoord ook als tekst op tv staat, en waar de visuals op reageren (wat de pc afspeelt, de microfoon, of nagebootst).

### Delen op de tv vanaf de telefoon

Achter de plusknop staat onder **iets anders**:

- **website**: plak een adres; de pagina opent meteen op de tv, met "gedeeld door <naam>". Eén per gast per twee minuten, de nieuwste wint. Adressen in het thuisnetwerk kunnen niet. Een cookiemelding klik je op de computer weg.
- **foto's**: maximaal 10. Ze worden op de telefoon verkleind, staan alleen in het geheugen, en wie ze deelt bladert op zijn telefoon en drukt op **klaar**. Na 10 minuten niets doen gaan ze vanzelf weg.

De hoofdtelefoon kan alles weghalen, delen voor gasten uitzetten en één gast blokkeren. Op de tv sluit **sluit** of Esc.

### Welke clip eerst komt

Elke clip van een nummer heeft punten. De zoekuitslag geeft de start (officiële clip, eigen kanaal en dezelfde lengte tellen mee, een stilstaand beeld telt af), daarna telt wat je ermee doet:

| Wat | Punten |
|---|---|
| Duim omhoog | +10 |
| Nummer (bijna) helemaal afgespeeld met de clip in beeld | +5 |
| "naar de clip" (met geluid bekeken) | +4 |
| Weggedrukt met "andere clip" | -4 |
| Duim omlaag | komt nooit meer bij dit nummer |

### Niet opnieuw zoeken

Een clip die zich bewezen heeft (duim omhoog, punten door kijken, of op het gehoor of met de hand gelijkgezet) wordt bij dat nummer direct weer gestart, met dezelfde verschuiving, zonder te zoeken. orbit controleert eerst of de video nog bestaat. Is hij weg of mag hij niet meer elders afspelen, dan zoekt hij opnieuw. Met "andere clip" zoekt hij ook opnieuw.

Een clip van het nummer zelf gaat altijd voor een ander nummer van de artiest. De punten staan in de lijst bij "clips".

### Volgende nummer in beeld

In de laatste 15 seconden schuift onderin het volgende nummer in beeld; begint het, dan duwt het het oude weg. orbit kent het volgende nummer alleen met een gekoppelde Spotify (zie hieronder), uit de wachtlijst van de telefoons of in de demo.

### Volgende clip alvast zoeken (Spotify koppelen)

Met een Premium-account kan orbit in je wachtrij kijken en de clips van het volgende nummer alvast opzoeken.

1. Ga naar [developer.spotify.com/dashboard](https://developer.spotify.com/dashboard), meld je aan en kies **Create app**.
2. Vul een naam en omschrijving in, en als **Redirect URI** precies `http://127.0.0.1:8898/callback`. Vink bij de vraag welke API je gebruikt **Web API** aan, ga akkoord met de voorwaarden en kies **Save**.
3. Kopieer de **Client ID**. De client secret heb je niet nodig.
4. In orbit: logo, instellingen, plak de client id en kies **koppel spotify**. Meld je aan op de pagina die over orbit heen opent en sta het toe (Esc sluit hem). Gebruik je e-mailadres; aanmelden via Google wordt op zo'n plek vaak geweigerd.

Had je al gekoppeld vóór het zoeken en aanvragen erbij kwam, kies dan **ontkoppel spotify** en koppel opnieuw: orbit vraagt nu ook toestemming om nummers in de wachtrij te zetten.

Spotify laat de koppeling na een half jaar verlopen; koppel dan opnieuw.

### Clips gelijk laten lopen

Stilstaande plaatjes en diavoorstellingen toont orbit niet. Is er van een nummer alleen zo'n versie, dan blijven de visuals staan. Een nieuwe clip komt pas in beeld als hij gelijk loopt.

orbit schat de verschuiving met gegevens van SponsorBlock (een openbare lijst van intro's in clips) en de lengte van de video; daarvoor gaat een stukje van een versleutelde video-code naar die dienst. Kleine afwijkingen haalt hij in door de clip even iets sneller of langzamer te laten lopen. Klopt het niet, gebruik dan de pijltjes; dat wordt onthouden. Daarna luistert orbit mee en zet hij de clip precies gelijk op het geluid (op de Mac gemeten op 28 nummers; op Windows nog niet geprobeerd). Dat duurt ongeveer 40 seconden; de clip springt dan één keer en wordt onthouden. Bij instellingen kun je het uitzetten.

### Geluid op de Mac

Vanaf macOS 14.2 luisteren de visuals en de geluidssync mee met wat de Mac afspeelt. macOS kan hiervoor toestemming vragen. Start orbit met `npm start`: die opent orbit als los programma. Start je Electron rechtstreeks vanuit een terminal, dan hoort orbit alleen stilte en bootsen de visuals de beat na.

## Demo

Klik op het startscherm op **demo** om orbit te proberen zonder Spotify. Er "spelen" dan drie voorbeeldnummers. Zelf maakt de demo geen geluid; klik op een clip om geluid te horen. Voor de clips is wel internet nodig. De voorbeeldnummers komen niet in de lijst "vanavond".

## Goed om te weten

De clips worden gezocht op een **onofficiële** manier in YouTube. Als YouTube iets verandert, kan dat zonder waarschuwing stoppen met werken. Je ziet dan geen clips meer; de titel, de kleine albumhoes en de visuals horen te blijven werken. Test daarom kort voor het feest of er nog clips verschijnen.

Sommige officiële clips staan niet toe dat ze buiten YouTube worden afgespeeld. Dan kiest orbit een andere video, soms een live-opname.

### Sfeer per genre

Het genre wordt per nummer opgezocht bij de gratis zoekdienst van iTunes; daarvoor gaan artiest en titel naar Apple. Het genre kiest de vorm van de visuals, het geluid de beweging. Het genre is grof en hoort soms bij de uitgave in plaats van de artiest.
