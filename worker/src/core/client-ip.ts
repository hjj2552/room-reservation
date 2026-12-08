/** A rate-limit identity, not the original address used for diagnostics or other IP consumers. */
export function clientRateLimitKey(value: string): string | null {
  const octets = value.split(".");
  if (octets.length === 4 && octets.every(part => /^(0|[1-9][0-9]{0,2})$/.test(part) && Number(part) <= 255)) {
    return value;
  }
  if (!value.includes(":") || !/^[0-9A-Fa-f:.]+$/.test(value)) return null;
  let address: string;
  try {
    // The URL IPv6 parser validates and canonicalizes compressed and embedded IPv4 notation.
    const host = new URL(`http://[${value}]/`).hostname;
    if (!host.startsWith("[") || !host.endsWith("]")) return null;
    address = host.slice(1, -1);
  } catch {
    return null;
  }
  const [head, tail] = address.split("::");
  const left = head ? head.split(":") : [];
  const right = tail ? tail.split(":") : [];
  const words = (tail === undefined ? left : [
    ...left, ...Array<string>(8 - left.length - right.length).fill("0"), ...right,
  ]).map(word => Number.parseInt(word, 16));
  // IPv4-mapped IPv6 represents the same IPv4 client, including the all-hex spelling.
  if (words.slice(0, 5).every(word => word === 0) && words[5] === 0xffff) {
    return [words[6]! >> 8, words[6]! & 255, words[7]! >> 8, words[7]! & 255].join(".");
  }
  return `${words.slice(0, 4).map(word => word.toString(16).padStart(4, "0")).join(":")}::/64`;
}
