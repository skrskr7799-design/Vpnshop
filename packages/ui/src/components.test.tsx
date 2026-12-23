import { EventLogEntry, TimelineEntry } from "./events";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ActionPortal, IconButton, Card, Dialog, SignatureScene, SupportHeader, SecuritySymbol, securityCount, CommandDock, SupportStatusSymbol, SupportPrioritySymbol, SupportChoice, NotificationCount, PlatformSelector, SectionCapsule, BrandMark, Button, LivingActionButton, LivingActionStatus, ConfirmDialog, ConfirmationBridge, ImpactPreview, FinancialImpact, SecurePanel, SecureConfirmationDialog, EmptyState, ErrorState, Skeleton, Disclosure, PageHeader, MobileNavigation, FormField, Input, LabyrinthBackground, BrandOpening, SubscriptionChronograph, StatusIndicator, statusTone, Badge, Checkbox, Switch, MessageComposer, Conversation, ConversationDay, ConversationMessage, Timeline, ActionRail, DataListCount, DataListHeader, FilterSwitch, EventLog, Feedback, QuietSignal, Toast, ObservationStatus, MetricCard } from "./index";

describe("MZT UI semantics", () => {
  it("defaults to Contour for full semantic actions and preserves compact and ordinary controls", () => {
    for (const variant of ["primary","secondary","quiet"] as const) {
      expect(renderToStaticMarkup(<Button variant={variant}>Открыть</Button>)).not.toContain("mz-action-contour");
      expect(renderToStaticMarkup(<LivingActionButton variant={variant} label="Открыть"/>)).not.toContain("mz-living-action-icon");
    }
    for (const variant of ["attention","danger"] as const) {
      expect(renderToStaticMarkup(<Button variant={variant}>Действие</Button>)).toContain("mz-action-contour");
      const compact = renderToStaticMarkup(<IconButton variant={variant} icon="shield" label="Действие"/>);
      expect(compact).toContain("mz-button--"+variant);
      expect(compact).not.toContain("mz-action-contour");
      expect(renderToStaticMarkup(<LivingActionButton variant={variant} label="Подтвердить"/>)).toContain("mz-living-action-icon");
      const ready = renderToStaticMarkup(<LivingActionButton variant={variant} icon="shield" label="Подтвердить" type="submit"/>);
      expect(ready).toContain("mz-button--"+variant);
      expect(ready).toContain("mz-action-contour");
      expect(ready).toContain('class="mz-living-action-icon" aria-hidden="true"');
      expect(ready).toContain('type="submit"');
      const busy = renderToStaticMarkup(<LivingActionButton variant={variant} icon="shield" label="Подтвердить" working/>);
      expect(busy).toContain('disabled=""');
      expect(busy).not.toContain('class="mz-living-action-icon"');
      expect(busy).toContain('class="mz-spinner"');
    }
  });
  it("applies Contour to full semantic disclosures without changing native or compact controls", () => {
    for (const impact of ["attention","critical"] as const) {
      const html=renderToStaticMarkup(<Disclosure variant="action" label="Операция" impact={impact} lockedOpen><input name="proof"/></Disclosure>);
      expect(html).toContain("mz-action-contour");
      expect(html).toContain('data-action-variant="'+(impact==="critical"?"danger":"attention")+'"');
      expect(html).toContain('class="mz-disclosure-icon"');
      expect(html).toContain('data-locked="true"');
      expect(html).toContain("<summary");
      expect(html).toContain('name="proof"');
      const compact=renderToStaticMarkup(<Disclosure variant="action" impact={impact} icon="shield" iconOnly label="Операция"/>);
      expect(compact).toContain('data-icon-only="true"');
      expect(compact).not.toContain("mz-action-contour");
      for(const variant of ["info","group","row","compact","menu"] as const)
        expect(renderToStaticMarkup(<Disclosure variant={variant} impact={impact} label="Сведения"/>)).not.toContain("mz-action-contour");
    }
    expect(renderToStaticMarkup(<Disclosure variant="action" label="Открыть"/>)).not.toContain("mz-action-contour");
  });
  it("renders only real notification counts, preserving unknown and capped states", () => {
    expect(renderToStaticMarkup(<NotificationCount count={0} />)).toBe("");
    expect(renderToStaticMarkup(<NotificationCount count={undefined} />)).toBe("");
    expect(renderToStaticMarkup(<NotificationCount count={105} className="custom" />)).toContain('class="mz-notification-count custom" aria-hidden="true">99+');
    expect(renderToStaticMarkup(<NotificationCount count="!" />)).toContain('aria-hidden="true">!');
  });
  it("keeps the six named platform buttons and a single controlled selection", () => {
    const html = renderToStaticMarkup(<PlatformSelector value="appleTv" onChange={() => {}} controls="guide" />);
    expect(html.match(/data-platform="/g)).toHaveLength(6);
    expect(html.match(/aria-pressed="true"/g)).toHaveLength(1);
    expect(html).toContain('data-platform="appleTv" aria-pressed="true"');
    expect(html).toContain('aria-controls="guide"');
    expect(html).toContain("translate(200%,100%)");
    expect(html).toContain("Android TV");
    expect(html).toContain("macOS");
    const unknown = renderToStaticMarkup(<PlatformSelector value={null} onChange={() => {}} />);
    expect(unknown).not.toContain('aria-pressed="true"');
    expect(unknown).toContain('data-visible="false"');
  });
  it("renders a named compact section rail and a single overflow trigger", () => {
    const html = renderToStaticMarkup(<SectionCapsule label="Разделы" items={[
      { value: "overview", label: "Обзор", icon: "grid" },
      { value: "journal", label: "Журнал", icon: "clock", overflow: true },
    ]} value="journal" onChange={() => {}} panelId="profile-panel" />);
    expect(html.match(/class="mz-section-capsule-button"/g)).toHaveLength(2);
    expect(html).toContain('aria-label="Обзор"');
    expect(html).toContain('aria-controls="profile-panel"');
    expect(html).toContain('data-current="true"');
    expect(html).toContain('aria-haspopup="dialog"');
    expect(html).toContain("Журнал");
  });
  it("renders an optional private conversation day without inventing message state", () => {
    const html = renderToStaticMarkup(<Conversation appearance="private"><ConversationDay dateTime="2026-12-03T18:32:00Z" label="3 декабря 2026 г." /></Conversation>);
    expect(html).toContain('data-appearance="private"');
    expect(html).toContain('class="mz-conversation-day"');
    expect(html).toMatch(/<time datetime="2026-12-03T18:32:00Z">3 декабря 2026 г\.<\/time>/i);
  });
  it("adds preferred name breaks without changing the visible identifier", () => {
    const html = renderToStaticMarkup(<PageHeader title="Roman_With_24_Characters" breakTitleAtSeparators />);
    expect(html).toContain("Roman_<wbr/>With_<wbr/>24_<wbr/>Characters");
    expect(html.replace(/<wbr\/>/g, "")).toContain("Roman_With_24_Characters");
  });
  it("keeps confirmation actions accessible and disabled while busy", () => {
    const html = renderToStaticMarkup(<ConfirmDialog open title="Подтверждение" confirmLabel="Выполнить" busy onClose={() => {}} onConfirm={() => {}}>Проверка</ConfirmDialog>);
    expect(html).toContain("mz-dialog-header");
    expect(html).toContain("mz-dialog-actions");
    expect(html).toContain('aria-busy="true"');
    expect(html.match(/disabled=""/g)).toHaveLength(3);
    expect(html).toContain("Выполнить");
    expect(html).toContain('data-ready-label="Выполнить"');
    expect(html).toContain('data-execution-phase="working"');
    expect(html).toContain('aria-label="Выполняем…"');
  });
  it("announces loading and errors without changing empty state semantics", () => {
    expect(renderToStaticMarkup(<Skeleton />)).toContain('role="status"');
    const error = renderToStaticMarkup(<ErrorState message="Не удалось загрузить" retry={() => {}} />);
    expect(error).toContain('role="alert"');
    expect(error).toContain("Обновить");
    const empty = renderToStaticMarkup(<EmptyState title="Записей пока нет">Нет данных</EmptyState>);
    expect(empty).toContain("<h2>Записей пока нет</h2>");
    expect(empty).not.toContain('role="alert"');
  });
  it("keeps a status label together in one wrapping flex child", () => {
    const html = renderToStaticMarkup(<StatusIndicator status="WAITING_EXTERNAL">Ожидает подтверждения</StatusIndicator>);
    expect(html).toContain('<span class="mz-status-label">Ожидает подтверждения</span>');
    expect(html).toContain('aria-hidden="true"');
  });
  it("supports signal and capsule without changing semantic tone or visible text", () => {
    expect(renderToStaticMarkup(<StatusIndicator status="ACTIVE">Активна</StatusIndicator>)).toContain('data-appearance="signal"');
    const capsule = renderToStaticMarkup(<StatusIndicator status="ACTIVE" appearance="capsule">Активна</StatusIndicator>);
    expect(capsule).toContain('data-appearance="capsule"');
    expect(capsule).toContain('data-tone="success"');
    expect(renderToStaticMarkup(<Badge>Владелец</Badge>)).toContain('data-appearance="capsule"');
  });
  it("preserves native checkbox form names, default state and disabled semantics", () => {
    const html = renderToStaticMarkup(<Checkbox name="registrationEnabled" defaultChecked disabled>Регистрация</Checkbox>);
    expect(html).toContain('class="mz-check-input "');
    expect(html).toContain('type="checkbox"');
    expect(html).toContain('name="registrationEnabled"');
    expect(html).toContain('checked=""');
    expect(html).toContain('disabled=""');
    expect(html).toContain('class="mz-check-label"');
  });
  it("uses an accessible native switch with a separate decorative track", () => {
    const html = renderToStaticMarkup(<Switch name="reduceMotion" checked readOnly>Уменьшить анимацию</Switch>);
    expect(html).toContain('role="switch"');
    expect(html).toContain('type="checkbox"');
    expect(html).toContain('checked=""');
    expect(html).toContain('name="reduceMotion"');
    expect(html).toContain('class="mz-switch-track" aria-hidden="true"');
    expect(html).toContain("Уменьшить анимацию");
    expect(html).toContain('data-switch-appearance="square"');
    const capsule = renderToStaticMarkup(<Switch appearance="capsule" name="marketing" defaultChecked disabled>Новости</Switch>);
    expect(capsule).toContain('data-switch-appearance="capsule"');
    expect(capsule).toContain('name="marketing"');
    expect(capsule).toContain('checked=""');
    expect(capsule).toContain('disabled=""');
  });
  it("renders shared conversation with native list structure and escaped plain text", () => {
    const html = renderToStaticMarkup(<Conversation><ConversationMessage author="STAFF" sender="Поддержка" outgoing={false}
      dateTime="2026-12-03T12:00:00Z" timeLabel="12:00" text="<img src=x onerror=alert(1)>" /></Conversation>);
    expect(html).toContain('aria-label="Переписка"');
    expect(html).toContain('data-direction="incoming"');
    expect(html).toContain("2026-12-03T12:00:00Z");
    expect(html).toContain("&lt;img");
    expect(html).not.toContain("<img");
  });
  it("keeps an activity entry and action group semantic", () => {
    const html = renderToStaticMarkup(<><Timeline appearance="activity"><TimelineEntry title="Статус изменён"
      dateTime="2026-12-03T12:00:00Z" timeLabel="12:00">Причина</TimelineEntry></Timeline>
      <ActionRail label="Действия"><Button>Копировать</Button></ActionRail></>);
    expect(html).toContain('data-appearance="activity"');
    expect(html).toContain("Причина");
    expect(html).toContain('role="group" aria-label="Действия"');
  });
  it("keeps collection counts scoped and renders accessible compact event rows", () => {
    const html = renderToStaticMarkup(<><DataListHeader title="События" count={2} />
      <EventLog><EventLogEntry title="Вход" actor="operator" timeLabel="12:00" dateTime="2026-12-03T12:00:00Z"><span>Сведения</span></EventLogEntry></EventLog></>);
    expect(html).toContain('<span class="mz-data-list-count"><strong>2</strong> на странице</span>');
    expect(html).toContain('aria-label="Журнал действий"');
    expect(html).toContain("<strong>operator</strong>");
    expect(html).toContain('class="mz-event-meta"');
    expect(html).toContain("2026-12-03T12:00:00Z");
  });
  it("keeps the shared page counter exact and does not invent unknown counts", () => {
    expect(renderToStaticMarkup(<DataListCount count={0}/>)).toBe('<span class="mz-data-list-count"><strong>0</strong> на странице</span>');
    expect(renderToStaticMarkup(<DataListCount count={1234} formatCount={value => value === 1234 ? "1 234" : "unexpected"}/>)).toContain('<strong>1 234</strong> на странице');
    for (const count of [NaN, Infinity, -1, 1.5, Number.MAX_SAFE_INTEGER + 1]) {
      expect(renderToStaticMarkup(<DataListCount count={count} formatCount={() => "unexpected"}/>)).toBe('<span class="mz-data-list-count"><strong>—</strong> на странице</span>');
    }
  });
  it("renders one selected session filter and preserves known zero versus unknown counts", () => {
    const html = renderToStaticMarkup(<FilterSwitch label="Выбор сеансов" value="active" onChange={() => {}}
      items={[{value:"all",label:"Все"},{value:"active",label:"Активные",count:"0"},{value:"history",label:"История"}]}/>);
    expect(html).toContain('role="group" aria-label="Выбор сеансов"');
    expect(html).toContain('data-layout="selection"');
    expect(html.match(/aria-pressed="true"/g)).toHaveLength(1);
    expect(html.match(/aria-pressed="false"/g)).toHaveLength(2);
    expect(html.match(/type="button"/g)).toHaveLength(3);
    expect(html).toMatch(/<button[^>]*aria-pressed="true"[^>]*>Активные<span class="mz-data-list-count"> · 0<\/span><\/button>/);
    expect(html).toMatch(/<button[^>]*aria-pressed="false"[^>]*>История<\/button>/);
  });
  it("uses a polite status for unconfirmed feedback and an alert for failure", () => {
    expect(renderToStaticMarkup(<Feedback tone="warning">Ожидаем</Feedback>)).toContain('role="status"');
    expect(renderToStaticMarkup(<Feedback tone="danger">Ошибка</Feedback>)).toContain('role="alert"');
  });
  it("distinguishes disabled integrations from unavailable and stale observations", () => {
    const disabled = renderToStaticMarkup(<ObservationStatus state="UNAVAILABLE" disabled />);
    expect(disabled).toContain("Интеграция отключена");
    expect(disabled).toContain('data-tone="neutral"');
    expect(disabled).not.toContain("Источник недоступен");
    const failed = renderToStaticMarkup(<ObservationStatus state="UNAVAILABLE" />);
    expect(failed).toContain('data-tone="danger"');
    expect(failed).toContain("Источник недоступен");
    const stale = renderToStaticMarkup(<ObservationStatus state="STALE" observedAt="2026-12-03T12:00:00Z" timeLabel="12:00" />);
    expect(stale).toContain('data-tone="warning"');
    expect(stale).toContain("Проверено");
    expect(stale).not.toContain("Актуально");
    expect(renderToStaticMarkup(<MetricCard compact label="Ошибки" value={0} />)).toContain('mz-metric--compact');
  });
  it("keeps page headings separate from actions for responsive layout", () => {
    const html = renderToStaticMarkup(<PageHeader title="Поддержка" actions={<Button>Новое обращение</Button>} />);
    expect(html).toContain('class="mz-page-heading"');
    expect(html).toContain('class="mz-actions"');
    expect(html).toContain("Поддержка");
    expect(html).toContain("Новое обращение");
  });
  it("retains native mobile navigation and expanded menu semantics", () => {
    const html = renderToStaticMarkup(<MobileNavigation label="Разделы" expanded={false} onMore={() => {}}><a href="/account">Обзор</a></MobileNavigation>);
    expect(html).toContain('aria-label="Разделы"');
    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain('href="/account"');
  });
  it("preserves native disclosure semantics, content and danger presentation", () => {
    const html = renderToStaticMarkup(<Disclosure label="Остановить сверку" variant="action" icon="stop" danger open><p>Причина</p></Disclosure>);
    expect(html).toMatch(/<details[^>]*open=""/);
    expect(html).toContain('data-danger="true"');
    expect(html).toContain("Остановить сверку");
    expect(html).toContain("Причина");
    expect(html).toContain("mz-disclosure-chevron");
  });
  it("uses one shared indicator and a native expandable content wrapper for compact details", () => {
    const html = renderToStaticMarkup(<Disclosure variant="compact" label="Данные проверки"><p>Актуально</p></Disclosure>);
    expect(html).toContain("mz-disclosure--compact");
    expect(html.match(/mz-disclosure-chevron/g)).toHaveLength(1);
    expect(html).toContain('class="mz-disclosure-reveal"');
    expect(html).toContain('class="mz-disclosure-content"');
    expect(html).toContain("<p>Актуально</p>");
  });
  it("keeps the compact message composer native, labeled and disabled for blank drafts", () => {
    const html = renderToStaticMarkup(<form><MessageComposer name="publicReply" value="" onChange={() => {}} label="Ответ клиенту" hint="Сообщение увидит клиент." sendLabel="Ответить" /></form>);
    expect(html).toContain('aria-label="Ответ клиенту"');
    expect(html).toContain('name="publicReply"');
    expect(html).toContain('aria-describedby=');
    expect(html).toContain('class="mz-composer-tools"');
    expect(html).toContain('disabled=""');
    expect(html).toContain("Сообщение увидит клиент.");
  });
  it("keeps compact disclosure menus accessible without a duplicate chevron", () => {
    const html = renderToStaticMarkup(<Disclosure variant="menu" icon="more" label="Действия с устройством">Действия</Disclosure>);
    expect(html).toContain('aria-label="Действия с устройством"');
    expect(html).not.toContain("mz-disclosure-chevron");
  });
  it("renders a pending native button with its original accessible name", () => {
    const html = renderToStaticMarkup(<Button loading>Создать заказ</Button>);
    expect(html).toContain('disabled=""');
    expect(html).toContain('aria-busy="true"');
    expect(html).toContain("Создать заказ");
  });

  it("associates the control with a label and its announced validation error", () => {
    const html = renderToStaticMarkup(<FormField label="Почта" error="Проверьте адрес">
      {props => <Input {...props} type="email" />}
    </FormField>);
    const [, id] = html.match(/<label for="([^"]+)"/) ?? [];
    expect(id).toBeTruthy();
    expect(html).toContain(`aria-describedby="${id}-note"`);
    expect(html).toContain('aria-invalid="true"');
    expect(html).toContain('role="alert"');
  });

  it.each([["READY", "success"], ["STALE", "warning"], ["HELD", "danger"], ["WAITING_EXTERNAL", "info"],
    ["NOT_REQUESTED", "neutral"]])("keeps %s distinct", (status, tone) => {
    expect(statusTone(status)).toBe(tone);
    expect(renderToStaticMarkup(<StatusIndicator status={status}>Состояние</StatusIndicator>)).toContain("Состояние");
  });

  it("keeps the eight background rings and uses the original logo assembly for entry", () => {
    const still = renderToStaticMarkup(<LabyrinthBackground scene="admin" />);
    const opening = renderToStaticMarkup(<BrandOpening />);
    expect(still.match(/class="mz-orbit-ring"/g)).toHaveLength(8);
    expect(still).toContain('aria-hidden="true"');
    expect(still).toContain("maze-v5-glints.svg");
    expect(still).not.toContain("animateMotion");
    expect(opening).toContain("mzt-assembly.svg");
    expect(opening).toContain('role="status"');
    expect(opening).not.toContain("mz-orbit-ring");
  });

  it("shows days without assuming a percentage when the confirmed interval is unknown", () => {
    const countOnly = renderToStaticMarkup(<SubscriptionChronograph days={12} warning={false} />);
    expect(countOnly).toContain("<strong>12</strong>");
    expect(countOnly).not.toContain("stroke-dasharray");
    const withPeriod = renderToStaticMarkup(<SubscriptionChronograph days={2} fraction={0.25} warning />);
    expect(withPeriod).toContain('data-warning="true"');
    expect(withPeriod).toContain('stroke-dasharray="0.25 1"');
    expect(withPeriod.match(/class="mz-orbit-ring"/g)).toHaveLength(8);
  });

  it("exposes an accessible brand image and reserves its square proportions", () => {
    const html = renderToStaticMarkup(<BrandMark />);
    expect(html).toMatch(/<img[^>]+src="[^"]*mzt-master.svg[^"]*"[^>]+width="940" height="940" alt="MZT"/);
    expect(renderToStaticMarkup(<BrandMark variant="wordmark" />)).toContain('width="747" height="250"');
  });
});

it("renders closed, named dock disclosures without pretending that commands have executed", () => {
  const html = renderToStaticMarkup(<CommandDock label="Управление" items={[{ id:"status", label:"Статус", value:"В работе", icon:<SupportStatusSymbol status="IN_PROGRESS"/>, content:<p>Сохранение</p> }, { id:"priority", label:"Приоритет", icon:<SupportPrioritySymbol priority="URGENT"/>, content:<p>Выбор</p> }]}/>);
  expect(html.match(/aria-expanded="false"/g)).toHaveLength(2);
  expect(html.match(/ hidden=""/g)).toHaveLength(2);
  expect(html).toContain("Статус: В работе");
  expect(html).toContain('data-priority="URGENT"');
  expect(renderToStaticMarkup(<SupportChoice name="priority" label="Приоритет" value="HIGH" options={[{value:"HIGH",label:"Высокий",icon:<SupportPrioritySymbol priority="HIGH"/>}]}/>)).toContain('checked=""');
});

it("uses real security counts and distinguishes unknown from connected", () => {
  expect([0,1,2,5,11,21,24].map(n => securityCount(n,["ключ","ключа","ключей"]))).toEqual(["0 ключей","1 ключ","2 ключа","5 ключей","11 ключей","21 ключ","24 ключа"]);
  expect(renderToStaticMarkup(<SecuritySymbol kind="2fa" state="unknown"/>)).toContain('data-security-state="unknown"');
  const html = renderToStaticMarkup(<CommandDock label="Безопасность" openId="sessions" items={[{id:"sessions",label:"Сеансы",icon:<SecuritySymbol kind="sessions"/>,content:<p>Последняя активность</p>},{id:"methods",label:"Способы входа",icon:<SecuritySymbol kind="methods"/>,content:<p>Почта и пароль</p>}]}/>);
  expect(html.match(/aria-expanded="true"/g)).toHaveLength(1);
  expect(html).toContain("Последняя активность");
  expect(html).toContain("Почта и пароль");
  expect(html.match(/ hidden=""/g)).toHaveLength(1);
});

it("keeps all support header facts and the complete subject in one page heading hierarchy", () => {
  const subject = "Длинная тема обращения " + "без потери информации ".repeat(10);
  const html = renderToStaticMarkup(<SupportHeader reference="21d381cb-0000-4000-8000-000000000000" category="Оплата" subject={subject} updated="5 дек. 2026 г., 00:20" status={<StatusIndicator status="OPEN" appearance="capsule">Ожидает ответа поддержки</StatusIndicator>} referenceAction={<Button>Копировать</Button>}/>);
  expect(html.match(/<h1\b/g)).toHaveLength(1);
  expect(html).toContain("Обращение #21d381cb");
  expect(html).toContain("21d381cb-0000-4000-8000-000000000000");
  expect(html).toContain("Оплата");
  expect(html).toContain(subject);
  expect(html).toContain("Обновлено: ");
  expect(html).toContain("5 дек. 2026 г., 00:20");
  expect(html).toContain("Ожидает ответа поддержки");
  expect(html).toContain("Копировать");
});

it("uses a single semantic SVG in status history without duplicating the clock", () => {
  const html = renderToStaticMarkup(<Timeline appearance="activity"><TimelineEntry presentation={{ label: "Решено", description: "Решено поддержкой.", tone: "success", symbol: "check", known: true }} timeLabel="18:42" /></Timeline>);
  expect(html.match(/<svg\b/g)).toHaveLength(1);
  expect(html).toContain("Решено");
  expect(html).toContain("--mz-success");
});
it("keeps compact audit actor, time, action and details", () => {
  const html = renderToStaticMarkup(<EventLog><EventLogEntry title={<a href="/audit/example">Ответ на обращение</a>} actor="skr" timeLabel="21:34" symbol="message"><span>Поддержка · f5fd2b70</span></EventLogEntry></EventLog>);
  expect(html).toContain("mz-event-heading");
  expect(html).toContain("mz-event-context");
  expect(html).toContain("<strong>skr</strong>");
  expect(html.match(/<svg\b/g)).toHaveLength(1);
  expect(html).toContain("Поддержка · f5fd2b70");
});

it("shares Quiet Signal between edge feedback and bare inline confirmations", () => {
  const edge = renderToStaticMarkup(<Feedback tone="waiting">Ожидаем подтверждения</Feedback>);
  expect(edge).toContain('data-appearance="edge"');
  expect(edge).toContain('data-tone="waiting"');
  expect(edge).toContain('role="status"');
  const bare = renderToStaticMarkup(<Toast tone="success">Сохранено</Toast>);
  expect(bare).toContain('data-appearance="bare"');
  expect(bare).toContain('data-tone="success"');
  expect(bare).toContain('role="status"');
  const danger = renderToStaticMarkup(<QuietSignal tone="danger" title="Ошибка"><button>Повторить</button></QuietSignal>);
  expect(danger).toContain('role="alert"');
  expect(danger).toContain("<button>Повторить</button>");
  expect(danger.match(/<svg\b/g)).toHaveLength(1);
});

 describe("MZT geometry integration", () => {
  it("uses rounded cards by default and permits explicit signature surfaces", () => {
    expect(renderToStaticMarkup(<Card>Карточка</Card>)).toContain('data-mzt-geometry="rounded"');
    expect(renderToStaticMarkup(<Card geometry="cipher-duo" geometrySize="panel">Панель</Card>)).toContain('data-mzt-geometry="cipher-duo"');
    expect(renderToStaticMarkup(<Card geometry="cipher-quad" geometrySize="dense">Строка</Card>)).toContain('data-mzt-geometry="rounded"');
  });
  it("separates routine dialogs from confirmations and signature scene", () => {
    expect(renderToStaticMarkup(<Dialog open={false} title="Настройки" onClose={()=>{}}>Параметры</Dialog>)).toContain('data-mzt-geometry="rounded"');
    expect(renderToStaticMarkup(<ConfirmDialog open={false} title="Подтверждение" confirmLabel="Выполнить" onClose={()=>{}} onConfirm={()=>{}}>Проверка</ConfirmDialog>)).toContain('data-mzt-geometry="cipher-duo"');
    expect(renderToStaticMarkup(<SignatureScene brand={<span>MZT</span>}>Вход</SignatureScene>)).toContain('data-mzt-geometry="cipher-quad"');
  });
});

describe("MZT Action Hierarchy and Cluster", () => {
  it("renders an explicit attention action without adding authorization behavior", () => {
    const html = renderToStaticMarkup(<Button variant="attention">Приостановить</Button>);
    expect(html).toContain("mz-button--attention");
    expect(html).toContain('type="button"');
    expect(html).not.toContain("disabled");
  });
  it("preserves native submit and loading semantics for critical actions", () => {
    const html = renderToStaticMarkup(<Button variant="danger" type="submit" loading>Отозвать</Button>);
    expect(html).toContain('type="submit"');
    expect(html).toContain("mz-button--danger");
    expect(html).toContain('aria-busy="true"');
    expect(html).toContain('disabled=""');
  });
  it("keeps icon actions named and cluster groups distinct from selection widgets", () => {
    const html = renderToStaticMarkup(<ActionRail label="Инструменты" appearance="unified"><IconButton icon="copy" label="Копировать" /><IconButton icon="unlink" label="Отвязать" variant="danger" disabled /></ActionRail>);
    expect(html).toContain('role="group"');
    expect(html).toContain('data-appearance="unified"');
    expect(html).toContain('aria-label="Копировать"');
    expect(html).toContain('aria-label="Отвязать"');
    expect(html).toContain("mz-button--danger");
    expect(html).not.toContain("aria-selected");
  });
  it("keeps individual clusters as the compatibility default", () => {
    expect(renderToStaticMarkup(<ActionRail label="Действия"><Button>Продолжить</Button></ActionRail>)).toContain('data-appearance="individual"');
  });
});

describe("MZT Action Portal", () => {
  const items = [
    { id:"edit", label:"Профиль", group:"Основные", description:"Редактирование данных", icon:<span/>, content:<p>Черновик профиля</p> },
    { id:"access", label:"Отозвать доступ", group:"Безопасность", impact:"critical" as const, icon:<span/>, content:<p>Подтверждение доступа</p> },
  ];
  it("uses disclosure semantics and keeps hidden panels mounted", () => {
    const html = renderToStaticMarkup(<CommandDock label="Действия" appearance="portal" items={items} openId="edit"/>);
    expect(html).toContain('data-appearance="portal"');
    expect(html).toContain('role="group" aria-label="Основные"');
    expect(html).toContain('aria-describedby=');
    expect(html).toContain("Редактирование данных");
    expect(html).toContain('data-impact="critical"');
    expect(html).toContain('aria-expanded="true"');
    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain('hidden=""');
    expect(html).toContain("Подтверждение доступа");
    expect(html).not.toContain('role="menu"');
    expect(html).not.toContain('role="tablist"');
  });
  it("retains lock and the original rail default", () => {
    const html = renderToStaticMarkup(<CommandDock label="Действия" appearance="portal" items={items} lockedOpen="access"/>);
    expect(html.match(/disabled=""/g)).toHaveLength(4);
    expect(renderToStaticMarkup(<CommandDock label="Действия" items={items}/>)).toContain('data-appearance="rail"');
  });
});

describe("Local Action Portal entry", () => {
  const items = [{id:"a",label:"Первое",icon:<span/>,content:<input name="draft"/>},{id:"b",label:"Второе",icon:<span/>,content:<p>Второй результат</p>}];
  it("collapses the entry without unmounting drafts and never renders an empty entry", () => {
    const html = renderToStaticMarkup(<ActionPortal label="Дополнительные действия" items={items}/>);
    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain('class="mz-action-portal-body" hidden=""');
    expect(html).toContain('name="draft"');
    expect(renderToStaticMarkup(<ActionPortal label="Действия" items={[]}/>)).toBe("");
  });
  it("does not add a redundant outer trigger for a single action", () => {
    const html = renderToStaticMarkup(<ActionPortal label="Действия" items={items.slice(0,1)}/>);
    expect(html).not.toContain("mz-action-portal-trigger");
    expect(html).not.toContain('class="mz-action-portal-body" hidden=""');
  });
  it("keeps an active operation visible and prevents switching or closing its panel", () => {
    const html = renderToStaticMarkup(<ActionPortal label="Действия" items={items} lockedOpen="a"/>);
    expect(html).not.toContain('class="mz-action-portal-body" hidden=""');
    expect(html.match(/disabled=""/g)).toHaveLength(5);
    expect(html).toContain('aria-expanded="true"');
  });
});

describe("MZT grouped disclosure and publication cluster", () => {
  it("extends native disclosure with a description and retains its mounted content", () => {
    const html = renderToStaticMarkup(<Disclosure variant="group" label="Учётная запись" description="Профиль и роль" icon="users"><input name="draft"/></Disclosure>);
    expect(html).toContain("mz-disclosure--group");
    expect(html).toContain("mz-disclosure-description");
    expect(html).toContain("Профиль и роль");
    expect(html).toContain('name="draft"');
    expect(html).not.toContain('aria-disabled="true"');
  });
  it("marks a locked group and keeps critical semantics separate from priority", () => {
    const html = renderToStaticMarkup(<Disclosure variant="group" label="Авторизация" lockedOpen open><Disclosure variant="action" label="Сбросить TOTP" danger priority="primary">Действие</Disclosure></Disclosure>);
    expect(html).toContain('data-locked="true"');
    expect(html).toContain('aria-disabled="true"');
    expect(html).toContain('data-danger="true"');
    expect(html).toContain('data-priority="primary"');
  });
  it("supports disclosure forms within the existing hybrid rail", () => {
    const html = renderToStaticMarkup(<ActionRail label="Публикация" appearance="hybrid" layout="disclosures"><Disclosure variant="action" label="Опубликовать" priority="primary">Форма</Disclosure></ActionRail>);
    expect(html).toContain('data-appearance="hybrid"');
    expect(html).toContain('data-layout="disclosures"');
  });
});

describe("Compact action disclosure", () => {
  it("shortens only the visible label and keeps the full form mounted", () => {
    const html = renderToStaticMarkup(<Disclosure variant="action" label="Опубликовать предложение" triggerLabel="Опубликовать" priority="primary" icon="check"><p>Форма публикации</p></Disclosure>);
    expect(html).toContain('data-action-variant="primary"');
    expect(html).toContain('>Опубликовать</span>');
    expect(html).not.toContain('>Опубликовать предложение</span>');
    expect(html).toContain("Форма публикации");
  });
  it("provides a named icon-only disclosure, not a new button or menu", () => {
    const html = renderToStaticMarkup(<Disclosure variant="action" label="Обновить черновик тарифа" icon="edit" iconOnly><input name="draft"/></Disclosure>);
    expect(html).toContain('data-icon-only="true"');
    expect(html).toContain('aria-label="Обновить черновик тарифа"');
    expect(html).toContain('title="Обновить черновик тарифа"');
    expect(html).not.toContain('mz-disclosure-label');
    expect(html).not.toContain('mz-disclosure-chevron');
    expect(html).toContain('name="draft"');
  });
  it("never creates an unnamed icon-only trigger when the icon is absent", () => {
    const html = renderToStaticMarkup(<Disclosure variant="action" label="Изменить" iconOnly>Форма</Disclosure>);
    expect(html).not.toContain('data-icon-only');
    expect(html).toContain('>Изменить</span>');
  });
  it("maps impact separately from priority and preserves legacy danger", () => {
    expect(renderToStaticMarkup(<Disclosure variant="action" label="Запросить сброс" impact="attention" priority="primary"/>)).toContain('data-action-variant="attention"');
    const html = renderToStaticMarkup(<Disclosure variant="action" label="Отозвать" danger priority="primary"/>);
    expect(html).toContain('data-action-variant="danger"');
    expect(html).toContain('data-danger="true"');
  });
});

describe("MZT confirmation presentation", () => {
  const callbacks = {onClose:()=>{},onConfirm:()=>{},confirmLabel:"Выполнить"};
  it("keeps the legacy dangerous cipher default", () => {
    const html=renderToStaticMarkup(<ConfirmDialog open title="Проверка" {...callbacks}>Описание</ConfirmDialog>);
    expect(html).toContain('data-mzt-geometry="cipher-duo"');
    expect(html).toContain("mz-button--danger");
    expect(html).toContain("mz-action-contour");
    expect(html).not.toContain("mz-confirmation--quiet");
  });
  it("uses Quiet Focus with a safe initial focus target and ordinary primary action", () => {
    const html=renderToStaticMarkup(<ConfirmDialog open appearance="quiet" impact="ordinary" title="Закрыть обращение?" headerIcon="archive" headerContext="№ 123" {...callbacks}>История сохраняется</ConfirmDialog>);
    expect(html).toContain("mz-confirmation--quiet");
    expect(html).toContain('data-mzt-geometry="rounded"');
    expect(html).toContain('tabindex="-1"');
    expect(html).toContain("mz-confirmation-icon");
    expect(html).toContain("№ 123");
    expect(html).toContain("mz-button--primary");
    expect(html).not.toContain("mz-button--danger");
  });
  it("separates cipher geometry, attention impact and disabled confirm", () => {
    const html=renderToStaticMarkup(<ConfirmDialog open appearance="cipher" impact="attention" title="Отмена публикации" confirmDisabled {...callbacks}>Описание</ConfirmDialog>);
    expect(html).toContain('data-mzt-geometry="cipher-duo"');
    expect(html).toContain("mz-button--attention");
    expect(html).toContain("mz-action-contour");
    expect(html).toContain('disabled=""');
  });
  it("keeps the bridge controlled, named and nonmodal; busy blocks both actions", () => {
    const html=renderToStaticMarkup(<ConfirmationBridge open title="Локальное действие" icon="unlink" busy {...callbacks}>Последствия</ConfirmationBridge>);
    expect(html).toContain("mz-confirmation-bridge");
    expect(html).toContain("aria-labelledby");
    expect(html).toContain('aria-busy="true"');
    expect(html.match(/disabled=""/g)).toHaveLength(2);
    expect(html).toContain('data-execution-phase="working"');
    expect(html).toContain('aria-label="Выполняем…"');
    expect(html).not.toContain("<dialog");
    expect(renderToStaticMarkup(<ConfirmationBridge open={false} title="Локальное действие" {...callbacks}><input name="draft"/></ConfirmationBridge>)).toContain('hidden=""');
  });
});

describe("MZT Impact Preview",()=>{
  const rows=[{key:"amountMinor",label:"Сумма",prior:"110,00 RUB",next:"100,00 RUB",state:"changed" as const,delta:"-10,00 RUB"},
    {key:"name",label:"Название",prior:"Premium",next:"Premium",state:"unchanged" as const},
    {key:"other",label:"Данные",prior:"Не указано",next:"Нет значения",state:"unknown" as const}];
  it("shows differences, unknowns and complete accessible table without inventing change",()=>{
    const html=renderToStaticMarkup(<ImpactPreview appearance="delta" rows={rows}/>);
    expect(html).toContain('data-impact-field="amountMinor"');
    expect(html).not.toContain('data-impact-field="name"');
    expect(html).toContain('data-comparison-field="name"');
    expect(html).toContain("-10,00 RUB");
    expect(html).toContain("Изменение нельзя точно сравнить");
    expect(html).toContain("Все параметры");
  });
  it.each(["table","split","flow"] as const)("retains both values in %s",appearance=>{
    const html=renderToStaticMarkup(<ImpactPreview appearance={appearance} rows={rows}/>);
    expect(html).toContain("110,00 RUB");expect(html).toContain("100,00 RUB");
    expect(html).toContain("Не указано");expect(html).toContain("Нет значения");
    expect(html).toContain('data-appearance="'+appearance+'"');
  });
  it("does not render an absent financial amount as zero",()=>{
    expect(renderToStaticMarkup(<FinancialImpact label="Одобрение" amount={null}>Не является возвратом</FinancialImpact>)).toContain("Сумма не подтверждена");
  });
});

describe("MZT Secure Confirmation",()=>{
  it("keeps review and proof in one existing native dialog and one caller-owned form",()=>{
    const html=renderToStaticMarkup(<SecureConfirmationDialog open title="Публикация" onClose={()=>{}} impact="ordinary">
      <p>Текущая версия</p><form><SecurePanel><label>Пароль<input name="password" type="password" autoComplete="current-password" required/></label>
      <label>Код<input name="code" autoComplete="one-time-code" inputMode="numeric" pattern="[0-9]{6}" required/></label></SecurePanel>
      <Button type="submit">Подтвердить</Button></form></SecureConfirmationDialog>);
    expect(html.match(/<dialog\b/g)).toHaveLength(1);
    expect(html.match(/<form\b/g)).toHaveLength(1);
    expect(html).toContain("mz-confirmation--ordinary");
    expect(html).toContain("mz-secure-panel");
    expect(html).toContain('tabindex="-1"');
    expect(html).toMatch(/\bautocomplete="current-password"/i);
    expect(html).toMatch(/\bautocomplete="one-time-code"/i);
    expect(html.match(/name="code"/g)).toHaveLength(1);
    expect(html).toContain('pattern="[0-9]{6}"');
  });
  it("does not invent proof fields or extra controls for external authentication",()=>{
    const html=renderToStaticMarkup(<SecurePanel description="Выберите способ входа"><select name="method"><option>Telegram</option></select></SecurePanel>);
    expect(html).toContain("Выберите способ входа");
    expect(html).not.toContain("<input");
    expect(html).not.toContain("<form");
    expect(html).not.toContain("<button");
  });
  it.each(["attention","critical"] as const)("separates proof from %s consequences",impact=>{
    const html=renderToStaticMarkup(<SecureConfirmationDialog open title="Проверка" onClose={()=>{}} impact={impact}><SecurePanel>Поля</SecurePanel></SecureConfirmationDialog>);
    expect(html).toContain("mz-confirmation--"+impact);
    expect(html).toContain("mz-secure-panel");
  });
});

describe("MZT Living Action foundation",()=>{
  it("keeps a native submit with both reserved labels and only active accessible text",()=>{
    const html=renderToStaticMarkup(<LivingActionButton type="submit" variant="danger" label="Подтвердить и выполнить"/>);
    expect(html).toContain('type="submit"');
    expect(html).toContain("mz-button--danger");
    expect(html).toContain('data-execution-phase="ready"');
    expect(html).toContain('aria-label="Подтвердить и выполнить"');
    expect(html).toContain('data-working-label="Выполняем…"');
    expect(html).not.toContain('disabled=""');
  });
  it("uses the existing native busy lock and spinner without changing sizing labels",()=>{
    const html=renderToStaticMarkup(<LivingActionButton type="submit" working label="Подтвердить и выполнить"/>);
    expect(html).toContain('data-execution-phase="working"');
    expect(html).toContain('aria-busy="true"');
    expect(html).toContain('disabled=""');
    expect(html).toContain('aria-label="Выполняем…"');
    expect(html).toContain('data-ready-label="Подтвердить и выполнить"');
    expect(html).toContain("mz-spinner");
  });
  it("does not offer automatic or unauthorized retry controls for unknown outcomes",()=>{
    const html=renderToStaticMarkup(<LivingActionStatus state={{phase:"unknown"}}/>);
    expect(html).toContain('data-tone="waiting"');
    expect(html).toContain('role="status"');
    expect(html).toContain("Проверьте результат");
    expect(html).not.toContain("<button");
  });
  it("keeps acknowledgement and refresh failure independently visible",()=>{
    const html=renderToStaticMarkup(<LivingActionStatus state={{phase:"acknowledged",refresh:"failed"}}/>);
    expect(html).toContain("Запрос принят");
    expect(html).toContain("Не удалось обновить данные");
    expect(html).toContain('data-tone="neutral"');
    expect(html).toContain('data-tone="attention"');
    expect(html).not.toContain('data-tone="success"');
  });
});
