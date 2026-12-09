# MZT Icon Master 1.0

Утверждённая дизайн-карта; внедрение не начато.

VPNShop `work/mzt-foundation` / `8099350d506a5ac351517cdf9bd3f5ae1602d766`. Atelier `sdk-v1.0.0`.

204 решения · 95 именованных компонентов SDK (включая резерв и внутренние мотивы) · 9 решений о сохранении · 9 составных решений. 3 резервных ID входят в 204. Не число уникальных мест использования.

## Правила приоритета

- **P01 · Не глобальная замена:** Решение определяется местом и назначением, а не старым ключом. Сначала protected и точный контекст, потом общий адаптер. Никаких массовых замен path/SVG.
- **P02 · Действия и статусы:** S10/S11/S12 и Q14/Q22/Q04 различаются. F21/F22 (CalendarPlus/Minus) имеют приоритет над S10/S11 для EXTEND/SHORTEN. E03–E07 только соответствующие execution phases, не менять общий QuietSignal по тону.
- **P03 · Подписка:** F08 — заголовок History, E09/D05-period — Calendar для RecordCard и Disclosure, F02 — маленькое состояние обзора. Regular EmptyIllustration исключена.
- **P04 · Passkey:** K13/K14/K15/K30 — FingerprintIcon. Любые другие явно подтверждённые passkey-контексты сверить отдельно; generic key, TOTP, пароли, recovery code и VPN-ключ не превращать в fingerprint.
- **P05 · Щиты:** Q27 — neutral Shield; Q35–Q38 — точные registry/code. K05/T05 — общий раздел; K23–K26/K33/K34 — операции/проверки; K29/K32 — только композиции. Не превращать ожидание/отказ/неизвестность в успех.
- **P06 · Недоступность:** E01 — AlertCircle для ErrorSignal availability. V09 — оригинальный unlink только отвязка. Q28 — оригинальный unplug для наблюдения. Не менять порядок условий issueIcon.
- **P07 · Загрузка:** E04/Q03 — статический LoadingIcon только сигналы; S13 — ручное обновление. Trace, QuietLoad, LivingRefresh, SubscriptionOutline и CSS-анимации защищены.
- **P08 · Резерв:** S11, S21, E08 — утверждённые формы без установленного отдельного активного callsite; не внедрять без подтверждения.
- **P09 · Размер и цвета:** Regular, currentColor, прежние размеры и aria-hidden/focusable; для композиций отдельные согласованные размеры. Цвета не утверждены, CSS токены не менять. Не включать optical=16 автоматически.
- **P10 · Объём и безопасность:** Отсутствие активного вызова не повод добавлять иконку. VPNShop публичный, Atelier приватный: не публиковать полный SDK, исходники, manifest, tarball или токен. Отдельно согласовать допустимость публичного подмножества и сборку.

## Защищённые элементы

- LabyrinthBackground
- SubscriptionChronograph
- MZT brand and animation
- actual QR matrix
- data visualizations
- Identity initials
- EmptyIllustration: quiet/search/restricted/observation
- Trace / QuietLoad / LivingRefresh
- SubscriptionOutline
- PlatformSelector: six OS/device composites (unchanged)
- CSS/анимации, OAuth brands, favicon/PWA, оригинальные login/tv/unlink/unplug и четыре приоритета; V17. K02 удалён из карты.

## Полная карта

### A01 · Navigation (34)

| ID | Контекст | Было | Решение | Исходный якорь |
|---|---|---|---|---|
| C01 | Обзор | grid | DashboardIcon | apps/web/src/features/account/account.tsx:41 |
| C02 | Тарифы | layers | TagIcon | apps/web/src/features/account/account.tsx:42 |
| C03 | Подписка | pulse | SubscriptionIcon | apps/web/src/features/account/account.tsx:43 |
| C04 | Подключение | connect | VpnIcon | apps/web/src/features/account/account.tsx:44 |
| C05 | Заказы | receipt | ReceiptIcon | apps/web/src/features/account/account.tsx:45 |
| C06 | Поддержка | support | HeadsetIcon | apps/web/src/features/account/account.tsx:46 |
| C07 | Профиль | users | UserIcon | apps/web/src/features/account/account.tsx:47 |
| C08 | Уведомления | bell | BellIcon | apps/web/src/features/account/account.tsx:77 |
| C09 | Выход | out | LogOutIcon | apps/web/src/features/account/account.tsx:74 |
| C10 | Меню | menu | MenuIcon | apps/web/src/features/account/account.tsx:87 |
| A01 | Обзор | grid | DashboardIcon | apps/admin/src/AdminWorkspace.tsx:37 |
| A02 | Пользователи | users | UsersIcon | apps/admin/src/AdminWorkspace.tsx:37 |
| A03 | Заказы | receipt | ReceiptIcon | apps/admin/src/AdminWorkspace.tsx:38 |
| A04 | Финансы | money | WalletIcon | apps/admin/src/AdminWorkspace.tsx:38 |
| A05 | Подписки | layers | SubscriptionIcon | apps/admin/src/AdminWorkspace.tsx:39 |
| A06 | Тарифы | layers | TagIcon | apps/admin/src/AdminWorkspace.tsx:39 |
| A07 | Поддержка | support | HeadsetIcon | apps/admin/src/AdminWorkspace.tsx:40 |
| A08 | Аудитории | users | UsersGroupIcon | apps/admin/src/AdminWorkspace.tsx:40 |
| A09 | Сервисы | pulse | ServerIcon | apps/admin/src/AdminWorkspace.tsx:41 |
| A10 | Выдача | connect | QueueIcon | apps/admin/src/AdminWorkspace.tsx:41 |
| A11 | Журнал действий | receipt | LogListIcon | apps/admin/src/AdminWorkspace.tsx:42 |
| A12 | Сотрудники | users | UserCogIcon | apps/admin/src/AdminWorkspace.tsx:42 |
| A13 | Сессии | key | SessionIcon | apps/admin/src/AdminWorkspace.tsx:42 |
| A14 | Поиск клиента | search | SearchIcon | apps/admin/src/AdminWorkspace.tsx:117 |
| A15 | Уведомления | bell | BellIcon | apps/admin/src/NotificationCenter.tsx:97 |
| A16 | Выход | out | LogOutIcon | apps/admin/src/AdminWorkspace.tsx:194 |
| A17 | Меню | menu | MenuIcon | apps/admin/src/AdminWorkspace.tsx:203 |
| T01 | Обзор | grid | DashboardIcon | apps/admin/src/AdminWorkspace.tsx:262 |
| T02 | Подписка | layers | SubscriptionIcon | apps/admin/src/AdminWorkspace.tsx:262 |
| T03 | Устройства | monitor | MonitorIcon | apps/admin/src/AdminWorkspace.tsx:263 |
| T04 | Финансы | money | WalletIcon | apps/admin/src/AdminWorkspace.tsx:263 |
| T05 | Безопасность | shield | ShieldIcon | apps/admin/src/AdminWorkspace.tsx:264 |
| T06 | Связь | support | MessageCircleIcon | apps/admin/src/AdminWorkspace.tsx:264 |
| T07 | Журнал | clock | HistoryIcon | apps/admin/src/AdminWorkspace.tsx:265 |

### A02 · System Actions (26)

| ID | Контекст | Было | Решение | Исходный якорь |
|---|---|---|---|---|
| S01 | Закрыть | close | XIcon | packages/ui/src/index.tsx:396; packages/ui/src/command-dock.tsx:57 |
| S02 | Перейти вперёд | arrow | ArrowRightIcon | packages/ui/src/index.tsx:626 |
| S03 | Назад | back | ArrowLeftIcon | packages/ui/src/index.tsx:625 |
| S04 | Раскрыть | chevronDown | ChevronDownIcon | packages/ui/src/index.tsx:68; packages/ui/src/command-dock.tsx:40 |
| S05 | Другие действия | more | MoreHorizontalIcon | packages/ui/src/index.tsx:64; packages/ui/src/command-dock.tsx:87 |
| S06 | Поиск | search | SearchIcon | apps/admin/src/AdminWorkspace.tsx:117 |
| S07 | Фильтры | filter | FilterIcon | apps/admin/src/views.tsx:363 |
| S08 | Копировать | copy | CopyIcon | packages/ui/src/index.tsx:766; packages/ui/src/records.tsx:48 |
| S09 | Редактировать | edit | EditIcon | apps/admin/src/command-presentation.ts:8 |
| S10 | Добавить / увеличить | plus | PlusIcon | apps/admin/src/command-presentation.ts:6 |
| S11 | Уменьшить | minus | MinusIcon (резерв) | apps/admin/src/command-presentation.ts:87 |
| S12 | Подтвердить | check | CheckIcon | packages/ui/src/index.tsx:227; packages/ui/src/index.tsx:110 |
| S13 | Обновить | refresh | RefreshIcon | apps/admin/src/command-presentation.ts:23; apps/web/src/features/account/account.tsx:118 |
| S14 | Остановить | stop | StopIcon | apps/admin/src/command-presentation.ts:17 |
| S15 | Запустить | play | PlayIcon | apps/admin/src/command-presentation.ts:33 |
| S16 | Приостановить | pause | PauseIcon | apps/admin/src/command-presentation.ts:32 |
| S17 | Архивировать | archive | ArchiveIcon | apps/admin/src/command-presentation.ts:20 |
| S18 | Операция | terminal | TerminalSquareIcon | apps/admin/src/command-presentation.ts:91 |
| S19 | Отправить | send | SendIcon | apps/admin/src/command-presentation.ts:53 |
| S20 | Отправить сообщение | arrowUp | ArrowUpIcon | packages/ui/src/index.tsx:732 |
| S21 | Справка | help | HelpCircleIcon (резерв) | packages/ui/src/icons.tsx:29 |
| S22 | Пояснение к показателю | help | InfoIcon | packages/ui/src/index.tsx:569 |
| S23 | Информационное сообщение | support | InfoIcon | packages/ui/src/index.tsx:584 |
| S24 | Показать пароль | eye | EyeIcon | packages/ui/src/index.tsx:129 |
| S25 | Скрыть пароль | eyeOff | EyeOffIcon | packages/ui/src/index.tsx:129 |
| S26 | Предупреждение | warning | AlertTriangleIcon | packages/ui/src/index.tsx:111; packages/ui/src/error-signal.tsx:8 |

### A03 · Commerce (23)

| ID | Контекст | Было | Решение | Исходный якорь |
|---|---|---|---|---|
| F01 | Последние заказы | receipt | ReceiptIcon | apps/web/src/features/account/CommercePages.tsx:120 |
| F02 | Заказов пока нет | receipt | ReceiptIcon | apps/web/src/features/account/CommercePages.tsx:129 |
| F03 | Детали заказа | receipt | ReceiptIcon | apps/web/src/features/account/CommercePages.tsx:255; apps/web/src/features/account/CommercePages.tsx:251 |
| F04 | Попытки оплаты | receipt | CardIcon | apps/web/src/features/account/CommercePages.tsx:332 |
| F05 | Условия заказа и срок | clock | ClockIcon | apps/web/src/features/account/CommercePages.tsx:209 |
| F06 | Оплата сейчас недоступна | clock | ClockIcon | apps/web/src/features/account/CommercePages.tsx:327 |
| F07 | Помощь с заказом | support | HeadsetIcon | apps/web/src/features/account/CommercePages.tsx:326 |
| F08 | История подписки | clock | HistoryIcon | apps/web/src/features/account/CommercePages.tsx:358 |
| F09 | Продление подписки | clock | CalendarRepeatIcon | apps/web/src/features/account/ConnectionPage.tsx:338 |
| F10 | Лимит устройств | monitor | MonitorIcon | apps/web/src/features/account/CommercePages.tsx:91; apps/admin/src/AdminWorkspace.tsx:305 |
| F11 | Активные подписки | layers | SubscriptionIcon | apps/admin/src/views.tsx:598 |
| F12 | Зачтённые заказы | receipt | ReceiptIcon | apps/admin/src/views.tsx:599 |
| F13 | Движения по валюте | money | BanknoteIcon | apps/admin/src/views.tsx:600 |
| F14 | Платежи | money | CardIcon | apps/admin/src/views.tsx:611 |
| F15 | Платежи, требующие проверки | receipt | CardIcon | apps/admin/src/views.tsx:585 |
| F16 | Выдача подписок | layers | QueueIcon | apps/admin/src/views.tsx:612 |
| F17 | Возврат средств | money | RefundIcon | apps/admin/src/command-presentation.ts:42; apps/admin/src/command-presentation.ts:43 |
| F18 | Проверка платежа | receipt | CardIcon | apps/admin/src/command-presentation.ts:57 |
| F19 | Запланировать тариф | clock | CalendarClockIcon | apps/admin/src/command-presentation.ts:15 |
| F20 | Компенсировать время | clock | CalendarPlusIcon | apps/admin/src/command-presentation.ts:16; apps/admin/src/command-presentation.ts:90 |
| F21 | Продлить подписку | plus | CalendarPlusIcon | apps/admin/src/command-presentation.ts:86 |
| F22 | Сократить подписку | minus | CalendarMinusIcon | apps/admin/src/command-presentation.ts:87 |
| F23 | Изменить лимит устройств | monitor | MonitorIcon | apps/admin/src/command-presentation.ts:87 |

### A04 · Semantic States (38)

| ID | Контекст | Было | Решение | Исходный якорь |
|---|---|---|---|---|
| Q01 | Ожидание | clock | ClockIcon | packages/ui/src/status/symbols.tsx |
| Q02 | Сообщение | message | MessageSquareIcon | packages/ui/src/status/symbols.tsx |
| Q03 | В работе | progress | LoadingIcon | packages/ui/src/status/symbols.tsx |
| Q04 | Подтверждено | check | CircleCheckIcon | packages/ui/src/status/symbols.tsx |
| Q05 | Приостановлено | pause | CirclePauseIcon | packages/ui/src/status/symbols.tsx |
| Q06 | Проверка / сверка | search | SearchIcon | packages/ui/src/status/symbols.tsx |
| Q07 | Отменено | cancel | CircleXIcon | packages/ui/src/status/symbols.tsx |
| Q08 | Заблокировано | lock | LockIcon | packages/ui/src/status/symbols.tsx |
| Q09 | Неизвестно | unknown | HelpCircleIcon | packages/ui/src/status/symbols.tsx |
| Q10 | Баланс / кошелёк | wallet | WalletIcon | packages/ui/src/status/symbols.tsx |
| Q11 | Ожидает | hourglass | HourglassIcon | packages/ui/src/status/symbols.tsx |
| Q12 | Возвращено | refund | RefundIcon | packages/ui/src/status/symbols.tsx |
| Q13 | Группа / папка | folder | FolderIcon | packages/ui/src/status/symbols.tsx |
| Q14 | Добавлено | plus | CirclePlusIcon | packages/ui/src/status/symbols.tsx |
| Q15 | Отправлено | send | SendIcon | packages/ui/src/status/symbols.tsx |
| Q16 | Архив | archive | ArchiveIcon | packages/ui/src/status/symbols.tsx |
| Q17 | Повтор / обновление | refresh | RefreshIcon | packages/ui/src/status/symbols.tsx |
| Q18 | Требует внимания | alert | AlertTriangleIcon | packages/ui/src/status/symbols.tsx |
| Q19 | Набор / слои | layers | LayersIcon | packages/ui/src/status/symbols.tsx |
| Q20 | Дата / период | calendar | CalendarIcon | packages/ui/src/status/symbols.tsx |
| Q21 | Связь / ссылка | link | LinkIcon | packages/ui/src/status/symbols.tsx |
| Q22 | Уменьшено | minus | CircleMinusIcon | packages/ui/src/status/symbols.tsx |
| Q23 | Пользователь | user | UserIcon | packages/ui/src/status/symbols.tsx |
| Q24 | Ключ | key | KeyIcon | packages/ui/src/status/symbols.tsx |
| Q25 | Почта | mail | MailIcon | packages/ui/src/status/symbols.tsx |
| Q26 | Устройство | monitor | MonitorIcon | packages/ui/src/status/symbols.tsx |
| Q27 | Защита · общий символ | shield | ShieldIcon | packages/ui/src/status/symbols.tsx |
| Q28 | Источник недоступен | unplug | KEEP_LEGACY | packages/ui/src/status/symbols.tsx |
| Q29 | Питание / выключение | power | PowerIcon | packages/ui/src/status/symbols.tsx |
| Q30 | Настройки | settings | SettingsIcon | packages/ui/src/status/symbols.tsx |
| Q31 | Низкий | priorityLow | KEEP_LEGACY | packages/ui/src/status/symbols.tsx; packages/ui/src/status/registry/support.ts |
| Q32 | Обычный | priorityNormal | KEEP_LEGACY | packages/ui/src/status/symbols.tsx; packages/ui/src/status/registry/support.ts |
| Q33 | Высокий | priorityHigh | KEEP_LEGACY | packages/ui/src/status/symbols.tsx; packages/ui/src/status/registry/support.ts |
| Q34 | Срочный | priorityUrgent | KEEP_LEGACY | packages/ui/src/status/symbols.tsx; packages/ui/src/status/registry/support.ts |
| Q35 | Разрешено | shield | ShieldCheckIcon | packages/ui/src/status/registry/access.ts |
| Q36 | Отклонено | shield | ShieldXIcon | packages/ui/src/status/registry/audit.ts |
| Q37 | Не допущено | shield | ShieldAlertIcon | packages/ui/src/status/registry/services.ts |
| Q38 | Нет согласия | shield | ShieldIcon | packages/ui/src/status/registry/notifications.ts |

### A05 · Security & Identity (34)

| ID | Контекст | Было | Решение | Исходный якорь |
|---|---|---|---|---|
| K01 | Заголовок «Аккаунт» | users · оригинал | UserIcon | apps/web/src/features/auth/pages/SecurityPage.tsx:83 |
| K03 | Имя нельзя изменить | lock · оригинал | LockIcon | apps/web/src/features/auth/pages/SecurityPage.tsx:86; apps/web/src/features/auth/NameSelection.tsx:48 |
| K04 | Электронная почта | mail · оригинал | MailIcon | apps/web/src/features/auth/pages/SecurityPage.tsx:90; apps/web/src/features/auth/pages/LoginPage.tsx:123 |
| K05 | Заголовок «Безопасность» | shield · оригинал | ShieldIcon | apps/web/src/features/auth/pages/SecurityPage.tsx:96 |
| K06 | Настройки | profileSliders · оригинал | SlidersHorizontalIcon | apps/web/src/features/auth/pages/SecurityPage.tsx:128 |
| K07 | Внешний вид | pulse · оригинал | SlidersVerticalIcon | apps/web/src/features/auth/pages/SecurityPage.tsx:130 |
| K08 | Вход · капсула | login · оригинал | login · оригинал | apps/web/src/components/AuthPage/AuthModeCapsule.tsx:14 |
| K09 | Регистрация · капсула | userPlus · оригинал | UserPlusIcon | apps/web/src/components/AuthPage/AuthModeCapsule.tsx:15 |
| K10 | Поле пароля | lock · оригинал | LockIcon | apps/web/src/features/auth/pages/LoginPage.tsx:140; apps/web/src/components/Field/Field.tsx:18 |
| K11 | Продолжить / войти | arrow · оригинал | ArrowRightIcon | apps/web/src/features/auth/pages/LoginPage.tsx:151 |
| K12 | Способы входа · заголовок | key · оригинал | KeyRoundIcon | apps/web/src/features/auth/components/LoginMethods.tsx:124 |
| K13 | Ключи доступа · заголовок | key · оригинал | FingerprintIcon | apps/web/src/features/auth/components/Passkeys.tsx:97; apps/admin/src/StaffPasskeys.tsx:67 |
| K14 | Войти с ключом доступа | key · оригинал | FingerprintIcon | apps/web/src/features/auth/pages/LoginPage.tsx:156; apps/admin/src/session.tsx:123 |
| K15 | Ключ в списке PasskeyList | key · оригинал | FingerprintIcon | packages/ui/src/index.tsx:783 |
| K16 | Активных сеансов нет | monitor · оригинал | MonitorIcon | apps/web/src/features/auth/pages/SecurityPage.tsx:104; packages/ui/src/index.tsx:599 |
| K17 | Мобильное устройство в сеансах | phone · оригинал | SmartphoneIcon | apps/web/src/features/auth/pages/SecurityPage.tsx:107 |
| K18 | Остальные устройства в сеансах | monitor · оригинал | MonitorIcon | apps/web/src/features/auth/pages/SecurityPage.tsx:107 |
| K19 | Завершить сеанс / выйти | out · оригинал | LogOutIcon | apps/web/src/features/auth/pages/SecurityPage.tsx:119–120; apps/admin/src/command-presentation.ts:staff.sessions.revoke,user.sessions.revoke,staff.session.revoke,audience.apply REVOKE_SESSIONS |
| K20 | Установка / сброс пароля | key · оригинал | PasswordIcon | apps/admin/src/command-presentation.ts:user.password.set,staff.password.reset |
| K21 | Изменить роль сотрудника | shield · оригинал | UserCogIcon | apps/admin/src/command-presentation.ts:staff.role |
| K22 | Проверка привязки профиля | shield · оригинал | SearchIcon | apps/admin/src/command-presentation.ts:user.binding_review |
| K23 | Запрос / подключение 2FA | shield · оригинал | ShieldLockIcon | apps/admin/src/command-presentation.ts:staff.totp.request,staff.self.totp.enroll |
| K24 | Одобрить 2FA | shield · оригинал | ShieldCheckIcon | apps/admin/src/command-presentation.ts:staff.totp.approve |
| K25 | Сброс 2FA | shield · оригинал | RefreshIcon | apps/admin/src/command-presentation.ts:staff.totp.reset |
| K26 | Отключить 2FA | shield · оригинал | ShieldOffIcon | apps/admin/src/command-presentation.ts:staff.self.totp.disable |
| K27 | Активировать аккаунт / сотрудника | unlock · оригинал | UnlockIcon | apps/admin/src/command-presentation.ts:user.account_status,staff.status / ACTIVE |
| K28 | Заблокировать аккаунт / сотрудника | lock · оригинал | LockIcon | apps/admin/src/command-presentation.ts:user.account_status,staff.status / non-ACTIVE |
| K29 | Способы входа | SecuritySymbol:methods · оригинал | SHIELD_STATE_COMPOSITION | packages/ui/src/security-symbol.tsx; apps/web/src/features/auth/pages/SecurityPage.tsx:98 |
| K30 | Ключи доступа | SecuritySymbol:passkey · оригинал | FingerprintIcon | packages/ui/src/security-symbol.tsx; apps/web/src/features/auth/pages/SecurityPage.tsx:99; apps/admin/src/AdminWorkspace.tsx:451 |
| K31 | Сеансы | SecuritySymbol:sessions · оригинал | MONITOR_STATE_COMPOSITION | packages/ui/src/security-symbol.tsx; apps/web/src/features/auth/pages/SecurityPage.tsx:100; apps/admin/src/AdminWorkspace.tsx:476 |
| K32 | Двухфакторная защита | SecuritySymbol:2fa · оригинал | SHIELD_STATE_COMPOSITION | packages/ui/src/security-symbol.tsx; apps/admin/src/AdminWorkspace.tsx:452 |
| K33 | Защищённое подтверждение | shield · оригинал | ShieldLockIcon | packages/ui/src/index.tsx:454; packages/ui/src/index.tsx:461 |
| K34 | Проверка авторизации в процессе | shield · оригинал | ShieldIcon | packages/ui/src/error-signal.tsx:12 |
| K35 | Имя пользователя · вход в админку | users · оригинал | UserIcon | apps/admin/src/session.tsx:106 |

### A06 · Connection & Devices (17)

| ID | Контекст | Было | Решение | Исходный якорь |
|---|---|---|---|---|
| V01 | Данные для подключения | key · оригинал | KeyIcon | apps/web/src/features/account/ConnectionPage.tsx:98 |
| V02 | Ссылка подписки и подробности | connect · оригинал | LinkIcon | apps/web/src/features/account/ConnectionPage.tsx:101; apps/web/src/features/account/CommercePages.tsx:351 |
| V03 | Показать ссылку и QR / раскрытие | qr · оригинал | QrCodeIcon | apps/web/src/features/account/ConnectionPage.tsx:93; apps/web/src/features/account/ConnectionPage.tsx:330 |
| V04 | Зарегистрированные устройства / пустой компактный список | monitor · оригинал | MonitorIcon | apps/web/src/features/account/ConnectionPage.tsx:231; apps/web/src/features/account/ConnectionPage.tsx:263 |
| V05 | Запись устройства · мобильная платформа | phone · оригинал | SmartphoneIcon | packages/ui/src/records.tsx:69; apps/web/src/features/account/ConnectionPage.tsx:267 |
| V06 | Запись устройства · телевизор | tv · оригинал | tv · оригинал | packages/ui/src/records.tsx:68; apps/web/src/features/account/ConnectionPage.tsx:267 |
| V07 | Запись устройства · Windows/macOS | laptop · оригинал | LaptopIcon | packages/ui/src/records.tsx:70; apps/web/src/features/account/ConnectionPage.tsx:267 |
| V08 | Запись устройства · неизвестная платформа | monitor · оригинал | MonitorIcon | packages/ui/src/records.tsx:71; apps/web/src/features/account/ConnectionPage.tsx:267 |
| V09 | Отвязать устройство / все устройства | unlink · оригинал | unlink · оригинал | apps/web/src/features/account/ConnectionPage.tsx:248; apps/web/src/features/account/ConnectionPage.tsx:270; apps/web/src/features/account/ConnectionPage.tsx:279; apps/admin/src/command-presentation.ts:84 (UNLINK) |
| V10 | Подтверждение перевыпуска ссылки | key · оригинал | KeyIcon | apps/web/src/features/account/ConnectionPage.tsx:248; apps/admin/src/command-presentation.ts:84 (ROTATE) |
| V11 | Сеанс администратора · неизвестное устройство | key · оригинал | SessionIcon | apps/admin/src/views.tsx:394–398 |
| V12 | ConnectionSymbol · Готово | Оригинальная композиция | Кольцо + LinkIcon | apps/web/src/features/account/ConnectionPage.tsx:37–44; apps/web/src/features/account/ConnectionPage.tsx:101 |
| V13 | ConnectionSymbol · Доступ закрыт | Оригинальная композиция | Кольцо + LockIcon | apps/web/src/features/account/ConnectionPage.tsx:37–44; apps/web/src/features/account/ConnectionPage.tsx:101 |
| V14 | ConnectionSymbol · Ожидание | Оригинальная композиция | Кольцо + ClockIcon | apps/web/src/features/account/ConnectionPage.tsx:37–44; apps/web/src/features/account/ConnectionPage.tsx:101 |
| V15 | ConnectionSymbol · Срок истёк | Оригинальная композиция | Кольцо + HourglassIcon | apps/web/src/features/account/ConnectionPage.tsx:37–44; apps/web/src/features/account/ConnectionPage.tsx:101 |
| V16 | ConnectionSymbol · Требуется проверка | Оригинальная композиция | Кольцо + AlertTriangleIcon | apps/web/src/features/account/ConnectionPage.tsx:37–44; apps/web/src/features/account/ConnectionPage.tsx:101 |
| V17 | Подключить другое устройство | Оригинальная композиция | Оригинальная композиция | apps/web/src/features/account/ConnectionPage.tsx:317–320 |

### A07 · Support & Operations (22)

| ID | Контекст | Было | Решение | Исходный якорь |
|---|---|---|---|---|
| U01 | Мои обращения · заголовок | support | TicketIcon | apps/web/src/features/account/SupportPages.tsx:97 |
| U02 | Запись обращения / пустой компактный список | support | TicketIcon | apps/web/src/features/account/SupportPages.tsx:98–101 |
| U03 | Шапка обращения | support | TicketIcon | packages/ui/src/index.tsx:641; apps/web/src/features/account/SupportPages.tsx:158–159 |
| U04 | Сведения об обращении | receipt | FileTextIcon | apps/web/src/features/account/SupportPages.tsx:186 |
| U05 | История обращения | clock | HistoryIcon | apps/web/src/features/account/SupportPages.tsx:190; apps/admin/src/AdminWorkspace.tsx:792 |
| U06 | Категория обращения | support | TagIcon | apps/admin/src/views.tsx:699 |
| U07 | Сведения и действия · админка | receipt | ClipboardIcon | apps/admin/src/views.tsx:702 |
| U08 | Ответственный и оператор | users | UserCogIcon | apps/admin/src/views.tsx:704; apps/admin/src/AdminWorkspace.tsx:788 |
| U09 | Клиент · резервный аватар обращения | users | UserIcon | apps/admin/src/views.tsx:694 |
| U10 | Дата создания обращения | calendar-inline | CalendarIcon | apps/admin/src/views.tsx:706 |
| U11 | Административное действие с обращением | support | TicketIcon | apps/admin/src/command-presentation.ts:support.action |
| U12 | Открытые обращения · метрика | support | TicketIcon | apps/admin/src/views.tsx:587 |
| U13 | Запись уведомления | bell | BellIcon | apps/web/src/features/account/NoticesPage.tsx:32; apps/admin/src/NotificationCenter.tsx:118 |
| U14 | Компактный пустой центр уведомлений | bell | BellIcon | apps/admin/src/NotificationCenter.tsx:111 |
| U15 | Настройки уведомлений | bell | BellIcon | apps/web/src/features/account/NoticesPage.tsx:50 |
| U16 | Пояснение о важных уведомлениях | help | InfoIcon | apps/web/src/features/account/NoticesPage.tsx:57 |
| U17 | Сервисы · заголовок | pulse | ServerIcon | apps/admin/src/views.tsx:512 |
| U18 | Источник Panel | connect | ServerIcon | apps/admin/src/views.tsx:516 |
| U19 | Источник Worker | layers | QueueIcon | apps/admin/src/views.tsx:516 |
| U20 | Остальные источники наблюдений | pulse | ActivityIcon | apps/admin/src/views.tsx:516 |
| U21 | Ошибки и сверка выдачи | connect | SearchIcon | apps/admin/src/views.tsx:583 |
| U22 | Рабочие показатели и причина диагностики | pulse | ActivityIcon | apps/admin/src/views.tsx:590; apps/admin/src/views.tsx:609 |

### A08 · Final Exceptions (10)

| ID | Контекст | Было | Решение | Исходный якорь |
|---|---|---|---|---|
| E01 | Сервис недоступен | unlink | AlertCircleIcon | packages/ui/src/error-signal.tsx:14; apps/web/src/components/PageStatus/PageStatus.tsx:15–17 |
| E02 | Нейтральное сообщение / запрос принят | support | InfoIcon | packages/ui/src/index.tsx:582–584; packages/ui/src/index.tsx:39–45; packages/ui/src/actions/core.ts:executionCopy.acknowledged |
| E03 | Итог операции подтверждён | check | CircleCheckIcon | packages/ui/src/index.tsx:39–45; packages/ui/src/actions/core.ts:executionCopy.verified |
| E04 | Выполняем запрос | refresh | LoadingIcon | packages/ui/src/index.tsx:39–45; packages/ui/src/actions/core.ts:executionCopy.working |
| E05 | Проверьте результат | clock | SearchIcon | packages/ui/src/index.tsx:39–45; packages/ui/src/actions/core.ts:executionCopy.unknown |
| E06 | Операция отклонена | warning | CircleXIcon | packages/ui/src/index.tsx:39–45; packages/ui/src/actions/core.ts:executionCopy.rejected |
| E07 | Данные изменились | warning | RefreshIcon | packages/ui/src/index.tsx:39–45; packages/ui/src/actions/core.ts:executionCopy.conflict |
| E08 | Пустой список · общий fallback | layers | InboxIcon (резерв) | packages/ui/src/empty-state.tsx:8–10; packages/ui/src/empty-state.tsx:50–59; packages/ui/src/index.tsx:599–600 |
| E09 | Запись периода и сведения о периоде | clock | CalendarIcon | apps/web/src/features/account/CommercePages.tsx:363–366 |
| E10 | Все поля / краткий вид | layers | ListIcon | apps/admin/src/views.tsx:222 |

## Проверки перед внедрением

- Проверить HEAD и полный AST/поиск всех JSX, динамических ключей, registry, wrapper и raw SVG. Сопоставить оставшиеся вызовы, не добавлять отсутствующие.
- Уточнить точные условные селекторы и размеры, подтвердить сохранность защищённых файлов и CSS.
- Проверить установку приватного .tgz с pinned SHA256, typecheck, tree shaking, отсутствие приватных материалов в публичных артефактах, после согласования доступа.
- Сохранить тесты семантики; проверить CI и реальный Chromium/WebKit, мобильные размеры, состояния, отсутствие регрессий QR и лабиринтов.
- При расхождении с утверждённым контекстом не делать догадок: вынести в delta review.

## Ограничения

- S21 active generic help context not localized.
- Not all runtime callsites or changed files read; line anchors are selected current references, not exhaustive.
- No browser/CI execution or repo edits.
- Protected SVG source blobs identical; global CSS changed, visual equivalence not tested.
- Public VPNShop/private Atelier integration unresolved.
- Old SVG mockup geometry reused from prior review; actual UI CSS and protected rendering not browser-tested.
- A06 checked named contexts at 8099350; not exhaustive runtime inventory. New composite layouts are proposals. SDK component export names require verification at implementation.
- A07 proposed mappings at 8099350, source-level checks only; no live application run.
- Passkey policy covers explicit contexts; final exhaustive call-site review required.
- A08: source-level checks for named contexts only. Default empty fallback usage not established; no new calls. Final live app/CI and exhaustive migration audit still required.
- Master validation: exact 204 unique design IDs, manifest and generator derived export names checked. No installed tarball import test; all source anchors are candidate anchors, not exhaustive AST/runtime inventory.
- S11 generic minus source anchor overlaps F22; reserve until distinct use confirmed.
- K29/K32 ShieldMinus geometry with preserved empty/unknown dashes; composition requires visual acceptance.
- No live VPNShop build or CI, no write operations.
