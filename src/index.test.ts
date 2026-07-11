import { describe, expect, test } from "bun:test";
import pkg from "../package.json";
import { VERSION } from "./index.ts";

describe("index", () => {
	test("keeps VERSION in sync with package.json", () => {
		expect(VERSION).toBe(pkg.version);
	});
});
