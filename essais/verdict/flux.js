// Le trajet d'un chiffre : pièces, puis pays, puis total. Chaque contrôle est dessiné à l'endroit
// où il mesure, ce qui montre pourquoi le total ne voit pas une erreur commise avant lui.

import { catalogue } from "./etat.js";
import { nombre, svg } from "./outils.js";

const LARGEUR = 760;
const PAS = 34;
const HAUT = 60;
const MAX_PIECES = 14;
const X = { piece: 0, point: 268, pays: 424, finPays: 548, total: 640 };

const cle = (piece, pays, montant) => JSON.stringify([piece, pays, montant]);

function compter(trace) {
  const comptes = new Map();
  for (const t of trace) {
    const c = cle(t.piece, t.pays, t.net_ct);
    comptes.set(c, (comptes.get(c) ?? 0) + 1);
  }
  return comptes;
}

// Une ligne par contribution : commune aux deux calculs, ajoutée par l'erreur, ou perdue.
function contributions(d) {
  const avant = compter(d.reference.trace);
  const apres = compter(d.observe.trace);
  const liens = [];
  for (const c of new Set([...avant.keys(), ...apres.keys()])) {
    const [piece, pays, montant] = JSON.parse(c);
    const a = avant.get(c) ?? 0;
    const b = apres.get(c) ?? 0;
    const ajouter = (nature, n) => { for (let i = 0; i < n; i++) liens.push({ piece, pays, montant, nature }); };
    ajouter("commun", Math.min(a, b));
    ajouter("devie", b - a);
    ajouter("perdu", a - b);
  }
  return liens;
}

function choisirPieces(d) {
  const concernees = new Set(d.pieces_concernees.map((p) => p.piece));
  const rang = (p) => (concernees.has(p.piece) ? 0 : p.motif ? 2 : 1);
  if (d.pieces.length <= MAX_PIECES) return d.pieces;
  const gardees = new Set([...d.pieces].sort((a, b) => rang(a) - rang(b)).slice(0, MAX_PIECES));
  return d.pieces.filter((p) => gardees.has(p));
}

function courbe(x1, y1, x2, y2) {
  const m = (x1 + x2) / 2;
  return `M${x1},${y1} C${m},${y1} ${m},${y2} ${x2},${y2}`;
}

function sonde(d, code, x, ancre) {
  const resultat = d.controles[code];
  const etat = !resultat ? "inactif" : resultat.reussi ? "passe" : d.code === "REF" ? "alerte" : "détecte";
  const nom = code === "total" ? "Contrôle du total" : "Contrôle par pays";
  return svg("g", { class: `sonde ${resultat ? (resultat.reussi ? "passe" : "reagit") : "inactif"}` },
    svg("text", { x, y: 16, "text-anchor": ancre, class: "sonde-nom" }, nom),
    svg("text", { x, y: 36, "text-anchor": ancre, class: "sonde-etat" },
      { inactif: "○ ", passe: "✓ ", détecte: "● ", alerte: "● " }[etat] + etat));
}

function boite(x, y, largeur, nom, attendu, observe) {
  const absent = observe === undefined;
  const faux = absent || observe !== attendu;
  const yNom = faux ? y - 7 : y + 5;
  const second = !faux ? null
    : attendu === undefined ? "non attendu" : `attendu ${nombre(attendu)}`;
  return svg("g", { class: `boite ${faux ? "fausse" : ""} ${absent ? "absente" : ""}` },
    svg("rect", { x, y: y - 27, width: largeur, height: 54, rx: 6 }),
    svg("text", { x: x + 12, y: yNom, class: "boite-nom" }, nom),
    svg("text", { x: x + largeur - 12, y: yNom, "text-anchor": "end", class: "boite-valeur" }, absent ? "absent" : nombre(observe)),
    second && svg("text", { x: x + largeur - 12, y: y + 14, "text-anchor": "end", class: "boite-attendu" }, second));
}

function resumer(d) {
  const pays = Object.entries(d.observe.pays).map(([p, v]) => `${p} ${nombre(v)}`).join(", ");
  return `Trajet des pièces vers les pays, puis le total. Observé : ${pays}, total ${nombre(d.observe.total)}. ${d.composition ?? ""}`;
}

export function dessinerFlux(d) {
  const pieces = choisirPieces(d);
  const pays = [...new Set([
    ...Object.keys(d.attendu.pays), ...Object.keys(d.observe.pays), ...Object.keys(d.reference.pays),
  ])].sort();
  const corps = Math.max(pieces.length * PAS, pays.length * 72, 72);
  const cachees = d.pieces.length - pieces.length;
  const hauteur = HAUT + corps + (cachees ? 30 : 6);
  const yPiece = new Map(pieces.map((p, i) => [p.piece, HAUT + (corps * (i + 0.5)) / pieces.length]));
  const yPays = new Map(pays.map((p, i) => [p, HAUT + (corps * (i + 0.5)) / pays.length]));
  const yTotal = HAUT + corps / 2;

  const liens = contributions(d).filter((l) => yPiece.has(l.piece));
  const plusGrand = Math.max(1, ...liens.map((l) => Math.abs(l.montant)));
  const epaisseur = (v) => 2 + (12 * Math.abs(v)) / plusGrand;
  const parPiece = grouper(liens);
  const traces = [];
  for (const [piece, siens] of parPiece) {
    siens.forEach((l, i) => {
      const decalage = siens.length > 1 ? (i - (siens.length - 1) / 2) * 13 : 0;
      const verbe = { commun: "vers", devie: "compté à tort vers", perdu: "devrait aller vers" }[l.nature];
      traces.push(svg("path", {
        d: courbe(X.point, yPiece.get(piece) + decalage / 2, X.pays - 2, yPays.get(l.pays) + decalage),
        class: `lien ${l.nature}`,
        "stroke-width": l.nature === "perdu" ? 2 : epaisseur(l.montant),
        pathLength: 1,
      }, svg("title", {}, `${piece} : ${nombre(l.montant)} ${verbe} ${l.pays}`)));
    });
  }
  // Les tracés déviés passent au-dessus : ce sont eux que l'on vient chercher.
  const ordre = { commun: 0, perdu: 1, devie: 2 };
  const rangTrace = (t) => ordre[t.getAttribute("class").split(" ")[1]];
  traces.sort((a, b) => rangTrace(a) - rangTrace(b));

  for (const p of pays) {
    const v = d.observe.pays[p];
    if (v === undefined) continue;
    const change = v !== d.reference.pays[p];
    traces.push(svg("path", {
      d: courbe(X.finPays, yPays.get(p), X.total - 2, yTotal),
      class: `lien ${change ? "devie-suite" : "commun"}`,
      "stroke-width": Math.min(epaisseur(v), 22),
    }, svg("title", {}, `${p} : ${nombre(v)} vers le total`)));
  }

  const concernees = new Set(d.pieces_concernees.map((p) => p.piece));
  const comptees = new Set(d.observe.trace.map((t) => t.piece));
  const lignes = pieces.map((p) => {
    const y = yPiece.get(p.piece);
    const [, mois, jour] = p.date.split("-");
    const absente = !comptees.has(p.piece);
    const motif = absente && p.motif ? p.motif : null;
    return svg("g", { class: `piece ${absente ? "ecartee" : ""} ${concernees.has(p.piece) ? "concernee" : ""}` },
      svg("text", { x: X.piece, y: y + 5, class: "piece-nom" }, p.piece.length > 9 ? `${p.piece.slice(0, 8)}…` : p.piece),
      svg("text", { x: X.piece + 78, y: y + 5, class: "piece-date" }, `${jour}/${mois}`),
      motif && svg("text", { x: X.piece + 122, y: y + 5, class: "piece-motif" }, motif),
      svg("text", { x: X.point - 14, y: y + 5, "text-anchor": "end", class: "piece-montant" }, nombre(p.net_ct)),
      svg("circle", { cx: X.point, cy: y, r: 4.5 }));
  });

  return svg("svg", {
    viewBox: `0 0 ${LARGEUR} ${hauteur}`, width: LARGEUR, height: hauteur, role: "img", "aria-label": resumer(d), class: "flux",
  },
  svg("text", { x: 0, y: 16, class: "sonde-nom" }, "Pièces, en centimes"),
  sonde(d, "ventilation", (X.pays + X.finPays) / 2, "middle"),
  sonde(d, "total", LARGEUR, "end"),
  traces,
  lignes,
  pays.map((p) => boite(X.pays, yPays.get(p), X.finPays - X.pays, p, d.attendu.pays[p], d.observe.pays[p])),
  boite(X.total, yTotal, LARGEUR - X.total, "Total", d.attendu.total, d.observe.total),
  cachees > 0 && svg("text", { x: 0, y: hauteur - 6, class: "piece-motif" },
    `${cachees} autres pièces ne sont pas dessinées. Elles sont comptées dans les montants.`));
}

function grouper(liens) {
  const groupes = new Map();
  for (const l of liens) groupes.set(l.piece, [...(groupes.get(l.piece) ?? []), l]);
  return groupes;
}

export const nomControle = (code) => catalogue.controles.find((c) => c.code === code).nom;
