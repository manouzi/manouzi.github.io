// Affiche le sous-ensemble de Markdown produit par rapport.py. Aucun HTML n'est interprété.

import { h } from "./outils.js";

function enLigne(texte) {
  const morceaux = [];
  // Ordre : code, gras, saut de ligne, caractère échappé, texte.
  const motif = /(``? ?)(.+?)( ?``?)(?!`)|\*\*(.+?)\*\*|<br>|\\([\\`*_[\]<>|])|[^\\`*<]+|./g;
  for (const m of texte.matchAll(motif)) {
    if (m[2] !== undefined) morceaux.push(h("code", {}, m[2].replaceAll("\\|", "|")));
    else if (m[4] !== undefined) morceaux.push(h("strong", {}, enLigne(m[4])));
    else if (m[0] === "<br>") morceaux.push(h("br"));
    else morceaux.push(m[5] ?? m[0]);
  }
  return morceaux;
}

const cellules = (ligne) => ligne.slice(1, -1).split(/(?<!\\)\|/).map((c) => c.trim());

export function afficherMarkdown(zone, texte) {
  const blocs = [];
  for (const bloc of texte.trim().split(/\n{2,}/)) {
    const lignes = bloc.split("\n");
    const titre = /^(#+) (.*)$/.exec(bloc);
    if (titre) blocs.push(h(titre[1].length === 1 ? "h3" : "h4", {}, enLigne(titre[2])));
    else if (bloc.startsWith("| ")) {
      const [entete, , ...corps] = lignes;
      blocs.push(h("div", { class: "defile" }, h("table", { class: "simple" },
        h("thead", {}, h("tr", {}, cellules(entete).map((c) => h("th", { scope: "col" }, enLigne(c))))),
        h("tbody", {}, corps.map((l) => h("tr", {}, cellules(l).map((c) => h("td", {}, enLigne(c)))))))));
    } else if (bloc.startsWith("- ")) blocs.push(h("ul", {}, lignes.map((l) => h("li", {}, enLigne(l.slice(2))))));
    else if (bloc.startsWith("> ")) blocs.push(h("blockquote", {}, enLigne(bloc.slice(2))));
    else blocs.push(h("p", {}, enLigne(bloc)));
  }
  zone.replaceChildren(...blocs);
}
