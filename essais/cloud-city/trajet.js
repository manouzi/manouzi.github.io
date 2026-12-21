// Le trajet : une ligne du fichier par rangée, quatre étapes en colonnes.
import { DESTIN, METIER, dateHeure, definitions, el, euros, lireBrut, pluriel, tableau } from "./outils.js";

const ETAPES = { arrivee: "Arrivée", controle: "Contrôle", stockage: "Stockage", rapport: "Rapport" };
const REGLES = { event_id: "Identifiant", event_date: "Date du lot", currency: "Devise EUR", net_ct: "Montant entier, en centimes" };

const fil = (coupe) => el("span", { classe: `fil${coupe ? " coupe" : ""}`, "aria-hidden": "true" });

function resumes(vue) {
  const t = vue.tentative;
  if (!t) return { arrivee: pluriel(vue.attente.length, "ligne en attente", "lignes en attente"), controle: "à faire", stockage: "à faire", rapport: "à faire" };
  const arrivee = t.version ? `${pluriel(t.version.nb_lignes, "ligne", "lignes")}, version ${t.version.numero}` : "non enregistré";
  if (t.etat_technique !== "terminee") return { arrivee, controle: "non conservé", stockage: "annulé", rapport: "rien de publié" };
  const c = t.compteurs;
  const effets = { publiee: "publié", restauree: "retour publié", deja_reference: "déjà publié", aucun: "non publié" };
  const arretees = c.lues - c.acceptes;
  return {
    arrivee,
    controle: arretees ? `${pluriel(arretees, "ligne arrêtée", "lignes arrêtées")}` : "tout passe",
    stockage: pluriel(c.acceptes, "vente", "ventes"),
    rapport: effets[t.effet],
  };
}

export function dessinerTrajet(vue, ecran, actions) {
  const t = vue.tentative;
  const r = resumes(vue);
  const entetes = Object.entries(ETAPES).map(([cle, nom], i) =>
    el("button", { type: "button", classe: `tete tete-${cle}`, "data-cle": `etape-${cle}`, disabled: !t, "aria-expanded": String(ecran.etape === cle), onclick: () => actions.ouvrirEtape(cle) },
      el("strong", {}, `${i + 1}. ${nom}`), el("small", {}, r[cle])));
  const lignes = t ? (t.lignes.length ? t.lignes : t.source) : vue.attente;
  const bruts = new Map((t ? t.source : vue.attente).map((x) => [x.numero, x.brut]));
  const rangees = lignes.flatMap((l, i) => rangee(l, bruts.get(l.numero), i, t, ecran, actions));
  if (t && !lignes.length) rangees.push(el("p", { classe: "rangee-vide" }, t.version ? "Le fichier reçu ne contient aucune ligne." : `Le lot n'a pas été reçu : ${t.erreur}`));

  const total = t?.total_provisoire_ct ?? null;
  const arrivee = el("div", { classe: `arrivee-total ${t?.autorisation ?? ""}`, style: { "grid-row": `2 / span ${Math.max(rangees.length, 1)}` } },
    el("span", {}, "Total du lot"),
    el("strong", { classe: "montant" }, t ? euros(total) : "?"),
    el("span", {}, t ? `Diffusion ${METIER[t.autorisation].toLowerCase()}` : "à calculer"));
  const grille = el("div", { classe: `schema${ecran.animer ? " anime" : ""}` }, entetes, rangees, arrivee);
  const masquees = t?.masquees ? el("p", { classe: "doux" }, `${pluriel(t.masquees, "autre ligne non affichée", "autres lignes non affichées")}. Les lignes à problème sont montrées en premier.`) : null;
  return [grille, masquees].filter(Boolean);
}

function rangee(l, brut, i, t, ecran, actions) {
  const { identifiant, montant } = lireBrut(brut ?? "");
  const verdict = l.destin;
  const passe = verdict === "accepte";
  const ouverte = ecran.ligne === l.numero;
  const nom = identifiant || "illisible";
  const etat = verdict ? DESTIN[verdict] : t ? "annulée" : "en attente";
  const bande = el("button", {
    type: "button", classe: `rangee ${verdict ?? "attente"}`, "data-cle": `ligne-${l.numero}`, "aria-expanded": String(ouverte),
    style: { "--i": Math.min(i, 20) }, "aria-label": `Ligne ${l.numero}, ${nom}, ${montant ?? "sans montant"}, ${etat}`, onclick: () => actions.ouvrirLigne(l.numero),
  },
  el("span", { classe: "case" }, el("span", { classe: "numero" }, String(l.numero)), el("b", {}, nom), el("code", {}, montant ?? "?"), fil(!verdict)),
  el("span", { classe: "case" }, el("span", { classe: "destin" }, etat, verdict === "doublon" ? ` de la ligne ${l.renvoi}` : ""), passe ? fil() : null),
  el("span", { classe: "case" }, passe ? [el("span", { classe: "depot" }, euros(l.net_ct)), fil()] : null));
  return ouverte ? [bande, detailLigne(l, brut, t)] : [bande];
}

function detailLigne(l, brut, t) {
  const blocs = [el("p", { classe: "brut" }, el("code", {}, brut ?? "Le fichier d'origine a été modifié ou supprimé : la preuve manque."))];
  if (!l.destin) {
    blocs.push(el("p", {}, t ? "Le traitement s'est arrêté. Rien n'a été conservé de son contrôle." : "Cette ligne attend d'être contrôlée."));
  } else if (l.destin === "rejet" && l.motifs.some((m) => m.champ)) {
    blocs.push(el("ul", { classe: "regles" }, Object.entries(REGLES).map(([champ, regle]) => {
      const defaut = l.motifs.find((m) => m.champ === champ);
      return el("li", { classe: defaut ? "ko" : "ok" }, el("b", {}, defaut ? "Non" : "Oui"), ` ${regle}. `, defaut?.message);
    })));
  } else {
    blocs.push(...l.motifs.map((m) => el("p", {}, m.message)));
  }
  if (l.destin === "accepte") blocs.push(el("p", {}, `Respecte les quatre règles du contrat. Compte pour ${euros(l.net_ct)} dans le total de ${euros(t.total_provisoire_ct)}.`));
  else if (l.destin) blocs.push(el("p", {}, "Ne compte pas dans le total."));
  return el("div", { classe: "detail-ligne" }, blocs);
}

// --- Preuves de chaque étape ---------------------------------------------------

export function dessinerEtape(vue, ecran) {
  const t = vue.tentative;
  if (!t || !ecran.etape) return [];
  const panneaux = { arrivee, controle, stockage, rapport };
  return [el("div", { classe: "preuve" }, el("h3", {}, `Étape ${ETAPES[ecran.etape]}`), panneaux[ecran.etape](t, vue))];
}

function arrivee(t) {
  if (!t.version) return [el("p", {}, `Le lot n'a pas pu être reçu. ${t.erreur}`)];
  const v = t.version;
  return [
    el("p", {}, t.brut_intact ? "Le fichier est gardé tel quel. Son empreinte vient d'être recalculée : il n'a pas bougé depuis sa réception."
      : "Attention : le fichier gardé ne correspond plus à son empreinte. Il a été modifié ou supprimé."),
    definitions([["Provenance", t.origine], ["Lot", v.lot_id], ["Première réception", dateHeure(v.recu_le)], ["Contrat appliqué", v.contrat],
      ["Fichier gardé", `var/${v.brut}`], ["Manifeste", `var/${v.manifeste}`], ["Empreinte SHA-256", v.empreinte]]),
  ];
}

const annule = (t) => [el("p", {}, t.erreur), el("p", {}, "Contrôle, stockage et publication forment une seule transaction. Elle a été annulée en entier : il ne reste ni vente, ni total partiel.")];

function controle(t) {
  if (t.etat_technique !== "terminee") return annule(t);
  const c = t.compteurs;
  return [
    el("p", {}, "Chaque ligne reçoit un seul destin, et le compte doit tomber juste."),
    definitions([["Lues", String(c.lues)], ["Acceptées", String(c.acceptes)], ["Doublons stricts", String(c.doublons)], ["Rejetées", String(c.rejets)],
      ["En conflit", String(c.conflits)], ["Suspendues par un conflit", String(c.suspendus)]]),
  ];
}

function stockage(t) {
  if (t.etat_technique !== "terminee") return annule(t);
  return [
    el("p", {}, t.compteurs.acceptes ? `${pluriel(t.compteurs.acceptes, "vente enregistrée", "ventes enregistrées")} pour la version ${t.version.numero}. La base refuse deux fois le même identifiant dans une version : rejouer un fichier n'ajoute rien.`
      : "Aucune vente enregistrée. Le total est inconnu, ce qui n'est pas zéro."),
    t.version.empreinte_metier ? definitions([["Empreinte des ventes", t.version.empreinte_metier]]) : null,
    t.version.empreinte_metier ? el("p", { classe: "doux" }, "Cette empreinte ignore l'ordre des lignes et les espaces. C'est elle qui reconnaît un vieux lot sous un nouvel habillage.") : null,
  ];
}

function rapport(t, vue) {
  const blocs = t.etat_technique !== "terminee" ? annule(t) : [
    el("p", {}, "Un lot devient la référence s'il contient au moins une vente, n'a ni rejet ni conflit, et n'est pas un ancien contenu déjà remplacé."),
    t.motifs.length ? el("ul", {}, t.motifs.map((m) => el("li", {}, m.message))) : el("p", {}, "Toutes les conditions sont remplies."),
  ];
  blocs.push(vue.publications.length ? tableau([["Publié à"], ["Version"], ["CA net", "nombre"], ["Statut"], ["Décision"]], vue.publications.map((p) =>
    el("tr", {}, el("td", {}, dateHeure(p.publiee_le)), el("td", {}, String(p.numero)), el("td", { classe: "nombre" }, euros(p.ca_net_ct)),
      el("td", {}, p.publication_id === vue.reference.publication_id ? "Référence" : "Remplacée"),
      el("td", {}, p.motif ? `Retour décidé : ${p.motif}` : "Automatique")))) : el("p", {}, "Rien n'a encore été publié pour ce jour."));
  return blocs;
}
