import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { PasskeyLoginButton } from "./index";
import { FingerprintIcon } from "./atelier";
describe("Shared compact Passkey sign-in",()=>{
  it("has one accessible icon-only secondary button and no visible caption",()=>{
    const html=renderToStaticMarkup(<PasskeyLoginButton onClick={vi.fn()}/>);
    expect(html).toContain('type="button"');
    expect(html).toContain('class="mz-button mz-button--secondary mz-passkey-login"');
    expect(html).toContain('aria-label="Войти с ключом доступа"');
    expect(html).toContain('title="Войти с ключом доступа"');
    expect(html).toContain(renderToStaticMarkup(<FingerprintIcon size={26}/>));
    expect(html).not.toContain('>Войти с ключом доступа<');
    expect(html).not.toContain('disabled=""');
  });
  it("marks remembered context without changing the action name or adding visible text",()=>{
    const html=renderToStaticMarkup(<PasskeyLoginButton recent onClick={vi.fn()}/>);
    expect(html).toContain('data-last-method="true"');
    expect(html).toContain('aria-description="Последний вход"');
    expect(html).toContain('title="Войти с ключом доступа · Последний вход"');
    expect(html).toContain('aria-label="Войти с ключом доступа"');
    expect(html).not.toContain('aria-pressed');
    expect(html).not.toContain('>Последний вход<');
  });
  it("keeps a disabled unsupported action inaccessible to activation",()=>{
    const html=renderToStaticMarkup(<PasskeyLoginButton disabled onClick={vi.fn()}/>);
    expect(html).toContain('disabled=""');
    expect(html).toContain(renderToStaticMarkup(<FingerprintIcon size={26}/>));
    expect(html).not.toContain('aria-busy="true"');
  });
  it("shows one spinner instead of adding width, retains label and disables while pending",()=>{
    const html=renderToStaticMarkup(<PasskeyLoginButton loading onClick={vi.fn()}/>);
    expect(html).toContain('disabled=""');
    expect(html).toContain('aria-busy="true"');
    expect(html).toContain('aria-label="Войти с ключом доступа"');
    expect(html.match(/mz-spinner/g)).toHaveLength(1);
    expect(html).not.toContain('<svg');
  });
});
