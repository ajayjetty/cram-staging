/**
 * A PRINT DESIGN, ONE CONTRACT (G3.15, 10-18). Horizontal: every business makes print pieces in the Design Studio.
 *
 * A flyer, poster, menu, business card, table tent or brochure: its title, its headline and subhead, its call to action,
 * what its QR code holds and its accent color. Its picture is a fact its own door keeps (keptByDoors). Its blocks (menu items, bullets,
 * a brochure's sections) are child rows of their own (step 6, 10-19: DESIGN_BLOCK below), written with it (db.ts
 * createDesignAsset) and read by db.ts designBlocks.
 *
 * Every write goes through DESIGN_STORE (db.ts createDesignAsset, deleteDesignAsset are its door). Nothing is deleted
 * (rule 5): one he takes off is marked removed and every read leaves it out.
 */
import { designAssetBlocks, designAssets } from "../../../drizzle/schema";
import { defineEntity, type EntityContract } from "../defineEntity";
import { fact } from "../facts";
import { entityStore } from "../store";

const WHOLE = Number.MAX_SAFE_INTEGER;

export const DESIGN = defineEntity({
  name: "design",
  label: "design",
  owner: "horizontal",
  table: designAssets,
  // Kept on file and read by nothing (BUILD-1031 rule 1B, declared): oldBodyJson.
  unread: [designAssets.oldBodyJson],
  idColumn: designAssets.id,
  tenantColumn: designAssets.businessId,
  changeKind: "design_facts",
  labelField: "title", identity: ["title"],
  facts: {
    assetType: fact.text({ label: "kind of piece", column: designAssets.assetType, maxLength: 24, describe: "flyer, poster, menu, business_card, table_tent or brochure." }),
    title: fact.text({ label: "title", column: designAssets.title, maxLength: 255, describe: "The piece's title." }),
    headline: fact.words({ label: "headline", column: designAssets.headline, maxLength: WHOLE, notFor: [], describe: "Its headline." }),
    subhead: fact.words({ label: "subhead", column: designAssets.subhead, maxLength: WHOLE, notFor: [], describe: "Its subhead." }),
    ctaText: fact.text({ label: "call to action", column: designAssets.ctaText, maxLength: 160, describe: "Its call to action." }),
    qrData: fact.text({ label: "QR code", column: designAssets.qrData, maxLength: WHOLE, describe: "What its QR code holds (a link or a number)." }),
    accent: fact.text({ label: "accent color", column: designAssets.accent, maxLength: 16, describe: "Its accent color, as hex." }),
    // Its picture, set when it is made (routers/design.ts: drawn or one of his photos): Claude reads it and never sets it.
    imageUrl: fact.text({ label: "picture", column: designAssets.imageUrl, maxLength: WHOLE, describe: "The address of its hero picture: an uploaded brand photo or one drawn for it. Kept by the record." }),
  },
  keptByDoors: { imageUrl: "set when it is made by the design's own door (routers/design.ts, db.ts createDesignAsset), never passed" },
  display: { hide: { imageUrl: "the picture is shown, never its address" } },
  create: { required: ["title"] },
  update: {},
  removable: { column: designAssets.removedAt, why: "a design he takes off leaves every list; nothing is deleted (rule 5)" },
});

export const DESIGN_STORE = entityStore(DESIGN);

/** ONE BLOCK OF A DESIGN: a menu item, a bullet or a brochure's section, in order, with the picture beside it when it has one. */
export const DESIGN_BLOCK = defineEntity({
  name: "design_block",
  label: "design block",
  owner: "horizontal",
  table: designAssetBlocks,
  idColumn: designAssetBlocks.id,
  tenantColumn: designAssetBlocks.businessId,
  changeKind: "design_block",
  labelField: "body", identity: [],
  parent: { fact: "designAssetId", to: () => DESIGN as unknown as EntityContract, read: "whole" },
  facts: {
    designAssetId: fact.ref({ label: "design", column: designAssetBlocks.designAssetId, to: "design", describe: "The design it is on, by #id." }),
    position: fact.integer({ label: "place", column: designAssetBlocks.position, unit: "count", min: 0, describe: "Its place on the design, from 0." }),
    heading: fact.words({ label: "heading", column: designAssetBlocks.heading, maxLength: WHOLE, notFor: [], describe: "Its heading (a menu item's name and price), when it has one." }),
    body: fact.words({ label: "words", column: designAssetBlocks.body, maxLength: WHOLE, notFor: [], describe: "Its words." }),
    imageUrl: fact.text({ label: "picture", column: designAssetBlocks.imageUrl, maxLength: WHOLE, describe: "The picture beside it, when it has one." }),
  },
  create: { required: ["designAssetId", "position", "body"] },
  update: {},
});
