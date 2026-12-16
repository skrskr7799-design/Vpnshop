import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { deckNavigation, type DeckGroup } from "./mobile-command-deck-core";
import { MobileCommandDeck } from "./mobile-command-deck";
import { DashboardIcon } from "./atelier";

const groups:DeckGroup[]=[
  {title:"Магазин",links:[{path:"/",label:"Обзор",icon:"grid"},{path:"/users",label:"Пользователи",quickLabel:"Клиенты",icon:"users"},{path:"/orders",label:"Заказы",icon:"receipt"}]},
  {title:"Система",links:[{path:"/operations",label:"Сервисы",icon:"pulse"},{path:"/operations/inventory",label:"Сверка",icon:"grid"}]},
  {title:"Недоступное",links:[]},
];
const quick=["/","/users","/operations"];
const markup=(open:boolean,pathname="/users/fixture")=>renderToStaticMarkup(<MobileCommandDeck label="Админка" context="MZT / ADMIN" groups={groups} quickPaths={quick} pathname={pathname} open={open} onOpenChange={()=>{}} onNavigate={()=>{}} profile={<span>Профиль</span>}/>);
describe("MobileCommandDeck V1",()=>{
  it("derives only authorized quick links; skips empty groups and duplicate paths",()=>{
    const nav=deckNavigation(groups,["/missing","/users","/users"],"/users/fixture");
    expect(nav.quick.map(x=>x.path)).toEqual(["/users"]);
    expect(nav.groups.map(x=>x.title)).toEqual(["Магазин","Система"]);
  });
  it("matches exact home and segment-boundary nested routes, longest first",()=>{
    expect(deckNavigation(groups,quick,"/").active?.path).toBe("/");
    expect(deckNavigation(groups,quick,"/users/fixture?x=1#security").active?.path).toBe("/users");
    expect(deckNavigation(groups,quick,"/operations/inventory/fixture").active?.path).toBe("/operations/inventory");
    expect(deckNavigation(groups,quick,"/users-other").active).toBeUndefined();
  });
  it("does not mark account home active on an unrelated nested path",()=>{
    const account:DeckGroup[]=[{title:"Кабинет",links:[{path:"/account",label:"Главная",icon:"grid"},{path:"/account/support",label:"Поддержка",icon:"support"}]}];
    expect(deckNavigation(account,["/account"],"/account/notices").active).toBeUndefined();
    expect(deckNavigation(account,["/account"],"/account/support/id").overflowActive).toBe(true);
  });
  it("keeps a single persistent frame and an inert collapsed body",()=>{
    const html=markup(false);
    expect(html.match(/class="mz-command-deck"/g)).toHaveLength(1);
    expect(html).toMatch(/class="mz-deck-clip" inert="" aria-hidden="true"/);
    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain("Ещё");
    expect(html).not.toContain('role="dialog"');
  });
  it("keeps the same active route in tiles and quick links even when open",()=>{
    const html=markup(true);
    expect(html.match(/aria-current="page"/g)).toHaveLength(2);
    expect(html).toContain('role="dialog" aria-modal="true"');
    expect(html).toContain('aria-expanded="true"');
    expect(html).toContain("Закрыть");
    expect(html).not.toContain('inert=""');
  });
  it("renders the same named Atelier route component in tile and quick slots with existing sizes",()=>{
    const named:DeckGroup[]=[{title:"Кабинет",links:[{path:"/account",label:"Обзор",quickLabel:"Главная",icon:DashboardIcon}]}];
    const html=renderToStaticMarkup(<MobileCommandDeck label="Кабинет" context="MZT / ACCOUNT" groups={named} quickPaths={["/account"]} pathname="/account" open onOpenChange={()=>{}} onNavigate={()=>{}}/>);
    expect(html).toContain(renderToStaticMarkup(<DashboardIcon size={19}/>));
    expect(html).toContain(renderToStaticMarkup(<DashboardIcon size={22}/>));
    expect(html).toContain('class="mz-deck-morph" aria-hidden="true" focusable="false" width="22" height="22" viewBox="0 0 24 24"');
    expect(html).toContain('d="M6 6 18 18"');
    expect(html).toContain('d="M18 6 6 18"');
    expect(html.match(/aria-current="page"/g)).toHaveLength(2);
  });
  it("keeps identical decorative morph geometry across closed and open states",()=>{
    const glyph=(html:string)=>html.match(/<svg class="mz-deck-morph"[^>]*>[\s\S]*?<\/svg>/)?.[0];
    const closed=glyph(markup(false)),open=glyph(markup(true));
    expect(closed).toBeDefined();
    expect(open).toBe(closed);
    expect(closed).toContain('stroke-width="1.5"');
    expect(closed).toContain('stroke-linecap="round"');
    expect(closed).toContain('d="M12 12H12.01"');
    expect(closed?.match(/pathLength="100"/g)).toHaveLength(2);
    expect(closed).not.toContain("mz-deck-dots");
  });
  it("features exactly the active quick link when closed and More when open, keeping accessible names",()=>{
    const closed=markup(false);
    expect(closed.match(/data-featured="true"/g)).toHaveLength(1);
    expect(closed).toMatch(/href="\/users" class="mz-deck-quick" aria-current="page" data-featured="true" aria-label="Клиенты"/);
    expect(closed).toContain('class="mz-deck-label" aria-hidden="true">Клиенты</span>');
    const expanded=markup(true);
    expect(expanded.match(/data-featured="true"/g)).toHaveLength(1);
    expect(expanded).toMatch(/class="mz-deck-quick mz-deck-more"[^>]+data-featured="true" aria-label="Закрыть"/);
    expect(expanded).toMatch(/href="\/users" class="mz-deck-quick" aria-current="page" aria-label="Клиенты"/);
    expect(markup(false,"/unknown")).not.toContain('data-featured="true"');
    const overflow=markup(false,"/orders/123");
    expect(overflow.match(/data-featured="true"/g)).toHaveLength(1);
    expect(overflow).toMatch(/data-current="true" data-featured="true" aria-label="Ещё" aria-description="Заказы"/);
  });
  it("marks overflow active without falsely marking a quick destination",()=>{
    const html=markup(false,"/orders/123");
    expect(html.match(/aria-current="page"/g)).toHaveLength(1);
    expect(html).toContain('data-current="true"');
  });
});
