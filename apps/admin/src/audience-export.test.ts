import { describe, expect, it } from "vitest";
import { readAudienceCsv, validAudienceCsv } from "./audience-export";

const id="b1a2c3d4-1111-4222-8333-444455556666";
const csv="customer_id\r\n"+id+"\r\n";
const response=(body: string, type="text/csv; charset=utf-8") => new Response(body,{headers:{"Content-Type":type}});
describe("CX-03A real audience CSV", () => {
  it("preserves exact received bytes and valid empty exports", async () => {
    expect(await (await readAudienceCsv(response(csv),1)).text()).toBe(csv);
    expect(validAudienceCsv("customer_id\r\n",0)).toBe(true);
  });
  it.each(["", "id\r\n"+id+"\r\n", "customer_id\r\n=1+1\r\n", "customer_id\r\n"+id, csv+"\r\n"])("rejects wrong schema or unsafe cells %#", text => {
    expect(validAudienceCsv(text,1)).toBe(false);
  });
  it("rejects a count mismatch and invalid expected count", () => {
    expect(validAudienceCsv(csv,0)).toBe(false);
    expect(validAudienceCsv(csv,5001)).toBe(false);
    expect(validAudienceCsv(csv,NaN)).toBe(false);
  });
  it("rejects HTTP denial and non-CSV success", async () => {
    await expect(readAudienceCsv(new Response("{}",{status:403}),1)).rejects.toMatchObject({status:403,code:"FORBIDDEN"});
    await expect(readAudienceCsv(response(csv,"text/html"),1)).rejects.toThrow();
  });
  it("bounds both declared and streamed bytes", async () => {
    await expect(readAudienceCsv(new Response(csv,{headers:{"Content-Type":"text/csv","Content-Length":"300000"}}),1)).rejects.toThrow();
    await expect(readAudienceCsv(response("x".repeat(300000)),1)).rejects.toThrow();
  });
});
