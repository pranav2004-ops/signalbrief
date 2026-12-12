import { localDev, type AuthFn } from "eve/channels/auth";
import { eveChannel } from "eve/channels/eve";

const authenticateLocalDev = localDev();

// Local-only loopback authenticator for `next start` / local demo UI without cloud deployment
const localLoopbackDemo: AuthFn<Request> = async (request) => {
  const hostHeader = (request.headers.get("host") ?? "").toLowerCase();
  const isLoopback =
    hostHeader.startsWith("localhost") ||
    hostHeader.startsWith("127.0.0.1") ||
    hostHeader.startsWith("[::1]");
  if (!isLoopback || process.env.NODE_ENV === "test") {
    return null;
  }
  return {
    authenticator: "local-loopback-demo",
    principalId: "user_rohan",
    principalType: "user",
    attributes: { role: "demo-analyst" },
  };
};

export default eveChannel({
  auth: [
    async (request) => {
      const caller = await authenticateLocalDev(request);
      if (caller) {
        return { ...caller, allowToolStubs: true, allowAgentInfo: true };
      }
      return null;
    },
    localLoopbackDemo,
  ],
});
