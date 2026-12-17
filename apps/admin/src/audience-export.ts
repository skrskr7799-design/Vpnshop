import { ApiError } from "./api";

/** Existing server limit is 5,000 UUID rows. Cap bytes before materializing
 * the body. No arbitrary columns, spreadsheet formulas or raw errors. */
const MAX_EXPORT_BYTES = 256 * 1024;
const UUID = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
export function validAudienceCsv(text: string, expected: number): boolean {
  if (!Number.isSafeInteger(expected) || expected < 0 || expected > 5000) return false;
  const lines = text.split("\r\n");
  return lines[0] === "customer_id" && lines.at(-1) === "" &&
    lines.length === expected + 2 && lines.slice(1,-1).every(line => UUID.test(line));
}
export async function readAudienceCsv(response: Response, expected: number): Promise<Blob> {
  if (!response.ok) {
    // Explicit reviewed codes also let the source audit verify every branch.
    switch (response.status) {
      case 401: throw new ApiError(401,"UNAUTHENTICATED");
      case 403: throw new ApiError(403,"FORBIDDEN");
      case 404: throw new ApiError(404,"NOT_FOUND");
      case 429: throw new ApiError(429,"RATE_LIMIT_EXCEEDED");
      default: throw new ApiError(response.status,"UNAVAILABLE");
    }
  }
  if (response.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase() !== "text/csv" ||
      !response.body || response.redirected) throw new Error("Invalid export response");
  const length = response.headers.get("content-length");
  if (length !== null && (!/^\d+$/.test(length) || Number(length)>MAX_EXPORT_BYTES)) throw new Error("Export size limit");
  const reader = response.body.getReader();
  const decoder = new TextDecoder("utf-8",{fatal:true});
  let bytes=0, text="";
  try {
    while (true) {
      const {done,value} = await reader.read();
      if (done) break;
      bytes+=value.byteLength;
      if (bytes>MAX_EXPORT_BYTES) throw new Error("Export size limit");
      text+=decoder.decode(value,{stream:true});
    }
    text+=decoder.decode();
    if (!validAudienceCsv(text,expected)) throw new Error("Invalid export contents");
    return new Blob([text],{type:"text/csv;charset=utf-8"});
  } catch (error) {
    await reader.cancel().catch(() => undefined);
    throw error;
  } finally { reader.releaseLock(); }
}
