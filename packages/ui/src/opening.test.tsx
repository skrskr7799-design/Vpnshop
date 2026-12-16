import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { OpeningMorph } from "./opening";
it("renders a decorative opening silhouette without invented progress or status", () => {
  const html = renderToStaticMarkup(<OpeningMorph />);
  expect(html).toContain('class="mz-opening-morph" aria-hidden="true"');
  expect(html).toContain('class="mz-opening-morph-shape"');
  expect(html).not.toMatch(/role=|aria-valuenow|<button|<svg/);
});
