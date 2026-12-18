import { chainNow } from "../lib/clock";
import { useCallback, useEffect, useState } from "react";
import { CONFIG } from "../config";
import { bip21, isTxid, outputValue, reverseHex, scriptToAddress } from "../lib/bitcoin";
import { addressTxs, txHex, txStatus } from "../lib/esplora";
import { fmtBtc, fmtSats, fmtToken, shortAddr } from "../lib/format";
import { manualPaymentProblem, pickPayment, type Payment } from "../lib/payment";
import { makerTradedOtherTokens, sharesScript } from "../lib/offerSafety";
import { ProofNotReady, getProof, type Proof } from "../lib/proof";
import {
  claimTrade,
  dryRunClaim,
  expireTrade,
  getFeeBps,
  getOffer,
  getTrade,
  offersForSafety,
  tradeForTxid,
  verifyWithWritz,
  type Offer,
  type SpvVerification,
  type Trade,
} from "../lib/stellar";
import {
  AccountLink,
  ActionButton,
  CopyButton,
  Countdown,
  ExtLink,
  Notice,
  QrCode,
  Row,
  Spinner,
  Step,
  errorText,
  type StepState,
} from "./components";
import { hasXverse, payFromXverse } from "../lib/xverse";
import { GuestPay } from "./Guest";
import { TradeStatusBadge } from "./Market";
import { useChain, useLang, useNow, usePoll, useWallet } from "./state";

/** Payments to the offer's script the escrow would accept for this trade. */
async function findPayment(address: string, script: string, trade: Trade): Promise<Payment | null> {
  return pickPayment(await addressTxs(address), script, trade, tradeForTxid);
}

/** A payment the user names by txid, checked the same way. */
async function paymentFromTxid(txid: string, script: string, trade: Trade): Promise<Payment> {
  if (!isTxid(txid)) throw new Error("InvalidTxid");
  const [status, hex, owner] = await Promise.all([txStatus(txid), txHex(txid), tradeForTxid(txid)]);
  const sats = outputValue(hex, script);
  if (sats == null) throw new Error("OutputNotFound");
  if (owner != null && owner !== trade.id) throw new Error("TxidAlreadyUsed");
  const payment = { txid, sats, height: status.confirmed ? (status.block_height ?? null) : null };
  const problem = manualPaymentProblem(payment, trade);
  if (problem) throw new Error(problem);
  return payment;
}

export function TradePage({ id }: { id: bigint }) {
  const { t, lang } = useLang();
  const trade = usePoll(() => getTrade(id), 10_000, [String(id)]);
  const offer = usePoll(async () => (trade.data ? getOffer(trade.data.offerId) : null), 0, [String(trade.data?.offerId)]);

  if (trade.error) return <Notice kind="error">{errorText(trade.error, lang)}</Notice>;
  if (!trade.data || !offer.data) return <Spinner />;
  const tr = trade.data;
  const o = offer.data;

  return (
    <div className="page-grid">
      <section className="panel">
        <div className="panel-head">
          <h1>Trade #{String(tr.id)}</h1>
          <TradeStatusBadge trade={tr} now={chainNow()} />
        </div>
        <dl className="facts">
          <Row label={t("Oferta", "Offer")}>
            <a href={`#/offer/${o.id}`}>#{String(o.id)}</a>
          </Row>
          <Row label="USDC">{fmtToken(tr.amount)}</Row>
          <Row label={t("BTC a pagar", "BTC to pay")}>
            {fmtSats(tr.satsDue)} sats ({fmtBtc(tr.satsDue)} BTC)
          </Row>
          <Row label={t("Comprador", "Buyer")}>
            <AccountLink address={tr.taker} />
          </Row>
          <Row label={t("Vendedor", "Seller")}>
            <AccountLink address={o.maker} />
          </Row>
          <Row label={t("Bono", "Bond")}>{fmtToken(tr.bond)} USDC</Row>
          <Row label={t("Piso de altura BTC", "BTC height floor")}>
            <span title={t("Solo cuentan pagos minados por encima", "Only payments mined above it count")}>
              #{tr.btcHeightFloor.toLocaleString("en-US")}
            </span>
          </Row>
          {tr.status === "Pending" && (
            <Row label={t("Tiempo restante", "Time left")}>
              <Countdown deadline={tr.deadline} />
            </Row>
          )}
        </dl>
        <p className="muted small">
          {t(
            "El piso de altura es el tip del light client de Writz cuando se abrió el trade: un pago viejo a la misma dirección no puede reutilizarse.",
            "The height floor is the Writz light client tip when the trade opened: an older payment to the same address cannot be reused.",
          )}
        </p>
      </section>

      <section className="panel">
        {tr.status === "Settled" && <Settled trade={tr} offer={o} />}
        {tr.status === "Expired" && (
          <Notice kind="warn">
            {t(
              "La ventana venció sin pago probado. El USDC volvió a la oferta y el bono al vendedor.",
              "The window ended without a proven payment. The USDC went back to the offer and the bond to the seller.",
            )}
          </Notice>
        )}
        {tr.status === "Pending" && <Tracker trade={tr} offer={o} onChange={trade.reload} />}
      </section>
    </div>
  );
}

function Settled({ trade, offer }: { trade: Trade; offer: Offer }) {
  const { t } = useLang();
  const txid = trade.btcTxid ? reverseHex(trade.btcTxid) : null;
  const received = trade.amount - trade.fee + trade.bond;
  return (
    <>
      <h2 className="ok-title">✓ {t("Liquidado", "Settled")}</h2>
      <p>
        {t(
          "El light client de Writz probó el pago en Bitcoin y el escrow liberó el USDC al comprador. Ni el comprador ni el vendedor tuvieron que confiar el uno en el otro.",
          "The Writz light client proved the Bitcoin payment and the escrow released the USDC to the buyer. Neither buyer nor seller had to trust each other.",
        )}{" "}
        <a href="#/how/trust">{t("En qué se confía", "What you trust")}</a>
      </p>

      <dl className="facts summary">
        <Row label={t("USDC comprado", "USDC bought")}>{fmtToken(trade.amount)} USDC</Row>
        <Row label={t("Bono devuelto", "Bond returned")}>+ {fmtToken(trade.bond)} USDC</Row>
        <Row label={t("Comisión del protocolo", "Protocol fee")}>− {fmtToken(trade.fee)} USDC</Row>
        <Row label={t("Recibió el comprador", "Buyer received")}>
          <strong>{fmtToken(received)} USDC</strong>
        </Row>
      </dl>

      <dl className="facts">
        {txid && (
          <Row label={t("Pago Bitcoin", "Bitcoin payment")}>
            <span className="txid-cell">
              <ExtLink href={CONFIG.explorer.btcTx(txid)}>
                <span className="mono" title={txid}>
                  {txid.slice(0, 10)}…{txid.slice(-6)}
                </span>
              </ExtLink>
              <CopyButton value={txid} label={t("Copiar txid", "Copy txid")} />
            </span>
          </Row>
        )}
        {trade.satsPaid != null && (
          <Row label={t("Sats pagados", "Sats paid")}>
            {fmtSats(trade.satsPaid)} sats{" "}
            <span className="muted">
              ({t("se pedían", "due")} {fmtSats(trade.satsDue)})
            </span>
          </Row>
        )}
        {trade.btcBlockHeight != null && (
          <Row label={t("Bloque", "Block")}>
            <ExtLink href={CONFIG.explorer.btcBlock(trade.btcBlockHeight)}>#{trade.btcBlockHeight.toLocaleString("en-US")}</ExtLink>
          </Row>
        )}
        <Row label={t("Escrow", "Escrow")}>
          <ExtLink href={CONFIG.explorer.stellarContract(CONFIG.escrowId)}>{t("eventos en stellar.expert", "events on stellar.expert")}</ExtLink>
        </Row>
      </dl>

      <ol className="steps compact-steps">
        <Step state="done" index={1} title={t("Reservado en Stellar", "Reserved on Stellar")} />
        <Step state="done" index={2} title={t("Pagado en Bitcoin (signet)", "Paid on Bitcoin (signet)")} />
        <Step state="done" index={3} title={t("Confirmado en el light client de Writz", "Confirmed in the Writz light client")} />
        <Step state="done" index={4} title={t("Prueba SPV verificada por Writz", "SPV proof verified by Writz")} />
        <Step state="done" index={5} title={t("USDC liberado al comprador", "USDC released to the buyer")} />
      </ol>

      <p className="muted small">
        {t("Oferta", "Offer")} #{String(offer.id)} · {t("busca el evento", "look for the")} <span className="mono">trade_settled</span>{" "}
        {t("con este txid en el explorador.", "event with this txid in the explorer.")}
      </p>
    </>
  );
}

/**
 * Payment details for an external signet wallet: QR, amount and address, plus a button for Xverse
 * when it is installed. `canSend` is false until the address was searched for an earlier payment,
 * so a reload cannot offer to pay twice.
 */
function ExternalPay({
  address,
  sats,
  deadline,
  canSend,
  onPaid,
}: {
  address: string;
  sats: number;
  deadline: number;
  canSend: boolean;
  onPaid: (txid: string) => void;
}) {
  const { t } = useLang();
  return (
    <div className="pay-box">
      <QrCode text={bip21(address, sats, "BitGate")} />
      <div className="pay-details">
        <div className="pay-amount">
          {fmtSats(sats)} <span className="unit">sats</span>
          <CopyButton value={fmtBtc(sats)} label={t("Copiar BTC", "Copy BTC")} />
        </div>
        <div className="mono break small">{address}</div>
        <CopyButton value={address} label={t("Copiar dirección", "Copy address")} />
        <p className="muted small">
          {t("Envía al menos este monto en una sola salida. Vence en", "Send at least this amount in one output. Due in")}{" "}
          <Countdown deadline={deadline} />.
        </p>
        {hasXverse() && (
          <ActionButton disabled={!canSend} onRun={async () => onPaid(await payFromXverse(address, sats))}>
            {t("Pagar con Xverse", "Pay with Xverse")}
          </ActionButton>
        )}
      </div>
    </div>
  );
}

function Tracker({ trade, offer, onChange }: { trade: Trade; offer: Offer; onChange: () => void }) {
  const { t, lang } = useLang();
  const { address, isGuest } = useWallet();
  // Who is looking decides what to show: payment instructions are only for
  // the buyer. Anyone else who pays this address loses the sats, because the
  // USDC always goes to the trade's buyer.
  const role: "buyer" | "seller" | "observer" | "unknown" = !address
    ? "unknown"
    : address === trade.taker
      ? "buyer"
      : address === offer.maker
        ? "seller"
        : "observer";
  const guestTaker = isGuest && role === "buyer";
  const { lightClientTip, signetTip } = useChain();
  const now = useNow();
  const feeBps = usePoll(getFeeBps, 0, []);
  const btcAddress = scriptToAddress(offer.btcScript);
  // Pay instructions only while no other live offer receives at this address: the seller could
  // otherwise settle a duplicate offer's trade with this payment (threat A1). Nor if the seller has
  // traded another token, which could block the release. Checked again every minute, because both
  // can happen after the reservation. Hidden while the check loads.
  const offers = usePoll(offersForSafety, 60_000, []);
  const sharedNow = offers.data ? sharesScript(offer, offers.data.offers) : null;
  const makerRisk = offers.data ? makerTradedOtherTokens(offer, offers.data.offers, offers.data.trades) : null;
  const payAddress = sharedNow === false && makerRisk === false ? btcAddress : null;
  const expired = now > trade.deadline;

  const [manualTxid, setManualTxid] = useState("");
  const [manual, setManual] = useState<Payment | null>(null);
  const [manualError, setManualError] = useState<string | null>(null);
  const onPaid = useCallback(
    (txid: string) => setManual({ txid, sats: trade.satsDue, height: null }),
    [trade.satsDue],
  );

  const detected = usePoll(
    async () => (btcAddress ? findPayment(btcAddress, offer.btcScript, trade) : null),
    20_000,
    [btcAddress, String(trade.id)],
  );
  // A payment named by txid (or just sent from the guest wallet) has no block
  // height yet; once the address scan sees the same txid, use that copy so the
  // confirmations keep counting.
  // A payment the address scan found is one the escrow would accept, so it wins over a payment
  // named by hand or remembered from the guest wallet, which may never have reached the network.
  const payment = detected.data ?? manual ?? null;

  const externalPay = (to: string) => (
    <ExternalPay
      address={to}
      sats={trade.satsDue}
      deadline={trade.deadline}
      canSend={detected.data !== undefined}
      onPaid={onPaid}
    />
  );

  // Confirmations as the Writz light client counts them, not the explorer.
  const confirmations =
    payment?.height != null && lightClientTip != null && lightClientTip >= payment.height
      ? lightClientTip - payment.height + 1
      : 0;
  const deepEnough = confirmations >= offer.minConfirmations;

  const [proof, setProof] = useState<Proof | null>(null);
  const [verified, setVerified] = useState<SpvVerification | null>(null);
  const [proofError, setProofError] = useState<string | null>(null);
  const [claimHash, setClaimHash] = useState<string | null>(null);
  const [proofRetry, setProofRetry] = useState(0);

  useEffect(() => {
    if (!payment || !deepEnough || verified) return;
    let alive = true;
    let retryTimer: ReturnType<typeof setTimeout> | undefined;
    (async () => {
      try {
        setProofError(null);
        const p = await getProof(payment.txid, Math.min(offer.minConfirmations, 20));
        if (!alive) return;
        setProof(p);
        const v = await verifyWithWritz(p.args, offer.minConfirmations);
        await dryRunClaim(trade.id, p.args);
        if (alive) setVerified(v);
      } catch (e) {
        if (!alive) return;
        // A relayer, Esplora or RPC hiccup should not wait for the next block (about 10 minutes)
        // when the deadline may be close: try again in 30 seconds.
        retryTimer = setTimeout(() => setProofRetry((n) => n + 1), 30_000);
        setProofError(
          e instanceof ProofNotReady
            ? t(`El relayer aún no tiene la prueba (${e.reason}). Reintentando…`, `The relayer does not have the proof yet (${e.reason}). Retrying…`)
            : errorText(e, lang),
        );
      }
    })();
    return () => {
      alive = false;
      if (retryTimer) clearTimeout(retryTimer);
    };
    // Retried on every light client tip change, and 30 seconds after a failure, until it verifies.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [payment?.txid, deepEnough, lightClientTip, verified, proofRetry]);

  const stepPay: StepState = payment ? "done" : expired ? "fail" : "active";
  const stepConfirm: StepState = !payment ? "todo" : deepEnough ? "done" : "active";
  const stepProof: StepState = !deepEnough ? "todo" : verified ? "done" : proofError ? "fail" : "active";
  // claim is rejected after the deadline, so a release that did not happen in time has failed.
  const stepClaim: StepState = claimHash ? "done" : expired ? "fail" : !verified ? "todo" : "active";
  const mayHavePaid = role === "buyer" || role === "unknown";

  return (
    <>
      <div className="panel-head">
        <h2>
          {role === "buyer"
            ? t("Sigue tu trade", "Follow your trade")
            : role === "seller"
              ? t("Tu venta", "Your sale")
              : role === "observer"
                ? t("Trade de otro comprador", "Another buyer's trade")
                : t("Sigue el trade", "Follow the trade")}
        </h2>
        {!expired && !claimHash && <Countdown deadline={trade.deadline} />}
      </div>
      {role === "observer" && (
        <Notice kind="warn">
          {t(
            `Este trade lo reservó ${shortAddr(trade.taker)}. No pagues aquí: tu pago no te daría el USDC.`,
            `This trade was reserved by ${shortAddr(trade.taker)}. Do not pay here: your payment would not get you the USDC.`,
          )}
        </Notice>
      )}
      {expired && !claimHash && (
        <Notice kind="warn">
          {payment && mayHavePaid
            ? t(
                "El plazo terminó antes de liberar. El contrato ya no acepta este pago: los sats quedaron en la dirección del vendedor y el bono pasa al vendedor. Solo el vendedor puede devolverte los sats.",
                "The window ended before release. The contract no longer accepts this payment: the sats are at the seller's address and the bond goes to the seller. Only the seller can return the sats.",
              )
            : t(
                "La ventana venció. Cualquiera puede cerrar el trade: el USDC vuelve a la oferta y el bono al vendedor.",
                "The window has ended. Anyone can close the trade: the USDC returns to the offer and the bond to the seller.",
              )}
          {address && (
            <div className="notice-action">
              <ActionButton kind="secondary" onRun={() => expireTrade(address, trade.id).then(onChange)}>
                {t("Cerrar trade vencido", "Close lapsed trade")}
              </ActionButton>
            </div>
          )}
        </Notice>
      )}

      <ol className="steps">
        <Step state="done" index={1} title={t("Reservado en Stellar", "Reserved on Stellar")}>
          {role === "buyer"
            ? t("El USDC quedó apartado para ti en el escrow.", "The USDC is set aside for you in the escrow.")
            : t("El USDC quedó apartado en el escrow para el comprador.", "The USDC is set aside in the escrow for the buyer.")}
        </Step>

        <Step
          state={stepPay}
          index={2}
          title={
            role === "buyer" || role === "unknown"
              ? t("Paga en Bitcoin (signet)", "Pay on Bitcoin (signet)")
              : t("Pago del comprador en Bitcoin (signet)", "Buyer's payment on Bitcoin (signet)")
          }
        >
          {!payment && !expired && (role === "seller" || role === "observer") && (
            <p className="muted small">
              {role === "seller"
                ? t("Esperando el pago del comprador a tu dirección.", "Waiting for the buyer's payment to your address.")
                : t("Esperando el pago del comprador.", "Waiting for the buyer's payment.")}
            </p>
          )}
          {!payment && btcAddress && !expired && role !== "seller" && sharedNow === true && (
            <Notice kind="error">
              {t(
                "No pagues: otra oferta abierta usa ahora esta misma dirección Bitcoin, y tu pago podría liquidar el trade de esa otra oferta en lugar del tuyo. Si el plazo vence sin pago, pierdes solo el bono.",
                "Do not pay: another open offer now uses this same Bitcoin address, and your payment could settle that offer's trade instead of yours. If the window ends unpaid, you only lose the bond.",
              )}
            </Notice>
          )}
          {!payment && btcAddress && !expired && role !== "seller" && sharedNow === false && makerRisk === true && (
            <Notice kind="error">
              {t(
                "No pagues: quien vende ha operado en este contrato con otro token, y eso podría impedir que liberes tu compra. Si el plazo vence sin pago, pierdes solo el bono.",
                "Do not pay: this seller has traded another token on this contract, which could stop you from releasing your purchase. If the window ends unpaid, you only lose the bond.",
              )}
            </Notice>
          )}
          {!payment && btcAddress && !expired && role !== "seller" && sharedNow === null && offers.error != null && (
            <Notice kind="warn">{errorText(offers.error, lang)}</Notice>
          )}
          {/* A guest pays with one button from the in-browser wallet; the QR is
              only for people with their own signet wallet, so it stays folded. */}
          {!payment && payAddress && !expired && guestTaker && (
            <GuestPay
              to={payAddress}
              sats={trade.satsDue}
              tradeId={trade.id}
              onPaid={onPaid}
            />
          )}
          {!payment && payAddress && !expired && guestTaker && (
            <details className="alt-pay">
              <summary>{t("¿Tienes tu propia wallet signet? Paga con QR", "Have your own signet wallet? Pay by QR")}</summary>
              {externalPay(payAddress)}
            </details>
          )}
          {!payment && payAddress && !expired && role === "buyer" && !guestTaker && externalPay(payAddress)}
          {!payment && payAddress && !expired && role === "unknown" && (
            <details className="alt-pay">
              <summary>{t("Soy quien reservó este trade: ver cómo pagar", "I reserved this trade: show how to pay")}</summary>
              {externalPay(payAddress)}
            </details>
          )}
          {!payment && !expired && (role === "buyer" || role === "unknown") && (
            <form
              className="inline-form"
              onSubmit={async (e) => {
                e.preventDefault();
                setManualError(null);
                try {
                  setManual(await paymentFromTxid(manualTxid.trim().toLowerCase(), offer.btcScript, trade));
                } catch (err) {
                  setManualError(errorText(err, lang));
                }
              }}
            >
              <input
                placeholder={t("¿Ya pagaste? Pega el txid", "Already paid? Paste the txid")}
                value={manualTxid}
                onChange={(e) => setManualTxid(e.target.value)}
                pattern="[0-9a-fA-F]{64}"
              />
              <button className="btn btn-ghost btn-sm" type="submit">
                {t("Usar", "Use")}
              </button>
              {manualError && <span className="action-error">{manualError}</span>}
            </form>
          )}
          {!payment && expired && (
            <p className="muted small">
              {t(
                "No se probó un pago a tiempo. No pagues a este trade: el contrato ya no lo aceptaría.",
                "No payment was proven in time. Do not pay into this trade: the contract would no longer accept it.",
              )}
            </p>
          )}
          {payment && (
            <p>
              {t("Pago detectado:", "Payment detected:")}{" "}
              <ExtLink href={CONFIG.explorer.btcTx(payment.txid)}>
                <span className="mono">{payment.txid.slice(0, 16)}…</span>
              </ExtLink>{" "}
              · {fmtSats(payment.sats)} sats
            </p>
          )}
        </Step>

        <Step
          state={stepConfirm}
          index={3}
          title={t(
            `Confirmaciones en el light client de Writz: ${confirmations} / ${offer.minConfirmations}`,
            `Confirmations in the Writz light client: ${confirmations} / ${offer.minConfirmations}`,
          )}
        >
          {payment && (
            <p className="muted small">
              {payment.height == null
                ? t("En el mempool, esperando bloque (~10 min en signet).", "In the mempool, waiting for a block (~10 min on signet).")
                : t(`Minado en el bloque #${payment.height}.`, `Mined in block #${payment.height}.`)}{" "}
              {t("Tip de signet", "Signet tip")} #{signetTip ?? "…"} · {t("tip del light client", "light client tip")} #{lightClientTip ?? "…"}
            </p>
          )}
        </Step>

        <Step state={stepProof} index={4} title={t("Prueba SPV verificada por Writz", "SPV proof verified by Writz")}>
          {proof && (
            <p className="muted small">
              {t("Fuente de la prueba:", "Proof source:")}{" "}
              <strong>{proof.source === "writz-relayer" ? t("relayer de Writz", "Writz relayer") : t("Esplora (respaldo, sin relayer)", "Esplora (fallback, no relayer)")}</strong>
            </p>
          )}
          {verified && (
            <div className="verdict">
              <div className="verdict-head">bitcoin-spv.verify_transaction ✓</div>
              <dl className="facts compact">
                <Row label="txid">
                  <span className="mono">{reverseHex(verified.txid).slice(0, 24)}…</span>
                </Row>
                <Row label={t("bloque", "block")}>#{verified.blockHeight}</Row>
                <Row label={t("confirmaciones", "confirmations")}>{verified.confirmations}</Row>
              </dl>
              <p className="muted small">
                {t(
                  "Simulado contra el contrato de Writz en testnet, y la simulación de claim del escrow pasa: el pago es al script correcto, por el monto correcto, posterior al trade y nunca usado.",
                  "Simulated against the Writz contract on testnet, and the escrow's claim simulation passes: the payment is to the right script, for the right amount, newer than the trade and never used before.",
                )}
              </p>
            </div>
          )}
          {proofError && <p className="action-error">{proofError}</p>}
        </Step>

        <Step state={stepClaim} index={5} title={t("Liberar USDC", "Release USDC")}>
          {!verified && !expired && (
            <p className="muted small">
              {t(
                "Último paso: cuando la prueba esté lista, pulsa \"Liberar\". No ocurre solo y debe hacerse antes de que termine el tiempo.",
                "Last step: once the proof is ready, press \"Release\". It does not happen on its own and must be done before time runs out.",
              )}
            </p>
          )}
          {verified && !claimHash && !expired && (
            <>
              {address ? (
                <ActionButton
                  onRun={async () => {
                    setClaimHash(await claimTrade(address, trade.id, proof!.args));
                    onChange();
                  }}
                >
                  {t("Liberar", "Release")}{" "}
                  {fmtToken(trade.amount - (trade.amount * BigInt(feeBps.data ?? 0)) / 10_000n + trade.bond)} USDC
                </ActionButton>
              ) : (
                <p className="muted small">{t("Conecta una wallet para enviar la prueba.", "Connect a wallet to submit the proof.")}</p>
              )}
              <p className="muted small">
                {t(
                  "Cualquiera puede enviar la prueba (sin firma del comprador): el USDC siempre va al comprador del trade.",
                  "Anyone can submit the proof (no buyer signature needed): the USDC always goes to the trade's buyer.",
                )}
              </p>
            </>
          )}
          {claimHash && (
            <p>
              <ExtLink href={CONFIG.explorer.stellarTx(claimHash)}>{t("Ver transacción en Stellar", "View Stellar transaction")}</ExtLink>
            </p>
          )}
        </Step>
      </ol>
    </>
  );
}
