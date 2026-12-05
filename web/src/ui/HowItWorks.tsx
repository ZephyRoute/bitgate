import { useEffect } from "react";
import { CONFIG } from "../config";
import { ExtLink } from "./components";
import { useLang } from "./state";

/** Scrolls to the "What you trust" section when the route is #/how/trust. */
function useTrustAnchor() {
  useEffect(() => {
    const jump = () => {
      if (location.hash === "#/how/trust") requestAnimationFrame(() => document.getElementById("trust")?.scrollIntoView());
    };
    jump();
    window.addEventListener("hashchange", jump);
    return () => window.removeEventListener("hashchange", jump);
  }, []);
}

export function HowItWorks() {
  const { t } = useLang();
  useTrustAnchor();
  return (
    <div className="page-narrow how">
      <h1>{t("Cómo funciona", "How it works")}</h1>
      <p className="lede">
        {t(
          "En un cambio P2P de Bitcoin por dólares, alguien tiene que enviar primero. Si el otro no cumple, pierde su dinero. BitGate cambia el orden: el vendedor deja los USDC bloqueados en un contrato y el contrato se los entrega al comprador solo cuando la red Bitcoin confirma que pagó.",
          "In a P2P trade of Bitcoin for dollars, someone has to send first. If the other side does not deliver, they lose their money. BitGate changes the order: the seller locks the USDC in a contract, and the contract hands it to the buyer only once the Bitcoin network confirms the payment.",
        )}
      </p>

      <ol className="flow" aria-label={t("Pasos de un trade", "Steps of a trade")}>
        <li className="lane">
          <div className="lane-title">1 · {t("Vendedor", "Seller")}</div>
          <div className="lane-head">{t("Publica una oferta", "Posts an offer")}</div>
          <div className="lane-note">{t("Bloquea sus USDC con su precio y su dirección de Bitcoin.", "Locks their USDC with a price and a Bitcoin address.")}</div>
        </li>
        <li className="lane">
          <div className="lane-title">2 · {t("Comprador", "Buyer")}</div>
          <div className="lane-head">{t("Reserva un monto", "Reserves an amount")}</div>
          <div className="lane-note">{t("Deja un bono pequeño y recibe un plazo para pagar.", "Posts a small bond and gets a deadline to pay.")}</div>
        </li>
        <li className="lane">
          <div className="lane-title">3 · {t("Comprador", "Buyer")}</div>
          <div className="lane-head btc">{t("Paga en Bitcoin", "Pays on Bitcoin")}</div>
          <div className="lane-note">{t("Envía los sats directo a la dirección del vendedor.", "Sends the sats straight to the seller's address.")}</div>
        </li>
        <li className="lane accent">
          <div className="lane-title">4 · {t("Contrato", "Contract")}</div>
          <div className="lane-head ok">{t("Libera el USDC", "Releases the USDC")}</div>
          <div className="lane-note">
            {t(
              "Con las confirmaciones pactadas, se envía la prueba del pago y el contrato entrega el USDC y el bono al comprador.",
              "After the agreed confirmations, the payment proof is sent and the contract hands the USDC and the bond to the buyer.",
            )}
          </div>
        </li>
      </ol>

      <h2>{t("Preguntas de quien compra y vende", "What buyers and sellers ask")}</h2>
      <dl className="faq">
        <dt>{t("¿Y si el comprador no paga?", "What if the buyer does not pay?")}</dt>
        <dd>
          {t(
            "Cuando vence el plazo, el USDC vuelve a la oferta y el bono del comprador pasa al vendedor. Solo hay una reserva a la vez por oferta, así que nadie la bloquea gratis.",
            "When the deadline passes, the USDC goes back to the offer and the buyer's bond goes to the seller. There is one reservation per offer at a time, so nobody can block it for free.",
          )}
        </dd>
        <dt>{t("¿Y si me pagan de menos o a otra dirección?", "What if I am underpaid or paid to another address?")}</dt>
        <dd>
          {t(
            "No se libera nada. El contrato lee el pago probado y revisa que vaya a la dirección del vendedor y cubra el monto pactado.",
            "Nothing is released. The contract reads the proven payment and checks that it goes to the seller's address and covers the agreed amount.",
          )}
        </dd>
        <dt>{t("¿Puede alguien usar un pago viejo o el mismo pago dos veces?", "Can someone reuse an old payment, or the same payment twice?")}</dt>
        <dd>
          {t(
            "No. Solo cuenta un pago minado después de la reserva, y cada pago de Bitcoin liquida un solo trade.",
            "No. Only a payment mined after the reservation counts, and each Bitcoin payment settles one trade only.",
          )}
        </dd>
        <dt>{t("¿Necesito que BitGate o el vendedor aprueben la liberación?", "Do I need BitGate or the seller to approve the release?")}</dt>
        <dd>
          {t(
            "No. Cualquiera puede enviar la prueba y el USDC siempre va al comprador del trade. Eso sí, hay que enviarla antes de que venza el plazo.",
            "No. Anyone can submit the proof and the USDC always goes to the trade's buyer. It does have to be submitted before the deadline.",
          )}
        </dd>
      </dl>

      <h2 id="trust">{t("En qué se confía", "What you trust")}</h2>
      <p>
        {t(
          "BitGate quita la confianza entre comprador y vendedor, pero no toda la confianza. Hoy se confía en tres cosas:",
          "BitGate removes the trust between buyer and seller, but not all trust. Today you rely on three things:",
        )}
      </p>
      <ul className="guarantees">
        <li>
          <strong>{t("El light client de Writz.", "The Writz light client.")}</strong>{" "}
          {t(
            "El contrato le cree qué bloques de Bitcoin existen y qué tan profundo está un pago. Revisa la prueba de trabajo y la cadena de cada bloque.",
            "The contract believes it about which Bitcoin blocks exist and how deep a payment is. It checks the proof of work and the chain of every block.",
          )}
        </li>
        <li>
          <strong>{t("Quien envía los bloques en signet.", "Whoever submits blocks on signet.")}</strong>{" "}
          {t(
            "En signet los bloques se autorizan con una firma que el contrato no verifica, así que Writz limita el envío de bloques a su propio relayer. En testnet ese relayer es de confianza.",
            "On signet, blocks are authorised by a signature the contract does not verify, so Writz restricts block submission to its own relayer. On testnet that relayer is trusted.",
          )}
        </li>
        <li>
          <strong>{t("La clave de administrador de BitGate.", "The BitGate admin key.")}</strong>{" "}
          {t(
            "No puede tocar el USDC bloqueado ni cancelar ofertas, y el contrato no se puede actualizar. Sí puede cambiar la comisión (máximo 1%), y el cambio aplica a los trades que se liquiden después, incluidos los ya reservados. Y elige qué light client usa el contrato, así que una clave comprometida podría aprobar pagos falsos.",
            "It cannot touch locked USDC or cancel offers, and the contract cannot be upgraded. It can change the fee (1% at most), and the change applies to trades settled afterwards, including ones already reserved. And it chooses which light client the contract uses, so a compromised key could approve fake payments.",
          )}
        </li>
      </ul>

      <details className="dev-details">
        <summary>{t("Para desarrolladores: cómo lo verifica el contrato", "For developers: how the contract verifies it")}</summary>

        <h2>{t("Lo que revisa el contrato", "What the contract checks")}</h2>
        <ul className="guarantees">
          <li>
            <strong>{t("Inclusión y profundidad", "Inclusion and depth")}</strong>{" "}
            {t(
              "con una llamada cross-contract a bitcoin-spv.verify_transaction, el light client de Writz que guarda headers de Bitcoin en Stellar.",
              "through a cross-contract call to bitcoin-spv.verify_transaction, the Writz light client that stores Bitcoin headers on Stellar.",
            )}
          </li>
          <li>
            <strong>{t("Destinatario y monto", "Recipient and amount")}</strong>{" "}
            {t(
              "leídos de los bytes probados con el parser on-chain de Writz.",
              "read from the proven bytes with Writz's on-chain parser.",
            )}
          </li>
          <li>
            <strong>{t("Frescura", "Freshness")}</strong>{" "}
            {t(
              "take guarda el tip del light client como piso de altura; solo vale un pago minado por encima.",
              "take records the light client tip as a height floor; only a payment mined above it counts.",
            )}
          </li>
          <li>
            <strong>{t("Sin repetición", "No replay")}</strong>{" "}
            {t("cada txid queda registrado y liquida un solo trade en todas las ofertas.", "each txid is recorded and settles one trade only, across all offers.")}
          </li>
          <li>
            <strong>{t("Prueba", "Proof")}</strong>{" "}
            {t(
              "claim la puede enviar cualquiera; la prueba viene del relayer de Writz o se arma en el navegador desde Esplora.",
              "anyone can send claim; the proof comes from the Writz relayer or is built in the browser from Esplora.",
            )}
          </li>
        </ul>

        <h2>{t("Por qué Stellar", "Why Stellar")}</h2>
        <p>
          {t(
            "El USDC de Circle es nativo en Stellar, las comisiones son de fracciones de centavo y Soroban permite que un contrato llame en vivo al light client de Bitcoin de Writz. Sin esa llamada cross-contract no hay producto: no es una app genérica portada a Stellar.",
            "Circle's USDC is native on Stellar, fees are fractions of a cent, and Soroban lets a contract call the Writz Bitcoin light client live. Without that cross-contract call there is no product: this is not a generic app ported to Stellar.",
          )}
        </p>

        <h2>{t("Integración con Writz", "Writz integration")}</h2>
        <ul className="guarantees">
          <li>
            {t("Llama a", "Calls")} <span className="mono">verify_transaction</span> {t("y", "and")} <span className="mono">get_best_tip</span>{" "}
            {t("del", "of the")} <span className="mono">bitcoin-spv</span>{" "}
            <ExtLink href={CONFIG.explorer.stellarContract(CONFIG.spvId)}>{t("desplegado en testnet", "deployed on testnet")}</ExtLink>.
          </li>
          <li>
            {t(
              "Usa el crate oficial writz-spv-client (cliente tipado, errores y parser) fijado a un commit, y traduce los errores de Writz a errores propios.",
              "Uses the official writz-spv-client crate (typed client, errors and parser) pinned to a commit, and maps Writz errors to its own.",
            )}
          </li>
          <li>
            {t(
              "Sus tests corren contra el WASM exacto que Writz desplegó, con headers reales de signet. Nada del lado Bitcoin está simulado.",
              "Its tests run against the exact WASM Writz deployed, with real signet headers. Nothing on the Bitcoin side is mocked.",
            )}
          </li>
          <li>
            {t(
              "Usa el relayer de Writz para las pruebas y, si no responde, las arma desde Esplora en el navegador (verificado byte a byte contra el relayer).",
              "Uses the Writz relayer for proofs and, if it is down, builds them from Esplora in the browser (checked byte for byte against the relayer).",
            )}
          </li>
          <li>
            {t(
              "Muestra el precio de Reflector en testnet, el mismo oráculo de Writz Lend, como referencia para comparar ofertas.",
              "Shows the Reflector testnet price, the same oracle Writz Lend reads, as a reference to compare offers.",
            )}
          </li>
        </ul>

        <h2>{t("Siguiente", "Next")}</h2>
        <ul className="guarantees">
          <li>{t("Dirección inversa: vendedores de BTC que cobran en USDC.", "Reverse direction: BTC sellers paid in USDC.")}</li>
          <li>{t("Retiro a colones con un anchor SEP-24.", "Cash-out to colones through a SEP-24 anchor.")}</li>
          <li>
            {t(
              "Validar la demanda que Writz pide antes de construir Dark Swap, con trades reales en vez de encuestas.",
              "Validate the demand Writz asks for before building Dark Swap, with real trades instead of surveys.",
            )}
          </li>
          <li>{t("Mainnet cuando el light client de Writz llegue a mainnet.", "Mainnet once the Writz light client reaches mainnet.")}</li>
        </ul>
      </details>

      <p className="muted small">
        {t(
          "Solo testnet y signet: todo se hace con dinero de prueba, sin valor real. No auditado. ",
          "Testnet and signet only: everything uses test money with no real value. Not audited. ",
        )}
        <ExtLink href={CONFIG.repo}>{t("Código fuente", "Source code")}</ExtLink>
      </p>
    </div>
  );
}
