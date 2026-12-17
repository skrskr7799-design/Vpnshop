import { Button, Card } from "./index";

type OfferCardProps = { name: string; price: string; terms: string } & (
  { mode: "catalog"; salesClosed: boolean; disabled: boolean; onChoose: () => void } |
  { mode: "preview" }
);

/** One storefront composition; preview has no selection callback. */
export function OfferCard(props: OfferCardProps) {
  return <Card className="mzt-panel mzt-offer" data-offer-card={props.mode}>
    <header><h2>{props.name}</h2></header>
    <p className="mzt-price">{props.price}</p>
    <p className="mz-muted">{props.terms}</p>
    {props.mode === "preview" ? <Button variant="secondary" block type="button" disabled>Выбрать</Button> :
      props.salesClosed ? <p className="mz-muted">Покупка временно недоступна</p> :
      <Button variant="secondary" block type="button" disabled={props.disabled} onClick={props.onChoose}>Выбрать</Button>}
  </Card>;
}
