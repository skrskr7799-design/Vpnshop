import { hash, verify } from "@node-rs/argon2";
import { generateToken } from "../../lib/crypto";
import { ResourceLane } from "../../lib/resource-lane";
import { AppError } from "../../lib/errors";

// argon2id, параметры по минимуму OWASP: 19 MiB памяти, 2 прохода, 1 поток.
const OPTIONS = { memoryCost: 19456, timeCost: 2, parallelism: 1 };

// The native boundary is shared by customer, staff, reauth and password writes
// in this process. Until policy activation is implemented, it is pass-through.
let passwordAdmission: ResourceLane | undefined;

async function runPasswordWork<T>(task: () => Promise<T>): Promise<T> {
  const lane = passwordAdmission;
  if (!lane) return task();
  const result = await lane.run(task);
  if (!result.admitted) throw new AppError(503, "ADMISSION_CAPACITY", 1);
  return result.value;
}

export const hashPassword = (plain: string): Promise<string> =>
  runPasswordWork(() => hash(plain, OPTIONS));

export async function verifyPassword(hashed: string, plain: string): Promise<boolean> {
  // Only actual verification failures are converted to false. Admission
  // refusal occurs outside this catch, identical for real and dummy hashes.
  return runPasswordWork(async () => {
    try {
      return await verify(hashed, plain);
    } catch {
      return false;
    }
  });
}

// Хэш-пустышка: при входе с несуществующим email делаем такую же работу,
// чтобы время ответа не выдавало, есть ли аккаунт.
const dummyHash = hashPassword(generateToken());

export async function verifyAgainstDummy(plain: string): Promise<void> {
  await verifyPassword(await dummyHash, plain);
}

/** Test-only, process-wide real native-boundary activation. The dummy startup
 * hash has settled first. No queue here: some callers hold transaction locks.
 * The scope must drain its work before returning; no live lane can be replaced.
 */
export async function withPasswordAdmissionForResearch<T>(
  active: number,
  run: (lane: ResourceLane) => Promise<T>,
): Promise<T> {
  if (process.env.NODE_ENV !== "test") throw new Error("Password admission research is test-only");
  await dummyHash;
  if (passwordAdmission) throw new Error("Password admission is already configured");
  const lane = new ResourceLane({ active, waiting: 0, waitMs: 1 });
  passwordAdmission = lane;
  let result: T;
  let drained = false;
  try {
    result = await run(lane);
  } finally {
    lane.close();
    drained = lane.snapshot().active === 0;
    // Preserve the original exception and keep a closed lane installed if
    // the research callback failed to drain its work.
    if (drained) passwordAdmission = undefined;
  }
  // A successful callback must not leave live permits behind. Throw outside
  // finally so this invariant cannot mask an exception from the callback.
  if (!drained) throw new Error("Password admission scope returned with active work");
  return result;
}
