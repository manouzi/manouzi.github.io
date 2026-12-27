// Construction du DOM, formats et échanges avec le serveur. Aucune règle métier ici.

const SVG = "http://www.w3.org/2000/svg";
const BALISES_SVG = new Set(["svg", "g", "rect", "line", "path", "circle", "text"]);
export const $ = (id) => document.getElementById(id);

export function h(nom, attributs, ...enfants) {
  const el = BALISES_SVG.has(nom) ? document.createElementNS(SVG, nom) : document.createElement(nom);
  for (const [cle, valeur] of Object.entries(attributs ?? {})) {
    if (cle.startsWith("on")) el.addEventListener(cle.slice(2), valeur);
    else if (valeur === true) el.setAttribute(cle, "");
    else if (valeur !== false && valeur != null) el.setAttribute(cle, valeur);
  }
  const visibles = enfants.flat(Infinity).filter((e) => e != null && e !== false);
  // Espace insécable avant la ponctuation double, sauf dans le code.
  el.append(...visibles.map((e) => (typeof e === "string" && nom !== "code" ? e.replace(/ ([?:;!%»€])/g, "\u00a0$1") : e)));
  return el;
}

export const nombre = (n) => n.toLocaleString("fr-FR");
export const euros = (c) =>
  (c / 100).toLocaleString("fr-FR", { style: "currency", currency: "EUR", minimumFractionDigits: c % 100 ? 2 : 0 });
export const ecart = (c) => (c > 0 ? "+" : "") + euros(c);
export const heure = (iso) => iso.slice(11, 16);
export const pluriel = (n, mot) => `${nombre(n)} ${mot}${n > 1 ? "s" : ""}`;

export const etiquette = (genre, texte) => h("span", { class: `etiquette ${genre}` }, texte);
export const lien = (adresse, texte, classe) => h("a", { href: `#${adresse}`, class: classe }, texte);
export const bouton = (id, texte, action, options = {}) => h("button", { type: "button", id, onclick: action, ...options }, texte);

export function tableau(titre, entetes, lignes, { n = [], haut = false } = {}) {
  const cadre = haut ? { class: "defile haut", tabindex: 0, role: "region", "aria-label": titre } : { class: "defile" };
  return h("div", cadre, h("table", {},
    h("caption", { class: "invisible" }, titre),
    h("thead", {}, h("tr", {}, entetes.map((e, i) => h("th", { scope: "col", class: n.includes(i) && "n" }, e)))),
    h("tbody", {}, lignes.map((ligne) => h("tr", { class: ligne.classe },
      (ligne.cellules ?? ligne).map((c, i) => h(i ? "td" : "th", { class: n.includes(i) && "n", scope: i ? null : "row" }, c)))))));
}

export function repli(titre, ...contenu) {
  return h("details", {}, h("summary", {}, titre), contenu);
}

export function provenance(fichier, requetes) {
  return repli("D'où vient ce résultat ?", h("p", {}, "Fichier : ", h("code", {}, fichier)), requetes.map((r) => h("p", {}, h("code", {}, r))));
}

// Affiche un contenu dès qu'il arrive, ou un message lisible s'il n'arrive pas.
export function differe(promesse, dessiner) {
  const cadre = h("div", { class: "differe" }, h("p", { class: "discret" }, "Lecture…"));
  promesse.then((d) => cadre.replaceChildren(...[dessiner(d)].flat()), (e) => cadre.replaceChildren(h("p", {}, e.message)));
  return cadre;
}

export async function appeler(chemin, corps) {
  let reponse;
  try {
    reponse = await fetch(chemin, corps && { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(corps) });
  } catch {
    throw new Error("Le serveur local ne répond plus. Relancez-le dans le terminal, puis rechargez la page. Vos réponses en cours sont conservées dans ce navigateur.");
  }
  const contenu = (reponse.headers.get("Content-Type") ?? "").includes("json") ? await reponse.json() : await reponse.text();
  if (!reponse.ok) throw new Error(contenu.erreur ?? "Réponse inattendue du serveur.");
  return contenu;
}
