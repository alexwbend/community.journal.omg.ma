// JSON:API 1.1 (https://jsonapi.org/format/) plumbing shared by the api's resources: documents, errors,
// and the query parameters of collections (filter[...], page[...], sort).
import express from "express";

export const JSONAPI_MEDIA_TYPE = "application/vnd.api+json";
export const DEFAULT_SIZE = 20;
export const MAX_SIZE = 100;

export class ApiError extends Error {
    constructor(
        readonly status: number,
        readonly title: string,
        detail: string,
        readonly source?: { parameter: string },
    ) {
        super(detail);
    }
}

export const badParameter = (parameter: string, detail: string) =>
    new ApiError(400, "Invalid query parameter", detail, { parameter });

export function send(response: express.Response, document: object, status = 200) {
    response.status(status).type(JSONAPI_MEDIA_TYPE).send(JSON.stringify({ jsonapi: { version: "1.1" }, ...document }));
}

export function fail(response: express.Response, error: unknown) {
    const known = error instanceof ApiError;
    if (!known) console.error(error);
    send(
        response,
        {
            errors: [
                {
                    status: String(known ? error.status : 500),
                    title: known ? error.title : "Internal server error",
                    detail: known ? error.message : "The request could not be processed.",
                    ...(known && error.source ? { source: error.source } : {}),
                },
            ],
        },
        known ? error.status : 500,
    );
}

export function handler(
    action: (request: express.Request, response: express.Response) => Promise<void>,
): express.RequestHandler {
    return (request, response) => {
        action(request, response).catch((error) => fail(response, error));
    };
}

// `request.query` is parsed by the "extended" query parser (index.ts): filter[x]=y is { filter: { x: "y" } }.
export function group(query: express.Request["query"], name: string, allowed: readonly string[]): Record<string, string> {
    const value = query[name];
    if (value === undefined) return {};
    if (typeof value !== "object" || Array.isArray(value)) throw badParameter(name, `${name} takes members: ${name}[member]=value.`);
    const result: Record<string, string> = {};
    for (const [member, entry] of Object.entries(value as Record<string, unknown>)) {
        if (!allowed.includes(member)) throw badParameter(`${name}[${member}]`, `Unknown ${name} member "${member}"; expected one of: ${allowed.join(", ")}.`);
        if (typeof entry !== "string") throw badParameter(`${name}[${member}]`, `${name}[${member}] takes a single value.`);
        result[member] = entry;
    }
    return result;
}

export function list<T extends string>(parameter: string, value: string, allowed: readonly T[]): T[] {
    const values = value.split(",").map((entry) => entry.trim());
    for (const entry of values) {
        if (!(allowed as readonly string[]).includes(entry)) {
            throw badParameter(parameter, `Invalid value "${entry}"; expected one of: ${allowed.join(", ")}.`);
        }
    }
    return [...new Set(values)] as T[];
}

export function integer(parameter: string, value: string | undefined, fallback: number, max = Number.MAX_SAFE_INTEGER): number {
    if (value === undefined) return fallback;
    const number = Number(value);
    if (!/^\d+$/.test(value) || number < 1 || number > max) {
        throw badParameter(parameter, `${parameter} must be an integer from 1 to ${max === Number.MAX_SAFE_INTEGER ? "the last page" : max}.`);
    }
    return number;
}

// The query string of a collection link, keeping the other parameters as the client sent them.
export function link(collection: string, query: express.Request["query"], number: number): string {
    const pairs: string[] = [];
    for (const [name, value] of Object.entries(query)) {
        if (name === "page") continue;
        if (typeof value === "string") pairs.push(`${name}=${encodeURIComponent(value).replace(/%2C/g, ",")}`);
        else if (value && typeof value === "object") {
            for (const [member, entry] of Object.entries(value as Record<string, unknown>)) {
                pairs.push(`${name}[${member}]=${encodeURIComponent(String(entry)).replace(/%2C/g, ",")}`);
            }
        }
    }
    const size = (query.page as Record<string, string> | undefined)?.size;
    if (size !== undefined) pairs.push(`page[size]=${encodeURIComponent(size)}`);
    pairs.push(`page[number]=${number}`);
    return `${collection}?${pairs.join("&")}`;
}

// `sort=-date,number` as [field, direction] pairs; `fallback` when the parameter is absent.
export function sorting<T extends string>(query: express.Request["query"], allowed: readonly T[], fallback: string): [T, "asc" | "desc"][] {
    if (query.sort !== undefined && typeof query.sort !== "string") throw badParameter("sort", "sort takes a single comma-separated value.");
    return (typeof query.sort === "string" ? query.sort : fallback).split(",").map((entry) => {
        const field = entry.startsWith("-") ? entry.slice(1) : entry;
        if (!(allowed as readonly string[]).includes(field)) {
            throw badParameter("sort", `Unknown sort field "${field}"; expected ${allowed.join(", ")}, optionally prefixed by "-".`);
        }
        return [field as T, entry.startsWith("-") ? "desc" : "asc"];
    });
}

// The members of a collection document that page through it.
export function paging(collection: string, query: express.Request["query"], number: number, size: number, total: number) {
    const last = Math.max(1, Math.ceil(total / size));
    return {
        meta: { total },
        links: {
            self: link(collection, query, number),
            first: link(collection, query, 1),
            prev: number > 1 ? link(collection, query, Math.min(number - 1, last)) : null,
            next: number < last ? link(collection, query, number + 1) : null,
            last: link(collection, query, last),
        },
    };
}
