/* Fabrik · interface. Lit les gestes, appelle le calcul, redessine. Aucun travail hors d'un geste. */
(function () {
  "use strict";
  const M = Moteur, P = Projet, D = Doute, R = Recit;
  const $ = (id) => document.getElementById(id);
  const CLE = "fabrik";

  /* Espace insécable avant la ponctuation double et les unités : jamais un « : » seul en début de ligne. */
  const typo = (x) => x.replace(/ (?=[:;?!%»→]|s\b)/g, "\u00a0").replace(/« /g, "«\u00a0");

  function el(balise, props = {}, ...enfants) {
    const n = document.createElement(balise);
    for (const [k, v] of Object.entries(props)) {
      if (k === "data") Object.assign(n.dataset, v);
      else if (k in n) n[k] = v;
      else n.setAttribute(k, v);
    }
    n.append(...enfants.filter((e) => e !== null).map((e) => (typeof e === "string" ? typo(e) : e)));
    return n;
  }
  const place = (n, styles) => { Object.assign(n.style, styles); return n; };

  /* ---------- État, annulation, conservation ---------- */

  let etat = P.etatInitial();
  let choisie = "C";
  const pile = [];
  let dernierGeste = null;

  /* Tout changement passe ici : il devient annulable, puis il est conservé. Un curseur ne compte qu'une fois. */
  function geste(nom, changer, continu = false) {
    const avant = JSON.stringify(etat);
    changer();
    const p = etat.plan;
    if (M.TACHES.every((t) => p[t]) && !(p.A === p.B && p.B === p.C)) etat.faits.reparti = true;
    if (JSON.stringify(etat) !== avant) {
      if (!continu || dernierGeste !== nom) pile.push({ nom, avant });
      if (pile.length > 100) pile.shift();
      dernierGeste = continu ? nom : null;
      conserver();
    }
    dessiner();
  }

  function annuler() {
    const x = pile.pop();
    if (!x) return;
    etat = JSON.parse(x.avant);
    dernierGeste = null;
    conserver();
    $("erreur-duree").textContent = "";
    dessiner();
    dire("Annulé : " + x.nom + ".");
  }

  function conserver() {
    try { localStorage.setItem(CLE, JSON.stringify({ ...P.ecrireEtat(etat), le: new Date().toISOString() })); }
    catch { annoncerReprise("Ce navigateur refuse de conserver le travail. Exporter la note avant de fermer."); }
  }

  function annoncerReprise(texte) { $("reprise").textContent = texte; $("reprise").hidden = false; }

  function reprendre() {
    let brut = null;
    try { brut = localStorage.getItem(CLE); } catch { return; }
    if (brut === null) return;
    let lu = { ok: false, message: "contenu abîmé." }, le = null;
    try { const x = JSON.parse(brut); le = new Date(x.le); lu = P.lireEtat(x); } catch { /* le message par défaut suffit */ }
    if (!lu.ok) {
      try { localStorage.setItem(CLE + "-illisible", brut); } catch { /* rien de plus à faire */ }
      return annoncerReprise("Le travail conservé n’a pas pu être relu : " + lu.message + " Une copie est gardée dans le navigateur.");
    }
    etat = lu.etat;
    const quand = le && !Number.isNaN(le.getTime()) ? " du " + le.toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" }) : "";
    annoncerReprise("Reprise de votre travail" + quand + ".");
  }

  window.addEventListener("storage", (e) => {
    if (e.key === CLE) annoncerReprise("L’expérience a été modifiée dans un autre onglet. Recharger la page pour reprendre cette version, sinon la prochaine action ici la remplacera.");
  });

  /* ---------- Éléments persistants ---------- */

  /* Géométrie de la frise, en pixels. */
  const GEO = { regle: 40, bac: 56, piste: 88, ecart: 6, clip: 8, transfert: { A: 54, B: 70 }, pied: 28 };
  let domaine = 1;

  const plateau = $("plateau");
  const pistes = {}, etiquettes = {}, clips = {}, bascules = {}, champs = {}, plages = {}, noms = {}, choixPoste = {};

  for (const m of M.MACHINES) {
    pistes[m] = el("div", { className: "piste" });
    plateau.append(pistes[m]);
    bascules[m] = el("input", { type: "checkbox" });
    bascules[m].setAttribute("aria-label", R.poste(m) + " disponible");
    bascules[m].addEventListener("change", () => basculer(m, bascules[m].checked));
    etiquettes[m] = el("div", { className: "etiquette" }, el("strong", {}, R.poste(m)), el("label", {}, bascules[m], "disponible"));
    $("etiquettes").append(etiquettes[m]);
  }
  const bac = el("div", { className: "piste a-placer" }, "À placer");
  const decor = place(el("div", {}), { inset: "0", pointerEvents: "none" });
  plateau.append(bac, decor);
  for (const t of M.TACHES) {
    clips[t] = el("button", { type: "button", className: "clip " + t }, el("b", {}, t), el("span", {}));
    plateau.append(clips[t]);
    brancherClip(t);
  }

  function champEssais(cle, nom) {
    const c = el("input", { type: "text", autocomplete: "off" });
    c.setAttribute("aria-label", nom + ", en secondes. Plusieurs essais séparés par un point-virgule.");
    c.setAttribute("aria-describedby", "erreur-duree");
    c.addEventListener("focus", () => { c.value = P.ecrireEssais(essais(cle)); c.select(); });
    c.addEventListener("input", () => saisir(cle, c));
    c.addEventListener("blur", () => { c.removeAttribute("aria-invalid"); c.value = R.nb(P.mediane(essais(cle))); });
    c.addEventListener("keydown", (e) => { if (e.key === "Enter") c.blur(); });
    /* Une colonne copiée d'un tableur : sans cela, le champ collerait « 48 » et « 52 » en « 4852 ». */
    c.addEventListener("paste", (e) => {
      const texte = e.clipboardData.getData("text");
      if (!/[\r\n\t]/.test(texte)) return;
      e.preventDefault();
      c.setRangeText(texte.trim().split(/[\r\n\t]+/).join(" ; "), c.selectionStart, c.selectionEnd, "end");
      saisir(cle, c);
    });
    champs[cle] = c;
    plages[cle] = el("span", { className: "plage-saisie" });
    return el("td", {}, el("span", { className: "cadre" }, c), plages[cle]);
  }

  $("tete-hypotheses").append(el("tr", {}, el("th", { scope: "col" }, "Tâche"),
    ...M.MACHINES.map((m) => el("th", { scope: "col" }, R.poste(m))), el("th", { scope: "col" }, "Affectée à")));
  for (const t of M.TACHES) {
    noms[t] = el("input", { type: "text", className: "nom", maxLength: P.NOM_MAX, autocomplete: "off" });
    noms[t].setAttribute("aria-label", "Nom de la tâche " + t);
    noms[t].addEventListener("change", () => geste("nom de " + t, () => { etat.projet.noms[t] = P.lireNom(noms[t].value, t); }));
    choixPoste[t] = el("select", {}, el("option", { value: "", disabled: true }, "À placer"), ...M.MACHINES.map((m) => el("option", { value: m }, R.poste(m))));
    choixPoste[t].setAttribute("aria-label", "Poste de " + t);
    choixPoste[t].addEventListener("change", () => deplacer(t, choixPoste[t].value));
    $("corps-hypotheses").append(el("tr", {}, el("th", { scope: "row" }, el("b", {}, t), noms[t]),
      ...M.MACHINES.map((m) => champEssais(t + "|" + m, "Durée de " + t + " " + R.sur(m))), el("td", {}, choixPoste[t])));
  }
  const ligneT = champEssais("T", "Durée d’un transfert");
  $("corps-hypotheses").append(el("tr", {}, el("th", { scope: "row" }, el("b", {}, "T"), " Transfert"), ligneT, el("td", { colSpan: 3 })));

  for (const [cle, jeu] of Object.entries(P.JEUX)) $("jeu").append(el("option", { value: cle }, jeu.nom));
  $("jeu").append(el("option", { value: "libre", disabled: true }, "Mes durées"));
  $("limites").append(...R.LIMITES.map((x) => el("li", {}, x)));
  $("curseur-t").max = M.T_MAX;
  $("curseur-marge").max = P.MARGE_MAX;

  /* ---------- Gestes ---------- */

  function dire(message) { $("annonce").textContent = message; }
  function finEnMots() {
    const fin = M.simuler(P.hypotheses(etat.projet), etat.plan).fin;
    return fin === null ? "" : " Fin à " + R.s(fin) + ".";
  }
  function essais(cle) {
    if (cle === "T") return etat.projet.T;
    const [t, m] = cle.split("|");
    return etat.projet.mesures[t][m];
  }

  function deplacer(t, m, ordre) {
    if (!etat.projet.actives[m]) { dessiner(); return dire(R.poste(m) + " est désactivé. Le rendre disponible avant d’y placer " + t + "."); }
    choisie = t;
    geste("déplacement de " + t, () => { etat.plan = { ...etat.plan, [t]: m, ordre: ordre ?? etat.plan.ordre }; });
    dire(t + " placée " + R.sur(m) + "." + finEnMots());
  }

  function inverser(t, premiere) {
    if (t === "C") return dire("C passe toujours après A et B.");
    if (!M.memePoste(etat.plan)) return dire("L’ordre ne se choisit que si A et B partagent un poste.");
    geste("ordre de A et B", () => { etat.plan.ordre = premiere === (t === "A") ? "AB" : "BA"; });
    dire("Ordre : " + (etat.plan.ordre === "AB" ? "A puis B" : "B puis A") + "." + finEnMots());
  }

  function basculer(m, disponible) {
    const orphelines = disponible ? [] : M.TACHES.filter((t) => etat.plan[t] === m);
    geste("disponibilité de " + R.poste(m), () => {
      etat.projet.actives[m] = disponible;
      for (const t of orphelines) etat.plan[t] = null;
    });
    dire(R.poste(m) + (disponible ? " disponible." : " désactivé.") + (orphelines.length ? " À replacer : " + R.liste(orphelines) + "." : finEnMots()));
  }

  function saisir(cle, champ) {
    const lu = P.lireEssais(champ.value);
    if (!lu.ok) {
      champ.setAttribute("aria-invalid", "true");
      $("erreur-duree").textContent = "Refusé. " + lu.message + " Le calcul garde " + P.ecrireEssais(essais(cle)) + ".";
      return;
    }
    champ.removeAttribute("aria-invalid");
    $("erreur-duree").textContent = "";
    geste("durée de " + (cle === "T" ? "T" : cle.replace("|", " sur ")), () => {
      if (cle === "T") { etat.projet.T = lu.valeurs; etat.faits.T = true; }
      else { const [t, m] = cle.split("|"); etat.projet.mesures[t][m] = lu.valeurs; }
    }, true);
  }

  function reglerT(T) {
    plateau.classList.add("direct");
    geste("durée d’un transfert", () => { etat.projet.T = [T]; etat.faits.T = true; }, true);
  }
  function reglerMarge(marge) {
    plateau.classList.add("direct");
    geste("marge d’erreur", () => { etat.projet.marge = marge; etat.faits.marge = true; }, true);
  }

  function chercher() {
    const r = D.chercher(etat.projet);
    if (!r.nbPlans) return dire("Rien à chercher : aucun poste n’est disponible.");
    const premier = r.meilleurs[0];
    const meme = M.TACHES.every((t) => premier.plan[t] === etat.plan[t]);
    choisie = "C";
    geste("recherche", () => {
      etat.faits.cherche = true;
      if (meme) return;
      etat.avant = M.TACHES.every((t) => etat.plan[t]) ? { ...etat.plan } : null;
      etat.plan = { ...premier.plan };
    });
    dire((meme ? "Le plan sur la frise est déjà le meilleur trouvé." : "Le meilleur plan est placé sur la frise.") + finEnMots() + " Les " + r.nbPlans + " plans calculés sont plus bas.");
  }

  function placer(plan, message) {
    geste("changement de plan", () => {
      etat.plan = { ...plan };
      for (const t of M.TACHES) if (!etat.projet.actives[etat.plan[t]]) etat.plan[t] = null;
    });
    dire(message + finEnMots());
  }
  /* Le bouton cliqué disparaît avec la liste : la main passe à la frise. */
  function placerDepuisListe(plan) {
    placer(plan, "Plan placé sur la frise.");
    clips.C.focus();
  }

  function essayer() {
    if (!M.postesActifs(etat.projet).length) return dire("Rien à répartir : aucun poste n’est disponible.");
    placer(M.planEssai(etat.projet), "Une répartition d’essai, sans garantie d’être la meilleure.");
  }

  function figer(i) {
    geste("expérience " + (i + 1), () => { etat.figees[i] = P.copie({ projet: etat.projet, plan: etat.plan }); });
    dire("Expérience " + (i + 1) + " figée.");
  }

  $("cmd-pc1").addEventListener("click", () => {
    if (!etat.projet.actives[M.REFERENCE]) return dire("PC 1 est désactivé : ce plan n’est pas possible.");
    placer(M.toutSur(M.REFERENCE), "Tout est sur PC 1.");
  });
  $("cmd-essai").addEventListener("click", essayer);
  $("cmd-chercher").addEventListener("click", chercher);
  $("cmd-annuler").addEventListener("click", annuler);
  $("cmd-zero").addEventListener("click", () => {
    choisie = "C";
    $("erreur-duree").textContent = "";
    $("annonce-export").textContent = "";
    $("reprise").hidden = true;
    geste("remise à zéro", () => { etat = P.etatInitial(); });
    dire("Remis à zéro, expériences figées comprises. « Annuler » rétablit tout.");
  });
  document.addEventListener("keydown", (e) => {
    if (e.key.toLowerCase() !== "z" || !(e.ctrlKey || e.metaKey) || e.shiftKey || e.target.matches("input[type=text], textarea")) return;
    e.preventDefault();
    annuler();
  });
  $("curseur-t").addEventListener("input", (e) => reglerT(Number(e.target.value)));
  $("curseur-marge").addEventListener("input", (e) => reglerMarge(Number(e.target.value)));
  $("jeu").addEventListener("change", (e) => {
    const j = P.JEUX[e.target.value];
    $("erreur-duree").textContent = "";
    geste("changement d’exemple", () => {
      Object.assign(etat.projet, { mesures: P.copie(j.mesures), T: [...j.T], noms: { ...M.NOMS_TACHES } });
    });
    dire("Durées remplacées par l’exemple « " + j.nom + " »." + finEnMots());
  });

  let prochaine = null;
  $("prochaine-action").addEventListener("click", () => {
    const x = prochaine;
    if (x.action === "postes") geste("disponibilité des postes", () => { for (const m of M.MACHINES) etat.projet.actives[m] = true; });
    else if (x.action === "chercher") chercher();
    else if (x.action === "essai") essayer();
    else if (x.action === "placer") placer(x.plan, "Plan plus sûr placé sur la frise.");
    else if (x.action === "depasser") reglerT(x.T);
    else if (x.action === "douter") reglerMarge(20);
    else if (x.action === "mesurer") champs[x.cle].focus();
    else if (x.action === "figer") figer(0);
    else if (x.action === "exporter") telecharger();
  });

  /* Glisser à la souris ou au doigt, clic pour expliquer, flèches au clavier. */
  function brancherClip(t) {
    const clip = clips[t];
    let depart = null, ignorerClic = false;

    const pisteSous = (y) => M.MACHINES.find((m) => {
      const b = pistes[m].getBoundingClientRect();
      return y >= b.top - GEO.ecart / 2 && y <= b.bottom + GEO.ecart / 2;
    });
    const finir = () => {
      depart = null;
      clip.classList.remove("tire");
      clip.style.transform = "";
      for (const m of M.MACHINES) pistes[m].classList.remove("cible");
    };

    clip.addEventListener("pointerdown", (e) => {
      if (e.button !== 0) return;
      depart = { x: e.clientX, y: e.clientY, bouge: false };
      ignorerClic = false;
      clip.setPointerCapture(e.pointerId);
    });
    clip.addEventListener("pointermove", (e) => {
      if (!depart) return;
      const dx = e.clientX - depart.x, dy = e.clientY - depart.y;
      if (!depart.bouge && Math.hypot(dx, dy) < 5) return;
      depart.bouge = true;
      plateau.classList.remove("direct");
      clip.classList.add("tire");
      clip.style.transform = "translate(" + dx + "px," + dy + "px)";
      const sous = pisteSous(e.clientY);
      for (const m of M.MACHINES) pistes[m].classList.toggle("cible", m === sous && etat.projet.actives[m]);
    });
    clip.addEventListener("pointerup", (e) => {
      if (!depart) return;
      const { bouge } = depart;
      const boite = clip.getBoundingClientRect();
      finir();
      if (!bouge) return;
      ignorerClic = true;
      const m = pisteSous(e.clientY);
      if (!m) return dire(t + " n’a pas bougé : la déposer sur une des trois pistes.");
      let ordre;
      const autre = t === "A" ? "B" : t === "B" ? "A" : null;
      if (autre && etat.plan[autre] === m) {
        const b = clips[autre].getBoundingClientRect();
        const avant = boite.left + boite.width / 2 < b.left + b.width / 2;
        ordre = avant === (t === "A") ? "AB" : "BA";
      }
      deplacer(t, m, ordre);
    });
    clip.addEventListener("pointercancel", finir);
    clip.addEventListener("click", () => {
      if (ignorerClic) { ignorerClic = false; return; }
      choisie = t;
      dessiner();
    });
    clip.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && depart) return finir();
      if (e.key === "ArrowLeft" || e.key === "ArrowRight") { e.preventDefault(); return inverser(t, e.key === "ArrowLeft"); }
      if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
      e.preventDefault();
      plateau.classList.remove("direct");
      const pas = e.key === "ArrowDown" ? 1 : -1;
      const actifs = M.postesActifs(etat.projet);
      if (!actifs.length) return dire("Aucun poste disponible.");
      const i = actifs.indexOf(etat.plan[t]);
      const suivant = i === -1 ? (pas > 0 ? 0 : actifs.length - 1) : i + pas;
      if (!actifs[suivant]) return dire(t + " est déjà sur " + (pas > 0 ? "la dernière" : "la première") + " piste disponible.");
      deplacer(t, actifs[suivant]);
    });
  }

  /* ---------- Décision ---------- */

  function dessinerDecision(a) {
    const { projet: p, plan } = etat;
    const v = R.resultat(p, plan, a), d = R.decision(p, plan, a);
    $("verdict").dataset.ton = v.ton;
    $("verdict-titre").textContent = typo(v.texte);
    $("decision-titre").textContent = d.titre;
    $("decision-raison").textContent = typo(d.raison);

    prochaine = R.prochaine(etat, a);
    $("prochaine-texte").textContent = typo(prochaine.texte);
    $("prochaine-action").textContent = prochaine.libelle;

    $("curseur-t").value = a.h.T;
    $("curseur-t").setAttribute("aria-valuetext", R.s(a.h.T) + ". " + v.texte);
    $("valeur-t").textContent = R.s(a.h.T);
    const chronos = a.resistance.type === "mesure";
    $("curseur-marge").value = p.marge;
    $("curseur-marge").disabled = chronos;
    $("curseur-marge").setAttribute("aria-valuetext", R.nb(p.marge) + " %. " + d.titre + " " + d.raison);
    $("valeur-marge").textContent = chronos ? "chronos" : "± " + R.nb(p.marge) + " %";
    $("curseur-marge").title = chronos ? "Toutes les durées utiles ont plusieurs essais : leur écart remplace la marge." : "";
    dessinerBalance(a);
  }

  function dessinerBalance(a) {
    const zone = $("balance"), g = a.gains;
    if (g.typique === null) { zone.replaceChildren(); zone.setAttribute("aria-label", "Gain inconnu"); return; }
    const demi = Math.max(a.finReference, Math.abs(g.pire), Math.abs(g.mieux), 1) * 1.05;
    const x = (v) => 50 + (v / demi) * 50;
    zone.replaceChildren(
      el("span", { className: "axe" }), el("span", { className: "zero" }),
      place(el("span", { className: "plage" }), { left: x(g.pire) + "%", width: x(g.mieux) - x(g.pire) + "%" }),
      place(el("span", { className: "point" }), { left: x(g.typique) + "%" }),
      place(el("span", { className: "gain-nom" }), { left: Math.min(86, Math.max(14, x(g.typique))) + "%" }),
      el("span", { className: "cote" }, "PC 1 seul gagne"), el("span", { className: "cote droite" }, "Répartir gagne"));
    zone.querySelector(".gain-nom").textContent = R.signe(g.typique);
    zone.setAttribute("aria-label", "Gain attendu " + R.signe(g.typique) + ", au pire " + R.signe(g.pire) + ", au mieux " + R.signe(g.mieux));
  }

  /* ---------- Frise ---------- */

  const pct = (t) => (t / domaine) * 100 + "%";
  const trouverPas = (max, nbPas) => {
    const brut = max / nbPas;
    const p = 10 ** Math.floor(Math.log10(brut));
    return [1, 2, 5, 10].map((k) => k * p).find((x) => x >= brut);
  };

  function dessinerFrise(a) {
    const { projet: p, plan } = etat;
    const sim = a.sim;
    /* Échelle fixée sur T = 120 : quand T bouge, les barres bougent et pas la règle. */
    const extreme = M.simuler({ ...a.h, T: Math.max(M.T_MAX, a.h.T) }, plan).fin ?? 0;
    const partiel = Math.max(0, ...Object.values(sim.taches).map((x) => x.fin));
    domaine = Math.max(extreme, a.finReference ?? 0, partiel, a.fins.tard ?? 0) * 1.08 || 1;

    const avecBac = sim.nonDatees.length > 0;
    const origine = GEO.regle + (avecBac ? GEO.bac + GEO.ecart : 0);
    const haut = Object.fromEntries(M.MACHINES.map((m, i) => [m, origine + i * (GEO.piste + GEO.ecart)]));
    const bas = origine + 3 * GEO.piste + 2 * GEO.ecart;
    plateau.style.height = $("etiquettes").style.height = bas + GEO.pied + "px";

    for (const m of M.MACHINES) {
      place(pistes[m], { top: haut[m] + "px", height: GEO.piste + "px" }).classList.toggle("inactive", !p.actives[m]);
      etiquettes[m].style.top = haut[m] + 14 + "px";
      bascules[m].checked = p.actives[m];
    }
    place(bac, { top: GEO.regle + "px", height: GEO.bac + "px", display: avecBac ? "" : "none" });

    const d = [];
    const ajoute = (classe, styles, ...contenu) => {
      const n = place(el("div", { className: classe }, ...contenu), { position: "absolute", ...styles });
      d.push(n);
      return n;
    };
    const largeur = plateau.clientWidth || 800;
    const px = (t) => (t / domaine) * largeur;
    const pas = trouverPas(domaine, Math.max(3, largeur / 90));
    for (let i = 0; i * pas <= domaine; i++) {
      const t = M.net(i * pas);
      ajoute("graduation", { left: pct(t), top: "22px", height: bas - 22 + "px" }, px(t) + 26 < largeur ? el("span", {}, R.nb(t)) : null);
    }
    if (a.fins.tot !== a.fins.tard)
      ajoute("doute", { left: pct(a.fins.tot), width: pct(a.fins.tard - a.fins.tot), top: "22px", height: bas + 4 - 22 + "px" });

    for (const x of sim.transferts) {
      const y = haut[x.de] + GEO.transfert[x.tache];
      ajoute("transfert " + x.tache, { left: pct(x.debut), width: pct(x.duree), top: y + "px" });
      /* Nom complet, sinon court, sinon rien : jamais un nom coupé. */
      for (const nom of [x.tache + " vers " + R.poste(x.vers) + ", " + R.s(x.duree), R.s(x.duree)]) {
        const besoin = nom.length * 6.5 + 16;
        const aDroite = px(x.fin) + besoin < largeur;
        if (!aDroite && px(x.debut) < besoin) continue;
        ajoute("transfert-nom", { top: y - 1 + "px", ...(aDroite ? { left: "calc(" + pct(x.fin) + " + 4px)" } : { right: "calc(100% - " + pct(x.debut) + ")" }) }, nom);
        break;
      }
      const cible = haut[x.vers] + GEO.clip;
      const versLeBas = haut[x.vers] > haut[x.de];
      const y1 = versLeBas ? y + 12 : cible + 42;
      const y2 = versLeBas ? cible : y;
      ajoute("liaison " + x.tache, { left: pct(x.fin), top: y1 + "px", height: Math.max(0, y2 - y1) + "px" });
    }
    for (const x of sim.attentes) {
      const nom = x.tache + " attend " + R.s(M.net(x.fin - x.debut));
      ajoute("attente", { left: pct(x.debut), width: pct(x.fin - x.debut), top: haut[x.machine] + GEO.clip + "px" },
        px(x.fin - x.debut) > nom.length * 7 + 30 ? el("span", {}, nom) : null);
    }

    if (a.finReference !== null) {
      ajoute("repere reference", { left: pct(a.finReference), top: "22px", height: bas + 4 - 22 + "px" });
      const aGauche = a.gain < 0 || px(a.finReference) + 130 > largeur;
      ajoute("repere-nom reference", { top: bas + 6 + "px", ...(aGauche ? { right: "calc(100% - " + pct(a.finReference) + ")" } : { left: pct(a.finReference) }) }, "PC 1 seul : " + R.s(a.finReference));
      if (a.gain && !(a.gain > 0 && aGauche))
        ajoute("marge " + (a.gain > 0 ? "gain" : "perte"), { left: pct(Math.min(a.fin, a.finReference)), width: pct(Math.abs(a.gain)), top: bas + 6 + "px" });
    }
    if (a.fin !== null) {
      ajoute("repere", { left: pct(a.fin), top: "18px", height: bas + 4 - 18 + "px" });
      ajoute("repere-nom fin", { top: "0px", ...(px(a.fin) + 90 > largeur ? { right: "calc(100% - " + pct(a.fin) + " - 2px)" } : { left: pct(a.fin) }) }, "Fin : " + R.s(a.fin));
    }
    decor.replaceChildren(...d);

    for (const t of M.TACHES) {
      const x = sim.taches[t], clip = clips[t], texte = clip.lastElementChild, nom = p.noms[t];
      clip.setAttribute("aria-pressed", String(choisie === t));
      if (x) {
        place(clip, { left: pct(x.debut), width: pct(x.duree), top: haut[x.machine] + GEO.clip + "px" });
        const long = nom + ", " + R.s(x.duree);
        texte.textContent = px(x.duree) > long.length * 7.2 + 44 ? long : px(x.duree) > 74 ? R.s(x.duree) : "";
      } else {
        place(clip, { left: sim.nonDatees.indexOf(t) * 24 + "%", width: "22%", top: GEO.regle + 7 + "px" });
        texte.textContent = plan[t] ? "en attente, " + R.poste(plan[t]) : largeur > 560 ? nom : "";
      }
      const ou = x ? R.sur(x.machine) + ", de " + R.nb(x.debut) + " à " + R.s(x.fin) : "à placer";
      clip.setAttribute("aria-label", t + ", " + nom + ", " + ou + ". Expliquer.");
      clip.title = t + ". " + nom + " : " + ou;
    }
  }

  /* ---------- Explication, durées, points de bascule ---------- */

  function dessinerExplication(a) {
    const t = choisie, x = a.sim.taches[t];
    $("titre-explication").textContent = x ? "Pourquoi " + t + " démarre à " + R.s(x.debut) : t + " n’est pas datée";
    const chaine = a.fin === null ? null : el("p", {}, "La fin se lit ainsi : " + R.direChaine(a.sim) + ".");
    $("explication").replaceChildren(
      el("ul", {}, ...R.expliquer(etat.projet, etat.plan, a, t).map((q) => el("li", {}, q))),
      ...[chaine, a.gain === null ? null : el("p", {}, R.decomposer(a))].filter(Boolean),
      el("p", { className: "note" }, "Cliquer sur une autre tâche de la frise pour son explication."));
  }

  function dessinerHypotheses(a) {
    const { projet: p, plan } = etat;
    $("jeu").value = P.jeuDe(p) ?? "libre";
    const ecrire = (cle, valeurs, utilisee) => {
      const c = champs[cle], q = D.plage(valeurs, p.marge);
      if (document.activeElement !== c) c.value = R.nb(q.valeur);
      c.classList.toggle("utilisee", utilisee);
      plages[cle].textContent = q.min === q.max ? "" : R.nb(q.min) + " à " + R.nb(q.max);
      plages[cle].title = valeurs.length > 1 ? "Essais : " + P.ecrireEssais(valeurs) : "";
    };
    for (const t of M.TACHES) {
      if (document.activeElement !== noms[t]) noms[t].value = p.noms[t];
      for (const m of M.MACHINES) ecrire(t + "|" + m, p.mesures[t][m], plan[t] === m);
      for (const o of choixPoste[t].options) o.disabled = o.value === "" || !p.actives[o.value];
      choixPoste[t].value = plan[t] ?? "";
    }
    ecrire("T", p.T, a.sim.transferts.length > 0);
  }

  function dessinerBascules(a) {
    const zone = $("bascules");
    if (!a.bascules.length) {
      return zone.replaceChildren(el("p", {}, a.gain === 0 && a.conclusion !== "reference"
        ? "Ce plan est exactement à égalité avec PC 1 seul : la moindre erreur suffit."
        : "Répartir au moins une tâche pour voir quelles durées comptent."));
    }
    const position = (e) => 50 + Math.max(-100, Math.min(100, e)) / 2;
    const relatif = (b, v) => (b.valeur === 0 ? 0 : (v / b.valeur - 1) * 100);
    const lignes = [];
    const utiles = a.bascules.filter((b) => b.seuil !== null), sans = a.bascules.filter((b) => b.seuil === null);
    for (const b of utiles) {
      const e = relatif(b, b.seuil), loin = Math.abs(e) > 100;
      const x = position(e);
      lignes.push(
        el("div", { className: "quoi" }, el("button", { type: "button", className: "petit", title: "Modifier cette durée", onclick: () => champs[b.cle].focus() }, b.tache ? b.tache + " " + R.sur(b.machine) : "Transfert T"),
          el("small", {}, R.s(b.valeur) + (b.essais.length > 1 ? ", " + b.essais.length + " essais" : ", non vérifiée"))),
        el("div", { className: "glissiere" }, el("span", { className: "rail" }),
          place(el("span", { className: "libre" }), { left: Math.min(50, x) + "%", width: Math.abs(x - 50) + "%" }),
          place(el("span", { className: "plage" }), { left: position(relatif(b, b.min)) + "%", width: position(relatif(b, b.max)) - position(relatif(b, b.min)) + "%" }),
          place(el("span", { className: "ici" }), { left: "50%" }),
          loin ? el("span", { className: "loin" }, "au-delà →") : place(el("span", { className: "seuil" + (a.gain > 0 ? "" : " gain") }), { left: "clamp(9px, " + x + "%, 100% - 9px)" })),
        el("div", { className: "dit" }, R.direBascule(b, a.gain) + (b.atteint && b.min !== b.max ? " : possible" : "")));
    }
    const echelle = el("div", { className: "echelle" }, ...[-100, -50, 0, 50, 100].map((v) =>
      place(el("span", {}, v === 0 ? "valeur actuelle" : (v > 0 ? "+" : "") + R.nb(v) + " %"), { left: position(v) + "%" })));
    zone.replaceChildren(
      el("p", {}, "Une seule durée varie à la fois. Le losange est la valeur où ce plan " + (a.gain > 0 ? "cesse de gagner" : "rejoindrait PC 1 seul") + ". La ligne du haut supporte le moins d’erreur."),
      el("div", { className: "bascules" }, ...lignes, el("div", {}), echelle, el("div", {})),
      ...(sans.length ? [el("p", { className: "note" }, "Sans effet sur la décision à elle seule : " + R.liste(sans.map((b) => (b.tache ? R.nommerEntree(b) : "transfert T"))) + ".")] : []));
  }

  /* ---------- Recherche ---------- */

  function dessinerRecherche() {
    $("section-recherche").hidden = !etat.faits.cherche;
    if (!etat.faits.cherche) return;
    const zone = $("recherche"), p = etat.projet, r = D.chercher(p);
    const contenu = R.justifier(p, r).map((x) => el("p", {}, x));
    if (!r.nbPlans) return zone.replaceChildren(...contenu);

    const pareil = (q) => M.TACHES.every((t) => q[t] === etat.plan[t]);
    const ligne = (x, nom, solidite) => el("li", {}, el("span", { className: "nom" }, nom),
      el("span", { className: "pourquoi" }, R.direChaine(M.simuler(P.hypotheses(p), x.plan))),
      el("span", { className: "solidite" }, solidite),
      pareil(x.plan) ? el("span", { className: "etat" }, "Sur la frise")
        : el("button", { type: "button", className: "petit", onclick: () => placerDepuisListe(x.plan) }, "Placer"));

    contenu.push(el("ul", { className: "plans" }, ...r.meilleurs.map((x) => ligne(x, R.nommerPlan(x.plan, x.ordres), R.direSolidite(x)))));
    if (r.prudent) contenu.push(
      el("p", {}, "Plus lent de " + R.s(M.net(r.prudent.fin - r.fin)) + ", mais plus sûr si les durées sont fausses :"),
      el("ul", { className: "plans" }, ligne(r.prudent, R.nommerPlan(r.prudent.plan), "au pire " + R.gagnees(r.prudent.gains.pire))));

    const avant = etat.avant;
    if (avant && M.TACHES.every((t) => p.actives[avant[t]]) && !pareil(avant)) {
      const f = M.simuler(P.hypotheses(p), avant).fin;
      const solidite = R.direSolidite({ plan: avant, gains: D.gains(p, avant), resistance: D.resistance(p, avant) });
      contenu.push(el("p", {}, "Votre plan avant la recherche (" + R.nommerPlan(avant) + ") finit à " + R.s(f) + (f > r.fin ? ", " + R.s(M.net(f - r.fin)) + " plus tard" : ", au même moment") + ", et " + solidite + ". ",
        el("button", { type: "button", className: "petit", onclick: () => placerDepuisListe(avant) }, "Y revenir")));
    }
    const ouvert = zone.querySelector("details")?.open ?? false;
    contenu.push(el("details", { open: ouvert }, el("summary", {}, "Voir les " + r.nbPlans + " plans calculés"),
      el("p", { className: "note" }, R.limiteAlgorithme()),
      el("div", { className: "classement", tabIndex: 0 }, el("table", {},
        el("thead", {}, el("tr", {}, ...["Plan", "Échanges", "Fin"].map((x) => el("th", { scope: "col" }, x)))),
        el("tbody", {}, ...r.classement.map((x) => el("tr", {}, el("td", {}, R.nommerPlan(x.plan)), el("td", {}, String(x.nbTransferts)), el("td", {}, R.s(x.fin)))))))));
    zone.replaceChildren(...contenu);
  }

  /* ---------- Courbe : 121 valeurs de T, toutes recalculées par le moteur ---------- */

  const svg = $("courbe-svg");
  const MARGE = { g: 44, d: 14, h: 14, b: 34 }, POINTS = 120;
  let courbe = null, cacheMeilleur = { cle: "", valeurs: [] };

  function trace(balise, attrs, texte) {
    const n = document.createElementNS(svg.namespaceURI, balise);
    for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
    if (texte !== undefined) n.textContent = texte;
    return n;
  }

  function dessinerCourbe(a) {
    if (!etat.faits.cherche) return;
    const tMax = a.h.T <= M.T_MAX ? M.T_MAX : Math.ceil((a.h.T * 1.25) / 120) * 120;
    const T = Array.from({ length: POINTS + 1 }, (_, i) => M.net((i * tMax) / POINTS));
    const cle = JSON.stringify([a.h.durees, a.h.actives, tMax]);
    if (cacheMeilleur.cle !== cle) cacheMeilleur = { cle, valeurs: M.postesActifs(a.h).length ? T.map((t) => M.chercher({ ...a.h, T: t }).fin) : null };
    const series = [
      ["meilleur", "Meilleur plan à chaque T", cacheMeilleur.valeurs],
      ["reference", "PC 1 seul", a.finReference === null ? null : T.map(() => a.finReference)],
      ["plan", "Ce plan", a.fin === null ? null : T.map((t) => M.simuler({ ...a.h, T: t }, etat.plan).fin)],
    ].filter((x) => x[2]);
    $("legende-courbe").replaceChildren(...series.map(([c, nom]) => el("li", {}, el("span", { className: "trait " + c }), nom)));

    const L = svg.clientWidth || 800, H = 250;
    svg.setAttribute("viewBox", "0 0 " + L + " " + H);
    const max = Math.max(1, ...series.flatMap((x) => x[2])) * 1.06;
    const x = (t) => MARGE.g + (t / tMax) * (L - MARGE.g - MARGE.d);
    const y = (v) => H - MARGE.b - (v / max) * (H - MARGE.h - MARGE.b);
    const n = [];
    const pas = trouverPas(max, 5);
    for (let i = 0; i * pas <= max; i++) {
      const v = M.net(i * pas);
      n.push(trace("line", { class: "grille", x1: MARGE.g, x2: L - MARGE.d, y1: y(v), y2: y(v) }), trace("text", { x: MARGE.g - 8, y: y(v) + 4, "text-anchor": "end" }, R.nb(v)));
    }
    const nbT = L < 520 ? 3 : 6;
    for (let i = 0; i <= nbT; i++) {
      const t = M.net((i * tMax) / nbT);
      n.push(trace("text", { x: x(t), y: H - 14, "text-anchor": i === nbT ? "end" : "middle" }, (i === nbT ? "T = " : "") + R.nb(t)));
    }
    n.push(trace("line", { class: "l-t", x1: x(a.h.T), x2: x(a.h.T), y1: MARGE.h, y2: H - MARGE.b }));
    for (const [c, , v] of series) n.push(trace("path", { class: "l-" + c, d: v.map((f, i) => (i ? "L" : "M") + x(T[i]).toFixed(1) + " " + y(f).toFixed(1)).join("") }));
    if (a.fin !== null) n.push(trace("circle", { class: "p-t", r: 6, cx: x(a.h.T), cy: y(a.fin) }));
    const survol = trace("line", { class: "l-survol", y1: MARGE.h, y2: H - MARGE.b, visibility: "hidden" });
    n.push(survol);
    svg.replaceChildren(...n);
    courbe = { series, x, L, T, survol };

    $("table-courbe").replaceChildren(
      el("thead", {}, el("tr", {}, el("th", { scope: "col" }, "T"), ...series.map((q) => el("th", { scope: "col" }, q[1])))),
      el("tbody", {}, ...T.map((t, i) => (i % 10 ? null : el("tr", {}, el("td", {}, R.s(t)), ...series.map((q) => el("td", {}, R.s(q[2][i])))))).filter(Boolean)));
  }

  const rangSous = (e) => {
    const g = svg.getBoundingClientRect();
    return Math.max(0, Math.min(POINTS, Math.round(((e.clientX - g.left - MARGE.g) / (g.width - MARGE.g - MARGE.d)) * POINTS)));
  };
  svg.addEventListener("pointermove", (e) => {
    const i = rangSous(e), bulle = $("bulle"), px = courbe.x(courbe.T[i]);
    for (const q of ["x1", "x2"]) courbe.survol.setAttribute(q, px);
    courbe.survol.setAttribute("visibility", "visible");
    bulle.replaceChildren(el("div", {}, "T = " + R.s(courbe.T[i])), ...courbe.series.map((q) => el("div", {}, el("b", {}, R.s(q[2][i])), " " + q[1])));
    bulle.hidden = false;
    place(bulle, px > courbe.L / 2 ? { left: "auto", right: courbe.L - px + 10 + "px" } : { right: "auto", left: px + 10 + "px" });
  });
  svg.addEventListener("pointerleave", () => { $("bulle").hidden = true; courbe.survol.setAttribute("visibility", "hidden"); });
  svg.addEventListener("click", (e) => reglerT(courbe.T[rangSous(e)]));

  /* ---------- Expériences figées ---------- */

  function dessinerFigees(a) {
    const bouton = (i, nom, action, props = {}) => el("button", { type: "button", className: "petit", ...props, onclick: () => {
      action();
      $("figees").children[i].querySelector("button:not(:disabled)")?.focus();
    } }, nom);
    $("figees").replaceChildren(...etat.figees.map((f, i) => {
      const titre = el("h3", {}, "Expérience " + (i + 1));
      const garder = bouton(i, f ? "Remplacer par la frise" : "Figer la frise ici", () => figer(i), { disabled: a.fin === null });
      if (!f) return el("div", { className: "figee vide" }, titre,
        el("p", {}, a.fin === null ? "Vide. Compléter le plan avant de le figer." : "Vide. Figer garde le plan et toutes ses durées."), el("div", { className: "commandes" }, garder));
      const b = D.analyser(f.projet, f.plan);
      return el("div", { className: "figee" }, titre,
        el("p", {}, R.nommerPlan(f.plan) + ". T = " + R.s(b.h.T) + "."),
        el("p", {}, el("strong", {}, "Fin à " + R.s(b.fin)), ", gain " + R.signe(b.gain) + (b.gains.pire === b.gains.mieux ? "" : ", au pire " + R.signe(b.gains.pire)) + "."),
        el("div", { className: "commandes" }, garder,
          bouton(i, "Reprendre sur la frise", () => {
            geste("reprise de l’expérience " + (i + 1), () => Object.assign(etat, P.copie(f)));
            dire("Expérience " + (i + 1) + " reprise sur la frise." + finEnMots());
          }),
          bouton(i, "Vider", () => geste("expérience " + (i + 1), () => { etat.figees[i] = null; }))));
    }));

    const [e1, e2] = etat.figees;
    if (!e1 || !e2) return $("comparaison").replaceChildren(el("p", { className: "note" }, "La comparaison apparaît quand les deux expériences sont figées."));
    const c = R.comparer(e1, e2);
    const ligne = (nom, u, v) => el("tr", {}, el("td", {}, nom), el("td", {}, u), el("td", {}, v));
    $("comparaison").replaceChildren(el("p", {}, el("strong", {}, c.lecture)),
      el("div", { className: "defile" }, el("table", {},
        el("thead", {}, el("tr", {}, ...["Ce qui diffère et ce qui en résulte", "Expérience 1", "Expérience 2"].map((x) => el("th", { scope: "col" }, x)))),
        el("tbody", {}, ...c.changements.map((x) => ligne(x.nom, x.a, x.b)),
          ligne("Fin du plan", R.s(c.a1.fin), R.s(c.a2.fin)),
          ligne("Fin de PC 1 seul", R.s(c.a1.finReference), R.s(c.a2.finReference)),
          ligne("Gain", R.signe(c.a1.gain), R.signe(c.a2.gain)),
          ligne("Gain au pire", R.signe(c.a1.gains.pire), R.signe(c.a2.gains.pire)),
          ligne("Retard dû aux échanges", R.s(c.a1.coutEchanges), R.s(c.a2.coutEchanges))))));
  }

  /* ---------- Export et réouverture ---------- */

  let url = null;
  function telecharger() {
    if (url) URL.revokeObjectURL(url);
    url = URL.createObjectURL(new Blob([R.markdown(etat)], { type: "text/markdown;charset=utf-8" }));
    const j = new Date();
    const nom = "fabrik-" + [j.getFullYear(), j.getMonth() + 1, j.getDate()].map((x) => String(x).padStart(2, "0")).join("-") + ".md";
    el("a", { href: url, download: nom }).click();
    $("annonce-export").textContent = "Note " + nom + " proposée au téléchargement.";
    dire("Note " + nom + " proposée au téléchargement.");
  }
  $("telecharger").addEventListener("click", telecharger);
  $("copier").addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(R.markdown(etat));
      $("annonce-export").textContent = "Note copiée.";
    } catch {
      $("apercu").open = true;
      $("markdown").value = R.markdown(etat);
      $("markdown").select();
      $("annonce-export").textContent = "Copie refusée par le navigateur. Le texte est sélectionné : Ctrl+C pour le copier.";
    }
  });
  $("ouvrir").addEventListener("click", () => $("fichier").click());
  $("fichier").addEventListener("change", async () => {
    const f = $("fichier").files[0];
    if (!f) return;
    const lu = f.size > 1e6 ? { ok: false, message: "Ce fichier est trop gros pour une note de cet outil." } : P.relire(await f.text());
    $("fichier").value = "";
    if (!lu.ok) { $("annonce-export").textContent = lu.message + " Rien n’a changé."; return; }
    geste("ouverture de la note", () => { etat = lu.etat; });
    $("annonce-export").textContent = "Note " + f.name + " rouverte. « Annuler » rétablit le travail précédent.";
  });
  $("apercu").addEventListener("toggle", () => { if ($("apercu").open) $("markdown").value = R.markdown(etat); });

  /* ---------- Dessin ---------- */

  function redessiner() {
    const a = D.analyser(etat.projet, etat.plan);
    dessinerDecision(a);
    dessinerFrise(a);
    dessinerExplication(a);
    dessinerHypotheses(a);
    dessinerBascules(a);
    dessinerRecherche();
    dessinerCourbe(a);
    dessinerFigees(a);
    $("cmd-annuler").disabled = pile.length === 0;
    $("cmd-annuler").title = pile.length ? "Annuler : " + pile.at(-1).nom + " (Ctrl+Z)" : "Rien à annuler";
    if ($("apercu").open) $("markdown").value = R.markdown(etat);
  }

  /* Efface le message précédent : il cite une fin qui n'est peut-être plus vraie. */
  function dessiner() {
    $("annonce").textContent = "";
    redessiner();
  }

  window.addEventListener("resize", redessiner);
  reprendre();
  redessiner();
})();
