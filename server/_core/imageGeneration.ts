/**
 * Image generation via Google **Imagen 4** (Gemini API).
 *
 *   const { url } = await generateImage({ prompt: "A cozy dental clinic reception" });
 *
 * Uses GEMINI_API_KEY against the generativelanguage `:predict` endpoint. The result
 * is persisted to Supabase Storage when configured (a short public URL goes in the
 * DB), otherwise it falls back to an inline data URI so it still renders keyless.
 */
import { storagePut } from "server/storage";
import { optionalRead } from "../notRead";
import { recordUsage } from "./usage";
import { modelFor, vendorAddress } from "./models";

type GenerateImageOptions = {
  prompt: string;
  originalImages?: Array<{ url?: string; b64Json?: string; mimeType?: string }>;
};

type GenerateImageResponse = { url?: string };

/** The image service's own prompt length: a longer prompt is cut to it, and the cut is warned, never quiet. */
function providerFit(prompt: string, max: number): string {
  if (prompt.length > max) console.warn(`[imageGeneration] the picture prompt is ${prompt.length} characters; the image service takes ${max}, so the end was not sent`);
  return prompt.slice(0, max);
}

// Imagen 4 model id (override via IMAGE_MODEL, e.g. imagen-4.0-fast-generate-001).
const IMAGEN_MODEL = modelFor.image();

/**
 * Said when a picture cannot be made because of our own server's settings (Bug 241). The error
 * read "GEMINI_API_KEY is not configured", and two screens show a drawing error's own words to
 * the owner (a post's new picture, an ad's picture). A setting's name is ours to read, never his.
 */
/** A picture the provider did not make: no provider's name, and no claim about whose side it is on. */
const PICTURE_NOT_MADE = "The picture could not be made just now";
const PICTURE_CANNOT_BE_MADE = "A picture cannot be made just now, for a reason on our side, not yours";

export async function generateImage(options: GenerateImageOptions): Promise<GenerateImageResponse> {
  // The platform's budget for the period (MODEL_CAP_SCOPE=platform): used up, no picture is made.
  await (await import("../modelCredit")).budgetDoor();
  const apiKey = process.env.GEMINI_API_KEY ?? "";
  if (!apiKey) {
    // The setting's name is for the log; the error may be shown to the owner (Bug 241).
    console.error("[Image] GEMINI_API_KEY is not set: no picture can be drawn");
    throw new Error(`${PICTURE_CANNOT_BE_MADE}.`);
  }

  // THE IMAGEN MODEL IS GONE. "imagen-4.0-generate-001" answers 404 for this key, and every
  // post on the live account got no drawn picture: the caller quietly used a brand photo,
  // so every post looked the same ("you hard coded that"). Imagen is tried first only when
  // configured; the drawing is made by Google's current image model otherwise, the same
  // family the edit path below already uses.
  if (!/^imagen/i.test(IMAGEN_MODEL) || process.env.IMAGE_MODEL === undefined) { // parse-only: a model id's form
    return generateWithGemini(apiKey, options.prompt || "");
  }
  const url = vendorAddress.geminiPredict(IMAGEN_MODEL);
  const began = Date.now();
  const response = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json", "x-goog-api-key": apiKey },
    body: JSON.stringify({
      instances: [{ prompt: providerFit(options.prompt || "", 4000) }],
      parameters: { sampleCount: 1, aspectRatio: "1:1" },
    }),
  });

  if (!response.ok) {
    const detail = (await response.text().catch((e) => optionalRead("the image provider's error text", e))) ?? "";
    console.warn(`[image] Imagen ${IMAGEN_MODEL} failed (${response.status}); drawing with the Gemini image model instead. ${detail.slice(0, 200)}`);
    return generateWithGemini(apiKey, options.prompt || "");
  }

  const result = (await response.json()) as {
    predictions?: Array<{ bytesBase64Encoded?: string; mimeType?: string }>;
  };
  const pred = result.predictions?.[0];
  const b64 = pred?.bytesBase64Encoded;
  if (!b64) { console.error(`[image] ${IMAGEN_MODEL} returned no image data`); throw new Error(`${PICTURE_NOT_MADE}.`); }
  recordUsage(IMAGEN_MODEL, 0, 0, 0, { ms: Date.now() - began, feature: "image", images: 1 });
  return { url: await persistImage(b64, imageTypeOf(pred?.mimeType, Buffer.from(b64, "base64"))) };
}

/**
 * AN IMAGE'S TYPE, READ, NEVER GUESSED (Rule 4, BUILD-1031): the type the provider or the file states, else the type its own first bytes
 * show (PNG, JPEG, WebP or GIF). Bytes that are none of these are not stored as a picture: thrown, said as the type not on file. Pure.
 */
function imageTypeOf(stated: string | null | undefined, bytes: Buffer): string {
  const said = (stated ?? "").trim();
  if (said) return said;
  // parse-only: the file formats' own magic numbers
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return "image/png";
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (bytes.length >= 12 && bytes.toString("ascii", 0, 4) === "RIFF" && bytes.toString("ascii", 8, 12) === "WEBP") return "image/webp";
  if (bytes.length >= 6 && bytes.toString("ascii", 0, 3) === "GIF") return "image/gif";
  throw new Error("The picture's file type is not on file and its bytes do not show one, so it was not kept.");
}

/** Google's current image model, text to picture, square. Throws when nothing comes back. */
const IMAGE_GEN_MODEL = modelFor.imageDraw();
async function generateWithGemini(apiKey: string, prompt: string): Promise<GenerateImageResponse> {
  const url = vendorAddress.geminiGenerate(IMAGE_GEN_MODEL);
  const began = Date.now();
  const response = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json", "x-goog-api-key": apiKey },
    body: JSON.stringify({
      contents: [{ parts: [{ text: `${providerFit(prompt, 3800)}\n\nSquare image, 1:1. No text, no letters, no logos in the picture.` }] }],
      generationConfig: { responseModalities: ["IMAGE"] },
    }),
  });
  if (!response.ok) {
    const detail = (await response.text().catch((e) => optionalRead("the image provider's error text", e))) ?? "";
    // The provider's own answer goes to the log, never to a screen (Bug 241's read, 10-01). Whose
    // side the reason is on is not known here (it may have refused the words), so it is not said.
    console.error(`[image] ${IMAGE_GEN_MODEL} failed (${response.status} ${response.statusText})${detail ? `: ${detail.slice(0, 400)}` : ""}`);
    throw new Error(`${PICTURE_NOT_MADE}.`);
  }
  const result = (await response.json()) as {
    candidates?: Array<{ content?: { parts?: Array<{ inlineData?: { data?: string; mimeType?: string }; inline_data?: { data?: string; mime_type?: string } }> } }>;
  };
  const parts = result.candidates?.[0]?.content?.parts ?? [];
  const img = parts.find((p) => p.inlineData?.data || p.inline_data?.data);
  const b64 = img?.inlineData?.data || img?.inline_data?.data;
  if (!b64) throw new Error("The image model returned no picture.");
  recordUsage(IMAGE_GEN_MODEL, 0, 0, 0, { ms: Date.now() - began, feature: "image", images: 1 });
  return { url: await persistImage(b64, img?.inlineData?.mimeType || img?.inline_data?.mime_type || "image/png") };
}

// Gemini image model (aka "nano banana") used for image EDITING (image + text → image).
const IMAGE_EDIT_MODEL = modelFor.imageEdit();

type EditImageOptions = {
  prompt: string;     // the edit instruction (e.g. "make it brighter, add a snowy background")
  baseImage: string;  // the source image as a data URI or raw base64
  mimeType?: string;  // defaults to image/png (used only when baseImage is raw base64)
};

/**
 * Edit an EXISTING image with a text instruction (true image-to-image). Sends the
 * current image + instruction to Gemini's image model and returns the edited result,
 * so "regenerate based on this image" preserves the original instead of starting over.
 */
export async function editImage(options: EditImageOptions): Promise<GenerateImageResponse> {
  await (await import("../modelCredit")).budgetDoor();
  const apiKey = process.env.GEMINI_API_KEY ?? "";
  if (!apiKey) {
    console.error("[Image] GEMINI_API_KEY is not set: no picture can be edited");
    throw new Error(`${PICTURE_CANNOT_BE_MADE}.`);
  }

  // The source may be a data URI, raw base64, OR an http(s) URL (e.g. a Supabase
  // Storage image). For a URL, fetch the bytes and convert to a data URI first so
  // "regenerate with this image" keeps editing the real image, not starting over.
  let baseImage = options.baseImage;
  if (/^https?:\/\//i.test(baseImage)) { // parse-only: a URL's scheme
    const r = await fetch(baseImage);
    if (!r.ok) throw new Error(`Could not fetch base image for editing (${r.status}).`);
    const bytes = Buffer.from(await r.arrayBuffer());
    const mime = imageTypeOf(r.headers.get("content-type") || options.mimeType, bytes);
    baseImage = `data:${mime};base64,${bytes.toString("base64")}`;
  }

  // Accept either a full data URI or raw base64.
  const m = /^data:([^;]+);base64,([\s\S]*)$/.exec(baseImage);
  const inlineMime = m ? m[1] : imageTypeOf(options.mimeType, Buffer.from(baseImage, "base64"));
  const inlineData = m ? m[2] : baseImage;

  const url = vendorAddress.geminiGenerate(IMAGE_EDIT_MODEL);
  const began = Date.now();
  const response = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json", "x-goog-api-key": apiKey },
    body: JSON.stringify({
      contents: [{
        parts: [
          { text: providerFit(options.prompt || "", 2000) },
          { inline_data: { mime_type: inlineMime, data: inlineData } },
        ],
      }],
    }),
  });

  if (!response.ok) {
    const detail = (await response.text().catch((e) => optionalRead("the image provider's error text", e))) ?? "";
    throw new Error(`Image edit failed (${response.status} ${response.statusText})${detail ? `: ${detail.slice(0, 400)}` : ""}`);
  }

  const result = (await response.json()) as {
    candidates?: Array<{ content?: { parts?: Array<{
      inlineData?: { data?: string; mimeType?: string };
      inline_data?: { data?: string; mime_type?: string };
    }> } }>;
  };
  const parts = result.candidates?.[0]?.content?.parts ?? [];
  const imgPart = parts.find((p) => p.inlineData?.data || p.inline_data?.data);
  const b64 = imgPart?.inlineData?.data || imgPart?.inline_data?.data;
  if (!b64) throw new Error("Image edit returned no image data.");
  const outMime = imgPart?.inlineData?.mimeType || imgPart?.inline_data?.mime_type || "image/png";
  recordUsage(IMAGE_EDIT_MODEL, 0, 0, 0, { ms: Date.now() - began, feature: "image", images: 1 });
  return { url: await persistImage(b64, outMime) };
}

/**
 * Persist generated image bytes: to object storage when configured, otherwise inline
 * as a data URI so the image shows up immediately (no external storage dependency).
 */
async function persistImage(b64: string, mimeType: string): Promise<string> {
  try {
    const buffer = Buffer.from(b64, "base64");
    const { url: stored } = await storagePut(`generated/${Date.now()}.png`, buffer, mimeType);
    if (stored) return stored;
  } catch {
    /* storage not configured, fall through to inline data URI */
  }
  return `data:${mimeType};base64,${b64}`;
}
