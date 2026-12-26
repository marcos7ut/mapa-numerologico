// Service worker do Mapa Numerológico Cabalístico.
//
// O que ele faz, em resumo:
//   - Guarda uma cópia do app no aparelho, para abrir mesmo sem internet.
//   - Com internet, a página é sempre buscada nova no servidor
//     (nunca fica presa numa versão antiga).
//   - Quando sai uma versão nova, ele NÃO troca sozinho: fica esperando
//     a página mostrar "Nova versão disponível" e a pessoa tocar em
//     "Atualizar". Só então a página manda a mensagem SKIP_WAITING.
//
// IMPORTANTE ao publicar uma versão nova do app:
//   1. Troque o número da VERSAO abaixo (tem que casar com a versão do app).
//      É a mudança neste arquivo que faz o navegador perceber a atualização
//      e mostrar o aviso. Sem trocar, não há aviso (a página nova até é
//      buscada com internet, mas o cache antigo não é limpo).
//   2. Suba este sw.js junto com o index.html novo, na mesma pasta.

const VERSAO = '2026.12.26-5';

// Nome do cache desta versão. Cada versão tem o seu; os antigos são
// apagados na ativação (ver o evento "activate" mais abaixo).
const NOME_DO_CACHE = 'mapa-numerologico-' + VERSAO;

// Pasta onde o app está publicado (ex.: https://usuario.github.io/mapa-numerologico/).
// Usar o escopo do service worker faz tudo funcionar em qualquer pasta,
// sem precisar escrever o endereço na mão.
const PASTA_DO_APP = self.registration.scope;
const URL_DA_PAGINA = new URL('index.html', PASTA_DO_APP).href;

// Arquivos guardados logo na instalação, para o app abrir offline
// já na primeira vez que a pessoa ficar sem internet.
const ARQUIVOS_INICIAIS = [
  URL_DA_PAGINA,
  new URL('manifest.json', PASTA_DO_APP).href,
  new URL('icone.png', PASTA_DO_APP).href,
];

// ---------------------------------------------------------------------------
// Instalação: guarda os arquivos iniciais no cache.
// Repare que NÃO chamamos self.skipWaiting() aqui de propósito: a versão
// nova fica "esperando" até a pessoa aceitar atualizar na página.
// ---------------------------------------------------------------------------
self.addEventListener('install', (evento) => {
  evento.waitUntil(
    (async () => {
      const cache = await caches.open(NOME_DO_CACHE);
      // Busca cada arquivo direto do servidor (cache: 'no-cache' obriga
      // conferir se há versão mais nova, em vez de usar a cópia velha
      // que o navegador possa ter guardada).
      // Se um arquivo falhar (ex.: ícone), os outros ainda são guardados
      // e a instalação não é cancelada por causa disso.
      await Promise.all(
        ARQUIVOS_INICIAIS.map(async (url) => {
          try {
            const resposta = await fetch(url, { cache: 'no-cache' });
            if (resposta.ok) {
              await cache.put(url, resposta);
            }
          } catch (erro) {
            // Sem internet na instalação: segue sem esse arquivo.
            // Ele entra no cache depois, no primeiro uso com internet.
          }
        })
      );
    })()
  );
});

// ---------------------------------------------------------------------------
// Ativação: apaga os caches das versões antigas deste app e passa a
// controlar as páginas abertas. Isso só acontece depois que a pessoa
// aceita atualizar (ou na primeira instalação, quando não há versão velha).
// ---------------------------------------------------------------------------
self.addEventListener('activate', (evento) => {
  evento.waitUntil(
    (async () => {
      const nomes = await caches.keys();
      await Promise.all(
        nomes
          .filter(
            (nome) =>
              nome.startsWith('mapa-numerologico-') && nome !== NOME_DO_CACHE
          )
          .map((nome) => caches.delete(nome))
      );
      await self.clients.claim();
    })()
  );
});

// ---------------------------------------------------------------------------
// Mensagens da página.
// A página só manda SKIP_WAITING quando a pessoa toca em "Atualizar".
// Aí esta versão assume, o evento "activate" limpa o cache antigo e a
// página recarrega já na versão nova.
// ---------------------------------------------------------------------------
self.addEventListener('message', (evento) => {
  if (evento.data && evento.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

// ---------------------------------------------------------------------------
// Pedidos de rede (fetch).
//
// Regras:
//   - Só mexemos em pedidos GET da mesma origem (mesmo site do app).
//     Qualquer outra coisa (outros sites, fontes externas, POST etc.)
//     passa direto, sem cache nosso.
//   - Página (index.html): primeiro tenta a rede; só usa o cache se
//     estiver sem internet. Assim, online é sempre a versão mais nova.
//   - manifest.json e icone.png: responde na hora com o que está no
//     cache e, por trás, busca a versão nova para a próxima vez
//     (rápido e sempre se atualizando).
// ---------------------------------------------------------------------------
self.addEventListener('fetch', (evento) => {
  const pedido = evento.request;

  if (pedido.method !== 'GET') return;

  const url = new URL(pedido.url);
  if (url.origin !== self.location.origin) return;

  const caminhoDaPasta = new URL(PASTA_DO_APP).pathname;
  const ehPaginaDoApp =
    pedido.mode === 'navigate' &&
    (url.pathname === caminhoDaPasta ||
      url.pathname === caminhoDaPasta + 'index.html');

  if (ehPaginaDoApp) {
    evento.respondWith(paginaPrimeiroRede(evento));
    return;
  }

  const ehArquivoFixo =
    url.pathname === caminhoDaPasta + 'manifest.json' ||
    url.pathname === caminhoDaPasta + 'icone.png';

  if (ehArquivoFixo) {
    evento.respondWith(cachePrimeiroAtualizando(evento));
    return;
  }

  // Qualquer outro arquivo do mesmo site: deixa o navegador buscar
  // normalmente, sem passar pelo nosso cache.
});

// Página: rede primeiro, cache só como reserva offline.
async function paginaPrimeiroRede(evento) {
  const cache = await caches.open(NOME_DO_CACHE);
  try {
    // cache: 'no-cache' = confere no servidor se a página mudou,
    // em vez de aceitar a cópia que o navegador guardou por alguns
    // minutos. Se não mudou, o servidor responde rápido (304).
    const resposta = await fetch(evento.request, { cache: 'no-cache' });
    if (resposta.ok) {
      // Guarda a cópia nova para usar offline depois. Guardamos sempre
      // no mesmo endereço (index.html), mesmo se a pessoa abriu pela
      // raiz da pasta, para achar fácil na hora de precisar.
      await cache.put(URL_DA_PAGINA, resposta.clone());
    }
    return resposta;
  } catch (erro) {
    // Sem internet (ou servidor fora do ar): usa a última cópia guardada.
    const guardada = await cache.match(URL_DA_PAGINA);
    if (guardada) return guardada;
    // Nunca abriu o app com internet neste aparelho: não há o que mostrar.
    return new Response(
      '<!doctype html><html lang="pt-BR"><meta charset="utf-8">' +
        '<title>Mapa Numerológico</title>' +
        '<p>Você está sem internet e o app ainda não foi guardado neste aparelho. ' +
        'Conecte-se uma vez para ele ficar disponível offline.</p>',
      { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8' } }
    );
  }
}

// Arquivos fixos (manifest e ícone): cache primeiro, atualizando por trás.
async function cachePrimeiroAtualizando(evento) {
  const cache = await caches.open(NOME_DO_CACHE);
  const guardada = await cache.match(evento.request.url);

  const buscaNaRede = (async () => {
    try {
      const resposta = await fetch(evento.request, { cache: 'no-cache' });
      if (resposta.ok) {
        await cache.put(evento.request.url, resposta.clone());
      }
      return resposta;
    } catch (erro) {
      return null; // sem internet: fica valendo a cópia guardada
    }
  })();

  if (guardada) {
    // Entrega a cópia guardada na hora, mas deixa a busca terminar
    // por trás para atualizar o cache para a próxima abertura.
    evento.waitUntil(buscaNaRede);
    return guardada;
  }

  // Ainda não tinha no cache: espera a rede.
  const resposta = await buscaNaRede;
  if (resposta) return resposta;
  return new Response('', { status: 504 });
}
