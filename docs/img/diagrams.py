"""Builds the README diagrams in docs/img, in a light and a dark version.

Run from the repo root with `python docs/img/diagrams.py`. Hand-written SVG with system fonts, because
GitHub shows README images without loading web fonts. Colours follow the web app (web/src/styles.css).
"""

from pathlib import Path
from xml.sax.saxutils import escape

OUT = Path(__file__).resolve().parent

THEMES = {
    "": dict(
        paper="#fbfaf7", frame="#e6e1d6", ink="#15181d", muted="#545b65", soft="#6a717b",
        line="#8a919b", life="#c9c4b8", accent="#e8891c", accent_text="#9a5205", tint="#fdf1e1",
        wash="#f3f0e9", card="#ffffff",
    ),
    "-dark": dict(
        paper="#11151a", frame="#2a3039", ink="#eceef1", muted="#aab1bb", soft="#959daa",
        line="#7d8693", life="#39414c", accent="#f2a33a", accent_text="#f7bd6c", tint="#2a2012",
        wash="#181d24", card="#161b21",
    ),
}

SANS = "-apple-system, BlinkMacSystemFont, 'Segoe UI', Helvetica, Arial, sans-serif"
MONO = "ui-monospace, SFMono-Regular, 'SF Mono', Menlo, Consolas, monospace"


def width(text, size, mono=False, k=0.56):
    """Rough text width, used for masks and wrapping."""
    return len(text) * size * (0.62 if mono else k)


class Svg:
    def __init__(self, w, h, slug, title, desc, c):
        self.w, self.h, self.c, self.parts = w, h, c, []
        self.head = (
            f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w} {h}" width="{w}" height="{h}" '
            f'role="img" aria-labelledby="{slug}-title {slug}-desc">\n'
            f'<title id="{slug}-title">{escape(title)}</title>\n<desc id="{slug}-desc">{escape(desc)}</desc>\n'
            "<defs>\n"
            + "".join(
                f'<marker id="{n}" markerWidth="9" markerHeight="7" refX="8" refY="3.5" orient="auto">'
                f'<polygon points="0 0, 9 3.5, 0 7" fill="{col}"/></marker>\n'
                for n, col in (("a", c["line"]), ("a-acc", c["accent"]))
            )
            + f'<marker id="a-open" markerWidth="9" markerHeight="7" refX="8" refY="3.5" orient="auto">'
            f'<polyline points="0 0.5, 8 3.5, 0 6.5" fill="none" stroke="{c["line"]}" stroke-width="1.3"/></marker>\n'
            "</defs>\n"
            f'<rect x="0.5" y="0.5" width="{w - 1}" height="{h - 1}" rx="12" fill="{c["paper"]}" stroke="{c["frame"]}"/>\n'
        )

    def add(self, s):
        self.parts.append(s)

    def text(self, x, y, s, size=13, fill=None, weight=400, mono=False, anchor="start", spacing=None):
        sp = f' letter-spacing="{spacing}"' if spacing else ""
        self.add(
            f'<text x="{x}" y="{y}" font-family="{MONO if mono else SANS}" font-size="{size}" '
            f'font-weight="{weight}" fill="{fill or self.c["ink"]}" text-anchor="{anchor}"{sp}>{escape(s)}</text>'
        )

    def label(self, x, y, lines, anchor="middle", chip=False, badge=None):
        """Arrow label: an opaque mask, then lines of (text, mono, strong). Baseline of the first line is y.
        `chip` draws the mask with a border, for labels over zone fills. `badge` is a step number."""
        w = max(width(t, 11.5, m) for t, m, _ in lines) + (16 if chip else 12)
        x0 = {"middle": x - w / 2, "start": x - 6, "end": x - w + 6}[anchor]
        h = 15 * len(lines) + 6
        border = f' stroke="{self.c["frame"]}"' if chip else ""
        self.add(f'<rect x="{x0:.1f}" y="{y - 13}" width="{w:.1f}" height="{h}" rx="4" fill="{self.c["paper"]}"{border}/>')
        if badge:
            first = width(lines[0][0], 11.5, lines[0][1])
            bx = {"middle": x - first / 2 - 16, "start": x - 16, "end": x - first - 16}[anchor]
            self.add(f'<circle cx="{bx:.1f}" cy="{y - 4}" r="9" fill="{self.c["accent"]}"/>')
            self.text(round(bx, 1), y, str(badge), 11, "#15181d", 700, anchor="middle")
        for i, (t, m, strong) in enumerate(lines):
            self.text(x, y + 15 * i, t, 11.5, self.c["ink"] if strong else self.c["muted"], 600 if strong else 400, m, anchor)

    def path(self, d, accent=False, dashed=False, open_head=False, head=True):
        col = self.c["accent"] if accent else self.c["line"]
        mk = "a-open" if open_head else ("a-acc" if accent else "a")
        dash = ' stroke-dasharray="5 4"' if dashed else ""
        end = f' marker-end="url(#{mk})"' if head else ""
        self.add(f'<path d="{d}" fill="none" stroke="{col}" stroke-width="{1.8 if accent else 1.3}"{dash}{end}/>')

    def node(self, x, y, w, h, name, sub=None, kind="node", tag=None):
        c = self.c
        fill, stroke, dash = {
            "node": (c["card"], c["line"], ""),
            "focal": (c["tint"], c["accent"], ""),
            "ext": (c["wash"], c["life"], ""),
        }[kind]
        self.add(f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="8" fill="{c["paper"]}"/>')
        self.add(
            f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="8" fill="{fill}" stroke="{stroke}" '
            f'stroke-width="{1.6 if kind == "focal" else 1}"{dash}/>'
        )
        cx = x + w / 2
        if sub:
            self.text(cx, y + h / 2 - 2, name, 14, c["ink"], 650, anchor="middle")
            self.text(cx, y + h / 2 + 15, sub, 11.5, c["accent_text"] if kind == "focal" else c["muted"], anchor="middle")
        else:
            self.text(cx, y + h / 2 + 5, name, 14, c["ink"], 650, anchor="middle")

    def save(self, name):
        (OUT / name).write_text(self.head + "\n".join(self.parts) + "\n</svg>\n", encoding="utf-8", newline="\n")


def elbow(points, r=8):
    """Orthogonal path through points with rounded corners."""
    d = f"M{points[0][0]},{points[0][1]}"
    for i in range(1, len(points) - 1):
        (x0, y0), (x1, y1), (x2, y2) = points[i - 1], points[i], points[i + 1]
        dx0, dy0 = (x1 > x0) - (x1 < x0), (y1 > y0) - (y1 < y0)
        dx1, dy1 = (x2 > x1) - (x2 < x1), (y2 > y1) - (y2 < y1)
        d += f" L{x1 - dx0 * r},{y1 - dy0 * r} Q{x1},{y1} {x1 + dx1 * r},{y1 + dy1 * r}"
    return d + f" L{points[-1][0]},{points[-1][1]}"


def wrap(s, size, max_w):
    words, lines, cur = s.split(), [], ""
    for w in words:
        t = f"{cur} {w}".strip()
        if width(t, size, k=0.48) > max_w and cur:
            lines.append(cur)
            cur = w
        else:
            cur = t
    return lines + [cur]


# ── How an order settles ────────────────────────────────────────────────────

def order_flow(sfx, c):
    W, H = 960, 830
    s = Svg(W, H, "order-flow" + sfx, "How a BitGate order settles",
            "The seller locks USDC, the buyer reserves and pays BTC, and the escrow releases the USDC once "
            "the Writz light client proves the payment; if the buyer never pays, the reservation expires.", c)
    X = [104, 292, 480, 668, 856]
    top, bottom = 92, 796
    for x in X:
        s.add(f'<line x1="{x}" y1="{top}" x2="{x}" y2="{bottom}" stroke="{c["life"]}" stroke-width="1.2" stroke-dasharray="4 4"/>')
    # Escrow activation while it checks the claim.
    ACT = (480, 676)
    s.add(f'<rect x="{X[1] - 5}" y="{ACT[0]}" width="10" height="{ACT[1] - ACT[0]}" rx="2" fill="{c["tint"]}" stroke="{c["accent"]}" stroke-width="1"/>')

    def msg(y, a, b, lines, badge=None, **kw):
        xa, xb = X[a], X[b]
        sgn = 1 if xb > xa else -1
        xa2 = xa + sgn * (5 if a == 1 and ACT[0] <= y <= ACT[1] else 0)
        xb2 = xb - sgn * (6 if b == 1 and ACT[0] <= y <= ACT[1] else 1)
        s.path(f"M{xa2},{y} L{xb2},{y}", **kw)
        s.label((xa + xb) / 2 if abs(b - a) == 1 else (xa + X[a + sgn]) / 2, y - 30, lines, badge=badge)

    msg(148, 0, 1, [("create_offer", True, True), ("locks the USDC", False, False)], badge=1)
    msg(216, 2, 1, [("take", True, True), ("reserves, posts a bond", False, False)], badge=2)
    msg(284, 1, 4, [("get_best_tip", True, True), ("sets the height floor", False, False)])
    msg(352, 2, 3, [("pays BTC", False, True), ("to the seller's address", False, False)], badge=3)
    msg(420, 3, 4, [("headers", True, True), ("from Writz's relayer", False, False)], dashed=True, open_head=True)
    msg(488, 2, 1, [("claim(proof)", True, True), ("anyone can send it", False, False)], badge=4)
    msg(556, 1, 4, [("verify_transaction", True, True), ("inclusion, confirmations", False, False)])
    s.path(f"M{X[4]},{604} L{X[1] + 6},{604}", dashed=True)
    s.label((X[3] + X[4]) / 2, 590, [("proof valid", False, False)])
    msg(668, 1, 2, [("USDC + bond", False, True), ("minus the 0.3% fee", False, False)], badge=5, accent=True)

    # What the escrow checks itself, beside its activation bar.
    checks = ["paid to the seller's script", "at least the sats due", "mined above the height floor", "txid never used before"]
    bx, by, bw, bh = 24, 560, 240, 96
    s.add(f'<rect x="{bx}" y="{by}" width="{bw}" height="{bh}" rx="8" fill="{c["paper"]}" stroke="{c["frame"]}"/>')
    s.text(bx + 14, by + 20, "THE ESCROW ALSO CHECKS", 10, c["soft"], 600, True, spacing="0.08em")
    for i, t in enumerate(checks):
        s.add(f'<circle cx="{bx + 18}" cy="{by + 38 + 16 * i - 4}" r="2.5" fill="{c["accent"]}"/>')
        s.text(bx + 28, by + 38 + 16 * i, t, 12, c["ink"])
    s.path(f"M{bx + bw},{by + 48} L{X[1] - 6},{by + 48}", head=False, dashed=True)

    # If nobody pays: optional fragment.
    fx, fy, fw, fh = 40, 700, 300, 88
    s.add(f'<rect x="{fx}" y="{fy}" width="{fw}" height="{fh}" rx="6" fill="{c["wash"]}" fill-opacity="0.6" stroke="{c["life"]}"/>')
    s.add(f'<rect x="{fx}" y="{fy}" width="40" height="18" rx="3" fill="{c["paper"]}" stroke="{c["life"]}"/>')
    s.text(fx + 20, fy + 13, "OPT", 10, c["soft"], 600, True, "middle", "0.1em")
    s.text(fx + 50, fy + 13, "[window lapses unpaid]", 11, c["muted"], 400, True)
    s.path(f"M{X[1]},{fy + 72} L{X[0] + 1},{fy + 72}", dashed=True)
    s.label((X[0] + X[1]) / 2, fy + 42, [("expire", True, True), ("bond to the seller", False, False)], chip=True)

    # Actors on top, so lifelines start under them.
    names = [("Seller", "locks USDC"), ("BitGate escrow", "Soroban contract"), ("Buyer", "pays BTC"),
             ("Bitcoin signet", "blocks"), ("Writz light client", "bitcoin-spv")]
    for i, (n, sub) in enumerate(names):
        s.node(X[i] - 80, 28, 160, 60, n, sub, "focal" if i == 1 else ("ext" if i >= 3 else "node"))
    s.save(f"order-flow{sfx}.svg")


# ── Architecture ────────────────────────────────────────────────────────────

def architecture(sfx, c):
    W, H = 960, 468
    s = Svg(W, H, "architecture" + sfx, "BitGate architecture",
            "Bitcoin signet holds the payment, Stellar testnet holds the escrow, the Writz light client and USDC, "
            "and off-chain helpers build proofs and the web app.", c)
    zones = [(20, "BITCOIN SIGNET", 236), (276, "STELLAR TESTNET  ·  SOROBAN", 384), (680, "OFF-CHAIN HELPERS", 260)]
    for x, t, w in zones:
        s.add(f'<rect x="{x}" y="20" width="{w}" height="{H - 40}" rx="10" fill="{c["wash"]}" stroke="{c["frame"]}"/>')
        s.text(x + 18, 46, t, 10.5, c["soft"], 600, True, spacing="0.1em")

    # Connectors first.
    s.path("M96,140 L96,318")                                     # wallet -> blocks
    s.label(110, 196, [("pays BTC", False, True)], "start", chip=True)
    s.path(elbow([(236, 364), (268, 364), (268, 108), (300, 108)]), dashed=True, open_head=True)  # headers
    s.label(244, 262, [("headers", False, True), ("Writz submitter", False, False)], "end", chip=True)
    s.path("M468,232 L468,142")                                   # escrow -> spv
    s.label(480, 182, [("verify_transaction", True, False), ("get_best_tip", True, False)], "start", chip=True)
    s.path("M396,304 L396,352", head=False)                       # escrow <-> USDC
    s.path("M396,322 L396,352")
    s.label(408, 336, [("lock · release", False, False)], "start", chip=True)
    s.path("M704,268 L588,268", accent=True)                      # app -> escrow
    s.label(646, 236, [("create_offer", True, False), ("take · claim", True, False)], "middle", chip=True)
    s.path("M810,140 L810,232")                                   # relayer -> app
    s.label(822, 190, [("SPV proof", False, False)], "start", chip=True)
    s.path("M810,366 L810,300")                                   # esplora -> app
    s.label(822, 338, [("fallback", False, False)], "start", chip=True)

    s.node(44, 80, 188, 60, "Buyer's wallet", "any signet wallet", "ext")
    s.node(44, 320, 188, 60, "Signet blocks", "proof of work + signer", "ext")
    s.node(300, 80, 336, 60, "Writz bitcoin-spv", "light client: verified headers", "ext")
    s.node(300, 232, 288, 72, "BitGate escrow", "offers · reservations · bonds · settlement", "focal")
    s.node(300, 352, 160, 60, "Circle USDC", "token")
    s.node(476, 352, 160, 60, "Reflector", "BTC/USD, display only")
    s.node(704, 80, 212, 60, "Writz relayer", "SPV proof by txid", "ext")
    s.node(704, 236, 212, 64, "BitGate web app", "or any client: CLI, bot")
    s.node(704, 368, 212, 60, "Esplora", "proof rebuilt in the browser", "ext")
    s.save(f"architecture{sfx}.svg")


# ── Trust model ─────────────────────────────────────────────────────────────

TRUST = [
    ("ENFORCED", "Enforced by the contract", "Checked on every claim", "node", 328, [
        ("BTC payment proven", "by the Writz light client, with the confirmations the offer asks for"),
        ("Right address, enough sats", "paid to the seller's script, at least the sats due"),
        ("Fresh and used once", "mined above the trade's height floor; one txid settles one trade"),
        ("Only the buyer is paid", "claim pays the trade's buyer, whoever sends it"),
        ("Code cannot change", "the contract has no upgrade function"),
    ]),
    ("TRUSTED", "Trusted", "What you rely on", "focal", 312, [
        ("Writz light client", "bitcoin-spv, its header submitter on signet, and it staying live"),
        ("BitGate admin key", "can repoint the light client, set the fee (at most 1%) and hand over the role. "
                              "No direct access to locked USDC, but the light client it picks is believed"),
        ("Circle", "issuer of USDC"),
    ]),
    ("REPLACEABLE", "Replaceable", "Anyone can swap them", "ext", 240, [
        ("The web app", "any client can call the contract"),
        ("Writz proof relayer", "the browser rebuilds the proof from Esplora"),
        ("Who sends claim", "anyone can"),
        ("Reflector price", "display only"),
    ]),
]


def trust_model(sfx, c):
    W = 960
    cols, x, laid = [], 20, []
    for tag, title, sub, kind, w, items in TRUST:
        rows = [(h, wrap(d, 12.5, w - 40)) for h, d in items]
        height = 92 + sum(28 + 17 * len(lines) for _, lines in rows)
        laid.append((x, w, tag, title, sub, kind, rows, height))
        x += w + 20
    H = max(l[-1] for l in laid) + 56
    s = Svg(W, H, "trust-model" + sfx, "BitGate trust model",
            "What the escrow contract enforces, what users have to trust, and what anyone can replace.", c)
    for x, w, tag, title, sub, kind, rows, _ in laid:
        fill, stroke, dash = {"node": (c["card"], c["line"], ""), "focal": (c["tint"], c["accent"], ""),
                              "ext": (c["wash"], c["line"], ' stroke-dasharray="5 4"')}[kind]
        s.add(f'<rect x="{x}" y="20" width="{w}" height="{H - 40}" rx="10" fill="{fill}" stroke="{stroke}" '
              f'stroke-width="{1.6 if kind == "focal" else 1}"{dash}/>')
        tc = c["accent_text"] if kind == "focal" else c["soft"]
        s.text(x + 20, 48, tag, 10.5, tc, 600, True, spacing="0.1em")
        s.text(x + 20, 74, title, 17, c["ink"], 650)
        s.text(x + 20, 94, sub, 12.5, c["muted"])
        y = 112
        for head, lines in rows:
            s.add(f'<line x1="{x + 20}" y1="{y}" x2="{x + w - 20}" y2="{y}" stroke="{c["frame"] if kind != "focal" else c["accent"]}" stroke-opacity="{1 if kind != "focal" else 0.35}"/>')
            s.text(x + 20, y + 22, head, 13.5, c["ink"], 600)
            for i, t in enumerate(lines):
                s.text(x + 20, y + 40 + 17 * i, t, 12.5, c["muted"])
            y += 28 + 17 * len(lines)
    s.save(f"trust-model{sfx}.svg")


if __name__ == "__main__":
    for sfx, c in THEMES.items():
        order_flow(sfx, c)
        architecture(sfx, c)
        trust_model(sfx, c)
