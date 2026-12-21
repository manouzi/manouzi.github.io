// État de l'exercice. Il est conservé dans ce navigateur, jamais les résultats : ceux-ci sont
// toujours recalculés par le moteur.

import { copie } from "./outils.js";

const CLE = "verdict:2";
const MAX_RETOURS = 50;
const CHAMPS = ["piece", "date", "pays", "etat", "net_ct"];

export let catalogue = null;
export let etat = null;
const retours = [];

const texte = (v) => (typeof v === "string" ? v : v === null || v === undefined ? "" : String(v));
const objet = (v) => (v && typeof v === "object" && !Array.isArray(v) ? v : {});
const textes = (o) => Object.fromEntries(Object.entries(objet(o)).map(([c, v]) => [c, texte(v)]));

export const origine = () => catalogue.jeux.find((j) => j.code === etat.jeu);
export const jeu = () => etat.jeux[etat.jeu];

const enqueteVide = () => ({ total: "", pays: {}, lignes: "", numero: null, ouverte: false });

function jeuNeuf(source) {
  return {
    pieces: copie(source.pieces),
    attentes: { total: texte(source.attentes.total), pays: textes(source.attentes.pays) },
    revelees: [],
    enquete: enqueteVide(),
  };
}

function etatNeuf() {
  return {
    jeu: catalogue.jeux[0].code,
    jeux: Object.fromEntries(catalogue.jeux.map((j) => [j.code, jeuNeuf(j)])),
    suite: ["total"],
    lancee: false,
    selection: "REF",
    panne: null,
  };
}

// Un stockage abîmé ou d'une autre version ne doit jamais bloquer l'ouverture : chaque champ
// est vérifié, et ce qui est illisible reprend sa valeur d'origine.
function relire(brut) {
  const neuf = etatNeuf();
  const lu = objet(brut);
  if (neuf.jeux[lu.jeu]) neuf.jeu = lu.jeu;
  for (const [code, propre] of Object.entries(neuf.jeux)) {
    const j = objet(objet(lu.jeux)[code]);
    if (Array.isArray(j.pieces) && j.pieces.length <= 200) {
      propre.pieces = j.pieces.map((p) => Object.fromEntries(CHAMPS.map((c) => [c, texte(objet(p)[c])])));
    }
    if (j.attentes) propre.attentes = { total: texte(j.attentes.total), pays: textes(j.attentes.pays) };
    if (Array.isArray(j.revelees)) propre.revelees = j.revelees.filter((c) => catalogue.variantes.includes(c));
    const e = objet(j.enquete);
    propre.enquete = {
      total: texte(e.total),
      pays: textes(e.pays),
      lignes: texte(e.lignes),
      numero: Number.isInteger(e.numero) ? e.numero : null,
      ouverte: e.ouverte === true,
    };
  }
  if (Array.isArray(lu.suite)) neuf.suite = catalogue.controles.map((c) => c.code).filter((c) => lu.suite.includes(c));
  neuf.lancee = lu.lancee === true;
  if (["REF", ...catalogue.variantes].includes(lu.selection)) neuf.selection = lu.selection;
  if (catalogue.variantes.includes(lu.panne)) neuf.panne = lu.panne;
  return neuf;
}

export function initialiser(contenu) {
  catalogue = contenu;
  let brut = null;
  try { brut = JSON.parse(localStorage.getItem(CLE)); } catch { /* stockage illisible : on repart à neuf */ }
  etat = relire(brut);
}

export function enregistrer() {
  try { localStorage.setItem(CLE, JSON.stringify(etat)); } catch { /* stockage refusé : la session continue */ }
}

// À appeler avant toute action qui modifie ou efface le travail.
export function memoriser() {
  retours.push(JSON.stringify(etat));
  if (retours.length > MAX_RETOURS) retours.shift();
}

export const peutAnnuler = () => retours.length > 0;
export function annuler() {
  if (retours.length) etat = JSON.parse(retours.pop());
}

export function remettreAZero() {
  memoriser();
  etat = etatNeuf();
}

export function retablirJeu() {
  memoriser();
  const { revelees } = jeu();
  etat.jeux[etat.jeu] = { ...jeuNeuf(origine()), revelees };
  etat.panne = null;
}

const remplis = (pays) => Object.fromEntries(Object.entries(pays).filter(([, v]) => v.trim()));

export function estModifie() {
  const neuf = jeuNeuf(origine());
  const cle = (j) => JSON.stringify([j.pieces, j.attentes.total, Object.entries(remplis(j.attentes.pays)).sort()]);
  return cle(jeu()) !== cle(neuf);
}

export function demande(supplement = {}) {
  const { pieces, attentes } = jeu();
  return {
    jeu: etat.jeu,
    pieces,
    attentes: { total: attentes.total, pays: remplis(attentes.pays) },
    controles: etat.suite,
    panne: etat.panne,
    ...supplement,
  };
}

export function indices() {
  const { total, pays, lignes } = jeu().enquete;
  return { total, pays: remplis(pays), lignes };
}

// Un rapport tiré au sort dépend des données : s'il ne correspond plus, on l'oublie.
export function oublierRapport() {
  if (jeu().enquete.numero !== null) jeu().enquete = { ...enqueteVide(), ouverte: true };
}

export function viderEnquete() {
  jeu().enquete = { ...enqueteVide(), ouverte: true };
}
