// Navigation, état de l'écran et vues. Les résultats viennent tous du serveur.

import { $, appeler, bouton, differe, ecart, etiquette, euros, h, lien, nombre, pluriel, provenance, repli, tableau } from "./briques.js";
import { barres, cascade, frise, lotsAuChoix, mur } from "./schemas.js";

const CAUSES = { volume: "Le volume source a changé", montant: "Le prix a changé", rejeu: "Un lot a été chargé deux fois" };
const MOMENTS = {
  aucun: "Aucun arrêt : toutes les tentatives sont closes",
  demontre: "Un arrêt, dont le moment est démontré",
  hypothese: "Un arrêt, dont le moment reste une hypothèse",
};
const ETAPES = {
  enqueter: { nom: "Enquêter", vue: vueEnqueter, faite: (a) => a.lieux.filter((l) => l.constat).length >= 2 },
  decider: { nom: "Décider", vue: vueDecider, faite: (a) => a.debriefing },
  empecher: { nom: "Empêcher", vue: vueEmpecher, faite: (a) => a.corrige, guidee: true, corrige: true },
  reparer: { nom: "Réparer", vue: vueReparer, faite: (a) => a.reparation, guidee: true, corrige: true },
  contester: { nom: "Contester", vue: vueContester, faite: () => etat.essais.length, guidee: true, corrige: true },
  rapport: { nom: "Rendre compte", vue: vueRapport, faite: () => false, corrige: true },
};

let etat;
let occupe = false;
const lieuxOuverts = {}, corrigesOuverts = new Set();
let essaiOuvert = null;

const etapesDe = (a) => Object.entries(ETAPES).filter(([, e]) => a.guidee || !e.guidee);
const nomAffaire = (id) => (id === "incident" ? "Incident guidé" : `Nuit n° ${id.slice(5)}`);
const requetes = (...cles) => cles.map((c) => etat.requetes[c]);

// Brouillon : gardé dans le navigateur, il survit à la fermeture de l'onglet et à l'arrêt du serveur.

const vide = () => ({ causes: [], preuves: [], chiffre: "", moment: null, texte: "" });
function lireBrouillon(id) {
  try {
    const garde = localStorage.getItem(`blackout:${id}`);
    if (garde) return { ...vide(), ...JSON.parse(garde) };
  } catch { /* Brouillon illisible ou stockage refusé : on repart de la réponse enregistrée. */ }
  // Autre navigateur ou autre port : la dernière réponse envoyée sert de brouillon.
  const d = etat.affaire.id === id && etat.affaire.debriefing;
  return d ? { ...vide(), ...d.reponse, chiffre: String(d.reponse.chiffre / 100).replace(".", ","), preuves: d.preuves.map((p) => p.id) } : vide();
}
function ecrireBrouillon(id, b) { try { localStorage.setItem(`blackout:${id}`, JSON.stringify(b)); } catch { /* Stockage refusé : la partie continue. */ } }
function changer(champ, valeur) {
  const id = etat.affaire.id;
  ecrireBrouillon(id, { ...lireBrouillon(id), [champ]: valeur });
}
const basculer = (liste, x) => (liste.includes(x) ? liste.filter((y) => y !== x) : [...liste, x]);
// « 1 234,50 » devient 123450 centimes. Une saisie illisible devient null, que le serveur refuse avec un message.
function enCentimes(texte) {
  const propre = texte.replace(/[\s€]/g, "").replace(",", ".");
  return /^\d+(\.\d{1,2})?$/.test(propre) ? Math.round(Number(propre) * 100) : null;
}

// Actions

function signaler(e) {
  $("message").textContent = e ? e.message : "";
  $("message").hidden = !e;
  if (e) $("message").scrollIntoView({ block: "center" });
}

async function agir(chemin, corps, { annonce = "", cible, apres } = {}) {
  if (occupe) return;
  occupe = true;
  document.body.setAttribute("aria-busy", "true");
  try {
    etat = await appeler(chemin, corps);
    signaler(null);
    apres?.();
    dessiner(cible);
    $("annonce").textContent = annonce;
  } catch (e) {
    signaler(e);
  } finally {
    occupe = false;
    document.body.removeAttribute("aria-busy");
  }
}

function confirmer(titre, texte, action) {
  $("confirmation-titre").textContent = titre;
  $("confirmation-texte").textContent = texte;
  $("confirmer").onclick = () => { $("confirmation").close(); action(); };
  $("confirmation").showModal();
}

function recommencer(id) {
  const details = id === "incident" ? "Votre réponse, le rejeu corrigé et la réparation de l'incident seront supprimés. Vos nuits inconnues et vos essais sont conservés." : "Votre réponse sur cette nuit sera supprimée. La nuit elle-même reste identique.";
  confirmer(`Recommencer « ${nomAffaire(id)} » ?`, details, () => agir("/api/recommencer", { affaire: id }, {
    annonce: "Nuit recommencée.", apres: () => { localStorage.removeItem(`blackout:${id}`); delete lieuxOuverts[id]; corrigesOuverts.delete(id); aller(`${id}/enqueter`); } }));
}

function ouvrirNuit(numero) {
  return agir("/api/nuit", { numero }, { apres: () => aller(`${etat.affaire.id}/enqueter`) });
}

// Accueil

function vueAccueil() {
  const a = etat.affaire, nuits = etat.nuits.filter((n) => n.id !== "incident");
  const suivante = etapesDe(a).find(([, e]) => !e.faite(a));
  const commence = a.lieux.some((l) => l.constat);
  const { publie, prevu } = a.alerte ?? { publie: 0, prevu: 0 };
  return [
    h("section", { class: "heros" },
      h("div", {},
        h("h1", {}, "Un total a bougé cette nuit. Faut-il le croire ?"),
        h("p", { class: "chapeau" }, "Cet exercice vous entraîne à répondre avant la réunion : trouver la cause, annoncer le bon chiffre, puis empêcher que l'erreur revienne."),
        h("div", { class: "rang" }, lien(`incident/${commence ? suivante[0] : "enqueter"}`, commence ? `Reprendre l'incident : ${suivante[1].nom.toLowerCase()}` : "Commencer l'incident guidé", "bouton principal")),
        h("p", { class: "discret" }, "Compte une dizaine de minutes. Données fictives, tout reste dans votre navigateur.")),
      publie > 0 && facade(publie, prevu)),
    h("section", {},
      h("h2", {}, "S'entraîner sur une nuit inconnue"),
      h("p", {}, "Une fois l'incident compris, changez de données. La cause est tirée au sort, parfois double, et certaines preuves sont abîmées."),
      h("div", { class: "rang" }, bouton("nuit-suivante", nuits.length ? "Ouvrir une nouvelle nuit" : "Ouvrir une première nuit", () => ouvrirNuit()), nuits.length > 0 && lien("nuits", `Voir ${pluriel(nuits.length, "nuit")} déjà ouverte${nuits.length > 1 ? "s" : ""}`)),
    ),
  ];
}

// L'alerte en image. Un carré vaut 10 € : le schéma montre l'écart à expliquer, pas sa cause.
function facade(publie, prevu) {
  const total = Math.round(publie / 1000), seuil = Math.round(prevu / 1000), COL = 20, PAS = 21;
  const rangees = Math.ceil(total / COL), coupe = Math.ceil(seuil / COL) * PAS;
  const svg = h("svg", { viewBox: `0 0 424 ${rangees * PAS + 28}`, width: 424, role: "img", class: "facade", "aria-label": `${euros(prevu)} prévus, ${euros(publie - prevu)} à expliquer.` });
  for (let i = 0; i < total; i++) svg.append(h("rect", { x: (i % COL) * PAS, y: Math.floor(i / COL) * PAS + (i >= seuil ? 28 : 0), width: 15, height: 15, rx: 3, class: i < seuil ? "attendu" : "surprise" }));
  svg.append(h("text", { x: 0, y: coupe + 17, class: "fort" }, `${euros(publie - prevu)} à expliquer, au-delà des ${euros(prevu)} prévus`));
  return h("figure", {}, svg, h("figcaption", { class: "discret" }, "Un carré vaut 10 €."));
}

// Nuits inconnues

function vueNuits() {
  const nuits = etat.nuits.filter((n) => n.id !== "incident");
  const numero = h("input", { type: "number", id: "numero", min: 1, max: 9999, step: 1, required: true });
  return [
    h("section", {},
      h("h1", {}, "Saurez-vous trancher sans connaître la cause ?"),
      h("p", {}, "Chaque numéro donne toujours la même nuit. Vous pouvez donc la rejouer, ou la proposer à quelqu'un et comparer vos réponses."),
      h("div", { class: "rang" }, bouton("nuit-suivante", "Ouvrir une nouvelle nuit", () => ouvrirNuit(), { class: "principal" }),
        h("form", { class: "rang", onsubmit: (e) => { e.preventDefault(); ouvrirNuit(numero.valueAsNumber); } }, h("label", { for: "numero" }, "ou choisir le numéro"), numero, h("button", { type: "submit" }, "Ouvrir")))),
    nuits.length
      ? h("section", {}, h("h2", {}, "Vos nuits"),
          tableau("Nuits ouvertes", ["Nuit", "Avancement", "Cause", "Preuves", "Chiffre", "Certitude"], nuits.map((n) => {
            const r = n.premier_essai;
            return [lien(`${n.id}/${r ? "decider" : "enqueter"}`, nomAffaire(n.id)), r ? "Débriefée" : n.commencee ? "Enquête en cours" : "À ouvrir",
              ...["causes", "preuves", "chiffre", "moment"].map((k) => (r ? etiquette(r[k] ? "oui" : "non", r[k] ? "juste" : "à revoir") : ""))];
          })),
          h("p", { class: "discret" }, "Les quatre dernières colonnes gardent votre première réponse, même si vous la corrigez ensuite."))
      : h("p", { class: "discret" }, "Aucune nuit ouverte pour l'instant."),
  ];
}

// 1. Enquêter

function vueEnqueter() {
  const a = etat.affaire, b = lireBrouillon(a.id);
  const ouvert = a.lieux.find((l) => l.id === lieuxOuverts[a.id] && l.constat);
  const { publie, prevu } = a.alerte;
  const titre = a.guidee ? `Il est 08 h 30. Le rapport affiche ${euros(publie)} au lieu des ${euros(prevu)} attendus.`
    : publie === prevu ? `Le rapport affiche ${euros(publie)}, exactement la prévision. Est-il juste pour autant ?` : `Le rapport affiche ${euros(publie)} pour ${euros(prevu)} prévus.`;
  const preuves = b.preuves.filter((p) => a.lieux.some((l) => l.id === p && l.constat));
  return [
    h("section", {}, h("h1", {}, titre), h("p", {}, "Le métier demande une explication avant sa réunion. Où regardez-vous ?")),
    h("section", { class: "enquete" },
      h("ul", { class: "lieux" }, a.lieux.map((l) => h("li", {}, h("button", { type: "button", id: `lieu-${l.id}`, "aria-pressed": String(l === ouvert), onclick: () => { lieuxOuverts[a.id] = l.id; agir("/api/examiner", { affaire: a.id, lieu: l.id }, { annonce: "Constat affiché.", cible: "fiche", apres: () => history.replaceState(null, "", `#${a.id}/enqueter/${l.id}`) }); } },
        h("strong", {}, l.titre), h("span", { class: "discret" }, l.question), l.constat && etiquette("oui", "examiné"))))),
      ouvert
        ? h("article", { class: "fiche", id: "fiche", tabindex: -1, "aria-labelledby": "fiche-titre" }, h("h2", { id: "fiche-titre" }, ouvert.question), h("p", { class: "constat" }, ouvert.constat), visuel(ouvert, a), boutonPreuve(ouvert.id, preuves), provenance(`${a.racine}/${ouvert.fichier}`, [ouvert.requete]))
        : h("div", { class: "fiche vide" }, h("p", {}, "Chaque endroit répond à une seule question. Choisissez celle que vous poseriez en premier."))),
    h("section", { class: "dossier", "aria-label": "Votre dossier de preuves" },
      h("strong", {}, "Votre dossier"),
      [0, 1].map((i) => { const l = a.lieux.find((x) => x.id === preuves[i]); return l ? h("span", { class: "jeton" }, l.titre) : h("span", { class: "jeton libre" }, `Preuve ${i + 1}`); }),
      lien(`${a.id}/decider`, preuves.length === 2 ? "Donner ma réponse" : "Passer à la décision", preuves.length === 2 ? "bouton principal" : "bouton")),
    a.guidee && h("section", {}, h("h2", {}, "Protéger les preuves"),
      a.scelles
        ? [a.scelles.intacts
            ? h("p", {}, etiquette("oui", "Preuves scellées."), " Une copie et l'empreinte de chaque fichier sont conservées à part.")
            : h("p", {}, etiquette("non", "Les preuves ont changé depuis le scellé."), " Vos conclusions portent sur les fichiers actuels. La copie d'origine est dans ", h("code", {}, `${etat.racine}/scelles/`), "."), repli("Voir les empreintes", tableau("Empreintes", ["Fichier", "SHA-256"], Object.entries(a.scelles.empreintes).map(([f, e]) => [f, h("code", {}, e)])))]
        : [h("p", {}, "L'enquête ne fait que lire. Avant de corriger quoi que ce soit, gardez une copie et l'empreinte de chaque fichier."), h("div", { class: "rang" }, boutonSceller())]),
  ];
}

function visuel(lieu, a) {
  const d = lieu.details;
  switch (lieu.id) {
    case "rapport": return barres("Publié et prévu", [{ nom: "Publié", a: d.publie, texte: euros(d.publie), genre: "effet" }, { nom: "Prévu", a: d.prevu, texte: euros(d.prevu), genre: "total" }]);
    case "sources": return [
      barres("Ventes livrées par lot", d.lots.map((l) => ({ nom: `Lot ${l.lot}`, a: l.livre, repere: l.prevu, texte: l.prevu ? `${nombre(l.livre)} pour ${nombre(l.prevu)} prévues` : `${nombre(l.livre)}, non prévues`, genre: "effet" }))),
      h("p", { class: "discret" }, "Le trait vertical marque la prévision du lot."), lotsAuChoix(a.id, d.lots.map((l) => l.lot))];
    case "montants": return tableau("Prix rencontrés", ["Prix", "Ventes à la source", "Lignes en base", ""], d.prix.map((p) => [euros(p.centimes), nombre(p.source), nombre(p.base), p.prevu ? "prix prévu" : "prix non prévu"]), { n: [1, 2] });
    case "table": return mur(a.id);
    case "tentatives": return frise(a.id);
    case "accuses": return [journalBrut(d), frise(a.id)];
  }
}

function journalBrut(d) {
  if (!d.lignes.length && d.etat !== "absent") return h("p", {}, etiquette("doute", "Le fichier existe, mais il est vide."), " Un journal vide ne prouve pas qu'aucun accusé n'est arrivé.");
  return [
    d.anomalies.length > 0 && h("ul", { class: "anomalies" }, d.anomalies.map((x) => h("li", {}, x))),
    d.lignes.length > 0 && repli("Lire le fichier brut", h("ol", { class: "brut" }, d.lignes.map((l) => h("li", {}, h("code", {}, l.brut), !l.valide && etiquette("non", "illisible"))))),
  ];
}

function boutonPreuve(id, preuves) {
  const choisie = preuves.includes(id), plein = !choisie && preuves.length >= 2;
  return h("div", { class: "rang" },
    bouton("verser", choisie ? "Retirer de mon dossier" : "Verser à mon dossier", () => { changer("preuves", basculer(preuves, id)); dessiner(); }, { "aria-pressed": String(choisie), disabled: plein }),
    plein && h("span", { class: "discret" }, "Votre dossier a déjà deux preuves. Retirez-en une pour changer."));
}

const boutonSceller = (classe) => bouton("sceller", "Sceller les preuves", () => agir("/api/sceller", {}, { annonce: "Preuves scellées." }), { class: classe });

// 2. Décider

const PREDICTIONS = { volume: ["Changent", "Changent", "Au prix prévu"], montant: ["Comme prévu", "Comme prévu", "Différents"], rejeu: ["Plus que de ventes", "Comme prévu", "Au prix prévu"] };

function vueDecider() {
  const a = etat.affaire, b = lireBrouillon(a.id), examines = a.lieux.filter((l) => l.constat);
  const preuves = b.preuves.filter((p) => examines.some((l) => l.id === p));
  const mesure = (id) => a.lieux.find((l) => l.id === id).court ?? lien(`${a.id}/enqueter`, "À examiner");
  const champTexte = h("textarea", { id: "texte", maxlength: 4000, oninput: (e) => changer("texte", e.target.value) });
  champTexte.value = b.texte;
  const envoyer = (e) => {
    e.preventDefault();
    const actuel = lireBrouillon(a.id);
    corrigesOuverts.delete(a.id);
    agir("/api/debriefing", { affaire: a.id, reponse: { ...actuel, preuves, chiffre: enCentimes(actuel.chiffre) } }, { annonce: "Débriefing affiché.", cible: "debriefing" });
  };
  return [
    h("section", {}, h("h1", {}, "Que répondez-vous, et qu'est-ce qui le prouve ?"),
      h("form", { onsubmit: envoyer, novalidate: true },
        h("fieldset", {}, h("legend", {}, "La cause"),
          h("p", { class: "discret" }, "Chaque cause laisse une trace différente. Cochez celle ou celles que vos mesures confirment."),
          tableau("Ce que chaque cause ferait bouger", ["Si c'est vrai", "Lignes en base", "Ventes à la source", "Prix"], [
            ...Object.entries(CAUSES).map(([id, nom]) => [h("label", { class: "choix" }, h("input", { type: "checkbox", id: `cause-${id}`, checked: b.causes.includes(id), onchange: () => changer("causes", basculer(lireBrouillon(a.id).causes, id)) }), nom), ...PREDICTIONS[id]]),
            { classe: "mesure", cellules: ["Mesuré cette nuit", mesure("table"), mesure("sources"), mesure("montants")] }])),
        h("fieldset", {}, h("legend", {}, "Vos deux preuves"),
          examines.length
            ? examines.map((l) => h("label", { class: "choix" }, h("input", { type: "checkbox", id: `preuve-${l.id}`, checked: preuves.includes(l.id), disabled: !preuves.includes(l.id) && preuves.length >= 2, onchange: () => { changer("preuves", basculer(preuves, l.id)); dessiner(); } }), h("span", {}, h("strong", {}, l.titre), ` : ${l.constat}`)))
            : h("p", {}, "Vous n'avez encore rien examiné. ", lien(`${a.id}/enqueter`, "Commencez par l'enquête"), ".")),
        h("fieldset", {}, h("legend", {}, "Le chiffre que vous annoncez"),
          h("label", { class: "ligne" }, h("input", { id: "chiffre", inputmode: "decimal", size: 10, value: b.chiffre, oninput: (e) => changer("chiffre", e.target.value) }), "euros"),
          h("p", { class: "discret" }, "Celui que vous défendriez devant le métier : le total des ventes réelles.")),
        h("fieldset", {}, h("legend", {}, "Ce que vous pouvez affirmer sur le chargeur"),
          Object.entries(MOMENTS).map(([id, nom]) => h("label", { class: "choix" }, h("input", { type: "radio", name: "moment", id: `moment-${id}`, checked: b.moment === id, onchange: () => changer("moment", id) }), nom))),
        h("fieldset", {}, h("legend", {}, h("label", { for: "texte" }, "Votre explication, avec vos mots")),
          h("p", { class: "discret" }, "Ce texte n'est pas noté. Vous le relirez après le débriefing."), champTexte),
        h("div", { class: "rang" }, h("button", { type: "submit", id: "debriefer", class: "principal" }, "Demander le débriefing"),
          bouton("aide", a.aides.length >= a.aides_total ? "Tous les indices sont affichés" : `Un indice (${a.aides.length} sur ${a.aides_total})`, () => agir("/api/aide", { affaire: a.id }, { annonce: "Nouvel indice affiché." }), { disabled: a.aides.length >= a.aides_total }))),
      a.aides.length > 0 && h("ol", {}, a.aides.map((x) => h("li", {}, x)))),
    a.debriefing && debriefing(a),
  ];
}

const EFFETS = { contredit: ["non", "écartée"], compatible: ["oui", "possible"], muet: ["doute", "n'en dit rien"] };
const enListe = (ids) => ids.map((i) => CAUSES[i].toLowerCase()).join(", ") || "aucune";

function debriefing(a) {
  const d = a.debriefing, g = d.diagnostic, r = d.reponse;
  const justes = Object.values(d.controles).filter(Boolean).length;
  const visible = justes === 4 || corrigesOuverts.has(a.id);
  const pistes = (cle) => (d.a_revoir[cle] ?? []).map((id) => a.lieux.find((l) => l.id === id)).filter(Boolean)
    .map((l) => bouton(null, l.titre, () => { lieuxOuverts[a.id] = l.id; agir("/api/examiner", { affaire: a.id, lieu: l.id }, { apres: () => aller(`${a.id}/enqueter`) }); }, { class: "piste" }));
  const ligne = (cle, nom, reponse, suite) => [nom, reponse, d.controles[cle] ? etiquette("oui", "confirmé") : [etiquette("non", "à revoir"), " ", suite ?? "", pistes(cle)]];
  return h("section", { class: "fiche", id: "debriefing", tabindex: -1 },
    h("h2", {}, justes === 4 ? "Votre réponse tient" : justes === 0 ? "Votre réponse ne tient pas encore" : `${justes} point${justes > 1 ? "s" : ""} sur 4 ${justes > 1 ? "tiennent" : "tient"}`),
    tableau("Votre réponse face aux mesures", ["", "Votre réponse", "Face aux mesures"], [
      ligne("causes", "Cause", enListe(r.causes), "Regardez de nouveau : "),
      ligne("preuves", "Preuves", d.preuves.map((p) => p.titre).join(" et "), `Elles laissent encore possible : ${enListe(d.debout)}.${d.a_revoir.preuves ? " Votre cause est juste, mais vos deux preuves ne suffisent pas à écarter les autres. Pour cela, regardez : " : ""}`),
      ligne("chiffre", "Chiffre", euros(r.chiffre), r.chiffre === g.mesures.centimes ? "C'est le total publié. Vérifiez-le ici : " : r.chiffre === g.prevision.centimes ? "C'est la prévision, pas une mesure. Regardez : " : "Regardez de nouveau : "),
      ligne("moment", "Certitude", MOMENTS[r.moment], "Regardez de nouveau : ")]),
    !visible && h("div", { class: "rang" }, h("span", {}, "Corrigez votre réponse et redemandez le débriefing, ou"), bouton("corrige", "voir le corrigé", () => { corrigesOuverts.add(a.id); dessiner("explication"); })),
    visible && explication(a, d, g));
}

function explication(a, d, g) {
  return h("div", { id: "explication", tabindex: -1 },
    h("h3", {}, "D'où vient le chiffre publié"), cascade(g),
    provenance(`${a.racine}/ventes.sqlite`, requetes("centimes", "distincts", "doublons_centimes")),
    messageMetier(d.message),
    h("h3", {}, "Ce que vous pouvez affirmer"),
    h("p", {}, etiquette("oui", "Démontré."), ` ${g.causes.map((i) => CAUSES[i]).join(". ")}. ${d.suffisantes ? `Deux preuves suffisent à l'établir : ${d.suffisantes.map((t) => t.toLowerCase()).join(" et ")}.` : "Il faut recouper plus de deux preuves pour l'établir."}`),
    g.defauts_sources.length > 0 && h("p", {}, etiquette("non", "Sources abîmées."), ` ${g.defauts_sources.join(" ")} Il faut les redemander avant de reconstruire une copie.`),
    g.moment.statut !== "aucun" && h("p", {}, etiquette(...(g.moment.statut === "demontre" ? ["oui", "Démontré."] : ["doute", "Hypothèse."])), ` ${g.moment.texte}`),
    g.moment.manque && h("p", {}, h("strong", {}, "Ce qui manque pour trancher : "), `${g.moment.manque}.`),
    g.causes.includes("rejeu") && h("p", {}, "Le défaut est dans le chargeur : il ajoute les lignes sans vérifier si leurs identifiants sont déjà connus. L'arrêt et la relance n'ont fait que le révéler."),
    repli("Ce que vos preuves permettaient d'écarter", tableau("Effet de chaque preuve", ["Preuve", ...Object.values(CAUSES)], d.preuves.map((p) => [p.titre, ...Object.keys(CAUSES).map((i) => etiquette(...EFFETS[p.effets[i]]))]))),
    h("h3", {}, "Relisez votre explication"), h("blockquote", {}, d.reponse.texte),
    h("p", { class: "discret" }, "Nommez-vous le lot ? Séparez-vous ce qui a déclenché l'incident de ce qui l'a rendu possible ? Dites-vous ce qui vous ferait changer d'avis ?"),
    h("div", { class: "rang" }, a.guidee ? lien("incident/empecher", "Empêcher que ça recommence", "bouton principal") : [bouton("nuit-suivante", "Ouvrir une nouvelle nuit", () => ouvrirNuit(), { class: "principal" }), lien(`${a.id}/rapport`, "Voir le compte rendu")]));
}

function messageMetier(phrases) {
  return [h("h3", {}, "La réponse à donner au métier"), h("blockquote", { class: "message" }, phrases.map((p) => h("p", {}, p))), h("div", { class: "rang" }, copier(phrases.join(" "), "Copier le message"))];
}
function copier(texte, nom) {
  const b = bouton(null, nom, async () => { try { await navigator.clipboard.writeText(typeof texte === "function" ? texte() : texte); b.textContent = "Copié"; } catch { b.textContent = "Copie refusée par le navigateur"; } });
  return b;
}

// 3. Empêcher

function vueEmpecher() {
  const a = etat.affaire, c = a.corrige;
  const ligne = (p) => [p.nom, nombre(p.lignes), nombre(p.distincts), euros(p.centimes), nombre(p.traces), h("code", { title: p.empreinte }, p.empreinte.slice(0, 10))];
  const stable = c && new Set(c.passages.map((p) => p.empreinte)).size === 1;
  return [
    h("section", {}, h("h1", {}, "Le même incident peut-il revenir sans fausser le total ?"),
      h("p", {}, "Le chargeur corrigé subit le même arrêt, au même endroit, dans une base neuve. Il refuse d'écrire deux fois un même identifiant."),
      a.scelles
        ? h("div", { class: "rang" }, c && bouton("repasser", "Passer L42 une fois de plus", () => agir("/api/corrige/repasser", {}, { annonce: "Passage supplémentaire exécuté." }), { class: "principal" }),
            bouton("rejouer", c ? "Recommencer sur une base neuve" : "Rejouer l'incident en mode corrigé", () => agir("/api/corrige/rejouer", {}, { annonce: "Incident rejoué en mode corrigé." }), { class: c ? null : "principal" }))
        : [h("p", {}, "Avant de manipuler quoi que ce soit, protégez les preuves : une copie et une empreinte par fichier."), h("div", { class: "rang" }, boutonSceller("principal"))]),
    c && h("section", {},
      h("div", { class: "cote-a-cote" }, h("figure", {}, h("figcaption", {}, h("strong", {}, "Chargeur fragile")), mur("incident", { range: "identifiant", compact: true })), h("figure", {}, h("figcaption", {}, h("strong", {}, "Chargeur corrigé")), mur("corrige", { range: "identifiant", compact: true }))),
      tableau("Fragile et corrigé", ["Exécution", "Lignes", "Identifiants", "Total", "Traces au journal", "Empreinte des ventes"], [ligne(c.fragile), ...c.passages.map(ligne)], { n: [1, 2, 3, 4] }),
      h("p", {}, c.passages.length === 1 ? "Passez L42 une fois de plus : le journal doit s'allonger, les ventes ne doivent pas bouger." : stable ? etiquette("oui", "Les ventes sont identiques à chaque passage. Seul le journal s'allonge.") : etiquette("non", "Les ventes ont changé entre deux passages.")),
      provenance(`${etat.racine}/corrige/ventes.sqlite`, requetes("lignes", "distincts", "centimes", "traces")),
      repli("Voir la frise du rejeu corrigé", frise("corrige"))),
    c && sectionConflit(a.conflit),
    c && h("section", {}, h("h2", {}, "Ce que la correction ne fait pas"),
      h("p", {}, "La transaction couvre les ventes et leur trace. L'accusé part ensuite vers un autre système, hors de cette transaction. L'arrêt entre les deux reste donc possible, et le lot reviendra. Il ne s'ajoutera plus."),
      suite("incident/reparer", "Réparer le chiffre d'hier")),
  ];
}

const suite = (adresse, texte) => h("div", { class: "rang" }, lien(adresse, texte, "bouton principal"));

function sectionConflit(r) {
  const choix = h("select", { id: "conflit-id" });
  const prix = h("input", { id: "conflit-montant", inputmode: "decimal", size: 8, value: r ? String(r.montant / 100).replace(".", ",") : "15" });
  appeler("/api/lot?execution=corrige&lot=L42").then((d) => { choix.replaceChildren(...d.ventes.map((v) => h("option", { value: v.event_id }, `${v.event_id}, ${euros(v.source_centimes)}`))); choix.value = r?.event_id ?? d.ventes[0].event_id; }, signaler);
  return h("section", {}, h("h2", {}, "Et si une vente connue revient avec un autre prix ?"),
    h("p", {}, "On renvoie L42 avec une vente nouvelle en tête, puis un prix modifié. L'essai se fait sur une copie."),
    h("form", { class: "rang", onsubmit: (e) => { e.preventDefault(); agir("/api/corrige/conflit", { event_id: choix.value, montant: enCentimes(prix.value) }, { annonce: "Lot envoyé." }); } },
      h("label", { for: "conflit-id" }, "Vente"), choix, h("label", { for: "conflit-montant" }, "Nouveau prix, en euros"), prix, h("button", { type: "submit", id: "conflit" }, "Envoyer ce lot")),
    r && h("div", { class: "fiche" },
      r.conflits.length
        ? h("p", {}, etiquette("non", "Conflit, lot annulé."), r.conflits.map((x) => ` ${x.event_id} vaut ${euros(x.montant_en_base)} en base et ${euros(x.montant_recu)} dans le lot reçu. Le chargeur ne choisit pas à votre place.`), ` La vente nouvelle ${r.nouvelle}, écrite juste avant, est annulée avec le reste. Aucun accusé n'est envoyé.`)
        : h("p", {}, etiquette("oui", "Aucun conflit."), ` Le prix est le même : le lot est accepté et la vente nouvelle ${r.nouvelle} s'ajoute.`),
      h("p", {}, `Lignes avant : ${nombre(r.avant.lignes)}. Lignes après : ${nombre(r.apres.lignes)}.`), provenance(`${etat.racine}/conflit/ventes.sqlite`, requetes("lignes", "centimes"))));
}

// 4. Réparer

const GESTES = {
  relancer: ["Relancer", "Chargeur fragile, sur la base abîmée"],
  reparer: ["Réparer seulement", "Copie reconstruite, chargeur toujours fragile"],
  empecher: ["Empêcher seulement", "Contrainte d'unicité posée sur la base abîmée"],
  les_deux: ["Réparer et empêcher", "Copie reconstruite, chargeur corrigé"],
};

function vueReparer() {
  const a = etat.affaire, r = a.reparation;
  return [
    h("section", {}, h("h1", {}, "Comment rétablir le chiffre d'hier sans toucher aux preuves ?"),
      h("p", {}, "On reconstruit une copie depuis les fichiers sources, puis on la compare à la base d'origine. Aucune ligne n'est supprimée en place."),
      h("div", { class: "rang" }, a.scelles ? bouton("reparer", r ? "Reconstruire à nouveau" : "Reconstruire une copie", () => agir("/api/reparer", {}, { annonce: "Copie reconstruite." }), { class: r ? null : "principal" }) : boutonSceller("principal"))),
    r && h("section", {}, h("h2", {}, "Quel geste règle vraiment le problème ?"),
      h("p", {}, "Quatre exécutions réelles, chacune sur sa copie. La dernière colonne redonne L42 encore une fois."),
      tableau("Effet de chaque geste", ["Geste", "Au départ", "Après le geste", "Après un rejeu de plus", "Total final", "Verdict"], r.gestes.map((g) => {
        const fin = g.rejeu ?? g.apres, tient = fin.lignes === fin.distincts;
        return { classe: tient ? "mesure" : null, cellules: [h("span", {}, GESTES[g.geste][0], h("br"), h("span", { class: "discret" }, GESTES[g.geste][1])), `${nombre(g.depart)} lignes`, `${nombre(g.apres.lignes)} lignes`, g.rejeu ? `${nombre(g.rejeu.lignes)} lignes` : "refusé par SQLite", euros(fin.centimes), etiquette(tient ? "oui" : "non", tient ? "tient" : "reste faux")] };
      }), { n: [1, 2, 3, 4] }),
      h("p", {}, "Relancer répète l'écriture. Réparer rétablit hier, mais le prochain rejeu fausse demain. Empêcher protège demain, mais SQLite refuse la contrainte tant que les doublons sont là. Il faut les deux : c'est la copie propre qui reçoit la contrainte."),
      provenance(`${etat.racine}/reparation/gestes/`, requetes("lignes", "distincts", "centimes"))),
    r && h("section", {}, h("h2", {}, "La copie est-elle fidèle ?"),
      tableau("Rapprochement par lot", ["Lot", "Source", "Base d'origine", "Copie reconstruite", "Ventes corrigées"], r.rapprochement.lots.map((l) => [l.lot, `${nombre(l.source_lignes)} ventes, ${euros(l.source_centimes)}`, `${nombre(l.avant_lignes)} lignes, ${euros(l.avant_centimes)}`, `${nombre(l.apres_lignes)} lignes, ${euros(l.apres_centimes)}`, nombre(l.ventes_corrigees)]), { n: [1, 2, 3, 4] }),
      h("p", {}, r.rapprochement.copie_egale_source ? etiquette("oui", "La copie est égale aux sources.") : etiquette("non", "La copie diffère des sources.")),
      h("p", {}, r.original_intact ? etiquette("oui", "Les preuves d'origine n'ont pas changé.") : etiquette("non", "Les preuves d'origine ont changé depuis le scellé.")),
      repli("Où sont les fichiers ?", h("p", {}, "Origine : ", h("code", {}, `${a.racine}/ventes.sqlite`)), h("p", {}, "SHA-256 : ", h("code", {}, r.empreinte_original)), h("p", {}, "Copie : ", h("code", {}, `${etat.racine}/reparation/copie/ventes.sqlite`)), h("p", {}, "Scellés : ", h("code", {}, `${etat.racine}/scelles/`))),
      suite("incident/contester", "Mettre le raisonnement à l'épreuve")),
  ];
}

// 5. Contester

const BASE = { nb_l42: 60, montant_l42: 1000, nouvelles: 0, panne: true, mode: "fragile", journal: "exploitable" };
let labo = { ...BASE };
const JOURNAUX = { exploitable: "Complet", absent: "Absent", vide: "Vide", tronque: "Coupé en pleine ligne", contradictoire: "Contradictoire" };
const PREREGLAGES = [
  ["60 ventes vraiment nouvelles", { panne: false, nouvelles: 60 }],
  ["Prix de L42 doublé", { panne: false, montant_l42: 2000 }],
  ["L42 réduit à 30 ventes", { nb_l42: 30 }],
  ["Journal des accusés coupé", { journal: "tronque" }],
  ["Nuit sans panne", { panne: false }],
];

function vueContester() {
  const lancer = (p) => { labo = { ...BASE, ...p }; essaiOuvert = null; agir("/api/essai", labo, { annonce: "Essai terminé.", cible: "essai" }); };
  const saisie = (cle, texte, min) => h("label", {}, texte, h("input", { type: "number", id: `labo-${cle}`, value: labo[cle], min, max: 500, step: 1, required: true, onchange: (e) => { labo[cle] = e.target.valueAsNumber; } }));
  const choix = (cle, texte, options) => h("label", {}, texte, h("select", { id: `labo-${cle}`, onchange: (e) => { labo[cle] = JSON.parse(e.target.value); } }, options.map(([v, nom]) => h("option", { value: JSON.stringify(v), selected: labo[cle] === v }, nom))));
  const ouvert = etat.essais.find((e) => e.id === essaiOuvert) ?? etat.essais.at(-1);
  return [
    h("section", {}, h("h1", {}, "Un total qui monte suffit-il à conclure ?"),
      h("p", {}, "Changez une seule chose et relancez toute la nuit. La prévision ne bouge pas : 40 ventes dans L41, 60 dans L42, à 10 €."),
      h("div", { class: "rang" }, PREREGLAGES.map(([nom, p], i) => bouton(`prereglage-${i}`, nom, () => lancer(p)))),
      repli("Régler l'essai vous-même", h("form", { onsubmit: (e) => { e.preventDefault(); lancer(labo); } }, h("div", { class: "champs" },
        saisie("nb_l42", "Ventes dans L42", 1),
        h("label", {}, "Prix de L42, en euros", h("input", { type: "number", id: "labo-montant_l42", value: labo.montant_l42 / 100, min: 0.01, max: 10000, step: 0.01, required: true, onchange: (e) => { labo.montant_l42 = Math.round(e.target.valueAsNumber * 100); } })),
        saisie("nouvelles", "Ventes nouvelles, lot L43", 0),
        choix("panne", "Arrêt après l'écriture de L42", [[true, "Oui"], [false, "Non"]]), choix("mode", "Chargeur", [["fragile", "Fragile"], ["corrige", "Corrigé"]]), choix("journal", "Journal des accusés", Object.entries(JOURNAUX))),
        h("div", { class: "rang" }, h("button", { type: "submit", id: "lancer", class: "principal" }, "Lancer la nuit"))))),
    ouvert ? h("section", { id: "essai", tabindex: -1 }, resultatEssai(ouvert)) : h("p", { class: "discret" }, "Aucun essai pour l'instant."),
    etat.essais.length > 1 && h("section", {}, h("h2", {}, "Comparer vos essais"),
      tableau("Essais", ["Essai", "Ce qui a changé", "Lignes", "Identifiants", "Publié", "À retenir", "Cause", "Moment de l'arrêt"], etat.essais.map((e) => { const g = e.diagnostic; return { classe: e === ouvert && "mesure", cellules: [
        bouton(`ouvrir-${e.id}`, e.id.replace("essai-", "Essai "), () => { essaiOuvert = e.id; dessiner("essai"); }, { "aria-pressed": String(e === ouvert) }), resumer(e.scenario), nombre(g.mesures.lignes), nombre(g.mesures.distincts), euros(g.mesures.centimes), euros(g.uniques_centimes), enListe(g.causes), { aucun: "sans objet", demontre: "démontré", hypothese: "hypothèse" }[g.moment.statut]] }; }), { n: [2, 3, 4, 5] })),
    h("section", {}, suite("incident/rapport", "Rédiger le compte rendu")),
  ];
}

function resultatEssai(e) {
  const g = e.diagnostic, double = g.causes.includes("rejeu");
  const phrase = !g.causes.length ? "Aucun écart : le total est juste." : !double ? "Aucun doublon. Dédupliquer ici ferait disparaître de vraies ventes ou masquerait un prix à confirmer."
    : g.ecart === 0 ? "Le total paraît juste, et il est faux : deux erreurs se compensent." : `${pluriel(g.mesures.doublons_lignes, "ligne")} en double. Le chiffre à retenir est ${euros(g.uniques_centimes)}.`;
  return [h("h2", {}, resumer(e.scenario)), h("p", { class: "constat" }, phrase), mur(e.id, { range: "identifiant" }), cascade(g),
    g.moment.statut !== "aucun" && h("p", {}, etiquette(...(g.moment.statut === "demontre" ? ["oui", "Moment démontré."] : ["doute", "Moment supposé."])), ` ${g.moment.texte}`, g.moment.manque && ` Il manque ${g.moment.manque}.`),
    g.journal.anomalies.length > 0 && journalBrut(g.journal),
    repli("Voir la frise", frise(e.id)), provenance(`${etat.racine}/essais/${e.id}/ventes.sqlite`, requetes("lignes", "distincts", "centimes", "doublons_centimes"))];
}

function resumer(s) {
  const ecarts = [
    s.nb_l42 !== BASE.nb_l42 && `L42 à ${pluriel(s.nb_l42, "vente")}`, s.montant_l42 !== BASE.montant_l42 && `L42 à ${euros(s.montant_l42)}`,
    s.nouvelles && pluriel(s.nouvelles, "vente") + " en plus", s.panne ? "arrêt après écriture" : "sans arrêt", s.mode === "corrige" && "chargeur corrigé", s.journal !== "exploitable" && `journal ${JOURNAUX[s.journal].toLowerCase()}`].filter(Boolean).join(", ");
  return ecarts[0].toUpperCase() + ecarts.slice(1);
}

// 6. Rendre compte

function vueRapport() {
  const a = etat.affaire, adresse = `/api/compte-rendu.md?affaire=${a.id}`;
  const manque = a.guidee ? [!a.corrige && lien("incident/empecher", "le rejeu corrigé"), !a.reparation && lien("incident/reparer", "la réparation")].filter(Boolean) : [];
  return h("section", {}, h("h1", {}, "Le compte rendu à transmettre"),
    h("p", {}, "Le message en tête s'adresse au métier. La suite donne à l'équipe technique de quoi tout revérifier."),
    manque.length > 0 && h("p", {}, "Il signale comme non exécuté ce que vous n'avez pas encore fait : ", manque.map((m, i) => [i ? " et " : "", m]), "."),
    differe(appeler(adresse), (texte) => [
      h("div", { class: "rang" }, h("a", { class: "bouton principal", href: adresse, download: `compte-rendu-${a.id}.md` }, "Télécharger en Markdown"), copier(texte, "Copier le texte")),
      h("pre", { tabindex: 0, "aria-label": "Compte rendu en Markdown" }, texte)]),
    h("div", { class: "rang" }, lien("nuits", "S'entraîner sur une nuit inconnue")));
}

// Rendu et navigation

const route = () => { const [page, etape, lieu] = location.hash.slice(1).split("/"); return { page: page || "accueil", etape, lieu }; };
const aller = (adresse) => { if (location.hash !== `#${adresse}`) { navigue = true; location.hash = adresse; } };
let navigue = false;

function entete(a, active) {
  $("affaire").hidden = !active;
  if (!active) return;
  $("affaire").replaceChildren(h("div", { class: "barre" }, h("strong", {}, nomAffaire(a.id)),
    a.alerte && h("span", { class: "discret" }, `${euros(a.alerte.publie)} publiés, ${euros(a.alerte.prevu)} prévus`), bouton("recommencer", "Recommencer", () => recommencer(a.id))),
  h("nav", { "aria-label": "Étapes" }, h("ol", {}, etapesDe(a).map(([id, e], i) => {
    const ferme = e.corrige && !a.debriefing, faite = !ferme && !a.erreur && e.faite(a);
    return h("li", { class: ferme ? "ferme" : faite ? "faite" : null }, h("a", { href: `#${a.id}/${id}`, "aria-current": id === active ? "step" : null }, h("span", { class: "pastille", "aria-hidden": "true" }, faite ? "✓" : String(i + 1)), e.nom, ferme && h("span", { class: "invisible" }, " (après le débriefing)")));
  }))));
}

function contenu({ page, etape }) {
  if (page === "accueil") return vueAccueil();
  if (page === "nuits") return vueNuits();
  const a = etat.affaire, e = ETAPES[etape];
  if (a.erreur) return h("section", { class: "fiche" }, h("h1", {}, "Cette nuit n'est plus lisible"), h("p", {}, a.erreur), h("div", { class: "rang" }, bouton("recommencer-erreur", "Recommencer cette nuit", () => recommencer(a.id), { class: "principal" })));
  if (e.corrige && !a.debriefing) return h("section", {}, h("h1", {}, `« ${e.nom} » s'ouvre après votre réponse`), h("p", {}, "Cette étape contient le corrigé. Enquêtez, prenez position, puis demandez le débriefing."), suite(`${a.id}/${a.lieux.some((l) => l.constat) ? "decider" : "enqueter"}`, a.lieux.some((l) => l.constat) ? "Donner ma réponse" : "Commencer l'enquête"));
  return e.vue();
}

function dessiner(cible) {
  const r = route(), affaire = !["accueil", "nuits"].includes(r.page);
  if (affaire && !(r.etape in ETAPES && (etat.affaire.guidee || !ETAPES[r.etape].guidee))) r.etape = "enqueter";
  const focus = cible ?? document.activeElement?.id;
  for (const [id, pages] of [["nav-incident", ["incident"]], ["nav-nuits", ["nuits"]]]) {
    const ici = pages.includes(r.page) || (id === "nav-nuits" && r.page.startsWith("nuit-"));
    if (ici) $(id).setAttribute("aria-current", "page"); else $(id).removeAttribute("aria-current");
  }
  entete(etat.affaire, affaire && r.etape);
  $("contenu").replaceChildren(...[contenu(r)].flat(Infinity).filter(Boolean));
  document.title = `${affaire ? `${ETAPES[r.etape].nom}, ${nomAffaire(r.page).toLowerCase()}` : r.page === "nuits" ? "Nuits inconnues" : "Accueil"} · Ventes en trop`;
  const el = focus && $(focus);
  if (el) { el.focus({ preventScroll: true }); if (cible) el.scrollIntoView({ block: "start", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" }); }
}

async function naviguer() {
  const { page, lieu } = route(), voulue = page.startsWith("nuit-") ? page : "incident";
  const aJour = navigue && etat?.affaire.id === voulue;
  navigue = false;
  if (lieu) lieuxOuverts[page] = lieu;  // L'endroit ouvert survit à un rechargement.
  try {
    if (!aJour) etat = await appeler(`/api/etat?affaire=${encodeURIComponent(voulue)}`);
    signaler(null);
    dessiner();
  } catch (e) {
    $("affaire").hidden = true;
    $("contenu").replaceChildren(h("p", {}, lien("nuits", "Voir les nuits ouvertes"), " ou ", lien("accueil", "revenir à l'accueil"), "."));
    signaler(e);
  }
  $("contenu").focus({ preventScroll: true });
  scrollTo(0, 0);
}

addEventListener("hashchange", naviguer);
// Le lien d'évitement ne doit pas changer d'étape, puisqu'elle est portée par l'adresse.
document.querySelector(".saut").addEventListener("click", (e) => { e.preventDefault(); $("contenu").focus(); });
$("annuler").addEventListener("click", () => $("confirmation").close());
$("tout-effacer").addEventListener("click", () => confirmer("Tout effacer ?", "L'incident, toutes vos nuits inconnues et tous vos essais seront supprimés de ce navigateur. Cette action est définitive.", () => agir("/api/tout-effacer", {}, {
  annonce: "Tout est effacé.", apres: () => { for (const k of Object.keys(localStorage)) if (k.startsWith("blackout:")) localStorage.removeItem(k); corrigesOuverts.clear(); for (const k of Object.keys(lieuxOuverts)) delete lieuxOuverts[k]; aller("accueil"); } })));
naviguer();
