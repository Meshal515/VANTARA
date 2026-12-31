/**
 * أسرار قليلة تخص هذا الجهاز على ويندوز (رمز Cloudflare للمالك): مشفّرة بـsafeStorage (DPAPI لحساب ويندوز نفسه).
 * الواجهة ترسل اسمًا وقيمة فقط؛ الملف والتشفير هنا. بلا تشفير متاح لا يُكتب شيء.
 */
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');

const NAME = /^[A-Za-z0-9._:-]{1,160}$/;
const MAX = 4096;

function createSecretStore({ dir, safeStorage }) {
  const fileOf = (name) => path.join(dir, createHash('sha256').update(name).digest('hex'));
  const ready = () => { try { return safeStorage.isEncryptionAvailable(); } catch { return false; } };
  return (args) => {
    const op = args?.op;
    if (op === 'available') return { ok: ready() };
    const name = args?.name;
    if (typeof name !== 'string' || !NAME.test(name)) throw new Error('bad_name');
    const file = fileOf(name);
    if (op === 'remove') { fs.rmSync(file, { force: true }); return { ok: true }; }
    if (op === 'get') {
      let sealed;
      try { sealed = fs.readFileSync(file); } catch { return {}; }
      // اسم السر داخل المختوم: ملف نُقل إلى اسم آخر لا يُقبل، وما لا يُفتح يُحذف
      try {
        const kept = JSON.parse(safeStorage.decryptString(sealed));
        if (kept.name === name && typeof kept.value === 'string') return { value: kept.value };
      } catch { /* مفتاح ويندوز تغيّر */ }
      fs.rmSync(file, { force: true });
      return {};
    }
    if (op === 'put') {
      const value = args.value;
      if (typeof value !== 'string' || !value || value.length > MAX) throw new Error('bad_value');
      if (!ready()) return { ok: false };
      fs.mkdirSync(dir, { recursive: true });
      const next = `${file}.new`;
      fs.writeFileSync(next, safeStorage.encryptString(JSON.stringify({ name, value })), { mode: 0o600 });
      fs.renameSync(next, file);
      return { ok: true };
    }
    throw new Error('bad_op');
  };
}

module.exports = { createSecretStore };
