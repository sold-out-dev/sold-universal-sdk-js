# Universal SDK — TypeScript / JavaScript

TypeScript/JavaScript SDK for **Akamai Bot Manager** (sensor data generation, pixel and SBSD challenges, sec-cpt solving and `_abck` cookie validation) and **DataDome** (interstitial, slider and tags).

## 🔑 Getting API Access

Before using this SDK you need an API key:

1. Go to [sold-out.dev](https://sold-out.dev/), create an account and link your API key.
2. You can even ask for a **free trial** on our [Discord](https://discord.gg/NMRfsunxZ4).

## 📦 Installation

```bash
npm install sold-universal-sdk-js
```

## 🔧 Basic Usage

```typescript
import { Session, SensorInput, generateSensorData } from 'sold-universal-sdk-js';

const session = new Session("your-api-key");

const result = await generateSensorData(session, new SensorInput(
    // sensor input fields
));
```

### Session options

```typescript
import { Session, CompressionType } from 'sold-universal-sdk-js';

const session = new Session("your-api-key", {
    compression: CompressionType.Gzip,
    timeout: 30000,
    proxy: "http://user:pass@proxy.example.com:8080",
    rejectUnauthorized: true,
});
```

For drop-in compatibility with the upstream SDK, the legacy call shape
`new Session(apiKey, jwtKey, appKey, appSecret, options)` is still accepted — the credential
arguments are ignored, since this API authenticates with the API key alone.

### Custom base URL

The API base url defaults to `DEFAULT_BASE_URL` (`https://sold-out.dev`). Override it via the `baseUrl` session option:

```typescript
import { Session, DEFAULT_BASE_URL } from 'sold-universal-sdk-js';

const session = new Session("your-api-key", {
    baseUrl: "https://akamai.example.com", // trailing slashes are stripped
});

console.log(session.baseUrl, DEFAULT_BASE_URL);
```

## 🛡️ Akamai Bot Manager

### Generating Sensor Data

```typescript
import { SensorInput, generateSensorData } from 'sold-universal-sdk-js';

const result = await generateSensorData(session, new SensorInput(
    // sensor input fields
));
```

### Parsing Script Path

```typescript
import { parseAkamaiPath } from 'sold-universal-sdk-js';

const scriptPath = parseAkamaiPath(htmlContent);
```


### Handling Sec-Cpt Challenges

```typescript
import { parseChallengeHTML, parseChallengeJSON } from 'sold-universal-sdk-js';

const challenge = parseChallengeHTML(htmlContent);
// or: const challenge = parseChallengeJSON(jsonResponse);

if (challenge?.cryptoChallenge) {
    const payload = challenge.cryptoChallenge.generatePayload(secCptCookie);
}

await challenge?.wait();
```

### Cookie Validation

```typescript
import { isAkamaiCookieValid, isAkamaiCookieInvalidated } from 'sold-universal-sdk-js';

const isValid = isAkamaiCookieValid(cookieValue, requestCount);
const needsRefresh = isAkamaiCookieInvalidated(cookieValue);
```


### Pixel Challenge Solving

```typescript
import {
    PixelInput,
    generatePixelData,
    parsePixelHtmlVar,
    parsePixelScriptUrl,
    parsePixelScriptVar
} from 'sold-universal-sdk-js';

const htmlVar = parsePixelHtmlVar(htmlContent);
const scriptUrls = parsePixelScriptUrl(htmlContent);
const scriptVar = parsePixelScriptVar(scriptContent);

const pixelData = await generatePixelData(session, new PixelInput(
    // pixel input fields
));
```

### SBSD Challenge Solving

```typescript
import { SbsdInput, generateSbsdPayload } from 'sold-universal-sdk-js';

// First request: send the script, keep the returned context.
const first = await generateSbsdPayload(session, new SbsdInput(
    0, uuid, oCookie, pageUrl, userAgent, script, ip, acceptLanguage
));

// Subsequent requests: send the context instead of the script.
const next = await generateSbsdPayload(session, new SbsdInput(
    1, uuid, oCookie, pageUrl, userAgent, "", ip, acceptLanguage, first.context
));
// first.payload / next.payload is the body to post to the sbsd endpoint
```

## 🎯 DataDome

Solve **DataDome** interstitial pages and slider captchas, and generate tags payloads. Every DataDome function returns
an object (`payload` plus `clientHints`), so fields the API adds later arrive without breaking your code.

### Device check link and challenge bundle

```typescript
import {
    parseInterstitialDeviceCheckUrl,
    parseSliderDeviceCheckUrl,
    parseChallengeScriptUrl,
} from 'sold-universal-sdk-js';

const deviceLink = parseInterstitialDeviceCheckUrl(blockedHtml, datadomeCookie, referer);
// or, for a captcha: parseSliderDeviceCheckUrl(blockedHtml, datadomeCookie, referer).url
// GET deviceLink with your own client and keep the body as html

// DataDome serves the bundle either inlined or with a <script defer src="...">, per request
let script: string | undefined;
const scriptUrl = parseChallengeScriptUrl(html);
if (scriptUrl !== null) {
    script = await yourClient.get(scriptUrl); // same client, proxy and headers as the challenge page
}
```

Pass the bundle as `script`. The SDK sends only its sha256 first and the bundle itself only when the API has not seen
it yet, so a bundle crosses the network once for every client, not once per solve.

### Interstitial

```typescript
import { generateInterstitialPayload, InterstitialInput } from 'sold-universal-sdk-js';

const result = await generateInterstitialPayload(session, new InterstitialInput(
    userAgent, deviceLink, html, ip, acceptLanguage, script
));
// POST result.payload to https://geo.captcha-delivery.com/interstitial/
```

### Slider

```typescript
import { generateSliderPayload, SliderInput } from 'sold-universal-sdk-js';

const result = await generateSliderPayload(session, new SliderInput(
    userAgent, deviceLink, html, puzzleBase64, pieceBase64, parentUrl, ip, acceptLanguage, script
));
// GET result.payload (the check URL)
```

### Tags

```typescript
import { generateTagsPayload, TagsInput } from 'sold-universal-sdk-js';

const result = await generateTagsPayload(session, new TagsInput(
    userAgent, ddk, referer, "ch", ip, acceptLanguage, version, datadomeCookie
));
// "ch" the first time, "le" the second; POST result.payload to DataDome's collector
```

### HTTP/1.1 (`h1`)

`h1` is an optional argument specific to this API (code written for the upstream SDK never passes it, and works
unchanged). Pass `true` as the last argument of `InterstitialInput` or `SliderInput` when your connection to
`geo.captcha-delivery.com` speaks HTTP/1.1: some exits answer in it, and the payload POST then goes over it too. The
payload then declares `http/1.1` instead of `h2`, so it matches the connection that carries it. Leave it undefined on
HTTP/2, which is what its absence means.

### Client hints

`clientHints` holds the Accept-CH headers of the device the payload was generated for, keyed by lowercase header
name and ready to send verbatim. Send `sec-ch-ua`, `sec-ch-ua-mobile` and `sec-ch-ua-platform` on every request, and
any other hint only if the site asked for it in its `Accept-CH` response header.

## 📄 License

MIT — see [LICENSE](LICENSE).

---

Fork of the Hyper Solutions SDK, trimmed down to the Akamai part and pointed at our own API.
