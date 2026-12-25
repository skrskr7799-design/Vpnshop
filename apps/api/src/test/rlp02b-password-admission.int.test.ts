import { expect, it } from "vitest";
import { buildApp } from "../app";
import { env } from "../config/env";
import { prisma } from "../lib/prisma";
import { createEmailAccount } from "../modules/auth/auth.service";
import { createSession } from "../modules/auth/session.service";
import { hashPassword, verifyPassword, verifyAgainstDummy, withPasswordAdmissionForResearch } from "../modules/auth/password";
import { buildTestAdminApp, createEnrolledAdmin, PASSWORD } from "../modules/admin/admin.test-helpers";
import { resetDatabase } from "./db";

it("RLP-02B native boundary preserves equal overload responses for real and dummy credentials", async () => {
  await resetDatabase();
  const email = "rlp02b-customer@example.invalid";
  const password = "fixture-password-123";
  const passwordHash = await hashPassword(password);
  const user = await prisma.$transaction(db => createEmailAccount(db, {
    email, passwordHash, manualActivatedAt: new Date(),
  }));
  const token = (await createSession(user, {})).accessToken;
  const owner = await createEnrolledAdmin("rlp02b-owner@example.invalid", "OWNER");
  const web = await buildApp();
  const admin = await buildTestAdminApp({ allowedCidrs: ["192.0.2.0/24"] });
  const login = (address: string, plain = password) => web.inject({
    method: "POST", url: "/api/auth/login", remoteAddress: "192.0.2.1",
    headers: { origin: env.WEB_ORIGIN }, payload: { email: address, password: plain },
  });
  const staffLogin = (username: string, plain = PASSWORD) => admin.inject({
    method: "POST", url: "/api/auth/login", remoteAddress: "192.0.2.1",
    headers: { origin: env.ADMIN_ORIGIN }, payload: { username, password: plain },
  });
  try {
    await withPasswordAdmissionForResearch(1, async lane => {
      let release!: () => void;
      const hold = new Promise<void>(resolve => { release = resolve; });
      // Deterministic occupied permit: not a claim that native work is
      // running during these four HTTP requests. Native overlap tested in 02A.
      const occupied = lane.run(() => hold);
      try {
        const before = { customer: await prisma.session.count(), staff: await prisma.adminSession.count(),
          challenges: await prisma.staffChallenge.count() };
        const denied = [
          await login(email), await login("rlp02b-unknown@example.invalid"),
          await staffLogin(owner.username), await staffLogin("fixture-rlp02b-unknown"),
        ];
        for (const response of denied) {
          expect(response.statusCode).toBe(503);
          expect(response.json()).toEqual({ error: { code: "ADMISSION_CAPACITY" } });
          expect(response.headers["retry-after"]).toBe("1");
          expect(response.cookies).toEqual([]);
        }
        await expect(hashPassword(password)).rejects.toMatchObject({statusCode:503,code:"ADMISSION_CAPACITY"});
        expect(lane.snapshot()).toMatchObject({active:1,waiting:0,started:1,completed:0,refusals:{full:5}});
        expect(await prisma.session.count()).toBe(before.customer);
        expect(await prisma.adminSession.count()).toBe(before.staff);
        expect(await prisma.staffChallenge.count()).toBe(before.challenges);
        const read = await web.inject({url:"/api/auth/me",remoteAddress:"192.0.2.1",cookies:{vpn_at:token}});
        const staffRead = await admin.inject({url:"/api/me",remoteAddress:"192.0.2.1",cookies:{vpn_admin:owner.sessionToken}});
        const health = await web.inject({url:"/api/health",remoteAddress:"192.0.2.1"});
        expect([read.statusCode,staffRead.statusCode,health.statusCode]).toEqual([200,200,200]);
      } finally {release();await occupied;}
      // Wrong and unknown credentials resume their existing identical 401
      // contract. Correct credentials retain live account and 2FA checks.
      for (const response of [
        await login(email,"wrong-fixture-password"),
        await login("rlp02b-unknown@example.invalid"),
        await staffLogin(owner.username,"wrong-fixture-password"),
        await staffLogin("fixture-rlp02b-unknown"),
      ]) {
        expect(response.statusCode).toBe(401);
        expect(response.json()).toEqual({error:{code:"INVALID_CREDENTIALS"}});
        expect(response.headers["retry-after"]).toBeUndefined();
      }
      expect((await login(email)).statusCode).toBe(200);
      const staff = await staffLogin(owner.username);
      expect(staff.statusCode).toBe(200);
      expect(staff.json()).toMatchObject({step:"verify_2fa"});
      expect(staff.cookies.some(cookie=>cookie.name==="vpn_admin")).toBe(false);
      expect(lane.snapshot()).toMatchObject({active:0,waiting:0,started:7,completed:7,peakActive:1,refusals:{full:5}});
      console.log("RLP02B "+JSON.stringify({kind:"native-boundary",overload:503,invalid:401,read:200,staffRead:200,health:200,staffFactor:"verify_2fa",lane:lane.snapshot()}));
    });
    // Test scope restored; original APIs still operate with unchanged hash.
    expect(await verifyPassword(passwordHash,password)).toBe(true);
  } finally {await web.close();await admin.close();}
},120000);

it("RLP-02B actual hash and verify calls share the same finite native boundary and recover",async()=>{
  await resetDatabase();
  const plain="rlp02b-native-fixture";
  const hash=await hashPassword(plain);
  await verifyAgainstDummy(plain);
  await withPasswordAdmissionForResearch(2,async lane=>{
    const results=await Promise.allSettled([
      hashPassword(plain),verifyPassword(hash,plain),verifyAgainstDummy(plain),verifyPassword(hash,plain),
    ]);
    expect(results[0]).toMatchObject({status:"fulfilled"});
    if(results[0]?.status==="fulfilled")expect(results[0].value).toMatch(/^\$argon2id\$/);
    expect(results[1]).toEqual({status:"fulfilled",value:true});
    for(const result of results.slice(2))expect(result).toMatchObject({
      status:"rejected",reason:{statusCode:503,code:"ADMISSION_CAPACITY"},
    });
    expect(lane.snapshot()).toMatchObject({active:0,waiting:0,started:2,completed:2,peakActive:2,refusals:{full:2}});
    expect(await verifyPassword("invalid-hash",plain)).toBe(false);
    await verifyAgainstDummy(plain);
    expect(await verifyPassword(hash,plain)).toBe(true);
    expect(lane.snapshot()).toMatchObject({active:0,started:5,completed:5});
  });
},120000);
