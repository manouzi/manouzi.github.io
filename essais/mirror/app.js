// L'interface n'a aucune réponse en réserve : elle affiche l'état rendu par le serveur.

import { afficherMarkdown } from "./markdown.js";
import { $, ETATS, euros, h, jour, montant, nombre, remplir } from "./outils.js";
import { dessiner } from "./schema.js";

const STATUTS = { passe: "Passé", echoue: "Échoué", non_evalue: "Non évalué" };
const CHAMPS = { societe: "Société", mois: "Mois", devise: "Devise", arrete: "Arrêté" };
const CHOIX = { corriger: "À corriger", accepter: "Accepté" };
const VUES = ["comparer", "expliquer", "contester", "decider"];
const FILTRES = {
  cause: ["En cause", (p) => p.constats.length > 0],
  ecart: ["Écarts", (p) => p.etats.includes("ecart")],
  incomplet: ["Absences", (p) => p.etats.includes("incomplet")],
  entree_invalide: ["Entrées invalides", (p) => p.etats.includes("entree_invalide")],
  toutes: ["Toutes", () => true],
};
const MAX_PIECES = 200;

let etat = null;
let elements = []; // pièces, lignes sans clé et constats généraux de la dernière exécution
let filtre = "cause";
let choisi = null;
let affichee = null; // horodatage de l'exécution à l'écran
let avant = null; // exécution de référence choisie, sinon celle du serveur
const brouillons = new Map(); // arbitrages en cours de saisie, par constat

const memoire = {
  get nom() { try { return localStorage.getItem("mirror.nom") || ""; } catch { return ""; } },
  set nom(valeur) { try { localStorage.setItem("mirror.nom", valeur); } catch { /* stockage refusé */ } },
};

// --- Échanges : une demande à la fois, dans l'ordre

async function appeler(chemin, corps) {
  let reponse;
  try {
    reponse = await fetch(chemin, corps && {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(corps),
    });
  } catch {
    throw new Error("L’outil ne répond plus. Relancez « uv run python -m mirror », puis rechargez la page.");
  }
  if (reponse.ok) return reponse;
  const erreur = new Error((await reponse.json()).erreur);
  erreur.conflit = reponse.status === 409;
  throw erreur;
}

const lireEtat = async () => (await appeler(`/api/etat${avant ? `?avant=${avant}` : ""}`)).json();

let occupe = false;
async function agir(...etapes) {
  if (occupe) return false;
  occupe = true;
  document.body.setAttribute("aria-busy", "true");
  try {
    if (!(await sauver())) return false;
    for (const [chemin, corps] of etapes) {
      avant = null;
      etat = await (await appeler(chemin, corps || {})).json();
    }
    $("erreur").hidden = true;
    afficher();
    return true;
  } catch (erreur) {
    signaler(erreur.message);
    // L'écran suit le disque même quand l'action est refusée.
    etat = await lireEtat().catch(() => etat);
    afficher();
    return false;
  } finally {
    occupe = false;
    document.body.removeAttribute("aria-busy");
  }
}

function signaler(...contenu) {
  remplir($("erreur"), ...contenu);
  $("erreur").hidden = false;
}

// --- Navigation

function vueCourante() {
  const demandee = location.hash.slice(2); // « #/vue » : une ancre ferait défiler la page
  return VUES.includes(demandee) ? demandee : "comparer";
}

function montrerVue(focus) {
  const vue = vueCourante();
  for (const nom of VUES) $(nom).hidden = nom !== vue;
  document.querySelectorAll(".etapes a").forEach((a) => {
    if (a.hash === `#/${vue}`) a.setAttribute("aria-current", "step");
    else a.removeAttribute("aria-current");
  });
  if (vue === "contester") ajusterEditeurs();
  if (focus) {
    window.scrollTo(0, 0);
    $(vue).querySelector("h2").focus({ preventScroll: true });
  }
}

function aller(vue) {
  if (vueCourante() === vue) montrerVue(true);
  else location.hash = `/${vue}`;
}

// --- Rendu général

function afficher() {
  const { derniere } = etat;
  document.body.classList.toggle("caduc", etat.caduc);
  document.querySelectorAll("[data-vide]").forEach((e) => { e.hidden = Boolean(derniere); });
  document.querySelectorAll("[data-resultat]").forEach((e) => { e.hidden = !derniere; });
  const { societe, mois, devise } = etat.contrat.perimetre;
  $("contexte").textContent = [societe, mois, devise, `livraison ${etat.livraison.numero}`].filter(Boolean).join(" · ");
  const id = derniere && `${derniere.numero} ${derniere.horodatage}`;
  if (id !== affichee) {
    // Un ancien filtre ne doit pas cacher les causes d'un nouveau résultat.
    affichee = id;
    filtre = "cause";
    $("recherche").value = "";
  }
  elements = derniere ? composer(derniere.diagnostic, etat.dossier.constats) : [];
  afficherGuide();
  afficherEtapes();
  afficherComparaison();
  if (derniere) {
    afficherFiltres();
    afficherPieces();
  }
  afficherContestation();
  afficherDecision();
}

function afficherEtapes() {
  const { derniere, dossier, decision, caduc } = etat;
  const total = dossier ? dossier.constats.length : 0;
  $("e-comparer").textContent = !derniere ? "à lancer" : caduc ? "caduc" : total ? nombre(total, "constat") : "aucun écart détecté";
  $("e-expliquer").textContent = !derniere || !total || derniere.simulation ? "" : `arbitrage : ${total - dossier.a_instruire} sur ${total}`;
  $("e-contester").textContent = etat.copie.simulation ? "simulation en cours" : "";
  $("e-decider").textContent = decision && decision.actuelle ? { refuser: "refusée", autoriser: "autorisée" }[decision.choix] : "à prendre";
}

function afficherGuide() {
  const { derniere, dossier, decision, livraison, action, apercu } = etat;
  let texte;
  let raisons = [...etat.avertissements];
  if (action.code === "reparer") {
    texte = "Le contrat de conversion est inutilisable. Aucun avis n'est valable sans lui.";
    raisons = [etat.contrat.erreur, "Rétablissez le fichier contrat.toml, par exemple avec « git checkout -- contrat.toml », puis vérifiez à nouveau. Vos exécutions et vos arbitrages sont conservés.", ...raisons];
  } else if (!derniere) {
    const egaux = apercu && apercu.source.total_ct !== null && apercu.source.total_ct === apercu.cible.total_ct;
    texte = `Livraison ${livraison.numero} reçue. ${egaux ? "Les totaux sont égaux, mais aucune" : "Aucune"} pièce n'a encore été vérifiée.`;
  } else if (etat.caduc) {
    texte = `L'avis de l'exécution ${derniere.numero} est caduc. Il ne peut plus être exporté ni décidé.`;
    raisons = [...etat.raisons, ...raisons];
  } else if (derniere.simulation) {
    texte = `Simulation : ${derniere.diagnostic.avis.libelle}. La livraison ${livraison.numero}, elle, n'a pas changé.`;
  } else if (decision && decision.actuelle) {
    texte = `Livraison ${livraison.numero} : ${decision.libelle}, par ${decision.nom}.`;
  } else if (dossier.a_instruire) {
    texte = `${nombre(dossier.constats.length, "constat bloque", "constats bloquent")} la livraison ${livraison.numero}. ${dossier.a_instruire === dossier.constats.length ? "Aucun n'est encore arbitré" : `${nombre(dossier.a_instruire, "reste", "restent")} à arbitrer`}.`;
  } else {
    texte = dossier.constats.length ? "Tous les constats sont arbitrés. La décision vous appartient." : "Aucun constat bloquant dans les contrôles réalisés. La décision vous appartient.";
  }
  $("guide").className = `guide large ${action.code === "reparer" || etat.caduc ? "alerte" : derniere && derniere.simulation ? "simule" : ""}`;
  $("guide-texte").textContent = texte;
  remplir($("guide-raisons"), raisons.map((r) => h("li", {}, r)));
  $("action").textContent = action.code === "reparer" ? "Vérifier à nouveau" : action.texte;
  $("action").hidden = false;
}

/** Place le lecteur sur un élément, une fois la vue affichée. */
const viser = (element) => setTimeout(() => {
  element.scrollIntoView({ block: "center" });
  element.focus({ preventScroll: true });
}, 60);

const ACTIONS = {
  reparer: () => rafraichir(true),
  comparer: async () => { if (await agir(["/api/comparer"])) aller("comparer"); },
  reprendre: async () => { if (await agir(["/api/reprendre"], ["/api/comparer"])) aller("comparer"); },
  arbitrer: () => examiner(etat.action.constat),
  decider: () => {
    aller("decider");
    viser($("decision").querySelector("input:enabled"));
  },
  livraison: () => {
    aller("decider");
    viser($("t-livraison"));
  },
  proces_verbal: () => { aller("decider"); ouvrirProcesVerbal(etat.decision.numero); },
};

// --- 1. Comparer

function afficherComparaison() {
  const { derniere, apercu, contrat } = etat;
  const d = derniere && derniere.diagnostic;
  const sommes = d ? d.sommes : apercu;
  $("totaux").hidden = !sommes;
  $("apres-calcul").hidden = !d;
  $("avant-calcul").hidden = Boolean(d) || !sommes;
  for (const cote of ["source", "cible"]) {
    const lignes = etat.copie[cote].split(/\r?\n/);
    $(`brut-${cote}`).textContent = lignes.slice(0, 12).join("\n") + (lignes.length > 13 ? `\n… ${lignes.length - 12} autres lignes` : "");
  }
  if (!sommes) {
    $("t1").textContent = "Rien ne peut être comparé pour l'instant";
    return;
  }
  const [s, c] = [sommes.source.total_ct, sommes.cible.total_ct];
  const ecart = s === null || c === null ? null : c - s;
  const constats = d ? etat.dossier.constats.length : 0;
  const lecture = ecart === null ? (s === c ? "Les deux totaux manquent" : "Un des deux totaux manque") : ecart === 0 ? "Les totaux sont égaux" : `Les totaux diffèrent de ${euros(Math.abs(ecart))}`;
  $("t1").textContent = !d ? `${lecture}. Est-ce une preuve ?`
    : etat.caduc ? "Dernier résultat, à recalculer"
    : constats ? `${lecture}${ecart === 0 ? ", et pourtant " : " et "}${nombre(constats, "constat bloque", "constats bloquent")}`
      : `${lecture}, et chaque pièce aussi`;
  const bloc = (cote, role) => h("div", {},
    h("span", {}, `${contrat.sources[cote]} (${role})`),
    h("strong", { class: "montant" }, sommes[cote].total_ct === null ? "Aucun total" : euros(sommes[cote].total_ct)),
    h("small", {}, nombre(sommes[cote].lignes_sommees, "ligne sommée", "lignes sommées"), sommes[cote].partiel && ", total partiel"));
  remplir($("totaux"), bloc("source", "source"),
    h("div", { class: "axe", "aria-hidden": "true" }, ecart === null ? "?" : ecart === 0 ? "=" : "≠"),
    bloc("cible", "cible"));
  if (!d) return;

  remplir($("controles"), d.controles.map((x) => h("li", { class: x.statut },
    h("b", {}, STATUTS[x.statut]), h("span", {}, x.nom, h("small", {}, x.detail)))));
  $("avis").className = `avis ${d.avis.favorable ? "favorable" : d.avis.etats[0]}`;
  remplir($("avis"),
    h("h3", {}, etat.caduc ? "Avis caduc" : "Avis sur ces contrôles"),
    h("p", { class: "libelle" }, d.avis.libelle),
    d.avis.etats.length > 1 && h("p", {}, `Causes présentes : ${d.avis.etats.map((e) => ETATS[e].toLowerCase()).join(", ")}.`),
    h("p", {}, d.avis.recommandation),
    derniere.simulation && h("p", { class: "mention" }, "Simulation : cet avis ne porte pas sur la livraison reçue."));
  dessiner($("schema"), etat.dossier.constats, ecart, examiner);
}

// --- 2. Expliquer

/** Tout ce qui s'examine : pièces, lignes sans clé, constats sans ligne. */
function composer(d, constats) {
  const parCle = Map.groupBy(constats, (c) => c.cle);
  const causes = new Map(d.causes.map((c) => [c.id, c]));
  const liste = [];
  const lignesVues = new Map();
  for (const constat of parCle.get(null) || []) {
    const ligne = causes.get(constat.id).lignes[0];
    if (!ligne) {
      liste.push({ id: constat.id, nom: constat.etat === "perimetre_incomparable" ? "périmètre" : "fichier", general: true, etats: [constat.etat], constats: [constat], source: [], cible: [] });
      continue;
    }
    const repere = `${ligne.fichier}:${ligne.ligne}`;
    if (lignesVues.has(repere)) {
      lignesVues.get(repere).constats.push(constat);
      continue;
    }
    const cote = ligne.fichier === d.entrees.source.fichier ? "source" : "cible";
    const complete = d.lignes_sans_cle.find((l) => l.fichier === ligne.fichier && l.ligne === ligne.ligne);
    const element = { id: repere, nom: "clé illisible", sansCle: true, etats: [constat.etat], constats: [constat], source: [], cible: [], [cote]: [complete] };
    lignesVues.set(repere, element);
    liste.push(element);
  }
  return [...liste, ...d.pieces.map((p) => ({ ...p, id: p.cle, nom: p.cle, constats: parCle.get(p.cle) || [] }))];
}

function afficherFiltres() {
  if (filtre === "cause" && !elements.some(FILTRES.cause[1])) filtre = "toutes";
  remplir($("filtres"), h("legend", { class: "cache" }, "Filtrer les pièces"), Object.entries(FILTRES).map(([id, [nom, garde]]) => {
    const n = elements.filter(garde).length;
    const radio = h("input", { type: "radio", name: "filtre", value: id, onchange: () => { filtre = id; afficherPieces(); } });
    radio.checked = id === filtre;
    return h("label", {}, radio, ` ${nom} (${n})`);
  }));
}

function statutArbitrage(p) {
  if (!p.constats.length || etat.derniere.simulation) return "";
  const faits = p.constats.filter((c) => c.arbitrage);
  if (faits.length < p.constats.length) return h("span", { class: "a-faire" }, "À arbitrer");
  return [...new Set(faits.map((c) => CHOIX[c.arbitrage.choix]))].join(", ");
}

function afficherPieces() {
  const texte = $("recherche").value.trim().toLowerCase();
  const trouvees = elements.filter(FILTRES[filtre][1]).filter((p) => !texte || p.nom.toLowerCase().includes(texte)
    || [...p.source, ...p.cible].some((l) => l.brut.toLowerCase().includes(texte)));
  const visibles = trouvees.slice(0, MAX_PIECES);
  const cote = (p, lignes) => {
    if (!lignes.length) return "—";
    if (lignes.length > 1) return `${lignes.length} lignes`;
    return lignes[0].centimes === null ? "illisible" : montant(lignes[0].centimes);
  };
  remplir($("pieces"), visibles.map((p) => h("tr", { "data-id": p.id, onclick: () => choisir(p.id) },
    h("td", {}, cote(p, p.source)),
    h("td", {}, h("button", { type: "button" }, p.nom)),
    h("td", {}, p.comparee && montant(p.ecart_ct, true),
      p.etats.length ? p.etats.map((e) => h("span", { class: `etat ${e}` }, ETATS[e]))
        : h("span", { class: `etat ${p.comparee ? "egal" : ""}` }, p.comparee ? "Égal" : "Non comparée")),
    h("td", {}, cote(p, p.cible)),
    h("td", {}, statutArbitrage(p)))));
  const note = !trouvees.length
    ? texte ? `Aucune pièce ne contient « ${$("recherche").value.trim()} » avec ce filtre.` : `Aucune pièce dans « ${FILTRES[filtre][0]} ».`
    : trouvees.length > MAX_PIECES ? `${MAX_PIECES} pièces affichées sur ${trouvees.length}. Affinez avec la recherche.` : "";
  $("note-pieces").textContent = note;
  $("note-pieces").hidden = !note;
  const garde = visibles.find((p) => p.id === choisi) || visibles[0];
  choisir(garde ? garde.id : null);
}

/** Ouvre l'examen d'une pièce, d'un repère de ligne ou d'un constat. */
function examiner(id) {
  const p = elements.find((x) => x.id === id || x.constats.some((c) => c.id === id));
  if (!p) return;
  $("recherche").value = "";
  if (!FILTRES[filtre][1](p)) filtre = p.constats.length ? "cause" : "toutes";
  choisi = p.id;
  afficherFiltres();
  afficherPieces();
  aller("expliquer");
}

function choisir(id) {
  choisi = id;
  document.querySelectorAll("#pieces tr").forEach((tr) => {
    const actif = tr.dataset.id === id;
    tr.classList.toggle("choisie", actif);
    tr.querySelector("button").setAttribute("aria-pressed", String(actif));
  });
  const p = elements.find((x) => x.id === id);
  if (!p) {
    remplir($("detail"), h("p", { class: "discret" }, "Aucune pièce à expliquer ici."));
    return;
  }
  const colonne = (nom, cote) => h("div", {}, h("h4", {}, nom),
    p[cote].length ? p[cote].map((l) => [
      h("small", {}, `${l.fichier}, ligne ${l.ligne}`),
      h("code", {}, l.brut),
      h("ol", {}, l.conversion.map((x) => h("li", {}, x)), l.motifs.map((m) => h("li", { class: "entree_invalide" }, m.message))),
      h("button", { type: "button", class: "lien-bouton", onclick: () => simulerLigne(cote, l) }, "Simuler une correction"),
    ]) : h("p", { class: p.sansCle ? "discret" : "incomplet" }, p.sansCle ? "Clé illisible : aucune correspondance cherchée." : "Aucune ligne avec cette clé."));
  remplir($("detail"),
    h("h3", {}, p.general ? "Constat général" : p.sansCle ? "Ligne à clé illisible" : `Pièce ${p.nom}`),
    p.general ? h("p", {}, p.constats[0].message)
      : [h("div", { class: "cotes" }, colonne("Source", "source"), colonne("Cible", "cible")),
        h("p", { class: "calcul" }, calcul(p)), compensation(p)],
    p.constats.map((c) => blocArbitrage(c, p)));
}

function calcul(p) {
  if (!p.comparee) return "Écart non calculé : l’outil ne remplace jamais une valeur absente, illisible ou en double.";
  const [s, c] = [p.source[0].centimes, p.cible[0].centimes];
  const terme = (n) => (n < 0 ? `(−${Math.abs(n)})` : String(n));
  const resultat = p.ecart_ct < 0 ? `−${Math.abs(p.ecart_ct)}` : p.ecart_ct > 0 ? `+${p.ecart_ct}` : "0";
  return ["Cible moins source : ", h("span", { class: "montant" }, `${terme(c)} − ${terme(s)} = ${resultat}`),
    " centimes, soit ", h("strong", {}, montant(p.ecart_ct, true)), "."];
}

function compensation(p) {
  if (!p.compensation) return null;
  const { opposees, nombre_opposees: n, net_des_autres_ct: autres } = p.compensation;
  const lien = (cle) => h("button", { type: "button", class: "lien-bouton", onclick: () => examiner(cle) }, cle);
  if (!n) return h("p", {}, `Aucune pièce ne porte l'écart exactement opposé. Les autres écarts totalisent ${euros(autres, true)}.`);
  return h("p", {}, n === 1
    ? [lien(opposees[0]), ` porte l'écart exactement opposé : dans le total, les deux disparaissent. `]
    : [`${n} pièces portent l'écart exactement opposé, dont `, opposees.flatMap((cle, i) => [i ? ", " : "", lien(cle)]), ". "],
  "C'est un constat arithmétique, pas une cause métier.");
}

function blocArbitrage(c, p) {
  const titre = p.constats.length > 1 ? `${ETATS[c.etat]} : ${c.message}` : "Votre arbitrage";
  const boite = h("form", { class: "arbitrage formulaire" });
  const a = c.arbitrage;
  const lecture = () => remplir(boite, h("h4", {}, titre),
    h("p", {}, h("strong", {}, CHOIX[a.choix]), ` : ${a.motif}`),
    h("p", { class: "discret" }, `${a.responsable}, ${jour(a.horodatage)}${a.livraison !== etat.livraison.numero ? `. Repris de la livraison ${a.livraison}, valeurs inchangées` : ""}`),
    etat.dossier.peut_refuser && h("div", { class: "actions" },
      h("button", { type: "button", onclick: saisie }, "Modifier"),
      h("button", { type: "button", onclick: () => agir(["/api/arbitrages", { execution: etat.derniere.numero, constats: [c.id], choix: "retirer" }]) }, "Retirer")));
  if (a) lecture();
  else if (!etat.dossier.peut_refuser) {
    remplir(boite, h("h4", {}, titre), h("p", { class: "discret" }, etat.dossier.obstacles[0]));
  } else saisie();
  return boite;

  function saisie() {
    const memo = brouillons.get(c.id) || { choix: a ? a.choix : "", motif: a ? a.motif : "" };
    const noter = () => brouillons.set(c.id, { choix: new FormData(boite).get("choix") || "", motif: motif.value });
    const option = (valeur, texte, precision, bloque) => {
      const radio = h("input", { type: "radio", name: "choix", value: valeur, required: true, disabled: bloque, onchange: noter });
      radio.checked = memo.choix === valeur;
      return h("label", { class: "option" }, radio, h("span", {}, texte, h("small", {}, precision)));
    };
    const motif = h("textarea", { name: "motif", rows: 2, required: true, maxlength: 500, oninput: noter });
    motif.value = memo.motif;
    const nom = h("input", { name: "nom", required: true, maxlength: 80, autocomplete: "name", value: memoire.nom });
    const freres = etat.dossier.constats.filter((x) => x.code === c.code && x.id !== c.id && !x.arbitrage);
    const tous = h("input", { type: "checkbox" });
    remplir(boite, h("h4", {}, titre),
      c.ancien_arbitrage && h("p", { class: "mention" }, `Arbitrage précédent (« ${c.ancien_arbitrage.motif} ») à refaire : les valeurs ont changé depuis.`),
      option("corriger", "À corriger avant la bascule", "Le constat bloque l'autorisation."),
      option("accepter", "Accepter en l'état", c.acceptable ? `Une réserve de ${euros(Math.abs(c.effet_ct))} figurera au procès-verbal.` : "Impossible : son effet sur le total n'est pas chiffrable.", !c.acceptable),
      h("label", {}, "Motif", motif), h("label", {}, "Votre nom", nom),
      freres.length > 0 && h("label", { class: "option" }, tous, h("span", {}, freres.length === 1 ? "Appliquer aussi à l'autre constat du même type" : `Appliquer aussi aux ${freres.length} autres constats du même type`)),
      h("button", { type: "submit" }, "Consigner"));
    boite.onsubmit = async (e) => {
      e.preventDefault();
      const choix = new FormData(boite).get("choix");
      const suite = tous.checked ? freres.filter((x) => choix !== "accepter" || x.acceptable) : [];
      memoire.nom = nom.value.trim();
      const fait = await agir(["/api/arbitrages", { execution: etat.derniere.numero, constats: [c, ...suite].map((x) => x.id), choix, motif: motif.value, responsable: nom.value }]);
      if (fait) {
        brouillons.delete(c.id);
        $("action").focus();
      }
    };
  }
}

// --- 3. Contester

const editeurs = { source: $("edit-source"), cible: $("edit-cible") };
let modifies = new Set(); // saisies pas encore enregistrées
let minuterie = null;

function afficherContestation() {
  const { copie, derniere } = etat;
  remplir($("cas"), etat.cas.map((c) => h("button", { type: "button", disabled: !c.disponible,
    title: c.disponible ? null : "Ce cas ne s'applique pas à cette livraison", onclick: () => essayer(c.id) },
  h("b", {}, c.titre), h("small", {}, c.description))));
  for (const [cote, zone] of Object.entries(editeurs)) {
    const texte = copie[cote].replaceAll("\r\n", "\n");
    if (!modifies.has(cote) && zone.value !== texte) zone.value = texte;
    zone.readOnly = copie[cote].includes("\ufffd");
  }
  ajusterEditeurs();
  if (!modifies.has("perimetre")) {
    tableauPerimetre();
    $("bloc-perimetre").open ||= copie.modifications.some((m) => m.fichier === "perimetre.json");
  }
  $("reprendre").disabled = !copie.simulation;
  $("annuler").hidden = !copie.annulable;
  $("simuler").disabled = Boolean(derniere) && !etat.caduc;
  afficherEvolution();
}

function tableauPerimetre() {
  const { perimetre, perimetre_illisible: illisible } = etat.copie;
  remplir($("perimetre"),
    illisible && h("caption", { class: "mention" }, "perimetre.json est illisible. Le remplir ici le remplacera."),
    h("thead", {}, h("tr", {}, h("td"), h("th", { scope: "col" }, "Source"), h("th", { scope: "col" }, "Cible"))),
    h("tbody", {}, Object.entries(CHAMPS).map(([champ, nom]) => h("tr", {}, h("th", { scope: "row" }, nom),
      ["source", "cible"].map((cote) => h("td", {}, h("input", {
        "data-cote": cote, "data-champ": champ, "aria-label": `${nom}, ${cote}`, autocomplete: "off",
        value: String((perimetre[cote] || {})[champ] ?? ""), oninput: () => noterSaisie("perimetre"),
      })))))));
}

function ajusterEditeurs() {
  for (const [cote, zone] of Object.entries(editeurs)) {
    const n = zone.value.split("\n").length;
    zone.rows = Math.min(n, 18);
    const retouchees = new Set(etat.copie.modifications.filter((m) => m.fichier === `${cote}.csv`)
      .flatMap((m) => m.copie.map((l) => l.ligne)));
    const gouttiere = zone.previousElementSibling;
    // Au-delà, numéroter chaque ligne coûterait plus que cela n'aide.
    remplir(gouttiere, n <= 2000 && Array.from({ length: n }, (_, i) =>
      h("span", { class: retouchees.has(i + 1) ? "retouchee" : null }, String(i + 1))));
    gouttiere.scrollTop = zone.scrollTop;
  }
}

function noterSaisie(nom) {
  modifies.add(nom);
  $("sauvegarde").textContent = "Enregistrement…";
  clearTimeout(minuterie);
  minuterie = setTimeout(async () => {
    if (occupe) return noterSaisie(nom);
    if (await sauver()) afficher();
    return undefined;
  }, 500);
}

let envoi = Promise.resolve(true);
/** Enregistre la saisie en attente. Rend false si le disque a changé entre-temps. */
function sauver() {
  clearTimeout(minuterie);
  envoi = envoi.then(async () => {
    if (!modifies.size) return true;
    const noms = modifies;
    modifies = new Set();
    const corps = { base: etat.copie.empreinte, textes: {} };
    for (const cote of ["source", "cible"]) if (noms.has(cote)) corps.textes[cote] = editeurs[cote].value;
    if (noms.has("perimetre")) {
      corps.perimetre = { source: {}, cible: {} };
      $("perimetre").querySelectorAll("input").forEach((i) => { corps.perimetre[i.dataset.cote][i.dataset.champ] = i.value; });
    }
    try {
      etat = await (await appeler("/api/copie", corps)).json();
      $("sauvegarde").textContent = "Brouillon enregistré.";
      return true;
    } catch (erreur) {
      noms.forEach((n) => modifies.add(n));
      $("sauvegarde").textContent = "Brouillon non enregistré.";
      signaler(erreur.message, erreur.conflit && h("div", { class: "actions" },
        h("button", { type: "button", onclick: () => trancherConflit(true) }, "Garder ma saisie"),
        h("button", { type: "button", onclick: () => trancherConflit(false) }, "Prendre la version du disque")));
      return false;
    }
  });
  return envoi;
}

async function trancherConflit(garder) {
  if (!garder) modifies = new Set();
  $("erreur").hidden = true;
  etat = await lireEtat();
  await sauver();
  afficher();
}

const essayer = (id) => agir(["/api/cas", { id }], ["/api/comparer"]).then((fait) => {
  if (fait) $("evolution").scrollIntoView({ block: "nearest" });
});

async function simulerLigne(cote, ligne) {
  const lignes = editeurs[cote].value.split("\n");
  if (lignes[ligne.ligne - 1] !== ligne.brut) {
    signaler(`La ligne ${ligne.ligne} de ${ligne.fichier} a changé depuis cette comparaison. Relancez-la d'abord.`);
    return;
  }
  aller("contester");
  await new Promise((suite) => { setTimeout(suite, 50); });
  const zone = editeurs[cote];
  const debut = lignes.slice(0, ligne.ligne - 1).reduce((s, l) => s + l.length + 1, 0);
  const separateur = Math.max(ligne.brut.lastIndexOf(","), ligne.brut.lastIndexOf(";"));
  const position = cote === "source" ? ligne.brut.lastIndexOf(",") : ligne.brut.lastIndexOf(";");
  zone.focus();
  zone.setSelectionRange(debut + (position < 0 ? separateur : position) + 1, debut + ligne.brut.length);
  zone.scrollIntoView({ block: "center" });
}

function decrire(e) {
  return `${e.simulation ? "simulation" : "livraison"} ${e.livraison}, exécution ${e.numero}`;
}

function afficherEvolution() {
  const { derniere, evolution: e } = etat;
  if (!derniere || !e) {
    remplir($("evolution"));
    return;
  }
  const anciennes = etat.executions.filter((x) => x.numero < derniere.numero);
  const selecteur = h("select", { onchange: async (ev) => { avant = Number(ev.target.value); await rafraichir(true); $("evolution").querySelector("select").focus(); } },
    anciennes.slice(-50).reverse().map((x) => h("option", { value: x.numero, selected: x.numero === e.numero_avant }, `${decrire(x)} : ${x.avis}`)));
  const groupe = (nom, constats, classe) => h("div", { class: classe }, h("h4", {}, `${nom} (${constats.length})`),
    constats.length ? h("ul", {}, constats.slice(0, 20).map((c) => h("li", {}, c.message)), constats.length > 20 && h("li", {}, `et ${constats.length - 20} autres`)) : h("p", { class: "discret" }, "Aucun"));
  const mesures = [["Avis", "avis"], ["Total source", "total_source_ct"], ["Total cible", "total_cible_ct"], ["Écart net", "ecart_net_ct"],
    ["Somme des magnitudes", "magnitude_ct"], ["Clés comparées", "cles_comparees"]];
  const valeur = (v, champ) => (champ.endsWith("_ct") ? montant(v, champ === "ecart_net_ct") : String(v));
  remplir($("evolution"), h("h3", {}, "Avant et après"),
    etat.caduc && h("p", { class: "mention" }, "Résultat de la dernière comparaison. Le brouillon a changé depuis."),
    h("p", {}, h("label", {}, "Avant : ", selecteur), " ", h("span", {}, `Après : ${decrire(derniere)}.`)),
    e.entrees_modifiees.includes("contrat.toml") && h("p", { class: "mention" }, "Le contrat a changé entre les deux : l'écart vient peut-être des règles, pas des données."),
    !e.entrees_modifiees.length && h("p", {}, "Mêmes entrées, même résultat : c'est un rejeu."),
    h("div", { class: "suivi" }, groupe("Résolus", e.resolus, "resolus"), groupe("Persistants", e.persistants), groupe("Nouveaux", e.nouveaux, "nouveaux")),
    h("div", { class: "defile" }, h("table", { class: "simple" },
      h("thead", {}, h("tr", {}, ["Mesure", "Avant", "Après"].map((t) => h("th", { scope: "col" }, t)))),
      h("tbody", {}, mesures.map(([nom, champ]) => h("tr", { class: e.avant[champ] !== e.apres[champ] && "change" },
        h("th", { scope: "row" }, nom), h("td", {}, valeur(e.avant[champ], champ)), h("td", {}, valeur(e.apres[champ], champ))))))));
}

// --- 4. Décider

function afficherDecision() {
  const { derniere, dossier, decision, decisions, copie } = etat;
  $("contrat").textContent = etat.contrat.texte || etat.contrat.erreur;
  $("exemple").hidden = !etat.exemple_disponible;
  for (const cote of ["source", "cible"]) {
    const champ = $(`l-${cote}`);
    if (document.activeElement !== champ && !champ.dataset.saisi) champ.value = (copie.perimetre[cote] || {}).arrete || "";
  }
  remplir($("historique"), decisions.length > 0 && [h("h3", {}, "Décisions signées"),
    h("ol", { class: "decisions", reversed: true }, [...decisions].reverse().map((x) => h("li", { value: x.numero },
      h("strong", {}, `Livraison ${x.livraison} : ${x.libelle}`), h("span", {}, x.motif),
      h("small", {}, `${x.nom}, ${jour(x.horodatage)} `), h("button", { type: "button", class: "lien-bouton", onclick: () => ouvrirProcesVerbal(x.numero) }, "Procès-verbal"))))]);
  if (!derniere) return;
  const d = derniere.diagnostic;
  const constats = dossier.constats;
  remplir($("bilan"),
    h("p", {}, `Livraison ${derniere.livraison}${derniere.simulation ? " (simulation)" : ""}. Avis de l’outil : `, h("strong", {}, d.avis.libelle), `. ${d.couverture.cles_comparees} pièces comparées.`),
    constats.length > 0 && h("ul", { class: "bilan" }, constats.slice(0, 50).map((c) => h("li", {},
      h("span", { class: `etat ${c.etat}` }, ETATS[c.etat]),
      h("span", {}, c.message, c.arbitrage && h("small", {}, `${CHOIX[c.arbitrage.choix]} : ${c.arbitrage.motif}`)),
      h("button", { type: "button", class: "lien-bouton", onclick: () => examiner(c.id) }, c.arbitrage ? "Revoir" : dossier.peut_refuser ? "Arbitrer" : "Voir")))),
    constats.length > 50 && h("p", { class: "discret" }, `et ${constats.length - 50} autres constats, visibles dans Expliquer.`));

  const signee = decision && decision.actuelle;
  $("decision").hidden = signee;
  if (!signee) {
    const ancien = new FormData($("decision"));
    const option = (valeur, texte, permis, precision) => {
      const radio = h("input", { type: "radio", name: "choix", value: valeur, required: true, disabled: !permis });
      radio.checked = permis && ancien.get("choix") === valeur;
      return h("label", { class: "option" }, radio, h("span", {}, texte, h("small", {}, precision)));
    };
    const reserves = dossier.acceptes ? `Avec ${nombre(dossier.acceptes, "réserve")}, pour ${euros(dossier.acceptes_magnitude_ct)}.` : "Aucun constat ne s'y oppose dans les contrôles réalisés.";
    const motif = h("textarea", { name: "motif", rows: 2, required: true, maxlength: 500 });
    motif.value = ancien.get("motif") || "";
    remplir($("decision"),
      option("refuser", "Refuser la bascule", dossier.peut_refuser, dossier.peut_refuser ? "La livraison doit être corrigée, puis reçue de nouveau." : dossier.obstacles[0]),
      option("autoriser", "Autoriser la bascule", dossier.peut_autoriser, dossier.peut_autoriser ? reserves : dossier.obstacles.join(" ")),
      h("label", {}, "Motif", motif),
      h("label", {}, "Votre nom", h("input", { name: "nom", required: true, maxlength: 80, autocomplete: "name", value: ancien.get("nom") || memoire.nom })),
      h("button", { type: "submit", disabled: !dossier.peut_refuser }, "Signer la décision"));
  }
  document.querySelectorAll("[data-export], #lire-rapport").forEach((b) => { b.disabled = etat.caduc; });
  if (etat.caduc && $("document").dataset.vivant) $("document").hidden = true;
  $("regle").textContent = d.regle_de_decision;
  remplir($("hors"), d.hors_controle.map((x) => h("li", {}, x)));
}

async function ouvrirDocument(chemin, vivant) {
  try {
    afficherMarkdown($("document"), await (await appeler(chemin)).text());
  } catch (erreur) {
    signaler(erreur.message);
    return;
  }
  $("document").dataset.vivant = vivant ? "oui" : "";
  $("document").prepend(h("div", { class: "actions" },
    !vivant && h("a", { href: chemin, download: true }, "Télécharger ce procès-verbal"),
    h("button", { type: "button", onclick: () => { $("document").hidden = true; } }, "Fermer")));
  $("document").hidden = false;
  $("document").scrollIntoView();
  $("document").focus({ preventScroll: true });
}

const ouvrirProcesVerbal = (n) => ouvrirDocument(`/api/decisions/${n}/proces-verbal.md`, false);

$("decision").addEventListener("submit", async (e) => {
  e.preventDefault();
  const saisie = Object.fromEntries(new FormData(e.target));
  memoire.nom = saisie.nom.trim();
  if (await agir(["/api/decisions", { execution: etat.derniere.numero, ...saisie }])) ouvrirProcesVerbal(etat.decision.numero);
});

async function enBase64(fichier) {
  if (!fichier) return null;
  return new Promise((oui, non) => {
    const lecteur = new FileReader();
    lecteur.onload = () => oui(lecteur.result.slice(lecteur.result.indexOf(",") + 1));
    lecteur.onerror = () => non(new Error(`${fichier.name} ne peut pas être lu.`));
    lecteur.readAsDataURL(fichier);
  });
}

async function recevoir(corps) {
  if (!(await agir(["/api/livraisons", corps]))) return;
  $("livraison").reset();
  document.querySelectorAll("#livraison input").forEach((i) => { delete i.dataset.saisi; });
  $("document").hidden = true;
  if (await agir(["/api/comparer"])) aller("comparer");
}

$("livraison").addEventListener("input", (e) => { e.target.dataset.saisi = "oui"; });
$("livraison").addEventListener("submit", async (e) => {
  e.preventDefault();
  try {
    const [source, cible] = await Promise.all(["f-source", "f-cible"].map((id) => enBase64($(id).files[0])));
    // Le reste du périmètre est repris ; seul l'arrêté est redéclaré à chaque extraction.
    const perimetre = Object.fromEntries(["source", "cible"].map((cote) =>
      [cote, { ...etat.copie.perimetre[cote], arrete: $(`l-${cote}`).value.trim() }]));
    await recevoir({ source, cible, perimetre, note: $("l-note").value });
  } catch (erreur) {
    signaler(erreur.message);
  }
});

// --- Commandes

$("action").addEventListener("click", () => ACTIONS[etat.action.code]());
$("recherche").addEventListener("input", afficherPieces);
$("simuler").addEventListener("click", () => agir(["/api/comparer"]));
$("reprendre").addEventListener("click", () => agir(["/api/reprendre"], ["/api/comparer"]));
$("annuler").addEventListener("click", () => agir(["/api/annuler"]));
$("exemple").addEventListener("click", () => recevoir({ exemple: true }));
$("lire-rapport").addEventListener("click", () => ouvrirDocument(`/api/executions/${etat.derniere.numero}/rapport.md`, true));
document.querySelectorAll("[data-export]").forEach((b) => b.addEventListener("click", async () => {
  const chemin = `/api/executions/${etat.derniere.numero}/${b.dataset.export}`;
  try {
    // Vérifie d'abord que l'export est permis : le disque a pu changer.
    await appeler(chemin);
    window.essaiTelecharger(chemin);
  } catch (erreur) {
    signaler(erreur.message);
    rafraichir(false);
  }
}));
$("zero").addEventListener("click", async () => {
  if (!(await agir(["/api/reinitialiser"]))) return;
  brouillons.clear();
  $("document").hidden = true;
  choisi = null;
  aller("comparer");
});
for (const [cote, zone] of Object.entries(editeurs)) {
  zone.addEventListener("input", () => { ajusterEditeurs(); noterSaisie(cote); });
  zone.addEventListener("scroll", () => { zone.previousElementSibling.scrollTop = zone.scrollTop; });
}

async function rafraichir(effacer) {
  try {
    etat = await lireEtat();
    if (effacer) $("erreur").hidden = true;
    afficher();
  } catch (erreur) {
    signaler(erreur.message);
  }
}

const signature = (e) => JSON.stringify([e.copie.empreinte, e.raisons, e.contrat.erreur, e.livraison.numero, e.executions.length, e.decisions.length, e.dossier && e.dossier.empreinte]);
// Fichiers, contrat ou autre onglet : le disque a pu changer pendant l'absence.
window.addEventListener("focus", async () => {
  if (!etat || occupe || modifies.size) return;
  const nouveau = await lireEtat().catch(() => null);
  if (nouveau && !occupe && !modifies.size && signature(nouveau) !== signature(etat)) {
    etat = nouveau;
    afficher();
  }
});
window.addEventListener("beforeunload", (e) => { if (modifies.size) e.preventDefault(); });
window.addEventListener("hashchange", () => montrerVue(true));

await rafraichir(true);
if (etat) montrerVue(false);
