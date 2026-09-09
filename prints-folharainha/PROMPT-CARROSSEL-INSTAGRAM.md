# Carrossel de Instagram — Folha Rainha

> Material para gerar um carrossel de **5 slides, 4:5**, no Flow (modo Imagem /
> Nano Banana Pro, **0 créditos**). Baseado nas skills `ugc-ensaio-carrossel`,
> `ugc-metodo-base` e `ugc-criativo-venda`.

---

## 1. A LOJA — contexto obrigatório antes de qualquer criativo

**Folha Rainha** (`lojafolharainha.com.br`) vende vestuário e objetos de
**Umbanda e Santo Daime**. Não é moda alternativa, não é streetwear místico, não
é "boho". É **roupa de fé**, para quem pratica.

**Catálogo real: 113 produtos.**

| Tipo | Qtd | O que é |
| --- | --- | --- |
| Camisetas | 68 | Estampas ilustradas de orixás, entidades e símbolos |
| **Porta-guias** | **23** | Suporte para as guias (colares ritualísticos) |
| Canecas | 11 | Mesmas artes |
| Garrafas squeeze | 11 | Mesmas artes |

**Os 23 porta-guias são o dado que define o público.** Ninguém compra suporte
para guia por estética — só quem tem guia. Isso não é loja para curioso: é loja
para **filho de santo, daimista, praticante**.

**O que as artes retratam**

- **Orixás** — Ogum, Oxum, Iemanjá, Iansã/Oyá, Xangô, Oxóssi, Obaluaê, Nanã,
  Oxalá, Oxumarê, Ossaim
- **Exus e Pombagiras** — Exu, Laroyê Exu, Exu Caveira, Exu Marabô, Tranca Rua
  das Almas, Maria Padilha, Zé Pilintra, Malandra
- **Entidades de Umbanda** — Caboclo, Cabocla, Preto Velho, Baiana, Boiadeiro,
  Marinheiro, Povo da Rua, Sereia do Mar
- **Santo Daime** — Mestre Irineu, Padrinho Sebastião, Rainha da Floresta,
  Jurema, As 7 Ervas, Bandeira, Beija-Flor, Mandala
- **Sincretismo** — São Jorge, Nossa Senhora da Conceição, São Lázaro
- **Cultura** — Capoeira, Atabaque, Atabaqueiro

Frase da própria marca, na tela de acesso do sistema: **"Luz que vem da
floresta."**

---

## 2. A DIREÇÃO DE MARKETING

### O que NÃO fazer

- ❌ Tratar como tendência de moda, "vibe", "energia", "místico"
- ❌ Linguagem de e-commerce genérico: "garanta já", "últimas peças", "corre"
- ❌ Explicar a religião para quem é de fora — o público **já sabe**
- ❌ Tom de denúncia ou vitimização
- ❌ Exotizar: a arte não é enfeite étnico, é representação de entidade

### O ângulo certo

**Pertencimento, não conversão.** Quem vê o carrossel ou é do axé e se reconhece,
ou não é e passa. O carrossel não tenta convencer ninguém a virar praticante — ele
diz *"isso aqui é pra você, e é feito com respeito"*.

Três camadas emocionais, em ordem de força:

1. **Reconhecimento.** Ver Laroyê Exu numa camiseta bem feita é ver a sua fé
   tratada com cuidado, não com clichê de loja de esotérico.
2. **Orgulho de vestir na rua.** Usar Umbanda publicamente, num país onde isso
   ainda custa olhares, é escolha. A peça acompanha essa escolha — **sem que o
   texto precise dizer isso.** A imagem já diz.
3. **Qualidade da arte.** São ilustrações autorais, não clipart. Isso é
   argumento de venda concreto e verificável — e é o que justifica o preço.

### A regra do texto

O carrossel é **imagem**. As skills proíbem texto dentro da imagem gerada
(`no captions`, `no watermark`). **A legenda do post é onde o texto vive.**

Sugestão de tom para a legenda — curta, sem CTA agressivo:

> Laroyê. Jurema. Cada arte é feita pra quem sabe o que ela significa.
> Camisetas, canecas, garrafas e porta-guias · Umbanda e Santo Daime
> 🌿 lojafolharainha.com.br

---

## 3. O QUE JÁ EXISTE E O QUE FALTA

**Você já tem 3 fotos da mesma modelo**, no mesmo ensaio (mesma luz, mesmo fundo
claro, mesmo styling — cabelo ruivo escuro com franja, brincos de pena, pintura
de estrelinhas no rosto, calça branca):

| Arquivo | Peça | Plano |
| --- | --- | --- |
| `frente-camiseta-laroye-branca.jpg` | Camiseta branca **Laroyê Exu** — tipografia vermelha e preta, tridentes, flechas, búzio | Meio corpo, frontal |
| `frente-camiseta-jurema-branca.jpg` | Camiseta branca **Jurema** — cacique com cocar, arco e flecha, colorida | Meio corpo, frontal |
| `costas-camiseta-laroye-preta.jpg` | Camiseta preta **Laroyê**, costas | Costas |

**Faltam 2 imagens: a capa (slide 1) e o fechamento (slide 5).**

### ⚠️ O conflito que precisa ser resolvido no prompt

A skill `ugc-ensaio-carrossel` trava `"same outfit and accessories across the
whole shoot"` no `continuity_lock`, e põe `"no outfit changes"` nas negativas.

**Isto aqui não é ensaio de look único — é lookbook de coleção.** Três camisetas
diferentes é o ponto do carrossel, não um defeito.

**Adaptação obrigatória:**

- ❌ Remover `"same outfit and accessories across the whole shoot"` do `continuity_lock`
- ❌ Remover `"no outfit changes"` das negativas
- ✅ Manter travado: mesma pessoa, **mesmo styling** (cabelo, brincos, maquiagem,
  calça branca), mesmo fundo, mesma família de luz, mesmo tratamento de cor
- ✅ Declarar explicitamente: `"the t-shirt is the ONLY element allowed to change"`

Sem isso, o gerador tenta manter a camiseta e você briga com o próprio prompt.

---

## 4. ESTRUTURA DOS 5 SLIDES

| # | Função | Plano | Peça | Origem |
| --- | --- | --- | --- | --- |
| **1** | **Capa** — leitura rápida, identidade clara | Close/meio corpo, olhar na lente | Laroyê branca | **GERAR** |
| **2** | **Confirmação** — plano diferente, mesma pessoa | Meio corpo frontal | Laroyê branca | ✅ existe |
| **3** | **Detalhe** — a arte de perto, sem rosto | **Macro da estampa** | Jurema branca | **GERAR (prompt próprio)** |
| **4** | **Complementar** — outra peça, outro plano | Meio corpo / três quartos | Jurema branca | ✅ existe |
| **5** | **Fechamento** — composição marcante | Costas | Laroyê preta | ✅ existe |

**Ritmo de plano:** close → meio corpo → macro → meio corpo/três quartos →
costas. Nunca dois planos iguais seguidos — regra da Aula 13.

> **O slide 3 é um prompt SEPARADO.** A skill registra que, num lote real, pedir
> o macro dentro do mesmo template dos outros fez o modelo ignorar o
> enquadramento nas 4 variações. O prompt do detalhe precisa declarar
> `shot_type: macro detail` e **listar o que NÃO está no quadro** (sem rosto, sem
> cabeça, sem cabelo, sem ombros), repetindo a proibição na `final_instruction`.

---

## 5. PASSO 0 — A identidade oficial (antes de gerar qualquer slide)

Você tem 3 fotos boas e **nenhuma matriz**. A skill é clara sobre este caso:
gere uma **paleta de identidade a partir das 3 fotos** (prompt 37, Etapa 2-B de
`ugc-identidade-modelo`), e dela extraia **um retrato único oficial**.

Duas razões medidas em produção:

1. **A matriz de 8 painéis é referência fraca** — anexada como Imagem 1 deu
   identidade nota ~4; o **retrato único** da mesma modelo, mesmo prompt, deu ~9.
2. Auditar cada slide contra o slide anterior acumula drift (5% por slide vira
   30% no sexto). Todos são auditados contra **a mesma referência oficial**.

**A cor dos olhos precisa ser lida das fotos e escrita nos dois lados** — o valor
certo e os tons proibidos. Nas fotos ela é **castanho médio/escuro**. Não copie a
cor de nenhum prompt de aula: é campo, nunca constante.

---

## 6. O PROMPT — slides 1 e 5 (pessoa)

Rode **uma geração por slide**, mudando só o bloco `slot`. Use **x4** — em modo
Imagem o custo é zero em qualquer quantidade, e quatro candidatas dão material
para a seleção por score.

```json
{
  "task": "Create ONE photorealistic 4:5 photograph of the exact adult woman from Image 1, as slide {{n}} of a cohesive Instagram carousel for a Brazilian Umbanda and Santo Daime apparel brand.",

  "subject": {
    "age": "26 years old, an adult woman",
    "note": "Declare a idade de forma POSITIVA aqui. Não use 'no underage appearance' no array de negativas — em produção isso fez o gerador recusar 4 de 4 vezes."
  },

  "image_roles": {
    "image_1": "OFFICIAL IDENTITY — face, eyes, exact eye color, skin, freckle-style face paint, dark auburn hair with blunt fringe, body proportions and apparent age. Never a source of pose, garment, scenario or lighting.",
    "image_2": "GARMENT REFERENCE — the real t-shirt photo. Exact print geometry, artwork, colors, lettering and placement. Never a source of a person, face or body shape.",
    "image_3": "OPTIONAL INSPIRATION — pose and framing only. Must not influence face, hair, ethnicity, skin tone, body or identity."
  },

  "slot": {
    "position": "{{n}} of 5",
    "function": "[CAPA / FECHAMENTO]",
    "framing": "[CHEST-UP CLOSE, eyes to camera / BACK VIEW, three-quarter turn]",
    "pose": "[POSE — diferente de todos os outros slides]",
    "expression": "calm, grounded, quietly confident — not a catalogue smile"
  },

  "identity_lock": [
    "same person", "same face shape", "same eye shape", "same eyebrows", "same nose",
    "same lips", "same jawline", "same skin tone", "same natural skin texture",
    "same star-and-dot face paint pattern",
    "same dark auburn hair color", "same blunt fringe", "same hair length and density",
    "same feather earrings", "same body proportions", "same apparent age"
  ],

  "eye_lock": {
    "exact_color": "medium-dark brown",
    "rule": "reproduce this exact eye color in every slide",
    "forbid_drift_toward": "green, hazel, amber, blue, grey"
  },

  "product_lock": {
    "priority": "absolute",
    "rule": "The t-shirt artwork comes ONLY from Image 2. Reproduce lettering, symbols, colors and placement exactly.",
    "forbid": [
      "do not redraw or reinterpret the artwork",
      "do not rewrite or restyle the lettering",
      "do not change print colors",
      "do not move or resize the print on the chest",
      "do not cover the print with hair, hands or arms"
    ]
  },

  "continuity_lock": [
    "same plain off-white studio background across all slides",
    "same soft frontal daylight, same direction and color temperature",
    "same lens family, color grading and level of realism",
    "same white trousers",
    "the t-shirt is the ONLY element allowed to change between slides"
  ],

  "camera": { "format": "4:5 vertical", "consistency": "identical across all slides" },

  "realism": [
    "natural skin pores", "individual hair strands", "accurate hands",
    "realistic cotton fabric folds with tension", "natural contact shadows",
    "natural asymmetry"
  ],

  "negative_constraints": [
    "no identity drift", "no identity drift between slides", "no generic face",
    "no plastic skin", "no exaggerated body proportions", "no malformed anatomy",
    "no extra fingers", "do not add tattoos", "do not add acne",
    "no captions", "no watermark", "no random text",
    "no repeated pose from another slide", "no face slimming", "no eye lightening",
    "no excessive beautification",
    "no collage", "no multi-panel grid", "no split screen"
  ],

  "final_instruction": "Generate ONE single full-frame 4:5 photograph. It must look like it was taken in the same session, same day, same light and same studio as the reference photos."
}
```

---

## 7. O PROMPT — slide 3 (macro da estampa)

**Prompt separado.** Não é variação de enquadramento do anterior.

```json
{
  "task": "Create ONE photorealistic 4:5 macro detail photograph of the printed artwork on the t-shirt from Image 1.",

  "shot_type": "macro detail of fabric and print",

  "framing": "Fill the frame with the chest area of the t-shirt. The artwork occupies at least 70% of the frame.",

  "what_is_NOT_in_frame": [
    "no face", "no head", "no hair", "no shoulders", "no neck",
    "no full body", "no background room"
  ],

  "product_lock": {
    "priority": "absolute",
    "rule": "Reproduce the artwork from Image 1 exactly: lettering, figure, colors, line weight and placement.",
    "forbid": [
      "do not redraw the illustration",
      "do not rewrite the lettering",
      "do not change any print color",
      "do not add elements to the artwork"
    ]
  },

  "detail_focus": "visible cotton weave, the slight texture where ink meets fabric, soft natural fold near the edge of the frame",

  "continuity_lock": [
    "same soft frontal daylight as the rest of the carousel",
    "same color grading and level of realism",
    "same off-white tone in any visible background"
  ],

  "camera": { "format": "4:5 vertical", "lens": "macro, shallow but controlled depth of field" },

  "realism": ["visible fabric weave", "realistic ink texture on cotton", "natural soft shadow in the fold"],

  "negative_constraints": [
    "no face in frame", "no person visible", "no hands",
    "no captions", "no watermark", "no random text",
    "no redrawn artwork", "no altered lettering",
    "no collage", "no multi-panel grid", "no split screen"
  ],

  "final_instruction": "Generate ONE single 4:5 macro photograph of the print only. There must be NO face, NO head and NO shoulders anywhere in the frame."
}
```

---

## 8. AUDITORIA ANTES DE PUBLICAR

Rode `ugc-auditor-qa` (prompt 36) em **cada imagem gerada**, sempre contra o
**retrato oficial** — nunca contra o slide anterior.

**Gate:** todo slide precisa de nota **≥ 8**. Um slide 7 reprova o carrossel
inteiro — publicado, ele é a prova visível de que a modelo é IA.

E o **10º eixo, SEQUÊNCIA**, que só existe quando há mais de uma imagem:

- As 5 parecem o mesmo ensaio, no mesmo dia, com a mesma luz?
- O styling (cabelo, brincos, pintura no rosto, calça) é idêntico?
- Há variedade de plano sem repetir pose?
- A ordem tem capa, meio e fechamento?
- Todos em **4:5**, sem exceção?

Gere mais do que precisa — 8 a 10 imagens para escolher 5 — e monte a sequência
com as melhores **que também cumprem funções diferentes**. Uma nota 9 que repete
o plano da capa fica de fora: a função importa tanto quanto a nota.

---

## 9. CHECKLIST

**Antes de gerar**
- [ ] Paleta de identidade criada a partir das 3 fotos, e retrato único extraído dela?
- [ ] Cor dos olhos lida das fotos e escrita nos dois lados (certa + proibidas)?
- [ ] Cada camiseta entra como **foto real na Imagem 2** — nunca descrita em texto?
- [ ] `continuity_lock` adaptado: styling travado, **camiseta liberada**?
- [ ] `"no outfit changes"` REMOVIDO das negativas?
- [ ] Idade adulta declarada de forma **positiva** no `subject`?
- [ ] Flow em modo **Imagem**, **4:5**, **x4**?

**Depois de gerar**
- [ ] Uma geração por slide — nenhuma colagem?
- [ ] Slide 3 sem rosto, cabeça ou ombros no quadro?
- [ ] Estampa legível e fiel em todos os slides que a mostram?
- [ ] Todo slide com nota ≥ 8, auditado contra o retrato oficial?
- [ ] 10º eixo (sequência) auditado?
- [ ] Zero texto dentro das imagens — o texto vive na legenda?
- [ ] Cada imagem salva **com o prompt que a gerou** e o `qa_score`?
