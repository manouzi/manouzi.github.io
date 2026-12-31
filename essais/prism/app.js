/* Point d'entrée : relie la carte, les étapes et le serveur. Aucun résultat n'est calculé ici. */

import { $, E, TYPES, appeler, bouton, dire, el, estTable, lettre, lire, noeud, svg } from "./outils.js";
import { deplacer, dessinerCarte, tracer } from "./carte.js";
import { ETAPES, constat, dessinerPanneau, lireFace } from "./etapes.js";

let file = Promise.resolve();  // une action à la fois : chacune part de l'état laissé par la précédente
let essaiAffiche = "";

function tenter(fonction) {
  file = file.then(fonction).catch(async (e) => {
    if (e.perime) await charger(E.selection?.noeud).catch(() => {});
    dire(e.message, true);
  });
  return file;
}
const envoyer = async (demande) => {
  const reponse = await appeler("/api/action", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...demande, jeton: E.etat?.jeton }),
  });
  return reponse.json();
};
const agir = (demande, texte) => tenter(async () => {
  E.etat = await envoyer(demande);
  await selectionner(E.selection?.noeud, true);
  afficher();
  dire(typeof texte === "function" ? texte() : texte ?? "");
});

async function selectionner(id, garder = false) {
  const { face, effet } = E;
  E.selection = id && noeud(id) ? await lire("/api/selection?noeud=" + encodeURIComponent(id)) : null;
  lireFace();
  const chemins = E.selection ? [...E.selection.amont, ...E.selection.aval] : [];
  const connues = E.selection ? { ...E.selection.effets_amont, ...E.selection.effets_aval } : {};
  if (garder && face in connues && (!effet || chemins.some((c) => c.effet === effet))) Object.assign(E, { face, effet });
  if (E.etape !== "suivre") E.face = null;  // après un essai, la carte montre toute la propagation
}
const choisir = (id) => tenter(async () => {
  await selectionner(id);
  E.animer = true;
  if (E.selection) {
    if (E.etape !== "suivre") { E.etape = "suivre"; lireFace(); }
    if (estTable(noeud(id).objet) && !E.etat.simulation) proposer(id);
  }
  history.replaceState(null, "", E.selection ? "#" + encodeURIComponent(id) : location.pathname);
  afficher();
  dire("");
});
function proposer(colonne) {
  const s = E.etat.suggestion;
  if ($("colonne").value !== colonne || !$("nouveau").value) $("nouveau").value = s?.colonne === colonne ? s.nouveau : "";
  $("colonne").value = colonne;
}
const lancer = () => tenter(async () => {
  const colonne = $("colonne").value, nouveau = $("nouveau").value.trim();
  if (!nouveau) { $("nouveau").focus(); throw new Error("Indiquez d'abord le nouveau nom de la colonne."); }
  E.etat = await envoyer({ action: "simuler", colonne, nouveau });
  Object.assign(E, { etape: "essayer", strategie: null, script: 0, animer: true });
  delete E.brouillons.decision;
  await selectionner(colonne);
  afficher();
  dire("");
});
function aller(etape) {
  E.etape = etape;
  if (etape === "suivre" && E.selection && !E.face) lireFace();
  afficher();
  $("panneau").focus({ preventScroll: true });
}

function essaiCourant() {
  const s = E.etat.simulation;
  return Boolean(s && s.colonne === $("colonne").value && s.nouveau === $("nouveau").value.trim());
}
function boutonsQuestion() {
  $("essayer").hidden = essaiCourant();
  $("annuler").hidden = !E.etat.simulation;
}
function afficher() {
  const cle = document.activeElement?.dataset?.cle;
  const { etat } = E;
  $("projet").textContent = etat.projet;
  const colonnes = etat.noeuds.filter((n) => n.genre === "colonne" && estTable(n.objet)).map((n) => n.id);
  const choisie = $("colonne").value;
  $("colonne").replaceChildren(...colonnes.map((c) => el("option", { value: c }, c)));
  if (colonnes.includes(choisie)) $("colonne").value = choisie;
  const s = etat.simulation, signature = s ? `${s.colonne}>${s.nouveau}` : "";
  if (s && signature !== essaiAffiche) { $("colonne").value = s.colonne; $("nouveau").value = s.nouveau; }
  essaiAffiche = signature;
  boutonsQuestion();
  $("constat").textContent = constat();
  $("alertes").hidden = !etat.alertes.length;
  $("alertes").replaceChildren(...etat.alertes.map((a, i) => el("li", {}, a.texte, " ", a.abandon && bouton("Abandonner", "alerte:" + i, () => agir(a.abandon, "C'est retiré de votre exercice."), { class: "lien" }))));
  $("zero").textContent = etat.annulable ? "Annuler la remise à zéro" : "Remettre à zéro";
  dessinerCarte(choisir);
  dessinerPanneau({ agir, aller, rafraichir: afficher, essayer: { lancer, choisir, tenter } });
  $("limites").replaceChildren(...etat.limites.map((l) => el("li", {}, l)));
  E.animer = false;
  if (cle) document.querySelector(`[data-cle="${CSS.escape(cle)}"]`)?.focus({ preventScroll: true });
}
async function charger(id) {
  document.body.classList.remove("bloque");
  try { E.etat = await lire("/api/etat"); }
  catch (e) {  // un fichier illisible : on l'explique, et « Relire » suffit après correction
    document.body.classList.add("bloque");
    $("constat").textContent = "L’outil ne peut pas lire le projet. Corrigez le fichier, puis relisez.";
    throw e;
  }
  await selectionner(id, true);
  afficher();
  if (!E.etat.simulation && !$("nouveau").value) {
    const colonne = E.selection && estTable(noeud(id).objet) ? id : E.etat.suggestion?.colonne;
    if (colonne) proposer(colonne);
  }
  boutonsQuestion();
}

$("legende").append(...Object.entries(TYPES).map(([t, [, texte]]) =>
  el("li", {}, svg("svg", { viewBox: "0 0 40 16", "aria-hidden": "true", class: t }, svg("path", { class: `arc ${t}`, d: "M0,8 H40" })), lettre(t), texte)));
$("colonne").addEventListener("change", (e) => {
  const colonne = e.target.value, s = E.etat.simulation;
  $("nouveau").value = s?.colonne === colonne ? s.nouveau : "";
  proposer(colonne);
  choisir(colonne);
});
$("nouveau").addEventListener("input", () => E.etat && boutonsQuestion());
$("question").addEventListener("submit", (e) => { e.preventDefault(); lancer(); });
$("annuler").addEventListener("click", () => { E.etape = "suivre"; agir({ action: "annuler_simulation" }, "Essai abandonné."); });
$("relire").addEventListener("click", () => tenter(async () => {
  const avant = E.etat?.jeton;
  await charger(E.selection?.noeud);
  dire(avant === E.etat.jeton ? "Fichiers relus : rien n'a changé." : "Fichiers relus. Tout a été recalculé.");
}));
$("zero").addEventListener("click", () => tenter(async () => {
  const reprise = E.etat.annulable;
  E.etat = await envoyer({ action: reprise ? "annuler_remise_a_zero" : "reinitialiser" });
  Object.assign(E, { etape: "suivre", strategie: null, script: 0, brouillons: {} });
  $("nouveau").value = "";
  essaiAffiche = "";
  const colonne = E.etat.simulation?.colonne ?? E.etat.suggestion?.colonne;
  await selectionner(colonne);
  afficher();
  if (!E.etat.simulation && colonne) proposer(colonne);
  boutonsQuestion();
  dire(reprise ? "Votre travail est de retour." : "Exercice remis à zéro. Les fichiers du projet n'ont pas été modifiés.");
}));
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && E.selection && !["INPUT", "TEXTAREA", "SELECT"].includes(e.target.tagName)) { choisir(null); return; }
  if (e.target.role === "tab" && ["ArrowLeft", "ArrowRight"].includes(e.key)) {
    const i = ETAPES.findIndex(([id]) => id === E.etape), n = ETAPES.length;
    E.etape = ETAPES[(i + (e.key === "ArrowRight" ? 1 : n - 1)) % n][0];
    afficher();
    $("onglet-" + E.etape).focus();
    return;
  }
  if (deplacer(e.key)) e.preventDefault();
});
new ResizeObserver(() => E.etat && tracer()).observe($("carte"));

tenter(async () => {
  await charger(null);
  const demande = decodeURIComponent(location.hash.slice(1));
  const colonne = noeud(demande) ? demande : E.etat.simulation?.colonne ?? E.etat.suggestion?.colonne;
  if (E.etat.simulation) E.etape = E.etat.decision ? "decider" : "essayer";
  await selectionner(colonne);
  E.animer = true;
  afficher();
  if (!E.etat.simulation && estTable(noeud(colonne)?.objet)) proposer(colonne);
  boutonsQuestion();
  if (E.etat.simulation) dire("Vous reprenez l'essai de votre dernière séance.");
});
