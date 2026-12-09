import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { ActionPortal, CommandDock, CopyField, Disclosure, IconButton, InfoTip, LivingInput, MessageComposer, Pagination, PasswordInput } from "./index";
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
