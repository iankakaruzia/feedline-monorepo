import { isIP } from "node:net";

import type { ResolvedAddress } from "./fetch-contract.js";

type UrlPolicyResult =
  | { ok: true; url: URL }
  | { ok: false; code: "invalid_url" };

type AddressPolicyResult =
  | { ok: true }
  | { ok: false; code: "blocked_address" };

export function validateFeedUrl(value: string): UrlPolicyResult {
  try {
    const url = new URL(value);
    if (
      (url.protocol !== "http:" && url.protocol !== "https:") ||
      url.username !== "" ||
      url.password !== ""
    ) {
      return { ok: false, code: "invalid_url" };
    }
    return { ok: true, url };
  } catch {
    return { ok: false, code: "invalid_url" };
  }
}

export function validateResolvedAddresses(
  addresses: readonly ResolvedAddress[],
): AddressPolicyResult {
  if (addresses.length === 0) return { ok: false, code: "blocked_address" };
  if (addresses.some((address) => isBlockedAddress(address))) {
    return { ok: false, code: "blocked_address" };
  }
  return { ok: true };
}

function isBlockedAddress(address: ResolvedAddress): boolean {
  if (isIP(address.address) !== address.family) return true;
  return address.family === 4
    ? isBlockedIpv4(address.address)
    : isBlockedIpv6(address.address);
}

function isBlockedIpv4(value: string): boolean {
  const parts = value.split(".").map(Number);
  if (
    parts.length !== 4 ||
    parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)
  ) {
    return true;
  }
  const [first, second, third] = parts;
  if (first === undefined || second === undefined || third === undefined) {
    return true;
  }
  return (
    first === 0 ||
    first === 10 ||
    first === 127 ||
    (first === 100 && second >= 64 && second <= 127) ||
    (first === 169 && second === 254) ||
    (first === 172 && second >= 16 && second <= 31) ||
    (first === 192 && second === 0 && third === 0) ||
    (first === 192 && second === 0 && third === 2) ||
    (first === 192 && second === 168) ||
    (first === 192 && second === 88 && third === 99) ||
    (first === 198 && (second === 18 || second === 19)) ||
    (first === 198 && second === 51 && third === 100) ||
    (first === 203 && second === 0 && third === 113) ||
    first >= 224
  );
}

function isBlockedIpv6(value: string): boolean {
  const bytes = parseIpv6(value);
  if (!bytes) return true;

  const isZero = bytes.every((byte) => byte === 0);
  const isLoopback = isZero || bytes.slice(0, 15).every((byte) => byte === 0);
  const isMappedIpv4 =
    bytes.slice(0, 10).every((byte) => byte === 0) &&
    bytes[10] === 0xff &&
    bytes[11] === 0xff;

  if (isMappedIpv4) {
    return isBlockedIpv4(bytes.slice(12).join(".").replaceAll(",", "."));
  }

  return (
    isLoopback ||
    bytes[0] === 0xff ||
    (bytes[0] === 0xfe && (bytes[1] ?? 0) >= 0x80 && (bytes[1] ?? 0) <= 0x9f) ||
    ((bytes[0] ?? 0) >= 0xfc && (bytes[0] ?? 0) <= 0xfd) ||
    (bytes[0] === 0x20 &&
      bytes[1] === 0x01 &&
      bytes[2] === 0x0d &&
      bytes[3] === 0xb8) ||
    (bytes[0] === 0x20 &&
      bytes[1] === 0x01 &&
      bytes[2] === 0x00 &&
      bytes[3] === 0x02) ||
    (bytes[0] === 0x20 &&
      bytes[1] === 0x01 &&
      bytes[2] === 0x00 &&
      bytes[3] === 0x00) ||
    (bytes[0] === 0x01 &&
      bytes[1] === 0x00 &&
      bytes.slice(2, 8).every((byte) => byte === 0)) ||
    (bytes[0] === 0x20 &&
      bytes[1] === 0x01 &&
      bytes[2] === 0x00 &&
      bytes[3] === 0x01) ||
    (bytes[0] === 0x20 && bytes[1] === 0x02) ||
    (bytes[0] === 0x20 &&
      bytes[1] === 0x01 &&
      bytes[2] === 0x00 &&
      ((bytes[3] ?? 0) & 0xf0) === 0x10) ||
    (bytes[0] === 0x20 &&
      bytes[1] === 0x01 &&
      bytes[2] === 0x00 &&
      ((bytes[3] ?? 0) & 0xf0) === 0x20) ||
    (bytes[0] === 0x00 &&
      bytes[1] === 0x64 &&
      bytes[2] === 0xff &&
      bytes[3] === 0x9b &&
      bytes.slice(4, 12).every((byte) => byte === 0)) ||
    (bytes[0] === 0x00 &&
      bytes[1] === 0x64 &&
      bytes[2] === 0xff &&
      bytes[3] === 0x9b &&
      bytes[4] === 0x00 &&
      bytes[5] === 0x01) ||
    bytes.slice(0, 12).every((byte) => byte === 0)
  );
}

function parseIpv6(value: string): number[] | null {
  const normalized = value.toLowerCase();
  const halves = normalized.split("::");
  if (halves.length > 2) return null;

  const parsePart = (part: string): number[] => {
    if (!part) return [];
    const pieces = part.split(":");
    const result: number[] = [];
    for (const piece of pieces) {
      if (piece.includes(".")) {
        const ipv4 = piece.split(".").map(Number);
        if (
          ipv4.length !== 4 ||
          ipv4.some(
            (octet) => !Number.isInteger(octet) || octet < 0 || octet > 255,
          )
        ) {
          return [];
        }
        result.push(ipv4[0] ?? 0, ipv4[1] ?? 0, ipv4[2] ?? 0, ipv4[3] ?? 0);
        continue;
      }
      if (!/^[0-9a-f]{1,4}$/.test(piece)) return [];
      const number = Number.parseInt(piece, 16);
      result.push(number >> 8, number & 0xff);
    }
    return result;
  };

  const left = parsePart(halves[0] ?? "");
  const right = parsePart(halves[1] ?? "");
  if (
    left.length + right.length > 16 ||
    (halves.length === 1 && left.length !== 16)
  ) {
    return null;
  }
  const zeros = halves.length === 2 ? 16 - left.length - right.length : 0;
  return [...left, ...Array.from({ length: zeros }, () => 0), ...right];
}
