import { panelHttp } from "../../lib/integration-metrics";
import { panelCooldown } from "./panel-cooldown";
import { panelReadiness, supportsPanel } from "./remnawave.compat";
import { z } from "zod";
import { RemnawaveError } from "./remnawave.errors";
import {
  hwidDevicesResponseSchema,
  internalSquadsResponseSchema,
  metadataResponseSchema,
  userResponseSchema,
  usersPageSchema,
  usersStreamSchema,
  streamPageSize,
  type RemnawaveUser,
  type RemnawaveUserStatus,
} from "./remnawave.schemas";

// Маршруты в точности как в официальном контракте (проверяется тестом).
export const REMNAWAVE_ROUTES = {
  users: "/api/users/",
  usersStream: "/api/users/stream", // pinned upstream 6853666, newer than the vendored contract
  userById: (id: number) => `/api/users/${id}`,
  disable: (id: number) => `/api/users/${id}/actions/disable`,
  enable: (id: number) => `/api/users/${id}/actions/enable`,
  userByUsername: (username: string) => `/api/users/by-username/${encodeURIComponent(username)}`,
  internalSquads: "/api/internal-squads/",
  metadata: "/api/system/metadata",
  revokeSubscription: (id: number) => `/api/users/${id}/actions/revoke`,
  deleteDevice: "/api/hwid/devices/delete",
  deleteAllDevices: "/api/hwid/devices/delete-all",
  userDevices: (id: number) => `/api/hwid/devices/${id}`,
} as const;

export type RemnawaveClientConfig = {
  cooldown?: ReturnType<typeof panelCooldown>;
  baseUrl: string;
  installation?: { instance: string; squads: readonly string[]; bindingOrigin?: string };
  verifyRoute?: () => Promise<void>;
  token: string;
  /** X-Api-Key для панели, закрытой Caddy */
  apiKey?: string;
  /** Слать x-forwarded-for/proto: для прямого доступа к панели по внутренней сети */
  trustedProxyHeaders?: boolean;
  timeoutMs?: number;
  /** Сколько раз повторять безопасные (GET) запросы при сбоях сети и 5xx */
  readRetries?: number;
  strictErrors?: boolean;
  retryDelayMs?: number;
  fetchImpl?: typeof fetch;
};

export type PanelContacts = { email?: string; telegramId?: number };

export type CreateUserInput = PanelContacts & {
  description?: string;
  username: string; // 3-36 символов: буквы, цифры, _ и -
  expireAt: Date;
  hwidDeviceLimit: number;
  activeInternalSquads: string[];
  status?: "ACTIVE" | "DISABLED";
  /** 0 это безлимит */
  trafficLimitBytes?: number;
};

export type UpdateUserInput = PanelContacts & {
  id: number;
  expireAt?: Date;
  /** Вручную можно выставить только ACTIVE или DISABLED */
  status?: "ACTIVE" | "DISABLED";
  hwidDeviceLimit?: number | null;
  activeInternalSquads?: string[];
};

type RequestOptions<T> = {
  method: "GET" | "POST" | "PATCH";
  path: string;
  schema: z.ZodType<T>;
  access?: boolean;
  contactPage?: boolean;
  body?: unknown;
};

const TIMEOUT_MS = 30_000;
const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export class RemnawaveClient {
  private readonly cooldown: ReturnType<typeof panelCooldown>;
  private readonly baseUrl: string;
  private readonly fetchImpl: typeof fetch;

  private routeDeadline = 0;
  private routeCheck?: Promise<void>;
  private lastVersion?: string;
  private routeCurrent = () => !this.config.verifyRoute || performance.now() < this.routeDeadline;

  private invalidateRoute() {
    this.routeDeadline = 0;
    this.routeCheck = undefined;
  }

  private async proveRoute() {
    const verify = this.config.verifyRoute!;
    if (!this.routeCheck) {
      const check = verify().then(() => {
        if (this.routeCheck === check) this.routeDeadline = performance.now() + 300_000;
      }).finally(() => {
        if (this.routeCheck === check) this.routeCheck = undefined;
      });
      this.routeCheck = check;
    }
    await this.routeCheck;
  }

  get routeVerified() { return this.routeCurrent(); }

  readonly readiness?: ReturnType<typeof panelReadiness>;

  constructor(private readonly config: RemnawaveClientConfig) {
    const installation = config.installation && { ...config.installation, squads: [...config.installation.squads] };
    this.config = { ...config, installation };
    if (installation?.bindingOrigin && installation.bindingOrigin !== config.baseUrl && !config.verifyRoute)
      throw new Error("PANEL_IDENTITY_UNVERIFIED");
    if (installation) this.readiness = panelReadiness(this, installation.squads, config.verifyRoute ? () => this.routeDeadline : undefined);
    this.cooldown = config.cooldown ?? panelCooldown();
    this.baseUrl = config.baseUrl;
    this.fetchImpl = config.fetchImpl ?? fetch;
  }

  async getMetadata(singleAttempt = false): Promise<{ version: string }> {
    const probe = { method: "GET", path: REMNAWAVE_ROUTES.metadata, schema: metadataResponseSchema } as const;
    try {
      const { response } = singleAttempt ? await this.requestOnce(probe) : await this.request(probe);
      if (this.lastVersion !== undefined && this.lastVersion !== response.version) this.invalidateRoute();
      this.lastVersion = response.version;
      this.readiness?.observe(response.version);
      return { version: response.version };
    } catch (error) {
      this.invalidateRoute();
      this.lastVersion = undefined;
      this.readiness?.observe();
      throw error;
    }
  }

  assertInstallation({ instance, origin, allowedSquads }: { instance: string; origin: string; allowedSquads?: readonly string[] }) {
    const scope = this.config.installation;
    if (scope && (origin !== (scope.bindingOrigin ?? this.baseUrl) || instance !== scope.instance ||
        !allowedSquads || scope.squads.length !== allowedSquads.length || scope.squads.some(id => !allowedSquads.includes(id))))
      throw new Error("PANEL_CONTRACT_MISMATCH");
  }

  private assertWriteReady(access = false) {
    if (this.readiness && !this.readiness.current(access ? "access" : "revision"))
      throw new RemnawaveError("unavailable", null, "Remnawave compatibility check required");
  }

  /** null, если пользователя нет (404) */
  async getUserByUsername(username: string, strict = this.config.strictErrors): Promise<RemnawaveUser | null> {
    try {
      const { response } = await this.request({
        method: "GET",
        path: REMNAWAVE_ROUTES.userByUsername(username),
        schema: userResponseSchema,
      });
      return response;
    } catch (err) {
      if (err instanceof RemnawaveError && err.kind === "not_found" && (!strict || err.errorCode === "A063")) return null;
      throw err;
    }
  }

  // One version probe per lookup. No transport retries outside the worker's lease checks.
  async supportsIdentityStream() {
    return supportsPanel((await this.getMetadata(true)).version, "identityStream");
  }

  async streamContact(field: keyof PanelContacts, value: string, guard: () => Promise<void>, progress?: () => void) {
    const invalid = () => new RemnawaveError("invalid_response", null, "Invalid identity stream");
    if (field === "telegramId" ? !/^[1-9][0-9]*$/.test(value) || !Number.isSafeInteger(Number(value))
      : field !== "email" || !z.email().safeParse(value).success) throw invalid();
    const matches: RemnawaveUser[] = [];
    let lastId = 0;
    for (let page = 0; page < 3; page++) {
      const query = new URLSearchParams({ [field]: value, size: String(streamPageSize) });
      if (lastId) query.set("cursor", String(lastId));
      await guard();
      if (page > 0) progress?.();
      const { response: { users, hasMore, nextCursor } } = await this.requestOnce({
        method: "GET", path: REMNAWAVE_ROUTES.usersStream + "?" + query, schema: usersStreamSchema,
      });
      // size+1 guarantees a full non-terminal page and at least one subsequent row.
      if (lastId && !users.length) throw invalid();
      for (const row of users) {
        if (row.id <= lastId || (field === "telegramId" ? row.telegramId !== Number(value) : row.email !== value))
          throw invalid();
        lastId = row.id;
        matches.push(row);
      }
      if (!hasMore) {
        if (nextCursor !== null) throw invalid();
        return matches;
      }
      if (users.length !== streamPageSize || nextCursor !== String(lastId)) throw invalid();
    }
    throw new RemnawaveError("invalid_response", null, "Identity stream page budget exhausted");
  }

  async getUsersPage(start: number, size: number) {
    // 3.4.9's repository fixes descending order by users.id and ignores client sorting.
    const query = new URLSearchParams({ start: String(start), size: String(size) });
    const { response } = await this.request({ method: "GET", path: REMNAWAVE_ROUTES.users + "?" + query, schema: usersPageSchema });
    return response;
  }

  async findUsersByContact(field: "email" | "telegramId", value: string, page?: { start: number; size: number }) {
    const { start, size } = page ?? { start: 0, size: 10 };
    const query = new URLSearchParams({ start: String(start), size: String(size),
      filters: JSON.stringify([{ id: field, value }]), filterModes: JSON.stringify({ [field]: "contains" }) });
    const opts = { method: "GET" as const, path: REMNAWAVE_ROUTES.users + "?" + query, schema: usersPageSchema };
    // Leased discovery retries the whole lookup via Worker backoff.
    const { response } = !page ? await this.request(opts) : await this.requestOnce({ ...opts, contactPage: true });
    return response;
  }

  async getUserById(id: number): Promise<RemnawaveUser | null> {
    try {
      const { response } = await this.request({
        method: "GET", path: REMNAWAVE_ROUTES.userById(id), schema: userResponseSchema,
      });
      return response;
    } catch (err) {
      if (err instanceof RemnawaveError && err.kind === "not_found" && err.errorCode === "A063") return null;
      throw err;
    }
  }

  async revokeSubscriptionForStaging(id: number, replacement: string): Promise<void> {
    const shortUuid = z.string().regex(/^[A-Za-z0-9_-]{16,64}$/).parse(replacement);
    await this.request({ method: "POST", access: true, path: REMNAWAVE_ROUTES.revokeSubscription(id),
      schema: userResponseSchema, body: { shortUuid, revokeOnlyPasswords: false } });
  }

  async deleteDevicesForStaging(id: number, hwid?: string): Promise<void> {
    await this.request({ method: "POST", access: true,
      path: hwid === undefined ? REMNAWAVE_ROUTES.deleteAllDevices : REMNAWAVE_ROUTES.deleteDevice,
      schema: hwidDevicesResponseSchema, body: hwid === undefined ? { userId: id } : { userId: id, hwid } });
  }

  async getUserDevices(id: number) {
    const { response } = await this.request({ method: "GET", path: REMNAWAVE_ROUTES.userDevices(id),
      schema: hwidDevicesResponseSchema });
    if (response.devices.some(device => device.userId !== id) || response.total < response.devices.length) {
      throw new RemnawaveError("invalid_response", null, "Unexpected HWID device ownership or count");
    }
    return response;
  }

  async setEnabled(id: number, enabled: boolean): Promise<void> {
    await this.request({
      method: "POST", path: enabled ? REMNAWAVE_ROUTES.enable(id) : REMNAWAVE_ROUTES.disable(id), schema: userResponseSchema,
    });
  }

  async createUser(input: CreateUserInput): Promise<RemnawaveUser> {
    const { response } = await this.request({
      method: "POST",
      path: REMNAWAVE_ROUTES.users,
      schema: userResponseSchema,
      body: toCreateBody(input),
    });
    return response;
  }

  async updateUser(input: UpdateUserInput): Promise<RemnawaveUser> {
    const { response } = await this.request({
      method: "PATCH",
      path: REMNAWAVE_ROUTES.users,
      schema: userResponseSchema,
      body: toUpdateBody(input),
    });
    return response;
  }

  async listInternalSquads(): Promise<{ uuid: string; name: string }[]> {
    const { response } = await this.request({
      method: "GET",
      path: REMNAWAVE_ROUTES.internalSquads,
      schema: internalSquadsResponseSchema,
    });
    return response.internalSquads;
  }

  // ───────────── транспорт ─────────────

  private headers(hasBody: boolean): Record<string, string> {
    const headers: Record<string, string> = {
      Accept: "application/json",
      Authorization: `Bearer ${this.config.token}`,
    };
    if (hasBody) headers["Content-Type"] = "application/json";
    if (this.config.apiKey) headers["X-Api-Key"] = this.config.apiKey;
    if (this.config.trustedProxyHeaders) {
      // Так панель принимает запросы мимо своего reverse proxy (см. официальный пример SDK)
      headers["x-forwarded-for"] = "127.0.0.1";
      headers["x-forwarded-proto"] = "https";
    }
    return headers;
  }

  private async request<T>(opts: RequestOptions<T>): Promise<T> {
    // Повторяем только чтение. Запись не повторяем здесь: за идемпотентность отвечает
    // вызывающий код (задача выдачи подписки), иначе можно применить действие дважды.
    const retries = opts.method === "GET" ? (this.config.readRetries ?? 2) : 0;
    let lastError: RemnawaveError | undefined;

    for (let attempt = 0; attempt <= retries; attempt++) {
      try {
        return await this.requestOnce(opts);
      } catch (err) {
        if (!(err instanceof RemnawaveError) || !err.retryable || err.status === 429) throw err;
        lastError = err;
        if (attempt < retries) await sleep((this.config.retryDelayMs ?? 300) * 2 ** attempt);
      }
    }
    throw lastError!;
  }

  private async requestOnce<T>({ method, path, body, schema, access, contactPage }: RequestOptions<T>): Promise<T> {
    // All transports converge here, including single-attempt probes and every stream page.
    // Never wait for a new proof inside a leased write or a guarded identity lookup.
    const stream = path.startsWith(REMNAWAVE_ROUTES.usersStream + "?");
    if (!this.routeCurrent() && method === "GET" && !stream && !contactPage) await this.proveRoute();
    try { await this.cooldown.check(); }
    catch (error) {
      this.readiness?.observe();
      throw error;
    }
    if (!this.routeCurrent()) throw new RemnawaveError("unavailable", null, "PANEL_IDENTITY_UNVERIFIED");
    if (method !== "GET") this.assertWriteReady(access);
    if ((stream || contactPage) && (!this.lastVersion || !supportsPanel(this.lastVersion, "identityStream") ||
        (this.readiness && !this.readiness.current("identityStream"))))
      throw new RemnawaveError("unavailable", null, "PANEL_LOOKUP_INCOMPLETE");
    const filtered = path.startsWith(REMNAWAVE_ROUTES.users + "?") && path.includes("filters=");
    const safePath = stream ? REMNAWAVE_ROUTES.usersStream : filtered ? REMNAWAVE_ROUTES.users : path;
    const strict = stream || filtered || this.config.strictErrors === true;
    const hasBody = body !== undefined;
    const started = performance.now();
    let res: Response;
    try {
      res = await this.fetchImpl(new URL(path, this.baseUrl), {
        method,
        headers: this.headers(hasBody),
        body: hasBody ? JSON.stringify(body) : undefined,
        redirect: "error",
        signal: AbortSignal.timeout(this.config.timeoutMs ?? TIMEOUT_MS),
      });
    } catch (err) {
      panelHttp.record(started, "transport");
      const reason = err instanceof Error ? err.name : "error";
      throw new RemnawaveError("unavailable", null, `Remnawave ${method} ${safePath}: ${reason}`);
    }

    panelHttp.record(started, res.ok ? "ok" : res.status === 429 ? "limited"
      : res.status === 401 || res.status === 403 ? "auth" : res.status >= 500 ? "server" : "rejected");
    if (res.status === 429) {
      this.readiness?.observe();
      void res.body?.cancel().catch(() => {});
      return this.cooldown.block(res.headers.get("retry-after"));
    }
    if (res.status === 401 || res.status === 403) {
      this.invalidateRoute();
      this.readiness?.observe();
    }
    if (!res.ok) throw await toHttpError(res, method, safePath, strict);
    const probe = path === REMNAWAVE_ROUTES.metadata || path === REMNAWAVE_ROUTES.internalSquads;
    if ((stream || contactPage || probe) && res.status !== 200) {
      await res.body?.cancel().catch(() => {});
      throw new RemnawaveError("invalid_response", res.status, "Unexpected panel read status");
    }

    try {
      return schema.parse(await (strict ? readBoundedJson(res) : res.json()));
    } catch {
      throw new RemnawaveError(
        "invalid_response",
        res.status,
        `Remnawave ${method} ${safePath}: ответ не совпал со схемой (проверьте версию панели)`,
      );
    }
  }
}

async function readBoundedJson(response: Response): Promise<unknown> {
  if (!response.body) throw new Error("Empty panel response");
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  const chunks: string[] = [];
  let size = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 256 * 1024) throw new Error("Panel response too large");
      chunks.push(decoder.decode(value, { stream: true }));
    }
    chunks.push(decoder.decode());
    return JSON.parse(chunks.join(""));
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

async function toHttpError(res: Response, method: string, path: string, strict: boolean): Promise<RemnawaveError> {
  let detail = "";
  let errorCode: string | undefined;
  try {
    const json = (await (strict ? readBoundedJson(res) : res.json())) as { message?: unknown; errorCode?: unknown };
    if (typeof json.errorCode === "string" && /^A[0-9]{3}$/.test(json.errorCode)) errorCode = json.errorCode;
    if (!strict) {
      const message = Array.isArray(json.message) ? json.message.join("; ") : json.message;
      if (typeof message === "string") detail = `: ${message.slice(0, 300)}`;
    }
  } catch {
    // A non-JSON 404 is not proof of absence for the revision adapter.
  }
  const text = strict ? `Remnawave returned ${res.status}` : `Remnawave ${method} ${path} вернул ${res.status}${detail}`;
  const kind = res.status === 401 || res.status === 403 ? "unauthorized" : res.status === 404 ? "not_found"
    : res.status === 408 || res.status === 429 || res.status >= 500 ? "unavailable" : "rejected";
  return new RemnawaveError(kind, res.status, text, errorCode);
}

// ───────────── тела запросов ─────────────

export function toCreateBody(input: CreateUserInput) {
  return {
    username: input.username,
    ...(input.email && { email: input.email }),
    ...(input.telegramId && { telegramId: input.telegramId }),
    ...(input.description && { description: input.description }),
    status: input.status ?? "ACTIVE",
    expireAt: input.expireAt.toISOString(),
    trafficLimitBytes: input.trafficLimitBytes ?? 0,
    trafficLimitStrategy: "NO_RESET" as const,
    hwidDeviceLimit: input.hwidDeviceLimit,
    activeInternalSquads: input.activeInternalSquads,
  };
}

export function toUpdateBody(input: UpdateUserInput) {
  return {
    id: input.id,
    ...(input.email && { email: input.email }),
    ...(input.telegramId && { telegramId: input.telegramId }),
    ...(input.expireAt && { expireAt: input.expireAt.toISOString() }),
    ...(input.status && { status: input.status satisfies RemnawaveUserStatus }),
    ...(input.activeInternalSquads && { activeInternalSquads: input.activeInternalSquads }),
    ...(input.hwidDeviceLimit !== undefined && { hwidDeviceLimit: input.hwidDeviceLimit }),
  };
}
