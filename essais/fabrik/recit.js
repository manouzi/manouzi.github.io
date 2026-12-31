/*
 * Fabrik · récit. Met en mots les résultats : décision, prochaine action, explications, export.
 * Aucun résultat n'est écrit ici, tous viennent de moteur.js et de doute.js.
 */
(function (racine, fabrique) {
  if (typeof module === "object" && module.exports) module.exports = fabrique(require("./moteur.js"), require("./projet.js"), require("./doute.js"));
  else racine.Recit = fabrique(racine.Moteur, racine.Projet, racine.Doute);
})(typeof self !== "undefined" ? self : this, function (M, P, D) {
  "use strict";

  /* Convention d'affichage : sous 10 % de résistance, un gain est dit fragile. */
  const FRAGILE = 10;

  const nb = (x) => String(x).replace("-", "−").replace(".", ",");
  const s = (x) => (x === null ? "inconnu" : nb(x) + " s");
  const signe = (x) => (x === null ? "inconnu" : (x > 0 ? "+" : "") + nb(x) + " s");
  const poste = (m) => (m ? M.NOMS_MACHINES[m] : "aucun poste");
  const sur = (m) => (m === "mac" ? "sur le Mac" : "sur " + poste(m));
  const pluriel = (n, mot) => nb(n) + " " + mot + (Math.abs(n) >= 2 ? "s" : "");
  const accord = (n, mot) => s(Math.abs(n)) + " " + mot + (Math.abs(n) >= 2 ? "s" : "");
  const gagnees = (g) => (g > 0 ? accord(g, "gagnée") : g < 0 ? accord(g, "perdue") : "ni gain ni perte");
  const liste = (mots) => (mots.length < 2 ? mots.join("") : mots.slice(0, -1).join(", ") + " et " + mots.at(-1));
  const nommerEntree = (e) => (e.tache ? e.tache + " " + sur(e.machine) : "le transfert");

  function nommerPlan(p, ordres = 1) {
    if (D.estReference(p) && ordres > 1) return "Tout sur PC 1";
    const base = M.TACHES.map((t) => t + " " + (p[t] ? sur(p[t]) : "sans poste")).join(", ");
    return M.memePoste(p) && ordres === 1 ? base + " (" + (p.ordre === "BA" ? "B puis A" : "A puis B") + ")" : base;
  }

  /* ---------- Résultat et décision ---------- */

  const sansPoste = (p, plan) => M.TACHES.filter((t) => !plan[t] || !p.actives[plan[t]]);

  const sure = (a) => a.conclusion === "gagne" && !(a.resistance.type === "resiste" && a.resistance.pct < FRAGILE);

  /* Plan qui garantit un gain supérieur à celui de la frise, s'il existe : on ne conseille jamais PC 1 avant d'avoir vérifié. */
  function plusSur(p, a) {
    const r = D.chercher(p);
    return [r.prudent, r.meilleurs[0]].find((x) => x && x.gains.pire > Math.max(0, a.gains.pire)) ?? null;
  }

  function resultat(p, plan, a) {
    if (!M.postesActifs(p).length) return { ton: "vide", texte: "Aucun poste disponible." };
    if (a.fin === null) {
      const n = sansPoste(p, plan);
      return { ton: "vide", texte: "Plan incomplet : " + liste(n) + (n.length > 1 ? " n’ont pas" : " n’a pas") + " de poste." };
    }
    const fin = "Ce plan finit à " + s(a.fin);
    if (a.gain === null) return { ton: "neutre", texte: fin + "." };
    /* La couleur suit la décision, pas le seul gain attendu : un gain incertain ou fragile n'est pas vert. */
    return { ton: sure(a) ? "gain" : a.conclusion === "perd" ? "perte" : "neutre", texte: fin + " : " + gagnees(a.gain) + "." };
  }

  /* Durée qui empêche le plus de conclure : celle dont l'écart, à lui seul, pèse le plus sur le gain. */
  const plusLourde = (a) => a.bascules.reduce((x, b) => (b.poids > (x?.poids ?? 0) ? b : x), null);

  function decision(p, plan, a) {
    if (!M.postesActifs(p).length) return { titre: "", raison: "Cocher au moins un poste pour calculer une fin." };
    if (a.fin === null) return { titre: "", raison: "Aucune fin n’est annoncée tant qu’il manque un poste." };
    const g = a.gains;
    const plages = g.pire !== g.mieux;
    switch (a.conclusion) {
      case "inconnu": return { titre: "", raison: "PC 1 est indisponible : sans lui, le gain est inconnu, pas nul." };
      case "reference": return { titre: "C’est le temps à battre.", raison: "Tout est sur PC 1, sans aucun échange." };
      case "egal": return { titre: "Garder PC 1 seul.", raison: "Même durée, sans dépendre des échanges." };
      case "perd": return { titre: "Garder PC 1 seul plutôt que ce plan.", raison: plages
        ? "Même au mieux : " + gagnees(g.mieux) + "."
        : "PC 1 seul finit à " + s(a.finReference) + "." };
      case "indecis": {
        const m = plusLourde(a);
        const suite = !m ? "" : m.essais.length > 1
          ? " Ce qui pèse le plus : " + nommerEntree(m) + ", de " + nb(m.min) + " à " + s(m.max) + " selon les essais."
          : " À chronométrer en premier : " + nommerEntree(m) + ".";
        return { titre: "Impossible de trancher pour ce plan.", raison: "Au pire " + gagnees(g.pire) + ", au mieux " + gagnees(g.mieux) + "." + suite };
      }
      default: {
        if (plages) return { titre: "Répartir ainsi.", raison: "Même au pire : " + gagnees(g.pire) + ". Au mieux : " + gagnees(g.mieux) + "." };
        if (a.resistance.type !== "resiste") return { titre: "Répartir ainsi.", raison: "" };
        const { pct } = a.resistance;
        return pct < FRAGILE
          ? { titre: "Gain fragile.", raison: "Il peut disparaître si les durées sont fausses de " + (pct + 1) + " %." }
          : { titre: "Répartir ainsi.", raison: "Le gain tient même si toutes les durées sont fausses de " + pct + " %." };
      }
    }
  }

  /* ---------- Prochaine action utile, une seule à la fois ---------- */

  function prochaine(etat, a) {
    const { projet: p, plan, faits } = etat;
    if (!M.postesActifs(p).length) return { texte: "Rends les trois postes disponibles pour recommencer.", action: "postes", libelle: "Tout rendre disponible" };
    if (a.fin === null) return { texte: "Glissez " + liste(sansPoste(p, plan)) + " sur une piste disponible.", action: "chercher", libelle: "Laisser l’outil placer" };
    if (a.finReference === null) return { texte: "Rends PC 1 disponible pour savoir si répartir fait gagner du temps.", action: "postes", libelle: "Tout rendre disponible" };
    const seuil = a.seuil.type === "seuil" ? a.seuil.T : null;
    if (!faits.reparti) return { texte: "Glissez B sur la piste du Mac : pouvez-vous battre PC 1 ?", action: "essai", libelle: "Montrer une répartition" };
    if (!faits.T && seuil !== null && a.gain > 0) return { texte: "Allonge les transferts : à partir de quand ce plan perd-il ?", action: "depasser", libelle: "Dépasser le seuil", T: Math.ceil(seuil * 1.4) };
    if (!faits.cherche) return { texte: a.gain > 0 ? "Ce plan gagne. En existe-t-il un meilleur ?" : "Ce plan ne gagne pas. Un autre gagne-t-il encore ?", action: "chercher", libelle: "Chercher le plus rapide" };
    if (!sure(a)) {
      const x = plusSur(p, a);
      if (x) return { texte: "Un autre plan gagne " + (x.gains.pire === x.gains.mieux ? "davantage." : "même au pire."), action: "placer", libelle: "Essayer ce plan", plan: x.plan };
    }
    if (a.conclusion === "indecis") {
      const m = plusLourde(a);
      if (m) return { texte: m.essais.length > 1
        ? "Trouvez pourquoi " + nommerEntree(m) + " varie autant. Sinon, gardez PC 1 seul : ce gain n’est pas sûr."
        : "Chronomètre " + nommerEntree(m) + " plusieurs fois et saisis tous les essais, séparés par un point-virgule.", action: "mesurer", libelle: "Aller à cette durée", cle: m.cle };
    }
    if (!faits.marge && a.resistance.type === "resiste") return { texte: "Ces durées sont supposées. Et si elles étaient fausses de 20 % ?", action: "douter", libelle: "Appliquer ± 20 %" };
    if (!etat.figees[0]) return { texte: "Figez cette expérience, puis changez une hypothèse pour comparer.", action: "figer", libelle: "Figer l’expérience" };
    return { texte: "Gardez une trace : la note se lit dans Obsidian et se rouvre ici.", action: "exporter", libelle: "Exporter la note" };
  }

  /* ---------- Explications ---------- */

  function decomposer(a) {
    if (a.gain === null) return "";
    if (!a.sim.transferts.length) return "Aucun échange dans ce plan : T ne change rien.";
    return "Avec des échanges gratuits, l’écart avec PC 1 seul serait de " + signe(a.gainSansEchange) + ". Les échanges retardent la fin de " +
      s(a.coutEchanges) + ". Reste " + signe(a.gain) + ".";
  }

  function expliquer(p, plan, a, t) {
    const x = a.sim.taches[t];
    if (!x) {
      if (plan[t] && p.actives[plan[t]]) return [t + " est placée " + sur(plan[t]) + ", mais attend " + liste(M.PREREQUIS[t].filter((q) => !a.sim.taches[q])) + ", sans poste disponible."];
      return [t + " n’a pas de poste disponible."];
    }
    const phrases = [];
    if (t === "C") {
      for (const e of x.entrees)
        phrases.push(e.transfert === null
          ? e.tache + " est déjà " + sur(x.machine) + " : son résultat est là dès sa fin, à " + s(e.arrivee) + "."
          : e.tache + " finit à " + s(e.finSource) + " " + sur(e.de) + ", puis voyage " + s(e.transfert) + " : arrivée à " + s(e.arrivee) + ".");
      if (x.retardataires.length > 1) phrases.push("Les deux entrées arrivent en même temps : aucune ne retarde l’autre.");
      else {
        const lente = x.entrees.find((e) => e.tache === x.retardataires[0]);
        const autre = x.entrees.find((e) => e !== lente);
        phrases.push("C’est " + lente.tache + " qui retarde le démarrage : elle arrive " + s(M.net(lente.arrivee - autre.arrivee)) + " après " + autre.tache + ".");
      }
    } else if (x.apres) {
      phrases.push(poste(x.machine) + " exécute une seule tâche à la fois : " + t + " attend la fin de " + x.apres + ", à " + s(x.debut) + ".");
    } else phrases.push("Aucun prérequis et poste libre : " + t + " démarre à 0 s.");
    phrases.push("Début " + nb(x.debut) + " + durée " + nb(x.duree) + " = fin à " + s(x.fin) + ".");
    return phrases;
  }

  const direChaine = (sim) =>
    M.chaine(sim).map((m) => (m.transfert === null ? "" : "échange " + nb(m.transfert) + " + ") + m.tache + " " + nb(m.duree)).join(" + ") + " = " + s(sim.fin);

  function direBascule(b, gain) {
    if (b.seuil === null) return "ne change jamais la décision à elle seule";
    const verbe = gain > 0 ? "gain perdu à " : "égalité à ";
    return verbe + s(b.seuil) + (b.ecart === null ? "" : " (" + (b.ecart > 0 ? "+" : "") + nb(b.ecart) + " %)");
  }

  function direSolidite(x) {
    if (x.gains.typique === null) return "gain inconnu sans PC 1";
    if (D.estReference(x.plan)) return "la référence";
    if (x.gains.pire !== x.gains.mieux) return "au pire " + gagnees(x.gains.pire);
    if (x.resistance.type === "resiste") return "résiste à " + x.resistance.pct + " % d’erreur";
    return gagnees(x.gains.typique);
  }

  function justifier(p, r) {
    if (!r.nbPlans) return ["Aucun plan à essayer : aucun poste n’est disponible."];
    const aff = M.postesActifs(p).length ** M.TACHES.length;
    const phrases = [pluriel(r.nbPlans, "plan") + " calculé" + (r.nbPlans > 1 ? "s" : "") + " : " + pluriel(aff, "affectation") + ", plus " +
      nb(r.nbPlans - aff) + " où A et B partagent un poste dans l’ordre inverse. Aucun ne finit avant " + s(r.fin) + "."];
    if (r.meilleurs.some((x) => D.estReference(x.plan))) phrases.push("Tout laisser sur PC 1 fait partie des plus rapides : avec ces durées, répartir ne fait rien gagner.");
    else if (r.meilleurs.length > 1 && r.meilleurs[0].gains.pire !== null)
      phrases.push(r.meilleurs.length + " répartitions sont à égalité. La plus solide face aux erreurs est en premier.");
    else if (r.meilleurs.length > 1) phrases.push(r.meilleurs.length + " répartitions sont à égalité. Celle avec le moins d’échanges est en premier.");
    else if (r.suivante !== null) phrases.push("Une seule répartition atteint ce temps. La suivante finit à " + s(r.suivante) + ".");
    return phrases;
  }

  function limiteAlgorithme() {
    const n = BigInt(M.MACHINES.length);
    return "Essayer tous les plans convient à trois tâches. Dix tâches donneraient " + (n ** 10n).toLocaleString("fr-FR") +
      " affectations sans compter les ordres, mille tâches un nombre de " + String(n ** 1000n).length + " chiffres : il faudrait une autre méthode.";
  }

  /* ---------- Comparer deux expériences figées ---------- */

  function comparer(e1, e2) {
    const changements = [];
    const noter = (nom, a, b) => { if (a !== b) changements.push({ nom, a, b }); };
    for (const t of M.TACHES) noter("Poste de " + t, poste(e1.plan[t]), poste(e2.plan[t]));
    if (M.memePoste(e1.plan) && M.memePoste(e2.plan)) noter("Ordre", e1.plan.ordre, e2.plan.ordre);
    const p1 = e1.projet, p2 = e2.projet;
    noter("Transfert", P.ecrireEssais(p1.T), P.ecrireEssais(p2.T));
    noter("Marge d’erreur", nb(p1.marge) + " %", nb(p2.marge) + " %");
    for (const m of M.MACHINES) noter(poste(m), p1.actives[m] ? "disponible" : "désactivé", p2.actives[m] ? "disponible" : "désactivé");
    for (const t of M.TACHES) for (const m of M.MACHINES) noter("Durée de " + t + " " + sur(m), P.ecrireEssais(p1.mesures[t][m]), P.ecrireEssais(p2.mesures[t][m]));
    const a1 = D.analyser(p1, e1.plan), a2 = D.analyser(p2, e2.plan);
    const ecart = a1.fin === null || a2.fin === null ? null : M.net(a2.fin - a1.fin);
    const effet = ecart === null ? "une des deux expériences n’a pas de fin"
      : ecart === 0 ? "les deux finissent en même temps" : "l’expérience 2 finit " + s(Math.abs(ecart)) + (ecart > 0 ? " plus tard" : " plus tôt");
    const lecture = changements.length === 0 ? "Les deux expériences sont identiques."
      : changements.length === 1 ? "Un seul changement (" + changements[0].nom + ") : " + effet + (ecart ? ", et cet écart vient de lui." : ".")
      : changements.length + " changements à la fois : " + effet + (ecart ? ", mais l’écart ne peut pas être attribué à un seul." : ".");
    return { changements, a1, a2, ecart, lecture };
  }

  const LIMITES = [
    "Rien n’est mesuré par l’outil : les durées sont fictives ou saisies à la main.",
    "Chaque transfert dure T, quels que soient le fichier, le sens et le nombre d’échanges simultanés.",
    "Un transfert ne ralentit pas les calculs. Pannes et temps de mise en route sont ignorés.",
    "Le retour du résultat final après C n’est pas compté.",
    "Le pire cas suppose que toutes les erreurs jouent en même temps contre le plan. Il ne donne aucune probabilité.",
  ];

  /* ---------- Export ---------- */

  function markdown(etat) {
    const { projet: p, plan } = etat;
    const a = D.analyser(p, plan), r = D.chercher(p), d = decision(p, plan, a);
    const cellule = (x) => String(x).replace(/\|/g, "\\|");
    const l = ["# Fabrik : expérience", "", "**" + resultat(p, plan, a).texte + "** " + [d.titre, d.raison].filter(Boolean).join(" "), "", "## Hypothèses", "",
      "- Transfert T : " + s(a.h.T) + (p.T.length > 1 ? ", médiane de " + P.ecrireEssais(p.T) : ""),
      "- Marge d’erreur sur les durées saisies une seule fois : ± " + nb(p.marge) + " %",
      "- Postes disponibles : " + (liste(M.postesActifs(p).map(poste)) || "aucun"), "",
      "| Tâche | " + M.MACHINES.map(poste).join(" | ") + " |", "| --- | ---: | ---: | ---: |"];
    for (const t of M.TACHES) l.push("| " + t + ". " + cellule(p.noms[t]) + " | " + M.MACHINES.map((m) => P.ecrireEssais(p.mesures[t][m])).join(" | ") + " |");
    l.push("", "Durées en secondes. Plusieurs valeurs dans une case : plusieurs essais, l’outil retient la médiane. C a besoin des résultats de A et de B.",
      "", "## Affectations et durées", "", "| Tâche | Poste | Début | Durée | Fin |", "| --- | --- | ---: | ---: | ---: |");
    for (const t of M.TACHES) {
      const x = a.sim.taches[t];
      l.push(x ? "| " + [t, poste(x.machine), nb(x.debut), nb(x.duree), nb(x.fin)].join(" | ") + " |" : "| " + t + " | non datée | | | |");
    }
    if (M.memePoste(plan)) l.push("", "Ordre sur le poste partagé : " + (plan.ordre === "BA" ? "B puis A" : "A puis B") + ".");
    l.push("", "## Gain", "", "- Fin du plan : " + s(a.fin), "- Fin de PC 1 seul : " + s(a.finReference), "- Gain : " + signe(a.gain));
    if (a.gains.pire !== a.gains.mieux) l.push("- Gain au pire : " + signe(a.gains.pire) + ", au mieux : " + signe(a.gains.mieux));
    if (a.resistance.type === "resiste") l.push("- La décision résiste à " + a.resistance.pct + " % d’erreur sur toutes les durées à la fois");
    if (r.nbPlans) l.push("- Meilleur temps parmi " + pluriel(r.nbPlans, "plan") + " : " + s(r.fin) + (r.meilleurs.length > 1 ? ", dont : " : " : ") + nommerPlan(r.meilleurs[0].plan, r.meilleurs[0].ordres));
    l.push("", "## Coût des échanges", "");
    if (!a.sim.transferts.length) l.push(a.fin === null ? "Inconnu : le plan est incomplet." : "Aucun transfert.");
    else {
      for (const x of a.sim.transferts) l.push("- " + x.tache + " : " + poste(x.de) + " vers " + poste(x.vers) + ", de " + nb(x.debut) + " à " + s(x.fin));
      l.push("- Durée cumulée des transferts : " + s(a.cumulTransferts), "- Retard réel sur la fin : " + s(a.coutEchanges));
    }
    if (a.bascules.length) {
      l.push("", "## Ce qui ferait changer la décision", "");
      for (const b of a.bascules) l.push("- " + (b.tache ? b.tache + " " + sur(b.machine) : "Transfert") + ", " + s(b.valeur) + " : " + direBascule(b, a.gain));
    }
    l.push("", "## Limites du modèle", "", ...LIMITES.map((x) => "- " + x),
      "", "## Données pour rouvrir l’expérience", "", "Ce bloc est relu par Fabrik. Modifier les tableaux ci-dessus ne le change pas.", "", P.blocDonnees(etat), "");
    return l.join("\n");
  }

  return { nb, s, signe, poste, sur, liste, gagnees, nommerPlan, nommerEntree, resultat, decision, prochaine, decomposer, expliquer, direChaine, direBascule, direSolidite, justifier, limiteAlgorithme, comparer, markdown, LIMITES };
});
