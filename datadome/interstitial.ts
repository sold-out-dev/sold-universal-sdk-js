import { parseObject } from "./util.js";
import type { InterstitialResult } from "../shared/results.js";
import { Session } from "../index.js";
import { sendScriptPayloadRequest } from "../shared/api-client.js";

/**
 * Parses the device check URL (`/interstitial/?initialCid`...) from a blocked response body.
 * @param body The response body
 * @param cookie The `datadome` cookie value
 * @param referer The referer
 */
export function parseInterstitialDeviceCheckUrl(body: string, cookie: string, referer: string): string | null {
    const dd = parseObject(body);
    if (dd == null) {
        return null;
    }

    const params = {
        initialCid: dd.cid,
        hash: dd.hsh,
        cid: cookie,
        referer,
        s: dd.hasOwnProperty("s") ? dd.s.toString() : "0",
        e: dd.e,
        b: dd.hasOwnProperty("b") ? dd.b.toString() : "0",
        dm: "cd"
    };
    return "https://geo.captcha-delivery.com/interstitial/?" + new URLSearchParams(params).toString();
}

/**
 * Interstitial API input.
 */
export class InterstitialInput {
    readonly userAgent: string;
    readonly deviceLink: string;
    readonly html: string;
    readonly ip: string;
    readonly acceptLanguage: string;
    readonly script?: string;
    readonly h1?: true;

    /**
     * Creates a new InterstitialInput instance.
     * @param userAgent The browser user agent to impersonate.
     * @param deviceLink The device check URL obtained from {@link parseInterstitialDeviceCheckUrl}.
     * @param html The response body obtained from doing a GET request to the device check URL.
     * @param ip The IPV4 address of your network or proxy.
     * @param acceptLanguage Your accept-language header.
     * @param script Optional. The contents of the challenge script, only needed when the page loads
     *               it from its own file instead of inlining it. Use {@link parseChallengeScriptUrl}
     *               on the html to find out, then GET that URL with your own client and pass the
     *               response body here. Leave it undefined when the page inlines the script.
     * @param h1 Optional, specific to this API (not part of the upstream SDK): true when your
     *           connection to geo.captcha-delivery.com speaks HTTP/1.1 (some exits answer in it,
     *           and the payload POST then goes over it too). The payload then declares http/1.1
     *           instead of h2, so it matches the connection that carries it. Leave it undefined
     *           on HTTP/2, which is what its absence means.
     */
    public constructor(userAgent: string, deviceLink: string, html: string, ip: string, acceptLanguage: string, script?: string, h1?: boolean) {
        this.userAgent = userAgent;
        this.deviceLink = deviceLink;
        this.html = html;
        this.ip = ip;
        this.acceptLanguage = acceptLanguage;
        this.script = script;
        // only sent on HTTP/1.1: its absence means h2
        if (h1) {
            this.h1 = true;
        }
    }
}

/**
 * Generates a DataDome interstitial payload that can be used to obtain a solved `datadome` cookie.
 * @param session The {@link Session}
 * @param input The {@link InterstitialInput} containing required parameters for interstitial payload generation
 * @returns {Promise<InterstitialResult>} A {@link Promise} that resolves to the interstitial payload and the client hints
 */
export function generateInterstitialPayload(session: Session, input: InterstitialInput): Promise<InterstitialResult> {
    return sendScriptPayloadRequest(session, `${session.baseUrl}/datadome/interstitial`, input);
}