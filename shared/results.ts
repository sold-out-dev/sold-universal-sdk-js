/**
 * Result types returned by the DataDome generate* functions. Each returns an
 * object rather than a string, so fields the API adds later become new
 * properties instead of breaking changes.
 */

/**
 * The Accept-CH client hint headers for the device a payload was generated for,
 * keyed by lowercase header name, values ready to send verbatim (already
 * serialized the way Chrome sends them; do not re-quote).
 *
 * Send `sec-ch-ua`, `sec-ch-ua-mobile` and `sec-ch-ua-platform` on every
 * request, and any other hint only if the site asked for it in its Accept-CH
 * response header.
 */
export type ClientHints = Record<string, string>;

/** Returned by {@link generateInterstitialPayload}. */
export interface InterstitialResult {
    /** The body to POST to /interstitial/. */
    payload: string;
    /** Accept-CH headers for the device. Undefined when the API returned none. */
    clientHints?: ClientHints;
}

/** Returned by {@link generateSliderPayload}. */
export interface SliderResult {
    /** The URL to GET for a solved datadome cookie. */
    payload: string;
    /** Accept-CH headers for the device. Undefined when the API returned none. */
    clientHints?: ClientHints;
}

/** Returned by {@link generateTagsPayload}. */
export interface TagsResult {
    /** The tags payload to POST to DataDome's collector. */
    payload: string;
    /** Accept-CH headers for the device. Undefined when the API returned none. */
    clientHints?: ClientHints;
}
