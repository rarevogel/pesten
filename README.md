# Pesten

Het kaartspel Pesten voor Android en de browser. Speel tegen 1 tot 3 computerspelers, of open een speelruimte waarin familie vanaf de eigen telefoon meedoet: thuis via wifi of op afstand via internet, met de app of gewoon in de browser.

![icoon](icon-preview.png)

## Spelen

- **Tegen de computer:** kies 1, 2 of 3 computerspelers, het niveau en de spelregels. Een lopend spel wordt bewaard.
- **Speelruimte starten:** je krijgt een code van 6 tekens (internet) en, in de app, een wifi-adres met QR-code. Voeg eventueel computerspelers toe (2 tot 6 spelers in totaal) en start.
- **Meedoen:** typ de code, of het wifi-adres van de host. Zonder app: scan de QR-code.

## Spelregels (zoals in de app)

- 52 kaarten + 2 jokers. Iedereen krijgt 7 kaarten (of 5). Leg een kaart van dezelfde kleur of waarde op; kan of wil je niet, pak er dan een. Past de gepakte kaart, dan mag je hem meteen spelen.
- **2:** volgende pakt 2. **Joker:** mag op alles, volgende pakt 5, daarna mag alles. **7:** nog een keer. **8:** volgende slaat over. **Boer:** mag op alles, je kiest de kleur. **Aas:** andere kant op.
- **Laatste kaart:** roep het (knop) voordat je je op één na laatste kaart speelt, anders 2 strafkaarten.
- Wie als eerste alle kaarten kwijt is, wint de ronde; wie het ingestelde aantal rondes wint, wint het spel.

**Instellingen:** 5 of 7 kaarten; 2 en joker op elkaar stapelen (ja/nee); uitgaan op een pestkaart (mag niet / mag wel); spel tot 3, 5 of 10 gewonnen rondes. De regels staan in `web/js/engine.js` en zijn eenvoudig aan te passen.

## Browserpagina op GitHub Pages (spelen via internet zonder app)

De QR-code in de speelruimte verwijst standaard naar `https://rarevogel.github.io/pesten/#join=CODE`. Om die pagina te maken:

1. Maak op GitHub een **openbare** repository `pesten`.
2. Upload `web-pagina/index.html` uit deze map (als `index.html` in de hoofdmap).
3. *Settings → Pages → Deploy from a branch → main / (root) → Save.*

Staat de pagina ergens anders, pas dan in de speelruimte de link aan onder *Link voor browserspelers aanpassen*. Voor het thuisnetwerk is dit niet nodig: daar levert de telefoon van de host de pagina zelf.

## Hoe het werkt

- Het hele spel is één HTML-pagina (`dist/index.html`), die zowel in de app (WebView) als in de browser draait.
- De host houdt het echte spel bij en stuurt elke speler alleen wat die mag zien.
- Internet: via gratis openbare MQTT-servers (WebSocket), topic `rarevogel/pesten/v1/<code>`.
- Thuisnetwerk: de app start een kleine webserver (poort 8765) die de pagina en een WebSocket aanbiedt.

## Bouwen

```
python3 build.py                     # maakt dist/index.html en kopieert naar de Android-assets
cd android
ANDROID_JAR=/pad/naar/android-34.jar KEYSTORE_FILE=pesten.jks KEYSTORE_PASSWORD=... sh build-zonder-gradle.sh
```

Nodig: aapt2, javac, dalvik-exchange (d8), zipalign en apksigner. De sleutel (`pesten.jks`) zit niet in deze map: bewaar die zelf, anders kun je geen updates over de app heen installeren.

Tests: `node test/rules.js`, `node test/selfplay.js 500`, en de Playwright-tests in `test/`.
