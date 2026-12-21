/* Carte de gauche à droite : tables, vues, indicateurs. Elle montre aussi le SQL qui calcule. */

import { $, E, TYPES, bouton, el, mot, noeud, nombre, observe, svg } from "./outils.js";

let finAnimation = 0;
const objetDe = (id) => noeud(id).objet ?? id;

/** Range les objets par distance aux tables, puis limite les croisements. */
function couches() {
  const { noeuds, aretes, ordre } = E.etat;
  const rang = Object.fromEntries(noeuds.filter((n) => n.genre === "table").map((n) => [n.id, 0]));
  for (const v of ordre) rang[v] = 1;
  const lectures = aretes.filter((a) => a.nature === "lecture");
  for (const v of ordre)  // l'ordre va de l'amont vers l'aval : une passe suffit, même avec un cycle
    for (const a of lectures) if (a.cible === v) rang[v] = Math.min(ordre.length, Math.max(rang[v], rang[a.source] + 1));
  const niveaux = [];
  for (const [id, r] of Object.entries(rang)) (niveaux[r] ??= []).push(id);
  const remplis = niveaux.filter(Boolean);
  const fin = noeuds.filter((n) => ["indicateur", "dynamique"].includes(n.genre)).map((n) => n.id);
  const place = Object.fromEntries(fin.map((id, i) => [id, i]));
  for (const niveau of [...remplis].reverse()) {
    const poids = Object.fromEntries(niveau.map((id) => {
      const p = aretes.filter((a) => objetDe(a.source) === id && objetDe(a.cible) !== id)
        .map((a) => place[objetDe(a.cible)]).filter((x) => x !== undefined);
      return [id, p.length ? p.reduce((x, y) => x + y) / p.length : 99];
    }));
    niveau.sort((a, b) => poids[a] - poids[b]);
    niveau.forEach((id, i) => { place[id] = i; });
  }
  return [...remplis, fin];
}

/** Chemins à mettre en avant : la chaîne lue, sinon tout ce qui part du nœud choisi. */
export function cheminsLus() {
  if (!E.selection) return [];
  const tous = [...E.selection.amont, ...E.selection.aval];
  if (!E.face) return tous;
  const lus = tous.filter((c) => [c.noeuds[0], c.noeuds.at(-1)].includes(E.face) && c.effet === E.effet);
  return lus.length ? lus : tous;
}
function visibles() {
  if (!E.selection) return null;
  const chemins = cheminsLus();
  return {
    noeuds: new Set([E.selection.noeud, E.face, ...chemins.flatMap((c) => c.noeuds)]),
    aretes: new Set(chemins.flatMap((c) => c.aretes)),
  };
}

/** L'expression SQL sous le nom de la colonne : le calcul se lit sans quitter la carte. */
function formule(colonne) {
  const a = E.etat.aretes.find((x) => x.cible === colonne.id && ["appartenance", "comptage"].includes(x.nature));
  const texte = a?.occurrences[0].fragment.replace(/\s+/g, " ").replace(/\s+AS\s+("[^"]*"|\S+)$/i, "");
  if (!texte || texte === colonne.nom) return null;
  return el("span", { class: "formule", title: texte }, "= ", texte);
}
function resultat(id) {
  const o = observe(id);
  return o && el("div", { class: `resultat ${o.observe}` }, mot(o.observe));
}

export function dessinerCarte(choisir) {
  const vus = visibles();
  const carte = $("carte");
  const toile = carte.querySelector(".toile") ?? carte.appendChild(el("div", { class: "toile" }));
  const case_ = (n, classe, ...contenu) => bouton(contenu, "n:" + n.id, () => choisir(E.selection?.noeud === n.id ? null : n.id), {
    class: `${classe} ${vus?.noeuds.has(n.id) ? "sur" : ""}`, "data-noeud": n.id,
    "aria-pressed": String(E.selection?.noeud === n.id),
  });
  const { etat } = E;
  carte.classList.toggle("isole", Boolean(vus));
  if (E.animer) {  // la classe est retirée ensuite : un état ne dépend jamais d'une animation
    carte.classList.add("anime");
    clearTimeout(finAnimation);
    finAnimation = setTimeout(() => carte.classList.remove("anime"), 1800);
  }
  const colonnes = couches();
  toile.replaceChildren(...colonnes.map((ids, rang) => el("div", { class: "couche" }, ids.map((id) => {
    const n = noeud(id), o = observe(id);
    const classes = `objet ${n.genre} ${o ? "o-" + o.observe : ""} rang-${Math.min(rang, 6)}`;
    if (n.genre === "indicateur") {
      const d = etat.depart.indicateurs[id], unite = etat.indicateurs[id].unite ?? "";
      const avant = d.erreur ? "en erreur" : `${nombre(d.valeur)} ${unite}`;
      return el("div", { class: classes }, case_(n, "", el("strong", {}, n.nom), el("span", { class: "chiffre" }, avant)), resultat(id));
    }
    if (n.genre === "dynamique")
      return el("div", { class: classes }, case_(n, "sur", el("strong", {}, n.nom), el("span", { class: "genre" }, "requête dynamique, "), mot("inconnu")));
    const filtre = n.filtre && etat.textes[n.fichier].slice(...n.filtre).replace(/\s+/g, " ").replace(/;$/, "");
    return el("div", { class: classes },
      case_(n, "entete", n.nom, " ", el("span", { class: "genre" }, n.genre, n.statut && n.statut !== "analysee" ? ` · ${n.statut === "partielle" ? "analyse partielle" : "non analysée"}` : ""),
        filtre && el("span", { class: "formule", title: filtre }, filtre)),
      etat.noeuds.filter((x) => x.genre === "colonne" && x.objet === id).map((c) => case_(c, "colonne", c.nom, n.genre === "vue" && formule(c))),
      resultat(id));
  }))));
  tracer(vus);
}

/** Place les liens après la mise en page. Rappelée quand la largeur change. */
export function tracer(vus = visibles()) {
  const toile = document.querySelector(".toile");
  if (!toile) return;
  toile.querySelector(":scope > svg")?.remove();
  const origine = toile.getBoundingClientRect();
  const boites = {};
  for (const b of toile.querySelectorAll("[data-noeud]")) {
    const r = b.getBoundingClientRect();
    boites[b.dataset.noeud] = { g: r.left - origine.left, d: r.right - origine.left, y: r.top - origine.top + Math.min(16, r.height / 2) };
  }
  const dessin = svg("svg", { "aria-hidden": "true" });
  const decalage = { valeur: 0, population: -7, structure: 7, declaration: 0 };
  const position = { valeur: 0.74, population: 0.6, structure: 0.82, declaration: 0.5 };
  const tracees = E.etat.aretes.filter((a) => !["appartenance", "comptage"].includes(a.nature)  // déjà dans la vue
    && (a.nature !== "reference" || vus?.aretes.has(a.id)));  // double un lien V ou P
  tracees.sort((a, b) => Number(vus?.aretes.has(a.id) ?? 0) - Number(vus?.aretes.has(b.id) ?? 0));
  const ordre = vus ? [...vus.aretes] : [];
  for (const a of tracees) {
    const s = boites[a.source], c = boites[a.cible], o = decalage[a.type], sur = vus?.aretes.has(a.id);
    const [x1, y1, x2, y2] = [s.d, s.y + o, c.g - 9, c.y + o];
    const ecart = Math.max(50, Math.abs(x2 - x1) / 2);
    const p = [[x1, y1], [x1 + ecart, y1], [x2 - ecart, y2], [x2, y2]];
    const t = position[a.type], u = 1 - t;
    const point = (i) => u ** 3 * p[0][i] + 3 * u * u * t * p[1][i] + 3 * u * t * t * p[2][i] + t ** 3 * p[3][i];
    const marque = TYPES[a.type][0] + (a.certitude === "ambigue" ? "?" : "") + (a.conteste ? "!" : "");
    const trace = `M${p[0]} C${p[1]} ${p[2]} ${p[3]}`;
    const g = svg("g", { class: `lien-carte ${a.type} ${vus && !sur ? "attenue" : ""}` },
      svg("path", { class: `arc ${a.type}`, d: trace }), svg("path", { class: "fleche", d: `M${x2 + 9},${y2} l-10,-5 v10 z` }));
    if (!vus || sur) g.append(svg("g", { class: "pastille" }, svg("circle", { cx: point(0), cy: point(1), r: marque.length > 1 ? 12 : 9 }),
      svg("text", { x: point(0), y: point(1) + 4 }, marque)));
    if (E.animer && sur) {  // un point parcourt la chaîne une fois, dans le sens du calcul
      const mobile = svg("circle", { class: "mobile", r: 6 });
      mobile.style.offsetPath = `path("${trace}")`;
      mobile.style.animationDelay = `${ordre.indexOf(a.id) * 0.28}s`;
      g.append(mobile);
    }
    dessin.append(g);
  }
  toile.prepend(dessin);
}

/** Flèches du clavier : va vers la case la plus proche dans la direction demandée. */
export function deplacer(touche) {
  const ici = document.activeElement;
  const sens = { ArrowLeft: [0, -1], ArrowRight: [0, 1], ArrowUp: [1, -1], ArrowDown: [1, 1] }[touche];
  if (!sens || !ici?.dataset?.noeud) return false;
  const centre = (n) => { const r = n.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; };
  const [axe, signe] = sens, depart = centre(ici), travers = axe ? 3 : 0.3;
  const candidats = [...document.querySelectorAll("[data-noeud]")].map((n) => {
    const c = centre(n);
    return { n, loin: (c[axe] - depart[axe]) * signe, cote: Math.abs(c[1 - axe] - depart[1 - axe]) };
  }).filter((c) => c.loin > 4 && (axe === 0 || c.cote < 40));
  candidats.sort((a, b) => a.loin + a.cote * travers - b.loin - b.cote * travers);
  candidats[0]?.n.focus();
  return true;
}
