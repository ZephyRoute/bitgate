import { chainNow } from "../lib/clock";
import { CONFIG } from "../config";
import { fmtPct, fmtSats, fmtToken, fmtUsd, shortAddr, usdPerBtc } from "../lib/format";
import { offerRisk } from "../lib/offerSafety";
import { offerState, takeableAmount } from "../lib/offerState";
import { allOffers, allTrades, escrowSpv, type Offer, type Trade } from "../lib/stellar";
import { Badge, ExtLink, Notice, Spinner, Stat, VsMarket, errorText } from "./components";
import { GuestButton } from "./Guest";
import { useChain, useLang, usePoll, useWallet } from "./state";

export function TradeStatusBadge({ trade, now }: { trade: Trade; now: number }) {
  const { t } = useLang();
  if (trade.status === "Settled") return <Badge kind="ok">{t("Liquidado", "Settled")}</Badge>;
  if (trade.status === "Expired") return <Badge kind="fail">{t("Vencido", "Expired")}</Badge>;
  if (now > trade.deadline)
    return (
      <span title={t("La ventana terminó; cualquiera puede cerrarlo y la oferta se libera.", "The window ended; anyone can close it and the offer frees up.")}>
        <Badge kind="closed">{t("Vencido, sin cerrar", "Lapsed, not closed")}</Badge>
      </span>
    );
  return <Badge kind="busy">{t("Esperando BTC", "Awaiting BTC")}</Badge>;
}

export function Market() {
  const { t, lang } = useLang();
  const { address } = useWallet();
  const { oracle } = useChain();
  const offers = usePoll(allOffers, 20_000, []);
  const trades = usePoll(allTrades, 20_000, []);
  const spv = usePoll(escrowSpv, 300_000, []);
  const spvId = spv.data ?? CONFIG.spvId;
  const now = chainNow();

  const all = offers.data ?? [];
  // Only offers a buyer can take safely: USDC, a window that fits the confirmations, and a
  // segwit script no other live offer shares, from a seller who has only traded USDC.
  const tradeList = trades.data ?? [];
  const list = all.filter((o) => offerRisk(o, all, tradeList) === null);
  const tradeById = new Map(tradeList.map((tr) => [tr.id, tr]));
  const activeOf = (o: Offer) => (o.activeTrade != null ? tradeById.get(o.activeTrade) : undefined);
  const stateOf = (o: Offer) => offerState(o, activeOf(o), now);
  const priceOrder = (a: Offer, b: Offer) => (a.satsPerToken > b.satsPerToken ? -1 : a.satsPerToken < b.satsPerToken ? 1 : 0);
  // Open offers first, best price for the buyer first (more sats per USDC means a cheaper BTC).
  const openList = list.filter((o) => stateOf(o) === "open").sort(priceOrder);
  const busyList = list.filter((o) => stateOf(o) === "busy");
  const closedList = list.filter((o) => stateOf(o) === "closed");
  const open = [...openList, ...busyList];
  const locked = list.reduce((sum, o) => sum + takeableAmount(o, activeOf(o), now), 0n);
  const settled = tradeList.filter((tr) => tr.status === "Settled");
  const volume = settled.reduce((sum, tr) => sum + tr.amount, 0n);
  const makerOf = new Map(all.map((o) => [o.id, o.maker]));
  const mine = address
    ? tradeList.filter((tr) => tr.taker === address || makerOf.get(tr.offerId) === address)
    : [];

  return (
    <>
      <section className="hero">
        <h1>
          {t("Cambia Bitcoin por USDC,", "Trade Bitcoin for USDC,")}{" "}
          <em>{t("sin confiar en la otra parte.", "without trusting the other side.")}</em>
        </h1>
        <p className="lede">
          {t(
            "El vendedor deja sus USDC bloqueados en un contrato. Tú le pagas BTC directo a su dirección. Cuando la red Bitcoin confirma tu pago, el contrato te entrega los USDC. Nadie envía primero a ciegas.",
            "The seller locks their USDC in a contract. You pay BTC straight to their address. Once the Bitcoin network confirms your payment, the contract hands you the USDC. Nobody sends first on blind faith.",
          )}
        </p>
        {!address && (
          <p className="muted small">
            {t(
              "Pruébalo en 3 minutos sin instalar nada: creamos una cuenta de Stellar testnet y una wallet de Bitcoin signet en tu navegador.",
              "Try it in 3 minutes without installing anything: we create a Stellar testnet account and a Bitcoin signet wallet in your browser.",
            )}
          </p>
        )}
        <div className="hero-actions">
          {!address && <GuestButton />}
          <a className={`btn ${address ? "btn-primary" : "btn-secondary"}`} href="#/new">
            {t("Vender USDC por BTC", "Sell USDC for BTC")}
          </a>
          <a className="btn btn-secondary" href="#/how">
            {t("Cómo funciona", "How it works")}
          </a>
        </div>
        <p className="muted small hero-tech">
          {t(
            "Un contrato de Soroban en Stellar guarda el USDC y el light client de Writz prueba el pago de Bitcoin en Stellar. Sin bridge, sin custodio, sin BTC envuelto.",
            "A Soroban contract on Stellar holds the USDC and the Writz light client proves the Bitcoin payment on Stellar. No bridge, no custodian, no wrapped BTC.",
          )}{" "}
          <a href="#/how/trust">{t("En qué se confía", "What you trust")}</a>
        </p>
      </section>

      <section className="stats">
        <Stat label={t("Ofertas activas", "Active offers")} value={offers.data ? open.length : "…"} />
        <Stat label={t("USDC disponible", "USDC available")} value={offers.data ? fmtToken(locked) : "…"} />
        <Stat
          label={t("Trades liquidados", "Trades settled")}
          value={trades.data ? settled.length : "…"}
          hint={trades.data ? `${fmtToken(volume)} USDC` : undefined}
        />
        <Stat
          label={t("Referencia BTC/USD (Reflector testnet)", "BTC/USD reference (Reflector testnet)")}
          value={oracle ? fmtUsd(oracle.usdPerBtc) : "…"}
          hint={t("solo para comparar ofertas de prueba", "only to compare test offers")}
        />
      </section>

      {mine.length > 0 && (
        <section>
          <h2>{t("Tu actividad", "Your activity")}</h2>
          <TradeTable trades={mine} now={now} />
        </section>
      )}

      <section>
        <div className="section-head">
          <h2>{t("Ofertas", "Offers")}</h2>
          {offers.loading && !offers.data && <Spinner />}
        </div>
        {offers.error != null && <Notice kind="error">{errorText(offers.error, lang)}</Notice>}
        {offers.data && list.length === 0 && (
          <Notice>{t("Aún no hay ofertas. Crea la primera.", "No offers yet. Create the first one.")}</Notice>
        )}
        {offers.data && list.length > 0 && open.length === 0 && (
          <Notice>{t("No hay ofertas abiertas ahora. Publica una o vuelve más tarde.", "No open offers right now. Post one or come back later.")}</Notice>
        )}
        <div className="offer-grid">
          {open.map((o) => (
            <OfferCard key={String(o.id)} offer={o} active={activeOf(o)} now={now} oracleUsd={oracle?.usdPerBtc ?? null} />
          ))}
        </div>
        {closedList.length > 0 && (
          <details className="closed-offers">
            <summary>
              {t("Ofertas cerradas", "Closed offers")} ({closedList.length})
            </summary>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>{t("Oferta", "Offer")}</th>
                    <th>{t("Precio", "Price")}</th>
                    <th>{t("Vendedor", "Seller")}</th>
                    <th>{t("Estado", "Status")}</th>
                  </tr>
                </thead>
                <tbody>
                  {closedList.map((o) => (
                    <tr key={String(o.id)} onClick={() => (location.hash = `#/offer/${o.id}`)} className="clickable">
                      <td>
                        <a href={`#/offer/${o.id}`}>#{String(o.id)}</a>
                      </td>
                      <td className="num">{fmtUsd(usdPerBtc(o.satsPerToken))} / BTC</td>
                      <td className="mono">{shortAddr(o.maker)}</td>
                      <td>
                        <Badge kind="closed">{o.cancelled ? t("Cancelada", "Cancelled") : t("Agotada", "Sold out")}</Badge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
        )}
      </section>

      {tradeList.length > 0 && (
        <section>
          <h2>{t("Trades recientes", "Recent trades")}</h2>
          <TradeTable trades={tradeList.slice(0, 12)} now={now} />
        </section>
      )}

      <section className="proof-strip">
        <div>
          <strong>{t("Contrato verificable", "Verifiable contract")}</strong>
          <ExtLink href={CONFIG.explorer.stellarContract(CONFIG.escrowId)}>
            <span className="mono">{CONFIG.escrowId.slice(0, 10)}…</span>
          </ExtLink>
        </div>
        <div>
          <strong>Writz bitcoin-spv</strong>
          <ExtLink href={CONFIG.explorer.stellarContract(spvId)}>
            <span className="mono">{spvId.slice(0, 10)}…</span>
          </ExtLink>
        </div>
        <div>
          <strong>{t("Código abierto", "Open source")}</strong>
          <ExtLink href={CONFIG.repo}>GitHub</ExtLink>
        </div>
      </section>
    </>
  );
}

function OfferCard({ offer, active, now, oracleUsd }: { offer: Offer; active: Trade | undefined; now: number; oracleUsd: number | null }) {
  const { t } = useLang();
  const state = offerState(offer, active, now);
  const price = usdPerBtc(offer.satsPerToken);
  return (
    <a className={`offer-card offer-${state}`} href={`#/offer/${offer.id}`}>
      <div className="offer-top">
        <span className="offer-id">#{String(offer.id)}</span>
        {state === "open" && <Badge kind="open">{t("Abierta", "Open")}</Badge>}
        {state === "busy" && <Badge kind="busy">{t("Reservada", "Reserved")}</Badge>}
        {state === "closed" && <Badge kind="closed">{offer.cancelled ? t("Cancelada", "Cancelled") : t("Agotada", "Sold out")}</Badge>}
      </div>
      <div className="offer-price">
        {fmtUsd(price)}
        <span className="unit">/ BTC</span>
      </div>
      <div className="offer-sub">
        <span className="nowrap">
          {fmtSats(Number(offer.satsPerToken))} sats {t("por USDC", "per USDC")}
        </span>
        {oracleUsd && (
          <span className="premium">
            <VsMarket price={price} market={oracleUsd} />
          </span>
        )}
      </div>
      <dl className="offer-facts">
        <div>
          {state === "busy" && active ? (
            <>
              <dt>{t("Reservado", "Reserved")}</dt>
              <dd>{fmtToken(active.amount)} USDC</dd>
            </>
          ) : (
            <>
              <dt>{t("Disponible", "Available")}</dt>
              <dd>{fmtToken(takeableAmount(offer, active, now))} USDC</dd>
            </>
          )}
        </div>
        <div>
          <dt>{t("Mínimo", "Minimum")}</dt>
          <dd>{fmtToken(offer.minFill)} USDC</dd>
        </div>
        <div>
          <dt>{t("Confirmaciones", "Confirmations")}</dt>
          <dd>{offer.minConfirmations}</dd>
        </div>
        <div>
          <dt>{t("Bono", "Bond")}</dt>
          <dd>{fmtPct(offer.bondBps)}</dd>
        </div>
      </dl>
      <div className="offer-maker">
        {t("Vendedor", "Seller")} <span className="mono">{offer.maker.slice(0, 4)}…{offer.maker.slice(-4)}</span>
      </div>
    </a>
  );
}

function TradeTable({ trades, now }: { trades: Trade[]; now: number }) {
  const { t } = useLang();
  return (
    <div className="table-wrap">
      <table className="trades-table">
        <colgroup>
          <col className="c-id" />
          <col className="c-id" />
          <col className="c-num" />
          <col className="c-num" />
          <col />
          <col className="c-status" />
        </colgroup>
        <thead>
          <tr>
            <th>Trade</th>
            <th>{t("Oferta", "Offer")}</th>
            <th className="num">USDC</th>
            <th className="num">BTC</th>
            <th>{t("Comprador", "Buyer")}</th>
            <th>{t("Estado", "Status")}</th>
          </tr>
        </thead>
        <tbody>
          {trades.map((tr) => (
            <tr key={String(tr.id)} onClick={() => (location.hash = `#/trade/${tr.id}`)} className="clickable">
              <td>
                <a href={`#/trade/${tr.id}`}>#{String(tr.id)}</a>
              </td>
              <td>#{String(tr.offerId)}</td>
              <td className="num">{fmtToken(tr.amount)}</td>
              <td className="num">{fmtSats(tr.satsPaid ?? tr.satsDue)} sats</td>
              <td>
                <span className="mono muted" title={tr.taker}>
                  {shortAddr(tr.taker)}
                </span>
              </td>
              <td>
                <TradeStatusBadge trade={tr} now={now} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
