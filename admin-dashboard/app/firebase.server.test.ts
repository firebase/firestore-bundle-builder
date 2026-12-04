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

const {
  mockExistsSync,
  mockInitializeApp,
  mockGetApps,
  mockApplicationDefault,
  mockCollection,
  mockCollectionGet,
  mockDoc,
  mockDocGet,
  mockDocSet,
} = vi.hoisted(() => {
  const mockExistsSync = vi.fn();
  const mockInitializeApp = vi.fn();
  const mockGetApps = vi.fn(() => []);
  const mockApplicationDefault = vi.fn(() => ({ type: "adc" }));
  const mockCollectionGet = vi.fn();
  const mockDocGet = vi.fn();
  const mockDocSet = vi.fn();
  const mockDoc = vi.fn(() => ({
    get: mockDocGet,
    set: mockDocSet,
  }));
  const mockCollection = vi.fn(() => ({
    get: mockCollectionGet,
    doc: mockDoc,
  }));
  return {
    mockExistsSync,
    mockInitializeApp,
    mockGetApps,
    mockApplicationDefault,
    mockCollection,
    mockCollectionGet,
    mockDoc,
    mockDocGet,
    mockDocSet,
  };
});

vi.mock("node:fs", () => ({
  existsSync: mockExistsSync,
}));

vi.mock("firebase-admin/app", () => ({
  initializeApp: mockInitializeApp,
  getApps: mockGetApps,
  applicationDefault: mockApplicationDefault,
}));

vi.mock("firebase-admin/firestore", () => ({
  getFirestore: vi.fn(() => ({
    collection: mockCollection,
  })),
}));

describe("firebase.server", () => {
  const originalLoadEnvFile = process.loadEnvFile;

  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
    mockExistsSync.mockReturnValue(false);
    mockGetApps.mockReturnValue([]);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    process.loadEnvFile = originalLoadEnvFile;
  });

  it("loads .env via process.loadEnvFile when present and initializes firebase-admin", async () => {
    mockExistsSync.mockReturnValue(true);
    const loadEnvSpy = vi.fn(() => {
      process.env.PROJECT_ID = "env-file-project";
    });
    process.loadEnvFile = loadEnvSpy;
    vi.stubEnv("PROJECT_ID", undefined as unknown as string);
    delete process.env.PROJECT_ID;

    await import("./firebase.server");

    expect(mockExistsSync).toHaveBeenCalledWith(".env");
    expect(loadEnvSpy).toHaveBeenCalledWith(".env");
    expect(mockInitializeApp).toHaveBeenCalledWith({
      projectId: "env-file-project",
      credential: { type: "adc" },
    });
  });

  it("throws a clear error when PROJECT_ID is missing", async () => {
    vi.stubEnv("PROJECT_ID", undefined as unknown as string);
    delete process.env.PROJECT_ID;

    await expect(import("./firebase.server")).rejects.toThrow(
      "Missing PROJECT_ID environment variable"
    );
    expect(mockInitializeApp).not.toHaveBeenCalled();
  });

  it("reads, fetches, and creates bundles using configured collection path", async () => {
    vi.stubEnv("PROJECT_ID", "demo-project");
    vi.stubEnv("BUNDLESPEC_COLLECTION", "custom_bundles");

    const mod = await import("./firebase.server");

    mockCollectionGet.mockResolvedValue({
      docs: [
        { id: "b1", data: () => ({ clientCache: "60" }) },
        { id: "b2", data: () => ({ docs: ["items/a"] }) },
      ],
    });
    const all = await mod.getBundles();
    expect(mockCollection).toHaveBeenCalledWith("custom_bundles");
    expect(all).toEqual([
      { id: "b1", clientCache: "60" },
      { id: "b2", docs: ["items/a"] },
    ]);

    mockDocGet.mockResolvedValueOnce({
      exists: true,
      id: "b1",
      data: () => ({ clientCache: "60" }),
    });
    expect(await mod.getBundle("b1")).toEqual({ id: "b1", clientCache: "60" });

    mockDocGet.mockResolvedValueOnce({ exists: false });
    expect(await mod.getBundle("missing")).toBeNull();

    mockDocSet.mockResolvedValueOnce(undefined);
    await mod.createBundle("b3", { docs: ["items/c"] });
    expect(mockDoc).toHaveBeenCalledWith("b3");
    expect(mockDocSet).toHaveBeenCalledWith({ docs: ["items/c"] });
  });
});
