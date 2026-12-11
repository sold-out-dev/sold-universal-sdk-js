import { Agent, ProxyAgent, request } from 'undici';
import { createHash } from "crypto";
import { promisify } from "util";
import * as zlib from "zlib";
import { CompressionType, Session } from "../index.js";
import type { ClientHints } from "./results.js";


// Compression utilities
const gzip = promisify(zlib.gzip);
const gunzip = promisify(zlib.gunzip);
const brotliDecompress = promisify(zlib.brotliDecompress);

/**
 * Generic API response interface
 */
export interface IBaseApiResponse {
    error?: string;
}

/**
 * An invalid API response error
 */
export class InvalidApiResponseError extends Error {
    constructor(message?: string) {
        super(message);
    }
}

/**
 * Compresses payload using the specified compression type
 */
async function compressPayload(payload: Buffer, compression: CompressionType): Promise<Buffer> {
    switch (compression) {
        case CompressionType.Gzip:
            return await gzip(payload);
        default:
            return payload;
    }
}

/**
 * Decompresses response based on content-encoding header
 */
async function decompressResponse(responseBuffer: Buffer, contentEncoding?: string): Promise<Buffer> {
    switch (contentEncoding) {
        case 'gzip':
            // Check for gzip magic bytes (1f 8b) - if missing, the runtime
            // (e.g. Bun) already decompressed the response transparently.
            if (responseBuffer.length < 2 || responseBuffer[0] !== 0x1f || responseBuffer[1] !== 0x8b) {
                return responseBuffer;
            }
            return await gunzip(responseBuffer);
        case 'br':
            try {
                return await brotliDecompress(responseBuffer);
            } catch {
                // Already decompressed by runtime
                return responseBuffer;
            }
        default:
            return responseBuffer;
    }
}

/**
 * HTTP/2 client with full compression support using undici
 */
export async function sendRequest<TInput = any, TResponse extends IBaseApiResponse = IBaseApiResponse>(
    session: Session,
    url: string,
    input: TInput,
    validateResponse?: (response: TResponse) => void
): Promise<TResponse> {
    const { statusCode, result } = await apiRequest<TInput, TResponse>(session, url, input);
    return checkResponse(statusCode, result, validateResponse);
}

/**
 * Sends the request and returns the status code with the parsed body, without
 * checking either.
 */
async function apiRequest<TInput, TResponse extends IBaseApiResponse>(
    session: Session,
    url: string,
    input: TInput
): Promise<{ statusCode: number; result: TResponse }> {
    // Validate session
    if (!session.apiKey) {
        throw new InvalidApiResponseError("Missing API key");
    }

    // Prepare request payload
    const jsonPayload = JSON.stringify(input);
    let requestBody = Buffer.from(jsonPayload, 'utf8');
    let useCompression = false;

    // Check if payload should be compressed
    if (requestBody.length > 1000) {
        try {
            //@ts-ignore - Type mismatch between Buffer and ArrayBuffer
            requestBody = await compressPayload(requestBody, session.compression);
            useCompression = true;
        } catch (err) {
            throw new InvalidApiResponseError(`Failed to compress request body with ${session.compression}: ${err}`);
        }
    }

    // Prepare headers
    const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        'Accept': 'application/json',
        'X-Api-Key': session.apiKey,
        'Accept-Encoding': session.compression,
        'User-Agent': 'Universal SDK TypeScript'
    };

    // Set compression header if used
    if (useCompression) {
        headers['Content-Encoding'] = session.compression;
    }

    try {
        // Prepare request options
        const requestOptions: any = {
            method: 'POST',
            headers,
            body: requestBody,
            headersTimeout: session.timeout,
            bodyTimeout: session.timeout * 2
        };

        // Add proxy support if configured
        if (session.proxy) {
            requestOptions.dispatcher = new ProxyAgent({
                uri: session.proxy,
                requestTls: {
                    rejectUnauthorized: session.rejectUnauthorized,
                    allowH2: true,
                }
            });
        } else {
            requestOptions.dispatcher = new Agent({
                connect: {
                    rejectUnauthorized: session.rejectUnauthorized,
                    allowH2: true
                }
            });
        }

        // Make HTTP request using undici
        const response = await request(url, requestOptions);

        // Read response body
        let responseBody = Buffer.from(await response.body.arrayBuffer());

        // Decompress response if needed
        const contentEncoding = response.headers['content-encoding'] as string;
        if (contentEncoding) {
            //@ts-ignore - Type mismatch between Buffer and ArrayBuffer
            responseBody = await decompressResponse(responseBody, contentEncoding);
        }

        // Parse JSON response
        const text = responseBody.toString('utf8');
        let result: TResponse;
        try {
            result = JSON.parse(text);
        } catch (err) {
            const snippet = text.trim().slice(0, 200);
            throw new InvalidApiResponseError(
                `Invalid JSON response (HTTP ${response.statusCode})${snippet ? `: ${snippet}` : ""}`
            );
        }

        return { statusCode: response.statusCode, result };

    } catch (err) {
        if (err instanceof InvalidApiResponseError) {
            throw err;
        }
        throw new InvalidApiResponseError(`Request failed: ${err}`);
    }
}

/**
 * Throws on an API error, a non-200 status code or a failed custom validation,
 * and otherwise returns the response.
 */
function checkResponse<TResponse extends IBaseApiResponse>(
    statusCode: number,
    result: TResponse,
    validateResponse?: (response: TResponse) => void
): TResponse {
    try {
        // Validate response
        if (result?.error) {
            throw new InvalidApiResponseError(result.error);
        }

        // Check status code
        if (statusCode !== 200) {
            throw new InvalidApiResponseError(`Bad HTTP status code ${statusCode}`);
        }

        // Run custom validation if provided
        if (validateResponse) {
            validateResponse(result);
        }

        return result;
    } catch (err) {
        if (err instanceof InvalidApiResponseError) {
            throw err;
        }
        throw new InvalidApiResponseError(`Request failed: ${err}`);
    }
}

/**
 * The hash the API identifies a challenge script by: the lowercase hex sha256
 * of the script's UTF-8 bytes, exactly as the site served it.
 */
export function scriptHash(script: string): string {
    return createHash("sha256").update(script, "utf8").digest("hex");
}

/**
 * Whether the API answered that it has not seen a script hash yet and needs
 * the script itself. Both spellings of that answer are accepted:
 * `script_required`, and `no cached script for this hash: ...`.
 */
export function isScriptRequired(statusCode: number, result: IBaseApiResponse | undefined): boolean {
    if (statusCode !== 422 || typeof result?.error !== "string") {
        return false;
    }
    return result.error === "script_required" || result.error.startsWith("no cached script");
}

/**
 * Sends a request that carries a challenge script with only the script's hash
 * in place of the script. The API answers 422 only for a script no client has
 * sent yet (or whose record expired), and the request is then sent once more
 * with the script, which the API stores for every later request. A request
 * without a script is sent unchanged. The caller's input is never modified.
 */
export async function sendScriptRequest<TInput extends { script?: string }, TResponse extends IBaseApiResponse = IBaseApiResponse>(
    session: Session,
    url: string,
    input: TInput,
    validateResponse?: (response: TResponse) => void
): Promise<TResponse> {
    if (!input.script) {
        return sendRequest<TInput, TResponse>(session, url, input, validateResponse);
    }

    const { script, ...withoutScript } = input;
    const hashed = { ...withoutScript, scriptHash: scriptHash(script) };
    const { statusCode, result } = await apiRequest<typeof hashed, TResponse>(session, url, hashed);
    if (isScriptRequired(statusCode, result)) {
        return sendRequest<TInput, TResponse>(session, url, input, validateResponse);
    }
    return checkResponse(statusCode, result, validateResponse);
}

/**
 * Response types for different services
 */
export interface IPayloadResponse extends IBaseApiResponse {
    payload?: string;
    /** The Accept-CH client hints, on the endpoints that return them. */
    headers?: ClientHints;
}

export interface IPayloadWithHeadersResponse extends IBaseApiResponse {
    payload?: string;
    headers?: { [key: string]: string };
}

export interface IPayloadWithContextResponse extends IBaseApiResponse {
    payload?: string;
    context?: string;
}

/**
 * Helper function for simple payload-only requests (Akamai)
 */
export async function sendPayloadRequest<TInput = any>(
    session: Session,
    url: string,
    input: TInput
): Promise<string> {
    const response = await sendRequest<TInput, IPayloadResponse>(
        session,
        url,
        input,
        (res) => {
            if (!res.payload) {
                throw new InvalidApiResponseError("No payload obtained from API");
            }
        }
    );

    return response.payload!;
}

/**
 * {@link sendPayloadRequest} for the endpoints that also return the Accept-CH
 * client hints (DataDome). An empty set of hints comes back as undefined.
 */
export async function sendPayloadWithHintsRequest<TInput = any>(
    session: Session,
    url: string,
    input: TInput
): Promise<{ payload: string; clientHints?: ClientHints }> {
    const response = await sendRequest<TInput, IPayloadResponse>(session, url, input, requirePayload);
    return { payload: response.payload!, clientHints: hintsOf(response) };
}

/**
 * {@link sendPayloadWithHintsRequest} for the endpoints that take a challenge
 * script, sent through {@link sendScriptRequest}.
 */
export async function sendScriptPayloadRequest<TInput extends { script?: string }>(
    session: Session,
    url: string,
    input: TInput
): Promise<{ payload: string; clientHints?: ClientHints }> {
    const response = await sendScriptRequest<TInput, IPayloadResponse>(session, url, input, requirePayload);
    return { payload: response.payload!, clientHints: hintsOf(response) };
}

function requirePayload(res: IPayloadResponse): void {
    if (!res.payload) {
        throw new InvalidApiResponseError("No payload obtained from API");
    }
}

function hintsOf(res: IPayloadResponse): ClientHints | undefined {
    return res.headers && Object.keys(res.headers).length > 0 ? res.headers : undefined;
}
