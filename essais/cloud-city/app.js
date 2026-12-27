// L'écran affiche ce que la chaîne a décidé. Il ne calcule aucun total et ne juge aucune ligne.
import { METIER, TECHNIQUE, appeler, bouton, el, euros, heure, pluriel, tableau } from "./outils.js";
import { dessinerEtape, dessinerTrajet } from "./trajet.js";
import { dessinerPont } from "./pont.js";
import { brouillonExecute, dessinerAtelier, suivre } from "./atelier.js";

const $ = (id) => document.getElementById(id);
let vue = null;
const ecran = { etape: null, ligne: null, pont: null, de: null, vers: null, trace: null, motif: "", animer: false, copie: false, confirmer: false };
let occupe = false;

// --- Actions -------------------------------------------------------------------

async function agir(action) {
  if (occupe) return;
  occupe = true;
  document.body.setAttribute("aria-busy", "true");
  $("erreur").textContent = "";
  try {
    await action();
  } catch (erreur) {
    $("erreur").textContent = erreur.message;
    $("erreur").scrollIntoView({ block: "nearest" });
  } finally {
    occupe = false;
    document.body.removeAttribute("aria-busy");
  }
}

async function recevoir(nouvelle, animer = false) {
  vue = nouvelle;
  Object.assign(ecran, { etape: null, ligne: null, trace: null, motif: "", copie: false, confirmer: false, animer });
  ecran.pont = vue.pont;
  if (!ecran.pont && vue.versions.length > 1) {
    const ids = vue.versions.map((v) => v.version_id);
    ecran.pont = await appeler(`/api/pont?de=${ids.at(-2)}&vers=${ids.at(-1)}`);
  }
  ecran.de = ecran.pont?.de.version_id;
  ecran.vers = ecran.pont?.vers.version_id;
  suivre(vue);
  afficher();
  ecran.animer = false;
}

const actions = {
  executer: (demande, duBrouillon = false) => agir(async () => {
    const etat = await appeler("/api/executer", demande);
    if (duBrouillon) brouillonExecute();
    await recevoir(etat, true);
    $("annonce").textContent = $("verdict").querySelector(".reponse").textContent;
    $("verdict").scrollIntoView({ block: "start" });
    $("verdict").focus({ preventScroll: true });
  }),
  regarder: (id) => agir(async () => {
    await recevoir(await appeler(`/api/etat?tentative=${id}`));
    $("verdict").scrollIntoView({ block: "start" });
  }),
  ouvrirLigne: (numero) => { ecran.ligne = ecran.ligne === numero ? null : numero; afficher(); },
  ouvrirEtape: (cle) => { ecran.etape = ecran.etape === cle ? null : cle; afficher(); },
  comparer: (choix) => agir(async () => {
    Object.assign(ecran, choix, { trace: null });
    ecran.pont = await appeler(`/api/pont?de=${ecran.de}&vers=${ecran.vers}`);
    ecran.animer = true;
    afficher();
    ecran.animer = false;
  }),
  tracer: (changement) => agir(async () => {
    const id = changement.event_id;
    if (ecran.trace?.event_id === id) ecran.trace = null;
    else {
      const chercher = (version) => appeler(`/api/trace?${new URLSearchParams({ version, event_id: id })}`);
      const [avant, apres] = await Promise.all([
        changement.nature === "ajoute" ? null : chercher(ecran.de), changement.nature === "retire" ? null : chercher(ecran.vers)]);
      ecran.trace = { event_id: id, avant, apres };
    }
    afficher();
  }),
  revenir: (version, motif) => agir(async () => {
    await recevoir(await appeler("/api/revenir", { version, motif, publication_attendue: vue.reference.publication_id }), true);
    $("verdict").scrollIntoView({ block: "start" });
    $("verdict").focus({ preventScroll: true });
  }),
  importer: (fichier, jour, tailleMax) => agir(async () => {
    if (fichier.size > tailleMax) throw new Error("Ce fichier dépasse 5 Mo. Utilisez la commande « executer » pour les gros lots.");
    const url = await new Promise((ok, ko) => {
      const lecteur = new FileReader();
      lecteur.onload = () => ok(lecteur.result);
      lecteur.onerror = () => ko(new Error("Ce fichier n'a pas pu être lu."));
      lecteur.readAsDataURL(fichier);
    });
    await recevoir(await appeler("/api/executer", { fichier: url.slice(url.indexOf(",") + 1), nom: fichier.name, jour }), true);
    $("verdict").scrollIntoView({ block: "start" });
  }),
  copier: () => agir(async () => {
    try {
      await navigator.clipboard.writeText(vue.note.texte);
    } catch {
      throw new Error("La copie a été refusée par le navigateur. Sélectionnez le texte à la main.");
    }
    ecran.copie = true;
    $("annonce").textContent = "Texte copié";
    afficher();
  }),
};

// --- Réponse et suite ----------------------------------------------------------

function repondre() {
  const { tentative: t, reference: r } = vue;
  if (!t) return { ton: "", titre: "Pas encore de réponse", raisons: [`Un lot de ${pluriel(vue.attente.length, "ligne", "lignes")} est arrivé. Personne ne l'a contrôlé.`] };
  const incident = t.etat_technique !== "terminee";
  if (t.tentative_id !== vue.derniere) {
    return { ton: "", titre: `Relecture : ${euros(t.total_provisoire_ct)}`, raisons: [
      `Voici la tentative ${t.tentative_id}, comme elle s'est passée.`, ...t.motifs.map((m) => m.message), t.erreur,
      r ? `Aujourd'hui, le chiffre diffusable est ${euros(r.ca_net_ct)}, version ${r.numero}.` : "Aucun chiffre n'est diffusable aujourd'hui."] };
  }
  if (t.autorisation === "autorisee") {
    const pourquoi = {
      publiee: `${pluriel(r.nb_evenements, "vente contrôlée", "ventes contrôlées")}, aucun rejet, aucun conflit. La version ${r.numero} devient la référence.`,
      restauree: `Retour décidé à la version ${r.numero}. Motif : ${r.motif}`,
      deja_reference: t.meme_contenu_que ? `Ce fichier contient les mêmes ventes que la version ${t.meme_contenu_que}, écrites autrement. Rien n'a été compté deux fois.`
        : "Ce fichier était déjà la référence. Rien n'a été compté deux fois.",
    }[t.effet];
    // Une correction peut toucher une vente déjà publiée : c'est permis, donc cela doit se voir ici.
    const { modifie = 0, retire = 0 } = t.effet === "publiee" ? vue.pont?.compteurs ?? {} : {};
    const alerte = modifie + retire ? el("p", { classe: "alerte" }, el("b", {}, "À vérifier : "),
      `${pluriel(modifie + retire, "vente déjà publiée a changé", "ventes déjà publiées ont changé")}${vue.pont.de.total_ct === vue.pont.vers.total_ct ? ", alors que le total est resté le même" : ""}. `,
      bouton("Voir lesquelles", "voir-pont", () => $("t-pont").scrollIntoView({ block: "start" }), { classe: "lien" })) : null;
    return { ton: "oui", titre: `Oui, ${euros(r.ca_net_ct)}`, raisons: [pourquoi], alerte };
  }
  const cause = incident ? ["Le dernier traitement s'est arrêté avant la fin. Il n'a rien laissé derrière lui.", t.erreur] : t.motifs.map((m) => m.message);
  if (r) return { ton: "reserve", titre: `Oui, mais toujours ${euros(r.ca_net_ct)}`, raisons: ["Le dernier lot reçu n'est pas retenu.", ...cause, `La version ${r.numero} reste la référence.`] };
  return { ton: "non", titre: "Non, pas encore", raisons: [...cause, t.total_provisoire_ct === null ? null : `${euros(t.total_provisoire_ct)} n'est qu'un total provisoire.`] };
}

function suite() {
  const { tentative: t, note, exercices } = vue;
  if (!t) {
    return [el("p", {}, exercices[0].question), bouton(exercices[0].action, "suite", () => actions.executer({ exercice: exercices[0].id }), { classe: "principal" }),
      vue.retablissable ? el("p", {}, bouton("Retrouver l'exercice d'avant la remise à zéro", "retablir", () => agir(async () => recevoir(await appeler("/api/retablir", {}))), { classe: "lien" })) : null];
  }
  if (t.tentative_id !== vue.derniere) return [bouton("Revenir à la situation actuelle", "suite", () => actions.regarder(vue.derniere), { classe: "principal" })];
  if (t.etat_technique !== "terminee") {
    return [el("p", {}, "Le fichier reçu est intact. Vous pouvez relancer sans risque de doublon."),
      t.version ? bouton("Relancer ce lot", "suite", () => actions.executer({ relancer: t.tentative_id }), { classe: "principal" }) : null];
  }
  const recul = t.motifs.length && t.motifs.every((m) => ["contenu_remplace", "version_depassee"].includes(m.code));
  return [
    recul ? el("p", {}, "Rien à faire si ce renvoi est une erreur. S'il est voulu, ", bouton("examinez ce que vous perdriez", "examiner", () => { $("t-pont").scrollIntoView({ block: "start" }); $("motif")?.focus({ preventScroll: true }); }, { classe: "lien" }), ".") : null,
    note ? el("div", { classe: "note" }, el("h3", {}, note.destinataire), el("p", { classe: "note-texte" }, note.texte),
      bouton(ecran.copie ? "Copié" : "Copier ce message", "copier", actions.copier, { classe: "principal" })) : null,
  ];
}

function afficherVerdict() {
  const { tentative: t } = vue;
  const { ton, titre, raisons, alerte } = repondre();
  $("verdict").replaceChildren(
    el("div", { classe: `reponse-bloc ${ton}` },
      el("h1", {}, `Puis-je diffuser le CA net du ${vue.jour_long} ?`),
      el("p", { classe: "reponse" }, titre),
      raisons.filter(Boolean).map((x) => el("p", {}, x)),
      alerte,
      el("dl", { classe: "etats" },
        el("div", {}, el("dt", {}, "Traitement"), el("dd", {}, t ? TECHNIQUE[t.etat_technique] : "Pas lancé")),
        el("div", { classe: t?.autorisation }, el("dt", {}, "Diffusion de ce lot"), el("dd", {}, t ? METIER[t.autorisation] : "Non évaluée")),
        el("div", {}, el("dt", {}, "Total de ce lot"), el("dd", {}, t ? euros(t.total_provisoire_ct) : "Inconnu")))),
    el("div", { classe: "suite" }, el("h2", {}, "Et maintenant ?"), suite()));
}

function afficherSituations() {
  const suivante = vue.exercices.find((x) => !x.fait);
  $("situations").replaceChildren(
    el("div", { classe: "suivante" }, !vue.tentative ? el("p", {}, "Dix cas à essayer dans l'ordre que vous voulez. Le premier est proposé plus haut.") : suivante
      ? [el("p", {}, el("b", {}, `${suivante.titre}. `), suivante.question), bouton(suivante.action, "suivante", () => actions.executer({ exercice: suivante.id }))]
      : el("p", {}, "Vous avez tout exploré. Changez une ligne plus bas et prédisez la réponse avant de contrôler.")),
    el("ol", { classe: "puces" }, vue.exercices.map((x) => el("li", {},
      bouton([x.titre, x.fait ? el("span", { classe: "invisible" }, ", déjà vu") : null], `ex-${x.id}`, () => actions.executer({ exercice: x.id }), { classe: `puce${x.fait ? " fait" : ""}${x === suivante ? " prochaine" : ""}`, title: x.question })))));
}

function afficherJournal() {
  const { journal, tentative } = vue;
  $("t-journal").textContent = `Journal des tentatives (${journal.length})`;
  $("journal").replaceChildren(journal.length
    ? tableau([["Tentative"], ["Heure"], ["Jour"], ["Provenance"], ["Version"], ["Traitement"], ["Diffusion"], ["Total", "nombre"]], journal.map((t) =>
      el("tr", { classe: t.tentative_id === tentative?.tentative_id ? "courante" : null },
        el("td", {}, bouton(`n° ${t.tentative_id}`, `t-${t.tentative_id}`, () => actions.regarder(t.tentative_id), { classe: "lien", "aria-label": `Relire la tentative ${t.tentative_id}` })),
        el("td", {}, heure(t.demarree_le)), el("td", {}, t.jour), el("td", {}, t.origine), el("td", {}, String(t.version_numero ?? "aucune")),
        el("td", {}, TECHNIQUE[t.etat_technique]), el("td", {}, METIER[t.autorisation]), el("td", { classe: "nombre" }, euros(t.total_provisoire_ct)))))
    : el("p", { classe: "vide" }, "Chaque essai laissera une ligne ici, même s'il échoue."));
  const effacer = () => agir(async () => { await recevoir(await appeler("/api/reinitialiser", {})); $("verdict").scrollIntoView({ block: "start" }); });
  $("remise").replaceChildren(...(!journal.length ? [] : ecran.confirmer
    ? [el("p", {}, "Repartir d'un exercice vide ? Vous pourrez annuler tant que vous n'aurez rien relancé."),
      bouton("Remettre à zéro", "remise-oui", effacer), bouton("Garder", "remise", () => { ecran.confirmer = false; afficher(); })]
    : [bouton("Remettre l'exercice à zéro", "remise", () => { ecran.confirmer = true; afficher(); })]));
}

function afficher() {
  const cle = document.activeElement?.dataset?.cle;
  afficherVerdict();
  afficherSituations();
  $("trajet").replaceChildren(...dessinerTrajet(vue, ecran, actions));
  $("etape").replaceChildren(...dessinerEtape(vue, ecran));
  $("pont").replaceChildren(...dessinerPont(vue, ecran, actions));
  dessinerAtelier(vue, $("atelier"), actions);
  afficherJournal();
  // Tout vient d'être redessiné : rendre le focus au même élément pour le clavier.
  if (cle) (document.querySelector(`[data-cle="${CSS.escape(cle)}"]:not(:disabled)`) ?? $("verdict")).focus({ preventScroll: true });
}

agir(async () => recevoir(await appeler("/api/etat")));
