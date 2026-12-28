// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import { FITNESS_CACHE_KEY } from "./fitness/model";
import { offlineStart, rememberOfflineUser } from "./offline";
import { SHOPPING_CACHE_KEY } from "./recipes/shopping";
import { TAKEN_CACHE_KEY } from "./tasks/model";

const storeAll = () => [SHOPPING_CACHE_KEY, TAKEN_CACHE_KEY, FITNESS_CACHE_KEY].forEach((key) => window.localStorage.setItem(key, "{}"));

describe("offlineStart", () => {
  beforeEach(() => window.localStorage.clear());

  it("opens the shopping list, Taken and Fitness for the owner", () => {
    rememberOfflineUser({ id: "eigenaar", rol: "eigenaar" });
    storeAll();
    for (const path of ["/recepten/boodschappen", "/taken", "/taken/labels/telefoon", "/fitness", "/fitness/historiek/"]) expect(offlineStart(path)?.rol).toBe("eigenaar");
    for (const path of ["/", "/recepten", "/gezondheid", "/fitnessen"]) expect(offlineStart(path)).toBeNull();
  });

  it("opens only the shopping list for the second user", () => {
    rememberOfflineUser({ id: "recepten", rol: "recepten" });
    storeAll();
    expect(offlineStart("/recepten/boodschappen")).not.toBeNull();
    expect(offlineStart("/taken")).toBeNull();
    expect(offlineStart("/fitness")).toBeNull();
  });

  it("needs an earlier sign-in and data on this device", () => {
    storeAll();
    expect(offlineStart("/fitness")).toBeNull();
    window.localStorage.clear();
    rememberOfflineUser({ id: "eigenaar", rol: "eigenaar" });
    expect(offlineStart("/fitness")).toBeNull();
  });
});
