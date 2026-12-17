import { ActionRail, Button } from "@vpn/ui";
import { replyTemplates, appendReplyTemplate,replyLimit } from "./support-audit-presentation";
import "./support-audit.css";

/** Pure draft editing in the existing command form; no second composer or send path. */
export function QuickReplies({value,onChange,disabled}:{
  value:string;onChange:(value:string)=>void;disabled:boolean;
}) {
  return <section className="admin-quick-replies" aria-label="Быстрые ответы">
    <p className="admin-meta">Шаблоны добавляются в черновик. Текст можно изменить перед отправкой.</p>
    <ActionRail label="Вставить быстрый ответ" appearance="individual">
      {replyTemplates.map(template=><Button key={template.id} type="button" variant="secondary"
        disabled={disabled || appendReplyTemplate(value,template.text)===null}
        onClick={event=>{
          const next=appendReplyTemplate(value,template.text);
          if(disabled || next===null)return;
          onChange(next);
          const field=event.currentTarget.form?.elements.namedItem("publicReply");
          if(field instanceof HTMLTextAreaElement)field.focus({preventScroll:true});
        }}>{template.label}</Button>)}
    </ActionRail>
    <p className="admin-meta">{value.length} / {replyLimit} символов</p>
  </section>;
}
