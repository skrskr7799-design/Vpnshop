import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Identity, DeviceRecord, RecordReference, RecordCard, RecordList, RecordFacts, SessionRecord, sessionRecordIdentity, identityInitial, shortReference, deviceRecordIcon, type RecordDensity } from "./records";
import { IconButton } from "./index";
import { Icon } from "./icons";
import { SmartphoneIcon, LaptopIcon, MonitorIcon } from "./atelier";
import { Status } from "./status/Status";
import { moneyStatus } from "./status/registry/finance";

describe("MZT record presentation", () => {
  it("uses a single letter with an honest missing-name fallback", () => {
    expect(identityInitial("  Роман")).toBe("Р");
    expect(identityInitial("Skream")).toBe("S");
    expect(identityInitial(null)).toBe("—");
    expect(identityInitial("   ")).toBe("—");
    expect(identityInitial("ß")).toBe("S");
  });
  it("reserves cipher-duo for signature identity; compact stays undecorated", () => {
    const full = renderToStaticMarkup(<Identity name="Skream" appearance="signature" contact="contact" role="Клиент" status="Активен" />);
    expect(full).toContain('data-mzt-geometry="cipher-duo"');
    expect(full).toContain('class="mz-record-avatar" aria-hidden="true">S');
    expect(full).toContain("Активен");
    expect(renderToStaticMarkup(<Identity name={null} />)).toContain("Имя не указано");
    expect(renderToStaticMarkup(<Identity name="Skream" />)).not.toContain("cipher-duo");
  });
  it("preserves the literal reference and explicitly reveals the whole value", () => {
    const id = "aBcD0123-4567-89ab-cdef";
    expect(shortReference(id)).toBe("aBcD0123");
    const html = renderToStaticMarkup(<RecordReference value={id} compact copy />);
    expect(html).toContain('title="' + id + '"');
    expect(html).toContain("Полный ID");
    expect(html).toContain("Копировать полный идентификатор");
    expect(renderToStaticMarkup(<RecordReference value={null} copy />)).not.toContain("<button");
  });
  it("does not invent device state or actions and keeps approved geometry", () => {
    const plain = renderToStaticMarkup(<DeviceRecord name="Unknown" icon="monitor" registered="—" />);
    expect(plain).toContain('data-mzt-geometry="cipher-duo"');
    expect(plain).not.toContain("Зарегистрировано");
    expect(plain).not.toContain("<button");
    expect(plain).not.toContain("mz-device-record-action");
    expect(plain).not.toContain("data-has-action");
    const html = renderToStaticMarkup(<DeviceRecord name="Synthetic device" icon="phone" platform="Android" registered="07.12.2026" updated="08.12.2026" status="REGISTERED" action={<IconButton icon="unlink" label="Отвязать Synthetic device" aria-disabled={true} />} />);
    expect(html).toContain('data-has-action="true"');
    expect(html).toContain('aria-label="Отвязать Synthetic device"');
    expect(html).toContain('aria-disabled="true"');
    expect(html).toContain("Обновлено 08.12.2026");
    expect(html).toContain("Зарегистрировано");
    expect(html).toContain('data-tone="success"');
    const stale=renderToStaticMarkup(<DeviceRecord name="Unknown" icon="monitor" registered="—" status="STALE"/>);
    expect(stale).toContain('data-tone="attention"');
    expect(stale).toContain("Последние известные данные");
    expect(stale).not.toContain("Зарегистрировано");
  });
  it("uses an existing signature host without adding nested geometry or inventing a name", () => {
    const html=renderToStaticMarkup(<Identity name={null} label="Имя" missingName="Не выбрано" appearance="signature" embedded action={<span>Lock</span>}/>);
    expect(html).toContain('data-embedded="true"');
    expect(html).not.toContain("cipher-duo");
    expect(html).toContain("Не выбрано");
    expect(html).toContain("Lock");
  });
  it("reuses full reference in labelled facts without duplicate label", () => {
    const id="aBcD0123-4567-89ab-cdef";
    const html=renderToStaticMarkup(<RecordReference value={id} copy showLabel={false}/>);
    expect(html).not.toContain("mz-record-reference-label");
    expect(html).toContain('>'+id+'</code>');
    expect(html).toContain('aria-label="Копировать идентификатор"');
  });
});

describe("MZT Record density and zones", () => {
  it("keeps the same four semantic zones and content at every density", () => {
    for(const density of ["compact","balanced","detailed"] as const satisfies readonly RecordDensity[]) {
      const html=renderToStaticMarkup(<RecordList><li><RecordCard density={density} reference="№ aBcD0123"
        status={<Status registry={moneyStatus} value="PARTIAL_REFUND" mode="compact"/>}
        title="Long product name" icon="receipt" meta="12 месяцев" value="1 249 990,00 ₽"
        action={<a href="/orders/aBcD0123-full">Подробнее</a>} details={<span>Full reference</span>}/></li></RecordList>);
      expect(html).toContain('data-density="'+density+'"');
      expect(html).toContain('data-mzt-geometry="rounded"');
      expect(html).toContain('data-mzt-geometry-size="'+(density==="compact"?"dense":"card")+'"');
      const slots=["mz-record-id","mz-record-status","mz-record-content","mz-record-value","mz-record-action","mz-record-details"];
      const indexes=slots.map(slot=>html.indexOf('class="'+slot+'"'));
      expect(indexes.every((n,i)=>n>=0 && (i===0 || n>indexes[i-1]!))).toBe(true);
      for(const content of ["№ aBcD0123","Частичный возврат","Long product name","12 месяцев","1 249 990,00 ₽","/orders/aBcD0123-full","Full reference"])expect(html).toContain(content);
    }
  });
  it("adds a native closed details region only when explicitly labelled",()=>{
    const html=renderToStaticMarkup(<RecordCard reference="№ 42" title="Заказ" status="Оплачен" value={0}
      action={<a href="/orders/42">Подробнее</a>} detailsLabel="Детали заказа" detailsIcon="receipt"
      details={<RecordFacts items={[{key:"id",label:"ID",value:"exact-id"}]}/>}/>);
    expect(html).toContain('mz-disclosure--row');
    expect(html).toContain('mz-record-expand');
    expect(html).toContain('aria-label="Детали заказа"');
    expect(html).not.toMatch(/<details[^>]* open=/);
    expect(html.match(/<details\b/g)).toHaveLength(1);
    expect(html.indexOf('href="/orders/42"')).toBeLessThan(html.indexOf("<details"));
    expect(html).toContain("exact-id");
    expect(renderToStaticMarkup(<RecordCard reference="№ 42" title="Заказ" detailsLabel="Детали"/>)).not.toContain("<details");
    expect(renderToStaticMarkup(<RecordCard reference="№ 42" title="Заказ" details={<span>Открытые факты</span>}/>)).not.toContain("<details");
  });
  it("does not invent missing status, price, link or details", () => {
    const html=renderToStaticMarkup(<RecordCard reference="—" title="Нет данных"/>);
    expect(html).not.toContain("mz-semantic-status");
    expect(html).not.toContain("mz-record-status");
    expect(html).not.toContain("data-has-status");
    expect(html).not.toContain("mz-record-footer");
    expect(html).not.toContain("mz-record-details");
    expect(html).not.toContain("<button");
    expect(html).not.toContain("<a ");
  });
});

describe("MZT Record Facts", () => {
  it("keeps ordered semantic pairs and exact zero, negative and missing values", () => {
    const html=renderToStaticMarkup(<RecordFacts divided items={[
      {key:"zero",label:"Ноль",value:0,numeric:true},
      {key:"negative",label:"Изменение",value:"−1 249 990,00 ₽",numeric:true},
      {key:"missing",label:"Дата",value:null},
      {key:"false",label:"Доступ",value:"Нет"},
    ]}/>);
    expect(html).toContain('data-divided="true"');
    expect(html).toContain('<dt><span>Ноль</span></dt><dd>0</dd>');
    expect(html).toContain('<dt><span>Дата</span></dt><dd>—</dd>');
    expect(html).toContain('<dt><span>Доступ</span></dt><dd>Нет</dd>');
    expect(html).toContain("−1 249 990,00 ₽");
    expect(html.match(/data-numeric="true"/g)).toHaveLength(2);
    expect(html.match(/class="mz-record-fact"/g)).toHaveLength(4);
  });
  it("retains full case-sensitive reference, semantic status and nested facts", () => {
    const id="aBcD0123-4567-89ab-cdef";
    const html=renderToStaticMarkup(<RecordFacts density="compact" className="facts" items={[
      {key:"id",label:"ID",value:<RecordReference value={id} showLabel={false} copy/>,wide:true},
      {key:"state",label:"Оплата",value:<Status registry={moneyStatus} value="PARTIAL_REFUND"/>},
      {key:"nested",label:"Данные",value:<RecordFacts items={[{key:"n",label:"Счётчик",value:0}]}/>,wide:true},
    ]}/>);
    expect(html).toContain('class="mz-record-facts facts"');
    expect(html).toContain('data-density="compact"');
    expect(html.match(/data-fact-wide="true"/g)).toHaveLength(2);
    expect(html).toContain(id);
    expect(html).toContain("Частичный возврат");
    expect(html).toContain('data-tone="waiting"');
    expect(html).toContain('<dt><span>Счётчик</span></dt><dd>0</dd>');
  });
});

describe("MZT Record optional body and footer", () => {
  it("renders full-width message before the actual action without an invented amount", () => {
    const html=renderToStaticMarkup(<RecordCard reference="Дата" title="Уведомление" body={<p>Первая строка{"\n"}Вторая строка</p>}
      action={<button type="button">Прочитано</button>}/>);
    expect(html).toContain('data-layout="action"');
    expect(html).not.toContain('class="mz-record-value"');
    expect(html).toContain("Первая строка\nВторая строка");
    expect(html.indexOf('class="mz-record-body"')).toBeLessThan(html.indexOf('class="mz-record-footer"'));
  });
  it("keeps zero in a value-only footer and omits absent actions", () => {
    const html=renderToStaticMarkup(<RecordCard reference="ID" title="Период" value={0}/>);
    expect(html).toContain('data-layout="value"');
    expect(html).toContain('class="mz-record-value">0</div>');
    expect(html).not.toContain('class="mz-record-action"');
    const read=renderToStaticMarkup(<RecordCard reference="Дата" title="Уведомление" body="Текст"/>);
    expect(read).not.toContain("mz-record-footer");
  });
});

describe("MZT shared administrative identity and device glyph", () => {
  it("retains a caller-owned accessible heading without duplicating its name or geometry", () => {
    const html=renderToStaticMarkup(<Identity appearance="signature" embedded name="Roman" heading={<header><h1 tabIndex={-1}>Roman</h1><p>Контакт</p></header>}/>);
    expect(html).toContain('<h1 tabindex="-1">Roman</h1>');
    expect(html.match(/Roman/g)).toHaveLength(1);
    expect(html).toContain("Контакт");
    expect(html).not.toContain("cipher-duo");
    expect(html).toContain('aria-hidden="true">R');
  });
  it("uses identical platform glyph mapping in both applications, including unknown", () => {
    expect(["Android","iOS","Android TV","macOS","Windows",null,"Other"].map(deviceRecordIcon)).toEqual([SmartphoneIcon,SmartphoneIcon,"tv",LaptopIcon,LaptopIcon,MonitorIcon,MonitorIcon]);
  });
});

it("keeps the exact reference when distinct identifiers share a visual prefix", () => {
  const first="aBcD0123-first", second="aBcD0123-second";
  expect(shortReference(first)).toBe(shortReference(second));
  const html=renderToStaticMarkup(<RecordList>{[first,second].map(id=><li key={id}><RecordReference value={id} compact copy/></li>)}</RecordList>);
  expect(html).toContain(">"+first+"</code>");
  expect(html).toContain(">"+second+"</code>");
  expect(html.match(/title="Копировать полный идентификатор"/g)).toHaveLength(2);
});

it.each([["Android",SmartphoneIcon],["iOS",SmartphoneIcon],["Windows",LaptopIcon],["macOS",LaptopIcon],["Linux",MonitorIcon],[null,MonitorIcon]] as const)("renders actual device glyph for %s without invented connectivity",(platform,Glyph)=>{
  const html=renderToStaticMarkup(<DeviceRecord name="Устройство" icon={deviceRecordIcon(platform)} platform={platform} registered="—"/>);
  expect(html).toContain(renderToStaticMarkup(<Glyph size={24}/>));
  expect(html).not.toContain("data-has-action");
  expect(html).not.toContain("mz-semantic-status");
});
it("preserves the original TV glyph including Android TV priority",()=>{
  expect(deviceRecordIcon("Android TV")).toBe("tv");
  expect(renderToStaticMarkup(<DeviceRecord name="TV" icon={deviceRecordIcon("Android TV")} registered="—"/>)).toContain(renderToStaticMarkup(<Icon name="tv" size={24}/>));
});

describe("MZT shared login session composition", () => {
  it("uses only classified metadata and the same fallback for both apps", () => {
    expect(sessionRecordIdentity({deviceType:"mobile",browser:"Safari",os:"iOS"})).toEqual({title:"Safari · iOS",device:"Мобильное устройство",icon:SmartphoneIcon});
    expect(sessionRecordIdentity({deviceType:"desktop",browser:null,os:"Linux"}).icon).toBe(MonitorIcon);
    expect(sessionRecordIdentity({deviceType:"unknown",browser:42,os:null}).title).toBe("Устройство не определено");
    expect(sessionRecordIdentity().title).toBe("Устройство не определено");
  });
  it("shares native disclosure and facts without inventing status, action or network data", () => {
    const html=renderToStaticMarkup(<RecordList label="Сеансы"><SessionRecord identity={sessionRecordIdentity()} facts={[{key:"seen",label:"Последняя активность",value:"—"}]}/></RecordList>);
    expect(html).toContain('aria-label="Сеансы"');
    expect(html).toContain("mz-session-record");
    expect(html).toContain("mz-disclosure--row");
    expect(html).toContain("mz-session-facts");
    expect(html).not.toMatch(/<details[^>]* open=/);
    expect(html).not.toContain("data-current");
    expect(html).not.toContain("mz-session-status");
    expect(html).not.toContain("<button");
    expect(html).not.toContain("Сеть");
  });
  it("retains independent current context, explicit state, complete facts and caller action", () => {
    const html=renderToStaticMarkup(<SessionRecord identity={sessionRecordIdentity({deviceType:"mobile",browser:"Safari",os:"iOS"})}
      initiallyOpen meta="Мобильное устройство" current={<span>Текущий сеанс</span>} status={<span>Активен</span>}
      facts={[{key:"network",label:"Сеть",value:"2001:db8:1234:5678::/64"}]}
      details={<span>Технические сведения</span>} action={<button type="button">Завершить</button>}/>);
    expect(html).toMatch(/<details[^>]* open=""/);
    expect(html).toContain('data-current="true"');
    expect(html).toContain("mz-session-current");
    expect(html).toContain("mz-session-status");
    expect(html).toContain("2001:db8:1234:5678::/64");
    expect(html).toContain("Технические сведения");
    expect(html).toContain('type="button">Завершить');
  });
});
