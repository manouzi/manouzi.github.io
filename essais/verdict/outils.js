// Petites aides sans état : construire des éléments, écrire des nombres, appeler le moteur.

export const $ = (id) => document.getElementById(id);

export const STATUTS = {
  detectee: "détectée",
  survivante: "survivante",
  latente: "montants inchangés",
  sans_effet: "sans effet ici",
  non_evaluee: "non évaluée",
};

const formatNombre = new Intl.NumberFormat("fr-FR");
export const nombre = (v) =>
  v === null || v === undefined ? "—" : formatNombre.format(v).replace("-", "−");
export const signe = (v) => (v > 0 ? "+" : "") + nombre(v);
export const copie = (v) => JSON.parse(JSON.stringify(v));

function remplir(noeud, enfants) {
  noeud.append(...enfants.flat(2).filter((e) => e !== null && e !== undefined && e !== false));
  return noeud;
}

export function el(balise, proprietes = {}, ...enfants) {
  const noeud = document.createElement(balise);
  for (const [cle, valeur] of Object.entries(proprietes)) {
    if (cle in noeud) noeud[cle] = valeur;
    else noeud.setAttribute(cle, valeur);
  }
  return remplir(noeud, enfants);
}

export function svg(balise, attributs = {}, ...enfants) {
  const noeud = document.createElementNS("http://www.w3.org/2000/svg", balise);
  for (const [cle, valeur] of Object.entries(attributs)) noeud.setAttribute(cle, valeur);
  return remplir(noeud, enfants);
}

export const statut = (code) => el("span", { className: `statut ${code}` }, STATUTS[code]);

export function montrerPanne(message) {
  $("panne-reseau").textContent = message ?? "";
  $("panne-reseau").hidden = !message;
}

// Renvoie { ok, contenu }. Un refus expliqué (400) est rendu à l'appelant s'il sait l'afficher.
export async function appeler(chemin, corps, { refusAttendu = false } = {}) {
  try {
    const reponse = await fetch(chemin, corps && {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(corps),
    });
    const contenu = await reponse.json();
    montrerPanne(reponse.ok || refusAttendu ? null : contenu.erreur);
    return { ok: reponse.ok, contenu };
  } catch {
    montrerPanne("Le moteur local ne répond pas. Votre travail est conservé. Relancez « uv run python -m verdict » dans le dossier du projet, puis réessayez.");
    return { ok: false, contenu: null };
  }
}
