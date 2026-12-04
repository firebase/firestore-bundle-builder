/**
 * Copyright 2022 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *     http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

import { describe, it, expect, beforeAll } from "vitest";
import { getApps, initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";

process.env.FIRESTORE_EMULATOR_HOST = "localhost:8080";
process.env.FIREBASE_FIRESTORE_EMULATOR_ADDRESS = "localhost:8080";
process.env.FIREBASE_AUTH_EMULATOR_HOST = "localhost:9099";
process.env.FIREBASE_STORAGE_EMULATOR_HOST = "localhost:9199";
process.env.PUBSUB_EMULATOR_HOST = "localhost:8085";
process.env.GOOGLE_CLOUD_PROJECT = "demo-experimental";

/** initialize */
if (getApps().length === 0) {
  initializeApp({ projectId: "demo-experimental" });
}

const extractObjectfromBuffer = (raw: string) => {
  const splitBuffers = raw.toString().replace(/[\d]+[{]+/g, ",{");
  const formatted = splitBuffers.toString().substring(1);
  return JSON.parse(`[${formatted.toString()}]`);
};

const extName = "ext-firestore-bundle-builder-serve";
const domain = `http://localhost:5001/demo-experimental/us-central1/${extName}`;
const hostedDomain = `http://localhost:8081`;

const extUrl = (bundle: string) => `${domain}/bundles/${bundle}`;
const extHostedUrl = (bundle: string) => `${hostedDomain}/bundles/${bundle}`;

async function fetchBundle(url: string, headers?: Record<string, string>) {
  const res = await fetch(url, { headers });
  const text = await res.text();
  return { res, text };
}

async function waitForBundleReady(url: string, timeoutMs = 5000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const { res } = await fetchBundle(url);
    if (res.status !== 404) {
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error(`Timed out waiting for seeded bundle at ${url}`);
}

describe("functions", () => {
  beforeAll(async () => {
    const db = getFirestore();
    await Promise.all([
      db.collection("bundles").doc("with-server-cache").set({
        serverCache: 300,
      }),
      db.collection("bundles").doc("param-doc").set({
        docs: ["documents/$docId"],
        params: {
          docId: { type: "string", required: true },
        },
      }),
    ]);
    await Promise.all([
      waitForBundleReady(extUrl("with-server-cache")),
      waitForBundleReady(`${extUrl("param-doc")}?docId=document1`),
    ]);
  });

  it("successfully returns a bundle with queries, documents and params combined", async () => {
    const bundleName = "documents-queries-params";
    const { res, text: bundle } = await fetchBundle(extUrl(bundleName));
    expect(res.status).toEqual(200);

    const [metadata, documentMetadata, document] =
      extractObjectfromBuffer(bundle);

    /*** check metadata */
    expect(metadata.metadata.id).toEqual(bundleName);
    expect(metadata.metadata.totalDocuments).toEqual(2);

    /*** check document metadata */
    expect(documentMetadata.namedQuery.name).toEqual("example");

    /*** check document */
    expect(document.documentMetadata.queries[0]).toEqual("example");
  });

  it("successfully returns a bundle using a query with a collection", async () => {
    const bundleName = "query-with-a-collection";
    const { res, text: bundle } = await fetchBundle(extUrl(bundleName));
    expect(res.status).toEqual(200);

    const [metadata, documentMetadata, document] =
      extractObjectfromBuffer(bundle);

    /*** check metadata */
    expect(metadata.metadata.id).toEqual(bundleName);
    expect(metadata.metadata.totalDocuments).toEqual(2);

    /*** check document metadata */
    expect(documentMetadata.namedQuery.name).toEqual("example");

    /*** check document */
    expect(document.documentMetadata.queries[0]).toEqual("example");
  });

  it("successfully returns a bundle using a query with a collection and condition", async () => {
    const bundleName = "query-with-a-collection-and-condition";
    const { res, text: bundle } = await fetchBundle(extUrl(bundleName));
    expect(res.status).toEqual(200);

    const [metadata, documentMetadata, document] =
      extractObjectfromBuffer(bundle);

    /*** check metadata */
    expect(metadata.metadata.id).toEqual(bundleName);
    expect(metadata.metadata.totalDocuments).toEqual(1);

    /*** check document metadata */
    expect(documentMetadata.namedQuery.name).toEqual("example");

    /*** check document */
    expect(document.documentMetadata.queries[0]).toEqual("example");
  });

  it("successfully returns a bundle using a query with a collection and where clause", async () => {
    const bundleName = "query-with-a-collection-and-condition";
    const { res, text: bundle } = await fetchBundle(extUrl(bundleName));
    expect(res.status).toEqual(200);

    const [metadata, documentMetadata, document] =
      extractObjectfromBuffer(bundle);

    /*** check metadata */
    expect(metadata.metadata.id).toEqual(bundleName);
    expect(metadata.metadata.totalDocuments).toEqual(1);

    /*** check document metadata */
    expect(documentMetadata.namedQuery.name).toEqual("example");

    /*** check document */
    expect(document.documentMetadata.queries[0]).toEqual("example");
  });

  it.skip("successfully returns a bundle using a query with a collection and multiple where clauses", async () => {
    const bundleName = "query-with-a-collection-and-multiple-where-conditions";
    const { res, text: bundle } = await fetchBundle(extUrl(bundleName));
    expect(res.status).toEqual(200);

    const [metadata, documentMetadata, document] =
      extractObjectfromBuffer(bundle);

    /*** check metadata */
    expect(metadata.metadata.id).toEqual(bundleName);
    expect(metadata.metadata.totalDocuments).toEqual(1);

    /*** check document metadata */
    expect(documentMetadata.namedQuery.name).toEqual("example");

    /*** check document */
    expect(document.documentMetadata.queries[0]).toEqual("example");
  });

  it("successfully returns a bundle using a document", async () => {
    const bundleName = "single-document";
    const { res, text: bundle } = await fetchBundle(extUrl(bundleName));
    expect(res.status).toEqual(200);

    const [metadata, documentMetadata, document] =
      extractObjectfromBuffer(bundle);

    /*** check metadata */
    expect(metadata.metadata.id).toEqual(bundleName);
    expect(metadata.metadata.totalDocuments).toEqual(1);

    /*** check document metadata */
    expect(documentMetadata.documentMetadata.name).toEqual(
      "projects/demo-experimental/databases/(default)/documents/documents/document1"
    );

    /*** check document */
    expect(document.document.name).toEqual(
      "projects/demo-experimental/databases/(default)/documents/documents/document1"
    );
  });

  it("successfully returns a bundle using multiple documents", async () => {
    const bundleName = "multiple-documents";
    const { res, text: bundle } = await fetchBundle(extUrl(bundleName));
    expect(res.status).toEqual(200);

    const [metadata] = extractObjectfromBuffer(bundle);

    /*** check metadata */
    expect(metadata.metadata.id).toEqual(bundleName);
    expect(metadata.metadata.totalDocuments).toEqual(2);
  });

  it("successfully returns a bundle using params", async () => {
    const bundleName = "query-with-param";
    const url = extUrl(bundleName) + "?name=document2";
    const { res, text: bundle } = await fetchBundle(url);
    expect(res.status).toEqual(200);

    const [metadata, documentMetadata, document] =
      extractObjectfromBuffer(bundle);

    /*** check metadata */
    expect(metadata.metadata.id).toEqual(bundleName);
    expect(metadata.metadata.totalDocuments).toEqual(1);

    /*** check document metadata */
    expect(documentMetadata.namedQuery.name).toEqual("example");

    /*** check document */
    expect(document.documentMetadata.queries[0]).toEqual("example");
  });

  it("successfully returns a bundle using clientCache", async () => {
    const bundleName = "with-client-cache";
    const { res, text: bundle } = await fetchBundle(extUrl(bundleName));
    expect(res.status).toEqual(200);
    expect(res.headers.get("cache-control")).toContain("max-age=");

    const [metadata] = extractObjectfromBuffer(bundle);

    /*** check metadata */
    expect(metadata.metadata.id).toEqual(bundleName);
    expect(metadata.metadata.totalDocuments).toEqual(0);
  });

  it("successfully returns a bundle using serverCache", async () => {
    const bundleName = "with-server-cache";
    const { res, text: bundle } = await fetchBundle(extUrl(bundleName));
    expect(res.status).toEqual(200);
    expect(res.headers.get("cache-control")).toContain("s-maxage=");

    const [metadata] = extractObjectfromBuffer(bundle);

    /*** check metadata */
    expect(metadata.metadata.id).toEqual(bundleName);
    expect(metadata.metadata.totalDocuments).toEqual(0);
  });

  it.skip("successfully returns a bundle using fileCache", async () => {
    const bundleName = "with-file-cache";
    const { res, text: bundle } = await fetchBundle(extUrl(bundleName));
    expect(res.status).toEqual(200);

    const [metadata] = extractObjectfromBuffer(bundle);

    /*** check metadata */
    expect(metadata.metadata.id).toEqual(bundleName);
    expect(metadata.metadata.totalDocuments).toEqual(0);
  });

  // Hosting emulator rewrites target Functions emulator, not Extensions emulator functions.
  it.skip("successfully returns a request through a website hosted by Firebase", async () => {
    const bundleName = "documents-queries-params";
    const { res, text: bundle } = await fetchBundle(extHostedUrl(bundleName));
    expect(res.status).toEqual(200);

    const [metadata, documentMetadata, document] =
      extractObjectfromBuffer(bundle);

    /*** check metadata */
    expect(metadata.metadata.id).toEqual(bundleName);
    expect(metadata.metadata.totalDocuments).toEqual(2);

    /*** check document metadata */
    expect(documentMetadata.namedQuery.name).toEqual("example");

    /*** check document */
    expect(document.documentMetadata.queries[0]).toEqual("example");
  });

  it("serves gzip-compressed bundles when Accept-Encoding: gzip is requested", async () => {
    const bundleName = "single-document";
    const { res, text: bundle } = await fetchBundle(extUrl(bundleName), {
      "Accept-Encoding": "gzip",
    });
    expect(res.status).toEqual(200);
    expect(res.headers.get("content-encoding")).toEqual("gzip");

    const [metadata] = extractObjectfromBuffer(bundle);
    expect(metadata.metadata.id).toEqual(bundleName);
    expect(metadata.metadata.totalDocuments).toEqual(1);
  });

  it("serves a parameterized document path and rejects path injection with HTTP 400", async () => {
    const ok = await fetchBundle(`${extUrl("param-doc")}?docId=document1`);
    expect(ok.res.status).toEqual(200);
    const [metadata] = extractObjectfromBuffer(ok.text);
    expect(metadata.metadata.totalDocuments).toEqual(1);

    const slashInjection = await fetchBundle(
      `${extUrl("param-doc")}?docId=document1/private/secret`,
      { "Accept-Encoding": "gzip" }
    );
    expect(slashInjection.res.status).toEqual(400);
    expect(slashInjection.res.headers.get("content-encoding")).toBeNull();

    const arrayInjection = await fetchBundle(
      `${extUrl("param-doc")}?docId=document1&docId=document2`,
      { "Accept-Encoding": "gzip" }
    );
    expect(arrayInjection.res.status).toEqual(400);
    expect(arrayInjection.res.headers.get("content-encoding")).toBeNull();

    const dotTraversal = await fetchBundle(
      `${extUrl("param-doc")}?docId=..`,
      { "Accept-Encoding": "gzip" }
    );
    expect(dotTraversal.res.status).toEqual(400);
  });

  it("returns a 404 response without gzip header if an unknown bundle is provided", async () => {
    const bundleName = "unknown-bundle";
    const { res, text } = await fetchBundle(extUrl(bundleName), {
      "Accept-Encoding": "gzip",
    });
    expect(res.status).toEqual(404);
    expect(res.headers.get("content-encoding")).toBeNull();
    expect(text).toContain("Could not find bundle with ID unknown-bundle");
  });
});
