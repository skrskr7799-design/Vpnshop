import { isIP } from "node:net";

type NetworkSource = "session_issue_or_refresh" | "login";

export function sessionClient(userAgent: string | null) {
  const ua = userAgent ?? "";
  const os = /iPad|iPhone|iPod/i.test(ua) ? "iOS"
    : /Android/i.test(ua) ? "Android" : /CrOS/i.test(ua) ? "ChromeOS" : /Windows/i.test(ua) ? "Windows"
      : /Macintosh|Mac OS X/i.test(ua) ? "macOS" : /Linux/i.test(ua) ? "Linux" : null;
  const browser = /Edg(?:A|iOS)?\//i.test(ua) ? "Edge" : /OPR\/|OPiOS\//i.test(ua) ? "Opera"
    : /SamsungBrowser\//i.test(ua) ? "Samsung Internet" : /Firefox\/|FxiOS\//i.test(ua) ? "Firefox"
      : /Chrome\/|CriOS\//i.test(ua) ? "Chrome" : /Version\/.*Safari\//i.test(ua) ? "Safari" : null;
  const deviceType = /iPad|Tablet/i.test(ua) ? "tablet" : /iPhone|iPod|Mobile/i.test(ua) ? "mobile"
    : os && ["Windows", "Linux", "macOS", "ChromeOS"].includes(os) ? "desktop" : null;
  return { deviceType, browser, os };
}

function networkPrefix(ip: string | null | undefined): string | null {
  if (!ip || ip.includes("%")) return null;
  const family = isIP(ip);
  if (family === 4) return ip.split(".").slice(0, 3).join(".") + ".0/24";
  if (family !== 6) return null;

  // WHATWG canonicalizes IPv6, including embedded IPv4, without a network lookup.
  const canonical = new URL("http://[" + ip + "]/").hostname.slice(1, -1);
  const [head, tail] = canonical.split("::");
  const left = head ? head.split(":") : [];
  const right = tail ? tail.split(":") : [];
  const groups = [...left, ...Array<string>(8 - left.length - right.length).fill("0"), ...right];
  if (groups.slice(0, 5).every(group => group === "0") && groups[5] === "ffff") {
    const hi = Number.parseInt(groups[6]!, 16);
    const lo = Number.parseInt(groups[7]!, 16);
    return [hi >> 8, hi & 255, lo >> 8, "0/24"].join(".");
  }
  const network = new URL("http://[" + groups.slice(0, 3).join(":") + "::]/");
  return network.hostname.slice(1, -1) + "/48";
}

export function sessionNetwork(ip: string | null | undefined, source: NetworkSource) {
  return { prefix: networkPrefix(ip), source, approximateCity: null };
}
