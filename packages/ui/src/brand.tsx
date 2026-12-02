const master = new URL("./assets/mzt-master.svg?no-inline", import.meta.url).href;
const wordmark = new URL("./assets/mzt-wordmark-dark.svg?no-inline", import.meta.url).href;
const assembly = new URL("./assets/mzt-assembly.svg?no-inline", import.meta.url).href;
const entryMs = 1950;

export function BrandMark({ variant = "master" }: { variant?: "master" | "wordmark" } = {}) {
  const wide = variant === "wordmark";
  return <img className={wide ? "mz-brand-mark mz-brand-mark--wordmark" : "mz-brand-mark"}
    src={wide ? wordmark : master} width={wide ? 747 : 940} height={wide ? 250 : 940} alt="MZT" />;
}

export function BrandOpening() {
  return <div className="mz-brand-opening" role="status" aria-label="Открываем кабинет">
    <img src={assembly} width={940} height={940} alt="" />
  </div>;
}

export async function playEntry(show: () => void, signal?: AbortSignal) {
  const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
  if (motion.matches || document.documentElement.hasAttribute("data-mzt-reduce-motion") || document.hidden || signal?.aborted) return;

  show();
  await new Promise<void>(resolve => {
    const timer = window.setTimeout(finish, entryMs);

    function finish() {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", finish);
      motion.removeEventListener("change", finish);
      signal?.removeEventListener("abort", finish);
      resolve();
    }

    document.addEventListener("visibilitychange", finish);
    motion.addEventListener("change", finish);
    signal?.addEventListener("abort", finish);
  });
}
