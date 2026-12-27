/* État partagé, construction du DOM et échanges avec le serveur local. */

export const E = {
  etat: null,       // tout l'exercice, recalculé par le serveur
  selection: null,  // chemins et effets du nœud choisi
  face: null,       // consommateur (ou colonne) dont on lit la chaîne de preuve
  effet: null,      // effet lu dans cette chaîne
  etape: "suivre",
  script: 0,        // script affiché à l'étape Décider
  strategie: null,  // stratégie lue, avant d'être retenue
  brouillons: {},   // textes en cours de saisie, gardés d'un affichage à l'autre
  animer: false,    // vrai seulement juste après un choix ou un essai
};

export const EFFETS = { valeur: "Valeur", population: "Population", structure: "Structure" };
export const TYPES = {
  valeur: ["V", "Entre dans le calcul"],
  population: ["P", "Filtre ou regroupe les lignes"],
  structure: ["S", "Doit exister pour répondre"],
  declaration: ["D", "Déclaré à la main"],
};
export const MOTS = {
  casse: "casse", intact: "intact", inconnu: "inconnu", conteste: "contesté",
  erreur: "ne répond plus", identique: "inchangé", identique_vide: "aucune ligne à comparer",
  valeurs_differentes: "valeurs différentes, sans erreur", colonnes_differentes: "noms de colonnes différents",
  instable: "change à chaque lecture", non_comparable: "déjà en erreur au départ", non_interroge: "non vérifiable",
  partielle: "analyse partielle", non_analysee: "non analysée",
};
export const SIGNES = {
  casse: "✕", erreur: "✕", valeurs_differentes: "≠", colonnes_differentes: "≠", identique: "✓", intact: "✓",
};

export const $ = (id) => document.getElementById(id);
export const nombre = (v) => (typeof v === "number" ? v.toLocaleString("fr-FR") : v ?? "vide");
export const pluriel = (n, mot, mots = mot + "s") => `${n} ${n > 1 ? mots : mot}`;
export const noeud = (id) => E.etat.noeuds.find((n) => n.id === id);
export const arete = (id) => E.etat.aretes.find((a) => a.id === id);
export const estTable = (id) => noeud(id)?.genre === "table";
export const observe = (nom) => E.etat.simulation?.objets.find((o) => o.nom === nom);

export function el(balise, attributs = {}, ...enfants) {
  const e = document.createElement(balise);
  for (const [k, v] of Object.entries(attributs ?? {})) {
    if (k.startsWith("on")) e.addEventListener(k.slice(2), v);
    else if (v === true) e.setAttribute(k, "");
    else if (v !== false && v != null) e.setAttribute(k, v);
  }
  e.append(...enfants.flat(Infinity).filter((x) => x != null && x !== false));
  return e;
}
export function svg(balise, attributs = {}, ...enfants) {
  const e = document.createElementNS("http://www.w3.org/2000/svg", balise);
  for (const [k, v] of Object.entries(attributs)) e.setAttribute(k, v);
  e.append(...enfants);
  return e;
}
export const bouton = (texte, cle, action, attributs = {}) =>
  el("button", { type: "button", "data-cle": cle, onclick: action, ...attributs }, texte);
export const mot = (code) =>
  el("span", { class: `etat ${code}` }, `${SIGNES[code] ?? "?"} ${MOTS[code] ?? code}`);
export const lettre = (type) => el("span", { class: `lettre ${type}`, title: TYPES[type][1] }, TYPES[type][0]);

export async function appeler(chemin, options) {
  let reponse;
  try { reponse = await fetch(chemin, options); }
  catch { throw new Error("Le serveur ne répond plus. Relancez-le dans le terminal : votre travail est enregistré."); }
  if (!reponse.ok) {
    const erreur = new Error((await reponse.json()).erreur);
    erreur.perime = reponse.status === 409;
    throw erreur;
  }
  return reponse;
}
export const lire = async (chemin) => (await appeler(chemin)).json();
export function dire(texte, erreur = false) {
  $("message").textContent = texte;
  $("message").classList.toggle("erreur", erreur);
}
export async function telecharger(chemin, nom) {
  const url = URL.createObjectURL(await (await appeler(chemin)).blob());
  el("a", { href: url, download: nom }).click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  dire(`${nom} est prêt dans vos téléchargements.`);
}
