import { promises as dns } from "node:dns";

import type { AddressResolver } from "./fetch-gateway.js";

export function createNodeAddressResolver(): AddressResolver {
  return async (hostname) => {
    const normalizedHostname = hostname.replace(/^\[|\]$/g, "");
    const addresses = await dns.lookup(normalizedHostname, {
      all: true,
      verbatim: true,
    });
    return addresses.map(({ address, family }) => ({
      address,
      family: family as 4 | 6,
    }));
  };
}
