// Démarrage, navigation, édition du jeu et fiches. L'interface n'évalue rien : le moteur répond.

import * as banc from "./banc.js";
import { actualiserEnquete, installerEnquete } from "./enquete.js";
import * as E from "./etat.js";
import { $, appeler, el } from "./outils.js";

const VUES = ["eprouver", "enqueter", "rendre"];
const NOMS = { piece: "Pièce", date: "Date", pays: "Pays", etat: "État", net_ct: "Net en centimes" };
let fiche = "campagne";

// --- Navigation ----------------------------------------------------------------------------------

const vueCourante = () => VUES.find((v) => location.hash === `#${v}`) ?? VUES[0];

function aller(vue) {
  if (vueCourante() === vue) montrerVue();
  else location.hash = vue;
}

async function montrerVue(deplacer = true) {
  const vue = vueCourante();
  for (const v of VUES) $(`vue-${v}`).hidden = v !== vue;
  for (const lien of document.querySelectorAll("nav a")) {
    if (lien.hash === `#${vue}`) lien.setAttribute("aria-current", "page");
    else lien.removeAttribute("aria-current");
  }
  if (deplacer) {
    scrollTo({ top: 0 });
    $("contenu").focus({ preventScroll: true });
  }
  await actualiserVue();
}

async function actualiserVue() {
  $("annuler").hidden = !E.peutAnnuler();
  if (vueCourante() === "enqueter") await actualiserEnquete();
  if (vueCourante() === "rendre") await afficherFiche();
}

async function toutActualiser() {
  E.enregistrer();
  marquerChangements();
  await banc.actualiser();
  await actualiserVue();
}

// --- Édition du jeu ------------------------------------------------------------------------------

let attente = null;
function donneesChangees() {
  E.oublierRapport();
  banc.oublierEtape();
  E.enregistrer();
  marquerChangements();
  $("annuler").hidden = false;
  clearTimeout(attente);
  attente = setTimeout(toutActualiser, 200);
}

// Une saisie entière dans un champ forme un seul retour en arrière.
function surSaisie(champ, changer) {
  let memorisee = false;
  champ.addEventListener("focus", () => { memorisee = false; });
  champ.addEventListener("input", () => {
    if (!memorisee) E.memoriser();
    memorisee = true;
    changer(champ.value);
    donneesChangees();
  });
}

function redessinerJeu() {
  $("choix-jeu").value = E.etat.jeu;
  $("note-jeu").textContent = E.origine().note;
  const { pieces } = E.jeu();
  const lignes = pieces.map((piece, i) => {
    const cellules = Object.keys(NOMS).map((champ) => {
      const nom = `${NOMS[champ]}, ligne ${i + 1}`;
      const choix = champ === "etat" ? [...new Set([...E.catalogue.etats, piece.etat])] : null;
      const saisie = choix
        ? el("select", { "aria-label": nom }, choix.map((e) => el("option", { value: e }, e || "(vide)")))
        : el("input", { type: "text", "aria-label": nom, autocomplete: "off", spellcheck: false });
      saisie.value = piece[champ];
      saisie.dataset.champ = champ;
      surSaisie(saisie, (v) => {
        piece[champ] = v;
        if (champ === "pays") dessinerAttentes();
      });
      return el("td", { className: champ === "net_ct" ? "nombre" : "" }, saisie);
    });
    const retirer = el("button", { type: "button", className: "discrete", "aria-label": `Retirer la ligne ${i + 1}` }, "×");
    retirer.addEventListener("click", () => {
      modifier(() => pieces.splice(i, 1));
      $("ajouter-piece").focus();
    });
    return el("tr", {}, cellules, el("td", {}, retirer));
  });
  if (!lignes.length) lignes.push(el("tr", {}, el("td", { colSpan: 6 }, "Aucune pièce. Ajoutez-en une ou rétablissez le jeu.")));
  $("table-pieces").tBodies[0].replaceChildren(...lignes);
  dessinerAttentes();
  marquerChangements();
}

function dessinerAttentes() {
  const { pieces, attentes } = E.jeu();
  const lus = pieces.map((p) => p.pays).filter((p) => /^[A-Z]{2}$/.test(p));
  const pays = [...new Set([...Object.keys(attentes.pays), ...lus])].sort();
  const champ = (nom, valeur, changer) => {
    const saisie = el("input", { type: "text", value: valeur, autocomplete: "off", inputMode: "numeric" });
    saisie.dataset.pays = nom;
    surSaisie(saisie, changer);
    return el("label", {}, nom, saisie);
  };
  $("attentes").replaceChildren(
    ...pays.map((p) => champ(p, attentes.pays[p] ?? "", (v) => { attentes.pays[p] = v; })),
    champ("Total", attentes.total, (v) => { attentes.total = v; }));
}

function marquerChangements() {
  const modifie = E.estModifie();
  const { pieces, attentes } = E.origine();
  $("marque-modifie").hidden = !modifie;
  $("retablir").hidden = !modifie;
  [...$("table-pieces").tBodies[0].rows].forEach((ligne, i) => {
    for (const s of ligne.querySelectorAll("[data-champ]")) s.classList.toggle("change", s.value !== pieces[i]?.[s.dataset.champ]);
  });
  for (const s of $("attentes").querySelectorAll("input")) {
    const { pays } = s.dataset;
    const juste = pays === "Total" ? attentes.total : attentes.pays[pays] ?? "";
    s.classList.toggle("change", s.value !== String(juste));
  }
}

// Action en un clic sur les données : mémoriser, changer, redessiner, relancer.
function modifier(changer) {
  E.memoriser();
  changer();
  E.oublierRapport();
  banc.oublierEtape();
  redessinerJeu();
  return toutActualiser();
}

function apresRetour() {
  banc.oublierEtape();
  redessinerJeu();
  return toutActualiser();
}

const ctx = {
  aller,
  redessinerJeu,
  annuler() { E.annuler(); return apresRetour(); },
  retablir() { E.retablirJeu(); return apresRetour(); },
  basculerPanne() { return modifier(() => { E.etat.panne = E.etat.panne ? null : "M4"; }); },
  changerJeu(code) {
    E.etat.jeu = code;
    E.etat.selection = "REF";
    return apresRetour();
  },
};

// --- Fiches --------------------------------------------------------------------------------------

let nomFiche = null;
async function afficherFiche() {
  for (const b of document.querySelectorAll("[data-fiche]")) b.setAttribute("aria-pressed", String(b.dataset.fiche === fiche));
  const demandee = fiche;
  const { ok, contenu } = await appeler(`/api/fiche/${fiche}`, E.demande({ indices: E.indices() }), { refusAttendu: true });
  if (demandee !== fiche) return;
  nomFiche = ok ? contenu.nom : null;
  $("fiche").textContent = ok ? contenu.contenu : contenu?.erreur ?? "Fiche indisponible.";
  $("telecharger").disabled = !ok;
}

function telecharger() {
  const adresse = URL.createObjectURL(new Blob([$("fiche").textContent], { type: "text/markdown;charset=utf-8" }));
  el("a", { href: adresse, download: nomFiche }).click();
  setTimeout(() => URL.revokeObjectURL(adresse), 1000);
}

// --- Démarrage -----------------------------------------------------------------------------------

async function demarrer() {
  const { ok, contenu } = await appeler("/api/jeux");
  if (!ok) return;
  E.initialiser(contenu);
  $("choix-jeu").replaceChildren(...E.catalogue.jeux.map((j) => el("option", { value: j.code }, j.nom)));
  banc.installer(ctx);
  installerEnquete();
  redessinerJeu();

  $("choix-jeu").addEventListener("change", (e) => ctx.changerJeu(e.target.value));
  $("annuler").addEventListener("click", ctx.annuler);
  $("remise-a-zero").addEventListener("click", () => {
    E.remettreAZero();
    $("editeur").open = false;
    apresRetour();
    aller("eprouver");
    $("annonce").textContent = "Exercice remis à zéro. Le bouton Annuler le rétablit.";
  });
  $("retablir").addEventListener("click", () => { ctx.retablir(); $("ajouter-piece").focus(); });
  $("ajouter-piece").addEventListener("click", () => {
    modifier(() => E.jeu().pieces.push({ piece: "", date: "2026-06-15", pays: "FR", etat: E.catalogue.etats[0], net_ct: "" }));
    $("table-pieces").tBodies[0].lastElementChild.querySelector("input").focus();
  });
  const essai = (id, changer) => $(id).addEventListener("click", () => {
    E.etat.lancee = true;
    modifier(changer);
  });
  essai("essai-doublon", () => { const { pieces } = E.jeu(); if (pieces.length) pieces.push({ ...pieces[0] }); });
  essai("essai-absent", () => { const { pieces } = E.jeu(); if (pieces.length) pieces[0].net_ct = ""; });
  $("essai-panne").addEventListener("click", () => { E.etat.lancee = true; ctx.basculerPanne(); });
  for (const b of document.querySelectorAll("[data-fiche]")) {
    b.addEventListener("click", () => { fiche = b.dataset.fiche; afficherFiche(); });
  }
  $("telecharger").addEventListener("click", telecharger);
  addEventListener("hashchange", () => { if (VUES.some((v) => location.hash === `#${v}`)) montrerVue(); });

  await banc.actualiser();
  await montrerVue(false);
}

demarrer();
