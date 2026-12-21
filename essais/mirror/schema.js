// Le schéma : les mêmes écarts, vus pièce par pièce, puis comme le total les additionne.

import { ETATS, euros, h, nombre } from "./outils.js";

const MAX_LIGNES = 12;
let vue = "pieces"; // conservée entre deux rendus

export function dessiner(zone, constats, ecartDesTotaux, examiner) {
  if (!constats.length) {
    zone.replaceChildren();
    return;
  }
  const mesures = constats.filter((c) => c.effet_ct !== null)
    .sort((a, b) => Math.abs(b.effet_ct) - Math.abs(a.effet_ct));
  const horsMesure = constats.length - mesures.length;
  const lignes = mesures.slice(0, MAX_LIGNES).map((c) => ({ id: c.id, nom: c.cle, ct: c.effet_ct, constat: c }));
  const reste = mesures.slice(MAX_LIGNES);
  if (reste.length) lignes.push({ nom: nombre(reste.length, "autre"), ct: somme(reste) });

  let cumul = 0;
  for (const ligne of lignes) {
    ligne.debut = cumul;
    cumul += ligne.ct;
  }
  const magnitude = mesures.reduce((s, c) => s + Math.abs(c.effet_ct), 0);
  const borne = Math.max(1, ...lignes.flatMap((l) => [Math.abs(l.ct), Math.abs(l.debut + l.ct)]));
  const position = (ct) => 50 + (ct / borne) * 48;

  const bulle = h("div", { class: "bulle", role: "tooltip", hidden: true });
  const corps = h("div", { class: "trace" }, lignes.map((ligne) => rangee(ligne, bulle, examiner)));
  const conclusion = h("p", { class: "conclusion", role: "status" });

  function placer() {
    lignes.forEach((ligne, i) => {
      const debut = vue === "total" ? ligne.debut : 0;
      const [a, b] = [position(debut), position(debut + ligne.ct)];
      ligne.barre.style.left = `${Math.min(a, b)}%`;
      ligne.barre.style.width = `${Math.abs(b - a)}%`;
      ligne.barre.style.transitionDelay = `${Math.min(i, 8) * 90}ms`;
      ligne.lien.style.left = `${b}%`;
      ligne.lien.hidden = vue !== "total" || i === lignes.length - 1;
    });
    const restant = ecartDesTotaux === null ? cumul : ecartDesTotaux;
    conclusion.replaceChildren(...(vue === "total"
      ? ["Additionnés avec leur signe, il en reste ", h("strong", {}, euros(cumul, true)), cumul === 0 && magnitude > 0
        ? ". Les écarts s'annulent : le total ne peut pas les voir."
        : cumul === 0 ? ". Une pièce manquante à 0,00 € ne change aucun total."
          : restant === cumul ? ". C'est tout ce que montre le total." : ". Le reste vient des lignes non comparables."]
      : ["Pris un par un, ces écarts représentent ", h("strong", {}, euros(magnitude)), magnitude
        ? ". C'est ce qu'il faut expliquer." : ". Le montant est nul, mais la pièce manque."]));
  }

  const choix = (valeur, texte) => {
    const radio = h("input", { type: "radio", name: "vue-schema", value: valeur, onchange: () => { vue = valeur; placer(); } });
    radio.checked = vue === valeur;
    return h("label", {}, radio, h("span", {}, texte));
  };

  zone.replaceChildren(h("figure", { class: "schema" },
    h("figcaption", {},
      h("h3", {}, "Pourquoi le total ne suffit pas"),
      h("fieldset", { class: "bascule" }, h("legend", { class: "cache" }, "Lecture des écarts"),
        choix("pieces", "Pièce par pièce"), choix("total", "Comme le total"))),
    lignes.length > 0 && h("p", { class: "legende" },
      h("span", { class: "cle moins" }), "cible sous la source", h("span", { class: "cle plus" }), "cible au-dessus"),
    lignes.length > 0 && corps, bulle, lignes.length > 0 && conclusion,
    horsMesure > 0 && h("p", { class: "discret" },
      `${nombre(horsMesure, "constat n'a", "constats n'ont")} pas d'effet chiffrable et ${horsMesure > 1 ? "ne figurent" : "ne figure"} pas ici.`),
  ));
  placer();
}

const somme = (constats) => constats.reduce((s, c) => s + c.effet_ct, 0);

function rangee(ligne, bulle, examiner) {
  const { constat, ct } = ligne;
  ligne.barre = h("span", { class: `barre-ecart ${ct < 0 ? "moins" : ct > 0 ? "plus" : "nul"}` });
  ligne.lien = h("span", { class: "lien" });
  const montrer = (e) => {
    if (!constat) return;
    bulle.replaceChildren(h("strong", {}, euros(ct, true)), ` ${ETATS[constat.etat]}`, h("br"), constat.message);
    bulle.hidden = false;
    const cadre = bulle.offsetParent.getBoundingClientRect();
    const barre = ligne.barre.getBoundingClientRect();
    const gauche = barre.left + barre.width / 2 - cadre.left - bulle.offsetWidth / 2;
    bulle.style.left = `${Math.max(0, Math.min(gauche, cadre.width - bulle.offsetWidth))}px`;
    bulle.style.top = `${barre.top - cadre.top - bulle.offsetHeight - 8}px`;
    e.currentTarget.classList.add("visee");
  };
  const cacher = (e) => {
    bulle.hidden = true;
    e.currentTarget.classList.remove("visee");
  };
  const contenu = [h("span", { class: "nom" }, ligne.nom),
    h("span", { class: "piste" }, h("span", { class: "zero" }), ligne.lien, ligne.barre),
    h("span", { class: "montant" }, euros(ct, true))];
  return constat
    ? h("button", { type: "button", class: "rangee", "aria-label": `${ligne.nom}, ${euros(ct, true)}, examiner`, onclick: () => examiner(ligne.id),
      onpointerenter: montrer, onpointerleave: cacher, onfocus: montrer, onblur: cacher }, contenu)
    : h("div", { class: "rangee" }, contenu);
}
