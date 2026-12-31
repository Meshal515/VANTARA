/**
 * شكل اختيار الخادم: الحالي، أو «بطاقة» يجرّبها المالك في Debug وحدها (31 ديسمبر 2026). المفتاح في «إدارة الخادم»
 * (v35/settings/server-page.js)، والشكلان في screens/accounts.js. حين يختار يُحذف الخاسر ومعه هذا الملف.
 */
import { buildChannel } from './config.js';

export const SERVERS_LOOK_KEY = 'vantara.servers.look';
/** Stable لا ترى البطاقة ولو كان المفتاح محفوظًا على الجهاز. */
export const serverCards = (channel = buildChannel()) => { try { return channel === 'debug' && localStorage.getItem(SERVERS_LOOK_KEY) === 'card'; } catch { return false; } };
