// Fabrique d'éléments et mise en forme des montants.

export const $ = (id) => document.getElementById(id);

export const ETATS = {
  perimetre_incomparable: "Périmètre incomparable",
  entree_invalide: "Entrée invalide",
  incomplet: "Incomplet",
  ecart: "Écart",
};

/** Crée un élément. Les textes passent par append : jamais d'HTML interprété. */
export function h(balise, attributs, ...enfants) {
  const e = document.createElement(balise);
  for (const [nom, valeur] of Object.entries(attributs || {})) {
    if (nom.startsWith("on")) e.addEventListener(nom.slice(2), valeur);
    else if (valeur === true) e.setAttribute(nom, "");
    else if (valeur !== null && valeur !== undefined && valeur !== false) e.setAttribute(nom, valeur);
  }
  e.append(...propres(enfants));
  return e;
}

const propres = (liste) => liste.flat(Infinity).filter((x) => x !== null && x !== undefined && x !== false);

export const remplir = (e, ...enfants) => e.replaceChildren(...propres(enfants));

/** Centimes entiers vers euros, sans flottant. */
export function euros(ct, avecPlus = false) {
  if (ct === null || ct === undefined) return "non chiffré";
  const absolu = Math.abs(ct);
  const entier = String(Math.trunc(absolu / 100)).replace(/\B(?=(\d{3})+$)/g, "\u00a0");
  const signe = ct < 0 ? "−" : avecPlus && ct > 0 ? "+" : "";
  return `${signe}${entier},${String(absolu % 100).padStart(2, "0")}\u00a0€`;
}

export const montant = (ct, plus) => h("span", { class: "montant" }, euros(ct, plus));

export const nombre = (n, singulier, pluriel = `${singulier}s`) => `${n} ${n > 1 ? pluriel : singulier}`;

export function jour(iso) {
  if (!iso) return "";
  return new Date(iso).toLocaleString("fr-FR", { dateStyle: "medium", timeStyle: "short" });
}
