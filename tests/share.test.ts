import { describe, expect, it } from "vitest";
import { fromQuery, toQuery } from "@/lib/share";

describe("view links", () => {
  it("round-trips sites, the picked site, and the device", () => {
    const q = toQuery({ sites: ["https://eu.wrangler.com/", "https://www.lee.com/"], site: "https://www.lee.com/", device: "desktop" });
    expect(q).toBe("?sites=eu.wrangler.com%2Cwww.lee.com&site=www.lee.com&device=desktop");
    expect(fromQuery(q)).toEqual({ sites: ["eu.wrangler.com", "www.lee.com"], site: "www.lee.com", device: "desktop" });
  });
  it("still reads the older ?add= links and defaults to phone", () => {
    expect(fromQuery("?add=a.com,b.com")).toEqual({ sites: ["a.com", "b.com"], site: null, device: "phone" });
    expect(toQuery({ sites: [], site: null, device: "phone" })).toBe("");
  });
});
