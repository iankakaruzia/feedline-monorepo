import type { FeedFetchResult, ResolvedAddress } from "./fetch-contract.js";
import { createFetchLimiter, type FetchLimits } from "./fetch-limits.js";
import type { HttpTransport } from "./http-transport.js";
import { readResponseBody } from "./http-transport.js";
import { validateFeedUrl, validateResolvedAddresses } from "./url-policy.js";

const MAX_RETRY_AFTER_MS = 24 * 60 * 60 * 1000;

export type AddressResolver = (hostname: string) => Promise<ResolvedAddress[]>;

export type FeedFetchGatewayOptions = {
  timeoutMs: number;
  maxResponseBytes: number;
  maxRedirects: number;
  limits: FetchLimits;
  resolve: AddressResolver;
  transport: HttpTransport;
};

export class FeedFetchGateway {
  private readonly options: FeedFetchGatewayOptions;
  private readonly limiter: ReturnType<typeof createFetchLimiter>;
  private readonly dnsLimiter: ReturnType<typeof createFetchLimiter>;

  constructor(options: FeedFetchGatewayOptions) {
    this.options = options;
    this.limiter = createFetchLimiter(options.limits);
    this.dnsLimiter = createFetchLimiter(options.limits);
  }

  async fetch(input: {
    url: string;
    etag?: string | null;
    lastModified?: string | null;
  }): Promise<FeedFetchResult> {
    const initial = validateFeedUrl(input.url);
    if (!initial.ok) return { ok: false, code: "invalid_url", url: "" };

    let current = initial.url;
    let redirectCount = 0;
    let canonicalUrl: string | null = null;
    let permanentChain = true;
    const deadline = Date.now() + this.options.timeoutMs;
    const releaseGlobal = this.limiter.tryAcquireGlobal();
    if (!releaseGlobal) {
      return { ok: false, code: "rate_limited", url: current.href };
    }
    const pendingLifecycles: Promise<void>[] = [];

    try {
      while (true) {
        const origin = current.origin;
        const release = this.limiter.tryAcquireOrigin(origin);
        if (!release) {
          return { ok: false, code: "rate_limited", url: current.href };
        }

        let requestSettled: Promise<void> | undefined;
        try {
          const remainingTimeout = getRemainingTimeout(deadline);
          if (remainingTimeout <= 0) {
            return { ok: false, code: "timeout", url: current.href };
          }
          const releaseDns = this.dnsLimiter.tryAcquireGlobal();
          if (!releaseDns) {
            return { ok: false, code: "rate_limited", url: current.href };
          }
          let resolution: Promise<ResolvedAddress[]>;
          try {
            resolution = this.options.resolve(current.hostname);
          } catch (error) {
            releaseDns();
            throw error;
          }
          void resolution.then(releaseDns, releaseDns);
          const addresses = await resolveWithTimeout(
            resolution,
            remainingTimeout,
          );
          const addressPolicy = validateResolvedAddresses(addresses);
          if (!addressPolicy.ok) {
            return { ok: false, code: addressPolicy.code, url: current.href };
          }
          const requestTimeout = getRemainingTimeout(deadline);
          if (requestTimeout <= 0) {
            return { ok: false, code: "timeout", url: current.href };
          }

          const response = await this.request(
            current,
            addresses,
            input,
            requestTimeout,
          );
          requestSettled = response.settled;
          const location = response.headers.get("location");
          if (isRedirect(response.status)) {
            await withTimeout(
              drain(response.body),
              getRemainingTimeout(deadline),
            );
            await response.settled;
            release();
            requestSettled = undefined;
            if (!location) {
              return { ok: false, code: "redirect_policy", url: current.href };
            }
            if (redirectCount >= this.options.maxRedirects) {
              return { ok: false, code: "redirect_limit", url: current.href };
            }

            let next: URL;
            try {
              next = new URL(location, current);
            } catch {
              return { ok: false, code: "redirect_policy", url: current.href };
            }
            if (!validateFeedUrl(next.href).ok) {
              return { ok: false, code: "redirect_policy", url: current.href };
            }
            if (response.status === 301 || response.status === 308) {
              if (permanentChain) canonicalUrl = next.href;
            } else {
              permanentChain = false;
              canonicalUrl = null;
            }
            current = next;
            redirectCount += 1;
            continue;
          }

          if (response.status === 304) {
            await withTimeout(
              drain(response.body),
              getRemainingTimeout(deadline),
            );
            return {
              ok: true,
              kind: "not_modified",
              status: 304,
              finalUrl: current.href,
              canonicalUrl,
              etag: response.headers.get("etag"),
              lastModified: response.headers.get("last-modified"),
            };
          }

          if (response.status < 200 || response.status >= 300) {
            await withTimeout(
              drain(response.body),
              getRemainingTimeout(deadline),
            );
            const retryAfterMs = parseRetryAfter(
              response.headers.get("retry-after"),
            );
            return {
              ok: false,
              code:
                response.status === 404 || response.status === 410
                  ? "not_found"
                  : response.status >= 500
                    ? "server_error"
                    : "http_status",
              status: response.status,
              url: current.href,
              ...(retryAfterMs === null ? {} : { retryAfterMs }),
            };
          }

          const declaredSize = parseContentLength(
            response.headers.get("content-length"),
          );
          if (
            declaredSize !== null &&
            declaredSize > this.options.maxResponseBytes
          ) {
            await withTimeout(
              drain(response.body),
              getRemainingTimeout(deadline),
            );
            return { ok: false, code: "response_too_large", url: current.href };
          }

          const body = await withTimeout(
            readResponseBody(response, this.options.maxResponseBytes),
            getRemainingTimeout(deadline),
          );
          if (!body.ok) {
            return { ok: false, code: body.code, url: current.href };
          }

          return {
            ok: true,
            kind: "content",
            status: response.status,
            finalUrl: current.href,
            canonicalUrl,
            body: body.body,
            contentType: response.headers.get("content-type"),
            etag: response.headers.get("etag"),
            lastModified: response.headers.get("last-modified"),
            retryAfterMs: parseRetryAfter(response.headers.get("retry-after")),
          };
        } catch (error) {
          const requestFailure = getRequestFailure(error);
          if (requestFailure) {
            requestSettled = requestFailure.settled;
          }
          return {
            ok: false,
            code: isAbortError(requestFailure?.cause ?? error)
              ? "timeout"
              : "network",
            url: current.href,
          };
        } finally {
          if (requestSettled) {
            pendingLifecycles.push(requestSettled);
            releaseAfter(requestSettled, release);
          } else {
            release();
          }
        }
      }
    } finally {
      releaseAfterAll(pendingLifecycles, releaseGlobal);
    }
  }

  private request(
    url: URL,
    addresses: readonly ResolvedAddress[],
    input: { etag?: string | null; lastModified?: string | null },
    timeoutMs: number,
  ) {
    const controller = new AbortController();
    const bodyDone = deferred();
    let requestTimedOut = false;
    let rejectTimeout!: (reason: unknown) => void;
    const timeoutPromise = new Promise<never>((_resolve, reject) => {
      rejectTimeout = reject;
    });
    const timeout = setTimeout(() => {
      requestTimedOut = true;
      controller.abort();
      const timeoutError = new Error("Feed request timed out");
      timeoutError.name = "AbortError";
      rejectTimeout(timeoutError);
    }, timeoutMs);
    const headers = new Headers();
    if (input.etag) headers.set("if-none-match", input.etag);
    if (input.lastModified)
      headers.set("if-modified-since", input.lastModified);

    const transportResponse = Promise.resolve().then(() =>
      this.options.transport.request({
        url,
        headers,
        signal: controller.signal,
        resolvedAddresses: addresses,
      }),
    );
    const transportSettled = transportResponse.then(
      () => undefined,
      () => {
        bodyDone.resolve();
      },
    );
    void transportResponse.then(
      (response) => {
        if (!requestTimedOut) return;
        const iterator = response.body[Symbol.asyncIterator]();
        void Promise.resolve(iterator.return?.()).catch(() => undefined);
        bodyDone.resolve();
      },
      () => undefined,
    );
    const settled = Promise.all([transportSettled, bodyDone.promise]).then(
      () => undefined,
    );
    return Promise.race([transportResponse, timeoutPromise])
      .then((response) => {
        if (requestTimedOut) bodyDone.resolve();
        return {
          ...response,
          body: requestTimedOut
            ? response.body
            : timedBody(response.body, controller, timeout, bodyDone.resolve),
          settled,
        };
      })
      .catch((error: unknown) => {
        clearTimeout(timeout);
        if (controller.signal.aborted) {
          const timeoutError = new Error("Feed request timed out");
          timeoutError.name = "AbortError";
          throw new FeedRequestFailure(timeoutError, settled);
        }
        throw new FeedRequestFailure(error, settled);
      });
  }
}

class FeedRequestFailure extends Error {
  readonly cause: unknown;
  readonly settled: Promise<void>;

  constructor(cause: unknown, settled: Promise<void>) {
    super(cause instanceof Error ? cause.message : "Feed request failed");
    this.name = cause instanceof Error ? cause.name : "Error";
    this.cause = cause;
    this.settled = settled;
  }
}

function getRemainingTimeout(deadline: number): number {
  return Math.max(0, deadline - Date.now());
}

function getRequestFailure(error: unknown): FeedRequestFailure | null {
  return error instanceof FeedRequestFailure ? error : null;
}

function releaseAfter(lifecycle: Promise<void>, release: () => void): void {
  void lifecycle.then(release, release);
}

function releaseAfterAll(
  lifecycles: readonly Promise<void>[],
  release: () => void,
): void {
  if (lifecycles.length === 0) {
    release();
    return;
  }
  void Promise.allSettled(lifecycles).then(release);
}

async function withTimeout<T>(
  operation: Promise<T>,
  timeoutMs: number,
): Promise<T> {
  if (timeoutMs <= 0) {
    void operation.catch(() => undefined);
    const timeoutError = new Error("Feed operation timed out");
    timeoutError.name = "AbortError";
    throw timeoutError;
  }
  let timeoutId: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_resolve, reject) => {
    timeoutId = setTimeout(() => {
      const timeoutError = new Error("Feed operation timed out");
      timeoutError.name = "AbortError";
      reject(timeoutError);
    }, timeoutMs);
  });
  try {
    return await Promise.race([operation, timeout]);
  } finally {
    if (timeoutId !== undefined) clearTimeout(timeoutId);
  }
}

async function resolveWithTimeout<T>(
  resolution: Promise<T>,
  timeoutMs: number,
): Promise<T> {
  let timeoutId: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_resolve, reject) => {
    timeoutId = setTimeout(() => {
      const timeoutError = new Error("Feed DNS lookup timed out");
      timeoutError.name = "AbortError";
      reject(timeoutError);
    }, timeoutMs);
  });

  try {
    return await Promise.race([resolution, timeout]);
  } finally {
    if (timeoutId !== undefined) clearTimeout(timeoutId);
  }
}

function isRedirect(status: number): boolean {
  return (
    status === 301 ||
    status === 302 ||
    status === 303 ||
    status === 307 ||
    status === 308
  );
}

function parseContentLength(value: string | null): number | null {
  if (!value || !/^\d+$/.test(value)) return null;
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) ? parsed : null;
}

function parseRetryAfter(value: string | null): number | null {
  if (!value) return null;
  if (/^\d+$/.test(value.trim())) {
    return Math.min(Number(value) * 1000, MAX_RETRY_AFTER_MS);
  }
  const timestamp = Date.parse(value);
  return Number.isNaN(timestamp)
    ? null
    : Math.min(MAX_RETRY_AFTER_MS, Math.max(0, timestamp - Date.now()));
}

async function drain(body: AsyncIterable<Uint8Array>): Promise<void> {
  for await (const _chunk of body) {
    // Consume non-content responses so the underlying connection can be reused.
  }
}

async function* timedBody(
  body: AsyncIterable<Uint8Array>,
  controller: AbortController,
  timeout: ReturnType<typeof setTimeout>,
  onSettled: () => void,
): AsyncIterable<Uint8Array> {
  let completed = false;
  try {
    for await (const chunk of body) yield chunk;
    completed = true;
  } catch (error) {
    if (controller.signal.aborted) {
      const timeoutError = new Error("Feed response timed out");
      timeoutError.name = "AbortError";
      throw timeoutError;
    }
    throw error;
  } finally {
    if (!completed) controller.abort();
    clearTimeout(timeout);
    onSettled();
  }
}

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((resolvePromise) => {
    resolve = resolvePromise;
  });
  return { promise, resolve };
}

function isAbortError(error: unknown): boolean {
  return error instanceof Error && error.name === "AbortError";
}
