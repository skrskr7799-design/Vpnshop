import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { QuietLoad, LivingRefresh } from "./loading-presentation";
import { QuietLoad as TraceQuietLoad, LivingRefresh as TraceLivingRefresh } from "./loading";
import { LocalQuietLoad, LocalLivingRefresh } from "./local-motion";

describe("FA-02A shared loading presentation", () => {
  it("defaults to the original trace without a wrapper or changed announcement", () => {
    expect(renderToStaticMarkup(<QuietLoad />)).toBe(renderToStaticMarkup(<TraceQuietLoad />));
    expect(renderToStaticMarkup(<QuietLoad motion="trace" label="Проверяем…" />)).toBe(renderToStaticMarkup(<TraceQuietLoad label="Проверяем…" />));
    expect(renderToStaticMarkup(<QuietLoad motion="dots" label="Проверяем…" />)).toBe(renderToStaticMarkup(<LocalQuietLoad label="Проверяем…" />));
  });
  it.each([false, true])("preserves exact refresh markup with active=%s", active => {
    expect(renderToStaticMarkup(<LivingRefresh active={active} />)).toBe(renderToStaticMarkup(<TraceLivingRefresh active={active} />));
    expect(renderToStaticMarkup(<LivingRefresh motion="dots" active={active} label="Обновляем…" />)).toBe(renderToStaticMarkup(<LocalLivingRefresh active={active} label="Обновляем…" />));
  });
});
