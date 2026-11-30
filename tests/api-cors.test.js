import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { handleCors } from "../api/_lib/cors.js";

function createResponse() {
  return {
    headers: {},
    statusCode: null,
    setHeader(name, value) {
      this.headers[name] = value;
    },
    status(statusCode) {
      this.statusCode = statusCode;
      return this;
    },
    json(body) {
      this.body = body;
      return this;
    },
    end() {
      return this;
    },
  };
}

describe("OTP API CORS", () => {
  it("allows the Firebase Hosting origin and localhost preflights", () => {
    for (const origin of [
      "https://cactus-cafev1.web.app",
      "http://localhost:5173",
    ]) {
      const req = { method: "OPTIONS", headers: { origin } };
      const res = createResponse();

      handleCors(req, res);

      assert.equal(res.statusCode, 204);
      assert.equal(res.headers["Access-Control-Allow-Origin"], origin);
      assert.equal(res.headers["Access-Control-Allow-Methods"], "POST, OPTIONS");
      assert.equal(
        res.headers["Access-Control-Allow-Headers"],
        "Authorization, Content-Type",
      );
    }
  });

  it("rejects unconfigured origins, including other Firebase Hosting sites", () => {
    const req = {
      method: "OPTIONS",
      headers: { origin: "https://another-project.web.app" },
    };
    const res = createResponse();

    handleCors(req, res);

    assert.equal(res.statusCode, 403);
    assert.equal(res.body.error, "Origin not allowed.");
    assert.equal(res.headers["Access-Control-Allow-Origin"], undefined);
  });
});
