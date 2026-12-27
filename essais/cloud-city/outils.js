// Fabrique d'éléments, mise en forme et appels au serveur local.

export const DESTIN = { accepte: "acceptée", doublon: "doublon", rejet: "rejetée", conflit: "en conflit", suspendu: "suspendue" };
export const TECHNIQUE = { en_cours: "En cours, ou arrêté sans trace", terminee: "Terminé", interrompue: "Interrompu", echec: "En échec" };
export const METIER = { autorisee: "Autorisée", bloquee: "Bloquée", non_evaluee: "Non évaluée" };

export function el(nom, attributs = {}, ...enfants) {
  const noeud = document.createElement(nom);
  for (const [cle, valeur] of Object.entries(attributs)) {
    if (valeur === null || valeur === undefined || valeur === false) continue;
    if (cle.startsWith("on")) noeud.addEventListener(cle.slice(2), valeur);
    else if (cle === "classe") noeud.className = valeur;
    else if (cle === "valeur") noeud.value = valeur;
    else if (cle === "style") for (const [p, v] of Object.entries(valeur)) noeud.style.setProperty(p, v);
    else noeud.setAttribute(cle, valeur === true ? "" : valeur);
  }
  const gardes = enfants.flat(3).filter((x) => x !== null && x !== undefined && x !== false);
  // Espace insécable avant la ponctuation double, sauf dans le texte brut d'un fichier.
  noeud.append(...gardes.map((x) => (nom !== "code" && typeof x === "string" ? x.replace(/ ([?:;!»])/g, "\u00a0$1") : x)));
  return noeud;
}

export const bouton = (texte, cle, action, options = {}) =>
  el("button", { type: "button", "data-cle": cle, onclick: action, ...options }, texte);

const format = new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR" });
const formatSigne = new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR", signDisplay: "exceptZero" });
export const euros = (ct) => (ct === null || ct === undefined ? "non calculable" : format.format(ct / 100));
export const eurosSignes = (ct) => formatSigne.format(ct / 100);
export const pluriel = (n, un, plusieurs) => `${n.toLocaleString("fr-FR")} ${n > 1 ? plusieurs : un}`;
export const heure = (iso) => new Date(iso).toLocaleTimeString("fr-FR");
export const dateHeure = (iso) => new Date(iso).toLocaleString("fr-FR");

export function definitions(paires) {
  return el("dl", {}, paires.map(([nom, valeur]) => [el("dt", {}, nom), el("dd", {}, valeur)]));
}

export function tableau(entetes, lignes) {
  return el("div", { classe: "defile", tabindex: "0", role: "group", "aria-label": "Tableau, défilable" },
    el("table", {},
      el("thead", {}, el("tr", {}, entetes.map(([texte, classe]) => el("th", { scope: "col", classe }, texte)))),
      el("tbody", {}, lignes)));
}

export async function appeler(chemin, corps) {
  let reponse;
  try {
    reponse = await fetch(chemin, corps === undefined ? {} : {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(corps),
    });
  } catch {
    throw new Error("Le serveur local ne répond plus. Relancez la commande de démonstration, puis rechargez la page.");
  }
  const donnees = await reponse.json();
  if (!reponse.ok) throw new Error(donnees.erreur);
  return donnees;
}

// Lire dans le texte brut, sans interpréter : on montre ce qui est arrivé, même invalide.
const MONTANT = /("net_ct"\s*:\s*)([^,}]*)/;
const IDENTIFIANT = /("event_id"\s*:\s*)("(?:[^"\\]|\\.)*"|[^,}]*)/;
export function lireBrut(brut) {
  const montant = brut.match(MONTANT)?.[2].trim();
  let identifiant = brut.match(IDENTIFIANT)?.[2].trim();
  try { identifiant = String(JSON.parse(identifiant)); } catch { /* reste tel quel */ }
  return { identifiant, montant };
}
// Fonctions de remplacement : un « $ » saisi ne doit pas être interprété.
export const changerMontant = (brut, litteral) => brut.replace(MONTANT, (_, debut) => debut + litteral);
export const changerIdentifiant = (brut, texte) => brut.replace(IDENTIFIANT, (_, debut) => debut + JSON.stringify(texte));
