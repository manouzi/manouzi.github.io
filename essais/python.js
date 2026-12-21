/** Le travailleur : charge Python (Pyodide), le code de l'outil, puis répond à ses demandes comme son serveur local. */

// Le programme de Python voyage compressé ; il est décompressé ici.
const reseau = self.fetch.bind(self);
self.fetch = async (a, o) => {
  const url = String(a?.url ?? a);
  if (!url.endsWith('/pyodide.asm.wasm')) return reseau(a, o);
  const r = await reseau(`${url}.bin`);
  if (!r.ok) return r;
  return new Response(r.body.pipeThrough(new DecompressionStream('gzip')), { headers: { 'Content-Type': 'application/wasm' } });
};

const SERVIR = `
import io, os, sys, threading, importlib
from http.client import HTTPResponse
from pathlib import Path

RACINE = Path('/outil')
sys.path.insert(0, str(RACINE))
os.chdir(RACINE)

class Prise:
    """Une connexion qui n'existe que dans la mémoire de la page."""
    def __init__(self, demande=b''):
        self.demande, self.reponse = io.BytesIO(demande), bytearray()
    def makefile(self, mode, *_, **__):
        return self.demande if 'r' in mode else io.BytesIO()
    def sendall(self, octets):
        self.reponse += octets
    def settimeout(self, _): pass
    def setsockopt(self, *_): pass

class Relu:
    def __init__(self, octets): self.octets = octets
    def makefile(self, *_, **__): return io.BytesIO(self.octets)

class Local:
    """Ce que chaque serveur d'origine garde : son état, son verrou, son adresse."""
    server_port = 80
    server_address = ('127.0.0.1', 80)
    server_name = 'essai'
    def __init__(self, **etat):
        self.verrou = threading.Lock()
        self.__dict__.update(etat)

def ouvrir(outil):
    module = importlib.import_module({'cloud-city': 'cloudcity'}.get(outil, outil) + '.serveur')
    if outil == 'mirror':
        return module.Requete, Local(atelier=module.Atelier())
    if outil == 'prism':
        return module.Requete, Local(atelier=module.Atelier(RACINE, RACINE / '.prism' / 'etat.json'))
    if outil == 'blackout':
        return module.Gestionnaire, Local(exercice=module.Exercice(RACINE / 'bac_a_sable'))
    if outil == 'cloud-city':
        return module.Requete, Local(chaine=module.Chaine(RACINE / 'var'))
    return module.Gestionnaire, Local()

def servir(methode, chemin, corps):
    corps = (corps or '').encode('utf-8')
    entetes = f'{methode} {chemin} HTTP/1.0\\r\\nHost: 127.0.0.1:80\\r\\n'
    if methode == 'POST':
        entetes += f'Content-Type: application/json\\r\\nContent-Length: {len(corps)}\\r\\n'
    prise = Prise(entetes.encode('ascii') + b'\\r\\n' + corps)
    gestionnaire(prise, ('127.0.0.1', 0), local)
    r = HTTPResponse(Relu(bytes(prise.reponse)))
    r.begin()
    return r.status, dict(r.getheaders()), r.read()
`;

let servir;
self.onmessage = async ({ data }) => {
  if (data.outil) {
    try {
      const { loadPyodide } = await import(new URL('python/pyodide.mjs', self.location.href).href);
      postMessage({ etape: 1 });
      const dossier = data.outil;
      const octets = async (a) => { const r = await reseau(new URL(a, self.location.href)); if (!r.ok) throw new Error(`${a} : ${r.status}`); return r.arrayBuffer(); };
      const [py, moteur, sqlglot] = await Promise.all([
        loadPyodide({ indexURL: new URL('python/', self.location.href).href, env: { HOME: '/outil', TZ: Intl.DateTimeFormat().resolvedOptions().timeZone } }),
        octets(`${dossier}/moteur.zip`),
        dossier === 'prism' ? octets('python/sqlglot.zip') : null,
      ]);
      postMessage({ etape: 2 });
      py.unpackArchive(moteur, 'zip', { extractDir: '/outil' });
      if (sqlglot) py.unpackArchive(sqlglot, 'zip', { extractDir: '/outil' });
      py.runPython(SERVIR);
      py.globals.set('nom_outil', dossier);
      py.runPython('gestionnaire, local = ouvrir(nom_outil)');
      const fonction = py.globals.get('servir');
      servir = (...a) => { const r = fonction(...a); const v = r.toJs({ dict_converter: Object.fromEntries }); r.destroy(); return v; };
      postMessage({ etape: 3 });
      postMessage({ pret: true });
    } catch (e) {
      postMessage({ panne: String(e?.message ?? e) });
    }
    return;
  }
  try {
    const [statut, entetes, corps] = servir(data.methode, data.chemin, data.corps);
    postMessage({ id: data.id, statut, entetes, corps });
  } catch (e) {
    postMessage({ id: data.id, statut: 500, entetes: { 'Content-Type': 'application/json' }, corps: JSON.stringify({ erreur: `Erreur interne : ${e?.message ?? e}` }) });
  }
};
