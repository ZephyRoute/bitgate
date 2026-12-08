import { useState, type ReactNode } from "react";
import { CONFIG } from "../config";
import { scriptToAddress } from "../lib/bitcoin";
import { fmtBtc, fmtDuration, fmtPct, fmtSats, fmtToken, fmtUsd, parseToken, usdPerBtc } from "../lib/format";
import { addressTxs } from "../lib/esplora";
import { unclaimedFreshPayment } from "../lib/payment";
import { bestTip, cancelOffer, getFeeBps, getOffer, getReputation, getTrade, offersForSafety, takeOffer, tradeForTxid, type Offer, type Trade } from "../lib/stellar";
import { AccountLink, ActionButton, Badge, Countdown, ExtLink, Notice, Row, Spinner, VsMarket, errorText } from "./components";
import { ShareOffer } from "./Guest";
import { hasLapsedReservation, offerState, takeableAmount } from "../lib/offerState";
import { offerRisk } from "../lib/offerSafety";
import { isLightClientStale, lagAllowsReservation, lightClientLag } from "../lib/lightClient";
import { ReadyGate } from "./Onboarding";
import { go, useChain, useLang, usePoll, useWallet } from "./state";

/** Satoshis owed for `amount`, rounded up exactly as the contract does. */
function satsFor(offer: Offer, amount: bigint): number {
  return Number((amount * offer.satsPerToken + offer.unit - 1n) / offer.unit);
}

export function OfferPage({ id }: { id: bigint }) {
  const { t, lang } = useLang();
  const { address } = useWallet();
  const { oracle } = useChain();
  const offer = usePoll(() => getOffer(id), 15_000, [String(id)]);
  const reputation = usePoll(async () => (offer.data ? getReputation(offer.data.maker) : null), 0, [offer.data?.maker]);
  const active = usePoll(
    async () => (offer.data?.activeTrade != null ? getTrade(offer.data.activeTrade) : null),
    15_000,
    [String(offer.data?.activeTrade)],
  );
  // Every offer, to refuse a reservation on a script another live offer shares (threat A1) or from a
  // seller who has traded other tokens.
  const offers = usePoll(offersForSafety, 60_000, []);

  if (offer.error) return <Notice kind="error">{errorText(offer.error, lang)}</Notice>;
  if (!offer.data) return <Spinner />;
  const o = offer.data;
  const state = offerState(o, active.data);
  const lapsed = hasLapsedReservation(o, active.data);
  // What a buyer can take now: a lapsed reservation's USDC returns to the offer on the next take.
  const available = takeableAmount(o, active.data);
  const btcAddress = scriptToAddress(o.btcScript);
  const price = usdPerBtc(o.satsPerToken);
  const isMaker = address === o.maker;
  const rep = reputation.data;
  const risk = offerRisk(o, offers.data?.offers, offers.data?.trades);

  return (
    <div className="page-grid">
      <section className="panel">
        <div className="panel-head">
          <h1>
            {t("Oferta", "Offer")} #{String(o.id)}
          </h1>
          {state === "open" && <Badge kind="open">{t("Abierta", "Open")}</Badge>}
          {state === "busy" && <Badge kind="busy">{t("Reservada", "Reserved")}</Badge>}
          {state === "closed" && <Badge kind="closed">{o.cancelled ? t("Cancelada", "Cancelled") : t("Agotada", "Sold out")}</Badge>}
        </div>

        <div className="big-price">
          {fmtToken(available)} <span className="unit">USDC</span>
        </div>
        <p className="offer-cost">
          {state === "closed" ? (
            <>
              {fmtSats(Number(o.satsPerToken))} sats {t("por cada USDC", "per USDC")}
            </>
          ) : o.minFill < available ? (
            <>
              {t("por", "for")} {fmtSats(satsFor(o, available))} sats · {t("desde", "from")} {fmtSats(satsFor(o, o.minFill))} sats{" "}
              ({t("compra mínima de", "minimum")} {fmtToken(o.minFill)} USDC)
            </>
          ) : (
            <>
              {t("por", "for")} {fmtSats(satsFor(o, available))} sats
            </>
          )}
        </p>
        <p className="muted">
          {fmtSats(Number(o.satsPerToken))} sats {t("por USDC", "per USDC")} · {fmtUsd(price)} / BTC
          {oracle && (
            <>
              {", "}
              <VsMarket price={price} market={oracle.usdPerBtc} /> ({t("Reflector", "Reflector")}: {fmtUsd(oracle.usdPerBtc)})
            </>
          )}
        </p>

        {state === "open" && <ShareOffer offer={o} />}

        <dl className="facts">
          <Row label={t("Disponible", "Available")}>{fmtToken(available)} USDC</Row>
          <Row label={t("Vendido", "Sold")}>{fmtToken(o.filled)} USDC</Row>
          <Row label={t("Compra mínima", "Minimum fill")}>{fmtToken(o.minFill)} USDC</Row>
          <Row label={t("Confirmaciones BTC", "BTC confirmations")}>{o.minConfirmations}</Row>
          <Row label={t("Ventana para pagar", "Time to pay")}>{fmtDuration(o.windowSecs)}</Row>
          <Row label={t("Bono del comprador", "Buyer bond")}>{fmtPct(o.bondBps)}</Row>
          <Row label={t("Vendedor", "Seller")}>
            <AccountLink address={o.maker} />
          </Row>
          <Row label={t("Cobra en", "Gets paid at")}>
            {btcAddress ? (
              <ExtLink href={CONFIG.explorer.btcAddress(btcAddress)}>
                <span className="mono break">{btcAddress}</span>
              </ExtLink>
            ) : (
              <span className="mono break">{o.btcScript}</span>
            )}
          </Row>
          {rep && (
            <Row label={t("Reputación on-chain", "On-chain reputation")}>
              {rep.settledAsMaker} {rep.settledAsMaker === 1 ? t("venta", "sale") : t("ventas", "sales")} · {rep.settledAsTaker}{" "}
              {rep.settledAsTaker === 1 ? t("compra", "buy") : t("compras", "buys")} · {fmtToken(rep.volume)} USDC
              {rep.expiredAsTaker > 0 && (
                <>
                  {" "}
                  · {rep.expiredAsTaker} {t("reservas vencidas", "lapsed reservations")}
                </>
              )}
            </Row>
          )}
        </dl>

        {isMaker && !o.cancelled && (
          <div className="maker-tools">
            <ActionButton kind="danger" onRun={() => cancelOffer(address!, o.id).then(offer.reload)}>
              {t("Cancelar oferta y retirar", "Cancel offer and withdraw")} {fmtToken(o.remaining)} USDC
            </ActionButton>
            <p className="muted small">
              {t(
                "Una reserva abierta sigue siendo válida: su comprador aún puede liquidar.",
                "An open reservation stays valid: its buyer can still settle.",
              )}
            </p>
          </div>
        )}
      </section>

      <section className="panel">
        {state === "busy" && active.data && (
          <>
            <h2>{t("Reservada por otro comprador", "Reserved by another buyer")}</h2>
            <p>
              {t("El trade", "Trade")} <a href={`#/trade/${active.data.id}`}>#{String(active.data.id)}</a>{" "}
              {t("la tiene reservada. Se libera en", "holds it. It frees up in")} <Countdown deadline={active.data.deadline} />.
            </p>
            <p className="muted small">
              {t(
                "Un pago en Bitcoin solo puede ser para el trade que tiene la reserva. Cuando vence, cualquiera puede reservar de nuevo y el bono del comprador va al vendedor.",
                "A Bitcoin payment can only be for the trade holding the reservation. When it lapses anyone can reserve again, and the buyer's bond goes to the seller.",
              )}
            </p>
          </>
        )}
        {state === "closed" && <Notice>{t("Esta oferta ya no acepta compras.", "This offer no longer accepts buys.")}</Notice>}
        {state === "open" && !isMaker && risk === "token" && (
          <Notice kind="error">
            {t(
              "Esta oferta no vende USDC de Circle sino otro token. BitGate no permite reservarla.",
              "This offer does not sell Circle USDC but another token. BitGate does not let you reserve it.",
            )}
          </Notice>
        )}
        {state === "open" && !isMaker && risk === "window" && (
          <Notice kind="error">
            {t(
              `La ventana para pagar (${fmtDuration(o.windowSecs)}) es muy corta para ${o.minConfirmations} confirmaciones: el pago no alcanzaría a probarse y perderías los sats y el bono. BitGate no permite reservarla.`,
              `The window to pay (${fmtDuration(o.windowSecs)}) is too short for ${o.minConfirmations} confirmations: the payment could not be proven in time and you would lose the sats and the bond. BitGate does not let you reserve it.`,
            )}
          </Notice>
        )}
        {state === "open" && !isMaker && risk === "script" && (
          <Notice kind="error">
            {t(
              "La dirección Bitcoin de esta oferta no es de un tipo que BitGate pueda mostrar, pagar ni vigilar. No podrías probar tu pago, así que BitGate no permite reservarla.",
              "This offer's Bitcoin address is not a type BitGate can show, pay or watch. You could not prove your payment, so BitGate does not let you reserve it.",
            )}
          </Notice>
        )}
        {state === "open" && !isMaker && risk === "shared" && (
          <Notice kind="error">
            {t(
              "Otra oferta abierta recibe pagos en la misma dirección Bitcoin. Un pago tuyo podría liquidar el trade de la otra oferta, así que BitGate no permite reservarla.",
              "Another open offer receives payments at the same Bitcoin address. Your payment could settle the other offer's trade, so BitGate does not let you reserve it.",
            )}
          </Notice>
        )}
        {state === "open" && !isMaker && risk === "maker" && (
          <Notice kind="error">
            {t(
              "Quien vende ha operado en este contrato con otro token, y eso podría impedir que liberes tu compra después de pagar. BitGate no permite reservar esta oferta.",
              "This seller has traded another token on this contract, which could stop you from releasing your purchase after paying. BitGate does not let you reserve this offer.",
            )}
          </Notice>
        )}
        {state === "open" && !isMaker && risk === null && !offers.data && (offers.error ? <Notice kind="error">{errorText(offers.error, lang)}</Notice> : <Spinner />)}
        {state === "open" && !isMaker && risk === null && offers.data && (
          <SafeToTake lapsedTrade={lapsed ? (active.data ?? null) : null} script={o.btcScript} address={btcAddress}>
            <TakePanel offer={{ ...o, remaining: available }} />
          </SafeToTake>
        )}
        {state === "open" && isMaker && (
          <Notice>{t("Esta es tu oferta. Compártela con compradores.", "This is your offer. Share it with buyers.")}</Notice>
        )}
      </section>
    </div>
  );
}

/**
 * Shows the take panel only once no unused payment to the offer's address would count for a new
 * reservation (see `unclaimedFreshPayment`): a late payment for an earlier trade, expired or not,
 * would otherwise settle the next buyer's trade. Fails closed while the check cannot run.
 */
function SafeToTake({
  lapsedTrade,
  script,
  address,
  children,
}: {
  lapsedTrade: Trade | null;
  script: string;
  address: string | null;
  children: ReactNode;
}) {
  const { t, lang } = useLang();
  const { lightClientTip } = useChain();
  const late = usePoll(
    async () =>
      address && lightClientTip != null
        ? unclaimedFreshPayment(await addressTxs(address), script, lightClientTip, tradeForTxid)
        : undefined,
    30_000,
    [address, lightClientTip],
  );
  if (late.error && late.data === undefined) return <Notice kind="error">{errorText(late.error, lang)}</Notice>;
  if (lightClientTip == null)
    return (
      <p className="field-hint">
        {t("Esperando la altura del light client para comprobar pagos sin usar…", "Waiting for the light client height to check for unused payments…")}
      </p>
    );
  if (late.data === undefined) return <Spinner />;
  if (late.data) {
    return (
      <Notice kind="error">
        {t(
          "Hay un pago a la dirección de esta oferta que no liquidó ningún trade y contaría para una reserva nueva. Podría ser el pago tardío de una reserva anterior, así que BitGate no permite reservar hasta que se aclare.",
          "There is a payment to this offer's address that settled no trade and would count for a new reservation. It may be the late payment of an earlier reservation, so BitGate does not let you reserve until it is cleared up.",
        )}
      </Notice>
    );
  }
  if (!lapsedTrade) return <>{children}</>;
  return (
    <>
      <Notice>
        {t(
          `La reserva anterior (trade #${lapsedTrade.id}) venció sin pago. Al reservar, se cierra sola y su bono va al vendedor.`,
          `The previous reservation (trade #${lapsedTrade.id}) ended unpaid. Reserving closes it automatically and its bond goes to the seller.`,
        )}
      </Notice>
      {children}
    </>
  );
}

function TakePanel({ offer }: { offer: Offer }) {
  const { t } = useLang();
  const btcAddress = scriptToAddress(offer.btcScript);
  const { address, refreshAccount } = useWallet();
  const fee = usePoll(getFeeBps, 0, []);
  const { lightClientTip, signetTip } = useChain();
  const lag = lightClientLag(lightClientTip, signetTip);
  const lightClientStale = isLightClientStale(lag);
  const lagUnknown = !lightClientStale && !lagAllowsReservation(lag);
  // Start at 10 USDC, kept within the offer's limits.
  const clamp = (v: bigint) => (v < offer.minFill ? offer.minFill : v > offer.remaining ? offer.remaining : v);
  const [input, setInput] = useState(() => fmtToken(clamp(10n * offer.unit)).replace(/,/g, ""));

  const amount = parseToken(input);
  const tooSmall = amount != null && amount < offer.minFill && amount !== offer.remaining;
  const tooBig = amount != null && amount > offer.remaining;
  const valid = amount != null && amount > 0n && !tooSmall && !tooBig;
  const sats = valid ? satsFor(offer, amount) : 0;
  const bond = valid ? (amount * BigInt(offer.bondBps)) / 10_000n : 0n;
  const feeBps = fee.data ?? 0;
  const feeAmount = valid ? (amount * BigInt(feeBps)) / 10_000n : 0n;

  return (
    <>
      <h2>{t("Comprar USDC con BTC", "Buy USDC with BTC")}</h2>
      <label className="field">
        <span>{t("USDC que quieres", "USDC you want")}</span>
        <div className="input-unit">
          <input inputMode="decimal" value={input} onChange={(e) => setInput(e.target.value)} />
          <span>USDC</span>
        </div>
        <span className="field-hint">
          {t("Entre", "Between")} {fmtToken(offer.minFill)} {t("y", "and")} {fmtToken(offer.remaining)}
          <button type="button" className="link" onClick={() => setInput(fmtToken(offer.remaining).replace(/,/g, ""))}>
            {t("máximo", "max")}
          </button>
        </span>
      </label>

      {tooSmall && <Notice kind="warn">{t("Por debajo del mínimo de la oferta.", "Below the offer's minimum.")}</Notice>}
      {tooBig && <Notice kind="warn">{t("Más de lo disponible.", "More than available.")}</Notice>}

      {valid && (
        <dl className="facts summary">
          <Row label={t("Pagas en Bitcoin", "You pay on Bitcoin")}>
            <strong>{fmtSats(sats)} sats</strong> <span className="muted">({fmtBtc(sats)} BTC)</span>
          </Row>
          <Row label={t("Bono ahora (vuelve si liberas a tiempo)", "Bond now (back if you release in time)")}>{fmtToken(bond)} USDC</Row>
          <Row label={t("Comisión del protocolo", "Protocol fee")}>
            {fmtToken(feeAmount)} USDC <span className="muted">({fmtPct(feeBps)})</span>
          </Row>
          <Row label={t("Recibes al liquidar", "You receive on settlement")}>
            <strong>{fmtToken(amount - feeAmount + bond)} USDC</strong>{" "}
            <span className="muted small">
              ({fmtToken(amount)} + {fmtToken(bond)} {t("de bono", "bond")} − {fmtToken(feeAmount)} {t("de comisión", "fee")})
            </span>
          </Row>
        </dl>
      )}
      {valid && (
        <p className="muted small">
          {t(
            `Si la ventana de ${fmtDuration(offer.windowSecs)} termina antes de que pulses Liberar, el vendedor se queda con el bono y con los sats que hayas enviado. La comisión es la vigente al liberar (máximo 1%).`,
            `If the ${fmtDuration(offer.windowSecs)} window ends before you press Release, the seller keeps the bond and any sats you sent. The fee is the one in force at release (1% at most).`,
          )}
        </p>
      )}

      {lightClientStale && (
        <Notice kind="warn">
          {t(
            `El light client va ${lag} bloques atrás de signet. Mientras no se ponga al día, un pago no se puede probar y la reserva vencería: perderías los sats y el bono. Las reservas nuevas están pausadas.`,
            `The light client is ${lag} blocks behind signet. Until it catches up, a payment cannot be proven and the reservation would expire: you would lose the sats and the bond. New reservations are paused.`,
          )}
        </Notice>
      )}
      {lagUnknown && (
        <p className="field-hint">
          {t(
            "Comprobando que el light client esté al día con signet antes de permitir la reserva…",
            "Checking that the light client is caught up with signet before allowing the reservation…",
          )}
        </p>
      )}

      <h3 className="mini-steps-title">{t("Qué pasa al reservar", "What happens when you reserve")}</h3>
      <ol className="mini-steps">
        <li>
          {t(
            `Reservas ${valid ? fmtToken(amount) : "el monto"} USDC y bloqueas el bono. Tienes ${fmtDuration(offer.windowSecs)} para pagar.`,
            `You reserve ${valid ? fmtToken(amount) : "the amount"} USDC and lock the bond. You have ${fmtDuration(offer.windowSecs)} to pay.`,
          )}
        </li>
        <li>
          {t(
            `Pagas los sats a la dirección del vendedor desde cualquier wallet de signet.`,
            `You pay the sats to the seller's address from any signet wallet.`,
          )}
        </li>
        <li>
          {t(
            `Con ${offer.minConfirmations} confirmación(es), el light client de Writz lo prueba en Stellar.`,
            `After ${offer.minConfirmations} confirmation(s), the Writz light client proves it on Stellar.`,
          )}
        </li>
        <li>
          {t(
            "Vuelves a la página del trade y pulsas \"Liberar\" antes de que termine el plazo: el escrow te entrega el USDC y el bono.",
            "You come back to the trade page and press \"Release\" before time runs out: the escrow hands you the USDC and your bond.",
          )}
        </li>
      </ol>

      <ReadyGate needUsdc={bond}>
        <ActionButton
          disabled={!valid || !lagAllowsReservation(lag)}
          onRun={async () => {
            // Check the offer again on fresh data: a duplicate address or a trade in another token
            // could have appeared since the page loaded.
            const fresh = await offersForSafety();
            const current = fresh.offers.find((o) => o.id === offer.id);
            const tip = (await bestTip())?.height;
            const late =
              btcAddress && tip != null
                ? await unclaimedFreshPayment(await addressTxs(btcAddress), offer.btcScript, tip, tradeForTxid)
                : undefined;
            if (late === undefined) {
              throw new Error(
                t(
                  "No se pudo confirmar que no haya un pago sin usar a la dirección de esta oferta. Vuelve a intentar en un momento.",
                  "Could not confirm there is no unused payment to this offer's address. Try again in a moment.",
                ),
              );
            }
            if (late) {
              throw new Error(
                t(
                  "Apareció un pago sin usar a la dirección de esta oferta que contaría para tu reserva. BitGate no permite reservar hasta que se aclare.",
                  "An unused payment to this offer's address appeared that would count for your reservation. BitGate does not let you reserve until it is cleared up.",
                ),
              );
            }
            if (!current || offerRisk(current, fresh.offers, fresh.trades) !== null) {
              throw new Error(
                t(
                  "Esta oferta ya no es segura para reservar. Recarga la página para ver el motivo.",
                  "This offer is no longer safe to reserve. Reload the page to see why.",
                ),
              );
            }
            const { tradeId } = await takeOffer(address!, offer.id, amount!);
            await refreshAccount();
            go(`/trade/${tradeId}`);
          }}
        >
          {t("Reservar y obtener instrucciones de pago", "Reserve and get payment instructions")}
        </ActionButton>
      </ReadyGate>

    </>
  );
}
