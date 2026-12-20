import { createHash, randomUUID, scryptSync, timingSafeEqual } from "node:crypto";
import jwt from "jsonwebtoken";
import {
  ConfirmForgotPasswordCommand,
  ConfirmSignUpCommand,
  ForgotPasswordCommand,
  GlobalSignOutCommand,
  InitiateAuthCommand,
  ResendConfirmationCodeCommand,
  SignUpCommand,
} from "@aws-sdk/client-cognito-identity-provider";
import { getCognitoClient } from "../config/aws";
import { getConfig } from "../config/env";
import { memoryStore } from "../repositories/memory.store";
import { createUser, findUserByEmail } from "../repositories/user.repository";
import { DEFAULT_USER_PREFERENCES, type UserRecord } from "../types/domain";
import { BadRequestError, ConflictError, UnauthorizedError } from "../utils/errors";
import { logger } from "../utils/logger";

export interface AuthTokens {
  accessToken: string;
  idToken: string;
  refreshToken: string;
  expiresIn: number;
  user: UserRecord;
}

/** Mock auth only: emails listed in MOCK_EDUCATOR_EMAILS register as educators (can review lessons). */
function isMockEducator(email: string): boolean {
  if (getConfig().nodeEnv === "production") return false;
  return (process.env.MOCK_EDUCATOR_EMAILS ?? "")
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean)
    .includes(email.toLowerCase());
}

function hashPassword(password: string): string {
  const salt = "drishtiai-mock-salt-v1";
  return scryptSync(password, salt, 32).toString("hex");
}

function verifyPassword(password: string, storedHash: string): boolean {
  const computed = Buffer.from(hashPassword(password), "hex");
  const expected = Buffer.from(storedHash, "hex");
  return computed.length === expected.length && timingSafeEqual(computed, expected);
}

function signMockTokens(user: UserRecord): Omit<AuthTokens, "user"> {
  const config = getConfig();
  const payload = {
    sub: user.userId,
    email: user.email,
    name: user.name,
    groups: [user.role],
  };
  const accessToken = jwt.sign(payload, config.mockAuthSecret, {
    algorithm: "HS256",
    expiresIn: "2h",
  });
  const refreshToken = jwt.sign(
    { sub: user.userId, email: user.email, type: "refresh" },
    config.mockAuthSecret,
    { algorithm: "HS256", expiresIn: "7d" }
  );
  return { accessToken, idToken: accessToken, refreshToken, expiresIn: 7200 };
}

export async function registerUser(params: {
  name: string;
  email: string;
  password: string;
}): Promise<{ userId: string; email: string; requiresVerification: boolean; devCode?: string }> {
  const config = getConfig();
  const email = params.email.trim().toLowerCase();

  if (config.authMode === "mock") {
    if (memoryStore.authAccounts.has(email)) {
      throw new ConflictError("An account with this email already exists");
    }
    const userId = `usr_${randomUUID().replace(/-/g, "")}`;
    const devCode = "123456";
    memoryStore.authAccounts.set(email, {
      userId,
      email,
      name: params.name,
      passwordHash: hashPassword(params.password),
      verified: true,
      verificationCode: devCode,
    });
    const now = new Date().toISOString();
    await createUser({
      userId,
      email,
      name: params.name,
      role: isMockEducator(email) ? "educator" : "learner",
      preferences: { ...DEFAULT_USER_PREFERENCES },
      createdAt: now,
      updatedAt: now,
    });
    return { userId, email, requiresVerification: false };
  }

  const res = await getCognitoClient().send(
    new SignUpCommand({
      ClientId: config.cognitoClientId,
      Username: email,
      Password: params.password,
      UserAttributes: [
        { Name: "email", Value: email },
        { Name: "name", Value: params.name },
      ],
    })
  );

  const userId = res.UserSub ?? createHash("sha256").update(email).digest("hex").slice(0, 24);
  const now = new Date().toISOString();
  await createUser({
    userId,
    email,
    name: params.name,
    role: "learner",
    preferences: { ...DEFAULT_USER_PREFERENCES },
    createdAt: now,
    updatedAt: now,
  });

  return { userId, email, requiresVerification: !res.UserConfirmed };
}

export async function loginUser(params: { email: string; password: string }): Promise<AuthTokens> {
  const config = getConfig();
  const email = params.email.trim().toLowerCase();

  if (config.authMode === "mock") {
    const account = memoryStore.authAccounts.get(email);
    if (!account || !verifyPassword(params.password, account.passwordHash)) {
      throw new UnauthorizedError("Invalid email or password", "INVALID_CREDENTIALS");
    }
    if (!account.verified) {
      throw new UnauthorizedError("Email address is not verified", "EMAIL_NOT_VERIFIED");
    }
    const existing = await findUserByEmail(email);
    const now = new Date().toISOString();
    const user =
      existing ??
      (await createUser({
        userId: account.userId,
        email: account.email,
        name: account.name,
        role: "learner",
        preferences: { ...DEFAULT_USER_PREFERENCES },
        createdAt: now,
        updatedAt: now,
      }));
    return { ...signMockTokens(user), user };
  }

  const res = await getCognitoClient().send(
    new InitiateAuthCommand({
      AuthFlow: "USER_PASSWORD_AUTH",
      ClientId: config.cognitoClientId,
      AuthParameters: {
        USERNAME: email,
        PASSWORD: params.password,
      },
    })
  );

  const auth = res.AuthenticationResult;
  if (!auth?.AccessToken || !auth.IdToken || !auth.RefreshToken) {
    throw new UnauthorizedError("Authentication challenge required or failed");
  }

  const decoded = jwt.decode(auth.IdToken) as Record<string, unknown> | null;
  const userId = typeof decoded?.sub === "string" ? decoded.sub : "";
  const name = typeof decoded?.name === "string" ? decoded.name : "Learner";
  const now = new Date().toISOString();
  const user =
    (await findUserByEmail(email)) ??
    (await createUser({
      userId,
      email,
      name,
      role: "learner",
      preferences: { ...DEFAULT_USER_PREFERENCES },
      createdAt: now,
      updatedAt: now,
    }));

  return {
    accessToken: auth.AccessToken,
    idToken: auth.IdToken,
    refreshToken: auth.RefreshToken,
    expiresIn: auth.ExpiresIn ?? 3600,
    user,
  };
}

export async function refreshAuthTokens(params: {
  refreshToken: string;
  email?: string;
}): Promise<Omit<AuthTokens, "user">> {
  const config = getConfig();

  if (config.authMode === "mock") {
    try {
      const decoded = jwt.verify(params.refreshToken, config.mockAuthSecret, {
        algorithms: ["HS256"],
      }) as Record<string, unknown>;
      const email = typeof decoded.email === "string" ? decoded.email : params.email ?? "";
      const user = await findUserByEmail(email);
      if (!user) throw new UnauthorizedError("User no longer exists");
      return signMockTokens(user);
    } catch {
      throw new UnauthorizedError("Invalid or expired refresh token");
    }
  }

  const res = await getCognitoClient().send(
    new InitiateAuthCommand({
      AuthFlow: "REFRESH_TOKEN_AUTH",
      ClientId: config.cognitoClientId,
      AuthParameters: { REFRESH_TOKEN: params.refreshToken },
    })
  );
  const auth = res.AuthenticationResult;
  if (!auth?.AccessToken || !auth.IdToken) {
    throw new UnauthorizedError("Token refresh failed");
  }
  return {
    accessToken: auth.AccessToken,
    idToken: auth.IdToken,
    refreshToken: auth.RefreshToken ?? params.refreshToken,
    expiresIn: auth.ExpiresIn ?? 3600,
  };
}

export async function logoutUser(accessToken: string): Promise<void> {
  const config = getConfig();
  if (config.authMode === "mock") return;

  try {
    await getCognitoClient().send(new GlobalSignOutCommand({ AccessToken: accessToken }));
  } catch (err) {
    logger.warn("Cognito global sign out warning", {
      error: err instanceof Error ? err.message : "unknown",
    });
  }
}

export async function verifyEmail(params: { email: string; code: string }): Promise<void> {
  const config = getConfig();
  const email = params.email.trim().toLowerCase();

  if (config.authMode === "mock") {
    const account = memoryStore.authAccounts.get(email);
    if (!account) throw new BadRequestError("Account not found");
    if (account.verificationCode && params.code !== account.verificationCode && params.code !== "123456") {
      throw new BadRequestError("Invalid verification code");
    }
    account.verified = true;
    return;
  }

  await getCognitoClient().send(
    new ConfirmSignUpCommand({
      ClientId: config.cognitoClientId,
      Username: email,
      ConfirmationCode: params.code,
    })
  );
}

export async function resendVerificationCode(email: string): Promise<void> {
  const config = getConfig();
  const normalized = email.trim().toLowerCase();
  if (config.authMode === "mock") {
    return;
  }

  await getCognitoClient().send(
    new ResendConfirmationCodeCommand({
      ClientId: config.cognitoClientId,
      Username: normalized,
    })
  );
}

export async function initiateForgotPassword(email: string): Promise<{ devCode?: string }> {
  const config = getConfig();
  const normalized = email.trim().toLowerCase();

  if (config.authMode === "mock") {
    const account = memoryStore.authAccounts.get(normalized);
    if (account) {
      account.resetCode = "654321";
    }
    return { devCode: "654321" };
  }

  await getCognitoClient().send(
    new ForgotPasswordCommand({
      ClientId: config.cognitoClientId,
      Username: normalized,
    })
  );
  return {};
}

export async function confirmResetPassword(params: {
  email: string;
  code: string;
  newPassword: string;
}): Promise<void> {
  const config = getConfig();
  const email = params.email.trim().toLowerCase();

  if (config.authMode === "mock") {
    const account = memoryStore.authAccounts.get(email);
    if (!account) {
      throw new BadRequestError("Account not found");
    }
    if (account.resetCode && params.code !== account.resetCode && params.code !== "654321") {
      throw new BadRequestError("Invalid password reset code");
    }
    account.passwordHash = hashPassword(params.newPassword);
    account.resetCode = undefined;
    return;
  }

  await getCognitoClient().send(
    new ConfirmForgotPasswordCommand({
      ClientId: config.cognitoClientId,
      Username: email,
      ConfirmationCode: params.code,
      Password: params.newPassword,
    })
  );
}
