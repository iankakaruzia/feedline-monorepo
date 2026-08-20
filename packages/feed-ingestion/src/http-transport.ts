import { request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";

import type { ResolvedAddress } from "./fetch-contract.js";

export type HttpResponse = {
  status: number;
  headers: Headers;
  body: AsyncIterable<Uint8Array>;
};

export type HttpRequestInput = {
  url: URL;
  headers: Headers;
  signal: AbortSignal;
  resolvedAddresses: readonly ResolvedAddress[];
};

export type HttpTransport = {
  request(input: HttpRequestInput): Promise<HttpResponse>;
};

export type BoundedBodyResult =
  | { ok: true; body: Uint8Array }
  | { ok: false; code: "response_too_large" };

export function readResponseBody(
  response: HttpResponse,
  maxBytes: number,
): Promise<BoundedBodyResult> {
  return collectBody(response.body, maxBytes);
}

export function createNodeHttpTransport(): HttpTransport {
  return {
    request: requestWithNode,
  };
}

async function requestWithNode(input: HttpRequestInput): Promise<HttpResponse> {
  const resolvedAddresses = input.resolvedAddresses;
  const resolvedAddress = resolvedAddresses[0];
  if (!resolvedAddress) throw new Error("No resolved address");

  const requestFunction =
    input.url.protocol === "https:" ? httpsRequest : httpRequest;
  const headers: Record<string, string> = {};
  input.headers.forEach((value, key) => {
    headers[key] = value;
  });

  return new Promise((resolve, reject) => {
    const request = requestFunction(
      {
        hostname: input.url.hostname,
        port: input.url.port || undefined,
        path: `${input.url.pathname}${input.url.search}`,
        method: "GET",
        headers,
        signal: input.signal,
        servername: input.url.hostname,
        lookup: (_hostname, options, callback) => {
          if (options.all) {
            callback(null, [...resolvedAddresses]);
          } else {
            callback(null, resolvedAddress.address, resolvedAddress.family);
          }
        },
      },
      (response) => {
        const responseHeaders = new Headers();
        for (const [key, value] of Object.entries(response.headers)) {
          if (Array.isArray(value)) {
            for (const item of value) responseHeaders.append(key, item);
          } else if (value !== undefined) {
            responseHeaders.set(key, value);
          }
        }

        resolve({
          status: response.statusCode ?? 0,
          headers: responseHeaders,
          body: responseBody(response),
        });
      },
    );
    request.once("error", reject);
    request.end();
  });
}

async function* responseBody(
  response: AsyncIterable<Uint8Array>,
): AsyncIterable<Uint8Array> {
  for await (const chunk of response) {
    yield chunk;
  }
}

async function collectBody(
  body: AsyncIterable<Uint8Array>,
  maxBytes: number,
): Promise<BoundedBodyResult> {
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  for await (const chunk of body) {
    totalBytes += chunk.byteLength;
    if (totalBytes > maxBytes) {
      return { ok: false, code: "response_too_large" };
    }
    chunks.push(chunk);
  }

  const result = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    result.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return { ok: true, body: result };
}
