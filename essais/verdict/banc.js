// Étape 1 : lancer la suite, lire la matrice, suivre une erreur jusqu'à la pièce, décider.

import * as E from "./etat.js";
import { dessinerFlux, nomControle } from "./flux.js";
import { $, appeler, el, nombre, signe, statut, STATUTS } from "./outils.js";

let campagne = null;
let jeton = 0; // une réponse arrivée après un changement est ignorée
let enAttente = false; // la ventilation est cochée, la prédiction pas encore faite
let bilan = null; // ce que le dernier contrôle ajouté a changé
let agir = () => {};
let calculMontre = false; // le calcul reste caché tant que l'attente n'a pas été refaite
let ctx = null;

export const campagneCourante = () => campagne;
const revelee = (code) => E.jeu().revelees.includes(code);
const aReveler = (v) => ["survivante", "latente"].includes(v.statut) && !revelee(v.code);
export const resteACacher = () => !campagne?.score || campagne.variantes.some(aReveler);
const noms = {}; // intitulés obtenus au clic, par variante

// --- Appels au moteur ----------------------------------------------------------------------------

export async function actualiser() {
  const mien = ++jeton;
  if (!E.etat.lancee) {
    campagne = null;
  } else {
    const { ok, contenu } = await appeler("/api/campagne", E.demande());
    if (mien !== jeton) return false;
    if (!ok) return false;
    campagne = contenu;
    const choisie = campagne.variantes.find((v) => v.code === E.etat.selection);
    if (choisie && aReveler(choisie)) E.etat.selection = "REF";
  }
  await montrerDetail(mien);
  if (mien !== jeton) return false;
  afficher();
  return true;
}

async function montrerDetail(mien = jeton) {
  if (campagne?.statut === "jeu_invalide") {
    $("detail").replaceChildren(problemes());
    return;
  }
  if (campagne?.statut === "reference_en_echec" && !calculMontre) {
    $("detail").replaceChildren(...attentesARefaire());
    return;
  }
  const corps = E.demande({ variante: E.etat.selection });
  const { ok, contenu } = await appeler("/api/detail", corps, { refusAttendu: true });
  if (mien !== jeton || !contenu) return;
  if (!ok) {
    $("detail").replaceChildren(el("p", { className: "alerte" }, contenu.erreur));
    return;
  }
  noms[contenu.code] = contenu.intitule;
  $("detail").replaceChildren(...contenuDetail(contenu));
}

async function choisir(code) {
  E.etat.selection = code;
  const v = campagne?.variantes.find((x) => x.code === code);
  if (v && aReveler(v)) E.jeu().revelees.push(code);
  await montrerDetail();
  afficher();
  E.enregistrer();
  if (matchMedia("(max-width: 1000px)").matches) $("detail").scrollIntoView({ block: "start" });
}

// --- Affichage -----------------------------------------------------------------------------------

function afficher() {
  afficherControles();
  afficherScore();
  afficherMatrice();
  afficherConseil();
}

function problemes() {
  return el("div", { className: "alerte" },
    el("p", {}, el("strong", {}, "La campagne ne peut pas être menée.")),
    el("ul", {}, campagne.problemes.map((p) => el("li", {}, p))));
}

function attentesARefaire() {
  const { reference, problemes: messages } = campagne;
  const bouton = el("button", { type: "button" }, "Montrer le calcul quand même");
  bouton.addEventListener("click", () => { calculMontre = true; montrerDetail(); });
  if (!reference) return [problemes()];
  const touches = Object.entries(reference.controles).filter(([, r]) => !r.reussi).map(([c]) => nomControle(c).toLowerCase());
  return [
    el("div", { className: "titre" }, el("h2", {}, "À vous de recalculer")),
    el("p", {}, `En désaccord : ${touches.join(" et ")}.`),
    el("p", {}, "Additionnez les pièces comptabilisées de juin, pays par pays, puis comparez."),
    el("div", { className: "ligne" }, messages.length ? bouton : null),
  ];
}

function afficherControles() {
  for (const { code } of E.catalogue.controles) {
    $(`ctl-${code}`).checked = E.etat.suite.includes(code) || (code === "ventilation" && enAttente);
  }
  $("essai-panne").setAttribute("aria-pressed", String(E.etat.panne !== null));
  $("essai-panne").textContent = E.etat.panne ? "Réparer M4" : "Mettre M4 en panne";
}

function afficherScore() {
  if (!campagne) { $("score").replaceChildren(); return; }
  if (!campagne.score) {
    $("score").replaceChildren(el("p", { className: "sans-score" }, "Campagne non menée, aucun score."));
    return;
  }
  const compte = {};
  for (const v of campagne.variantes) compte[v.statut] = (compte[v.statut] ?? 0) + 1;
  const reste = Object.entries(compte).filter(([s]) => s !== "detectee").map(([s, n]) => `${n} ${s === "latente" ? "à " : ""}${STATUTS[s]}`);
  $("score").replaceChildren(
    el("p", { className: "score" },
      el("strong", {}, `${campagne.score.detectees}/${campagne.score.total}`), " erreurs détectées"),
    el("p", { className: "discret" },
      `Calcul juste : aucune fausse alerte.${reste.length ? ` Reste : ${reste.join(", ")}.` : ""}`));
}

function afficherMatrice() {
  if (!campagne?.score) { $("matrice").replaceChildren(); return; }
  const cellule = (v, code) => {
    if (!campagne.suite.includes(code)) return el("td", { className: "eteint" }, "non lancé");
    if (v.statut === "non_evaluee") return el("td", { className: "eteint" }, "non évalué");
    const { reussi } = v.controles[code];
    return el("td", { className: reussi ? "" : "reagit" }, reussi ? "passe" : "détecte");
  };
  const reference = { code: "REF", statut: "reference", controles: campagne.reference.controles };
  const lignes = [reference, ...campagne.variantes].map((v) => {
    const cachee = v.code !== "REF" && aReveler(v);
    const nom = v.code === "REF" ? "Calcul juste" : cachee ? "à révéler" : v.intitule ?? noms[v.code] ?? "à relire";
    const bouton = el("button", { type: "button", "aria-pressed": String(v.code === E.etat.selection) },
      v.code === "REF" ? nom : `${v.code} · ${nom}`);
    bouton.dataset.code = v.code;
    const ligne = el("tr", { className: v.code === E.etat.selection ? "choisie" : "" },
      el("th", { scope: "row" }, bouton, !["reference", "detectee"].includes(v.statut) && el("span", { className: "sous-statut" }, statut(v.statut))),
      E.catalogue.controles.map((c) => cellule(v, c.code)));
    ligne.addEventListener("click", () => choisir(v.code));
    return ligne;
  });
  const focus = document.activeElement?.closest?.("#matrice") && document.activeElement.dataset.code;
  $("matrice").replaceChildren(el("table", {},
    el("caption", { className: "hors-ecran" }, "Réaction de chaque contrôle à chaque erreur"),
    el("thead", {}, el("tr", {}, el("th", { scope: "col" }, "Calcul"),
      el("th", { scope: "col" }, "Total"), el("th", { scope: "col" }, "Par pays"))),
    el("tbody", {}, lignes)));
  if (focus) $("matrice").querySelector(`[data-code="${focus}"]`)?.focus();
}

const LEGENDE = [["commun", "inchangé"], ["devie", "dû à l’erreur"], ["perdu", "trajet correct, perdu"]];

export function contenuDetail(d) {
  const reference = d.code === "REF";
  const blocs = [el("div", { className: "titre" },
    el("h2", {}, reference ? "Le calcul juste, pièce par pièce" : `${d.code} · ${d.intitule}`),
    reference ? null : statut(d.statut))];
  if (!d.observe) {
    blocs.push(el("p", { className: "alerte" }, `${d.explication.join(" ")} `, el("code", {}, d.erreur)));
  } else {
    blocs.push(el("div", { className: "defile" }, dessinerFlux(d)));
    if (!reference && d.pieces_concernees.length) {
      blocs.push(el("ul", { className: "legende", "aria-label": "Légende" },
        LEGENDE.map(([c, t]) => el("li", { className: c }, t))));
    }
    if (!reference) {
      const [cause, ...faits] = d.explication;
      blocs.push(el("div", { className: "explication" },
        el("p", {}, el("strong", {}, "Pourquoi. "), cause),
        el("p", {}, faits.join(" "),
          d.meme_total_que.length ? ` ${d.meme_total_que.join(", ")} donne le même total pour une autre cause.` : ""),
        d.parade && el("p", {}, el("strong", {}, "Comment la voir. "), d.parade.texte)));
    }
  }
  const signes = { commune: "  ", retiree: "− ", ajoutee: "+ " };
  blocs.push(el("details", { open: !reference }, el("summary", {}, reference ? "Voir la règle de calcul" : "Règle modifiée"),
    el("pre", { tabIndex: 0 }, d.regle.map((l) => el("span", { className: l.statut }, signes[l.statut] + l.texte)))));
  if (d.observe) blocs.push(el("details", {}, el("summary", {}, "Voir les chiffres en tableau"), tableaux(d, reference)));
  return blocs;
}

function tableaux(d, reference) {
  const codes = [...new Set([...Object.keys(d.attendu.pays), ...Object.keys(d.observe.pays)])].sort();
  const ligne = (nom, attendu, observe) => {
    const ecart = (observe ?? 0) - (attendu ?? 0);
    return el("tr", {}, el("th", { scope: "row" }, nom),
      el("td", { className: "nombre" }, attendu === undefined ? "non attendu" : nombre(attendu)),
      el("td", { className: "nombre" }, observe === undefined ? "absent" : nombre(observe)),
      el("td", { className: "nombre" }, signe(ecart)));
  };
  const dire = (c) => (c.length ? c.map(([p, m]) => `${p} ${nombre(m)}`).join(" puis ") : "non comptée");
  const entete = (noms) => el("thead", {}, el("tr", {}, noms.map((n, i) => el("th", { scope: "col", className: i ? "nombre" : "" }, n))));
  return el("div", { className: "defile" },
    el("table", {}, entete(["Centimes", "Attendu", "Observé", "Écart"]),
      el("tbody", {}, codes.map((p) => ligne(p, d.attendu.pays[p], d.observe.pays[p])), ligne("Total", d.attendu.total, d.observe.total))),
    !reference && d.pieces_concernees.length
      ? el("table", {}, entete(["Pièce concernée", "Calcul juste", "Calcul fautif"]),
        el("tbody", {}, d.pieces_concernees.map((p) => el("tr", {}, el("th", { scope: "row" }, p.piece),
          el("td", { className: "nombre" }, dire(p.reference)), el("td", { className: "nombre" }, dire(p.variante))))))
      : null,
    Object.entries(d.controles).map(([c, r]) => el("p", {}, el("strong", {}, `${nomControle(c)}. `), r.constat)));
}

// --- La décision et la prochaine action ----------------------------------------------------------

function conseiller() {
  if (!campagne) {
    return ["Ce total est juste, et votre contrôle le confirme", "Mais verrait-il une erreur de calcul ?", "Injecter six erreurs", lancer];
  }
  if (enAttente) {
    return ["Placez un contrôle avant le total", "Il vérifiera chaque pays, avant que les montants ne soient additionnés.", "Lancer avec ce contrôle", lancerRenforcee];
  }
  const { conseil } = campagne;
  const cachee = campagne.variantes.find(aReveler);
  const revelable = conseil.action === "reveler" && !cachee;
  if (conseil.action === "reveler" && cachee) return [conseil.titre, conseil.texte, `Révéler ${cachee.code}`, () => choisir(cachee.code)];
  if (revelable && !E.etat.suite.includes("ventilation")) {
    return ["Le total arrive trop tard pour voir cette erreur", "Il est calculé après le regroupement par pays : les écarts s’y compensent.", "Ajouter un contrôle par pays", () => preparerVentilation()];
  }
  if (revelable) {
    return ["Surveillez aussi le nombre de lignes", "Les deux contrôles ne regardent que des montants, et ils sont justes par coïncidence.", "Voir ce que les lignes révèlent", () => ctx.aller("enqueter")];
  }
  const actions = {
    annuler: [E.peutAnnuler() ? "Annuler la dernière modification" : "Rétablir le jeu d’origine", () => (E.peutAnnuler() ? ctx.annuler() : ctx.retablir())],
    attentes: ["Refaire l’addition", ouvrirAttentes],
    activer_total: ["Activer le contrôle du total", () => basculer("total", true)],
    reparer: ["Réparer M4", () => ctx.basculerPanne()],
    completer: ["Ajouter une pièce qui l’éprouve", ajouterExemple],
    autre_jeu: E.etat.jeu === E.catalogue.jeux[0].code && !E.estModifie()
      ? ["Essayer sur un autre jeu", () => ctx.changerJeu(E.catalogue.jeux[1].code)]
      : ["Enquêter sur un chiffre faux", () => ctx.aller("enqueter")],
  };
  return [conseil.titre, conseil.texte, ...actions[conseil.action]];
}

function afficherConseil() {
  const [titre, texte, libelle, action] = conseiller();
  $("conseil-titre").textContent = titre;
  $("conseil-texte").textContent = (bilan ? `${bilan} ` : "") + texte;
  $("prediction").hidden = !enAttente;
  $("action").textContent = libelle;
  $("action").disabled = enAttente && !new FormData($("prediction")).get("prevu");
  $("conseil").className = `conseil ${campagne ? campagne.statut : ""}`;
  agir = action;
}

const fraction = () => (campagne?.score ? `${campagne.score.detectees}/${campagne.score.total}` : "aucun score");

async function lancer() {
  E.etat.lancee = true;
  E.enregistrer();
  if (!(await actualiser())) { E.etat.lancee = campagne !== null; return; }
  $("annonce").textContent = `${fraction()} erreurs détectées.`;
}

function preparerVentilation() {
  if (!campagne) { basculerDirect("ventilation", true); return; }
  enAttente = true;
  bilan = null;
  $("prediction").reset();
  afficher();
  $("prediction").querySelector("input").focus();
}

async function lancerRenforcee() {
  const prevu = new FormData($("prediction")).get("prevu");
  if (!prevu) return;
  const avant = fraction();
  const detecteesAvant = campagne?.score?.detectees ?? 0;
  if (!(await basculerDirect("ventilation", true))) return;
  const constate = !campagne.score ? "alerte" : campagne.score.detectees > detecteesAvant ? "mieux" : "rien";
  bilan = `${prevu === constate ? "Vous aviez raison" : "Votre prédiction est démentie"} : de ${avant} à ${fraction()}.`;
  afficherConseil();
  $("annonce").textContent = bilan;
  $("action").focus();
}

async function basculerDirect(code, actif) {
  const suite = E.etat.suite;
  E.etat.suite = E.catalogue.controles.map((c) => c.code).filter((c) => (c === code ? actif : suite.includes(c)));
  enAttente = false;
  bilan = null;
  if (!(await actualiser())) { E.etat.suite = suite; afficher(); return false; }
  E.enregistrer();
  return true;
}

async function basculer(code, actif) {
  if (code === "ventilation" && actif) return preparerVentilation();
  if (code === "ventilation" && enAttente) { enAttente = false; return afficher(); }
  if (await basculerDirect(code, actif)) $("annonce").textContent = `${fraction()} erreurs détectées.`;
}

function ouvrirAttentes() {
  $("editeur").open = true;
  $("attentes").scrollIntoView({ block: "center" });
  $("attentes").querySelector("input").focus({ preventScroll: true });
}

function ajouterExemple() {
  const v = campagne.variantes.find((x) => x.code === campagne.conseil.code);
  E.memoriser();
  const pris = new Set(E.jeu().pieces.map((p) => p.piece));
  let n = 1;
  while (pris.has(`ESSAI${n}`)) n++;
  E.jeu().pieces.push({ piece: `ESSAI${n}`, ...v.exemple, net_ct: String(v.exemple.net_ct) });
  bilan = `ESSAI${n} est ajoutée au jeu.`;
  E.oublierRapport();
  ctx.redessinerJeu();
  E.enregistrer();
  actualiser();
}

export function oublierEtape() {
  calculMontre = false;
  enAttente = false;
  bilan = null;
}

export function installer(contexte) {
  ctx = contexte;
  for (const c of E.catalogue.controles) {
    const saisie = el("input", { type: "checkbox", id: `ctl-${c.code}` });
    saisie.addEventListener("change", () => basculer(c.code, saisie.checked));
    $("controles").append(el("label", {}, saisie, el("span", {}, el("strong", {}, `${c.nom}. `), c.regle)));
  }
  $("action").addEventListener("click", () => agir());
  $("prediction").addEventListener("change", afficherConseil);
  $("prediction").addEventListener("submit", (e) => { e.preventDefault(); lancerRenforcee(); });
}
