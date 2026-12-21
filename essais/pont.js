/**
 * Fait tourner un outil Python dans la page, sans serveur : les demandes « /api/… » de sa page partent vers un
 * travailleur qui héberge Python (Pyodide) et le vrai code de l'outil. Rien n'est envoyé ailleurs.
 */
(() => {
  const outil = document.currentScript.dataset.outil;
  const travailleur = new Worker('../python.js', { type: 'module' });
  const attente = new Map();
  let numero = 0;

  const voile = document.createElement('div');
  voile.setAttribute('role', 'status');
  voile.style.cssText = 'position:fixed;inset:0;z-index:99;display:grid;place-content:center;gap:.75rem;padding:1.5rem;text-align:center;background:Canvas;color:CanvasText;font:1.05rem/1.5 system-ui,sans-serif';
  voile.innerHTML = '<p style="margin:0"></p><progress max="3" value="0" style="width:min(16rem,70vw);margin:auto"></progress>';
  const dire = (texte, n) => { voile.firstChild.textContent = texte; if (n === undefined) voile.lastChild.remove(); else voile.lastChild.value = n; };
  dire('Python démarre dans ton navigateur. La première fois, cela prend quelques secondes.', 0);
  document.body.append(voile);

  const pret = new Promise((ok, non) => {
    travailleur.onmessage = ({ data }) => {
      if (data.etape) voile.lastChild.value = data.etape;
      else if (data.pret) ok();
      else if (data.panne) non(new Error(data.panne));
      else { attente.get(data.id)?.(data); attente.delete(data.id); }
    };
    travailleur.onerror = (e) => non(new Error(e.message || 'travailleur indisponible'));
  });
  travailleur.postMessage({ outil });

  const reseau = window.fetch.bind(window);
  window.fetch = async (adresse, options = {}) => {
    if (typeof adresse !== 'string' || !adresse.startsWith('/api/')) return reseau(adresse, options);
    await pret;
    const id = ++numero, u = new URL(adresse, location.href);
    const r = await new Promise((ok) => {
      attente.set(id, ok);
      travailleur.postMessage({ id, methode: options.method ?? 'GET', chemin: u.pathname + u.search, corps: options.body ?? null });
    });
    return new Response(r.statut === 204 ? null : r.corps, { status: r.statut, headers: r.entetes });
  };

  // Les téléchargements passaient par une adresse du serveur : on les fabrique ici.
  window.essaiTelecharger = async (chemin, nom) => {
    const r = await window.fetch(chemin);
    const lien = document.createElement('a');
    lien.href = URL.createObjectURL(await r.blob());
    lien.download = nom || /filename="([^"]+)"/.exec(r.headers.get('Content-Disposition') ?? '')?.[1] || chemin.split('/').pop();
    lien.click();
    setTimeout(() => URL.revokeObjectURL(lien.href), 1000);
  };
  document.addEventListener('click', (e) => {
    const a = e.target.closest?.('a[href^="/api/"]');
    if (!a) return;
    e.preventDefault();
    window.essaiTelecharger(a.getAttribute('href'), a.getAttribute('download'));
  }, true);

  pret.then(() => import(new URL('app.js', location.href).href)).then(() => {
    voile.remove();
    document.documentElement.dataset.pret = '';
  }, (e) => {
    console.warn(e);
    dire('Cet outil n’a pas pu démarrer dans ce navigateur. La page du projet montre ses écrans.');
  });
})();
