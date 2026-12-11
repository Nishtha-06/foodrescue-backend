const test = require("node:test");
const assert = require("node:assert/strict");
const User = require("../models/User");
const { signup, signupProvider } = require("../controllers/authController");

const makeResponse = () => ({
  statusCode: null,
  payload: null,
  status(code) {
    this.statusCode = code;
    return this;
  },
  json(payload) {
    this.payload = payload;
    return this;
  },
});

async function assertSignupRole(handler, requestedRole, expectedRole) {
  const originalFindOne = User.findOne;
  const originalCreate = User.create;
  let createdUser;
  User.findOne = async () => null;
  User.create = async (user) => {
    createdUser = user;
    return { _id: "test-user-id", ...user };
  };

  try {
    const response = makeResponse();
    await handler({
      body: {
        name: "Test Account",
        email: "test@example.com",
        password: "password",
        phone: "1234567890",
        location: "Test Location",
        role: requestedRole,
      },
    }, response);
    assert.equal(response.statusCode, 201);
    assert.equal(createdUser.role, expectedRole);
    assert.equal(response.payload.user.role, expectedRole);
  } finally {
    User.findOne = originalFindOne;
    User.create = originalCreate;
  }
}

test("public user signup always creates a USER account", async () => {
  await assertSignupRole(signup, "ADMIN", "USER");
});

test("provider signup always creates a PROVIDER account", async () => {
  await assertSignupRole(signupProvider, "ADMIN", "PROVIDER");
});
