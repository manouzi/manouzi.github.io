// Étape 2 : partir des chiffres d'un rapport contesté et remonter aux causes possibles.

import { contenuDetail, resteACacher } from "./banc.js";
import * as E from "./etat.js";
import { $, appeler, el, nombre } from "./outils.js";

let jeton = 0;
let resultat = null;

const enquete = () => E.jeu().enquete;
const lire = (cle) => (cle.startsWith("pays:") ? enquete().pays[cle.slice(5)] : enquete()[cle]) ?? "";
const ecrire = (cle, valeur) => {
  if (cle.startsWith("pays:")) enquete().pays[cle.slice(5)] = valeur;
  else enquete()[cle] = valeur;
};
const mystere = () => enquete().numero !== null;

export async function actualiserEnquete() {
  const mien = ++jeton;
  const verrou = resteACacher() && !enquete().ouverte;
  $("enquete-verrou").hidden = !verrou;
  $("enquete-corps").hidden = verrou;
  if (verrou) return;
  const { ok, contenu } = await appeler("/api/enquete", E.demande({ indices: E.indices() }), { refusAttendu: true });
  if (mien !== jeton || !contenu) return;
  if (!ok) {
    // Une saisie illisible garde les champs en place : on corrige sans rien perdre.
    $("enquete-conclusion").replaceChildren(el("h2", {}, "Enquête en attente"), el("p", {}, contenu.erreur));
    $("enquete-causes").replaceChildren();
    $("enquete-trajet").replaceChildren();
    if (!resultat) $("indices").replaceChildren();
    return;
  }
  const memesChamps = resultat && JSON.stringify(resultat.cles) === JSON.stringify(contenu.cles);
  resultat = contenu;
  if (!memesChamps || !$("indices").childElementCount) dessinerIndices();
  else actualiserIndices();
  afficherConclusion();
  afficherCauses();
  await afficherTrajet(mien);
}

// --- Chiffres relevés ----------------------------------------------------------------------------

function dessinerIndices() {
  $("indices").replaceChildren(...resultat.cles.map(({ cle, libelle }) => {
    const id = `indice-${cle.replace(":", "-")}`;
    const saisie = el("input", { type: "text", id, autocomplete: "off", inputMode: "numeric", placeholder: "inconnu" });
    saisie.dataset.cle = cle;
    saisie.addEventListener("input", () => {
      ecrire(cle, saisie.value);
      enquete().numero = null;
      E.enregistrer();
      actualiserEnquete();
    });
    const demander = el("button", { type: "button", "aria-label": `Demander : ${libelle}` }, "Demander");
    demander.dataset.demander = cle;
    demander.addEventListener("click", () => demanderChiffre(cle));
    return el("div", { className: "indice" }, el("label", { htmlFor: id }, libelle), saisie, demander,
      el("span", { className: "discret", id: `${id}-ref` }));
  }));
  actualiserIndices();
}

function actualiserIndices() {
  for (const { cle } of resultat.cles) {
    const saisie = $("indices").querySelector(`[data-cle="${cle}"]`);
    if (saisie !== document.activeElement || mystere()) saisie.value = lire(cle);
    $("indices").querySelector(`[data-demander="${cle}"]`).hidden = !mystere() || lire(cle) !== "";
    $(`${saisie.id}-ref`).textContent = `juste : ${nombre(resultat.hypotheses[0].signature[cle])}`;
  }
  $("titre-rapport").textContent = mystere() ? `Rapport n° ${enquete().numero}` : "Chiffres du rapport";
  $("aide-rapport").textContent = mystere()
    ? "Ce rapport est juste, ou contient une des six erreurs. Demandez le moins de chiffres possible."
    : "En centimes. Laissez vide ce que vous ignorez. Un pays absent du rapport vaut 0.";
}

async function nouveauRapport() {
  E.memoriser();
  E.viderEnquete();
  enquete().numero = Math.floor(Math.random() * 10000);
  await demanderChiffre("total");
}

async function demanderChiffre(cle) {
  const { ok, contenu } = await appeler("/api/rapport", E.demande({ numero: enquete().numero, cles: [cle] }));
  if (!ok) return;
  ecrire(cle, nombre(contenu.valeurs[cle]));
  E.enregistrer();
  await actualiserEnquete();
  $("annonce").textContent = resultat.conclusion.titre;
  // Le bouton pressé disparaît : le focus passe au suivant, sinon au résultat.
  const suivant = [...$("indices").querySelectorAll("[data-demander]")].find((b) => !b.hidden);
  (suivant ?? $("nouveau-rapport")).focus({ preventScroll: true });
}

// --- Conclusion et causes ------------------------------------------------------------------------

const nomCourt = (code) => (code === "REF" ? "rapport juste" : code);

function afficherConclusion() {
  const { conclusion, prochain, indices } = resultat;
  const blocs = [el("h2", {}, conclusion.titre), el("p", {}, conclusion.texte)];
  if (mystere() && !prochain) {
    blocs.push(el("p", {}, `Trouvé en ${indices.length} chiffre${indices.length > 1 ? "s" : ""}.`));
  }
  if (prochain) {
    const question = [
      el("p", {}, prochain.texte),
      indices.length
        ? el("ul", { className: "reponses" }, prochain.options.map((o) => el("li", {},
          el("strong", {}, typeof o.valeur === "number" ? nombre(o.valeur) : o.valeur), ` → ${o.codes.map(nomCourt).join(", ")}`)))
        : null,
    ];
    blocs.push(mystere()
      ? el("details", {}, el("summary", {}, "Quelle est la question la plus utile ?"), question)
      : el("div", { className: "question" }, el("h3", {}, "Question suivante"), question));
  }
  $("enquete-conclusion").replaceChildren(...blocs);
}

function afficherCauses() {
  const releves = new Map(resultat.indices.map((i) => [i.cle, i.valeur]));
  const lignes = resultat.hypotheses.map((h) => {
    const nom = h.code === "REF" ? "Rapport juste" : `${h.code} · ${h.intitule}`;
    const cellules = resultat.cles.map(({ cle }) => {
      if (!h.signature) return el("td", { className: "nombre eteint" }, "?");
      const valeur = h.signature[cle];
      const contredit = releves.has(cle) && releves.get(cle) !== valeur;
      return el("td", { className: `nombre ${releves.has(cle) ? (contredit ? "contredit" : "concorde") : ""}` },
        nombre(valeur), releves.has(cle) && el("span", { className: "hors-ecran" }, contredit ? " contredit" : " concorde"));
    });
    const verdict = h.erreur ? "non évaluée" : h.compatible ? "possible" : "écartée";
    return el("tr", { className: h.compatible || h.erreur ? "" : "ecartee" }, el("th", { scope: "row" }, nom), cellules, el("td", {}, verdict));
  });
  $("enquete-causes").replaceChildren(el("div", { className: "defile" }, el("table", {},
    el("caption", {}, "Ce que chaque cause afficherait, en centimes"),
    el("thead", {}, el("tr", {}, el("th", { scope: "col" }, "Cause"),
      resultat.cles.map((c) => el("th", { scope: "col", className: "nombre" }, c.libelle)), el("th", { scope: "col" }, "Verdict"))),
    el("tbody", {}, lignes))));
}

async function afficherTrajet(mien) {
  const [seul, ...autres] = resultat.suspects;
  if (!seul || autres.length || seul === "REF") { $("enquete-trajet").replaceChildren(); return; }
  const { ok, contenu } = await appeler("/api/detail", E.demande({ variante: seul }));
  if (ok && mien === jeton) $("enquete-trajet").replaceChildren(...contenuDetail(contenu));
}

export function installerEnquete() {
  $("nouveau-rapport").addEventListener("click", nouveauRapport);
  $("effacer-indices").addEventListener("click", () => {
    E.memoriser();
    E.viderEnquete();
    E.enregistrer();
    actualiserEnquete();
  });
  $("ouvrir-enquete").addEventListener("click", async () => {
    enquete().ouverte = true;
    E.enregistrer();
    await actualiserEnquete();
    $("nouveau-rapport").focus();
  });
}
