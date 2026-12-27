// Le pont : passer d'un total à un autre, vente par vente.
import { el, euros, eurosSignes, pluriel } from "./outils.js";

const NATURE = { ajoute: "ajoutée", retire: "retirée", modifie: "modifiée" };

function phrase({ de, vers, compteurs }) {
  const parts = Object.entries(compteurs).filter(([, n]) => n)
    .map(([nature, n]) => pluriel(n, `vente ${NATURE[nature]}`, `ventes ${NATURE[nature]}s`));
  if (!parts.length) return `Aucune différence : ces versions contiennent les mêmes ventes, pour ${euros(vers.total_ct)}.`;
  const quoi = parts.join(", ");
  return de.total_ct === vers.total_ct
    ? `Le total est resté à ${euros(vers.total_ct)}, mais son contenu a changé : ${quoi}.`
    : `De ${euros(de.total_ct)} à ${euros(vers.total_ct)} : ${quoi}.`;
}

function graphique(pont, ecran, actions) {
  const pas = pont.changements.map((c) => ({ ...c, cle: c.event_id }));
  if (pont.autres.nombre) pas.push({ cle: null, event_id: pluriel(pont.autres.nombre, "autre vente", "autres ventes"), effet_ct: pont.autres.effet_ct });
  let niveau = pont.de.total_ct;
  for (const p of pas) { p.debut = niveau; niveau += p.effet_ct; p.fin = niveau; }
  const niveaux = [pont.de.total_ct, ...pas.map((p) => p.fin)];
  const min = Math.min(...niveaux), max = Math.max(...niveaux);
  const marge = (max - min || 1) * 0.06;
  const x = (v) => ((v - min + marge) / (max - min + 2 * marge)) * 100;

  const borne = (nom, version) => el("div", { classe: "marche borne" },
    el("span", { classe: "nom" }, el("b", {}, nom), ` version ${version.numero}`),
    el("span", { classe: "plan", "aria-hidden": "true" }, el("i", { classe: "niveau", style: { left: `${x(version.total_ct)}%` } })),
    el("span", { classe: "nombre" }, el("b", {}, euros(version.total_ct))));
  const marche = (p, i) => {
    const contenu = [
      el("span", { classe: "nom" }, el("b", {}, p.event_id), p.nature ? ` ${NATURE[p.nature]}` : ""),
      el("span", { classe: "plan", "aria-hidden": "true" },
        el("i", { classe: `barre ${p.effet_ct < 0 ? "baisse" : "hausse"}`, style: { left: `${x(Math.min(p.debut, p.fin))}%`, width: `${Math.abs(x(p.fin) - x(p.debut))}%`, "--i": i } }),
        el("i", { classe: "raccord", style: { left: `${x(p.fin)}%` } })),
      el("span", { classe: "nombre" }, eurosSignes(p.effet_ct)),
    ];
    if (!p.cle) return el("div", { classe: "marche" }, contenu);
    return el("button", { type: "button", classe: "marche", "data-cle": `pont-${p.cle}`, "aria-expanded": String(ecran.trace?.event_id === p.cle), onclick: () => actions.tracer(p) }, contenu);
  };
  return el("div", { classe: `pont${ecran.animer ? " anime" : ""}` },
    borne("Avant", pont.de),
    pas.flatMap((p, i) => [marche(p, i), p.cle && ecran.trace?.event_id === p.cle ? preuves(ecran.trace) : null]),
    borne("Après", pont.vers));
}

function preuves(trace) {
  const cote = (nom, t, absence) => el("p", {}, el("b", {}, `${nom} : `), t
    ? t.lignes.map((l, i) => [i ? " et " : "", `ligne ${l.numero} `, el("code", {}, l.brut)])
    : absence);
  return el("div", { classe: "detail-ligne" }, cote("Avant", trace.avant, "cette vente n'était pas dans le lot."), cote("Après", trace.apres, "cette vente n'est plus dans le lot."));
}

export function dessinerPont(vue, ecran, actions) {
  const { versions, reference } = vue;
  const pont = ecran.pont;
  if (versions.length < 2) {
    return [el("p", { classe: "vide" }, "Il faut deux versions du même lot pour les comparer. Quand Lumen enverra une correction, vous verrez ici chaque vente qui a fait bouger le total.")];
  }
  const choix = (nom, cle, valeur) => el("label", {}, `${nom} `,
    el("select", { "data-cle": cle, onchange: (e) => actions.comparer({ [cle === "pont-de" ? "de" : "vers"]: Number(e.target.value) }) },
      versions.map((v) => el("option", { value: v.version_id, selected: v.version_id === valeur },
        `version ${v.numero}, ${euros(v.total_ct)}${v.version_id === reference?.version_id ? ", référence" : v.propre ? "" : ", incomplète"}`))));
  const blocs = [el("div", { classe: "choix" }, choix("Comparer", "pont-de", ecran.de), choix("avec", "pont-vers", ecran.vers))];
  if (!pont) return blocs;
  blocs.push(el("p", { classe: "constat" }, phrase(pont)));
  if (pont.changements.length) {
    blocs.push(graphique(pont, ecran, actions), el("p", { classe: "doux" }, "Échelle resserrée autour des deux totaux, elle ne part pas de zéro. Choisissez une vente pour voir ses lignes d'origine."));
  }
  blocs.push(...retour(pont, reference, ecran, actions));
  return blocs;
}

function retour(pont, reference, ecran, actions) {
  const { de, vers } = pont;
  if (!reference || de.version_id !== reference.version_id || vers.empreinte_metier === reference.empreinte_metier) return [];
  if (!vers.propre) return [el("p", {}, `La version ${vers.numero} a un rejet : elle ne peut pas devenir la référence.`)];
  return [el("form", { classe: "retour", onsubmit: (e) => { e.preventDefault(); actions.revenir(vers.version_id, new FormData(e.target).get("motif")); } },
    el("h3", {}, `Revenir à la version ${vers.numero} ?`),
    el("p", {}, `Par défaut, rien ne change : ${euros(reference.ca_net_ct)} reste la référence. Un retour publie ${euros(vers.total_ct)} à la place et garde la trace de votre décision.`),
    el("label", { for: "motif" }, "Motif, obligatoire"),
    el("input", { id: "motif", name: "motif", "data-cle": "motif", required: true, maxlength: 200, autocomplete: "off", valeur: ecran.motif, oninput: (e) => { ecran.motif = e.target.value; } }),
    el("button", { type: "submit", "data-cle": "revenir" }, `Publier ${euros(vers.total_ct)} à la place de ${euros(reference.ca_net_ct)}`))];
}
