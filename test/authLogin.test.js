const test = require("node:test");
const assert = require("node:assert/strict");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const User = require("../models/User");
const { login } = require("../controllers/authController");

const makeResponse = () => ({
  statusCode: null,
  payload: null,
  status(code) { this.statusCode = code; return this; },
  json(payload) { this.payload = payload; return this; },
});

for (const role of ["USER", "PROVIDER", "ADMIN"]) {
  test(`${role} login returns a role-scoped JWT`, async () => {
    const originalFindOne = User.findOne;
    const originalSecret = process.env.JWT_SECRET;
    process.env.JWT_SECRET = "auth-login-test-secret";
    User.findOne = async () => ({
      _id: `test-${role.toLowerCase()}`,
      name: `${role} account`,
      email: `${role.toLowerCase()}@example.com`,
      role,
      accountStatus: "ACTIVE",
      password: await bcrypt.hash("correct-password", 4),
    });

    try {
      const response = makeResponse();
      await login({ body: { email: `${role.toLowerCase()}@example.com`, password: "correct-password" } }, response);
      assert.equal(response.statusCode, 200);
      assert.equal(response.payload.user.role, role);
      assert.equal(jwt.verify(response.payload.token, process.env.JWT_SECRET).role, role);
    } finally {
      User.findOne = originalFindOne;
      if (originalSecret === undefined) delete process.env.JWT_SECRET;
      else process.env.JWT_SECRET = originalSecret;
    }
  });
}
