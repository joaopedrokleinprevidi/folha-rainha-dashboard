/**
 * O que cada tela faz pelo negócio — não o que ela faz na interface.
 *
 * Um painel de gestão só vale o que o operador entende dele. Uma tabela de
 * "estoque parado" sem explicação é uma tabela; com a frase "esse é o seu
 * dinheiro dormindo na prateleira" ela vira uma decisão. Este arquivo é essa
 * tradução, e é o que um lojista lê antes de confiar num número.
 *
 * A regra do texto: diz o IMPACTO antes do procedimento, e nunca promete o que
 * a tela não entrega. Onde há armadilha conhecida, ela aparece — um guia que
 * esconde a limitação é pior que nenhum guia.
 */

export type BadgeTone = 'money' | 'risk' | 'time' | 'growth' | 'neutral';

export interface GuideBadge {
  label: string;
  tone: BadgeTone;
}

export interface ScreenGuide {
  /** Rota exata. A busca é do caminho mais específico para o mais genérico. */
  path: string;
  title: string;
  /** Uma frase: o que essa tela responde. */
  answers: string;
  badges: GuideBadge[];
  /** Por que isso muda o negócio, em 2-4 parágrafos curtos. */
  why: string[];
  /** Como usar, na ordem em que se usa. */
  how: string[];
  /** O que essa tela NÃO faz, ou onde ela engana se lida rápido demais. */
  watch?: string[];
}

export const SCREEN_GUIDES: ScreenGuide[] = [
  {
    path: '/dashboard',
    title: 'Visão geral',
    answers: 'Como está o mês, comparado com o anterior, sem abrir nada.',
    badges: [
      { label: 'Decisão diária', tone: 'time' },
      { label: 'Faturamento', tone: 'money' },
      { label: 'Meta', tone: 'growth' },
    ],
    why: [
      'É a tela dos 30 segundos. Se o dia só permitir olhar uma coisa, é esta: quanto entrou, quantos pedidos, qual o ticket médio e se o mês está no ritmo da meta.',
      'A barra de meta usa ritmo linear e conta o dia de hoje como decorrido. Isso significa que no dia 10 ela cobra um terço da meta — não o mês inteiro. É o que transforma "faltam R$ 8 mil" em "estou R$ 400 atrás, dá pra virar".',
    ],
    how: [
      'Escolha o período no seletor. O padrão são 30 dias.',
      'Compare com o período anterior: a variação percentual ao lado de cada número já é essa conta.',
      'Os alertas de estoque e os pedidos recentes existem para você não precisar abrir as outras telas quando está tudo bem.',
    ],
    watch: [
      'Faturamento aqui é o total dos pedidos pagos e não cancelados, pela data do PEDIDO — não pela data do pagamento. Um pedido feito dia 30 e pago dia 2 conta no dia 30.',
      'Faturamento não é lucro. Para lucro, vá em Precificação; para o resultado do mês inteiro, em Resultado do mês.',
    ],
  },
  {
    path: '/finance',
    title: 'Resultado do mês',
    answers: 'O mês deu dinheiro, e quanto do seu ainda está dentro da loja.',
    badges: [
      { label: 'Lucro real', tone: 'money' },
      { label: 'Sócio/dono', tone: 'growth' },
      { label: 'Evita autoengano', tone: 'risk' },
    ],
    why: [
      'Vender bem e ganhar dinheiro são coisas diferentes. Esta tela pega o lucro das vendas — que já desconta custo, taxa e comissão — e tira dele o que custou manter a loja de pé: plano, ferramentas, insumos, anúncio, seu salário.',
      'O segundo bloco existe porque quem está começando reinveste tudo. Ele responde "quanto eu já pus, quanto eu já tirei, e quanto ainda está em mercadoria". São três números independentes de propósito: cada um confere contra algo real, e nenhum promete somar com os outros.',
      'Um mês vermelho aqui não é fracasso automático. Se o dinheiro virou estoque, a tela diz isso na frente do número — é a diferença entre "perdi R$ 1.500" e "R$ 2.000 viraram camiseta na prateleira".',
    ],
    how: [
      'Cadastre seu salário em Configurações. Sem ele, o resultado trata seu trabalho como de graça e toda margem vira ficção.',
      'Lance os gastos conforme acontecem. Recorrente você cadastra uma vez; parcelado vira uma linha por mês.',
      'Use "Meu dinheiro" para aporte e retirada — nunca lance dinheiro seu como venda, isso contamina faturamento e meta.',
      'Navegue entre meses pelas setas ao lado do título.',
    ],
    watch: [
      'Compra de mercadoria NÃO reduz o resultado do mês: ela vira custo quando a peça vende. Aparece em "dinheiro que saiu", e é por isso que os dois números diferem.',
      'Não lance taxa de maquininha nem comissão de parceiro aqui: as duas já são descontadas em cada venda. Lançar de novo conta o mesmo dinheiro duas vezes.',
      'Se houver peça vendida sem custo cadastrado, o lucro aparece ALTO. A tela avisa — leve o aviso a sério antes de tomar decisão com esse número.',
    ],
  },
  {
    path: '/pricing/cost-rules',
    title: 'Regras de custo',
    answers: 'Custos que valem para muitos produtos, declarados uma vez só.',
    badges: [
      { label: 'Escala', tone: 'time' },
      { label: 'Margem correta', tone: 'money' },
    ],
    why: [
      'O custo da variação é um número só. Ele não consegue dizer "camiseta = tecido + estampa + embalagem", e não conhece categoria — então quando a embalagem encarece, são centenas de linhas para reabrir na mão.',
      'Uma regra diz o custo no nível em que ele é verdade: embalagem por categoria, royalty por produto, frete do fornecedor pela loja inteira. Cada venda passa a carregar isso automaticamente.',
    ],
    how: [
      'Dê um NOME ao custo. O nome é o que decide o comportamento.',
      'Escolha onde se aplica: loja inteira, uma categoria, um produto ou uma variação.',
      'Escolha se é valor fixo por unidade ou percentual do preço.',
    ],
    watch: [
      'Custos com nomes DIFERENTES somam. Duas regras com o MESMO nome são o mesmo custo dito em níveis diferentes, e a mais específica substitui a mais ampla.',
      'As regras entram como linha própria no lucro, nunca embutidas no custo da peça — é o que deixa você olhar e dizer quanto a estampa custou no mês.',
    ],
  },
  {
    path: '/pricing/costs',
    title: 'Custos dos produtos',
    answers: 'Quanto te custa cada peça que você vende.',
    badges: [
      { label: 'Destrava tudo', tone: 'money' },
      { label: 'Base do lucro', tone: 'risk' },
    ],
    why: [
      'Sem custo cadastrado não existe lucro — existe faturamento. O motor trata custo em branco como ZERO, então toda peça vendida sem custo aparece como lucro inteiro, e o painel te parabeniza por dinheiro que você não ganhou.',
      'Errar para cima é o pior lado: você reinveste, precifica e retira dinheiro em cima de um número inflado. É por isso que esta é a tela que mais muda o valor do painel.',
    ],
    how: [
      'A tela abre já filtrada no que está faltando — essa é a fila de trabalho, ordenada pelo que mais vende.',
      'A lista é por PRODUTO. Digite no campo "Custo p/ todas" e o valor entra em todas as variações dele; abra o accordion depois só para acertar a peça que fugiu da regra.',
      'Custos em lote preenche a página inteira de uma vez: por valor fixo, por margem alvo, ou criando um componente de custo com nome.',
      'Ficha de preço, em cada variação, responde a pergunta inversa: quanto cobrar para chegar na margem que você quer, em cada forma de pagamento.',
    ],
    watch: [
      'O custo é SEU e nunca é enviado para a loja. Pode preencher sem medo: nada aqui altera preço, estoque ou qualquer coisa na vitrine.',
      'Custo da peça e componente de custo são coisas diferentes. O custo da peça é o total que você pagou pela peça pronta; o componente é uma parcela com nome, cobrada por fora. Se a impressão já está dentro do custo da peça, criar uma regra de impressão conta o mesmo dinheiro duas vezes.',
      'A margem do produto fechado só aparece quando TODAS as variações dele têm custo. Uma média sobre parte das peças seria um número exato e mentiroso.',
    ],
  },
  {
    path: '/pricing/fees',
    title: 'Taxas de pagamento',
    answers: 'Quanto o adquirente fica de cada venda.',
    badges: [
      { label: 'Custo invisível', tone: 'risk' },
      { label: 'Margem real', tone: 'money' },
    ],
    why: [
      'Nenhuma plataforma de loja informa a taxa que a maquininha ou o gateway cobrou. Ela existe, sai do seu dinheiro, e sem cadastrá-la aqui o lucro de todo pedido fica superestimado.',
      'A regra mais específica vence: você pode ter uma taxa geral do Pix e outra só para cartão Visa em 3x.',
    ],
    how: [
      'Cadastre uma regra por combinação que você realmente usa.',
      'Comece pelas médias do mercado e ajuste quando o extrato chegar.',
    ],
    watch: [
      'O desconto que você dá ("5% no Pix") NÃO é taxa — é desconto, e já está no valor do pedido. Cadastrar como taxa contaria duas vezes.',
    ],
  },
  {
    path: '/pricing',
    title: 'Precificação',
    answers: 'Onde o dinheiro de cada venda vai parar, e quanto sobra.',
    badges: [
      { label: 'Lucro por produto', tone: 'money' },
      { label: 'Decide preço', tone: 'growth' },
      { label: 'Corta prejuízo', tone: 'risk' },
    ],
    why: [
      'Faturamento diz quanto entrou. Esta tela diz quanto FICOU: receita menos custo da mercadoria, menos taxa de pagamento, menos comissão de parceiro, menos os custos que você declarou em regras.',
      'É aqui que se descobre o produto que vende muito e lucra pouco — o caso mais caro de todos, porque ele parece sucesso em qualquer relatório de vendas.',
    ],
    how: [
      'Escolha o período no topo.',
      'Olhe a margem por produto antes de decidir promoção: desconto em item de margem baixa vira prejuízo rápido.',
      'A divisão por meio de pagamento mostra onde a taxa está pesando mais.',
    ],
    watch: [
      'A cobertura de custo aparece no topo. Se ela não estiver completa, este lucro está ALTO — o motor conta custo ausente como zero.',
    ],
  },
  {
    path: '/inventory',
    title: 'Estoque',
    answers: 'O que está acabando, e o que já acabou.',
    badges: [
      { label: 'Evita ruptura', tone: 'risk' },
      { label: 'Operação', tone: 'time' },
    ],
    why: [
      'Peça esgotada na vitrine é venda perdida silenciosa: ninguém reclama, o cliente só compra em outro lugar.',
      'A tela ordena por urgência, não por nome — o que está pior aparece primeiro.',
    ],
    how: [
      'Ajuste o limite de "estoque baixo" em Configurações para o seu giro.',
      'Editar o número aqui envia a alteração para a loja de verdade.',
    ],
    watch: [
      'Só funciona para variações com controle de estoque ativado na plataforma. Peças marcadas como "sem controle" aparecem, mas não têm número para editar.',
    ],
  },
  {
    path: '/dead-stock',
    title: 'Estoque parado',
    answers: 'Qual é o seu dinheiro dormindo na prateleira.',
    badges: [
      { label: 'Capital preso', tone: 'money' },
      { label: 'Ação: promoção', tone: 'growth' },
    ],
    why: [
      'Peça parada não é neutra: ela é dinheiro que você já pagou e que não está girando. Quanto mais tempo parada, mais provável que precise de desconto para sair.',
      'A tela mostra o valor a custo, que é a pergunta certa — o preço de venda de algo que não vende é ficção.',
    ],
    how: [
      'Ajuste o corte de dias em Configurações conforme a sazonalidade do que você vende.',
      'Use a lista para montar promoção, combo ou brinde.',
    ],
  },
  {
    path: '/restock',
    title: 'Reposição',
    answers: 'O que comprar agora, com base no que realmente vendeu.',
    badges: [
      { label: 'Compra certa', tone: 'money' },
      { label: 'Evita ruptura', tone: 'risk' },
    ],
    why: [
      'Repor pelo que "parece" que vende é como a maioria das lojas trava capital no produto errado. A lista aqui é ordenada por velocidade real de venda contra o estoque que sobrou.',
    ],
    how: ['Leve a lista para o fornecedor. Comece de cima.'],
  },
  {
    path: '/orders',
    title: 'Pedidos',
    answers: 'Tudo que foi vendido, com filtro por situação.',
    badges: [{ label: 'Operação', tone: 'time' }],
    why: [
      'É a fonte de verdade sobre uma venda específica: o que o cliente comprou, quanto pagou, como pagou e em que pé está.',
    ],
    how: [
      'Filtre por situação de pagamento ou entrega para achar o que precisa de ação.',
      'Abra o pedido para ver os itens e lançar custos extras daquela venda.',
    ],
  },
  {
    path: '/sales',
    title: 'Lançamentos',
    answers: 'As vendas que a loja online não viu.',
    badges: [
      { label: 'Faturamento real', tone: 'money' },
      { label: 'Instagram/balcão', tone: 'growth' },
    ],
    why: [
      'Venda por Instagram, WhatsApp ou no balcão não existe para a plataforma — e sem ela, todo número do painel subestima o negócio.',
      'Lançar aqui coloca essas vendas no faturamento, no lucro, na meta e no histórico do cliente, com o canal registrado. É assim que se descobre quanto o Instagram realmente traz.',
    ],
    how: [
      'Escolha o canal: é ele que responde "de onde vem meu dinheiro".',
      'O sistema calcula o total; você não digita valor final.',
      'Marque "sob encomenda" quando a peça foi produzida para o pedido e não saiu da prateleira.',
    ],
  },
  {
    path: '/customers',
    title: 'Clientes',
    answers: 'Quem compra, quanto e há quanto tempo.',
    badges: [
      { label: 'Recompra', tone: 'growth' },
      { label: 'LTV', tone: 'money' },
    ],
    why: [
      'Vender de novo para quem já comprou é sempre mais barato do que achar alguém novo. Esta tela é a lista de quem já confia em você.',
    ],
    how: ['Ordene por total gasto para achar quem sustenta a loja.'],
  },
  {
    path: '/lapsed-customers',
    title: 'Clientes que sumiram',
    answers: 'Quem comprava e parou.',
    badges: [
      { label: 'Receita recuperável', tone: 'money' },
      { label: 'Ação: mensagem', tone: 'growth' },
    ],
    why: [
      'Um cliente que sumiu não foi embora por decisão — na maioria das vezes ele só esqueceu. É a lista de maior retorno por esforço que existe no painel.',
    ],
    how: ['Ajuste o corte de dias e fale com os de maior valor primeiro.'],
  },
  {
    path: '/partners',
    title: 'Parceiros',
    answers: 'Quanto cada divulgador trouxe, e quanto você deve a ele.',
    badges: [
      { label: 'Comissão', tone: 'money' },
      { label: 'Marketing', tone: 'growth' },
    ],
    why: [
      'Cupom por parceiro é a forma mais barata de saber se uma parceria dá retorno. Aqui o cálculo de comissão é automático, e o livro de pagamentos fica auditável.',
    ],
    how: [
      'Cadastre o parceiro, vincule o cupom dele e defina a base da comissão.',
      'A comissão entra sozinha no lucro de cada pedido que usou o cupom.',
    ],
    watch: [
      'Cupom mede o PISO da parceria: só captura quem usou o código. Serve para dizer "pelo menos isso veio dela", nunca como número exato.',
    ],
  },
  {
    path: '/picking',
    title: 'Separação',
    answers: 'O que embalar hoje, agrupado para você não andar duas vezes.',
    badges: [{ label: 'Operação', tone: 'time' }],
    why: ['Reduz erro de envio e tempo de expedição — a lista vem agrupada por peça, não por pedido.'],
    how: ['Imprima ou use no celular enquanto separa.'],
  },
  {
    path: '/settings',
    title: 'Configurações',
    answers: 'Os números que mudam como o painel inteiro calcula.',
    badges: [
      { label: 'Afeta tudo', tone: 'risk' },
      { label: 'Configure 1x', tone: 'time' },
    ],
    why: [
      'Meta, limite de estoque baixo, dias de estoque parado e seu salário: quatro campos que mudam o significado de várias telas ao mesmo tempo.',
      'Seu salário é o mais esquecido e o mais importante: sem ele, o resultado do mês trata seu trabalho como se fosse de graça.',
    ],
    how: ['Preencha uma vez e revise a cada trimestre.'],
  },
  {
    path: '/settings/integrations',
    title: 'Integrações',
    answers: 'A conexão com a loja, e o histórico de sincronizações.',
    badges: [
      { label: 'Fonte dos dados', tone: 'neutral' },
      { label: 'Afeta a vitrine', tone: 'risk' },
    ],
    why: [
      'É por aqui que o painel busca catálogo, pedidos, clientes e cupons. Conectada, ela também registra os avisos automáticos da plataforma para novos pedidos chegarem sozinhos.',
    ],
    how: [
      'Conecte pelo botão — nunca por link externo, porque o painel precisa gerar a chave de segurança da conexão.',
      'Use "Sincronizar" quando quiser puxar tudo de novo; o histórico abaixo mostra o resultado de cada tentativa.',
    ],
    watch: [
      'Desconectar apaga a credencial mas mantém tudo que já foi sincronizado. O histórico continua navegável, apenas parado no tempo.',
    ],
  },
];

/** O guia da rota, preferindo sempre o caminho mais específico. */
export function guideFor(pathname: string): ScreenGuide | null {
  const matches = SCREEN_GUIDES.filter(
    (guide) => pathname === guide.path || pathname.startsWith(`${guide.path}/`),
  );
  if (matches.length === 0) return null;

  return matches.reduce((best, guide) =>
    guide.path.length > best.path.length ? guide : best,
  );
}
