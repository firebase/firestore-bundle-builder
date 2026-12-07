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

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { Timestamp } from "firebase-admin/firestore";
import qs from "qs";

const { mockGetBundle, mockCreateBundle, mockGetBundles } = vi.hoisted(() => ({
  mockGetBundle: vi.fn(),
  mockCreateBundle: vi.fn(),
  mockGetBundles: vi.fn(),
}));

vi.mock("~/firebase.server", () => ({
  getBundle: mockGetBundle,
  createBundle: mockCreateBundle,
  getBundles: mockGetBundles,
}));

import { action } from "./create";
import { loader } from "./index";

describe("admin-dashboard routes", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("index loader returns plain serializable bundle IDs even when docs include Firestore Timestamps", async () => {
    vi.stubEnv("PROJECT_ID", "demo-experimental");
    vi.stubEnv("BUNDLESPEC_COLLECTION", "custom_bundles");
    mockGetBundles.mockResolvedValue([
      { id: "catalog", notBefore: Timestamp.now() },
      { id: "featured", clientCache: "300" },
    ]);

    const data = await loader();
    expect(data).toEqual({
      bundles: [{ id: "catalog" }, { id: "featured" }],
      projectId: "demo-experimental",
      bundlesCollectionPath: "custom_bundles",
    });
    for (const bundle of data.bundles) {
      expect(Object.getPrototypeOf(bundle)).toBe(Object.prototype);
    }
  });

  it("index loader falls back to empty projectId and 'bundles' collection when env vars are unset", async () => {
    vi.stubEnv("PROJECT_ID", undefined as unknown as string);
    vi.stubEnv("BUNDLESPEC_COLLECTION", "");
    delete process.env.PROJECT_ID;
    delete process.env.BUNDLESPEC_COLLECTION;
    mockGetBundles.mockResolvedValue([]);

    const data = await loader();
    expect(data).toEqual({
      bundles: [],
      projectId: "",
      bundlesCollectionPath: "bundles",
    });
  });

  it("create action returns error when bundle ID already exists", async () => {
    mockGetBundle.mockResolvedValue({ id: "existing-bundle" });
    const body = qs.stringify({ id: "existing-bundle", clientCache: "300" });
    const request = new Request("http://localhost:3000/create", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body,
    });

    const result = await action({ request, params: {}, context: {} } as any);
    expect(mockCreateBundle).not.toHaveBeenCalled();
    expect(result).toEqual(
      expect.objectContaining({
        errors: { id: "Bundle with that ID already exists!" },
      })
    );
  });

  it("create action parses docs, params, and query conditions then redirects", async () => {
    mockGetBundle.mockResolvedValue(null);
    mockCreateBundle.mockResolvedValue(undefined);

    const body = qs.stringify({
      id: "products-bundle",
      clientCache: "120",
      serverCache: "600",
      fileCache: "",
      docs: "products/coffee,products/tea",
      params: [
        { name: "category", required: "true", type: "string" },
        { name: "maxPrice", required: "false", type: "float" },
      ],
      query: [
        {
          id: "by-category",
          collection: "products",
          condition: [
            { type: "where", field: "category", op: "==", value: "$category" },
            { type: "orderBy", value: "price", direction: "asc" },
            { type: "limit", value: "25" },
            { type: "startAt", value: "a" },
          ],
        },
      ],
    });

    const request = new Request("http://localhost:3000/create", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body,
    });

    const response = (await action({
      request,
      params: {},
      context: {},
    } as any)) as Response;

    expect(response).toBeInstanceOf(Response);
    expect(response.status).toBe(302);
    expect(response.headers.get("Location")).toBe("/");
    expect(mockCreateBundle).toHaveBeenCalledWith("products-bundle", {
      clientCache: "120",
      serverCache: "600",
      fileCache: null,
      docs: ["products/coffee", "products/tea"],
      params: {
        category: { required: true, type: "string" },
        maxPrice: { required: false, type: "float" },
      },
      queries: {
        "by-category": {
          collection: "products",
          conditions: [
            { where: ["category", "==", "$category"] },
            { orderBy: ["price", "asc"] },
            { limit: 25 },
            { startAt: "a" },
          ],
        },
      },
    });
  });
});
