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

import { firestore } from "firebase-admin";
import {
  BundleBuilder,
  Firestore,
  Query,
  Timestamp,
  WhereFilterOp,
} from "@google-cloud/firestore";
import { HttpsError } from "firebase-functions/v1/https";
import * as logger from "firebase-functions/logger";

/**
 * Specification of a condition associated to a Firestore query.
 */
export interface QueryConditionSpec {
  where?: [string, WhereFilterOp, any];
  orderBy?: [string, ("asc" | "desc")?];
  limit?: unknown;
  limitToLast?: unknown;
  offset?: unknown;
  startAt?: unknown;
  startAfter?: unknown;
  endAt?: unknown;
  endBefore?: unknown;
}

export interface ParamsSpec {
  [name: string]: ParamSpec;
}

export interface ParamSpec {
  type?:
  | "string"
  | "integer"
  | "float"
  | "boolean"
  | "string-array"
  | "integer-array"
  | "float-array";
  required?: boolean;
}

export interface ParamValues {
  [key: string]: any;
}

export interface QuerySpec {
  collection: string;
  collectionGroupQuery?: boolean;
  conditions?: QueryConditionSpec[];
}

/**
 * Returns the parameterized result for the given `value`.
 *
 * If `value` is a parameter, and it could find proper parameter specification
 * and value for the parameter, it will return the parameter value.
 *
 * Otherwise, it simply return the `value` itself.
 *
 * If `value` is a parameter, the spec's `required` is true and it cannot find
 * the value, it will throw an error.
 */
export function parameterize(
  value: any,
  params: ParamsSpec,
  paramValues: { [key: string]: any }
): any {
  if (typeof value !== "string" || !value.startsWith("$")) {
    return value;
  }

  for (const p in params) {
    if (value === "$" + p) {
      const pOpts = params[p];
      if (pOpts.required && typeof paramValues[p] === "undefined") {
        throw new Error(`Required param '${p}' was missing.`);
      }

      switch (pOpts.type || "string") {
        case "integer":
          return parseInt(paramValues[p], 10);
        case "float":
          return parseFloat(paramValues[p]);
        case "boolean":
          return paramValues[p] === "true";
        case "integer-array":
          return (paramValues[p] as Array<string>).map((s) => parseInt(s));
        case "float-array":
          return (paramValues[p] as Array<string>).map((s) => parseFloat(s));
        case "string":
          return paramValues[p];
        case "string-array":
          return paramValues[p];
      }
    }
  }

  return value;
}

function validatePathSegmentValue(
  val: unknown,
  path: string,
  part: string
): string {
  if (
    typeof val !== "string" &&
    !(typeof val === "number" && Number.isFinite(val)) &&
    typeof val !== "boolean"
  ) {
    let invalidDesc: string;
    if (val === null) {
      invalidDesc = "null";
    } else if (Array.isArray(val)) {
      invalidDesc = "array";
    } else if (typeof val === "number") {
      invalidDesc = `non-finite number (${val})`;
    } else {
      invalidDesc = typeof val;
    }
    logger.error(
      `Rejecting resolution of path ${path} because ${part} resolved to an invalid value (${invalidDesc}). ` +
        "This may be a sign that an attacker is trying to access a document or subcollection to which they are not permitted."
    );
    throw new HttpsError(
      "invalid-argument",
      `Invalid argument provided for ${part}`
    );
  }

  const segment = String(val);

  if (segment.includes("/")) {
    // Note, details for internal messages are discarded for security purposes
    logger.error(
      `Rejecting resolution of path ${path} because ${part} included a '/'. ` +
        "This may be a sign that an attacker is trying to access a subcollection to which they are not permitted."
    );
    throw new HttpsError(
      "invalid-argument",
      "Only a single path parameter is allowed"
    );
  }

  // Defensive programming: reject empty segments and reserved dot segments ("." / "..")
  // so callers cannot collapse segments (e.g. via omitted/empty values) or attempt
  // relative path traversal.
  if (segment === "" || segment === "." || segment === "..") {
    logger.error(
      `Rejecting resolution of path ${path} because ${part} was assigned an invalid path segment. ` +
        "This may be a sign that an attacker is trying to access a document to which they are not permitted."
    );
    throw new HttpsError(
      "invalid-argument",
      `Invalid argument provided for ${part}`
    );
  }

  return segment;
}

export function parameterizePath(
  path: string,
  params: ParamsSpec,
  paramValues: { [key: string]: any }
): string {
  return path
    .split("/")
    .map((part) => {
      if (part.startsWith("$")) {
        const paramName = part.slice(1);
        if (Object.prototype.hasOwnProperty.call(params, paramName)) {
          const pType = params[paramName]?.type || "string";
          if (pType === "integer-array" || pType === "float-array") {
            logger.error(
              `Rejecting resolution of path ${path} because ${part} uses non-scalar parameter type ${pType}.`
            );
            throw new HttpsError(
              "invalid-argument",
              `Invalid argument provided for ${part}`
            );
          }
          const rawVal =
            paramValues !== null &&
            paramValues !== undefined &&
            Object.prototype.hasOwnProperty.call(paramValues, paramName)
              ? paramValues[paramName]
              : undefined;
          validatePathSegmentValue(rawVal, path, part);
        }
      }

      const val = parameterize(part, params, paramValues);
      return validatePathSegmentValue(val, path, part);
    })
    .join("/");
}

export interface BundleSpec {
  /**
   * Full path of documents to add to the bundle.
   */
  docs?: string[];
  /**
   * Queries and associated names to add to the bundle.
   */
  queries?: {
    [queryName: string]: QuerySpec;
  };
  /**
   * Parameter values to build the bundle.
   */
  params?: ParamsSpec;
  /**
   * How long to keep the bundle in client's cache, in seconds.
   *
   * Leaving it undefined will disable client side cache.
   */
  clientCache?: number;
  /**
   * How long to keep the bundle in Hosting's CDN cache, in seconds.
   *
   * Leaving it undefined will disable server side cache.
   */
  serverCache?: number;
  /**
   * If specified, the built bundle will be saved to GCS, and keep alive for
   * the specified number of seconds.
   */
  fileCache?: number;
}

/**
 * Builds a Firestore `BundleBuilder`, for the given bundle ID and associated
 * bundle spec, along with parameter values passed by the client via http request's
 * query parameters.
 */
export async function build(
  db: Firestore,
  bundleId: string,
  bundleSpec: BundleSpec,
  paramValues: { [key: string]: any }
): Promise<BundleBuilder> {
  const bundle = db.bundle(bundleId);
  const promises: Promise<void>[] = [];

  const docs = bundleSpec.docs || [];
  for (const docName of docs) {
    const resolvedDocName = parameterizePath(
      docName,
      bundleSpec.params || {},
      paramValues
    );
    console.debug("bundle.add [doc]:", resolvedDocName);
    promises.push(
      db
        .doc(resolvedDocName)
        .get()
        .then((snap) => {
          bundle.add(snap);
        })
    );
  }

  const queries = bundleSpec.queries || {};
  for (const qName in queries) {
    console.debug("bundle.add [query]:", qName);
    promises.push(
      buildQuery(db, queries[qName], bundleSpec.params || {}, paramValues)
        .get()
        .then((snap) => {
          bundle.add(qName, snap);
        })
    );
  }

  await Promise.all(promises);

  return bundle;
}

// Exports for testing purpose only.
export function buildQuery(
  db: Firestore,
  qSpec: QuerySpec,
  params: ParamsSpec,
  paramValues: ParamValues
): Query {
  const parameterizedPath = parameterizePath(
    qSpec.collection,
    params,
    paramValues
  );
  let result: Query = !!qSpec.collectionGroupQuery
    ? db.collectionGroup(parameterizedPath)
    : db.collection(parameterizedPath);

  (qSpec.conditions || []).forEach((c) => {
    result = handleCondition(result, c, params, paramValues);
  });

  return result;
}

function handleCondition(
  ref: firestore.Query,
  c: QueryConditionSpec,
  params: ParamsSpec,
  paramValues: { [key: string]: string }
): firestore.Query {
  if (Object.keys(c).length !== 1) {
    throw new Error(
      `Query 'conditions' may only have one key each. Found: ${JSON.stringify(
        Object.keys(c)
      )}`
    );
  }
  if (c.where) {
    console.debug(
      `.where('${parameterize(c.where[0], params, paramValues)}','${c.where[1]
      }','${parameterize(c.where[2], params, paramValues)}')`
    );
    let value = parameterize(c.where[2], params, paramValues);
    switch (c.where[1]) {
      case "array-contains-any":
      case "in":
      case "not-in": {
        if (typeof value === "string") {
          value = value.split(",").map((v) => {
            const maybeNumber = parseFloat(v);
            if (!isNaN(maybeNumber)) {
              return maybeNumber;
            }

            if (
              (v.startsWith(`"`) && v.endsWith(`"`)) ||
              (v.startsWith(`'`) && v.endsWith(`'`))
            ) {
              // Remove first and last character
              return v.substring(1, v.length - 1);
            }

            return v;
          });
        }
        break;
      }
    }

    return ref.where(
      parameterize(c.where[0], params, paramValues),
      c.where[1],
      value
    );
  } else if (c.orderBy) {
    return ref.orderBy(
      parameterize(c.orderBy[0], params, paramValues),
      parameterize(c.orderBy[1], params, paramValues)
    );
  } else if (c.limit) {
    return ref.limit(parameterize(c.limit, params, paramValues));
  } else if (c.limitToLast) {
    return ref.limitToLast(parameterize(c.limitToLast, params, paramValues));
  } else if (c.offset) {
    return ref.offset(parameterize(c.offset, params, paramValues));
  } else if (c.startAt) {
    return ref.startAt(parameterize(c.startAt, params, paramValues));
  } else if (c.startAfter) {
    return ref.startAfter(parameterize(c.startAfter, params, paramValues));
  } else if (c.endAt) {
    return ref.endAt(parameterize(c.endAt, params, paramValues));
  } else if (c.endBefore) {
    return ref.endBefore(parameterize(c.endBefore, params, paramValues));
  }

  return ref;
}
