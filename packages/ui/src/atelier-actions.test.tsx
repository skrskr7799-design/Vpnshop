import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import type { ComponentProps } from "react";
import { ActionPortal, BottomSheet, Button, CommandDock, CopyField, Disclosure, FilterSwitch, IconButton, InfoTip, LivingActionButton, LivingInput, MessageComposer, Pagination, PasswordInput, Select } from "./index";
import { RecordReference } from "./records";
import { XIcon, ArrowLeftIcon, ArrowRightIcon, ChevronDownIcon, MoreHorizontalIcon, CopyIcon, CheckIcon, AlertTriangleIcon, ArrowUpIcon, InfoIcon, EyeIcon, FilterIcon } from "./atelier";

const noop = () => {};
const items = [{id:"one",label:"Первое",icon:<CopyIcon size={20}/>,content:<p>Данные</p>},{id:"two",label:"Второе",icon:<FilterIcon size={20}/>,content:<p>Фильтры</p>}];
describe("Atelier system action slots",()=>{
  it("preserves labeled decorative icon button",()=>{
    const html=renderToStaticMarkup(<IconButton icon={XIcon} label="Закрыть" disabled/>);
    expect(html).toContain(renderToStaticMarkup(<XIcon size={20}/>));
    expect(html).toContain('aria-label="Закрыть"');
    expect(html).toContain('disabled=""');
  });
  it("keeps native disclosure and contextual more/chevron slots",()=>{
    const html=renderToStaticMarkup(<Disclosure label="Данные" open>Сведения</Disclosure>);
    expect(html).toContain(renderToStaticMarkup(<ChevronDownIcon size={16}/>));
    expect(html).toContain("<details");
    expect(html).toContain("<summary");
    const menu=renderToStaticMarkup(<Disclosure label="Действия" variant="menu" icon="more">Сведения</Disclosure>);
    expect(menu).toContain(renderToStaticMarkup(<MoreHorizontalIcon size={18}/>));
    expect(menu).toContain('aria-label="Действия"');
  });
  it("keeps value selection native and optional; action disclosure remains a separate surface",()=>{
    const choice=renderToStaticMarkup(<Select menu name="kind" defaultValue="ORDER"><option value="ORDER">Заказ</option><option value="EMAIL">Почта</option></Select>);
    expect(choice).toContain('<select');
    expect(choice).toContain('name="kind"');
    expect(choice).toContain('class="mz-control mz-select--menu"');
    expect(choice).toMatch(/<option[^>]+value="ORDER"[^>]*selected=""/);
    expect(renderToStaticMarkup(<Select name="ordinary"/>)).not.toContain("mz-select--menu");
    const actions=renderToStaticMarkup(<Disclosure label="Действия" variant="menu" open><Button variant="secondary">Обновить</Button></Disclosure>);
    expect(actions).toContain('<details');
    expect(actions).toContain('<summary');
    expect(actions).not.toContain('role="menu"');
    expect(actions).toContain('type="button"');
  });
  it("reuses Dialog for the ordinary responsive sheet with a busy close guard",()=>{
    const html=renderToStaticMarkup(<BottomSheet open title="Проверьте условия" busy onClose={noop}><p>Условия</p></BottomSheet>);
    expect(html).toContain('<dialog');
    expect(html).toContain('data-mzt-geometry="rounded"');
    expect(html).toContain('class="mz-dialog mz-bottom-sheet"');
    expect(html).toContain('aria-busy="true"');
    expect(html).toMatch(/<button[^>]+aria-label="Закрыть"[^>]+disabled=""/);
  });
  it("keeps filter selection separate from route tabs and form fields",()=>{
    const html=renderToStaticMarkup(<FilterSwitch label="Период" items={[{value:"a",label:"Все"},{value:"b",label:"Активные"}]} value="b" onChange={noop}/>);
    expect(html).toContain('data-layout="selection"');
    expect(html.match(/aria-pressed="true"/g)).toHaveLength(1);
    expect(html).not.toContain('role="tab"');
  });
  it("morphs only opted-in secondary actions and never invents completion",()=>{
    const render=(props:Partial<ComponentProps<typeof LivingActionButton>>={})=>renderToStaticMarkup(<LivingActionButton label="Сохранить" variant="secondary" morph {...props}/>);
    expect(render()).toContain('data-execution-phase="ready"');
    expect(render()).toContain('class="mz-living-action-surface" aria-hidden="true"');
    const busy=render({working:true,completion:{phase:"verified"}});
    expect(busy).toContain('data-execution-phase="working"');
    expect(busy).toContain('aria-busy="true"');
    expect(busy).toContain('disabled=""');
    const done=render({completion:{phase:"verified"},verifiedLabel:"Сохранено"});
    expect(done).toContain('data-execution-phase="verified"');
    expect(done).toContain('aria-label="Сохранено"');
    expect(done).toContain('disabled=""');
    expect(done).toContain(renderToStaticMarkup(<CheckIcon size={20}/>));
    for(const completion of [{phase:"acknowledged"},{phase:"external-waiting"},{phase:"unknown"},{phase:"rejected"},{phase:"conflict"},{phase:"verified",refresh:"failed"}] as const) {
      const html=render({completion});
      expect(html).toContain('data-execution-phase="ready"');
      expect(html).not.toContain('data-execution-phase="verified"');
    }
    for(const variant of ["primary","attention","danger","quiet"] as const) {
      expect(render({variant,completion:{phase:"verified"}})).not.toContain("mz-living-action-surface");
    }
    expect(render({morph:false})).not.toContain("mz-living-action-surface");
  });
  it("retains pagination captions and direction",()=>{
    const html=renderToStaticMarkup(<Pagination onFirst={noop} onNext={noop}/>);
    expect(html).toContain(renderToStaticMarkup(<ArrowLeftIcon size={16}/>));
    expect(html).toContain(renderToStaticMarkup(<ArrowRightIcon size={16}/>));
    expect(html).toContain("К началу");
    expect(html).toContain("Следующая страница");
  });
  it("uses approved copy glyph without changing record values",()=>{
    expect(renderToStaticMarkup(<CopyField label="Ссылка" value="fixture"/>)).toContain(renderToStaticMarkup(<CopyIcon size={16}/>));
    const html=renderToStaticMarkup(<RecordReference value="fixture-123456789" copy compact/>);
    expect(html).toContain(renderToStaticMarkup(<CopyIcon size={20}/>));
    expect(html).toContain("fixture-123456789");
  });
  it("retains input evidence and password masking",()=>{
    expect(renderToStaticMarkup(<LivingInput feedbackState="confirmed"/>)).toContain(renderToStaticMarkup(<CheckIcon size={18}/>));
    const invalid=renderToStaticMarkup(<LivingInput aria-invalid feedbackState="confirmed"/>);
    expect(invalid).toContain(renderToStaticMarkup(<AlertTriangleIcon size={18}/>));
    expect(invalid).toContain('aria-invalid="true"');
    const password=renderToStaticMarkup(<PasswordInput name="password"/>);
    expect(password).toContain(renderToStaticMarkup(<EyeIcon size={18}/>));
    expect(password).toContain('type="password"');
    expect(password).toContain('aria-label="Показать пароль"');
  });
  it("retains accessible info and composer submit",()=>{
    expect(renderToStaticMarkup(<InfoTip label="Подсказка" text="Сведения"/>)).toContain(renderToStaticMarkup(<InfoIcon size={20}/>));
    const html=renderToStaticMarkup(<MessageComposer name="reply" value="Текст" onChange={noop} label="Ответ" hint="Клиент увидит ответ" sendLabel="Отправить"/>);
    expect(html).toContain(renderToStaticMarkup(<ArrowUpIcon size={21}/>));
    expect(html).toContain('type="submit"');
    expect(html).toContain("Отправить");
  });
  it("retains dock and portal labels and uses approved action glyphs",()=>{
    const html=renderToStaticMarkup(<CommandDock label="Действия" items={items} openId="one" appearance="portal"/>);
    expect(html).toContain(renderToStaticMarkup(<ChevronDownIcon size={16}/>));
    expect(html).toContain(renderToStaticMarkup(<XIcon size={18}/>));
    expect(html).toContain('aria-label="Свернуть"');
    expect(renderToStaticMarkup(<ActionPortal label="Другие действия" items={items}/>)).toContain(renderToStaticMarkup(<MoreHorizontalIcon size={18}/>));
  });
});
