import { useEffect } from "react";

const fieldSelector = 'input[aria-invalid="true"], select[aria-invalid="true"], textarea[aria-invalid="true"]';
const errorSelector = fieldSelector + ', [role="alert"]';
const shakeClass = "mz-form-shake";

/**
 * One feedback boundary for each application. React and native field validation
 * share the same restrained motion. Announcement roles alone never animate.
 * Does not intercept submissions, change errors, move focus or validate fields.
 */
export function FormFeedback() {
  useEffect(() => {
    const root = document.getElementById("root");
    if (!root) return;
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const pending = new Set<HTMLElement>();
    const animated = new Set<HTMLElement>();
    let frame = 0;

    function stop() {
      cancelAnimationFrame(frame);
      frame = 0;
      pending.clear();
      for (const element of animated) element.classList.remove(shakeClass);
      animated.clear();
    }

    function flush() {
      frame = 0;
      if (motion.matches || document.documentElement.hasAttribute("data-mzt-reduce-motion")) {
        stop();
        return;
      }
      // Batch layout reads and class writes. Ignore messages in closed disclosures/dialogs.
      const targets = [...pending].filter(element => element.isConnected &&
        element.getClientRects().length > 0 && getComputedStyle(element).visibility === "visible");
      pending.clear();
      for (const element of targets) element.classList.remove(shakeClass);
      if (targets.length) void root!.offsetWidth;
      for (const element of targets) {
        animated.add(element);
        element.classList.add(shakeClass);
      }
    }

    function queue(element: Element | null) {
      if (!(element instanceof HTMLElement) || !element.matches("input,select,textarea") || !root!.contains(element)) return;
      pending.add(element);
      if (!frame) frame = requestAnimationFrame(flush);
    }

    // A field can stay aria-invalid while its error text changes. Reuse the
    // existing animation, but only for a control explicitly linked to the alert.
    function queueFieldForAlert(alert: Element | null) {
      if (!alert?.id || !alert.matches('[role="alert"]')) return;
      const field = alert.closest(".mz-field");
      field?.querySelectorAll<HTMLElement>(fieldSelector).forEach(control => {
        if (control.getAttribute("aria-describedby")?.split(/\s+/).includes(alert.id)) queue(control);
      });
    }

    function collect(node: Node) {
      if (!(node instanceof Element)) return;
      if (node.matches(errorSelector)) { queue(node); queueFieldForAlert(node); }
      node.querySelectorAll(errorSelector).forEach(element => { queue(element); queueFieldForAlert(element); });
    }

    const observer = new MutationObserver(records => {
      for (const record of records) {
        if (record.type === "attributes") {
          if (record.target instanceof Element && record.target.matches(errorSelector)) { queue(record.target); queueFieldForAlert(record.target); }
        } else {
          const parent = record.target instanceof Element ? record.target : record.target.parentElement;
          const alert = parent?.closest('[role="alert"]') ?? null;
          queueFieldForAlert(alert);
          record.addedNodes.forEach(collect);
          // React may remove an error node before animationend fires.
          record.removedNodes.forEach(node => {
            if (node instanceof Element) {
              if (node instanceof HTMLElement) animated.delete(node);
              node.querySelectorAll<HTMLElement>("." + shakeClass).forEach(element => animated.delete(element));
            }
          });
        }
      }
    });
    observer.observe(root, { subtree: true, childList: true, characterData: true, attributes: true,
      attributeFilter: ["aria-invalid", "role"] });
    root.querySelectorAll(errorSelector).forEach(element => { queue(element); queueFieldForAlert(element); });

    function invalid(event: Event) {
      // Native validation: leave the browser's validation message and focus intact.
      if (event.target instanceof HTMLElement) queue(event.target);
    }
    function submit(event: Event) {
      // Repeated client validation may leave identical React error markup in place.
      if (event.target instanceof HTMLFormElement) {
        event.target.querySelectorAll(fieldSelector).forEach(queue);
      }
    }
    function finish(event: AnimationEvent) {
      if (event.animationName !== shakeClass || !(event.target instanceof HTMLElement)) return;
      event.target.classList.remove(shakeClass);
      animated.delete(event.target);
    }
    root.addEventListener("invalid", invalid, true);
    root.addEventListener("submit", submit, true);
    root.addEventListener("animationend", finish);
    motion.addEventListener("change", stop);
    const preferenceObserver = new MutationObserver(stop);
    preferenceObserver.observe(document.documentElement, { attributes: true, attributeFilter: ["data-mzt-reduce-motion"] });
    return () => {
      observer.disconnect();
      preferenceObserver.disconnect();
      root.removeEventListener("invalid", invalid, true);
      root.removeEventListener("submit", submit, true);
      root.removeEventListener("animationend", finish);
      motion.removeEventListener("change", stop);
      stop();
    };
  }, []);
  return null;
}
