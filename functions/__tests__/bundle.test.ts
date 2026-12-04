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

import { describe, it, expect, beforeEach } from "vitest";
import {
  build,
  buildQuery,
  ParamsSpec,
  parameterizePath,
} from "../src/build_bundle";

import { HttpsError } from "firebase-functions/v1/https";
import { getApps, initializeApp } from "firebase-admin/app";
import { getFirestore, Firestore, Query } from "firebase-admin/firestore";

describe("buildQuery", () => {
  let db: Firestore;
  beforeEach(() => {
    if (getApps().length === 0) {
      initializeApp({ projectId: "demo-experimental" });
    }
    db = getFirestore();
  });

  it("should build expected queries", () => {
    const queries: [Query, Query][] = [
      [
        buildQuery(db, { collection: "test-coll", conditions: [] }, {}, {}),
        db.collection("test-coll") as Query,
      ],
      [
        buildQuery(
          db,
          {
            collection: "test-coll",
            conditions: [],
            collectionGroupQuery: true,
          },
          {},
          {}
        ),
        db.collectionGroup("test-coll") as Query,
      ],
      [
        buildQuery(
          db,
          {
            collection: "test-coll",
            conditions: [
              { offset: 199 },
              { limit: 10 },
              { where: ["field1", "!=", 123.9] },
              { orderBy: ["field1"] },
            ],
          },
          {},
          {}
        ),
        db
          .collection("test-coll")
          .where("field1", "!=", 123.9)
          .orderBy("field1")
          .limit(10)
          .offset(199),
      ],
      [
        buildQuery(
          db,
          {
            collection: "test-coll/doc-a/coll-ab",
            conditions: [
              { where: ["field1", "in", ["a", "d", "e"]] },
              { orderBy: ["field1", "desc"] },
              { startAt: "a" },
              { endBefore: "f" },
              { limitToLast: 10 },
            ],
          },
          {},
          {}
        ),
        db
          .collection("test-coll")
          .doc("doc-a")
          .collection("coll-ab")
          .where("field1", "in", ["a", "d", "e"])
          .orderBy("field1", "desc")
          .limitToLast(10)
          .startAt("a")
          .endBefore("f"),
      ],
      [
        buildQuery(
          db,
          {
            collection: "test-coll/doc-a/coll-ab",
            conditions: [
              { where: ["$field", "array-contains", "$contains"] },
              { orderBy: ["$field"] },
              { limitToLast: "$limit" },
            ],
          },
          {
            field: { type: "string", required: true },
            limit: { type: "integer" },
            contains: { type: "string-array" },
          },
          {
            field: "field1",
            limit: 10,
            contains: ["a", "d", "e"],
          }
        ),
        db
          .collection("test-coll")
          .doc("doc-a")
          .collection("coll-ab")
          .where("field1", "array-contains", ["a", "d", "e"])
          .orderBy("field1")
          .limitToLast(10),
      ],
      [
        buildQuery(
          db,
          {
            collection: "test-coll",
            conditions: [
              { where: ["$field", "!=", "$value"] },
              { where: ["$otherField", "==", "$floatValue"] },
              { orderBy: ["$field"] },
            ],
          },
          {
            field: { type: "string", required: true },
            otherField: { type: "string" },
            floatValue: { type: "float" },
            value: { type: "boolean" },
          },
          {
            field: "field1",
            otherField: "otherField",
            floatValue: 3.0,
            value: false,
          }
        ),
        db
          .collection("test-coll")
          .where("field1", "!=", false)
          .where("otherField", "==", 3.0)
          .orderBy("field1"),
      ],
    ];

    for (const [actual, expected] of queries) {
      // Comparing queries in serialized form, the built-in `isEqual` method compares
      // functions, and will mistakenly return false.
      expect(JSON.stringify(actual)).toEqual(JSON.stringify(expected));
    }
  });

  it("should reject array query parameters in collection and collectionGroup queries", () => {
    const colSpec: ParamsSpec = { id: { type: "string" } };
    expectInvalidArgumentError(() =>
      buildQuery(
        db,
        { collection: "public/$id/items" },
        colSpec,
        { id: ["welcome/private/secret"] }
      )
    );

    expectInvalidArgumentError(() =>
      buildQuery(
        db,
        { collection: "$id", collectionGroupQuery: true },
        colSpec,
        { id: [""] }
      )
    );
  });
});

function expectInvalidArgumentError(fn: () => unknown, message?: string) {
  let caught: unknown;
  try {
    fn();
  } catch (err) {
    caught = err;
  }
  expect(caught).toBeInstanceOf(HttpsError);
  expect((caught as HttpsError).code).toEqual("invalid-argument");
  if (message) {
    expect((caught as HttpsError).message).toEqual(message);
  }
}

async function expectInvalidArgumentRejection(
  promise: Promise<unknown>,
  message?: string
) {
  let caught: unknown;
  try {
    await promise;
  } catch (err) {
    caught = err;
  }
  expect(caught).toBeInstanceOf(HttpsError);
  expect((caught as HttpsError).code).toEqual("invalid-argument");
  if (message) {
    expect((caught as HttpsError).message).toEqual(message);
  }
}

describe("build", () => {
  let db: Firestore;
  beforeEach(() => {
    if (getApps().length === 0) {
      initializeApp({ projectId: "demo-experimental" });
    }
    db = getFirestore();
  });

  it("should reject array query parameters in document paths", async () => {
    await expectInvalidArgumentRejection(
      build(
        db,
        "test-bundle",
        {
          docs: ["bundles-public/$id"],
          params: { id: { type: "string-array" } },
        },
        { id: ["welcome/private/secret"] }
      )
    );

    await expectInvalidArgumentRejection(
      build(
        db,
        "test-bundle",
        {
          docs: ["$tenant/users/admin/$doc"],
          params: {
            tenant: { type: "string" },
            doc: { type: "string" },
          },
        },
        { tenant: [""], doc: [""] }
      )
    );
  });
});

describe("parameterizePath", () => {
  const userSpec = {
    UID: { type: "string" },
    FRIEND: { type: "string" },
  } satisfies ParamsSpec;

  const allParamTypes: Array<NonNullable<ParamsSpec[string]["type"]>> = [
    "string",
    "string-array",
    "integer",
    "float",
    "boolean",
    "integer-array",
    "float-array",
  ];

  it("should allow valid values", () => {
    expect(
      parameterizePath("users/$UID/friends/$FRIEND", userSpec, {
        UID: "user1",
        FRIEND: "friend1",
      })
    ).toEqual("users/user1/friends/friend1");

    expect(
      parameterizePath(
        "stores/$city/products",
        { city: { type: "string", required: true } },
        { city: "austin" }
      )
    ).toEqual("stores/austin/products");
  });

  it("should allow valid string segments containing dots that are not '.' or '..'", () => {
    expect(
      parameterizePath(
        "releases/$version/items/$item",
        { version: { type: "string" }, item: { type: "string" } },
        { version: "v1.2.3", item: "..prefixed" }
      )
    ).toEqual("releases/v1.2.3/items/..prefixed");
  });

  it("should allow finite numeric and boolean path parameters for backwards compatibility", () => {
    const spec: ParamsSpec = {
      orderId: { type: "integer" },
      shard: { type: "integer" },
      version: { type: "float" },
      active: { type: "boolean" },
      archived: { type: "boolean" },
    };
    expect(
      parameterizePath(
        "orders/$orderId/shards/$shard/v/$version/active/$active/archived/$archived",
        spec,
        {
          orderId: "42",
          shard: "0",
          version: "3.14",
          active: "true",
          archived: "false",
        }
      )
    ).toEqual("orders/42/shards/0/v/3.14/active/true/archived/false");
  });

  it("should allow a single string value even when param is declared as string-array", () => {
    expect(
      parameterizePath(
        "bundles-public/$id",
        { id: { type: "string-array" } },
        { id: "welcome" }
      )
    ).toEqual("bundles-public/welcome");
  });

  it("should prohibit path injection when parameter values contain forward slashes", () => {
    expectInvalidArgumentError(
      () =>
        parameterizePath("users/$UID", userSpec, {
          UID: "user/private/data",
        }),
      "Only a single path parameter is allowed"
    );

    expectInvalidArgumentError(
      () =>
        parameterizePath(
          "stores/$city/products",
          { city: { type: "string", required: true } },
          { city: "austin/private/salaries" }
        ),
      "Only a single path parameter is allowed"
    );

    for (const [type, badVal] of [
      ["integer", "42/private/secret"],
      ["float", "3.14/private/secret"],
      ["boolean", "true/private/secret"],
    ] as const) {
      expectInvalidArgumentError(
        () =>
          parameterizePath("items/$id", { id: { type } }, { id: badVal }),
        "Only a single path parameter is allowed"
      );
    }
  });

  it("should reject array-typed query parameters across all ParamSpec types", () => {
    for (const type of allParamTypes) {
      const spec: ParamsSpec = { id: { type } };

      expectInvalidArgumentError(() =>
        parameterizePath("bundles-public/$id", spec, {
          id: ["welcome/private/secret"],
        })
      );

      expectInvalidArgumentError(() =>
        parameterizePath("bundles-public/$id", spec, {
          id: ["42/private/secret"],
        })
      );

      expectInvalidArgumentError(() =>
        parameterizePath("bundles-public/$id", spec, {
          id: ["first", "second"],
        })
      );
    }
  });

  it("should reject empty arrays and arrays of empty strings including on boundary segments", () => {
    const spec: ParamsSpec = {
      tenant: { type: "string" },
      doc: { type: "string" },
    };

    for (const badVal of [[], [""], [[""]]]) {
      expectInvalidArgumentError(() =>
        parameterizePath("$tenant/users/admin/$doc", spec, {
          tenant: badVal,
          doc: badVal,
        })
      );
    }
  });

  it("should reject object-typed query parameters without throwing TypeError across all ParamSpec types", () => {
    const nullProto = Object.assign(Object.create(null), { key: "val" });
    const badObjects = [
      { nested: "welcome/private/secret" },
      { toString: "welcome/private/secret" },
      { valueOf: "welcome/private/secret" },
      nullProto,
    ];

    for (const type of allParamTypes) {
      const spec: ParamsSpec = { id: { type } };
      for (const badObj of badObjects) {
        expectInvalidArgumentError(() =>
          parameterizePath("bundles-public/$id", spec, { id: badObj })
        );
      }
    }
  });

  it("should reject integer-array and float-array path parameters even with scalar values", () => {
    for (const type of ["integer-array", "float-array"] as const) {
      expectInvalidArgumentError(() =>
        parameterizePath("items/$id", { id: { type } }, { id: "42" })
      );
    }
  });

  it("should reject reserved dot segments '.' and '..'", () => {
    const spec: ParamsSpec = { id: { type: "string" } };

    expectInvalidArgumentError(() =>
      parameterizePath("users/$id/profile/public", spec, { id: "." })
    );

    expectInvalidArgumentError(() =>
      parameterizePath("users/$id/profile/public", spec, { id: ".." })
    );
  });

  it("should reject omitted, empty, null, undefined, prototype, NaN, and non-finite values", () => {
    expectInvalidArgumentError(() =>
      parameterizePath("users/$UID/friends/$FRIEND", userSpec, {})
    );

    for (const type of allParamTypes) {
      const spec: ParamsSpec = { id: { type } };
      expectInvalidArgumentError(() =>
        parameterizePath("items/$id", spec, {})
      );
      expectInvalidArgumentError(() =>
        parameterizePath("items/$id", spec, { id: "" })
      );
      expectInvalidArgumentError(() =>
        parameterizePath("items/$id", spec, { id: null })
      );
      expectInvalidArgumentError(() =>
        parameterizePath("items/$id", spec, { id: undefined })
      );
    }

    const toStringSpec: ParamsSpec = {
      toString: { type: "string" as const },
    };
    expectInvalidArgumentError(() =>
      parameterizePath("items/$toString", toStringSpec, {})
    );

    expectInvalidArgumentError(() =>
      parameterizePath(
        "orders/$orderId",
        { orderId: { type: "integer" } },
        { orderId: "not-a-number" }
      )
    );

    expectInvalidArgumentError(() =>
      parameterizePath(
        "metrics/$val",
        { val: { type: "float" } },
        { val: "Infinity" }
      )
    );

    expectInvalidArgumentError(() =>
      parameterizePath(
        "metrics/$val",
        { val: { type: "float" } },
        { val: "-Infinity" }
      )
    );
  });
});

