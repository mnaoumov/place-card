# Design

Status: approved by the owner on 2026-12-03, with Mexico as the only first country. The work follows section 12; step 2, the short-link helper, is built and tried (section 9), step 3, the address card, is built (2026-12-04), waiting only for the Geoapify key to look addresses up, step 4, saved places with export and import, is built and tried offline (2026-12-04), and step 5, the hand-offs, is built with every app at copy and open (2026-12-13, section 8).

Name: **Place Card**, repo [`mnaoumov/place-card`](https://github.com/mnaoumov/place-card).

## 1. In short

1. You give it a place. It shows an address card with a copy button on every line.
2. From the card you open a taxi or delivery app. Where the app accepts the place, it is filled in. Where it does not, the address is copied and you paste it once.
3. It is an installable web app for Android and PC. On iPhone, an Apple Shortcut in the Share menu opens it (section 10).
4. It does not book, order or compare prices. No service it could use offers that.

The card comes first, because it works with every app and site and depends on nobody's link format. The hand-offs are added on top.

## 2. What the research changed

1. **What a Google Maps short link gives depends on where it was shared from.** Four links to businesses, expanded on 2026-12-03, each led to the business name and its full address as text, with no coordinates. Three links copied from Google Maps on a PC the same day (a landmark, a restaurant and a dropped pin, all in Mexico City) each led to a `/maps/place/` link carrying the name and the coordinates (`@lat,lng` and `!3d..!4d..`), and no address. A dropped pin's name is its coordinates in degrees, minutes and seconds. The Android app shares differently (Google Maps 26.16.12 on an emulator, 2026-12-04, section 4.2): a business comes as its name and a short link that leads to `/maps/place/<name>/data=...!1s<place id>`, with neither coordinates nor an address; a dropped pin is snapped to the nearest address, and its link carries that full address and the snapped point (`!3d..!4d..`). So the card must handle three cases: an address with no point, which is looked up for a point; a point with no address, which is looked up for an address; and a bare name, which is searched near the user.
2. **The public Nominatim server cannot be used.** Its [policy](https://operations.osmfoundation.org/policies/nominatim/) says that services "whose primary function is related to geocoding must run their own service". It also forbids autocomplete.
3. **House numbers are often missing from OpenStreetMap.** Section 6 has the numbers. The card must show plainly that the number is missing and let you type it.
4. **Hosting under `mnaoumov.dev/<path>` would leak saved places.** Every page of one domain shares the same browser storage, so any other page there could read them. The tool needs its own subdomain.
5. **Documented links are rare.** Of the apps for the first countries, only Uber documents a link with a destination.

## 3. Countries

First: Mexico only, because that is where the apps can be tested. Ukraine and the United States can follow; their apps are kept below under "Later", and the United States needs little more than Lyft and DoorDash. The country decides the order of the card's lines and which apps are shown. It comes from the place, and you can change it.

## 4. App catalog

Every Mexico app was tested signed in on 2026-12-13 (section 4.4). Uber and inDrive are **filled in**; DiDi, Uber Eats, Rappi and DiDi Food are **copy and open**. Cabify was taken out, because it left Mexico in 2024. The tests that need no app are in section 4.2, and the apps' declared links in section 4.3.

Levels:

1. **Filled in**: the app opens with the place.
2. **Copy and open**: the address is copied and the app opens.
3. **Copy only**: no link opens the app.

A level is claimed only after a phone test. Until then an app is shown as copy and open.

The catalog lives in `src/page/catalog/apps`, one JSON file per app, checked against [`app.schema.json`](../src/page/catalog/app.schema.json) when the page loads and by a test that builds each app's link from the Palacio de Bellas Artes. A level other than copy and open is refused without a `tested` date and app version. Each file's `open` link is one seen to open the app from Chrome on 2026-12-13. An `intent:` link is Chrome's way to aim an Android link at one app by its package: inDrive's carries the place as `geo:`. If the app is not installed, Chrome opens its Google Play page. Raising a level is one edit to that app's file.

| App | Use | Countries | What is known (source, 2026-12-03) | Link to test |
| --- | --- | --- | --- | --- |
| Uber | taxi | MX | [Documented](https://developer.uber.com/docs/riders/ride-requests/tutorials/deep-links/introduction): `https://m.uber.com/looking` with a `drop[0]` JSON object, and the older `setPickup` action. `/ul` and `/looking` are both listed in Uber's iOS app-link file. On a PC, the `/ul` link dropped the destination and ended on a general Uber page; `/looking` returned 404 to a plain request. In Chrome on Android with no app (2026-12-04, section 4.2), `/looking` filled in the destination and `/ul` went to the Play Store. | `https://m.uber.com/looking?pickup=my_location&drop[0]={"latitude":..,"longitude":..,"addressLine1":..}` (JSON encoded), then `https://m.uber.com/ul/?action=setPickup&pickup=my_location&dropoff[latitude]=..&dropoff[longitude]=..&dropoff[formatted_address]=..` |
| DiDi | taxi | MX | No document found. No declared link is known to take a place. | Tested: opens the home screen (section 4.4) |
| inDrive | taxi | MX | No document found. Its app-link file lists only `/app/` pages. The app answers `geo:`. | Tested: `geo:` aimed at the app (section 4.4) |
| Uber Eats | delivery | MX | No address link documented. | Open only |
| Rappi | delivery | MX | No address link documented. Its app-link file sends nearly every `rappi.com.mx` page to the app. | Open only |
| DiDi Food | delivery | MX | No address link documented. | Open only |

Later, once another country is added:

| App | Use | Countries | What is known (source, 2026-12-03) | Link to test |
| --- | --- | --- | --- | --- |
| Uklon | taxi | UA | No document found. | What the app declares |
| Bolt | taxi | UA | No official document. A [small community project](https://github.com/byshako-dev/bolt-ios-deeplink) says `taxify://action/bookaride` works on iOS. | `taxify://action/bookaride?pickup=my_location&dropoff_latitude=..&dropoff_longitude=..&dropoff_title=..` |
| Glovo | delivery | UA | No address link documented. Its app-link file sends nearly every `glovoapp.com` page to the app. | Open only |
| Lyft | taxi | US | [Lyft's own iOS kit](https://github.com/lyft/Lyft-iOS-sdk/blob/master/Sources/LyftUI/LyftDeepLink.swift) builds it. | `lyft://ridetype?id=lyft&destination[latitude]=..&destination[longitude]=..` |
| DoorDash | delivery | US | No address link documented for customers. | Open only |

FreeNow and Grab are left out, as they do not serve these countries. Whether each app still works in each country is part of the phone test.

### 4.1. The phone test

For each installed app:

1. Read which links the app declares (`adb shell dumpsys package <package>`), instead of guessing.
2. Check whether it answers a plain `geo:` link, Android's standard way to pass a place. Any app that does can be offered with no private link format.
3. Open each candidate link from Chrome with a public landmark. Record whether the destination is right, wrong or empty.
4. Try it again with the app not installed.
5. Never confirm a ride or an order, and never change a saved address.

Link formats change without notice, so each entry stores its test date and app version. The screen shows "not checked lately" after six months.

### 4.2. What was tested without the apps (2026-12-04)

On an Android 17 emulator with Play (Chrome 145.0.7632.218, Google Maps 26.16.12), the location set to Mexico City, no Google account and none of the apps in section 4 installed:

1. **`geo:`** is answered only by Google Maps on a stock image. Which of the apps also answer it waits for them to be installed.
2. **Uber `/looking` with no app:** Chrome opened `m.uber.com/go/home` with the destination filled in. Uber matched the `drop[0]` object to its own record of the Palacio de Bellas Artes, with its own address and point. Pickup `my_location` stayed empty, because the site had no location permission. So with no app, this link is **filled in** on the web.
3. **Uber `/ul/?action=setPickup` with no app:** Chrome went to Uber's Play Store page. So with no app, this link only offers the install, and `/looking` is the link to use.
4. **Google Maps share of a business** (Palacio de Bellas Artes): the text is the name and `https://maps.app.goo.gl/J1wspFP23mJBtCNJ9`. The short link leads to `/maps/place/Palacio+de+Bellas+Artes/data=!4m2!3m1!1s0x85d1f92b75aa014d:0x17d810d20da6e8cf...`, with the name and Google's place id only.
5. **Google Maps share of a dropped pin** at 19.419634, -99.147786: Maps named it after the nearest street, `C. Doctor Velasco`. The text is that name and `https://maps.app.goo.gl/zTvRWpUv63P5UvjL6`, which leads to `/maps/place/C.+Doctor+Velasco,+Doctores,+Cuauhtémoc,+06720+Ciudad+de+México,+CDMX,+Mexico/data=...!3d19.4199181!4d-99.14808...`. That is the full address and the snapped point, about 30 m from the pin.

### 4.3. Installed on the emulator, not signed in (2026-12-13)

The signed-in test in section 4.4 followed later the same day and settles the levels.

On the same Android 17 emulator (x86_64 image with 16 KB memory pages), signed in to Google Play, with Chrome 158.0.8127.107. Each link was opened from a page in Chrome with the Palacio de Bellas Artes (19.4352, -99.1412). No app was signed in to.

1. **Play refuses three apps on this image**: Uber, Uber Eats and inDrive each show "Your device isn't compatible with this version". Uber offers Uber Lite instead. They need an emulator image with 4 KB pages, and that image needs its own Google sign-in.
2. **`geo:`** is answered by Google Maps and by **Cabify** only. Rappi, DiDi and DiDi Food do not answer it. Chrome showed the "Open with" choice of Cabify and Maps.
3. **Every installed app asks for a sign-in before it shows a place.** So none of them has a tested level yet, and each stays at copy and open.

| App | Version | Package | Declared links | From Chrome |
| --- | --- | --- | --- | --- |
| Cabify | 8.269.1 | `com.cabify.rider` | `cabify:` (any path), `geo:`, `https://cabify.com/app/journey/*`, `/app/journeys/previous`, `/loyalty_program`, `/cabify_club` | `geo:`, `cabify:///journey?json=..` (with `loc` as an object or an array) and `cabify://` all opened the app, which showed its sign-in screen |
| Rappi | 8.44.20261125-90069 | `com.grability.rappi` | `gbrappi:`, `https://rappi.sng.link`, store and restaurant pages | `gbrappi://` opened the app: a country choice, then its sign-in screen |
| DiDi | 7.7.16 | `com.didiglobal.passenger` | `globalOneTravel:`, `globaldidipasnger:` (payment, marketing and sign-in hosts only), `https://oia.didiglobal.com/g`, `/dlp/`, `/ds/`, `/midpage/global` | `globalOneTravel://` did not open the app, twice, though Android lists it as an app for that link. Opened from the launcher, it showed its sign-in screen |
| DiDi Food | 3.2.26 | `com.xiaojukeji.didi.global.customer` | `gsodacustomer:`, `https://www.didi-food.com/*/food*`, `https://c-h5.didi-food.com/app-link/didifood`, `didi-food.onelink.me`, `https://oia.didiglobal.com/ds` and `/dle` | `gsodacustomer://` opened the app, which showed its sign-in screen |

No document was found for a DiDi or DiDi Food link that carries a place, and none of the declared hosts names one.

### 4.4. Signed in (2026-12-13)

On a phone with Android 17 and Chrome 158.0.8127.107, signed in to each app. Rappi and Cabify were tested on the emulator of section 4.3 instead. Each link was tapped on a page in Chrome, with the Palacio de Bellas Artes (19.4352, -99.1412). Every link was tapped with the app closed; Uber's and inDrive's `geo:` and Rappi's link were also tapped with the app already open, with the same result. No ride or order was confirmed.

| App | Version | Link | What opened | Level |
| --- | --- | --- | --- | --- |
| Uber | 4.660.10000 | `/looking` with `drop[0]`; `/ul/?action=setPickup`; `geo:` aimed at the app | All three showed the ride choices, with the Palacio de Bellas Artes as the destination and the current location as the pickup | Filled in |
| inDrive | 5.197.0 | `geo:` aimed at the app | The fare screen, with the destination "Av. Juárez S/N", which is the palace's address, and the current location as the pickup | Filled in |
| DiDi | 7.7.16 | `https://didirider.page.link/` aimed at the app | The home screen, with no destination | Copy and open |
| DiDi Food | 3.2.26 | `gsodacustomer://` | The home screen, with the account's own address | Copy and open |
| Uber Eats | 6.352.10001 | `https://www.ubereats.com/mx` | The home screen, with the account's own address | Copy and open |
| Rappi | 8.44.20261125-90069 | `gbrappi://` | The home screen, with the account's own address | Copy and open |

1. **`geo:`** is answered by Uber and inDrive. Cabify answers it too. DiDi, DiDi Food, Uber Eats and Rappi do not.
2. **Uber keeps `/looking`**, because it also fills the destination in on the web when the app is not installed (section 4.2).
3. **DiDi's other links do not work.** `https://oia.didiglobal.com/g/` and `globalonetravel://` start the app, which closes again at once and leaves Chrome in front. `global://` stops at the app's logo.
4. **Cabify is out of the catalog.** It [closed in all of Mexico on 2024-10-11](https://www.xatakamovil.com/mexico/cabify-se-va-mexico-despues-decada-pais-compania-no-logro-ganancias-que-esperaba), and [its site](https://cabify.com/es) lists six countries without Mexico. Signed in, the app (8.269.1) says "Outside operating area" in central Mexico City. If a country it serves is added, its `geo:` and `cabify:///journey` links still need a test there.

## 5. Where the place comes from

| Source | How | What it gives |
| --- | --- | --- |
| Share from a maps app (Android) | The installed web app is in the Share menu ([Chrome for Android since version 76](https://github.com/mdn/browser-compat-data/blob/main/manifests/webapp/share_target.json); not Firefox, not iOS). Shared links usually arrive in the text field, not the URL field. | Depends on the link |
| Share from a maps app (iPhone) | The Apple Shortcut (section 10) opens the page with the shared text after `#text=`. | Depends on the link |
| Google Maps short link | The helper follows the redirect; a page may not read it. | Name, and either the address or the coordinates (section 2). Pin: coordinates only. |
| Apple Maps | [Full links](https://developer.apple.com/documentation/mapkit/unified-map-urls) carry `coordinate`, `address` and `name`. Short ones need the helper. | Address and point |
| Waze, OpenStreetMap, `geo:` | Read in the browser. | Point |
| Organic Maps | Read in the browser: the `https://omaps.app/<code>/<name>` share decodes the `ge0` code as the app's own parser does (`libs/ge0/parser.cpp`); the `<lat>,<lon>/<name>` form, `om://`, `ge0://` and `ge0.me` too. | Point and name |
| Current location | Browser permission, then a small map with a pin you can drag. | Point |
| Search box | The lookup service. | Address and point |
| Saved place | This device only. | Your own edited card |

An unreadable link is never dropped silently. The card opens with the raw text and an editable search.

## 6. Turning a point into an address, and back

A sample of 15 random points per city was looked up with OpenStreetMap data (Photon, 2026-12-03). It is small, but enough to see the gap:

| City | House number found | Postal code found |
| --- | --- | --- |
| New York | 15 | 15 |
| Warsaw | 13 | 13 |
| Mexico City | 9 | 15 |
| Kyiv | 8 | 15 |
| Lviv | 6 | 15 |
| Querétaro | 5 | 14 |
| Bogotá | 3 | 15 |

A found number is only the nearest known one. It can still be wrong.

| Service | Free use | For | Against |
| --- | --- | --- | --- |
| Geoapify | [3,000 a day, no card](https://www.geoapify.com/pricing/) | Commercial use allowed, search as you type, keeps requests at most 24 hours | Mostly OpenStreetMap data; credit line required |
| Google | [10,000 a month, then $5 per 1,000](https://developers.google.com/maps/billing-and-pricing/pricing) | Better streets and colonias in Mexico (measured below) | Needs a billing account; [its terms](https://cloud.google.com/maps-platform/terms) forbid its results with or near a non-Google map (3.2.3(e)) and forbid caching them (3.2.3(b)); coordinates kept [at most 30 days](https://developers.google.com/maps/documentation/geocoding/policies) |
| Photon | Free, fair use | No key | No promise of service |
| Nominatim (public) | Not allowed here | | |

**Choice: Geoapify, behind a small adapter so it can be swapped.** It costs nothing, needs no card, and shared Google places already bring Google's own name for the place. Google was to replace it only if it was clearly better and its terms allowed our map and saved places. The comparison below found it better, and its terms rule it out, so Geoapify stays.

**Comparison with Google, 2026-12-14.** Ten public places in six states, each with the address printed on its own website: three archaeological site museums in rural Tlaxcala (all three without a street number), a bookshop in Guadalajara, a museum and a small hotel in San Cristóbal de las Casas, a brewery in El Sauzal (Ensenada), and three branches of one clinic chain in Querétaro (opened recently), Pachuca and Toluca. The query was the website's address without the place's name; Geoapify was asked through `/api/lookup`, Google through a Google Maps search. Each first result was checked against the website:

| Part of the address | Geoapify | Google |
| --- | --- | --- |
| Street, and number where the site has one (10 places) | 7 | 10 |
| Colonia (7 places whose site names one) | 0 | 5 |
| Postal code (8 places whose site prints one) | 6 | 6 |

1. **Geoapify gave no colonia at all**, in 10 text lookups and in 10 reverse lookups at each place's map point. Outside Mexico City OpenStreetMap rarely has neighbourhood areas, so the card's colonia line stays empty and marked there (rule 2 below). Google gave one even where the query had none (Barrio del Cerrillo, Barrio de Guadalupe, Manchuria).
2. Geoapify's three street misses: a site museum found as the road beside it with a postal code from Puebla, a downtown address found only as its area, and `43A` found as number 43 on a different street 800 m away.
3. Both missed postal codes: Google gave 90712 for a site whose own page says 90710, and 44160 for the bookshop's 44180 (its own place card has 44180); Geoapify gave 90725 for the same 90710.
4. Google's answer for a bare point was not measured: Google Maps shows only a plus code for one, and the Geocoding API needs a billing account.

Google is clearly better on the colonia, and [its terms](https://cloud.google.com/maps-platform/terms) rule it out twice: 3.2.3(e) forbids using its core services "with or near a non-Google Map", and the card's map is OpenFreeMap; 3.2.3(b) forbids caching its content, and saved places keep the address. So the gap is to be closed without Google.

**Correos de México's postal code list is ruled out too (checked 2026-12-20).** Its national catalogue names every colonia (`asentamiento`) of each postal code, which is exactly what the empty line needs. But the file itself, downloaded from [its download page](https://www.correosdemexico.gob.mx/SSLServicios/ConsultaCP/CodigoPostal_Exportar.aspx), opens with its terms: free "para uso particular", with neither sale, "total o parcial", nor "distribución a terceros" allowed. A public MIT repository and a public page that serves a code's colonias both hand it to others, so it is neither bundled nor served. The open data SEPOMEX publishes on datos.gob.mx (`codigos_postales_entidad_federativa_2026`, CC BY 4.0) is described as the outline of each postal code ("delimitación geográfica"); its files could not be opened here to see whether they name colonias.

**Choice for the empty colonia line: INEGI's business directory, DENUE, as choices only (checked 2026-12-22).** Every business in it carries a colonia, a postal code and a point.

1. **Its terms allow this use.** [INEGI's terms of free use](https://www.inegi.org.mx/inegi/terminos.html) let anyone copy, publish, adapt and commercially use its information. They ask for the credit ("Fuente: INEGI" and the product), a note of what was changed, and no suggestion that INEGI endorses the result. They set no limit on caching or on whose map is shown beside it. The credit is in the page's footer.
2. **It is as good as Google was.** The same ten places were tried against the downloadable DENUE files of May 2026. The right colonia was among the nearest three names within 250 m at 5 of the 7 places whose site names one, the same as Google's 5. The two misses are rural site museums with no business within 500 m. At the three places whose site names none, the choices held the colonia Google gave.
3. **It is too noisy to fill in.** One nearest business had its own name typed as the colonia, a rural one gave its locality, and one colonia is spelled `Cerrillo`, `El Cerrillo` and `Del Cerrillo`. So the helper merges spellings, drops a name equal to the locality, and offers at most three names as buttons under the empty line. The line stays empty and marked until one is tapped.
4. **It is asked live, not bundled.** A colonia grid for the whole country would be tens of megabytes and would go stale with each new edition. The API needs a free token, which INEGI sends by email. Without the token the line only stays empty, as before.
5. **Seen live (2026-12-25),** and the answer has the documented fields, with the coordinates as strings. `16.7373, -92.6275` in San Cristóbal de las Casas gave Guadalupe 29230, Santa Lucia 29250 and San Nicolas 29254, and `19.4243, -99.1655` in Mexico City gave Juárez 06600 first. DENUE writes `GUADALUPE` where the site says Barrio de Guadalupe. Two answers are plain text with status 200, and the helper treats both as a failure, so the line stays empty: `No Autorizado` for a wrong token, and `No hay resultados.` where no business is near.

**Live check, 2026-12-05** (the deployed card at `place.mnaoumov.dev`, Geoapify key set):

| Input | `/api/expand` | Lookup | Colonia, postal code |
| --- | --- | --- | --- |
| Palacio de Bellas Artes, short link | One 302 to the full link, point 19.4352, -99.1412 | Reverse: Eje Vial Central (Lázaro Cárdenas) SN | Centro, 06050 |
| Dropped pin at the Zocalo, short link | One 302, point 19.4326, -99.1332 | Reverse: Calle Plaza De La Constitución SN | Centro, 06060 |
| Casa de los Azulejos, short link | One 302, point 19.4342214, -99.1401815 | Reverse: Calle Condesa SN | Centro, 06000 |
| Typed "Palacio de Bellas Artes" | | Search: Avenida Juárez, first of 5; the other 4 are in Santo Domingo and Medellín | Centro, 06050 (was Roma before the fix below) |
| Typed "Avenida Álvaro Obregón 130, Roma Norte" | | Search: Avenida Álvaro Obregón 130 | Roma Norte, 06700 |

What it showed:

1. **`suburb` is not the colonia in Mexico City.** It is often a wider area: Roma for points in Roma Norte, Condesa for Hipódromo, and even Roma for the Palacio de Bellas Artes in Centro. The colonia is in `neighbourhood` when Geoapify gives one (Roma Norte, Hipódromo, Cuauhtémoc on Reforma, Centro), and in `suburb` only when `neighbourhood` is absent (Centro at the Zocalo, Del Carmen in Coyoacán). So the card reads `neighbourhood`, then `quarter`, then `suburb`. `district` is the borough (Cuauhtémoc, Coyoacán) and is never read.
2. Places on a square or a pedestrian street come back with house number `SN` (sin número), which is the Mexican way to write "no number" and is shown as is.
3. A reverse lookup gives the nearest street, not the place's own: Bellas Artes reads as Eje Central, Casa de los Azulejos as Calle Condesa. A shared Google place keeps its name from the link, so the card still says what it is.
4. The country is a bias, not a filter: a typed name finds places in other countries after the Mexican one. That is kept, so a foreign place can still be found.

The map is [OpenFreeMap](https://openfreemap.org/): free, no key, no cookies, with the required credits shown.

Rules for the card:

1. Address formats come from Google's open address data (the data behind `libaddressinput`), bundled at build time. It gives the line order, the required lines and the postal code check. For Mexico it has a neighbourhood line labelled as such. Other countries get their own order from the same data when they are added (for Ukraine: street, city, region, postal code).
2. A line that was not found is empty and marked, never guessed. An empty colonia line in Mexico may offer nearby names, which fill it only when one is tapped.
3. Apartment, floor, entrance and courier notes are always typed by you. They are kept with a saved place, and a switch decides whether the one-line form includes them.
4. Ukrainian and Mexican addresses stay in the local language by default, since local sites expect it. A Latin-letters switch serves foreign shops.
5. Names and phone numbers are not part of the card.

## 7. Privacy

1. Saved places stay in this browser (`localStorage`). There is no account, sync, analytics or cookie. Export and import use a file, since clearing the browser's data deletes them. An import checks every field of the file, and a place in both keeps its later edit. On the first save the page asks the browser to keep its storage under pressure.
2. The helper takes only POST requests, so a place is never in a web address that a server logs. It keeps nothing.
3. Cloudflare turns logging **on** by default for [new Workers](https://developers.cloudflare.com/workers/observability/logs/workers-logs/), so it is switched off in the configuration, and a test checks that.
4. The helper follows links only on a fixed list of maps hosts, at most five steps, so it cannot be used to reach other sites. It also limits requests per minute.
5. Lookups go through the helper, so Geoapify sees the place but not who asked. The same holds for INEGI, which is asked only when a Mexican card's colonia line is empty. The page says so before the first lookup.
6. Shares arrive by POST and are handled on the device.
7. Map tiles come straight from OpenFreeMap, which sees the area on screen and your IP address. The map loads only when it is opened or needed.

## 8. Screens

[`mockup.html`](mockup.html) shows three screens: start, address card, and use in an app. All three are built; "Use in an app" opens from the card with its lines as edited, and copies the whole address the way the card's own button does.

1. Every button is at least 44 pixels high, and the result of a copy is also announced to screen readers.
2. "Copied" replaces the button text for two seconds.
3. The support level is written in words under the app's name ("Destination filled in", "Address copied, paste it there"), never only as a colour or icon.
4. Apps for the place's country come first; pinned apps stay on top.
5. A web page cannot tell which apps are installed, so every app can be hidden. If an app does not open, the page shows "Did not open? Copy the address or open the website". It shows it when the page is still in view 2.5 seconds after the open. An `https` link opens in a new tab, so the card stays, and an installed app that claims the link takes it from there. Pinned and hidden apps are kept in this browser (`localStorage`), and a "Pin or hide apps" switch shows the buttons; a hidden app is listed under "Hidden apps" with a Show button. On a phone a last row, "Maps and other apps", opens a `geo:` link so Android offers every app that takes a place.
6. Taxi means "go there", delivery means "deliver here". The two are kept in separate groups, so an address is not sent the wrong way round.
7. On a PC, the hand-off shows a QR code that opens the same card on the phone. The place is in the part of the link after `#`, which is never sent to a server. The link is `/#card=` and the card (name, point, lines, notes and both switches) as JSON in base64url, about 500 characters for an ordinary card. The phone checks every field as an import does, opens the card unsaved, and clears the `#` part. A PC is a screen with a fine pointer that can hover. A card too long for a QR code, which takes very long notes, says so instead.

## 9. How it is built

1. TypeScript, plain web components and Vite, with MapLibre loaded only for the map. The page is small enough not to need a framework.
2. The catalog is data: one JSON file per app, checked by a schema, with a test that builds each link from a fixed place (section 4). The QR code is drawn with [`uqr`](https://github.com/unjs/uqr) (MIT, no dependencies) as an SVG built with DOM calls.
3. One Cloudflare Worker serves both the page and the helper (`/api/expand`, `/api/lookup`, `/api/colonias`). Everything is one address, so no cross-site rules apply. The free plan allows [100,000 requests a day](https://developers.cloudflare.com/workers/platform/limits/) and 10 ms of processing each.
4. Address: `place.mnaoumov.dev`, for the reason in section 2. The domain's name servers are already at Cloudflare.
5. The card works offline for saved places. The service worker keeps the page, and the files it names, at install, and answers the page network first and the built files (whose names change with their content) from the cache first. Lookups, the helper and shares are never cached.

Tried on 2026-12-03 from the deployed Worker, with the three links of section 2 point 1, each sent twice. `maps.app.goo.gl` answered the Worker exactly as it answers a home connection: one redirect to the full `/maps/place/` link. Opening that full link from the Worker was the problem: Google sent two of the three to its `/sorry` bot check (not a consent page). So the helper opens only short links and returns the full link unopened, which is all the page needs; a redirect to a consent or bot-check page is never opened, and the link it was sent to is read from its `continue` parameter. With that, all six requests came back as the full link. If Google ever stops answering the Worker, the page asks you to paste the address text.

## 10. iPhone

An Apple Shortcut in the Share menu first. It passes the shared link to the page and costs nothing. It opens `https://place.mnaoumov.dev/#text=<the shared text, URL encoded>`: the part after `#` never reaches a server, and the page reads it as a paste (`src/page/shared-text.ts`). A signed `.shortcut` file can be made only on a Mac, so the README gives the steps to build it, and a shared iCloud link follows once it is tested on an iPhone. A native app ($99 a year) is considered only if people use the Shortcut and find it lacking. The Shortcut comes after Android works.

## 11. Repository

1. Name `place-card`, public, MIT licence, so that others can correct the catalog. It holds no personal addresses; tests use public landmarks.
2. It is created on GitHub only once this design is approved.

## 12. Order of work

1. Phone test of the catalog (no code needed).
2. Try the helper on Cloudflare with real short links, including dropped pins.
3. The address card: paste, share, current location, search, copy.
4. Saved places, export and import.
5. Hand-offs, from the tested catalog.
6. The ten-address comparison, then release.
7. The Apple Shortcut.

## 13. Others doing part of this

1. [Maps2Uber](https://github.com/vasilyespana/maps2uber-android) (Android, no licence stated) and [maps-to-uber-link](https://github.com/Proyectoscol/maps-to-uber-link) (Chrome extension, MIT) turn a Google Maps place into an Uber link. Uber only, and no address card.
2. Browser autofill covers your own stored addresses in web forms. It does not cover a friend's home, a hotel or an app.

Both projects use Uber's `/ul/?action=setPickup` link, which is why it is kept as the second one to test.
