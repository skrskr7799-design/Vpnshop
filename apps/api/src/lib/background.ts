import type { Client } from "pg";
import { readSecret } from "../config/secrets";

type Channel = "mzt_billing_wake" | "mzt_worker_wake" | "mzt_mail_wake";

// One consumer per process. Clear the latch BEFORE scanning, never on entering wait.
export class BackgroundWake {
  private client?: Client;
  private retry?: NodeJS.Timeout;
  private backoff = 250;
  private pending = false;
  private release?: () => void;
  private stopped = false;
  private subscribed = false;

  constructor(private readonly channel: Channel, private readonly degraded: () => void,
    private readonly coalesce?: (hint: string) => boolean) {}

  get listening() { return this.subscribed; }

  async connect() {
    if (this.stopped) return;
    let client: Client | undefined;
    const lost = () => {
      if (this.stopped || this.client !== client || this.retry) return;
      this.subscribed = false;
      this.client = undefined;
      void client?.end().catch(() => {});
      this.degraded();
      this.retry = setTimeout(() => {
        this.retry = undefined;
        void this.connect();
      }, this.backoff);
      this.backoff = Math.min(this.backoff * 2, 30_000);
    };
    try {
      const connectionString = readSecret("DATABASE_URL");
      if (!connectionString) throw new Error("Missing listener database");
      // Only an enabled consumer loads the listener driver.
      const { Client } = await import("pg");
      if (this.stopped) return;
      client = new Client({ connectionString, application_name: this.channel, connectionTimeoutMillis: 1000,
        query_timeout: 1000, keepAlive: true, keepAliveInitialDelayMillis: 10_000 });
      this.client = client;
      client.on("error", lost);
      client.on("end", lost);
      client.on("notification", event => {
        if (event.channel === this.channel && !this.coalesce?.(event.payload ?? "")) this.signal();
      });
      await client.connect();
      await client.query(this.channel === "mzt_billing_wake" ? "LISTEN mzt_billing_wake" : this.channel === "mzt_worker_wake" ? "LISTEN mzt_worker_wake" : "LISTEN mzt_mail_wake");
      if (this.client !== client || this.stopped) return;
      this.subscribed = true;
      this.backoff = 250;
      this.signal(); // catch up even if a fallback scan was in flight
    } catch { lost(); }
  }

  signal() {
    this.pending = true;
    this.release?.();
  }

  beginScan() { this.pending = false; }

  async wait(delay: number, minimum = 0) {
    // Even a continuous stream of hints cannot spin the consumer.
    const start = performance.now();
    if (!this.pending) await this.sleep(delay, true);
    const remaining = minimum - (performance.now() - start);
    if (remaining > 0) await this.sleep(remaining, false);
  }

  private async sleep(ms: number, interruptible: boolean) {
    if (this.stopped || ms <= 0 || (interruptible && this.pending)) return;
    await new Promise<void>(resolve => {
      const done = () => {
        clearTimeout(timer);
        this.release = undefined;
        resolve();
      };
      const timer = setTimeout(done, Math.ceil(ms));
      this.release = () => { if (interruptible || this.stopped) done(); };
    });
  }

  async close() {
    this.stopped = true;
    this.subscribed = false;
    clearTimeout(this.retry);
    this.release?.();
    await this.client?.end().catch(() => {});
  }
}
