/** Presentation only. Never use these values to authorize, confirm, or retry an operation. */
export type ActionPriority = "primary" | "secondary" | "quiet";
export type ActionImpact = "ordinary" | "attention" | "critical";
export type ActionVariant = ActionPriority | "attention" | "danger";
export type ActionCluster = "individual" | "unified" | "hybrid";

export function actionVariant(priority: ActionPriority, impact: ActionImpact = "ordinary"): ActionVariant {
  return impact === "critical" ? "danger" : impact === "attention" ? "attention" : priority;
}

/** Caller supplies established evidence. This is not a transport classifier,
 * retry state machine, authorization rule, or source of domain status. */
export type ExecutionPhase = "ready" | "working" | "preflight-failed" | "acknowledged" |
  "external-waiting" | "unknown" | "rejected" | "conflict" | "verified";
export type ExecutionState =
  | Readonly<{ phase: "acknowledged" | "external-waiting" | "verified"; refresh?: "current" | "failed" }>
  | Readonly<{ phase: Exclude<ExecutionPhase, "acknowledged" | "external-waiting" | "verified">; refresh?: never }>;
type ExecutionCopy = Readonly<{ title: string; description: string; tone: "neutral" | "working" | "waiting" | "attention" | "danger" | "success" }>;
const executionCopy: Readonly<Record<ExecutionPhase, ExecutionCopy>> = {
  ready: { title:"Готово к выполнению", description:"Проверьте условия операции.", tone:"neutral" },
  working: { title:"Выполняем запрос", description:"Дождитесь ответа сервера.", tone:"working" },
  "preflight-failed": { title:"Не удалось подтвердить операцию", description:"Команда ещё не отправлена. Проверьте условия подтверждения.", tone:"attention" },
  acknowledged: { title:"Запрос принят", description:"Сервер подтвердил приём команды. Итоговое состояние зависит от операции.", tone:"neutral" },
  "external-waiting": { title:"Ожидаем подтверждения", description:"Запрос принят. Внешний сервис ещё не подтвердил результат.", tone:"waiting" },
  unknown: { title:"Проверьте результат", description:"Исход запроса не подтверждён. Не создавайте новую команду, пока результат не проверен.", tone:"waiting" },
  rejected: { title:"Операция отклонена", description:"Получено подтверждение отклонения этой операции.", tone:"danger" },
  conflict: { title:"Данные изменились", description:"Обновите объект и проверьте условия операции.", tone:"attention" },
  verified: { title:"Операция завершена", description:"Итоговое состояние подтверждено.", tone:"success" },
};
export function executionPresentation(state: ExecutionState): ExecutionCopy & { refreshWarning?: ExecutionCopy } {
  const main=executionCopy[state.phase];
  return state.refresh === "failed" ? {...main, refreshWarning:{
    title:"Не удалось обновить данные", description:"Обновите отображаемое состояние, не создавая повторную команду.", tone:"attention",
  }} : {...main};
}
