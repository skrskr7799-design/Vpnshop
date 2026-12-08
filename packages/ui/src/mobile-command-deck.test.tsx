import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { deckNavigation, type DeckGroup } from "./mobile-command-deck-core";
import { MobileCommandDeck } from "./mobile-command-deck";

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
  it("marks overflow active without falsely marking a quick destination",()=>{
    const html=markup(false,"/orders/123");
    expect(html.match(/aria-current="page"/g)).toHaveLength(1);
    expect(html).toContain('data-current="true"');
  });
});
