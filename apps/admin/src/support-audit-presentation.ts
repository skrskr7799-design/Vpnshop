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
