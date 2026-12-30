/** «الاسترداد والثقة»: من تثق به ليصدر لك رمز استرداد لمرة واحدة، ومن يثق بك. */
export function renderTrust(body, { el, sync, me, avatarNode, doubleConfirm, toast, promptAuthProof, openSheet }) {
  body.append(el('p', 'settings-note', 'اختر أعضاء تثق بهم لإصدار رمز استرداد لمرة واحدة إذا فقدت كلمة المرور أو الـPIN. مالك الخادم لا يملك استردادًا تلقائيًا إلا إن منحته الثقة بنفسك.'));
  const host = el('div');
  host.append(el('p', 'vs-empty', 'نجلب علاقات الثقة…'));
  body.append(host);

  const renderTrust = async () => {
    let data = null;
    try {
      data = await sync.listTrust();
    } catch (err) {
      host.replaceChildren();
      const msg = err?.status === 404
        ? 'هذا الخادم يعمل على نسخة قديمة لا تدعم نظام الاسترداد والثقة (VANTARA Trust) بعد. سيعمل تلقائيًا بعد تحديث الخادم أو على أي خادم شخصي جديد.'
        : 'تعذّر جلب علاقات الثقة — تحقّق من الاتصال بالخادم.';
      host.append(el('p', 'vs-empty', msg));
      return;
    }
    host.replaceChildren();
    const trustedIds = new Set((data?.trustedByMe ?? []).map((x) => x.userId));
    const allPeers = sync.rows('accounts', (a) => a.user_id !== me() && a.lifecycle === 'ACTIVE');

    // 1) الأعضاء الذين أثق بهم
    const h1 = el('div', 'settings-group-label settings-sublabel');
    h1.append(el('span', 'settings-title', 'الأعضاء الذين أثق بهم'));
    host.append(h1);
    const list1 = el('div', 'vs-list');
    if (!allPeers.length) {
      list1.append(el('p', 'vs-empty', 'لا يوجد أعضاء آخرون في هذا الخادم بعد.'));
    } else {
      for (const peer of allPeers) {
        const prof = sync.rows('profiles', (p) => p.user_id === peer.user_id)[0];
        const peerName = prof?.display_name || peer.username;
        const isTrusted = trustedIds.has(peer.user_id);
        const item = el('div', 'vs-row');
        const copy = el('div', 'vs-row-copy');
        copy.append(
          el('strong', null, peerName),
          el('small', null, isTrusted ? `@${peer.username} · موثوق للاسترداد` : `@${peer.username}`),
        );
        const actBtn = el('button', `vs-pill-btn${isTrusted ? ' vs-pill-btn--danger' : ' vs-pill-btn--primary'}`, isTrusted ? 'إلغاء الثقة' : 'منح الثقة');
        actBtn.type = 'button';
        actBtn.onclick = async () => {
          if (isTrusted) {
            doubleConfirm({
              title: `إلغاء الثقة عن ${peerName}؟`,
              text: 'لن يتمكن من إصدار رموز استرداد لحسابك، وسيُبطل أي رمز معلق فورًا.',
              step1Label: 'متابعة',
              finalTitle: 'تأكيد إلغاء الثقة',
              finalText: `سيُزال ${peerName} من قائمة الموثوقين لديك.`,
              finalLabel: 'إلغاء الثقة',
              run: async () => {
                const r = await sync.removeTrustedMember(peer.user_id);
                toast(r?.ok ? `أُلغيت الثقة عن ${peerName}` : 'تعذّر إلغاء الثقة حاليًا');
              },
              onDone: () => void renderTrust(),
            });
            return;
          }
          actBtn.disabled = true;
          let out = await sync.addTrustedMember({ trustedUserId: peer.user_id });
          if (!out.ok && (out.status === 401 || out.status === 403)) {
            const proof = await promptAuthProof('تأكيد الهوية', `أكّد هويتك لمنح ${peerName} صلاحية الاسترداد`);
            if (!proof) { actBtn.disabled = false; return; }
            out = await sync.addTrustedMember({ trustedUserId: peer.user_id, ...proof });
          }
          if (!out.ok) {
            actBtn.disabled = false;
            if (out.status === 404) toast('هذا الخادم لا يدعم نظام الثقة بعد');
            else if (out.status === 429) toast('تم قفل المحاولات مؤقتًا — حاول لاحقًا');
            else if (out.status === 401 || out.status === 403) toast('كلمة المرور أو رمز الـPIN غير صحيح');
            else toast('تعذّر حفظ الثقة — تحقّق من الاتصال');
            return;
          }
          toast(`أُضيف ${peerName} كعضو موثوق ✓`);
          await renderTrust();
        };
        item.append(avatarNode({ avatarKey: prof?.avatar_key, displayName: peerName }, 40), copy, actBtn);
        list1.append(item);
      }
    }
    host.append(list1);

    // 2) الأعضاء الذين يثقون بي
    const h2 = el('div', 'settings-group-label settings-sublabel');
    h2.append(el('span', 'settings-title', 'الأعضاء الذين يثقون بي'));
    host.append(h2);
    const list2 = el('div', 'vs-list');
    const trustingMe = data?.trustingMe ?? [];
    if (!trustingMe.length) {
      list2.append(el('p', 'vs-empty', 'لم يمنحك أي عضو صلاحية الاسترداد بعد.'));
    } else {
      for (const friend of trustingMe) {
        const prof = sync.rows('profiles', (p) => p.user_id === friend.userId)[0];
        const item = el('div', 'vs-row');
        const copy = el('div', 'vs-row-copy');
        copy.append(
          el('strong', null, friend.displayName),
          el('small', null, 'إصدار رمز استرداد لمرة واحدة (15 دقيقة)'),
        );
        const issueBtn = el('button', 'vs-pill-btn vs-pill-btn--primary', 'إصدار رمز');
        issueBtn.type = 'button';
        issueBtn.onclick = async () => {
          issueBtn.disabled = true;
          let out = await sync.issueTrustCode({ ownerUserId: friend.userId });
          if (!out.ok && (out.status === 401 || out.status === 403)) {
            const proof = await promptAuthProof('تأكيد الهوية', `أكّد هويتك لإصدار رمز استرداد لـ ${friend.displayName}`);
            if (!proof) { issueBtn.disabled = false; return; }
            out = await sync.issueTrustCode({ ownerUserId: friend.userId, ...proof });
          }
          issueBtn.disabled = false;
          if (!out.ok || !out.data?.code) {
            if (out.status === 404) toast('هذا الخادم لا يدعم نظام الثقة بعد');
            else if (out.status === 429) toast('تم قفل المحاولات مؤقتًا — حاول لاحقًا');
            else toast('تعذّر إصدار الرمز — تحقّق من هويتك');
            return;
          }
          openSheet((sbody) => {
            const sw = el('div', 'vs-sheet');
            const sh = el('div', 'vs-head');
            sh.append(
              el('span', 'vs-badge vs-badge--ok', 'صالح لمدة 15 دقيقة · لمرة واحدة'),
              el('h3', null, `رمز استرداد ${friend.displayName}`),
              el('p', null, 'أرسل هذا الرمز لصديقك عبر قناة موثوقة ليستعيد حسابه.'),
            );
            const card = el('div', 'vs-code-card vs-code-card--lg');
            card.append(el('code', null, out.data.code));
            const copyBtn = el('button', 'btn btn-primary btn-block', 'نسخ الرمز');
            copyBtn.type = 'button';
            copyBtn.onclick = async () => {
              try { await navigator.clipboard.writeText(out.data.code); toast('نُسخ الرمز ✓'); }
              catch { toast(out.data.code); }
            };
            sw.append(sh, card, copyBtn);
            sbody.append(sw);
          });
        };
        item.append(avatarNode({ avatarKey: prof?.avatar_key, displayName: friend.displayName }, 40), copy, issueBtn);
        list2.append(item);
      }
    }
    host.append(list2);
  };
  void renderTrust();
}
