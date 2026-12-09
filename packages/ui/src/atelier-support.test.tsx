import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { SupportHeader, Disclosure } from "./index";
import { RecordCard } from "./records";
import { EmptyState } from "./empty-state";
import { TicketIcon, BellIcon, FileTextIcon, HistoryIcon, ClipboardIcon, UserCogIcon, CalendarIcon, ClockIcon, TagIcon, ActivityIcon, ServerIcon, QueueIcon, SearchIcon } from "./atelier";
describe("Atelier Support & Operations contextual slots",()=>{
  it("retains full reference, subject, category, status and heading focus",()=>{
    const html=renderToStaticMarkup(<SupportHeader reference="AbCd0123-full" category="Оплата" subject="Вопрос" updated="Сегодня" status={<span>Открыто</span>}/>);
    expect(html).toContain(renderToStaticMarkup(<TicketIcon size={22}/>));
    expect(html).toContain('title="AbCd0123-full"');
    expect(html).toContain("Обращение #AbCd0123");
    expect(html).toContain('tabindex="-1"');
    for(const value of ["Оплата","Вопрос","Сегодня","Открыто"])expect(html).toContain(value);
  });
  it.each([TicketIcon,BellIcon])("renders record and compact empty glyph without changing regular art",(Glyph)=>{
    expect(renderToStaticMarkup(<RecordCard reference="№ 1" title="Запись" icon={Glyph}/>)).toContain(renderToStaticMarkup(<Glyph size={22}/>));
    expect(renderToStaticMarkup(<EmptyState kind="quiet" density="compact" title="Нет записей" icon={Glyph}/>)).toContain(renderToStaticMarkup(<Glyph size={22}/>));
    expect(renderToStaticMarkup(<EmptyState kind="quiet" title="Нет записей" icon={Glyph}/>)).toContain("mz-empty-art");
  });
  it.each([FileTextIcon,HistoryIcon,ClipboardIcon,UserCogIcon,CalendarIcon,ClockIcon,TagIcon,ActivityIcon,ServerIcon,QueueIcon,SearchIcon])("renders explicit contextual glyph in native disclosure",(Glyph)=>{
    const html=renderToStaticMarkup(<Disclosure label="Сведения" icon={Glyph}>Данные</Disclosure>);
    expect(html).toContain(renderToStaticMarkup(<Glyph size={18}/>));
    expect(html).toContain("<details");
    expect(html).toContain("<summary");
  });
});
