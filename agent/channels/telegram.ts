import { defaultTelegramAuth, telegramChannel } from "eve/channels/telegram";

export function authorizeTelegramMessage(message: {
  chat?: { type?: string };
  from?: { id?: number | string };
}) {
  const owner = process.env.TELEGRAM_CHAT_ID?.trim();
  if (!owner || message.chat?.type !== "private" || String(message.from?.id ?? "") !== owner) {
    return null;
  }
  return { auth: defaultTelegramAuth(message as Parameters<typeof defaultTelegramAuth>[0]) };
}

export default telegramChannel({
  botUsername: process.env.TELEGRAM_BOT_USERNAME?.trim() || "SignalBriefBot",
  onMessage(_ctx, message) {
    return authorizeTelegramMessage(message);
  },
});
