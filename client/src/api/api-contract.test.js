import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const clientSource = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
);
const serverSource = path.resolve(clientSource, "../../server/src");

const listSourceFiles = (directory) =>
  readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const filePath = path.join(directory, entry.name);
    if (entry.isDirectory()) return listSourceFiles(filePath);
    if (!/\.(js|jsx)$/.test(entry.name) || /\.test\.(js|jsx)$/.test(entry.name)) {
      return [];
    }
    return [filePath];
  });

const normalizePath = (value) => {
  const withoutQuery = value.split("?")[0].replace(/\$\{[^}]+\}/g, ":param");
  return withoutQuery.length > 1
    ? withoutQuery.replace(/\/+$/, "")
    : withoutQuery;
};

const collectClientEndpoints = () => {
  const endpoints = [];
  const files = listSourceFiles(clientSource).filter(
    (filePath) => !filePath.endsWith(`${path.sep}utils${path.sep}mockApi.js`),
  );
  const callPattern = /\b(get|post|put|patch|del)\s*\(\s*(["'`])([^"'`]*)\2/g;
  const variablePattern =
    /\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*(["'`])(\/[^"'`]*)\2/g;
  const variableCallPattern =
    /\b(get|post|put|patch|del)\s*\(\s*([A-Za-z_$][\w$]*)\s*[),]/g;

  for (const filePath of files) {
    const source = readFileSync(filePath, "utf8");
    const variables = new Map();
    let match;

    while ((match = variablePattern.exec(source)) !== null) {
      variables.set(match[1], match[3]);
    }
    while ((match = callPattern.exec(source)) !== null) {
      if (match[3].startsWith("/")) {
        endpoints.push({
          method: match[1] === "del" ? "delete" : match[1],
          path: normalizePath(match[3]),
          filePath,
        });
      }
    }
    while ((match = variableCallPattern.exec(source)) !== null) {
      const value = variables.get(match[2]);
      if (value) {
        endpoints.push({
          method: match[1] === "del" ? "delete" : match[1],
          path: normalizePath(value),
          filePath,
        });
      }
    }

    if (filePath.endsWith(`${path.sep}api${path.sep}client.js`)) {
      const refreshPattern =
        /fetchImpl\(\s*`\$\{normalizedBase\}(\/[^`$]+)`/g;
      while ((match = refreshPattern.exec(source)) !== null) {
        endpoints.push({
          method: "post",
          path: normalizePath(match[1]),
          filePath,
        });
      }
    }
  }

  return endpoints;
};

const collectServerEndpoints = () => {
  const appFile = path.join(serverSource, "app.js");
  const app = readFileSync(appFile, "utf8");
  const endpoints = [];
  const mountPattern =
    /app\.use\(\s*["'](\/api\/[^"']+)["']\s*,[^\n;]*create([A-Za-z]+)Router/g;
  const routePattern =
    /router\.(get|post|put|patch|delete)\s*\(\s*["']([^"']+)["']/g;
  let mount;

  while ((mount = mountPattern.exec(app)) !== null) {
    const routerName = `${mount[2][0].toLowerCase()}${mount[2].slice(1)}.js`;
    const routerSource = readFileSync(
      path.join(serverSource, "routes", routerName),
      "utf8",
    );
    let route;

    while ((route = routePattern.exec(routerSource)) !== null) {
      endpoints.push({
        method: route[1],
        path: normalizePath(`${mount[1]}${route[2] === "/" ? "" : route[2]}`),
      });
    }
  }

  const healthPattern = /app\.get\(\s*["']([^"']+)["']/g;
  let health;
  while ((health = healthPattern.exec(app)) !== null) {
    endpoints.push({ method: "get", path: normalizePath(health[1]) });
  }

  return endpoints;
};

const routeMatches = (routePath, requestPath) => {
  const pattern = routePath
    .split("/")
    .map((segment) =>
      segment.startsWith(":")
        ? "[^/]+"
        : segment.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"),
    )
    .join("/");
  return new RegExp(`^${pattern}$`).test(requestPath);
};

describe("client/server API route contract", () => {
  it("only calls paths and methods defined by the server", () => {
    const serverEndpoints = collectServerEndpoints();
    const undefinedEndpoints = collectClientEndpoints().filter((client) => {
      const serverPath = normalizePath(
        client.path.startsWith("/api/") ? client.path : `/api${client.path}`,
      );
      return !serverEndpoints.some(
        (server) =>
          server.method === client.method &&
          routeMatches(server.path, serverPath),
      );
    });

    expect(undefinedEndpoints).toEqual([]);
  });
});
