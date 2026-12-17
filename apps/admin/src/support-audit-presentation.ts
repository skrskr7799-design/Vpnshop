/** Neutral phrases never assert an unverified operation result. */
export const replyTemplates = [
  {id:"greeting",label:"Приветствие",text:"Здравствуйте! Спасибо, что написали."},
  {id:"access",label:"Ссылка подписки",text:"Проверьте данные для подключения в личном кабинете."},
  {id:"devices",label:"Лимит устройств",text:"Проверьте лимит зарегистрированных устройств в разделе «Подключение»."},
  {id:"thanks",label:"Благодарность",text:"Спасибо за обращение! Если останутся вопросы, напишите нам."},
] as const;
export const replyLimit=2000;
/** Append intact text; never truncate the operator's draft or the chosen template. */
export function appendReplyTemplate(draft:string,template:string): string|null {
  if (!template.trim()) return null;
  const joined=draft+(draft && !/\s$/.test(draft)?" ":"")+template;
  return joined.length<=replyLimit ? joined : null;
}

type Comparison={label:string;prior:string;next:string;state:"changed"|"unchanged"};
const roles:Record<string,string>={OWNER:"Владелец",ADMIN:"Администратор",SUPPORT:"Поддержка"};
const states:Record<string,string>={ACTIVE:"Активен",BLOCKED:"Заблокирован",DEACTIVATED:"Деактивирован"};
function known(map:Record<string,string>,value:unknown):string|null {
  return typeof value==="string"&&Object.hasOwn(map,value) ? map[value]??null : null;
}
/** /audit/:id exposes normalized command result, not a general before/after snapshot.
 * Only reviewed staff commands provide both values. Never reconstruct history. */
export function recordedAuditChange(row:Record<string,unknown>): Comparison|null {
  if(row.outcome!=="SUCCEEDED"||typeof row.entityId!=="string"||!row.delta||typeof row.delta!=="object"||Array.isArray(row.delta))return null;
  const delta=row.delta as Record<string,unknown>;
  if(row.action==="staff.role" && delta.userId===row.entityId){
    const prior=known(roles,delta.before),next=known(roles,delta.after);
    if(prior && next)return {label:"Роль сотрудника",prior,next,state:prior===next?"unchanged":"changed"};
  }
  if(row.action==="staff.status" && delta.id===row.entityId){
    const prior=known(states,delta.before),next=known(states,delta.status);
    if(prior&&next)return {label:"Состояние сотрудника",prior,next,state:prior===next?"unchanged":"changed"};
  }
  return null;
}
