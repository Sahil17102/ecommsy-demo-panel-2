import test from "node:test";
import assert from "node:assert/strict";
import { decryptCredential, encryptCredential, normalizeShopDomain } from "../src/services/shopify.js";

process.env.SHOPIFY_CREDENTIALS_KEY = "test-only-shopify-key-with-more-than-32-characters";

test("normalizes Shopify store handles and domains", () => {
  assert.equal(normalizeShopDomain("Demo-Store"), "demo-store.myshopify.com");
  assert.equal(normalizeShopDomain("https://demo-store.myshopify.com/admin"), "demo-store.myshopify.com");
  assert.throws(() => normalizeShopDomain("not a store"));
});

test("encrypts Shopify credentials with authenticated encryption", () => {
  const plaintext = "shpat_super-secret";
  const encrypted = encryptCredential(plaintext);
  assert.notEqual(encrypted, plaintext);
  assert.equal(decryptCredential(encrypted), plaintext);
  const tampered = `${encrypted.slice(0, -1)}${encrypted.endsWith("A") ? "B" : "A"}`;
  assert.throws(() => decryptCredential(tampered));
});
