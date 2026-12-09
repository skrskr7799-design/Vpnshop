import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { DashboardIcon, FingerprintIcon, type IconProps } from "./atelier";

describe("Vendored Atelier SDK", () => {
  it("renders named icons with the shared React runtime and currentColor", () => {
    const props: IconProps = { size: 20, weight: "regular", className: "mzt-atelier-test" };
    const html = renderToStaticMarkup(<DashboardIcon {...props} />);
    expect(html).toContain("<svg");
    expect(html).toContain('width="20"');
    expect(html).toContain('height="20"');
    expect(html).toContain('stroke="currentColor"');
    expect(html).toContain('class="mzt-atelier-test"');
    expect(html).toContain('aria-hidden="true"');
  });

  it("supports the approved fingerprint symbol with an accessible name", () => {
    const html = renderToStaticMarkup(<FingerprintIcon size={20} title="Ключ доступа" />);
    expect(html).toContain('role="img"');
    expect(html).toContain('aria-label="Ключ доступа"');
    expect(html).toContain("<title>Ключ доступа</title>");
    expect(html).not.toContain('aria-hidden="true"');
  });
});
