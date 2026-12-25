import { humanizeSlug } from './format.mjs';

const CHANNELS = { whatsapp: 'WhatsApp', telegram: 'Telegram', slack: 'Slack', discord: 'Discord', email: 'Email', cli: 'Command line', imessage: 'iMessage', github: 'GitHub' };

export function channelLabel(channel) {
  return CHANNELS[channel] ?? (humanizeSlug(channel) || 'Unknown app');
}

// A chat with no saved title carries its address as its name on some channels. An address is a
// phone number, an email or a group id, and none of them belongs on the page.
export function chatName({ name, isGroup }) {
  const text = String(name ?? '').trim();
  const isAddress = text.includes('@') || /^[+\d][\d\s().:-]{5,}$/.test(text);
  if (text && !isAddress) return text;
  return isGroup ? 'Group with no saved name' : 'Direct chat';
}

export function describeAnswering({ engageMode, engagePattern, senderScope, ignoredMessagePolicy, denied, detached }) {
  if (denied) return 'Turned off: messages here are ignored';
  if (detached) return 'Not in this chat any more';
  const always = engageMode === 'pattern' && (engagePattern ?? '.') === '.';
  const when = always
    ? 'Answers every message'
    : engageMode === 'pattern'
      ? 'Answers when a message has its trigger words'
      : engageMode === 'mention-sticky'
        ? 'Answers when mentioned, then stays in that thread'
        : 'Answers when mentioned';
  const parts = [when];
  if (senderScope === 'known') parts.push('only from people it knows');
  if (!always) parts.push(ignoredMessagePolicy === 'accumulate' ? 'reads the other messages for context' : 'skips the other messages');
  return parts.join(', ');
}
