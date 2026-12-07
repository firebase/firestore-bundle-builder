/**
 * Copyright 2026 Google LLC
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

import { describe, it, expect, vi, beforeEach } from "vitest";
import { PassThrough, Readable } from "stream";
import { gunzipSync } from "zlib";
import { HttpsError } from "firebase-functions/v1/https";

const {
  state,
  mockCreateReadStream,
  mockCreateWriteStream,
  mockFile,
  mockBucket,
  mockBuild,
} = vi.hoisted(() => {
  const state: {
    snapshotCallback:
      | ((snap: { docs: Array<{ id: string; data: () => any }> }) => void)
      | null;
  } = { snapshotCallback: null };
  const mockCreateReadStream = vi.fn();
  const mockCreateWriteStream = vi.fn();
  const mockFile = vi.fn(() => ({
    createReadStream: mockCreateReadStream,
    createWriteStream: mockCreateWriteStream,
  }));
  const mockBucket = vi.fn(() => ({
    file: mockFile,
  }));
  const mockBuild = vi.fn();
  return {
    state,
    mockCreateReadStream,
    mockCreateWriteStream,
    mockFile,
    mockBucket,
    mockBuild,
  };
});

vi.mock("firebase-admin/app", () => ({
  initializeApp: vi.fn(),
}));

vi.mock("firebase-admin/firestore", () => ({
  getFirestore: vi.fn(() => ({
    collection: vi.fn(() => ({
      onSnapshot: vi.fn((cb: any) => {
        state.snapshotCallback = cb;
      }),
    })),
  })),
}));

vi.mock("@google-cloud/storage", () => ({
  Storage: class MockStorage {
    bucket = mockBucket;
  },
}));

vi.mock("../src/build_bundle", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../src/build_bundle")>();
  return {
    ...actual,
    build: (...args: any[]) => mockBuild(...args),
  };
});

import { serve } from "../src/index";

interface MockResponse {
  stream: PassThrough;
  statusCode: number;
  headers: Record<string, string>;
  body: Buffer;
  getHeader: (name: string) => string | undefined;
}

function invokeServe(opts: {
  path: string;
  query?: Record<string, any>;
  headers?: Record<string, string>;
}): Promise<MockResponse> {
  return new Promise((resolve, reject) => {
    const reqHeaders: Record<string, string> = {};
    for (const [k, v] of Object.entries(opts.headers || {})) {
      reqHeaders[k.toLowerCase()] = v;
    }

    const req: any = {
      path: opts.path,
      query: opts.query || {},
      headers: reqHeaders,
      get: (name: string) => reqHeaders[name.toLowerCase()],
    };

    const resHeaders: Record<string, string> = {};
    const out = new PassThrough();
    const chunks: Buffer[] = [];
    let statusCode = 200;
    let settled = false;

    const finish = () => {
      if (settled) return;
      settled = true;
      resolve({
        stream: out,
        statusCode,
        headers: resHeaders,
        body: Buffer.concat(chunks),
        getHeader: (name: string) => resHeaders[name.toLowerCase()],
      });
    };

    out.on("data", (chunk: Buffer) => chunks.push(Buffer.from(chunk)));
    out.on("end", finish);
    out.on("error", reject);

    const res: any = out;
    res.set = (name: string, value: string) => {
      resHeaders[name.toLowerCase()] = value;
      return res;
    };
    res.removeHeader = (name: string) => {
      delete resHeaders[name.toLowerCase()];
    };
    res.status = (code: number) => {
      statusCode = code;
      return res;
    };
    res.send = (payload: string | Buffer) => {
      if (payload !== undefined) {
        chunks.push(Buffer.isBuffer(payload) ? payload : Buffer.from(String(payload)));
      }
      out.end();
      return res;
    };

    Promise.resolve((serve as any)(req, res)).catch(reject);
  });
}

describe("serve HTTPS function", () => {
  it("queues requests arriving before initial snapshot until specsReady fires", async () => {
    vi.clearAllMocks();
    mockBuild.mockResolvedValue({
      build: () => Buffer.from("cold-start-bundle"),
    });

    const pendingResponse = invokeServe({ path: "/bundles/basic-bundle" });
    await Promise.resolve();

    if (!state.snapshotCallback) {
      throw new Error("onSnapshot callback was not registered");
    }
    state.snapshotCallback({
      docs: [
        {
          id: "basic-bundle",
          data: () => ({
            docs: ["items/item1"],
          }),
        },
      ],
    });

    const res = await pendingResponse;
    expect(res.statusCode).toBe(200);
    expect(res.body.toString()).toBe("cold-start-bundle");
  });

  describe("after initial snapshot", () => {
    beforeEach(() => {
      vi.clearAllMocks();
      if (!state.snapshotCallback) {
        throw new Error("onSnapshot callback was not registered");
      }
      state.snapshotCallback({
        docs: [
          {
            id: "basic-bundle",
            data: () => ({
              docs: ["items/item1"],
              clientCache: 120,
              serverCache: 300,
              params: {
                category: { type: "string" },
                tags: { type: "string-array" },
              },
            }),
          },
          {
            id: "cached-bundle",
            data: () => ({
              docs: ["items/item2"],
              fileCache: 600,
            }),
          },
        ],
      });
    });

    it("returns 404 without content-encoding when bundle ID does not exist", async () => {
      const res = await invokeServe({
        path: "/bundles/non-existent",
        headers: { "Accept-Encoding": "gzip" },
      });
      expect(res.statusCode).toBe(404);
      expect(res.getHeader("content-encoding")).toBeUndefined();
      expect(res.body.toString()).toContain("Could not find bundle with ID non-existent");
    });

    it("serves uncompressed bundle with cache-control headers and filtered query params", async () => {
      mockBuild.mockResolvedValue({
        build: () => Buffer.from("bundle-payload-plain"),
      });

      const res = await invokeServe({
        path: "/bundles/basic-bundle",
        query: {
          category: "books",
          tags: ["fiction", "scifi"],
          ignoredParam: "nope",
        },
      });

      expect(res.statusCode).toBe(200);
      expect(res.body.toString()).toBe("bundle-payload-plain");
      expect(res.getHeader("content-encoding")).toBeUndefined();
      expect(res.getHeader("cache-control")).toBe("public, max-age=120, s-maxage=300");
      expect(mockBuild).toHaveBeenCalledWith(
        expect.anything(),
        "basic-bundle",
        expect.objectContaining({ clientCache: 120, serverCache: 300 }),
        { category: "books", tags: ["fiction", "scifi"] }
      );
    });

    it("serves gzip-compressed bundle when Accept-Encoding includes gzip", async () => {
      mockBuild.mockResolvedValue({
        build: () => Buffer.from("bundle-payload-gzipped"),
      });

      const res = await invokeServe({
        path: "/bundles/basic-bundle",
        headers: { "Accept-Encoding": "br, gzip, deflate" },
      });

      expect(res.statusCode).toBe(200);
      expect(res.getHeader("content-encoding")).toBe("gzip");
      expect(gunzipSync(res.body).toString()).toBe("bundle-payload-gzipped");
    });

    it("streams from GCS on fileCache hit without decompressing for gzip clients", async () => {
      mockCreateReadStream.mockReturnValue(Readable.from([Buffer.from("cached-bytes")]));

      const res = await invokeServe({
        path: "/bundles/cached-bundle",
        headers: { "Accept-Encoding": "gzip" },
      });

      expect(res.statusCode).toBe(200);
      expect(res.getHeader("content-encoding")).toBe("gzip");
      expect(res.body.toString()).toBe("cached-bytes");
      expect(mockFile).toHaveBeenCalledWith("bundles/cached-bundle?");
      expect(mockCreateReadStream).toHaveBeenCalledWith({ decompress: false });
      expect(mockBuild).not.toHaveBeenCalled();
    });

    it("streams from GCS on fileCache hit with decompress=true for non-gzip clients", async () => {
      mockCreateReadStream.mockReturnValue(Readable.from([Buffer.from("cached-plain")]));

      const res = await invokeServe({
        path: "/bundles/cached-bundle",
      });

      expect(res.statusCode).toBe(200);
      expect(res.getHeader("content-encoding")).toBeUndefined();
      expect(res.body.toString()).toBe("cached-plain");
      expect(mockCreateReadStream).toHaveBeenCalledWith({ decompress: true });
      expect(mockBuild).not.toHaveBeenCalled();
    });

    // Note: Real @google-cloud/storage File#createReadStream() emits async 'error'
    // events rather than throwing synchronously; this specifically covers the
    // synchronous-throw fallback in fileCacheStream() and the GCS write path.
    it("writes gzipped bundle to GCS when fileCacheStream falls back to build", async () => {
      mockCreateReadStream.mockImplementation(() => {
        throw Object.assign(new Error("Not Found"), { code: 404 });
      });
      const gcsWriteStream = new PassThrough();
      const gcsChunks: Buffer[] = [];
      gcsWriteStream.on("data", (chunk: Buffer) => gcsChunks.push(Buffer.from(chunk)));
      mockCreateWriteStream.mockReturnValue(gcsWriteStream);

      mockBuild.mockResolvedValue({
        build: () => Buffer.from("fresh-cached-payload"),
      });

      const res = await invokeServe({ path: "/bundles/cached-bundle" });
      await new Promise<void>((resolve) => {
        if (gcsWriteStream.writableEnded) {
          resolve();
        } else {
          gcsWriteStream.once("finish", () => resolve());
        }
      });

      expect(res.statusCode).toBe(200);
      expect(res.body.toString()).toBe("fresh-cached-payload");
      expect(mockCreateWriteStream).toHaveBeenCalledWith({
        metadata: { contentEncoding: "gzip" },
      });
      expect(gunzipSync(Buffer.concat(gcsChunks)).toString()).toBe("fresh-cached-payload");
    });

    it("returns 400 and strips content-encoding and cache-control headers on HttpsError", async () => {
      mockBuild.mockRejectedValue(
        new HttpsError("invalid-argument", "Only a single path parameter is allowed")
      );

      const res = await invokeServe({
        path: "/bundles/basic-bundle",
        headers: { "Accept-Encoding": "gzip" },
      });

      expect(res.statusCode).toBe(400);
      expect(res.getHeader("content-encoding")).toBeUndefined();
      expect(res.getHeader("cache-control")).toBeUndefined();
      expect(res.body.toString()).toBe("Only a single path parameter is allowed");
    });

    it("returns 500 and strips headers on unexpected errors", async () => {
      mockBuild.mockRejectedValue(new Error("Firestore unavailable"));

      const res = await invokeServe({
        path: "/bundles/basic-bundle",
        headers: { "Accept-Encoding": "gzip" },
      });

      expect(res.statusCode).toBe(500);
      expect(res.getHeader("content-encoding")).toBeUndefined();
      expect(res.getHeader("cache-control")).toBeUndefined();
      expect(res.body.toString()).toBe("Firestore unavailable");
    });
  });
});
