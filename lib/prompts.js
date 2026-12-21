// Prompts do gerador. Edite aqui para mudar o estilo das imagens.
// {PERFUME} é trocado por "Marca Nome Versão"; {NOTAS} pelas 3 notas escolhidas.

export const TAMANHOS = {
  original: '1024x1280',
  caixa: '1024x1280',
  aquarela: '1024x1280',
  notas: '2304x768',
  sensory_campaign: process.env.TAMANHO_CAMPANHA || '1024x1280',
  caixa_sozinha: process.env.TAMANHO_CAIXA || '1024x1280',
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
  "familia": "citrico|amadeirado|gourmand|floral|aquatico|oriental|outro",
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
Vertical 4:5 composition.`,

  caixa: `Create a premium photorealistic e-commerce product photograph of {PERFUME}
together with its authentic original retail box, using the uploaded photographs as the definitive source of truth.
The first reference image shows the bottle. If a second reference image is provided, it shows the real retail box
(alone or next to the bottle): copy that box exactly, with the same colors, artwork, logo, text placement and proportions.
Place the bottle on the left and the retail box on the right, both directly facing the camera,
the front panel of the box fully visible, straight and parallel to the camera.
If the reference shows the box at an angle, rebuild the frontal view without changing its real design.
Never invent a different box design. ${COMUM}
Pure white seamless studio background, soft professional lighting, subtle natural contact shadows.
Both products fully visible, together filling about 85 to 90 percent of the image height, balanced, little empty space.
Vertical 4:5 composition.`,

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
The lab stays photorealistic; everything on the paper looks hand-painted. Natural warm light. Vertical 4:5 composition.
No decants, no watermarks, no advertising text.`,

  notas: `Create a stunning ultra-wide fragrance ingredient photography triptych:
exactly three equally sized square photographic panels side by side, touching each other with no gaps or borders.
Panel 1 (left): {N1}. Panel 2 (middle): {N2}. Panel 3 (right): {N3}.
Ultra-realistic premium macro photography, vibrant natural colors, rich organic textures, beautiful lighting.
Fruits: fresh, cut surfaces, juice. Flowers: close-up petals and botanical detail.
Spices, woods, leaves and resins: authentic natural textures.
No drawings, no perfume bottles, no text, no labels, no borders, no white space. Landscape 3:1.`,

  caixa_sozinha: `Create a premium photorealistic e-commerce packshot of ONLY the authentic original retail box of {PERFUME},
using the uploaded photographs as the definitive source of truth. The last reference image shows the real box: copy it exactly,
with the same colors, artwork, logo, typography, text placement, finish and proportions. Never invent a different box design.
Show the box alone: NO perfume bottle, no cap, no other objects, no hands, no props.
The box stands upright and faces the camera directly, front panel fully visible, straight and parallel to the camera
(if the reference shows the box at an angle, rebuild the frontal view without changing its real design).
Centered, the box fills about 85 to 90 percent of the image height, fully visible, nothing cut off.
Pure white seamless background (#FFFFFF), soft even studio lighting, only a very subtle contact shadow under the box,
so the background can be removed cleanly. No reflections on the floor, no gradients, no text added, no watermarks.
Do not stretch, flatten or deform the box. Vertical 4:5 composition.`,

  sensory_campaign: `Create an ultra-photorealistic luxury fragrance advertising campaign featuring the exact original perfume bottle
of {PERFUME} from the provided reference image, surrounded by its three verified main fragrance notes: {M1}, {M2}, and {M3}.
Reference bottle: {FRASCO}

The perfume bottle must remain the central hero of the composition. Faithfully preserve its original geometry, proportions,
cap, materials, colors, branding, typography and packaging details. ${COMUM}

Artistically arrange the fragrance ingredients around and behind the bottle, and where appropriate partly in front of it,
never hiding the label or logo. Create a rich and immersive sensory composition. Use realistic botanical elements,
natural textures, fresh ingredients and sophisticated visual storytelling. Use ONLY these three ingredients as notes:
do not add any other fragrance ingredient.

Create a custom background and color palette inspired by this perfume's identity, the colors of its bottle and its
olfactory profile. {ESTILO} Use premium commercial studio photography, cinematic lighting, realistic shadows,
elegant reflections, exceptional material accuracy, macro-level details and refined contrast.
Compose an original scene for this specific perfume, not a generic template.

The image should look like an authentic international luxury fragrance advertising campaign, not an AI-generated illustration.
Vertical 4:5 composition, visually rich, sophisticated, high-end editorial product photography, without clutter.
The bottle is centered and occupies approximately 75-85% of the image height while remaining fully visible.

No additional text, no captions, no note names, no watermarks, no price tags, no seals, no decants, no packaging box,
no humans, no hands, no distorted bottle, no incorrect logos, no artificial CGI appearance, no drawing or painting look,
no artificial floating elements, no exaggerated composition, no unverified fragrance ingredients.`,

  validar: `You are checking an AI-generated product image for a perfume shop. Image 1 is the shop's real photo of {PERFUME}.
Image 2 is the generated "{TIPO}" image. Check: same product and version; bottle not stretched or deformed;
product facing the camera; box design matches the real one (if shown); names spelled correctly;
watercolor really looks hand-painted (if aquarela); nothing important cut off; no decants or duplicate items.
If the type is "sensory_campaign": it must look like a real photograph (not a drawing), with no text of any kind,
no retail box, no people or hands, the bottle centered and about 75-85% of the image height, and only the expected ingredients.
If the type is "caixa_sozinha": only the retail box (no bottle), facing the camera, on a plain white background, design matching the real box.
Answer ONLY with JSON: {"ok": true|false, "problemas": ["em português, curto"]}`,
};

// clima da foto de campanha conforme a família olfativa
const ESTILOS = {
  citrico: 'Citrus mood: fresh bright lighting, vibrant colors, juicy cut fruits.',
  amadeirado: 'Woody mood: natural wood, earthy tones, sophisticated low-key lighting.',
  gourmand: 'Gourmand mood: creamy textures and warm tones, showing only the gourmand ingredients that are real notes of this fragrance.',
  floral: 'Floral mood: natural fresh flowers, detailed petals, delicate soft lighting.',
  aquatico: 'Aquatic mood: transparency, liquid reflections, water droplets and a feeling of freshness.',
  oriental: 'Oriental and amber mood: dramatic lighting, deep intense tones, luxurious atmosphere.',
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
    .replaceAll('{M1}', esc[0]?.en || 'its first main note').replaceAll('{M2}', esc[1]?.en || 'its second main note').replaceAll('{M3}', esc[2]?.en || 'its third main note')
    .replaceAll('{FRASCO}', info.frasco_descricao || 'use the uploaded photo as the only reference.')
    .replaceAll('{ESTILO}', ESTILOS[info.familia] || 'Adapt the lighting and atmosphere to the fragrance family suggested by these notes.')
    .replaceAll('{TIPO}', extra.tipo || '')
    .replaceAll('{DICA}', extra.dica || '');
}
