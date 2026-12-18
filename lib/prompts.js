// Prompts do gerador. Edite aqui para mudar o estilo das imagens.
// {PERFUME} é trocado por "Marca Nome Versão"; {NOTAS} pelas 3 notas escolhidas.

export const TAMANHOS = {
  original: '1536x1152',
  caixa: '1536x1152',
  aquarela: '1536x1152',
  notas: '2304x768',
};

export const IDENTIFICAR = `You are a perfume expert helping a Brazilian perfume shop catalog a product.
Look at the attached photo of a perfume. {DICA}
Identify the exact product, then use web search to confirm it on reliable sources
(the brand's official site first, then well-known perfumeries and fragrance databases).
Find its OFFICIAL fragrance notes (top, heart, base).

Pick exactly three notes for illustration: preferably one from top, one from heart, one from base,
choosing notes that are easy to show as a real ingredient photo (fruits, flowers, spices, woods, resins, leaves).

Answer ONLY with one JSON object, no text before or after, in this shape:
{
  "marca": "", "nome": "", "versao": "", "concentracao": "", "volume_ml": null,
  "confianca": 0.0,
  "foto_mostra_caixa": false,
  "frasco_descricao": "short English description of bottle shape, cap, colors, label",
  "caixa_descricao": "short English description of the retail box if visible, else empty",
  "notas": { "topo": [], "coracao": [], "fundo": [] },
  "escolhidas": [
    { "pt": "nome da nota em português", "en": "note name in English", "camada": "topo|coracao|fundo", "tipo": "fruta|flor|especiaria|madeira|resina|folha|outro" }
  ],
  "fontes": ["url"],
  "alertas": ["anything the shop owner must check, in Portuguese"]
}
Rules: "confianca" is your certainty (0 to 1) that the product and version are right.
Never invent notes: if you cannot confirm them, leave the lists empty and add an alert.
Write note names in Portuguese in "notas" and "pt"; "en" in English.`;

const COMUM = `Never stretch, flatten, deform or redesign the perfume bottle. Preserve the exact silhouette,
height-to-width ratio, cap shape, colors, materials, logos and typography of the real product.
Do not invent any printed text. No watermarks, no prices, no advertising text, no decants, no sample vials.`;

export const PROMPTS = {
  original: `Create a premium ultra-realistic e-commerce product photograph of {PERFUME},
using the uploaded photograph as the definitive visual reference.
Show ONLY the authentic original perfume bottle. If the photo shows a retail box or other objects, remove them.
Enhance resolution, sharpness, textures and lighting while preserving the exact product identity.
${COMUM}
The bottle faces the camera directly, centered, filling about 85 to 90 percent of the image height.
Pure white seamless studio background, soft professional lighting, subtle natural contact shadow.
Landscape 4:3.`,

  caixa: `Create a premium photorealistic e-commerce product photograph of {PERFUME}
together with its authentic original retail box, using the uploaded photographs as the definitive source of truth.
Place the bottle on the left and the retail box on the right, both directly facing the camera,
the front panel of the box fully visible, straight and parallel to the camera.
If the reference shows the box at an angle, rebuild the frontal view without changing its real design.
Never invent a different box design. ${COMUM}
Pure white seamless studio background, soft professional lighting, subtle natural contact shadows.
Both products fully visible, together filling about 85 to 90 percent of the image height, balanced, little empty space.
Landscape 4:3.`,

  aquarela: `Create a realistic editorial photograph of a traditional hand-painted watercolor concept illustration
of {PERFUME} on a large white textured paper sheet, placed diagonally on a brushed stainless steel
perfumery laboratory workbench. Wide overhead three-quarter view showing the whole sheet and much of the lab:
the paper fills about 55 to 65 percent of the image.
Around the sheet: a digital precision scale, glass beakers, glass pipettes, fragrance testing strips,
stainless steel tweezers, metal spatulas, small glass containers with clear and amber liquids.
On the paper, paint the authentic bottle (use the uploaded photo for its shape, colors and proportions)
as a GENUINE hand-painted watercolor: visible brushstrokes, irregular ink contours, pigment blooms,
paper texture, loose pencil construction lines, graphite shading, simplified painted reflections.
No photorealistic glass on the paper, no 3D render look, no pasted photo.
Around the bottle paint watercolor botanical illustrations of these notes: {NOTAS},
each labelled in elegant handwritten Portuguese. At the top of the paper write the brand and the perfume name
in refined artistic lettering, spelled exactly: {NOME_EXATO}.
Delicate construction lines and arrows, no invented measurements.
The lab stays photorealistic; everything on the paper looks hand-painted. Natural warm light. Landscape 4:3.
No decants, no watermarks, no advertising text.`,

  notas: `Create a stunning ultra-wide fragrance ingredient photography triptych:
exactly three equally sized square photographic panels side by side, touching each other with no gaps or borders.
Panel 1 (left): {N1}. Panel 2 (middle): {N2}. Panel 3 (right): {N3}.
Ultra-realistic premium macro photography, vibrant natural colors, rich organic textures, beautiful lighting.
Fruits: fresh, cut surfaces, juice. Flowers: close-up petals and botanical detail.
Spices, woods, leaves and resins: authentic natural textures.
No drawings, no perfume bottles, no text, no labels, no borders, no white space. Landscape 3:1.`,

  validar: `You are checking an AI-generated product image for a perfume shop. Image 1 is the shop's real photo of {PERFUME}.
Image 2 is the generated "{TIPO}" image. Check: same product and version; bottle not stretched or deformed;
product facing the camera; box design matches the real one (if shown); names spelled correctly;
watercolor really looks hand-painted (if aquarela); nothing important cut off; no decants or duplicate items.
Answer ONLY with JSON: {"ok": true|false, "problemas": ["em português, curto"]}`,
};

export function preencher(texto, info = {}, extra = {}) {
  const perfume = [info.marca, info.nome, info.versao, info.concentracao].filter(Boolean).join(' ').trim() || 'the perfume';
  const esc = (info.escolhidas || []).slice(0, 3);
  const nota = n => n ? `${n.en} (${n.pt})` : 'a representative fragrance ingredient';
  return texto
    .replaceAll('{PERFUME}', perfume)
    .replaceAll('{NOME_EXATO}', [info.marca, info.nome].filter(Boolean).join(' — ') || perfume)
    .replaceAll('{NOTAS}', esc.map(n => `${n.en} labelled "${n.pt}"`).join(', ') || 'three of its official notes')
    .replaceAll('{N1}', nota(esc[0])).replaceAll('{N2}', nota(esc[1])).replaceAll('{N3}', nota(esc[2]))
    .replaceAll('{TIPO}', extra.tipo || '')
    .replaceAll('{DICA}', extra.dica || '');
}
