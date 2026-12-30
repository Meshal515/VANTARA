/**
 * امتحان الترجمة: 66 جملة أصلية كُتبت له (لا من عمل منشور)، في 12 مشهدًا يشبه كلٌّ منها صفحة.
 * `must`: ما يجب أن يظهر (قواعد نحو ومؤنث ومصطلح). `never`: ما يسقط الجملة وحده.
 * النبرة والحرفية يحكم عليهما قارئ لا آلة: `luna-bench.mjs exam` يكتب ورقة مقارنة بلا أسماء.
 */
const who = (name, arabic, gender, voice = null) => ({ name, arabic, gender, voice });
const line = (type, source, over = {}) => ({ type, source, kind: 'speech', ...over });

export const EXAM = [
  { title: 'Iron District', scene: 'greetings', characters: [who('Marcus', 'ماركوس', 'male'), who('Dan', 'دان', 'male')], lines: [
    line('تحية', "Hey man, how's it going?", { never: /السلام|ولد|كيفك/ }),
    line('تحية', "Long time no see! You haven't changed a bit."),
    line('شتيمة', 'What did you do, you bastard?!', { must: /حقير|وغد|نذل|لعين/ }),
    line('عبارة', "Give me a break. I just got here."),
    line('عبارة', "Cut to the chase. What do you want?"),
    line('سخرية', "Oh, great. Just what I needed."),
  ] },
  { title: 'Iron District', scene: 'threats', characters: [who('Marcus', 'ماركوس', 'male')], lines: [
    line('تهديد', "Lay a finger on her and you're dead."),
    line('تهديد', "One more word and I'll rip your tongue out.", { must: /لسان/ }),
    line('شتيمة', "Get lost, you piece of trash."),
    line('شتيمة', "Damn it! That son of a bitch set us up!", { must: /[^؀-ۿ]?(?:اللعنة|تبًا|سحقًا|تبا|سحقا)/ }),
    line('تهديد', "You have three seconds. Two."),
    line('شتيمة', "You cowardly worm. Fight me like a man!"),
  ] },
  { title: 'The Ninth Sword Saint', scene: 'murim', characters: [who('Seol Ha-Rin', 'سول ها-رين', 'female', 'cold, formal'), who('Baek Mujin', 'بايك موجين', 'male', 'blunt')], lines: [
    line('ألقاب', "Sect Leader, this disciple has failed you."),
    line('ألقاب', "Raise your head. Defeat is also training."),
    line('مؤنث', "Miss Seol, are you hurt? You're bleeding.", { must: /تنزف(?:ين)/ }),
    line('مؤنث', "It's nothing. I've survived worse.", { speaker: 'Seol Ha-Rin' }),
    line('مصطلح', "So he's mastered the Heaven-Splitting Blade..."),
    line('سخرية', "The great Baek Clan, reduced to begging. How the mighty have fallen."),
  ] },
  { title: 'The Ninth Sword Saint', scene: 'narration', characters: [who('Baek Mujin', 'بايك موجين', 'male')], lines: [
    line('سرد', "Three hundred years ago, the sky split open.", { kind: 'narration' }),
    line('سرد', "Those who survived called it mercy. They were wrong.", { kind: 'narration' }),
    line('سرد', "No one remembered his name. No one but her.", { kind: 'narration' }),
    line('مقسومة', "The boy they had thrown away...", { kind: 'narration' }),
    line('مقسومة', "...came back as the thing they feared most.", { kind: 'narration' }),
  ] },
  { title: 'Paper Lanterns', scene: 'romance', characters: [who('Yuna', 'يونا', 'female', 'shy'), who('Haru', 'هارو', 'male')], lines: [
    line('مشاعر', "I like you. I've liked you since the first day.", { speaker: 'Yuna' }),
    line('همس', "Don't go... please.", { speaker: 'Yuna' }),
    line('مؤنث', "You were crying, weren't you?", { speaker: 'Haru', must: /تبكين/ }),
    line('مشاعر', "Idiot. Who would cry over you?", { speaker: 'Yuna' }),
    line('مؤنث', "You're the only one who believed in me, Yuna.", { speaker: 'Haru', must: /التي|وحدك|الوحيدة/ }),
    line('مشاعر', "My heart won't stop pounding...", { kind: 'thought', speaker: 'Yuna' }),
  ] },
  { title: 'Paper Lanterns', scene: 'school comedy', characters: [who('Riko', 'ريكو', 'female', 'loud, teasing'), who('Haru', 'هارو', 'male')], lines: [
    line('مزحة', "Are you a genius or just really, really stupid?"),
    line('عبارة', "Spill the beans! Who is she?", { never: /فول|حبوب|فاصوليا/ }),
    line('عبارة', "That test was a piece of cake.", { never: /كعك/ }),
    line('مزحة', "I didn't sleep. I was fighting for my life against math."),
    line('عبارة', "You're pulling my leg.", { never: /ساق|رجل/ }),
    line('مزحة', "Shut up and eat your lunch, Casanova."),
  ] },
  { title: 'Dungeon Accountant', scene: 'system', characters: [who('Evan', 'إيفان', 'male', 'dry humour')], lines: [
    line('نظام', "[You have leveled up!]", { kind: 'narration' }),
    line('نظام', "[Skill 'Shadow Step' has reached Rank B.]", { kind: 'narration' }),
    line('سخرية', "Wonderful. I can now run away faster."),
    line('عبارة', "This is above my pay grade."),
    line('نظام', "[Warning: the Dungeon Boss has awakened.]", { kind: 'narration' }),
    line('صراخ', "RUUUUN!!!"),
  ] },
  { title: 'Dungeon Accountant', scene: 'party', characters: [who('Evan', 'إيفان', 'male'), who('Mira', 'ميرا', 'female', 'bossy healer')], lines: [
    line('مؤنث', "Mira, behind you! Get down!", { must: /ميرا.*(?:انبطحي|انخفضي|انحني)|(?:انبطحي|انخفضي|انحني).*ميرا/s }),
    line('عبارة', "Over my dead body.", { speaker: 'Mira' }),
    line('عبارة', "We're in the same boat, like it or not."),
    line('صراخ', "Healer! Where the hell is our healer?!"),
    line('سخرية', "You're welcome, by the way.", { speaker: 'Mira' }),
    line('عبارة', "I owe you one."),
  ] },
  { title: 'Throne of Ash', scene: 'court', characters: [who('Empress Livia', 'الإمبراطورة ليفيا', 'female', 'regal'), who('Duke Orlan', 'الدوق أورلان', 'male', 'smooth, insincere')], lines: [
    line('ألقاب', "Your Majesty, the northern lords refuse to kneel."),
    line('رسمي', "Then they will learn to crawl.", { speaker: 'Empress Livia' }),
    line('رسمي', "I would never dream of deceiving you, Your Majesty."),
    line('مؤنث', "You forget yourself, Duke. I am not my father.", { speaker: 'Empress Livia', must: /لستُ? أبي|لستُ? كأبي|لستُ? والدي|لستُ? كوالدي/ }),
    line('همس', "The old hag won't live to see spring.", { kind: 'thought', speaker: 'Duke Orlan' }),
  ] },
  { title: 'Throne of Ash', scene: 'battlefield', characters: [who('General Rook', 'الجنرال روك', 'male')], lines: [
    line('صراخ', "HOLD THE LINE!!"),
    line('صراخ', "Archers! On my mark... FIRE!", { never: /نار!|حريق/ }),
    line('مشاعر', "Tell my wife... I'm sorry I was late."),
    line('مشاعر', "Don't you dare die on me!"),
    line('عبارة', "It's now or never."),
  ] },
  { title: 'Night Shift', scene: 'thriller', characters: [who('Detective Cole', 'المحقق كول', 'male', 'tired'), who('Sara', 'سارة', 'female')], lines: [
    line('عبارة', "Something doesn't add up."),
    line('همس', "Shh. He's still in the house."),
    line('مؤنث', "Sara, listen to me carefully. Don't open the door.", { must: /اسمعي|أصغي|أنصتي|استمعي/ }),
    line('سخرية', "Nice try, but I wasn't born yesterday."),
    line('مقسومة', "The killer was never outside, he was..."),
    line('مقسومة', "...the one who called us."),
  ] },
  { title: 'Night Shift', scene: 'family', characters: [who('Mom', 'أمي', 'female'), who('Leo', 'ليو', 'male', 'a small child')], lines: [
    line('طفل', "Mommy, is Daddy coming home today?", { speaker: 'Leo' }),
    line('مشاعر', "Soon, sweetheart. Go wash your hands.", { speaker: 'Mom' }),
    line('طفل', "You always say that...", { speaker: 'Leo', must: /تقولين/ }),
  ] },

  { title: 'Hollow Crown', scene: 'capitals', characters: [who('Grace', 'غريس', 'female'), who('Mark', 'مارك', 'male'), who('Will', 'ويل', 'male')], lines: [
    line('أحرف', "You want to take us?", { must: /تأخذنا|تأخذونا|أخذنا/, never: /الولايات|أمريكا/ }),
    line('أحرف', "Leave us alone!", { never: /الولايات|أمريكا/, must: /دعونا|اتركونا|دعنا|اتركنا|شأننا/ }),
    line('أحرف', "May I come in?", { never: /مايو|ماي/ }),
    line('أحرف', "We march at dawn.", { never: /مارس|داون/ }),
    line('أحرف', "Will will never forgive you.", { must: /ويل/ }),
    line('أحرف', "Mark my words, Mark.", { must: /مارك/ }),
    line('أحرف', "There is still hope, Grace.", { must: /أمل.*غريس|غريس.*أمل/s, never: /هوب/ }),
    line('أحرف', "She rose from the ashes.", { never: /روز|وردة/, must: /رماد/ }),
    line('أحرف', "Polish that sword until I can see my face in it.", { never: /بولند/, must: /صقل|اصقل|لمّع|لمع/ }),
    line('أحرف', "Who sent you? The US Army?", { must: /الأمريكي/ }),
    line('أحرف', "IT did this. That thing in the basement.", { never: /تقنية|معلومات/ }),
    line('مقسومة', "If they come for us..."),
    line('مقسومة', "...let them come.", { must: /فليأتوا|دعهم يأتون|فلياتوا|فدعهم|ليأتوا/ }),
  ] },

  // محجوبة: لا يُضبط البرومبت عليها، ولا تُنقل جملها إلى أمثلته
  { held: true, title: 'Iron District', scene: 'held: street', characters: [who('Marcus', 'ماركوس', 'male')], lines: [
    line('تحية', "Yo! Look who finally showed up."),
    line('شتيمة', "You lying little rat! I trusted you!"),
    line('عبارة', "Don't push your luck.", { never: /حظ/ }),
    line('عبارة', "It cost me an arm and a leg.", { never: /ذراع|ساق/ }),
    line('تهديد', "Pay up by midnight, or start digging your own grave."),
    line('سخرية', "Wow. A gun. I'm so scared."),
  ] },
  { held: true, title: 'The Ninth Sword Saint', scene: 'held: sect', characters: [who('Seol Ha-Rin', 'سول ها-رين', 'female', 'cold, formal'), who('Baek Mujin', 'بايك موجين', 'male', 'blunt')], lines: [
    line('ألقاب', "Young Master, the Elders have been waiting since dawn.", { must: /السيد الشاب|سيدي الشاب/ }),
    line('مؤنث', "You are the strongest swordsman I have ever met, Ha-Rin.", { must: /أنتِ?|أقوى/, never: /(?:التقيته|قابلته|رأيته)(?!ا)/ }),
    line('مؤنث', "Ha-Rin, forget him. You did what you had to do.", { must: /انسي|انسيه|انسَيه|فعلتِ/ }),
    line('سرد', "That night, the river ran red.", { kind: 'narration' }),
    line('مصطلح', "He broke my Iron Body with a single finger?!"),
  ] },
  { held: true, title: 'Paper Lanterns', scene: 'held: feelings', characters: [who('Yuna', 'يونا', 'female', 'shy'), who('Haru', 'هارو', 'male')], lines: [
    line('مؤنث', "Yuna, you're shaking. Take my jacket.", { must: /ترتجفين|ترتعشين|خذي/ }),
    line('مشاعر', "I'm not cold. I'm just... happy."),
    line('مزحة', "You call that singing? My cat does it better."),
    line('عبارة', "Speak of the devil...", { never: /شيطان/ }),
    line('همس', "Can I hold your hand? Just until the fireworks end."),
  ] },
  { held: true, title: 'Throne of Ash', scene: 'held: palace', characters: [who('Empress Livia', 'الإمبراطورة ليفيا', 'female', 'regal'), who('General Rook', 'الجنرال روك', 'male')], lines: [
    line('ألقاب', "Your Highness, the traitor begs for an audience."),
    line('رسمي', "Let him beg. I have a war to win.", { speaker: 'Empress Livia' }),
    line('مقسومة', "If the wall falls tonight..."),
    line('مقسومة', "...there will be no one left to bury us."),
    line('صراخ', "FALL BACK! EVERYONE, FALL BACK!!"),
    line('عبارة', "We've bitten off more than we can chew.", { never: /مضغ|قضم/ }),
  ] },
];

/** كلمات عامية من لهجات شائعة: ظهور واحدة منها في ترجمة = رسوب الجملة. */
const DIALECT = ['وش', 'ويش', 'ليش', 'ايش', 'إيش', 'أيش', 'شلون', 'كيفك', 'كيفكم', 'مو', 'موب', 'مب', 'مش', 'راح', 'رح', 'قدام', 'هيك', 'هلا', 'هلأ', 'الحين', 'دحين', 'دلوقتي', 'كمان', 'عشان', 'علشان', 'بدي', 'بدك', 'ابغى', 'أبغى', 'ابي', 'أبي ', 'تبي', 'يبي', 'عايز', 'عاوز', 'زي', 'لسه', 'لسا', 'شنو', 'شو', 'فين', 'وين', 'منو', 'مين', 'ازاي', 'إزاي', 'كده', 'كدا', 'خلاص', 'يلا', 'طيب', 'بس', 'اللي', 'إحنا', 'احنا', 'انتو', 'هاي', 'هاد', 'مافي', 'مفيش', 'معليش', 'والله', 'يا ولد', 'يا زلمة', 'حق', 'سويت'];
const AMBIGUOUS = new Set(['حق', 'أبي ', 'والله', 'مين', 'هاي', 'راح', 'خلاص', 'بس']);
const plain = (s) => s.replace(/[ً-ٰٟ]/g, '');

/** عيوب تُكتشف بلا قارئ. فارغة = لا عيب آليًا، لا أن الترجمة جيدة. */
export function lintArabic(arabic, item = {}) {
  if (!arabic) return ['بلا ترجمة'];
  const out = [];
  const text = plain(arabic);
  const words = new Set(text.match(/[\p{L}]+/gu) ?? []);
  for (const w of DIALECT) if (!AMBIGUOUS.has(w) && (w.includes(' ') ? text.includes(w) : words.has(plain(w)))) out.push(`عامية: ${w}`);
  if (/[a-z]{2,}/i.test(text)) out.push('لاتيني باقٍ');
  if (/[?,;]|\.\.|\n/.test(text)) out.push('علامة غير عربية');
  if (/(?:ي|و|أ)?قام(?:ت|وا)? بـ?|بواسطة/.test(text)) out.push('أثر ترجمة حرفية');
  if (/ـ{2,}/.test(text) && !/(.)\1{2,}/.test(item.source ?? '')) out.push('كشيدة بلا سبب');
  if (item.must && !item.must.test(arabic) && !item.must.test(text)) out.push('ينقصه المتوقع');
  if (item.never && item.never.test(text)) out.push('ممنوع لهذه الجملة');
  if (item.source && text.length > Math.max(24, item.source.length * 1.35)) out.push('أطول من فقاعته');
  return out;
}
