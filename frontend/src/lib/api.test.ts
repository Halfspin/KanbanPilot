import { ApiError, getMe, login, logout } from "./api";

afterEach(() => vi.unstubAllGlobals());

describe("authentication requests", () => {
  it.each([getMe, () => login("user", "password"), logout])(
    "rejects a server failure instead of claiming an auth outcome",
    async (request) => {
      vi.stubGlobal("fetch", vi.fn(async () => ({ ok: false, status: 500 })));
      await expect(request()).rejects.toEqual(new ApiError(500));
    }
  );

  it("returns signed-out and invalid credentials only for 401; logout still rejects", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: false, status: 401 })));
    await expect(getMe()).resolves.toBeNull();
    await expect(login("user", "wrong")).resolves.toBe(false);
    await expect(logout()).rejects.toEqual(new ApiError(401));
  });

  it("returns accurate successful auth outcomes", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ username: "user" }) })));
    await expect(getMe()).resolves.toBe("user");
    await expect(login("user", "password")).resolves.toBe(true);
    await expect(logout()).resolves.toBeUndefined();
  });

  it.each([getMe, () => login("user", "password"), logout])("propagates network rejection", async (request) => {
    const failure = new TypeError("offline");
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(failure));
    await expect(request()).rejects.toBe(failure);
  });

  it("propagates an unreadable session response", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, json: async () => { throw new SyntaxError("invalid"); } })));
    await expect(getMe()).rejects.toBeInstanceOf(SyntaxError);
  });
});
