import { useEffect, useRef, useState } from "react";
import { CONFIG } from "./config";
import { shortAddr } from "./lib/format";
import { isLightClientStale, lightClientLag } from "./lib/lightClient";
import { CreateOffer } from "./ui/CreateOffer";
import { ExtLink, Notice, errorText } from "./ui/components";
import { GuestButton } from "./ui/Guest";
import { HowItWorks } from "./ui/HowItWorks";
import { Market } from "./ui/Market";
import { OfferPage } from "./ui/OfferPage";
import { TradePage } from "./ui/TradePage";
import { useChain, useLang, useRoute, useWallet } from "./ui/state";

export function App() {
  const route = useRoute();
  const { t } = useLang();
  return (
    <>
      <Header />
      <main>
        {route.name !== "offer" && <LightClientNotice showExample={!(route.name === "trade" && route.id === 11n)} />}
        {route.name === "market" && <Market />}
        {route.name === "new" && <CreateOffer />}
        {route.name === "how" && <HowItWorks />}
        {route.name === "offer" && <OfferPage key={String(route.id)} id={route.id} />}
        {route.name === "trade" && <TradePage key={String(route.id)} id={route.id} />}
      </main>
      <footer>
        <span>{t("Solo testnet y signet · no auditado", "Testnet and signet only · not audited")}</span>
        <ExtLink href={CONFIG.repo}>GitHub</ExtLink>
        <ExtLink href={CONFIG.explorer.stellarContract(CONFIG.escrowId)}>{t("Contrato", "Contract")}</ExtLink>
        <ExtLink href="https://docs.writz.xyz">Writz</ExtLink>
        <span>{t("1.º en Pura Vida Ideathon · 3.º en Código Cordillera", "1st at Pura Vida Ideathon · 3rd at Código Cordillera")}</span>
      </footer>
    </>
  );
}

/**
 * Shown while the light client trails signet, so a visitor learns why reservations are paused
 * before opening an offer. The offer page shows its own, more detailed notice next to the button.
 */
function LightClientNotice({ showExample }: { showExample: boolean }) {
  const { t } = useLang();
  const { lightClientTip, signetTip } = useChain();
  const lag = lightClientLag(lightClientTip, signetTip);
  if (!isLightClientStale(lag)) return null;
  return (
    <Notice kind="warn">
      {t(
        `Testnet: la instancia del light client de Writz que usa este escrow va ${lag} bloques atrás de signet, así que las reservas nuevas están pausadas para proteger a los compradores. Puedes ver las ofertas, y quien publicó una puede cancelarla. `,
        `Testnet: the Writz light client instance this escrow uses is ${lag} blocks behind signet, so new reservations are paused to protect buyers. Offers can still be browsed, and makers can cancel their own. `,
      )}
      {showExample && (
        <>
          <a href="#/trade/11">{t("El trade #11", "Trade #11")}</a>
          {t(" muestra un trade completo liquidado en este contrato.", " shows a full trade settled on this contract.")}
        </>
      )}
    </Notice>
  );
}

function Logo() {
  return (
    <svg width="28" height="28" viewBox="0 0 32 32" aria-hidden="true">
      <rect width="32" height="32" rx="8" fill="#E8891C" />
      <g fill="#15181D">
        <rect x="8.5" y="7" width="4" height="18" rx="1.2" />
        <path d="M14.5 7h4a4.25 4.25 0 0 1 0 8.5h-4z" />
        <path d="M14.5 17h4.75a4 4 0 0 1 0 8H14.5z" />
      </g>
    </svg>
  );
}

/** The connected account: copy it, open it in the explorer, or disconnect. */
function AccountMenu({ address, isGuest, onDisconnect }: { address: string; isGuest: boolean; onDisconnect: () => void }) {
  const { t } = useLang();
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !ref.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", close);
    };
  }, [open]);
  return (
    <div className="acct-menu" ref={ref}>
      <button className="btn btn-secondary btn-sm mono" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}>
        {isGuest && <span className="guest-tag">{t("Invitado", "Guest")}</span>}
        {shortAddr(address)} <span aria-hidden="true">▾</span>
      </button>
      {open && (
        <div className="acct-pop" role="menu">
          <div className="mono small break acct-full">{address}</div>
          <button
            role="menuitem"
            className="acct-item"
            onClick={async () => {
              await navigator.clipboard.writeText(address);
              setCopied(true);
              setTimeout(() => setCopied(false), 1500);
            }}
          >
            {copied ? t("Copiada", "Copied") : t("Copiar dirección", "Copy address")}
          </button>
          <a role="menuitem" className="acct-item" href={CONFIG.explorer.stellarAccount(address)} target="_blank" rel="noreferrer">
            {t("Ver en stellar.expert", "View on stellar.expert")}
          </a>
          <button
            role="menuitem"
            className="acct-item acct-danger"
            onClick={() => {
              setOpen(false);
              onDisconnect();
            }}
          >
            {t("Desconectar", "Disconnect")}
          </button>
          {isGuest && (
            <p className="muted small acct-note">
              {t(
                "La cuenta de invitado vive en este navegador. Al desconectar se conserva para la próxima vez.",
                "The guest account lives in this browser. Disconnecting keeps it for next time.",
              )}
            </p>
          )}
        </div>
      )}
    </div>
  );
}

function Header() {
  const { t, lang, setLang } = useLang();
  const { address, connect, connecting, disconnect, error, isGuest } = useWallet();
  const { lightClientTip, signetTip } = useChain();
  const behind = lightClientTip != null && signetTip != null ? signetTip - lightClientTip : null;

  return (
    <header className="topbar">
      <a className="brand" href="#/">
        <Logo />
        <span>BitGate</span>
      </a>
      <nav>
        <a href="#/">{t("Mercado", "Market")}</a>
        <a href="#/new">{t("Vender", "Sell")}</a>
        <a href="#/how">{t("Cómo funciona", "How it works")}</a>
      </nav>
      <div className="topbar-right">
        <span
          className={`lc-badge ${behind == null ? "" : behind <= 1 ? "lc-ok" : "lc-behind"}`}
          title={t(
            "Tip del light client bitcoin-spv de Writz en Stellar, comparado con el tip de signet",
            "Tip of the Writz bitcoin-spv light client on Stellar, compared with the signet tip",
          )}
        >
          <span className="dot" />
          {behind == null
            ? t("Verificación de Bitcoin…", "Bitcoin verification…")
            : behind <= 1
              ? t("Verificación al día", "Verification up to date")
              : t(`Verificación atrasada ${behind} bloques`, `Verification ${behind} blocks behind`)}
          {lightClientTip != null && <span className="muted"> · #{lightClientTip.toLocaleString("en-US")}</span>}
        </span>
        <button className="btn btn-ghost btn-sm" onClick={() => setLang(lang === "es" ? "en" : "es")}>
          {lang === "es" ? "EN" : "ES"}
        </button>
        {address ? (
          <AccountMenu address={address} isGuest={isGuest} onDisconnect={disconnect} />
        ) : (
          <>
            <GuestButton small secondary />
            <button className="btn btn-ghost btn-sm" onClick={connect} disabled={connecting}>
              {t("Conectar wallet", "Connect wallet")}
            </button>
          </>
        )}
      </div>
      {error && <div className="topbar-error">{errorText(new Error(error), lang)}</div>}
    </header>
  );
}
